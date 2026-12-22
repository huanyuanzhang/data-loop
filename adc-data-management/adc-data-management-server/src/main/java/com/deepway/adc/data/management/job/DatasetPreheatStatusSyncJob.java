package com.deepway.adc.data.management.job;

import cn.hutool.core.util.StrUtil;
import cn.hutool.json.JSONObject;
import cn.hutool.json.JSONUtil;
import com.alibaba.fastjson.JSON;
import com.deepway.adc.data.management.dal.dataobject.dataset.DatasetDO;
import com.deepway.adc.data.management.dal.dataobject.dataset.DatasetItemDO;
import com.deepway.adc.data.management.dal.dataobject.dataset.DatasetVersionDO;
import com.deepway.adc.data.management.dal.mysql.dataset.DatasetItemMapper;
import com.deepway.adc.data.management.dal.mysql.dataset.DatasetMapper;
import com.deepway.adc.data.management.dal.mysql.dataset.DatasetVersionMapper;
import com.deepway.adc.data.management.enums.dataset.DatasetVersionPreheatStatusEnum;
import com.deepway.adc.data.management.framework.biz.config.DataBizProperties;
import com.deepway.adc.data.management.framework.rpc.simulation.SimPreheatClipPageResp;
import com.deepway.adc.data.management.framework.rpc.simulation.SimPreheatFeignClient;
import com.deepway.adc.data.management.framework.rpc.simulation.SimPreheatResult;
import com.deepway.adc.data.management.framework.rpc.simulation.SimPreheatStatusResp;
import com.deepway.adc.framework.tenant.core.aop.TenantIgnore;
import com.deepway.adc.framework.tenant.core.util.TenantUtils;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.concurrent.ConcurrentHashMap;
import java.util.stream.Collectors;

/**
 * 数据集版本预热状态同步定时任务。
 * <p>
 * 发布触发预热后版本处于 PENDING / RUNNING 中间态，本任务周期调用仿真平台
 * 查询接口刷新最新预热状态（仅回写 preheat_status，其余字段以本地为准），
 * 并游标分页拉取 clip / GT 预热明细差量回写 dm_dataset_item；
 * 终态（SUCCEEDED / PARTIAL / FAILED / CANCELLED）不再轮询。
 * 分布式单实例由 ScheduledTaskLockAspect 保证；@TenantIgnore 跨租户扫描。
 */
@Slf4j
@Component
@EnableScheduling
@RequiredArgsConstructor
public class DatasetPreheatStatusSyncJob {

    /**
     * 单轮扫描上限（10秒一轮，正常在途版本量有限）
     */
    private static final int BATCH_SIZE = 200;
    private static final int TERMINAL_BATCH_SIZE = 10;
    private long terminalVersionCursor;

    /**
     * clip 预热明细单页条数（与仿真平台接口默认值一致）
     */
    private static final int ITEM_PAGE_SIZE = 100;

    /**
     * 明细游标分页轮数上限（200 页 = 2 万条目），超出留待下轮继续
     */
    private static final int MAX_ITEM_PAGES = 200;

    private final DataBizProperties dataBizProperties;
    private final SimPreheatFeignClient simPreheatFeignClient;
    private final DatasetVersionMapper datasetVersionMapper;
    private final DatasetMapper datasetMapper;
    private final DatasetItemMapper datasetItemMapper;

    /**
     * 超大版本明细同步的断点游标：versionId -> 下次拉取的 nextCursor。
     * 单轮上限内取完的版本不会留痕；仅超过 MAX_ITEM_PAGES 时记录，下轮断点续拉。
     * 服务重启丢失后从首页重拉，差量回写保证幂等无害
     */
    private final Map<Long, Long> preheatItemCursorByVersion = new ConcurrentHashMap<>();

    @TenantIgnore
    @Scheduled(fixedDelay = 10_000L, initialDelay = 30_000L)
    public void syncPreheatStatus() {
        if (StrUtil.isBlank(dataBizProperties.getSimPreheatBaseUrl())) {
            return;
        }
        List<DatasetVersionDO> versions = new java.util.ArrayList<>(
                datasetVersionMapper.selectInflightPreheatVersions(
                        List.of(DatasetVersionPreheatStatusEnum.PENDING.getStatus(),
                                DatasetVersionPreheatStatusEnum.RUNNING.getStatus()), BATCH_SIZE));
        // A delegated download can finish after this version was previously reported terminal.
        // Rotate through terminal versions so historical stale summaries and details converge too.
        List<DatasetVersionDO> terminal = datasetVersionMapper.selectTerminalPreheatVersionsAfter(
                terminalVersionCursor, TERMINAL_BATCH_SIZE);
        if (terminal.isEmpty() && terminalVersionCursor != 0) {
            terminalVersionCursor = 0;
            terminal = datasetVersionMapper.selectTerminalPreheatVersionsAfter(0, TERMINAL_BATCH_SIZE);
        }
        if (!terminal.isEmpty()) {
            terminalVersionCursor = terminal.get(terminal.size() - 1).getId();
            java.util.Set<Long> selectedIds = versions.stream()
                    .map(DatasetVersionDO::getId).collect(Collectors.toSet());
            terminal.stream().filter(version -> selectedIds.add(version.getId())).forEach(versions::add);
        }
        if (versions.isEmpty()) {
            return;
        }
        // 批量加载数据集编号
        Map<Long, String> datasetNoMap = datasetMapper.selectByIds(
                        versions.stream().map(DatasetVersionDO::getDatasetId).collect(Collectors.toSet()))
                .stream()
                .collect(Collectors.toMap(DatasetDO::getId, DatasetDO::getDatasetNo, (a, b) -> a));
        int updated = 0;
        for (DatasetVersionDO version : versions) {
            log.info("[syncPreheatStatus],开始查询仿真预热,versionId:{}", version.getId());
            String datasetNo = datasetNoMap.get(version.getDatasetId());
            if (StrUtil.isBlank(datasetNo)) {
                log.warn("[syncPreheatStatus][数据集不存在,跳过, versionId:{}, datasetId:{}]",
                        version.getId(), version.getDatasetId());
                continue;
            }
            try {
                // Feign 拦截器取当前线程租户作为 tenant-id：按版本所属租户调用（结束后自动恢复）
                SimPreheatResult<SimPreheatStatusResp> resp = TenantUtils.execute(
                        version.getTenantId(),
                        () -> simPreheatFeignClient.getPreheatStatus(datasetNo, version.getVersionNo()));
                log.info("[syncPreheatStatus],仿真预热查询resp:{}", JSON.toJSONString(resp));
                if (resp == null || !resp.isOk()) {
                    log.error("[syncPreheatStatus][预热状态接口返回失败,下轮重试, datasetNo:{}, versionNo:{}, message:{}]",
                            datasetNo, version.getVersionNo(), resp == null ? "空响应" : resp.getMessage());
                    continue;
                }
                // data 为空说明仿真平台无该预热任务，保留本地状态
                if (resp.getData() == null || StrUtil.isBlank(resp.getData().getStatus())) {
                    log.warn("[syncPreheatStatus][仿真平台无预热任务,保留本地状态, datasetNo:{}, versionNo:{}, localStatus:{}]",
                            datasetNo, version.getVersionNo(), version.getPreheatStatus());
                    continue;
                }
                String remoteStatus = resp.getData().getStatus();
                // Only publish a terminal version status after all detail pages were persisted.
                if (!syncPreheatItems(version, datasetNo)) {
                    continue;
                }
                if (!remoteStatus.equalsIgnoreCase(version.getPreheatStatus())) {
                    updatePreheatStatus(version.getId(), remoteStatus);
                    updated++;
                    log.info("[syncPreheatStatus][预热状态刷新, datasetNo:{}, versionNo:{}, {} -> {}]",
                            datasetNo, version.getVersionNo(), version.getPreheatStatus(), remoteStatus);
                }
                // 回写条目级 clip / GT 预热明细；版本进入终态的当轮同样执行，保证条目落到终态
                // 版本已到终态，明细同步完毕，清理断点游标
                if (isTerminalPreheatStatus(remoteStatus)) {
                    preheatItemCursorByVersion.remove(version.getId());
                }
            } catch (Exception e) {
                log.error("[syncPreheatStatus][查询预热状态失败,下轮重试, datasetNo:{}, versionNo:{}]",
                        datasetNo, version.getVersionNo(), e);
            }
        }
        if (updated > 0) {
            log.info("[syncPreheatStatus][本轮完成, scanned:{}, updated:{}]", versions.size(), updated);
        }
    }

    /**
     * 仅回写预热状态，不触碰其他字段
     */
    private void updatePreheatStatus(Long versionId, String preheatStatus) {
        DatasetVersionDO update = new DatasetVersionDO();
        update.setId(versionId);
        update.setPreheatStatus(preheatStatus);
        datasetVersionMapper.updateById(update);
    }

    /**
     * 游标分页拉取 clip / GT 预热明细并差量回写 dm_dataset_item；
     * 触发预热成功后由本地初始化 PENDING，本方法以仿真平台返回值为准覆盖。
     * 超过单轮上限时在 preheatItemCursorByVersion 记录断点，下轮从断点续拉
     */
    private boolean syncPreheatItems(DatasetVersionDO version, String datasetNo) {
        Long cursor = preheatItemCursorByVersion.get(version.getId());
        for (int page = 0; page < MAX_ITEM_PAGES; page++) {
            log.info("[syncPreheatItems][分页获取clip预热状态, datasetNo:{}, versionNo:{}, maxPages:{}, cursor:{}]",
                    datasetNo, version.getVersionNo(), MAX_ITEM_PAGES, cursor);
            final Long queryCursor = cursor;
            SimPreheatResult<SimPreheatClipPageResp> resp = TenantUtils.execute(version.getTenantId(),
                    () -> simPreheatFeignClient.getPreheatClips(datasetNo, version.getVersionNo(),
                            queryCursor, ITEM_PAGE_SIZE));
            log.info("[syncPreheatItems][仿真clip预热响应, datasetNo:{}, versionNo:{}, cursor::{}, resp{}]",
                    datasetNo, version.getVersionNo(), cursor, JSON.toJSONString(resp));
            if (resp == null || !resp.isOk() || resp.getData() == null) {
                log.error("[syncPreheatItems][clip预热明细接口返回失败,下轮重试, datasetNo:{}, versionNo:{}, message:{}]",
                        datasetNo, version.getVersionNo(), resp == null ? "空响应" : resp.getMessage());
                return false;
            }
            SimPreheatClipPageResp data = resp.getData();
            List<SimPreheatClipPageResp.Item> list = data.getList() == null ? List.of() : data.getList();
            if (!list.isEmpty()) {
                writeBackPreheatItems(list);
            }
            if (data.getNextCursor() == null) {
                preheatItemCursorByVersion.remove(version.getId());
                return true;
            }
            cursor = data.getNextCursor();
        }
        // 本轮单版本页数上限已到，记录断点，下轮从这里续拉
        preheatItemCursorByVersion.put(version.getId(), cursor);
        log.warn("[syncPreheatItems][明细页数超过单轮上限,已记录断点下轮续拉, datasetNo:{}, versionNo:{}, maxPages:{}, cursor:{}]",
                datasetNo, version.getVersionNo(), MAX_ITEM_PAGES, cursor);
        return false;
    }

    private boolean isTerminalPreheatStatus(String status) {
        return !DatasetVersionPreheatStatusEnum.PENDING.getStatus().equalsIgnoreCase(status)
                && !DatasetVersionPreheatStatusEnum.RUNNING.getStatus().equalsIgnoreCase(status);
    }

    /**
     * 单页明细差量回写：clip 状态与本地不一致的按目标值分组批量 UPDATE；
     * GT 任一 labelType 状态变化才整条回写（gt_preheat_status 由本任务单写方维护，整列覆盖安全）。
     * 仅对发生变化的条目打状态流转日志，便于与仿真平台对账且不刷屏
     */
    private void writeBackPreheatItems(List<SimPreheatClipPageResp.Item> list) {
        List<Long> itemIds = list.stream().map(SimPreheatClipPageResp.Item::getItemId)
                .filter(Objects::nonNull).collect(Collectors.toList());
        if (itemIds.isEmpty()) {
            return;
        }
        Map<Long, DatasetItemDO> currentMap = datasetItemMapper.selectByIds(itemIds).stream()
                .collect(Collectors.toMap(DatasetItemDO::getId, item -> item, (a, b) -> a));

        Map<String, List<Long>> clipStatusGroups = new HashMap<>();
        List<SimPreheatClipPageResp.Item> gtChanged = new ArrayList<>();
        for (SimPreheatClipPageResp.Item item : list) {
            if (item.getItemId() == null) {
                continue;
            }
            DatasetItemDO current = currentMap.get(item.getItemId());
            SimPreheatClipPageResp.Clip clip = item.getClip();
            if (clip != null && StrUtil.isNotBlank(clip.getStatus())
                    && (current == null || !clip.getStatus().equals(current.getPreheatStatus()))) {
                clipStatusGroups.computeIfAbsent(clip.getStatus(), k -> new ArrayList<>()).add(item.getItemId());
                log.info("[writeBackPreheatItems][clip状态流转, itemNo:{}, itemId:{}, {} -> {}]",
                        item.getItemNo(), item.getItemId(),
                        current == null ? null : current.getPreheatStatus(), clip.getStatus());
            }
            if (item.getGtList() != null && !item.getGtList().isEmpty()) {
                List<String> gtChanges = buildGtChanges(current, item.getGtList());
                if (!gtChanges.isEmpty()) {
                    gtChanged.add(item);
                    log.info("[writeBackPreheatItems][GT状态流转, itemNo:{}, itemId:{}, {}]",
                            item.getItemNo(), item.getItemId(), String.join(", ", gtChanges));
                }
            }
        }
        clipStatusGroups.forEach((status, ids) -> datasetItemMapper.updatePreheatStatusByItemIds(ids, status));
        if (!gtChanged.isEmpty()) {
            datasetItemMapper.updateGtPreheatStatusBatch(gtChanged);
        }
    }

    /**
     * GT 状态差量比较：与本地 gt_preheat_status 按 labelType 比较 status，
     * 返回变化明细（形如 "occ:READY->RUNNING"；本地为空/解析失败时旧值记为 "-"），空列表表示无变化
     */
    private List<String> buildGtChanges(DatasetItemDO current, List<SimPreheatClipPageResp.Gt> gtList) {
        JSONObject currentJson = null;
        if (current != null && StrUtil.isNotBlank(current.getGtPreheatStatus())) {
            try {
                currentJson = JSONUtil.parseObj(current.getGtPreheatStatus());
            } catch (Exception e) {
                currentJson = null;
            }
        }
        List<String> changes = new ArrayList<>();
        for (SimPreheatClipPageResp.Gt gt : gtList) {
            if (StrUtil.isBlank(gt.getLabelType()) || StrUtil.isBlank(gt.getStatus())) {
                continue;
            }
            JSONObject prev = currentJson == null ? null : currentJson.getJSONObject(gt.getLabelType());
            String prevStatus = prev == null ? null : prev.getStr("status");
            if (!gt.getStatus().equals(prevStatus)) {
                changes.add(gt.getLabelType() + ":" + (StrUtil.isBlank(prevStatus) ? "-" : prevStatus)
                        + "->" + gt.getStatus());
            }
        }
        return changes;
    }
}

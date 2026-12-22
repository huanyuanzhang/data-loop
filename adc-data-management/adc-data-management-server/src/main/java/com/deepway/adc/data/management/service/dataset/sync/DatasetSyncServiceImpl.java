package com.deepway.adc.data.management.service.dataset.sync;

import com.alibaba.fastjson.JSON;
import com.alibaba.fastjson.JSONObject;
import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.deepway.adc.data.management.controller.admin.dataset.sync.vo.DatasetSyncReplicaCellRespVO;
import com.deepway.adc.data.management.controller.admin.dataset.sync.vo.DatasetSyncReplicaMatrixRespVO;
import com.deepway.adc.data.management.controller.admin.dataset.sync.vo.DatasetSyncReplicaVersionRowRespVO;
import com.deepway.adc.data.management.controller.admin.dataset.sync.vo.DatasetSyncTaskClipPageReqVO;
import com.deepway.adc.data.management.controller.admin.dataset.sync.vo.DatasetSyncTaskClipRespVO;
import com.deepway.adc.data.management.controller.admin.dataset.sync.vo.DatasetSyncTaskCreateReqVO;
import com.deepway.adc.data.management.controller.admin.dataset.sync.vo.DatasetSyncTaskCreateRespVO;
import com.deepway.adc.data.management.controller.admin.dataset.sync.vo.DatasetSyncTaskPageReqVO;
import com.deepway.adc.data.management.controller.admin.dataset.sync.vo.DatasetSyncTaskRespVO;
import com.deepway.adc.data.management.controller.admin.dataset.sync.vo.DatasetSyncWithoutRecordReqVO;
import com.deepway.adc.data.management.controller.admin.dataset.sync.vo.DatasetSyncWithoutRecordRespVO;
import com.deepway.adc.data.management.dal.dataobject.clip.ClipDO;
import com.deepway.adc.data.management.dal.dataobject.dataset.DatasetDO;
import com.deepway.adc.data.management.dal.dataobject.dataset.DatasetItemDO;
import com.deepway.adc.data.management.dal.dataobject.dataset.DatasetSyncClipDO;
import com.deepway.adc.data.management.dal.dataobject.dataset.DatasetSyncTaskDO;
import com.deepway.adc.data.management.dal.dataobject.dataset.DatasetVersionDO;
import com.deepway.adc.data.management.dal.dataobject.dataset.DatasetVersionReplicaDO;
import com.deepway.adc.data.management.dal.mysql.clip.ClipMapper;
import com.deepway.adc.data.management.dal.mysql.dataset.DatasetMapper;
import com.deepway.adc.data.management.dal.mysql.dataset.DatasetItemMapper;
import com.deepway.adc.data.management.dal.mysql.dataset.DatasetSyncClipMapper;
import com.deepway.adc.data.management.dal.mysql.dataset.DatasetSyncTaskMapper;
import com.deepway.adc.data.management.dal.mysql.dataset.DatasetVersionMapper;
import com.deepway.adc.data.management.dal.mysql.dataset.DatasetVersionReplicaMapper;
import com.deepway.adc.data.management.dal.redis.RedisKeyConstants;
import com.deepway.adc.data.management.enums.dataset.DatasetSyncClipStatusEnum;
import com.deepway.adc.data.management.framework.storage.config.ObjectStorageProperties;
import com.deepway.adc.data.management.enums.dataset.DatasetSyncTaskStatusEnum;
import com.deepway.adc.data.management.enums.dataset.DatasetVersionReplicaStatusEnum;
import com.deepway.adc.data.management.enums.dataset.DatasetVersionStatusEnum;
import com.deepway.adc.data.management.framework.biz.config.DataBizProperties;
import com.deepway.adc.data.management.service.pipeline.PipelineService;
import com.deepway.adc.data.management.service.pipeline.datasetsync.DatasetSyncPipelineRequest;
import com.deepway.adc.data.management.service.pipeline.response.PipelineCallBackResponse;
import com.deepway.adc.data.management.service.dataset.sync.support.SyncSuccessMarker;
import com.deepway.adc.data.management.util.ObjectStorageUtil;
import com.deepway.adc.data.management.util.ObjectStorageUtilFactory;
import com.deepway.adc.data.management.util.BosUtil;
import com.deepway.adc.data.management.util.StoragePathUtil;
import com.deepway.adc.data.management.framework.rpc.portal.PortalUserFeignClient;
import com.deepway.adc.data.management.framework.rpc.portal.PortalUserResp;
import com.deepway.adc.framework.common.pojo.CommonResult;
import com.deepway.adc.framework.common.pojo.PageResult;
import com.deepway.adc.framework.security.core.util.SecurityFrameworkUtils;
import com.deepway.adc.framework.tenant.core.context.TenantContextHolder;
import com.deepway.adc.framework.tenant.core.util.TenantUtils;
import com.deepway.pipelineplatform.client.pipeline.PipelineRunRemoteResponse;
import jakarta.annotation.Resource;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.redisson.api.RAtomicLong;
import org.redisson.api.RLock;
import org.redisson.api.RedissonClient;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.util.StringUtils;

import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.concurrent.Executor;
import java.util.concurrent.TimeUnit;
import java.util.function.Function;
import java.util.stream.Collectors;

import static com.deepway.adc.framework.common.exception.util.ServiceExceptionUtil.exception;
import static com.deepway.adc.data.management.enums.ErrorCodeConstants.*;

/**
 * 数据集版本跨云同步 Service 实现。
 * 设计文档：docs/dataset-cross-cloud-sync-design.md；流水线契约：dataset-cross-cloud-sync-pipeline-contract.md。
 */
@Service
@RequiredArgsConstructor
@Slf4j
public class DatasetSyncServiceImpl implements DatasetSyncService {

    /**
     * 明细分批插入单批条数（Mapper 内部还会按 2000 行再切）
     */
    private static final int DETAIL_PAGE_SIZE = 2000;

    /**
     * 未同步判定：clips 指定清单单批上限
     */
    private static final int WITHOUT_RECORD_CLIPS_MAX = 5000;

    private static final long LOCK_WAIT_SECONDS = 10L;

    private final DatasetSyncTaskMapper taskMapper;
    private final DatasetSyncClipMapper clipMapper;
    private final PortalUserFeignClient portalUserFeignClient;
    private final DatasetVersionReplicaMapper replicaMapper;
    private final DatasetMapper datasetMapper;
    private final DatasetVersionMapper datasetVersionMapper;
    private final DatasetItemMapper datasetItemMapper;
    private final ClipMapper clipMapperSource;
    private final PipelineService pipelineService;
    private final DataBizProperties dataBizProperties;
    private final RedissonClient redissonClient;
    private final BosUtil bosUtil;
    private final ObjectStorageUtilFactory objectStorageUtilFactory;
    private final TransactionTemplate transactionTemplate;

    /**
     * 明细异步落库线程池（明细量大，脱离创建请求线程）
     */
    @Resource(name = "datasetSyncDetailExecutor")
    private Executor datasetSyncDetailExecutor;

    @Override
    public DatasetSyncTaskCreateRespVO createTask(DatasetSyncTaskCreateReqVO reqVO) {
        String targetRegion = reqVO.getTargetRegion();
        DataBizProperties.DatasetSyncTargetConfig config = targetConfig(targetRegion);
        if (config == null) {
            log.warn("[createTask][同步目标已失效, targetRegion:{}]", targetRegion);
            throw exception(SYNC_TARGET_INVALID);
        }
        if (config.getBucketMapping() == null || config.getScheme() == null
                || objectStorageUtilFactory.clientConfig(config.getScheme()) == null) {
            log.warn("[createTask][同步目标配置不完整, targetRegion:{}]", targetRegion);
            throw exception(SYNC_TARGET_NOT_CONFIGURED);
        }
        if (dataBizProperties.getDatasetSyncPipelineId() == null
                || dataBizProperties.getDatasetSyncPipelineId().isBlank()) {
            throw exception(SYNC_PIPELINE_NOT_CONFIGURED);
        }
        Long tenantId = TenantContextHolder.getRequiredTenantId();

        DatasetVersionDO version = datasetVersionMapper.selectById(reqVO.getVersionId());
        if (version == null) {
            throw exception(VERSION_NOT_EXISTS, reqVO.getVersionId());
        }
        if (!DatasetVersionStatusEnum.RELEASED.getStatus().equals(version.getStatus())) {
            throw exception(SYNC_VERSION_NOT_RELEASED, version.getStatus());
        }
        DatasetDO dataset = datasetMapper.selectById(version.getDatasetId());
        if (dataset == null) {
            throw exception(DATASET_NOT_EXISTS, version.getDatasetId());
        }
        if (version.getManifestUri() == null || version.getManifestUri().isBlank()
                || version.getManifestChecksum() == null) {
            throw exception(SYNC_MANIFEST_READ_FAILED, "版本 manifest 未就绪");
        }

        RLock lock = redissonClient.getLock(RedisKeyConstants.LOCK_DATASET_SYNC_TASK_PREFIX
                + tenantId + ":" + version.getId() + ":" + targetRegion);
        boolean locked;
        try {
            locked = lock.tryLock(LOCK_WAIT_SECONDS, -1, TimeUnit.SECONDS);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw exception(SYNC_TARGET_BUSY);
        }
        if (!locked) {
            throw exception(SYNC_TARGET_BUSY);
        }
        DatasetSyncTaskDO created = null;
        DatasetSyncTaskCreateRespVO resp;
        try {
            // 幂等：同租户+版本+目标已有活动任务，直接返回原任务
            DatasetSyncTaskDO existing = taskMapper.selectActiveByUniqueKey(tenantId, version.getId(), targetRegion);
            if (existing != null) {
                resp = buildCreateResp(existing, true);
            } else {
                // 快速路径：目标版本目录已有有效 _SYNC_SUCCESS → 副本已可用，不允许重复创建任务
                int itemCount = version.getItemCount() == null ? 0 : version.getItemCount();
                if (fastPathMarkerValid(config, version, dataset, targetRegion, itemCount)) {
                    throw exception(SYNC_REPLICA_AVAILABLE);
                }
                // 收紧：版本不可重发布（manifest 固化），同租户+版本+目标只允许一条任务行，
                // 已有终态任务时引导走重试（FAILED/CANCELLED 增量重试；SUCCEEDED 重试 = 标记丢失后强制重同步）
                DatasetSyncTaskDO terminal = taskMapper.selectLatestByUniqueKey(tenantId, version.getId(), targetRegion);
                if (terminal != null) {
                    throw exception(SYNC_TASK_TERMINAL_EXISTS, terminal.getTaskNo());
                }
                // 目标忙：同目标其他版本有活动任务，不排队
                List<DatasetSyncTaskDO> activeOnTarget = taskMapper.selectActiveByTarget(tenantId, targetRegion);
                if (!activeOnTarget.isEmpty()) {
                    throw exception(SYNC_TARGET_BUSY);
                }

                // 正常路径（仅首次创建）：任务行先落库（明细异步补插，计数预填冻结条目数），流水线立即提交
                String snapshot = buildSnapshot(config);
                DatasetSyncTaskDO task = buildTaskDO(tenantId, version, dataset, targetRegion, config);
                task.setTotalClipCount((long) itemCount);
                Long taskId = transactionTemplate.execute(status -> {
                    DatasetVersionReplicaDO replica = getOrCreateReplica(tenantId, version, dataset.getId(),
                            targetRegion, snapshot);
                    task.setReplicaId(replica.getId());
                    taskMapper.insert(task);
                    return task.getId();
                });

                created = taskMapper.selectById(taskId);
                submitPipeline(created);
                log.info("[createTask][同步任务创建成功, taskId:{}, taskNo:{}, clipNo数:{}, target:{}]",
                        created.getId(), created.getTaskNo(), created.getTotalClipCount(), targetRegion);
                resp = buildCreateResp(created, false);
            }
        } finally {
            lock.unlock();
        }
        // 补插明细线程内部会重新获取同一把任务锁，放到锁外提交，避免主线程持锁时补插线程立即阻塞等待
        if (created != null) {
            submitDetailInsertAsync(created, version, config, targetRegion, created.getAttempt(), currentUserId());
        }
        return resp;
    }

    @Override
    public void retryTask(Long id, boolean force) {
        DatasetSyncTaskDO task = taskMapper.selectById(id);
        if (task == null || Boolean.TRUE.equals(task.getDeleted())) {
            throw exception(SYNC_TASK_NOT_EXISTS, id);
        }
        if (DatasetSyncTaskStatusEnum.valueOf(task.getStatus()).isActive()) {
            throw exception(SYNC_TASK_STATUS_INVALID, task.getStatus());
        }
        String targetRegion = task.getTargetRegion();
        DataBizProperties.DatasetSyncTargetConfig config = targetConfig(targetRegion);
        if (config == null || config.getBucketMapping() == null
                || objectStorageUtilFactory.clientConfig(config.getScheme()) == null) {
            log.warn("[retryTask][同步目标配置不完整, targetRegion:{}]", targetRegion);
            throw exception(SYNC_TARGET_NOT_CONFIGURED);
        }
        DatasetVersionDO version = datasetVersionMapper.selectById(task.getVersionId());
        if (version == null || !DatasetVersionStatusEnum.RELEASED.getStatus().equals(version.getStatus())) {
            throw exception(SYNC_VERSION_CHANGED, version == null ? "UNKNOWN" : version.getStatus());
        }
        Long tenantId = TenantContextHolder.getRequiredTenantId();

        RLock lock = redissonClient.getLock(RedisKeyConstants.LOCK_DATASET_SYNC_TASK_PREFIX
                + tenantId + ":" + task.getVersionId() + ":" + targetRegion);
        boolean locked;
        try {
            locked = lock.tryLock(LOCK_WAIT_SECONDS, -1, TimeUnit.SECONDS);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw exception(SYNC_TARGET_BUSY);
        }
        if (!locked) {
            throw exception(SYNC_TARGET_BUSY);
        }
        DatasetSyncTaskDO current;
        int newAttempt;
        try {
            // 目标忙：其他任务占用目标队列（本任务已是终态，不排除自己）
            List<DatasetSyncTaskDO> activeOnTarget = taskMapper.selectActiveByTarget(tenantId, targetRegion);
            if (!activeOnTarget.isEmpty()) {
                throw exception(SYNC_TARGET_BUSY);
            }
            // 锁内复查状态，防止与并发取消/重试竞争
            current = taskMapper.selectById(id);
            if (current == null || DatasetSyncTaskStatusEnum.valueOf(current.getStatus()).isActive()) {
                throw exception(SYNC_TASK_STATUS_INVALID, current == null ? "UNKNOWN" : current.getStatus());
            }
            // 强制重同步：先删目标 _SYNC_SUCCESS（删除失败则中止，任务状态不变），否则流水线节点一会整版本跳过
            if (force) {
                String assetBucket = bosUtil.getBucketName(version.getManifestUri());
                String markerTargetBucket = config.getBucketMapping() == null
                        ? null : config.getBucketMapping().get(assetBucket);
                if (markerTargetBucket == null) {
                    log.warn("[retryTask][同步目标缺少资产桶映射, targetRegion:{}]", targetRegion);
                    throw exception(SYNC_TARGET_NOT_CONFIGURED);
                }
                objectStorageUtilFactory.getByScheme(config.getScheme()).deleteObject(markerTargetBucket,
                        SyncSuccessMarker.markerKey(versionDirKey(version.getManifestUri())));
            }
            int updated = taskMapper.resetForRetry(id);
            if (updated <= 0) {
                throw exception(SYNC_TASK_STATUS_INVALID, current.getStatus());
            }
            newAttempt = current.getAttempt() + 1;
            // 删除创建时源路径无法解析的明细行（source_uri 为空），由下方明细补插重新解析重建，
            // 否则这类行重置为 PENDING 后同步成功也无法算出 target_uri（违反 chk_sync_clip_success）
            int deletedUnresolved = clipMapper.deleteUnresolved(id);
            if (deletedUnresolved > 0) {
                log.info("[retryTask][清理源路径未解析明细行, taskId:{}, 条数:{}]", id, deletedUnresolved);
            }
            if (force) {
                // 全部明细行（含 SUCCEEDED/SKIPPED）重置 PENDING 整体重跑，副本先置未就绪
                clipMapper.resetAllForForceRetry(id, newAttempt);
                if (current.getReplicaId() != null) {
                    replicaMapper.resetToNotAvailable(current.getReplicaId());
                }
            } else {
                clipMapper.resetForRetry(id, newAttempt);
            }
            refreshCounts(id);
            DatasetSyncTaskDO retryTask = taskMapper.selectById(id);
            submitPipeline(retryTask);
            log.info("[retryTask][同步任务重试已提交, taskId:{}, attempt:{}, force:{}]", id, newAttempt, force);
        } finally {
            lock.unlock();
        }
        // 补插明细线程内部会重新获取同一把任务锁，放到锁外提交，避免主线程持锁时补插线程立即阻塞等待
        submitDetailInsertAsync(current, version, config, targetRegion, newAttempt, currentUserId());
    }

    @Override
    public void cancelTask(Long id) {
        DatasetSyncTaskDO task = taskMapper.selectById(id);
        if (task == null || Boolean.TRUE.equals(task.getDeleted())) {
            throw exception(SYNC_TASK_NOT_EXISTS, id);
        }
        if (!DatasetSyncTaskStatusEnum.valueOf(task.getStatus()).isActive()) {
            throw exception(SYNC_TASK_STATUS_INVALID, task.getStatus());
        }
        Long tenantId = TenantContextHolder.getRequiredTenantId();

        RLock lock = redissonClient.getLock(RedisKeyConstants.LOCK_DATASET_SYNC_TASK_PREFIX
                + tenantId + ":" + task.getVersionId() + ":" + task.getTargetRegion());
        boolean locked;
        try {
            locked = lock.tryLock(LOCK_WAIT_SECONDS, -1, TimeUnit.SECONDS);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw exception(SYNC_TARGET_BUSY);
        }
        if (!locked) {
            throw exception(SYNC_TARGET_BUSY);
        }
        try {
            // 锁内复查状态，防与并发 retry/cancel 竞争
            DatasetSyncTaskDO current = taskMapper.selectById(id);
            if (current == null || !DatasetSyncTaskStatusEnum.valueOf(current.getStatus()).isActive()) {
                throw exception(SYNC_TASK_STATUS_INVALID, current == null ? "UNKNOWN" : current.getStatus());
            }
            // 任务置 CANCELLED（带前置状态守卫），明细 PENDING 行置 CANCELLED；
            // 本地先落取消态，随后尽力取消流水线实例；即使取消失败，迟到回调也被状态守卫拦下
            taskMapper.updateStatusGuarded(id, current.getStatus(), DatasetSyncTaskStatusEnum.CANCELLED.getStatus(), null);
            clipMapper.cancelPending(id);
            refreshCounts(id);
            String instanceCode = current.getPipelineInstanceCode();
            if (instanceCode != null && !instanceCode.isBlank()) {
                try {
                    pipelineService.cancel(instanceCode);
                } catch (Exception e) {
                    log.warn("[cancelTask][取消流水线实例失败(忽略,本地已取消), taskId:{}, instanceCode:{}]",
                            id, instanceCode, e);
                }
            }
            log.info("[cancelTask][同步任务已取消, taskId:{}, instanceCode:{}]", id, instanceCode);
        } finally {
            lock.unlock();
        }
    }

    @Override
    public DatasetSyncTaskRespVO getTask(Long id) {
        DatasetSyncTaskDO task = taskMapper.selectById(id);
        if (task == null) {
            throw exception(SYNC_TASK_NOT_EXISTS, id);
        }
        DatasetSyncTaskRespVO vo = buildTaskResp(task);
        DatasetSyncClipDO first = clipMapper.selectFirstByTaskId(id);
        if (first != null) {
            vo.setSampleSourceUri(first.getSourceUri());
            // 目录示例的目标路径独立给出，不等首条同步完成：按首条源路径 + 目标区域桶映射现算
            // （明细行的 target_uri 只在同步成功后落库，不能拿它当示例来源）
            DataBizProperties.DatasetSyncTargetConfig config = targetConfig(task.getTargetRegion());
            String source = first.getSourceUri();
            vo.setSampleTargetUri(source == null || config == null || config.getBucketMapping() == null
                    ? null : buildTargetUri(task.getTargetRegion(), source, config.getBucketMapping()));
        }
        fillCreatorNames(Collections.singletonList(vo));
        return vo;
    }

    @Override
    public PageResult<DatasetSyncTaskRespVO> getTaskPage(DatasetSyncTaskPageReqVO reqVO) {
        PageResult<DatasetSyncTaskDO> page = taskMapper.selectPage(reqVO);
        List<DatasetSyncTaskRespVO> list = page.getList().stream().map(this::buildTaskResp).collect(Collectors.toList());
        fillCreatorNames(list);
        return new PageResult<>(list, page.getTotal());
    }

    @Override
    public PageResult<DatasetSyncTaskClipRespVO> getTaskClips(Long id, DatasetSyncTaskClipPageReqVO reqVO) {
        PageResult<DatasetSyncClipDO> page = clipMapper.selectPageByTaskId(id, reqVO);
        List<DatasetSyncTaskClipRespVO> list = page.getList().stream().map(row -> {
            DatasetSyncTaskClipRespVO item = new DatasetSyncTaskClipRespVO();
            item.setId(row.getId());
            item.setClipNo(row.getClipNo());
            item.setStatus(row.getStatus());
            item.setErrorMessage(row.getErrorMessage());
            item.setTotalBytes(row.getTotalBytes());
            return item;
        }).collect(Collectors.toList());
        return new PageResult<>(list, page.getTotal());
    }

    @Override
    public DatasetSyncReplicaMatrixRespVO getReplicaMatrix(Long datasetId) {
        Long tenantId = TenantContextHolder.getRequiredTenantId();
        List<DatasetVersionDO> versions = datasetVersionMapper.selectListByDatasetId(datasetId);
        Map<String, DatasetVersionReplicaDO> replicaMap = replicaMapper.selectListByDatasetId(datasetId).stream()
                .collect(Collectors.toMap(r -> r.getVersionId() + ":" + r.getTargetRegion(), Function.identity(), (a, b) -> a));
        Map<String, DatasetSyncTaskDO> activeTaskMap = taskMapper.selectActiveByDataset(tenantId, datasetId).stream()
                .collect(Collectors.toMap(t -> t.getVersionId() + ":" + t.getTargetRegion(), Function.identity(), (a, b) -> a));

        List<DatasetSyncReplicaVersionRowRespVO> rows = new ArrayList<>();
        for (DatasetVersionDO version : versions) {
            DatasetSyncReplicaVersionRowRespVO row = new DatasetSyncReplicaVersionRowRespVO();
            row.setVersionId(version.getId());
            row.setVersionNo(version.getVersionNo());
            row.setVersionStatus(version.getStatus());
            row.setItemCount(version.getItemCount());
            Map<String, DatasetSyncReplicaCellRespVO> cells = new HashMap<>();
            for (String targetRegion : targetRegions()) {
                String cellKey = version.getId() + ":" + targetRegion;
                DatasetSyncReplicaCellRespVO cell = new DatasetSyncReplicaCellRespVO();
                DatasetVersionReplicaDO replica = replicaMap.get(cellKey);
                if (replica != null) {
                    cell.setReplicaStatus(replica.getStatus());
                    cell.setLastSyncTime(replica.getLastSyncTime());
                    cell.setLastSuccessTaskId(replica.getLastSuccessTaskId());
                }
                DatasetSyncTaskDO activeTask = activeTaskMap.get(cellKey);
                if (activeTask != null) {
                    cell.setActiveTaskId(activeTask.getId());
                    cell.setActiveTaskNo(activeTask.getTaskNo());
                }
                cells.put(targetRegion, cell);
            }
            row.setCells(cells);
            rows.add(row);
        }
        DatasetSyncReplicaMatrixRespVO resp = new DatasetSyncReplicaMatrixRespVO();
        resp.setVersions(rows);
        return resp;
    }

    @Override
    public DatasetSyncWithoutRecordRespVO listClipsWithoutRecord(DatasetSyncWithoutRecordReqVO reqVO) {
        if (targetConfig(reqVO.getTargetRegion()) == null) {
            log.warn("[listClipsWithoutRecord][同步目标已失效, targetRegion:{}]", reqVO.getTargetRegion());
            throw exception(SYNC_TARGET_INVALID);
        }
        DatasetDO dataset = datasetMapper.selectByDatasetNo(reqVO.getDatasetNo());
        if (dataset == null || !reqVO.getTenantId().equals(dataset.getTenantId())) {
            throw exception(DATASET_NOT_EXISTS, reqVO.getDatasetNo());
        }
        DatasetVersionDO version = datasetVersionMapper.selectByDatasetIdAndVersionNo(
                dataset.getId(), reqVO.getVersionNo());
        if (version == null) {
            throw exception(VERSION_NOT_EXISTS, reqVO.getVersionNo());
        }
        if (!DatasetVersionStatusEnum.RELEASED.getStatus().equals(version.getStatus())) {
            throw exception(SYNC_VERSION_NOT_RELEASED, version.getStatus());
        }

        // 统一以 dm_dataset_item 为主表、SQL 侧 NOT EXISTS 过滤（clip_no+规范化 uri 双条件），
        // 每页返回的全是「无记录」条目，游标为条目 id（keyset）；clips 为判定清单（≤5000，必传）
        Set<String> clipNoFilter = reqVO.getClips() == null ? null : reqVO.getClips().stream()
                .map(DatasetSyncWithoutRecordReqVO.ClipItem::getClipNo)
                .filter(Objects::nonNull)
                .collect(Collectors.toSet());
        if (clipNoFilter != null && clipNoFilter.size() > WITHOUT_RECORD_CLIPS_MAX) {
            throw exception(SYNC_CLIPS_BATCH_TOO_LARGE, clipNoFilter.size());
        }

        DatasetSyncWithoutRecordRespVO resp = new DatasetSyncWithoutRecordRespVO();
        int limit = reqVO.getLimit() == null || reqVO.getLimit() <= 0
                ? 1000 : Math.min(reqVO.getLimit(), WITHOUT_RECORD_CLIPS_MAX);
        Long cursor = reqVO.getCursor();
        List<DatasetSyncWithoutRecordRespVO.ClipItem> result = new ArrayList<>();
        Long lastExaminedId = null;
        boolean reachedEnd = false;
        boolean limitHit = false;
        while (!reachedEnd) {
            int pageSize = Math.min(1000, limit - result.size());
            List<DatasetItemMapper.WithoutRecordRow> rows = datasetItemMapper.selectClipsWithoutRecord(
                    reqVO.getTenantId(), reqVO.getTargetRegion(), version.getId(),
                    cursor, clipNoFilter, pageSize);
            if (rows.size() < pageSize) {
                reachedEnd = true;
            }
            if (rows.isEmpty()) {
                break;
            }
            for (DatasetItemMapper.WithoutRecordRow row : rows) {
                DatasetSyncWithoutRecordRespVO.ClipItem clip = new DatasetSyncWithoutRecordRespVO.ClipItem();
                clip.setClipNo(row.getItemNo());
                clip.setStorageUri(row.getResolvedUri());
                result.add(clip);
                lastExaminedId = row.getItemId();
                if (result.size() >= limit) {
                    limitHit = true;
                    break;
                }
            }
            if (limitHit) {
                // 页内仍有未返回的命中行，游标停在最后一条已返回行，下批续查
                reachedEnd = false;
                break;
            }
            cursor = rows.get(rows.size() - 1).getItemId();
            lastExaminedId = cursor;
        }
        resp.setList(result);
        // next_cursor：未遍历完返回最后检查到的条目 id；已到末尾返回 null（不返回 has_more）
        resp.setNextCursor(reachedEnd ? null : lastExaminedId);
        return resp;
    }

    @Override
    public void consumeBatchTerminal(PipelineCallBackResponse message) {
        JSONObject inputs = message == null ? null : message.getInputs();
        String taskIdStr = inputs == null ? null : inputs.getString("task_id");
        Integer attempt = inputs == null ? null : inputs.getInteger("attempt");
        if (taskIdStr == null || taskIdStr.isBlank() || attempt == null) {
            log.error("[consumeBatchTerminal][消息 inputs 缺失 task_id/attempt, 拒绝整批, message:{}]",
                    JSON.toJSONString(message));
            return;
        }
        Long taskId;
        try {
            taskId = Long.parseLong(taskIdStr);
        } catch (NumberFormatException e) {
            log.error("[consumeBatchTerminal][taskId 非法: {}]", taskIdStr);
            return;
        }
        // 消息未带租户时按数据集反查补齐租户上下文：否则租户条件取不到会抛「租户标识未传递」，任务永远查不到
        if (TenantContextHolder.getTenantId() == null) {
            String datasetNo = inputs.getString("dataset_no");
            if (datasetNo == null || datasetNo.isBlank()) {
                log.error("[consumeBatchTerminal][租户缺失且消息无 dataset_no,无法定位租户,丢弃, taskId:{}]", taskId);
                return;
            }
            DatasetDO ownedDataset = TenantUtils.executeIgnore(() -> datasetMapper.selectByDatasetNo(datasetNo));
            if (ownedDataset == null || ownedDataset.getTenantId() == null) {
                log.error("[consumeBatchTerminal][按 dataset_no 未定位到数据集,丢弃, datasetNo:{}, taskId:{}]",
                        datasetNo, taskId);
                return;
            }
            TenantContextHolder.setTenantId(ownedDataset.getTenantId());
            log.info("[consumeBatchTerminal][消息租户缺失,按数据集补齐租户上下文, datasetNo:{}, tenantId:{}]",
                    datasetNo, ownedDataset.getTenantId());
        }
        DatasetSyncTaskDO task = taskMapper.selectById(taskId);
        if (task == null || Boolean.TRUE.equals(task.getDeleted())) {
            log.warn("[consumeBatchTerminal][任务不存在, taskId:{}]", taskId);
            return;
        }
        String targetRegion = inputs.getString("target_region");
        // 归属校验：不信任消息自带归属，与任务行当前 attempt/target 比对（拦截旧 attempt 迟到消息）
        if (!Objects.equals(task.getAttempt(), attempt)
                || !task.getTargetRegion().equals(targetRegion)) {
            log.warn("[consumeBatchTerminal][归属校验不通过,丢弃, taskId:{}, 任务attempt:{}, 消息attempt:{}, 消息target:{}]",
                    taskId, task.getAttempt(), attempt, targetRegion);
            return;
        }
        DatasetSyncTaskStatusEnum taskStatus = DatasetSyncTaskStatusEnum.valueOf(task.getStatus());
        if (!taskStatus.isActive()) {
            log.info("[consumeBatchTerminal][任务已终态,丢弃, taskId:{}, status:{}]", taskId, task.getStatus());
            return;
        }
        // 实例级失败回调：status=FAILED 时按 inputs.clip_no 区分单 Clip 失败与整个任务失败
        if (DatasetSyncClipStatusEnum.FAILED.getStatus().equalsIgnoreCase(message.getStatus())) {
            String clipNo = inputs.getString("clip_no");
            if (clipNo == null || clipNo.isBlank()) {
                failWholeTask(task, message);
                return;
            }
            // Clip 级回调（inputs 带 clip_no）= 进入复制阶段：仅首个回调触发一次流转
            if (taskStatus == DatasetSyncTaskStatusEnum.SCANNING) {
                taskMapper.markCopying(taskId);
            }
            persistTerminalRows(task, attempt, List.of(new DatasetSyncClipMapper.SyncResultRow(
                    clipNo.trim(), DatasetSyncClipStatusEnum.FAILED.getStatus(), resolveFailMessage(message))));
            return;
        }

        JSONObject outputs = message.getOutputs();
        if (outputs == null) {
            log.warn("[consumeBatchTerminal][消息 outputs 为空, taskId:{}]", taskId);
            return;
        }
        String clipNo = outputs.getString("clip_no");
        String clipStatus = outputs.getString("sync_status");
        if (clipNo == null || clipNo.isBlank() || clipStatus == null
                || (!DatasetSyncClipStatusEnum.SUCCEEDED.getStatus().equals(clipStatus)
                && !DatasetSyncClipStatusEnum.FAILED.getStatus().equals(clipStatus)
                && !DatasetSyncClipStatusEnum.SKIPPED.getStatus().equals(clipStatus))) {
            log.warn("[consumeBatchTerminal][消息 outputs 缺少合法 clip_no/status, taskId:{}, outputs:{}]",
                    taskId, JSON.toJSONString(outputs));
            return;
        }
        List<DatasetSyncClipMapper.SyncResultRow> rows = List.of(new DatasetSyncClipMapper.SyncResultRow(
                clipNo, clipStatus, outputs.getString("error_message")));
        // Clip 级回调（outputs 带 clip_no）= 进入复制阶段：仅首个回调触发一次流转
        if (taskStatus == DatasetSyncTaskStatusEnum.SCANNING) {
            taskMapper.markCopying(taskId);
        }
        persistTerminalRows(task, attempt, rows);
    }

    /**
     * 批量终态落库（幂等 + 明细缺失兜底 + 计数刷新），全终态时收敛/失败
     */
    private void persistTerminalRows(DatasetSyncTaskDO task, Integer attempt,
                                     List<DatasetSyncClipMapper.SyncResultRow> rows) {
        // 目标路径仅在终态为成功/跳过时补算写入（其余保持 NULL），避免未确认落目标端就展示目标路径
        List<DatasetSyncClipMapper.SyncResultRow> enriched = enrichTargetUri(task, rows);
        // 三条单表语句各自原子且带守卫/ON CONFLICT，幂等无需事务包起来（避免把明细行锁拖成长事务）
        // 幂等落库：显式限定本 attempt + 仅 PENDING 可流转（终态不回退），批量内逐条独立判断
        clipMapper.updateTerminalStatusBatch(task.getId(), attempt, enriched);
        // 明细行缺失兜底（创建时明细异步补插尚未到达该 clip）：按消息终态补建行，防状态丢失
        backfillMissingDetails(task, enriched, attempt);
        // 二次流转：兜底插入与异步补插竞态期间新出现的 PENDING 行
        clipMapper.updateTerminalStatusBatch(task.getId(), attempt, enriched);
        // 计数：refreshCounts 自带锁事务（本链路唯一必须的事务），在明细写完后执行
        refreshCounts(task.getId());
        log.info("[persistTerminalRows][批量终态落库, taskId:{}, attempt:{}, 批量条数:{}]",
                task.getId(), attempt, rows.size());

        // 全终态即收敛/失败（不等流水线实例回调）；明细为空的任务不在此处理（零明细任务创建时已 SUCCEEDED）
        // total 守卫：明细异步补插进行中 total 未达冻结条目数，不允许提前收敛
        DatasetSyncClipMapper.CountRow counts = clipMapper.aggregateCounts(task.getId());
        if ((counts.getPending() == null || counts.getPending() == 0) && detailInsertionComplete(task, counts)) {
            finishTaskByCounts(task.getId(), counts);
        }
    }

    /**
     * 目标路径补算：仅终态为 SUCCEEDED / SKIPPED 的行，按已落库的源路径现算目标路径一并写入；
     * 其余终态（FAILED 等）目标路径保持 NULL。这样「目标」列只在数据确实同步到目标端后才展示。
     */
    private List<DatasetSyncClipMapper.SyncResultRow> enrichTargetUri(
            DatasetSyncTaskDO task, List<DatasetSyncClipMapper.SyncResultRow> rows) {
        List<String> needNos = rows.stream()
                .filter(r -> DatasetSyncClipStatusEnum.SUCCEEDED.getStatus().equals(r.getStatus())
                        || DatasetSyncClipStatusEnum.SKIPPED.getStatus().equals(r.getStatus()))
                .map(DatasetSyncClipMapper.SyncResultRow::getClipNo)
                .filter(Objects::nonNull)
                .distinct()
                .collect(Collectors.toList());
        if (needNos.isEmpty()) {
            return rows;
        }
        DataBizProperties.DatasetSyncTargetConfig config = targetConfig(task.getTargetRegion());
        if (config == null || config.getBucketMapping() == null) {
            return rows;
        }
        Map<String, String> sourceUriByNo = clipMapper.selectList(new LambdaQueryWrapper<DatasetSyncClipDO>()
                        .select(DatasetSyncClipDO::getClipNo, DatasetSyncClipDO::getSourceUri)
                        .eq(DatasetSyncClipDO::getTaskId, task.getId())
                        .in(DatasetSyncClipDO::getClipNo, needNos))
                .stream()
                .filter(r -> r.getSourceUri() != null)
                .collect(Collectors.toMap(DatasetSyncClipDO::getClipNo, DatasetSyncClipDO::getSourceUri, (a, b) -> a));
        return rows.stream().map(r -> {
            String sourceUri = r.getClipNo() == null ? null : sourceUriByNo.get(r.getClipNo());
            String targetUri = sourceUri == null ? null
                    : buildTargetUri(task.getTargetRegion(), sourceUri, config.getBucketMapping());
            return new DatasetSyncClipMapper.SyncResultRow(r.getClipNo(), r.getStatus(),
                    r.getErrorMessage(), targetUri);
        }).toList();
    }

    /**
     * 整个同步任务失败：本 attempt 的 PENDING 明细全部置 FAILED，任务置 FAILED，副本保持未就绪
     */
    private void failWholeTask(DatasetSyncTaskDO task, PipelineCallBackResponse message) {
        String errorMessage = resolveFailMessage(message);
        // 单条守卫 UPDATE 自带原子性，无需事务：明细批量置 FAILED
        clipMapper.failAllPendingGuarded(task.getId(), task.getAttempt(), errorMessage);
        // 单条守卫 UPDATE，无需事务：任务置 FAILED
        taskMapper.updateStatusGuarded(task.getId(), task.getStatus(),
                DatasetSyncTaskStatusEnum.FAILED.getStatus(), errorMessage);
        // 计数：refreshCounts 自带锁事务（本链路唯一必须的事务）
        refreshCounts(task.getId());
        log.info("[consumeBatchTerminal][整任务失败, taskId:{}, attempt:{}, 原因:{}]",
                task.getId(), task.getAttempt(), errorMessage);
    }

    private String resolveFailMessage(PipelineCallBackResponse message) {
        return message.getErrorMessage() == null || message.getErrorMessage().isBlank()
                ? "流水线实例失败" : message.getErrorMessage();
    }

    /**
     * 兜底收敛：仅活动任务且明细全部终态时推进（任一失败 → FAILED；全部成功/跳过 → 收敛）
     */
    @Override
    public void convergeTaskIfComplete(Long taskId) {
        DatasetSyncTaskDO task = taskMapper.selectById(taskId);
        if (task == null || !DatasetSyncTaskStatusEnum.valueOf(task.getStatus()).isActive()) {
            return;
        }
        DatasetSyncClipMapper.CountRow counts = clipMapper.aggregateCounts(taskId);
        long pending = counts.getPending() == null ? 0 : counts.getPending();
        long failed = counts.getFailed() == null ? 0 : counts.getFailed();
        if (pending > 0) {
            return;
        }
        // 明细完整守卫：异步落库中断导致明细行缺失时不允许收敛，否则会在一条未确认的情况下写成功标记
        if (!detailInsertionComplete(task, counts)) {
            log.warn("[convergeTaskIfComplete][明细未落库完整,不收敛, taskId:{}, total:{}, expect:{}]",
                    taskId, counts.getTotal(), task.getTotalClipCount());
            return;
        }
        if (failed > 0) {
            taskMapper.updateStatusGuarded(taskId, task.getStatus(),
                    DatasetSyncTaskStatusEnum.FAILED.getStatus(), failed + " 个 Clip 同步失败");
            log.info("[convergeTaskIfComplete][任务失败, taskId:{}, failed:{}]", taskId, failed);
            return;
        }
        try {
            convergeTask(task);
        } catch (Exception e) {
            // 标记写入失败可幂等重试：任务保持同步中，由兜底任务下轮重试收敛
            log.error("[convergeTaskIfComplete][收敛失败（标记写入/事务），任务保持同步中待重试, taskId:{}]", taskId, e);
        }
    }

    /**
     * 全部明细终态后的任务推进：任一失败 → FAILED；全部成功/跳过 → 收敛（写标记 + 副本 AVAILABLE）
     */
    private void finishTaskByCounts(Long taskId, DatasetSyncClipMapper.CountRow counts) {
        DatasetSyncTaskDO task = taskMapper.selectById(taskId);
        if (task == null || !DatasetSyncTaskStatusEnum.valueOf(task.getStatus()).isActive()) {
            return;
        }
        long failed = counts.getFailed() == null ? 0 : counts.getFailed();
        if (failed > 0) {
            taskMapper.updateStatusGuarded(taskId, task.getStatus(),
                    DatasetSyncTaskStatusEnum.FAILED.getStatus(), failed + " 个 Clip 同步失败");
            log.info("[finishTaskByCounts][任务失败, taskId:{}, failed:{}]", taskId, failed);
            return;
        }
        try {
            convergeTask(task);
        } catch (Exception e) {
            // 标记写入失败可幂等重试：任务保持同步中，由消费后续批次/兜底任务重试收敛
            log.error("[finishTaskByCounts][收敛失败（标记写入/事务），任务保持同步中待重试, taskId:{}]", taskId, e);
        }
    }

    /**
     * 任务成功收敛：目标存储写 _SYNC_SUCCESS + 同事务任务置 SUCCEEDED、副本置 AVAILABLE。
     * 标记写入幂等可重试；标记成功但 DB 失败 → 下次重试收敛。
     */
    private void convergeTask(DatasetSyncTaskDO task) {
        DatasetVersionDO version = datasetVersionMapper.selectById(task.getVersionId());
        DatasetDO dataset = datasetMapper.selectById(task.getDatasetId());
        if (version == null || dataset == null) {
            log.error("[convergeTask][版本/数据集不存在, taskId:{}]", task.getId());
            return;
        }
        DataBizProperties.DatasetSyncTargetConfig config = targetConfig(task.getTargetRegion());
        String assetBucket = bosUtil.getBucketName(version.getManifestUri());
        String targetBucket = config == null || config.getBucketMapping() == null
                ? null : config.getBucketMapping().get(assetBucket);
        if (targetBucket == null) {
            throw new IllegalStateException("目标桶映射缺失: " + task.getTargetRegion() + ", " + assetBucket);
        }
        long clipCount = task.getTotalClipCount() == null ? 0 : task.getTotalClipCount();
        String marker = SyncSuccessMarker.buildMarker(dataset.getDatasetNo(), version.getVersionNo(),
                task.getTargetRegion(), task.getTaskNo(), task.getManifestChecksum(), clipCount);
        ObjectStorageUtil client = objectStorageUtilFactory.getByScheme(config.getScheme());
        client.putString(targetBucket, SyncSuccessMarker.markerKey(versionDirKey(version.getManifestUri())), marker);

        transactionTemplate.executeWithoutResult(status -> {
            int updated = taskMapper.updateStatusGuarded(task.getId(), task.getStatus(),
                    DatasetSyncTaskStatusEnum.SUCCEEDED.getStatus(), null);
            // 仅任务确实从活动态推进为成功时才置副本可用，避免取消/并发收敛后仍暴露可用副本
            if (updated > 0) {
                replicaMapper.updateAvailable(task.getReplicaId(), task.getId(), LocalDateTime.now());
            }
        });
        log.info("[convergeTask][任务收敛成功, taskId:{}, taskNo:{}, target:{}, clipCount:{}]",
                task.getId(), task.getTaskNo(), task.getTargetRegion(), clipCount);
    }

    // ========== 内部辅助 ==========

    private DataBizProperties.DatasetSyncTargetConfig targetConfig(String targetRegion) {
        Map<String, DataBizProperties.DatasetSyncTargetConfig> targets = dataBizProperties.getDatasetSyncTargets();
        return targets == null ? null : targets.get(targetRegion);
    }

    private List<String> targetRegions() {
        Map<String, DataBizProperties.DatasetSyncTargetConfig> targets = dataBizProperties.getDatasetSyncTargets();
        return targets == null ? Collections.emptyList() : new ArrayList<>(targets.keySet());
    }

    /**
     * 任务号：SYNC-yyyyMMdd-当日递增序号（Redis 计数；key 丢失时以 DB 当日最大序号初始化）
     */
    private String generateTaskNo() {
        String date = java.time.LocalDate.now().format(java.time.format.DateTimeFormatter.BASIC_ISO_DATE);
        RAtomicLong counter = redissonClient.getAtomicLong(
                RedisKeyConstants.DATASET_SYNC_TASK_NO_SEQ_PREFIX + date);
        if (!counter.isExists()) {
            long dbMax = taskMapper.selectMaxTaskNoSeq("SYNC-" + date + "-%");
            counter.compareAndSet(0, dbMax);
            counter.expire(java.time.Duration.ofDays(2));
        }
        long seq = counter.incrementAndGet();
        return "SYNC-" + date + "-" + String.format("%04d", seq);
    }

    private DatasetSyncTaskDO buildTaskDO(Long tenantId, DatasetVersionDO version, DatasetDO dataset,
                                          String targetRegion, DataBizProperties.DatasetSyncTargetConfig config) {
        DatasetSyncTaskDO task = new DatasetSyncTaskDO();
        task.setTaskNo(generateTaskNo());
        task.setTenantId(tenantId);
        task.setDatasetId(version.getDatasetId());
        task.setVersionId(version.getId());
        task.setTargetRegion(targetRegion);
        task.setDatasetUri(buildDatasetUri(version));
        task.setManifestChecksum(version.getManifestChecksum());
        task.setStorageConfigSnapshot(buildSnapshot(config));
        task.setAttempt(1);
        task.setStatus(DatasetSyncTaskStatusEnum.SCANNING.getStatus());
        task.setStartTime(LocalDateTime.now());
        Long loginUserId = SecurityFrameworkUtils.getLoginUserId();
        String operator = loginUserId == null ? null : String.valueOf(loginUserId);
        task.setCreator(operator);
        task.setUpdater(operator);
        return task;
    }

    /**
     * 版本目录 URI（items.parquet 上一级，不带文件名），形如 bos:/bucket/datasets/{datasetNo}/{versionNo}/
     */
    private String buildDatasetUri(DatasetVersionDO version) {
        String bucket = bosUtil.getBucketName(version.getManifestUri());
        String dirKey = versionDirKey(version.getManifestUri());
        return bosUtil.buildStoragePath(bucket, dirKey);
    }

    /**
     * manifestUri 的 object key 取父目录：datasets/{datasetNo}/{versionNo}
     */
    private String versionDirKey(String manifestUri) {
        String key = bosUtil.getPathNoBucket(manifestUri);
        int lastSlash = key.lastIndexOf('/');
        return lastSlash > 0 ? key.substring(0, lastSlash) : key;
    }

    /**
     * 存储配置快照（不含明文密钥），冻结到副本/任务；配置变更导致快照不一致时副本置未就绪
     */
    private String buildSnapshot(DataBizProperties.DatasetSyncTargetConfig config) {
        ObjectStorageProperties.ClientConfig client = objectStorageUtilFactory.clientConfig(config.getScheme());
        JSONObject snapshot = new JSONObject(true);
        snapshot.put("endpoint", client == null ? null : client.getEndpoint());
        snapshot.put("region", client == null ? null : client.getRegion());
        snapshot.put("path_style_access", client != null && Boolean.TRUE.equals(client.getPathStyleAccess()));
        snapshot.put("bucket_mapping", config.getBucketMapping());
        return snapshot.toJSONString();
    }

    private DatasetVersionReplicaDO getOrCreateReplica(Long tenantId, DatasetVersionDO version, Long datasetId,
                                                       String targetRegion, String snapshot) {
        DatasetVersionReplicaDO replica = replicaMapper.selectByUniqueKey(tenantId, version.getId(), targetRegion);
        if (replica != null) {
            if (!snapshot.equals(replica.getStorageConfigSnapshot())) {
                // 环境配置变更：副本置未就绪并清空成功指针，需重新同步
                replicaMapper.resetToNotAvailable(replica.getId());
                replica.setStatus(DatasetVersionReplicaStatusEnum.NOT_AVAILABLE.getStatus());
                log.info("[getOrCreateReplica][存储配置快照不一致,副本重置未就绪, replicaId:{}, target:{}]",
                        replica.getId(), targetRegion);
            }
            return replica;
        }
        DatasetVersionReplicaDO created = new DatasetVersionReplicaDO();
        created.setTenantId(tenantId);
        created.setVersionId(version.getId());
        created.setDatasetId(datasetId);
        created.setTargetRegion(targetRegion);
        created.setManifestChecksum(version.getManifestChecksum());
        created.setStorageConfigSnapshot(snapshot);
        created.setStatus(DatasetVersionReplicaStatusEnum.NOT_AVAILABLE.getStatus());
        Long loginUserId = SecurityFrameworkUtils.getLoginUserId();
        String operator = loginUserId == null ? null : String.valueOf(loginUserId);
        created.setCreator(operator);
        created.setUpdater(operator);
        try {
            replicaMapper.insert(created);
            return created;
        } catch (DuplicateKeyException e) {
            return replicaMapper.selectByUniqueKey(tenantId, version.getId(), targetRegion);
        }
    }

    /**
     * 快速路径：读目标版本目录 _SYNC_SUCCESS 并逐字段校验。
     * 读取报错 ≠ 无标记：返回 false 照常走流水线，由节点一兜底重判。
     */
    private boolean fastPathMarkerValid(DataBizProperties.DatasetSyncTargetConfig config, DatasetVersionDO version,
                                        DatasetDO dataset, String targetRegion, int itemCount) {
        try {
            String assetBucket = bosUtil.getBucketName(version.getManifestUri());
            String targetBucket = config.getBucketMapping().get(assetBucket);
            if (targetBucket == null) {
                log.warn("[fastPathMarkerValid][源桶未配置目标映射,跳过快速路径, bucket:{}, target:{}]",
                        assetBucket, targetRegion);
                return false;
            }
            ObjectStorageUtil client = objectStorageUtilFactory.getByScheme(config.getScheme());
            String marker = client.getString(targetBucket, SyncSuccessMarker.markerKey(versionDirKey(version.getManifestUri())));
            boolean valid = SyncSuccessMarker.isValid(marker, dataset.getDatasetNo(), version.getVersionNo(),
                    targetRegion, version.getManifestChecksum(), itemCount);
            if (!valid && marker != null) {
                log.info("[fastPathMarkerValid][_SYNC_SUCCESS 存在但内容不匹配,走流水线流程, datasetNo:{}, versionNo:{}]",
                        dataset.getDatasetNo(), version.getVersionNo());
            }
            return valid;
        } catch (Exception e) {
            log.warn("[fastPathMarkerValid][读取_SYNC_SUCCESS报错(≠无标记),走流水线流程, datasetNo:{}, versionNo:{}, 原因:{}]",
                    dataset.getDatasetNo(), version.getVersionNo(), e.getMessage());
            return false;
        }
    }

    /**
     * 明细落库：直接读 dm_dataset_item（version + item_type=CLIP），游标分批遍历；
     * storage_uri 非空直接用，为空查 dm_clip.clip_path 兜底；解析失败/映射缺失行落 FAILED 不静默跳过；
     * 异步执行，每批前检查任务 attempt 是否变更（已被重试则退出）或任务是否已终态
     */
    private void insertClipDetails(DatasetSyncTaskDO task, DatasetVersionDO version,
                                   DataBizProperties.DatasetSyncTargetConfig config, String targetRegion,
                                   int attempt, String creator) {
        RLock lock = redissonClient.getLock(RedisKeyConstants.LOCK_DATASET_SYNC_TASK_PREFIX
                + task.getTenantId() + ":" + task.getVersionId() + ":" + targetRegion);
        Long cursor = 0L;
        while (true) {
            // 每批在任务锁内「检查 attempt + 插入本批」：与 retry 的 resetForRetry 串行，
            // 消除「检查通过后、插入前」被 retry 抢先递增 attempt 的窗口，杜绝旧 attempt 脏行。
            // 有限等待：拿不到锁即终止本轮补插，缺失行交由回调 backfillMissingDetails / 兜底任务兜底
            boolean locked;
            try {
                locked = lock.tryLock(LOCK_WAIT_SECONDS, TimeUnit.SECONDS);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                return;
            }
            if (!locked) {
                log.warn("[insertClipDetails][获取任务锁超时,终止本轮补插, taskId:{}, attempt:{}]",
                        task.getId(), attempt);
                return;
            }
            try {
                DatasetSyncTaskDO current = taskMapper.selectById(task.getId());
                if (current == null
                        || !Objects.equals(current.getAttempt(), attempt)
                        || !DatasetSyncTaskStatusEnum.valueOf(current.getStatus()).isActive()) {
                    log.info("[insertClipDetails][明细补插终止, taskId:{}, attempt:{}, status:{}]",
                            task.getId(), attempt, current == null ? null : current.getStatus());
                    return;
                }
                List<DatasetItemDO> items = datasetItemMapper.selectClipListByVersionId(
                        version.getId(), cursor, DETAIL_PAGE_SIZE);
                if (items.isEmpty()) {
                    return;
                }
                cursor = items.get(items.size() - 1).getId();
                clipMapper.insertBatchIgnoreConflict(
                        buildDetailRows(task, items, config, targetRegion, creator, attempt));
                if (items.size() < DETAIL_PAGE_SIZE) {
                    return;
                }
            } finally {
                lock.unlock();
            }
        }
    }

    /**
     * 明细行构建：源/目标路径解析，失败行落 FAILED；回调兜底场景由调用方覆盖终态状态
     */
    private List<DatasetSyncClipDO> buildDetailRows(DatasetSyncTaskDO task, List<DatasetItemDO> items,
                                                    DataBizProperties.DatasetSyncTargetConfig config,
                                                    String targetRegion, String creator, int attempt) {
        // 源路径兜底：storage_uri 为空的条目批量反查 clip_path
        List<Long> needResolveRefIds = items.stream()
                .filter(item -> item.getStorageUri() == null || item.getStorageUri().isBlank())
                .map(DatasetItemDO::getItemRefId)
                .filter(Objects::nonNull)
                .collect(Collectors.toList());
        Map<Long, String> clipPathMap = needResolveRefIds.isEmpty() ? Map.of()
                : clipMapperSource.selectList(new LambdaQueryWrapper<ClipDO>()
                        .select(ClipDO::getId, ClipDO::getClipPath)
                        .in(ClipDO::getId, needResolveRefIds))
                .stream()
                .filter(clip -> clip.getClipPath() != null)
                .collect(Collectors.toMap(ClipDO::getId, ClipDO::getClipPath, (a, b) -> a));

        List<DatasetSyncClipDO> rows = new ArrayList<>(items.size());
        for (DatasetItemDO item : items) {
            String sourceUri = item.getStorageUri() == null || item.getStorageUri().isBlank()
                    ? (item.getItemRefId() == null ? null : clipPathMap.get(item.getItemRefId()))
                    : item.getStorageUri();
            sourceUri = sourceUri == null ? null : normalizeStorageUri(sourceUri);

            DatasetSyncClipDO row = new DatasetSyncClipDO();
            row.setTenantId(task.getTenantId());
            row.setTaskId(task.getId());
            row.setTargetRegion(targetRegion);
            row.setClipNo(item.getItemNo());
            row.setAttempt(attempt);
            row.setTotalBytes(item.getItemSizeBytes());
            row.setCreator(creator);
            if (sourceUri == null) {
                row.setStatus(DatasetSyncClipStatusEnum.FAILED.getStatus());
                row.setErrorMessage("源路径解析失败");
            } else {
                // 目标路径不在创建时落库：仅在回调确认 SUCCEEDED / SKIPPED 后写入（见 enrichTargetUri），
                // 否则未同步的条目也会展示目标路径，用户会误以为已同步完成
                if (buildTargetUri(targetRegion, sourceUri, config.getBucketMapping()) == null) {
                    row.setStatus(DatasetSyncClipStatusEnum.FAILED.getStatus());
                    row.setErrorMessage("目标桶映射缺失");
                } else {
                    row.setStatus(DatasetSyncClipStatusEnum.PENDING.getStatus());
                    row.setSourceUri(sourceUri);
                }
            }
            rows.add(row);
        }
        return rows;
    }

    /**
     * 明细异步落库：任务行先落库、流水线先行提交，明细分批补插；
     * 插完刷新计数，若流水线已先行全终态（回调侧被 total 守卫拦下未收敛）则由此收敛。
     * 异步线程需显式注入租户上下文（MDC 装饰器不透传租户）。
     */
    private void submitDetailInsertAsync(DatasetSyncTaskDO task, DatasetVersionDO version,
                                         DataBizProperties.DatasetSyncTargetConfig config,
                                         String targetRegion, int attempt, String creator) {
        Long taskId = task.getId();
        Long tenantId = task.getTenantId();
        datasetSyncDetailExecutor.execute(() -> {
            TenantContextHolder.setTenantId(tenantId);
            try {
                insertClipDetails(task, version, config, targetRegion, attempt, creator);
                refreshCounts(taskId);
                DatasetSyncClipMapper.CountRow counts = clipMapper.aggregateCounts(taskId);
                if (counts.getPending() == null || counts.getPending() == 0) {
                    finishTaskByCounts(taskId, counts);
                }
            } catch (Exception e) {
                log.error("[submitDetailInsertAsync][明细异步落库失败, taskId:{}]", taskId, e);
                taskMapper.failIfActive(taskId, "明细落库失败：" + e.getMessage());
            } finally {
                TenantContextHolder.clear();
            }
        });
    }

    /**
     * 回调兜底：明细行不存在（异步补插尚未到达该 clip）时按消息终态补建行；
     * 源路径解析失败的行保持 FAILED 语义，不被消息状态覆盖；行已存在则 ON CONFLICT 跳过
     */
    private void backfillMissingDetails(DatasetSyncTaskDO task, List<DatasetSyncClipMapper.SyncResultRow> rows,
                                        Integer attempt) {
        List<String> clipNos = rows.stream()
                .map(DatasetSyncClipMapper.SyncResultRow::getClipNo)
                .filter(Objects::nonNull)
                .distinct()
                .collect(Collectors.toList());
        if (clipNos.isEmpty()) {
            return;
        }
        List<DatasetSyncClipDO> existing = clipMapper.selectList(new LambdaQueryWrapper<DatasetSyncClipDO>()
                .select(DatasetSyncClipDO::getClipNo)
                .eq(DatasetSyncClipDO::getTaskId, task.getId())
                .in(DatasetSyncClipDO::getClipNo, clipNos));
        Set<String> existingNos = existing.stream()
                .map(DatasetSyncClipDO::getClipNo)
                .collect(Collectors.toSet());
        List<String> missing = clipNos.stream()
                .filter(no -> !existingNos.contains(no))
                .collect(Collectors.toList());
        if (missing.isEmpty()) {
            return;
        }
        List<DatasetItemDO> items = datasetItemMapper.selectListByVersionIdAndItemNos(task.getVersionId(), missing);
        if (items.isEmpty()) {
            log.warn("[backfillMissingDetails][兜底条目在版本下均不存在, taskId:{}, clipNos:{}]", task.getId(), missing);
            return;
        }
        Set<String> resolvedNos = items.stream().map(DatasetItemDO::getItemNo).collect(Collectors.toSet());
        if (resolvedNos.size() < missing.size()) {
            log.warn("[backfillMissingDetails][部分兜底条目未匹配到版本条目, taskId:{}, clipNos:{}]",
                    task.getId(), missing.stream().filter(no -> !resolvedNos.contains(no))
                            .collect(Collectors.toList()));
        }
        DataBizProperties.DatasetSyncTargetConfig config = targetConfig(task.getTargetRegion());
        if (config == null) {
            log.warn("[backfillMissingDetails][目标配置缺失,跳过兜底, taskId:{}]", task.getId());
            return;
        }
        Map<String, DatasetSyncClipMapper.SyncResultRow> resultByClipNo = rows.stream()
                .collect(Collectors.toMap(DatasetSyncClipMapper.SyncResultRow::getClipNo, r -> r, (a, b) -> a));
        List<DatasetSyncClipDO> backfillRows = buildDetailRows(task, items, config, task.getTargetRegion(),
                null, attempt == null ? task.getAttempt() : attempt);
        for (DatasetSyncClipDO row : backfillRows) {
            DatasetSyncClipMapper.SyncResultRow result = resultByClipNo.get(row.getClipNo());
            if (result == null || DatasetSyncClipStatusEnum.FAILED.getStatus().equals(row.getStatus())) {
                continue;
            }
            row.setStatus(result.getStatus());
            row.setErrorMessage(result.getErrorMessage());
            // 目标路径由本行已解析的源路径现算：明细行缺失时 enrichTargetUri 反查不到源路径，
            // 直接用消息里的 targetUri 会是 null，成功/跳过行会违反 chk_sync_clip_success
            row.setTargetUri(buildTargetUri(task.getTargetRegion(), row.getSourceUri(), config.getBucketMapping()));
        }
        clipMapper.insertBatchIgnoreConflict(backfillRows);
        log.info("[backfillMissingDetails][兜底补建终态明细, taskId:{}, 补建条数:{}]",
                task.getId(), backfillRows.size());
    }

    /**
     * 明细是否已补插完整：total 达到创建时冻结的条目数。
     * 异步补插进行中 pending 可能为 0（已插行均终态），无此守卫会误判全终态提前收敛
     */
    private boolean detailInsertionComplete(DatasetSyncTaskDO task, DatasetSyncClipMapper.CountRow counts) {
        long total = counts.getTotal() == null ? 0 : counts.getTotal();
        return task.getTotalClipCount() == null || total >= task.getTotalClipCount();
    }

    private String currentUserId() {
        Long loginUserId = SecurityFrameworkUtils.getLoginUserId();
        return loginUserId == null ? null : String.valueOf(loginUserId);
    }

    /**
     * 目标完整根目录：源桶按映射换目标桶、key 不变，scheme 取目标区域配置（oss/s3/bos）；
     * 组装统一走 {@link StoragePathUtil#buildUri}，无桶映射或未知目标区域返回 null（调用方落 FAILED）
     */
    private String buildTargetUri(String targetRegion, String normalizedSourceUri, Map<String, String> bucketMapping) {
        String bucket = bosUtil.getBucketName(normalizedSourceUri);
        String key = bosUtil.getPathNoBucket(normalizedSourceUri);
        String targetBucket = bucket == null ? null : bucketMapping.get(bucket);
        DataBizProperties.DatasetSyncTargetConfig target = targetConfig(targetRegion);
        String scheme = target == null ? null : target.getScheme();
        return StoragePathUtil.buildUri(scheme, targetBucket, key);
    }

    /**
     * 解析目标桶：取版本下首个 clip 条目（storage_uri 为空时兜底 dm_clip.clip_path）的源桶，
     * 经目标区域 bucketMapping 映射（与明细行 buildTargetUri 同一口径）
     */
    private String resolveTargetBucket(DatasetVersionDO version, String targetRegion) {
        List<DatasetItemDO> items = datasetItemMapper.selectClipListByVersionId(version.getId(), 0L, 1);
        if (items.isEmpty()) {
            throw new IllegalStateException("版本下无 clip 条目, 无法解析目标桶, versionId:" + version.getId());
        }
        DatasetItemDO item = items.get(0);
        String sourceUri = item.getStorageUri() == null || item.getStorageUri().isBlank()
                ? null : item.getStorageUri();
        if (sourceUri == null && item.getItemRefId() != null) {
            ClipDO clip = clipMapperSource.selectById(item.getItemRefId());
            sourceUri = clip == null ? null : clip.getClipPath();
        }
        if (sourceUri == null) {
            throw new IllegalStateException("条目源路径解析失败, 无法解析目标桶, itemId:" + item.getId());
        }
        String bucket = bosUtil.getBucketName(normalizeStorageUri(sourceUri));
        DataBizProperties.DatasetSyncTargetConfig config = targetConfig(targetRegion);
        String targetBucket = bucket == null || config == null || config.getBucketMapping() == null
                ? null : config.getBucketMapping().get(bucket);
        if (targetBucket == null) {
            throw new IllegalStateException("目标桶映射缺失: " + targetRegion + ", " + bucket);
        }
        return targetBucket;
    }

    /**
     * URI 规范化：统一 scheme 前缀、目录补单个尾斜杠，与入库拦截器（StoragePathInterceptor）共用同一口径；
     * 明细成功记录比对与未同步判定 SQL 依赖此口径，改动必须三处同步。
     */
    private String normalizeStorageUri(String uri) {
        return StoragePathUtil.normalizeDirectory(uri.trim());
    }


    /**
     * 从明细聚合重算任务四计数（单一事实来源）；total_clip_count 保持创建时冻结值不回写。
     * 本方法是唯一的任务行加锁点：先 FOR UPDATE 锁任务行再聚合回写，锁窗口只覆盖「聚合 + 回写」两步。
     * 并发终态回调下「读快照 → 写计数」不被保证读到彼此，会出现读到旧快照的线程最后写入而覆盖真实值
     * （丢失更新）；锁行后所有写者排队，聚合时必见前序已提交明细，故明细更新本身无需与该锁同事务。
     */
    private void refreshCounts(Long taskId) {
        transactionTemplate.executeWithoutResult(status -> {
            taskMapper.lockByIdForUpdate(taskId);
            DatasetSyncClipMapper.CountRow counts = clipMapper.aggregateCounts(taskId);
            taskMapper.updateCounts(taskId,
                    counts.getSkipped() == null ? 0 : counts.getSkipped(),
                    counts.getPending() == null ? 0 : counts.getPending(),
                    counts.getSucceeded() == null ? 0 : counts.getSucceeded(),
                    counts.getFailed() == null ? 0 : counts.getFailed(),
                    counts.getCancelled() == null ? 0 : counts.getCancelled());
        });
    }

    /**
     * 提交同步流水线（task_id+attempt 幂等）；提交成功 → 记录实例编码；
     * 提交失败 → 任务置 FAILED（可重试：重试会 attempt+1 重新提交）。
     * SCANNING→COPYING 不在此触发，由首个 Clip 级回调（input.clip_no）经 markCopying 流转。
     */
    private void submitPipeline(DatasetSyncTaskDO task) {
        try {
            DatasetVersionDO version = datasetVersionMapper.selectById(task.getVersionId());
            DatasetDO dataset = datasetMapper.selectById(task.getDatasetId());
            DatasetSyncPipelineRequest request = new DatasetSyncPipelineRequest();
            request.setPipelineId(dataBizProperties.getDatasetSyncPipelineId());
            request.setTenantId(task.getTenantId());
            request.setTaskId(String.valueOf(task.getId()));
            request.setAttempt(task.getAttempt());
            request.setTargetRegion(task.getTargetRegion());
            request.setDatasetNo(dataset.getDatasetNo());
            request.setVersionNo(version.getVersionNo());
            // 出口统一兜底：无论库中历史值如何，传给流水线的 URI 一律单斜杠
            request.setDatasetUri(BosUtil.normalizePrefix(task.getDatasetUri()));
            request.setTargetBucket(resolveTargetBucket(version, task.getTargetRegion()));
            PipelineRunRemoteResponse response = pipelineService.start(request);
            taskMapper.updateInstanceCode(task.getId(), response.instanceCode());
            log.info("[submitPipeline][同步流水线提交成功, taskId:{}, attempt:{}, instanceCode:{}]",
                    task.getId(), task.getAttempt(), response.instanceCode());
        } catch (Exception e) {
            log.error("[submitPipeline][同步流水线提交失败, taskId:{}]", task.getId(), e);
            taskMapper.updateStatusGuarded(task.getId(), task.getStatus(),
                    DatasetSyncTaskStatusEnum.FAILED.getStatus(), "流水线提交失败：" + e.getMessage());
        }
    }

    private DatasetSyncTaskCreateRespVO buildCreateResp(DatasetSyncTaskDO task, boolean existed) {
        DatasetSyncTaskCreateRespVO resp = new DatasetSyncTaskCreateRespVO();
        resp.setTaskId(task.getId());
        resp.setTaskNo(task.getTaskNo());
        resp.setExisted(existed);
        return resp;
    }

    private DatasetSyncTaskRespVO buildTaskResp(DatasetSyncTaskDO task) {
        DatasetSyncTaskRespVO vo = new DatasetSyncTaskRespVO();
        vo.setId(task.getId());
        vo.setTaskNo(task.getTaskNo());
        vo.setReplicaId(task.getReplicaId());
        vo.setDatasetId(task.getDatasetId());
        vo.setVersionId(task.getVersionId());
        vo.setTargetRegion(task.getTargetRegion());
        vo.setDatasetUri(BosUtil.normalizePrefix(task.getDatasetUri()));
        vo.setPipelineInstanceCode(task.getPipelineInstanceCode());
        vo.setAttempt(task.getAttempt());
        vo.setStatus(task.getStatus());
        vo.setTotalClipCount(task.getTotalClipCount());
        vo.setSkippedCount(task.getSkippedCount());
        vo.setPendingCount(task.getPendingCount());
        vo.setSucceededCount(task.getSucceededCount());
        vo.setFailedCount(task.getFailedCount());
        vo.setCancelledCount(task.getCancelledCount());
        vo.setErrorMessage(task.getErrorMessage());
        vo.setStartTime(task.getStartTime());
        vo.setFinishTime(task.getFinishTime());
        vo.setCreateTime(task.getCreateTime());
        vo.setCreator(task.getCreator());
        return vo;
    }

    /**
     * 批量填充创建人昵称（creator 存登录用户 ID）；RPC 失败不影响主流程，creatorName 为空
     */
    private void fillCreatorNames(List<DatasetSyncTaskRespVO> tasks) {
        if (tasks == null || tasks.isEmpty()) {
            return;
        }
        Set<Long> userIds = new HashSet<>();
        for (DatasetSyncTaskRespVO task : tasks) {
            Long userId = parseUserId(task.getCreator());
            if (userId != null) {
                userIds.add(userId);
            }
        }
        if (userIds.isEmpty()) {
            return;
        }
        Map<Long, String> nicknameMap = loadUserNicknames(userIds);
        for (DatasetSyncTaskRespVO task : tasks) {
            Long userId = parseUserId(task.getCreator());
            if (userId != null) {
                task.setCreatorName(nicknameMap.get(userId));
            }
        }
    }

    private Map<Long, String> loadUserNicknames(Set<Long> userIds) {
        try {
            CommonResult<List<PortalUserResp>> result = portalUserFeignClient.getUserList(userIds);
            if (result == null || !result.isSuccess() || result.getData() == null) {
                log.warn("[loadUserNicknames][查询用户昵称失败 result={}]", result);
                return new HashMap<>();
            }
            return result.getData().stream()
                    .filter(u -> u.getId() != null)
                    .collect(Collectors.toMap(PortalUserResp::getId,
                            u -> u.getNickname() == null ? "" : u.getNickname(), (a, b) -> a));
        } catch (Exception e) {
            log.warn("[loadUserNicknames][查询用户昵称异常 userIds={}]", userIds, e);
            return new HashMap<>();
        }
    }

    private static Long parseUserId(String creator) {
        if (!StringUtils.hasText(creator)) {
            return null;
        }
        try {
            return Long.valueOf(creator.trim());
        } catch (NumberFormatException e) {
            return null;
        }
    }
}

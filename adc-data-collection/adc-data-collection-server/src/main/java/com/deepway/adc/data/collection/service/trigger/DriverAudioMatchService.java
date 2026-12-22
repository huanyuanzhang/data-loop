package com.deepway.adc.data.collection.service.trigger;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.deepway.adc.data.collection.dal.dataobject.trigger.TriggerEventDO;
import com.deepway.adc.data.collection.dal.postgresql.trigger.TriggerEventMapper;
import com.deepway.adc.data.collection.framework.driveraudio.config.DriverAudioProperties;
import com.deepway.adc.data.collection.framework.driveraudio.core.DriverAudioFeignClient;
import com.deepway.adc.data.collection.framework.driveraudio.vo.DriverAudioPageData;
import com.deepway.adc.data.collection.framework.driveraudio.vo.DriverAudioRecordVO;
import com.deepway.adc.data.collection.framework.driveraudio.vo.DriverAudioResult;
import com.deepway.adc.data.collection.framework.pingcode.config.PingCodeProperties;
import com.deepway.adc.data.collection.framework.pingcode.core.PingCodeFeignClient;
import com.deepway.adc.data.collection.framework.pingcode.core.ProjectWorkItemResp;
import com.deepway.adc.data.collection.framework.pingcode.core.WorkItemReq;
import com.deepway.adc.data.collection.util.BosUtil;
import com.baidubce.services.bos.BosClient;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.*;
import java.util.stream.Collectors;

/**
 * 驾驶员语音匹配服务。
 * <p>
 * 根据事件的车辆 ID（VIN）和触发时间，调用 autodrive-data-platform 的语音查询接口，
 * 匹配对应时间窗口内的语音记录，并将关键信息存储为 JSON 到事件的 audioRecordsJson 字段。
 * <p>
 * 匹配策略：定时任务取最近 N 条未匹配事件，调用一次语音平台查询接口，
 * 在内存中按 VIN 分组、再按时间窗口完成事件与语音的匹配。
 * <p>
 * audioRecordsJson 字段状态约定：
 * <ul>
 *   <li>{@code null} — 尚未匹配过</li>
 *   <li>空数组 {@code []} — 已匹配但无结果</li>
 *   <li>非空数组 — 已匹配到语音记录</li>
 * </ul>
 * <p>
 * 调用方式通过 Feign Client 访问 autodrive-data-platform 语音查询接口。
 */
@Service
@RequiredArgsConstructor
@Slf4j
public class DriverAudioMatchService {

    private static final DateTimeFormatter DATE_TIME_FORMATTER = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss");

    private static final int PRESIGN_EXPIRATION_SECONDS = -1;

    /** 语音平台分页查询每页条数 */
    private static final int AUDIO_PAGE_SIZE = 100;

    /** 语音匹配仅扫描最近 12 小时的事件 */
    private static final int RECENT_EVENT_QUERY_HOURS = 12;

    private final DriverAudioProperties audioProperties;
    private final TriggerEventMapper triggerEventMapper;
    private final BosUtil bosUtil;
    private final DriverAudioFeignClient driverAudioFeignClient;
    private final PingCodeFeignClient pingCodeFeignClient;
    private final PingCodeProperties pingCodeProperties;

    /**
     * 定时任务入口：批量匹配最近未匹配事件的语音记录。
     */
    public void batchMatchUnmatchedEvents() {
        List<TriggerEventDO> events = queryRecentUnmatchedEvents();
        if (events.isEmpty()) {
            return;
        }
        log.info("batchMatchUnmatchedEvents,开始批量语音匹配,待处理事件数={}", events.size());

        List<DriverAudioRecordVO> allAudioRecords = queryAllAudioRecords();
        log.info("batchMatchUnmatchedEvents,语音平台查询完成,语音记录总数={}", allAudioRecords.size());

        Map<String, List<DriverAudioRecordVO>> audioByVin = allAudioRecords.stream()
                .filter(r -> r.getVin() != null)
                .collect(Collectors.groupingBy(DriverAudioRecordVO::getVin));

        int matchedCount = 0;
        int failCount = 0;
        for (TriggerEventDO event : events) {
            try {
                List<DriverAudioRecordVO> candidates = audioByVin.getOrDefault(event.getVehicleId(), Collections.emptyList());
                List<DriverAudioRecordVO> matched = matchEventWithAudioRecords(event, candidates);
                if (!matched.isEmpty()) {
                    updateAudioRecords(event.getId(), matched);
                    syncAudioDataAddressToPingCode(event, matched);
                    matchedCount++;
                }
            } catch (Exception e) {
                failCount++;
                log.warn("batchMatchUnmatchedEvents,单个事件匹配失败,eventId={},Exception={}", event.getEventId(), e.getMessage(), e);
            }
        }
        log.info("batchMatchUnmatchedEvents,批量语音匹配完成,总数={},匹配到={},失败={}",
                events.size(), matchedCount, failCount);
    }

    private List<TriggerEventDO> queryRecentUnmatchedEvents() {
        LocalDateTime retentionBefore = LocalDateTime.now().minusHours(RECENT_EVENT_QUERY_HOURS);
        return triggerEventMapper.selectList(
                new LambdaQueryWrapper<TriggerEventDO>()
                        .select(TriggerEventDO::getId,
                                TriggerEventDO::getEventId,
                                TriggerEventDO::getVehicleId,
                                TriggerEventDO::getTriggerTime,
                                TriggerEventDO::getPingcodeId)
                        .eq(TriggerEventDO::getDeleted, false)
                        .isNull(TriggerEventDO::getAudioRecordsJson)
                        .ge(TriggerEventDO::getCreateTime, retentionBefore)
                        .orderByDesc(TriggerEventDO::getCreateTime)
                        .last("LIMIT " + audioProperties.getMatchBatchSize())
        );
    }

    private List<DriverAudioRecordVO> queryAllAudioRecords() {
        LocalDateTime to = LocalDateTime.now();
        LocalDateTime from = to.minusDays(audioProperties.getMatchRetentionDays());
        String startTimeFrom = from.format(DATE_TIME_FORMATTER);
        String startTimeTo = to.format(DATE_TIME_FORMATTER);

        List<DriverAudioRecordVO> allRecords = new ArrayList<>();
        int pageNo = 1;
        try {
            while (true) {
                DriverAudioResult<DriverAudioPageData> result = driverAudioFeignClient.listAudioRecords(
                        startTimeFrom, startTimeTo, pageNo, AUDIO_PAGE_SIZE);
                if (result == null || result.getData() == null || result.getData().getRows() == null) {
                    break;
                }
                List<DriverAudioRecordVO> rows = result.getData().getRows();
                if (rows.isEmpty()) {
                    break;
                }
                allRecords.addAll(rows);
                // 已到达最后一页
                if (allRecords.size() >= result.getData().getTotalRows()) {
                    break;
                }
                pageNo++;
            }
            log.info("queryAllAudioRecords,语音平台分页查询完成,总记录数={},总页数={}", allRecords.size(), pageNo);
        } catch (Exception e) {
            log.error("queryAllAudioRecords,语音平台查询失败,Exception={}", e.getMessage(), e);
            return Collections.emptyList();
        }
        return allRecords;
    }

    private List<DriverAudioRecordVO> matchEventWithAudioRecords(TriggerEventDO event, List<DriverAudioRecordVO> candidates) {
        if (event.getTriggerTime() == null || candidates.isEmpty()) {
            return Collections.emptyList();
        }
        int windowSeconds = audioProperties.getMatchWindowSeconds();
        LocalDateTime from = event.getTriggerTime().minusSeconds(windowSeconds);
        LocalDateTime to = event.getTriggerTime().plusSeconds(windowSeconds);

        List<DriverAudioRecordVO> matched = new ArrayList<>();
        for (DriverAudioRecordVO record : candidates) {
            LocalDateTime startTime = parseStartTime(record.getStartTime());
            if (startTime != null && !startTime.isBefore(from) && !startTime.isAfter(to)) {
                enrichDownloadUrl(record);
                matched.add(record);
            }
        }
        return matched;
    }

    private void updateAudioRecords(Long eventId, List<DriverAudioRecordVO> audioRecords) {
        TriggerEventDO update = new TriggerEventDO();
        update.setId(eventId);
        update.setAudioRecordsJson(audioRecords);
        triggerEventMapper.updateById(update);
    }

    /**
     * 将音频文件数据地址追加到 PingCode 工单的数据地址属性。
     */
    private void syncAudioDataAddressToPingCode(TriggerEventDO event, List<DriverAudioRecordVO> audioRecords) {
        if (!StringUtils.hasText(event.getPingcodeId())) {
            return;
        }
        String dataAddressPropertyKey = pingCodeProperties.getDataAddressPropertyKey();
        if (!StringUtils.hasText(dataAddressPropertyKey)) {
            return;
        }
        try {
            // 读取工单当前数据地址
            ProjectWorkItemResp workItem = pingCodeFeignClient.getWorkItem(event.getPingcodeId());
            String existingDataAddress = null;
            if (workItem != null && workItem.getProperties() != null) {
                Object value = workItem.getProperties().get(dataAddressPropertyKey);
                if (value != null) {
                    existingDataAddress = value.toString();
                }
            }
            List<DriverAudioRecordVO> audioRecordsToAppend = filterUnpastedAudioRecords(audioRecords, existingDataAddress);
            if (audioRecordsToAppend.isEmpty()) {
                log.info("syncAudioDataAddressToPingCode,音频数据地址已存在，无需追加,eventId={},pingcodeId={},audioCount={}",
                        event.getEventId(), event.getPingcodeId(), audioRecords.size());
                return;
            }
            // 追加未粘贴过的音频数据地址
            String audioDataAddress = buildAudioDataAddress(audioRecordsToAppend);
            String newDataAddress;
            if (StringUtils.hasText(existingDataAddress)) {
                newDataAddress = existingDataAddress + "\n" + audioDataAddress;
            } else {
                newDataAddress = audioDataAddress;
            }
            WorkItemReq req = new WorkItemReq();
            Map<String, Object> properties = new LinkedHashMap<>();
            properties.put(dataAddressPropertyKey, newDataAddress);
            req.setProperties(properties);
            ProjectWorkItemResp projectWorkItemResp = pingCodeFeignClient.patchWorkItem(event.getPingcodeId(), req);
            log.info("projectWorkItemResp {}", projectWorkItemResp);
            log.info("syncAudioDataAddressToPingCode,音频数据地址追加成功,eventId={},pingcodeId={},audioCount={}",
                    event.getEventId(), event.getPingcodeId(), audioRecordsToAppend.size());
        } catch (Exception e) {
            log.warn("syncAudioDataAddressToPingCode,音频数据地址追加失败,eventId={},pingcodeId={},Exception={}",
                    event.getEventId(), event.getPingcodeId(), e.getMessage(), e);
        }
    }

    /**
     * 通过 BOS 对象 Key 判断音频文件是否已存在于工单数据地址中。
     */
    private List<DriverAudioRecordVO> filterUnpastedAudioRecords(List<DriverAudioRecordVO> audioRecords,
                                                                  String existingDataAddress) {
        return audioRecords.stream()
                .filter(record -> StringUtils.hasText(record.getDestObjectKey()))
                .filter(record -> !StringUtils.hasText(existingDataAddress)
                        || !existingDataAddress.contains(record.getDestObjectKey()))
                .toList();
    }

    /**
     * 构建音频文件数据地址（HTML 格式，与 PingCode 富文本属性兼容）。
     */
    private String buildAudioDataAddress(List<DriverAudioRecordVO> audioRecords) {
        StringBuilder sb = new StringBuilder();
        sb.append("<p><b>[AUDIO]</b></p>\n");
        for (DriverAudioRecordVO record : audioRecords) {
            String fileName = StringUtils.hasText(record.getFileName()) ? record.getFileName() : "unknown";
            String bosPath = buildBosPath(record.getDestObjectKey());
            sb.append("<p>").append(bosPath).append("</p>\n");
            // 下载链接
            if (StringUtils.hasText(record.getDownloadUrl())) {
                sb.append("<p>点击下载：<a href=\"").append(record.getDownloadUrl()).append("\">").append(fileName).append("</a></p>\n");
            }
        }
        return sb.toString();
    }

    /**
     * 构建 BOS 路径：bos://bucket/key。
     */
    private String buildBosPath(String objectKey) {
        String bucket = audioProperties.getDestBucket();
        if (!StringUtils.hasText(bucket)) {
            return objectKey;
        }
        return "bos://%s%s".formatted(bucket, objectKey);
    }

    private void enrichDownloadUrl(DriverAudioRecordVO vo) {
        if (StringUtils.hasText(vo.getDestObjectKey()) && StringUtils.hasText(audioProperties.getDestBucket())) {
            try {
                BosClient bosClient = bosUtil.getClient();
                if (bosClient != null) {
                    String downloadUrl = bosClient.generatePresignedUrl(
                            audioProperties.getDestBucket(), vo.getDestObjectKey(), PRESIGN_EXPIRATION_SECONDS).toString();
                    vo.setDownloadUrl(downloadUrl);
                }
            } catch (Exception e) {
                log.warn("enrichDownloadUrl,生成预签名URL失败,destBucket={},destObjectKey={},Exception={}",
                        audioProperties.getDestBucket(), vo.getDestObjectKey(), e.getMessage(), e);
            }
        }
    }

    private LocalDateTime parseStartTime(String value) {
        if (value == null || value.isEmpty()) {
            return null;
        }
        try {
            return LocalDateTime.parse(value, DATE_TIME_FORMATTER);
        } catch (Exception e) {
            return null;
        }
    }

}

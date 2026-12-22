package com.deepway.adc.data.collection.service.trigger;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.deepway.adc.data.collection.controller.admin.trigger.vo.TriggerEventDetailRespVO;
import com.deepway.adc.data.collection.controller.admin.trigger.vo.TriggerEventPageReqVO;
import com.deepway.adc.data.collection.controller.admin.trigger.vo.TriggerEventReportReqVO;
import com.deepway.adc.data.collection.controller.admin.trigger.vo.TriggerUploadTaskReqVO;
import com.deepway.adc.data.collection.controller.admin.trigger.vo.UploadRuleEffectivePolicyVO;
import com.deepway.adc.data.collection.dal.dataobject.trigger.TriggerDefVersionDO;
import com.deepway.adc.data.collection.dal.dataobject.trigger.TriggerEventDO;
import com.deepway.adc.data.collection.dal.dataobject.trigger.TriggerEventHistoryDO;
import com.deepway.adc.data.collection.dal.dataobject.trigger.TriggerUploadTaskDO;
import com.deepway.adc.data.collection.dal.dataobject.trigger.TriggerVehicleHeartbeatDO;
import com.deepway.adc.data.collection.dal.postgresql.trigger.TriggerDefVersionMapper;
import com.deepway.adc.data.collection.dal.postgresql.trigger.TriggerEventHistoryMapper;
import com.deepway.adc.data.collection.dal.postgresql.trigger.TriggerEventMapper;
import com.deepway.adc.data.collection.dal.postgresql.trigger.TriggerVehicleHeartbeatMapper;
import com.deepway.adc.data.collection.enums.trigger.TriggerEventStatus;
import com.deepway.adc.data.collection.enums.trigger.TriggerRedisKeyConstants;
import com.deepway.adc.data.collection.framework.pingcode.config.PingCodeProperties;
import com.deepway.adc.data.collection.framework.pingcode.core.PingCodeFeignClient;
import com.deepway.adc.data.collection.framework.pingcode.core.PingCodePageResult;
import com.deepway.adc.data.collection.framework.pingcode.core.PingCodeRedisKeyConstants;
import com.deepway.adc.data.collection.framework.pingcode.core.ProjectMemberResp;
import com.deepway.adc.data.collection.framework.pingcode.core.ProjectWorkItemResp;
import com.deepway.adc.data.collection.framework.pingcode.core.WorkItemReq;
import com.deepway.adc.framework.common.pojo.PageResult;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.redisson.api.RLock;
import org.redisson.api.RedissonClient;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Service;
import org.springframework.util.CollectionUtils;
import org.springframework.util.StringUtils;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDateTime;
import java.util.*;
import java.util.concurrent.TimeUnit;

import static com.deepway.adc.data.collection.service.trigger.TriggerCommonUtils.dataType;
import static com.deepway.adc.data.collection.service.trigger.TriggerCommonUtils.defaultString;
import static com.deepway.adc.data.collection.service.trigger.TriggerCommonUtils.toEpochMilli;
import static com.deepway.adc.data.collection.service.trigger.TriggerCommonUtils.toEpochSecond;
import static com.deepway.adc.data.collection.service.trigger.TriggerCommonUtils.toLocalDateTime;
import static com.deepway.adc.data.collection.service.trigger.TriggerCommonUtils.toLong;
import static com.deepway.adc.data.collection.service.trigger.TriggerCommonUtils.tryLock;
import static com.deepway.adc.data.collection.service.trigger.TriggerCommonUtils.unlock;

/**
 * Trigger 事件域服务：事件上报、查询、PingCode 工单联动。
 */
@Service
@RequiredArgsConstructor
@Slf4j
public class TriggerEventService {

    /**
     * PingCode 自定义属性 key：问题发生时间。
     */
    private static final String PROPERTY_TRIGGER_TIME = "wentifashengshijian";

    /**
     * PingCode 自定义属性 key：测试车辆 L4 编队。
     */
    private static final String PROPERTY_TEST_VEHICLE = "ceshicheliangL4biandui";

    /**
     * PingCode 自定义属性 key：创建来源。
     */
    private static final String PROPERTY_SOURCE = "chuangjianlaiyuan";

    /**
     * 等待 PingCode 创建完成的最大轮询次数。
     */
    private static final int PINGCODE_WAIT_MAX_TIMES = 10;

    /**
     * 等待 PingCode 创建完成的轮询间隔（毫秒）。
     */
    private static final long PINGCODE_WAIT_INTERVAL_MILLIS = 200L;

    private final TriggerEventMapper triggerEventMapper;
    private final TriggerEventHistoryMapper triggerEventHistoryMapper;
    private final TriggerDefVersionMapper triggerDefVersionMapper;
    private final TriggerVehicleHeartbeatMapper triggerVehicleHeartbeatMapper;
    private final RedissonClient redissonClient;
    private final PingCodeFeignClient pingCodeFeignClient;
    private final PingCodeProperties pingCodeProperties;
    private final StringRedisTemplate stringRedisTemplate;
    private final TriggerEventHistoryService triggerEventHistoryService;
    private final TriggerUploadService uploadService;
    private final TriggerDownlinkPublisher downlinkPublisher;
    private final UploadRuleEnginePolicyService uploadRuleEnginePolicyService;

    /**
     * 事件上报入口。
     * 不开启外层事务：链路包含 PingCode HTTP 调用、轮询等待与 MQ 发布，长事务会长期占用 DB 连接；
     * 各 DB 操作要么为单条原子 SQL，要么自带事务（如 createUploadTask）。
     */
    public void reportEvent(TriggerEventReportReqVO reqVO) {
        withEventLock(reqVO.getEventId(), () -> doReportEvent(reqVO));
    }

    private void doReportEvent(TriggerEventReportReqVO reqVO) {
        TriggerEventDO exists = getTriggerEvent(reqVO.getEventId());
        //重复事件
        if (exists != null) {
            TriggerUploadTaskDO task = uploadService.findUploadTaskByEventId(exists.getEventId());
            triggerEventHistoryService.eventDuplicated(exists, task);
            // 重复事件 ack 发给当前上报车辆，而非 DB 中首次入库的车辆
            downlinkPublisher.publishEventAck(reqVO.getVehicleId(), exists, TriggerEventStatus.DUPLICATED, task == null ? null : task.getTaskId(), null, reqVO.getUpstreamMessageId());
            // 重复事件仍需走 PingCode + 建任务补偿
            TriggerEventDO latestDup = ensurePingCodeIssue(exists);
            createUploadTaskIfNeeded(latestDup);
            return;
        }
        Map<String, Object> uploadPolicy = resolveUploadPolicy(reqVO.getTriggerId(), reqVO.getTriggerVersion());
        TriggerEventDO triggerEventDO = TriggerEventDO.builder()
                .eventId(reqVO.getEventId())
                .refEventIds(reqVO.getRefEventIds())
                .vehicleId(reqVO.getVehicleId())
                .reportedVehicleId(reqVO.getReportedVehicleId())
                .triggerId(reqVO.getTriggerId())
                .triggerName(reqVO.getTriggerName())
                .configId(reqVO.getConfigId())
                .configVersion(reqVO.getConfigVersion())
                .triggerVersion(reqVO.getTriggerVersion())
                .triggerTime(toLocalDateTime(reqVO.getTriggerTime()))
                .priority(defaultString(reqVO.getPriority(), "high"))
                .sceneDesc(reqVO.getSceneDesc())
                .vehicleStateJson(normalizeVehicleState(reqVO.getVehicleState()))
                .uploadPolicy(uploadPolicy)
                .fileListJson(reqVO.getFiles())
                .eventStatus(TriggerEventStatus.ACCEPTED)
                .uploadTaskCreated(false)
                .deleted(false)
                .build();
        // 从心跳表快照车型和软件版本
        fillHeartbeatSnapshot(triggerEventDO);
        // 上传规则引擎：匹配输入（车型、软件版本）来自心跳快照，必须在 fillHeartbeatSnapshot 之后执行
        UploadRuleEffectivePolicyVO rulePolicy = uploadRuleEnginePolicyService.resolvePolicy(
                triggerEventDO.getTriggerId(), triggerEventDO.getVehicleType(),
                triggerEventDO.getSoftwareVersion(), triggerEventDO.getTriggerTime());
        log.info("doReportEvent,上传规则引擎匹配结果,eventId={},triggerId={},vehicleType={},softwareVersion={},rulePolicy={}",
                reqVO.getEventId(), triggerEventDO.getTriggerId(), triggerEventDO.getVehicleType(),
                triggerEventDO.getSoftwareVersion(), rulePolicy);
        if (!rulePolicy.allowsRecordEvent()) {
            // 不记录事件：只回 ack 告知车端结果，事件与历史均不落库——事件不存在时历史无主体可挂，只会留下脏数据
            log.info("doReportEvent,上传规则引擎策略不记录事件,丢弃上报,vehicleId={},eventId={},triggerId={},engineId={},engineName={}",
                    reqVO.getVehicleId(), reqVO.getEventId(), reqVO.getTriggerId(), rulePolicy.getEngineId(), rulePolicy.getEngineName());
            downlinkPublisher.publishEventAck(reqVO.getVehicleId(), triggerEventDO, TriggerEventStatus.REJECTED_UPLOAD,
                    null, "upload rule engine policy: record event disabled", reqVO.getUpstreamMessageId());
            return;
        }
        // 策略随事件落库形成快照：引擎配置可变，后续建任务、定时补偿、人工重传都读快照而非重新匹配
        triggerEventDO.setUploadRuleEngineId(rulePolicy.getEngineId());
        triggerEventDO.setUploadRulePolicy(rulePolicy);
        triggerEventMapper.insert(triggerEventDO);
        triggerEventHistoryService.eventReported(triggerEventDO);
        // PingCode 创建 + 上传任务创建
        TriggerEventDO latestEvent = ensurePingCodeIssue(triggerEventDO);
        createUploadTaskIfNeeded(latestEvent);
        TriggerUploadTaskDO task = uploadService.findUploadTaskByEventId(latestEvent.getEventId());
        downlinkPublisher.publishEventAck(latestEvent, TriggerEventStatus.ACCEPTED, task == null ? null : task.getTaskId(), null, reqVO.getUpstreamMessageId());
    }

    /**
     * 为已入库事件创建上传任务（若有文件且尚未建过任务）；失败不抛异常，等待定时补偿。
     */
    private void createUploadTaskIfNeeded(TriggerEventDO event) {
        if (CollectionUtils.isEmpty(event.getFileListJson())) {
            log.info("createUploadTaskIfNeeded,事件无待上传文件,eventId={}", event.getEventId());
            return;
        }
        if (Boolean.TRUE.equals(event.getUploadTaskCreated())) {
            return;
        }
        try {
            uploadService.createUploadTask(event.getEventId(), new TriggerUploadTaskReqVO());
        } catch (Exception e) {
            triggerEventHistoryService.uploadTaskFailed(event, e.getMessage());
            log.warn("createUploadTaskIfNeeded,创建上传任务失败等待定时补偿,eventId={},Exception={}", event.getEventId(), e.getMessage(), e);
        }
    }

    public PageResult<TriggerEventDO> listTriggerEvents(TriggerEventPageReqVO reqVO) {
        LambdaQueryWrapper<TriggerEventDO> query = Wrappers.lambdaQuery();
        query.eq(StringUtils.hasText(reqVO.getEventId()), TriggerEventDO::getEventId, reqVO.getEventId())
                .in(!CollectionUtils.isEmpty(reqVO.getVehicleIds()), TriggerEventDO::getVehicleId, reqVO.getVehicleIds())
                .eq(StringUtils.hasText(reqVO.getVehicleType()), TriggerEventDO::getVehicleType, reqVO.getVehicleType())
                .in(!CollectionUtils.isEmpty(reqVO.getTriggerIds()), TriggerEventDO::getTriggerId, reqVO.getTriggerIds())
                .in(!CollectionUtils.isEmpty(reqVO.getTriggerNames()), TriggerEventDO::getTriggerName, reqVO.getTriggerNames())
                .in(!CollectionUtils.isEmpty(reqVO.getEventStatus()), TriggerEventDO::getEventStatus, reqVO.getEventStatus())
                .ge(reqVO.getCreateTimeStart() != null, TriggerEventDO::getCreateTime, reqVO.getCreateTimeStart())
                .le(reqVO.getCreateTimeEnd() != null, TriggerEventDO::getCreateTime, reqVO.getCreateTimeEnd())
                .ne(TriggerEventDO::getDeleted, true)
                .orderByDesc(TriggerEventDO::getCreateTime);
        // softwareVersion 过滤：解析 "key:value" 格式，用 JSONB 包含运算符匹配
        if (StringUtils.hasText(reqVO.getSoftwareVersion())) {
            applySoftwareVersionFilter(query, reqVO.getSoftwareVersion());
        }
        Page<TriggerEventDO> page = triggerEventMapper.selectPage(new Page<>(reqVO.getPageNo(), reqVO.getPageSize()), query);
        page.getRecords().forEach(e -> e.setPingcodeUrl(buildPingCodeUrl(e)));
        return new PageResult<>(page.getRecords(), page.getTotal());
    }

    public TriggerEventDO getTriggerEvent(String eventId) {
        return triggerEventMapper.selectOne(Wrappers.<TriggerEventDO>lambdaQuery()
                .eq(TriggerEventDO::getEventId, eventId)
                .ne(TriggerEventDO::getDeleted, true));
    }

    public TriggerEventDetailRespVO getTriggerEventDetail(String eventId) {
        TriggerEventDO event = requireTriggerEvent(eventId);
        List<TriggerEventDetailRespVO.FileTypeSummary> fileTypes = aggregateFileTypes(event.getFileListJson());
        return TriggerEventDetailRespVO.builder()
                .eventId(event.getEventId())
                .vehicleId(event.getVehicleId())
                .reportedVehicleId(event.getReportedVehicleId())
                .vehicleType(event.getVehicleType())
                .softwareVersion(event.getSoftwareVersion())
                .triggerId(event.getTriggerId())
                .triggerName(event.getTriggerName())
                .configId(event.getConfigId())
                .configVersion(event.getConfigVersion())
                .triggerVersion(event.getTriggerVersion())
                .configSummary(buildConfigSummary(event))
                .triggerTime(toEpochMilli(event.getTriggerTime()))
                .priority(event.getPriority())
                .sceneDesc(event.getSceneDesc())
                .eventStatus(event.getEventStatus().getCode())
                .vehicleState(normalizeVehicleState(event.getVehicleStateJson()))
                .pingcodeId(event.getPingcodeId())
                .pingcodeNo(event.getPingcodeNo())
                .pingcodeUrl(buildPingCodeUrl(event))
                .pingcodeCreateReason(event.getPingcodeCreateReason())
                .fileCount(CollectionUtils.isEmpty(event.getFileListJson()) ? 0 : event.getFileListJson().size())
                .fileTypes(fileTypes)
                .fileSummary(buildFileSummary(fileTypes))
                .audioRecords(event.getAudioRecordsJson())
                .histories(buildHistorySummaries(eventId))
                .build();
    }

    /**
     * 事件上报不再携带上传策略，按其触发的规则版本读取策略快照。
     * 未上报规则版本时视为旧版车端，使用空策略并按默认上传逻辑处理。
     */
    private Map<String, Object> resolveUploadPolicy(String triggerId, Integer triggerVersion) {
        if (triggerVersion == null) {
            log.info("resolveUploadPolicy,未上报trigger_version，按老版本默认上传策略处理,triggerId={}", triggerId);
            return Collections.emptyMap();
        }
        TriggerDefVersionDO defVersion = triggerDefVersionMapper.selectOne(Wrappers.<TriggerDefVersionDO>lambdaQuery()
                .eq(TriggerDefVersionDO::getTriggerId, triggerId)
                .eq(TriggerDefVersionDO::getVersion, triggerVersion)
                .ne(TriggerDefVersionDO::getDeleted, true)
                .last("limit 1"));
        if (defVersion == null) {
            log.warn("resolveUploadPolicy,trigger def version not found,降级使用空上传策略,triggerId={},triggerVersion={}", triggerId, triggerVersion);
            return Collections.emptyMap();
        }
        return defVersion.getUploadPolicy() == null
                ? Collections.emptyMap()
                : new LinkedHashMap<>(defVersion.getUploadPolicy());
    }

    public List<TriggerEventHistoryDO> listTriggerEventHistories(String eventId) {
        return triggerEventHistoryMapper.selectList(Wrappers.<TriggerEventHistoryDO>lambdaQuery()
                .eq(TriggerEventHistoryDO::getEventId, eventId)
                .orderByDesc(TriggerEventHistoryDO::getOccurredAt)
                .orderByDesc(TriggerEventHistoryDO::getId));
    }

    private void withEventLock(String eventId, EventOperation operation) {
        if (!StringUtils.hasText(eventId)) {
            operation.execute();
            return;
        }
        String lockKey = TriggerRedisKeyConstants.EVENT_LOCK + eventId;
        RLock lock = redissonClient.getLock(lockKey);
        boolean locked = tryLock(lock, lockKey, 6, 30, TimeUnit.SECONDS);
        if (!locked) {
            throw new IllegalStateException("trigger event is processing: " + eventId);
        }
        try {
            operation.execute();
        } finally {
            unlock(lock);
        }
    }

    /**
     * 从心跳表查询车辆当前车型和软件版本，事件上报时快照写入事件。
     */
    private void fillHeartbeatSnapshot(TriggerEventDO event) {
        String vehicleId = event.getVehicleId();
        if (!StringUtils.hasText(vehicleId)) {
            return;
        }
        TriggerVehicleHeartbeatDO heartbeat = triggerVehicleHeartbeatMapper.selectOne(Wrappers.<TriggerVehicleHeartbeatDO>lambdaQuery()
                .and(wrapper -> wrapper.eq(TriggerVehicleHeartbeatDO::getVin, vehicleId)
                        .or()
                        .eq(TriggerVehicleHeartbeatDO::getVehicleType, vehicleId))
                .last("limit 1"));
        if (heartbeat == null) {
            return;
        }
        if (StringUtils.hasText(heartbeat.getVehicleType())) {
            event.setVehicleType(heartbeat.getVehicleType());
        }
        if (!CollectionUtils.isEmpty(heartbeat.getSoftwareVersions())) {
            event.setSoftwareVersion(heartbeat.getSoftwareVersions());
        }
    }

    /**
     * softwareVersion 过滤：前端传入版本号（如 "3.0.4"），
     * 将 JSONB 转文本后 LIKE 模糊匹配，任意 ADCU 模块包含该版本即命中。
     */
    private void applySoftwareVersionFilter(LambdaQueryWrapper<TriggerEventDO> query, String softwareVersion) {
        String pattern = "%" + softwareVersion.replace("%", "%%") + "%";
        query.apply("software_version::text LIKE {0}", pattern);
    }

    private String buildConfigSummary(TriggerEventDO event) {
        if (!StringUtils.hasText(event.getConfigId())) {
            return "";
        }
        return event.getConfigVersion() == null
                ? event.getConfigId()
                : event.getConfigId() + " v" + event.getConfigVersion();
    }

    private List<TriggerEventDetailRespVO.FileTypeSummary> aggregateFileTypes(List<Map<String, Object>> files) {
        if (CollectionUtils.isEmpty(files)) {
            return Collections.emptyList();
        }
        Map<String, FileTypeAggregate> aggregates = new LinkedHashMap<>();
        for (Map<String, Object> file : files) {
            Long fileSize = toLong(file.get("file_size"));
            for (String fileType : resolveFileTypes(file)) {
                FileTypeAggregate aggregate = aggregates.computeIfAbsent(fileType, key -> new FileTypeAggregate());
                aggregate.count++;
                if (fileSize != null) {
                    aggregate.totalSize += fileSize;
                }
            }
        }
        List<TriggerEventDetailRespVO.FileTypeSummary> summaries = new ArrayList<>();
        aggregates.forEach((fileType, aggregate) -> summaries.add(TriggerEventDetailRespVO.FileTypeSummary.builder()
                .fileType(fileType)
                .count(aggregate.count)
                .totalSize(aggregate.totalSize)
                .totalSizeText(formatFileSize(aggregate.totalSize))
                .build()));
        return summaries;
    }

    /**
     * 解析单个文件归属的类型：按文件真实内容类型分组——去掉 .zstd/.zst 压缩后缀后取扩展名；
     * 文件名无法推断（无扩展名、隐藏文件）时回退车端上报的 file_type，再缺省 unknown。
     */
    private Set<String> resolveFileTypes(Map<String, Object> file) {
        Set<String> fileTypes = new LinkedHashSet<>();
        String fileType = dataType(Objects.toString(file.get("file_path"), null));
        fileTypes.add(StringUtils.hasText(fileType)
                ? fileType
                : defaultString(Objects.toString(file.get("file_type"), null), "unknown"));
        return fileTypes;
    }

    private List<TriggerEventDetailRespVO.HistorySummary> buildHistorySummaries(String eventId) {
        return listTriggerEventHistories(eventId).stream()
                .map(history -> TriggerEventDetailRespVO.HistorySummary.builder()
                        .message(history.getMessage())
                        .level(history.getLevel())
                        .occurredAt(toEpochMilli(history.getOccurredAt()))
                        .build())
                .toList();
    }

    private String buildFileSummary(List<TriggerEventDetailRespVO.FileTypeSummary> fileTypes) {
        if (CollectionUtils.isEmpty(fileTypes)) {
            return "";
        }
        List<String> parts = new ArrayList<>();
        for (TriggerEventDetailRespVO.FileTypeSummary fileType : fileTypes) {
            parts.add(fileType.getFileType() + " " + fileType.getTotalSizeText());
        }
        return String.join(" · ", parts);
    }

    private String formatFileSize(long bytes) {
        if (bytes < 1000) {
            return bytes + " B";
        }
        String[] units = {"KB", "MB", "GB", "TB"};
        BigDecimal value = BigDecimal.valueOf(bytes);
        int unitIndex = -1;
        do {
            value = value.divide(BigDecimal.valueOf(1000), 2, RoundingMode.HALF_UP);
            unitIndex++;
        } while (value.compareTo(BigDecimal.valueOf(1000)) >= 0 && unitIndex < units.length - 1);
        BigDecimal normalized = value.stripTrailingZeros();
        return normalized.toPlainString() + " " + units[unitIndex];
    }

    /**
     * PingCode 工单创建（阶段1：事件上报时触发）。
     */
    private TriggerEventDO ensurePingCodeIssue(TriggerEventDO event) {
        if (event == null) {
            return null;
        }
        if (StringUtils.hasText(event.getPingcodeId())) {
            log.debug("ensurePingCodeIssue,PingCode 已存在,跳过,eventId={},pingcodeId={}", event.getEventId(), event.getPingcodeId());
            return event;
        }
        UploadRuleEffectivePolicyVO rulePolicy = event.getUploadRulePolicy();
        if (rulePolicy != null && !rulePolicy.allowsCreatePingcode()) {
            log.info("ensurePingCodeIssue,上传规则引擎策略不创建工单,跳过,eventId={},engineId={},engineName={}",
                    event.getEventId(), rulePolicy.getEngineId(), rulePolicy.getEngineName());
            triggerEventHistoryService.pingCodeSkipped(event,
                    "upload rule engine policy: create pingcode disabled by engine " + rulePolicy.getEngineName());
            return event;
        }
        if (!pingCodeProperties.isSyncEnabled()) {
            log.info("ensurePingCodeIssue,PingCode 同步未启用(adc.pingcode.sync-enabled=false),跳过,eventId={}", event.getEventId());
            triggerEventHistoryService.pingCodeSkipped(event, "PingCode sync disabled");
            return event;
        }
        String createReason = pingCodeCreateReason(event);
        if (!StringUtils.hasText(createReason)) {
            triggerEventHistoryService.pingCodeSkipped(event, "priority not matched critical/high auto create rule");
            return event;
        }
        if (!StringUtils.hasText(pingCodeProperties.getProjectId())) {
            log.warn("ensurePingCodeIssue,adc.pingcode.project-id 未配置,跳过创建 PingCode,eventId={}", event.getEventId());
            triggerEventHistoryService.pingCodeSkipped(event, "adc.pingcode.project-id not configured");
            return event;
        }

        String lockKey = TriggerRedisKeyConstants.PINGCODE_EVENT_LOCK + event.getEventId();
        RLock lock = redissonClient.getLock(lockKey);
        boolean locked = tryLock(lock, lockKey, 2, 30, TimeUnit.SECONDS);
        if (!locked) {
            log.info("ensurePingCodeIssue,PingCode 创建锁竞争,等待其他线程完成,eventId={}", event.getEventId());
            return waitPingCodeIssue(event);
        }
        try {
            TriggerEventDO latest = getTriggerEvent(event.getEventId());
            if (latest != null && StringUtils.hasText(latest.getPingcodeId())) {
                return latest;
            }
            TriggerEventDO target = latest == null ? event : latest;
            ProjectWorkItemResp workItem = pingCodeFeignClient.createBug(buildPingCodeWorkItem(target));
            if (workItem == null || !StringUtils.hasText(workItem.getId())) {
                log.warn("ensurePingCodeIssue,PingCode 创建响应为空,eventId={}", event.getEventId());
                triggerEventHistoryService.pingCodeCreateFailed(target, "PingCode create response is empty");
                return target;
            }
            target.setPingcodeId(workItem.getId());
            target.setPingcodeNo(workItem.getIdentifier());
            target.setPingcodeCreateReason(pingCodeCreateReason(target, createReason));
            triggerEventMapper.updateById(target);
            triggerEventHistoryService.pingCodeCreated(target);
            log.info("ensurePingCodeIssue,PingCode 创建成功,eventId={},pingcodeId={},pingcodeNo={}", target.getEventId(), target.getPingcodeId(), target.getPingcodeNo());
            return target;
        } catch (Exception e) {
            log.error("ensurePingCodeIssue,PingCode 创建失败,eventId={},Exception={}", event.getEventId(), e.getMessage(), e);
            triggerEventHistoryService.pingCodeCreateFailed(event, e.getMessage());
            TriggerEventDO latest = getTriggerEvent(event.getEventId());
            return latest == null ? event : latest;
        } finally {
            unlock(lock);
        }
    }

    /**
     * PingCode 工单责任人分配（阶段2：事件合并完成时触发）。
     * <p>
     * 创建工单时不再指定责任人，待数据合并完成后统一分配；
     * 解析失败或 patch 失败均不写 pingcode_assignee_id，由定时任务补偿重试。
     * 幂等：已分配（字段非空）直接返回，条件更新兼顾并发防重。
     */
    public void assignPingCodeAssignee(String eventId) {
        TriggerEventDO event = getTriggerEvent(eventId);
        if (event == null || !TriggerEventStatus.MERGED.equals(event.getEventStatus())) {
            return;
        }
        if (!StringUtils.hasText(event.getPingcodeId())) {
            // 无工单（不满足自动创建规则或创建失败），无分配对象
            return;
        }
        if (StringUtils.hasText(event.getPingcodeAssigneeId())) {
            // 已分配过，不重复分配
            return;
        }
        String assigneeId = resolvePingCodeAssigneeId(event);
        if (!StringUtils.hasText(assigneeId)) {
            // 未配置责任人或成员缓存未命中，不写库，等待下次补偿
            return;
        }
        try {
            WorkItemReq req = new WorkItemReq();
            req.setAssigneeId(assigneeId);
            pingCodeFeignClient.patchWorkItem(event.getPingcodeId(), req);
        } catch (Exception e) {
            log.warn("assignPingCodeAssignee,PingCode 责任人更新失败,eventId={},pingcodeId={},Exception={}", eventId, event.getPingcodeId(), e.getMessage(), e);
            return;
        }
        int updated = triggerEventMapper.update(null, Wrappers.<TriggerEventDO>lambdaUpdate()
                .eq(TriggerEventDO::getId, event.getId())
                .isNull(TriggerEventDO::getPingcodeAssigneeId)
                .set(TriggerEventDO::getPingcodeAssigneeId, assigneeId));
        if (updated > 0) {
            event.setPingcodeAssigneeId(assigneeId);
            triggerEventHistoryService.pingCodeAssigneeAssigned(event, assigneeId);
            log.info("assignPingCodeAssignee,PingCode 责任人分配成功,eventId={},pingcodeId={},assigneeId={}", eventId, event.getPingcodeId(), assigneeId);
        }
    }

    // todo 后续支持更多策略
    private String pingCodeCreateReason(TriggerEventDO event) {
        String priority = defaultString(event.getPriority(), "medium");
        if ("critical".equals(priority) || "high".equals(priority)) {
            return "%s 自动创建".formatted(priority);
        }
        return null;
    }

    private String pingCodeCreateReason(TriggerEventDO event, String reason) {
        String issue = StringUtils.hasText(event.getPingcodeNo()) ? event.getPingcodeNo() : event.getPingcodeId();
        return StringUtils.hasText(issue) ? issue + " · " + reason : reason;
    }

    private TriggerEventDO waitPingCodeIssue(TriggerEventDO event) {
        for (int i = 0; i < PINGCODE_WAIT_MAX_TIMES; i++) {
            try {
                TimeUnit.MILLISECONDS.sleep(PINGCODE_WAIT_INTERVAL_MILLIS);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                log.warn("waitPingCodeIssue,等待 PingCode 创建被中断,eventId={}", event.getEventId());
                return getTriggerEvent(event.getEventId());
            }
            TriggerEventDO latest = getTriggerEvent(event.getEventId());
            if (latest != null && StringUtils.hasText(latest.getPingcodeId())) {
                return latest;
            }
        }
        log.info("waitPingCodeIssue,等待超时,PingCode 仍未创建,eventId={}", event.getEventId());
        TriggerEventDO latest = getTriggerEvent(event.getEventId());
        return latest == null ? event : latest;
    }

    private WorkItemReq buildPingCodeWorkItem(TriggerEventDO event) {
        WorkItemReq req = new WorkItemReq();
        req.setProjectId(pingCodeProperties.getProjectId());
        req.setTitle(buildPingCodeTitle(event));
        req.setDescription(buildPingCodeDescription(event));
        // 创建时不指定责任人，待事件合并完成后由 assignPingCodeAssignee 统一分配

        Map<String, Object> properties = new LinkedHashMap<>();

        if (event.getTriggerTime() != null) {
            properties.put(PROPERTY_TRIGGER_TIME, buildPingCodeDateTimeValue(event.getTriggerTime()));
        }
        // 上报车号属性：ceshicheliangL4biandui 是数组，存储 PingCode 选项 _id
        if (StringUtils.hasText(event.getReportedVehicleId())) {
            String optionId = findVehicleOptionId(event.getReportedVehicleId());
            if (StringUtils.hasText(optionId)) {
                properties.put(PROPERTY_TEST_VEHICLE, List.of(optionId));
            } else {
                log.warn("buildPingCodeWorkItem,PingCode 车辆选项未找到,eventId={},reportedVehicleId={}", event.getEventId(), event.getReportedVehicleId());
            }
        }
        // 创建来源属性：值由 Nacos 配置 adc.pingcode.source-property-value
        if (StringUtils.hasText(pingCodeProperties.getSourcePropertyValue())) {
            properties.put(PROPERTY_SOURCE, pingCodeProperties.getSourcePropertyValue());
        }
        req.setProperties(properties);
        log.info("ensurePingCodeIssue,PingCode 创建请求,{}", req);
        return req;
    }

    private Map<String, Object> buildPingCodeDateTimeValue(LocalDateTime time) {
        Map<String, Object> value = new LinkedHashMap<>();
        value.put("date", toEpochSecond(time));
        value.put("with_time", 1);
        return value;
    }

    private String buildPingCodeTitle(TriggerEventDO event) {
        return "Trigger事件-%s-%s".formatted(event.getEventId(), defaultString(event.getTriggerName(), "unknown"));
    }

    private String buildPingCodeDescription(TriggerEventDO event) {
        StringBuilder builder = new StringBuilder();
        builder.append("事件ID: ").append(defaultString(event.getEventId(), "")).append('\n');
        builder.append("车辆ID: ").append(defaultString(event.getVehicleId(), ""));
        if (StringUtils.hasText(event.getReportedVehicleId())) {
            builder.append(" (").append(event.getReportedVehicleId()).append(')');
        }
        builder.append('\n');
        builder.append("Trigger: ").append(defaultString(event.getTriggerName(), ""))
                .append('(').append(defaultString(event.getTriggerId(), "")).append(")\n");
        builder.append("配置: ").append(defaultString(event.getConfigId(), ""));
        if (event.getConfigVersion() != null) {
            builder.append('/').append(event.getConfigVersion());
        }
        builder.append('\n');
        builder.append("触发时间: ").append(event.getTriggerTime() == null ? "" : event.getTriggerTime()).append('\n');
        builder.append("优先级: ").append(defaultString(event.getPriority(), "")).append('\n');
        builder.append("场景描述: ").append(defaultString(event.getSceneDesc(), "")).append('\n');
        // 车辆状态
        if (!CollectionUtils.isEmpty(event.getVehicleStateJson())) {
            builder.append("车辆状态: ").append(formatVehicleState(event.getVehicleStateJson())).append('\n');
        }
        builder.append("文件数量: ").append(CollectionUtils.isEmpty(event.getFileListJson()) ? 0 : event.getFileListJson().size());
        return builder.toString();
    }

    private String formatVehicleState(Map<String, Object> vehicleState) {
        if (CollectionUtils.isEmpty(vehicleState)) {
            return "";
        }
        StringBuilder sb = new StringBuilder();
        // 存量事件入库时还没做归一，这里再归一一次，避免工单里出现科学计数法
        for (Map.Entry<String, Object> entry : normalizeVehicleState(vehicleState).entrySet()) {
            if (!sb.isEmpty()) {
                sb.append(", ");
            }
            sb.append(entry.getKey()).append('=').append(entry.getValue());
        }
        return sb.toString();
    }

    /**
     * 车辆状态数值归一：小数统一保留 2 位小数，整数保持原样。
     * <p>
     * 车端上报的浮点字段常带 9.992007221626409e-15 这类噪声值，直接落库和展示可读性很差。
     * 入库时归一一次，事件详情与 PingCode 描述拿到的就都是规整值。
     */
    private Map<String, Object> normalizeVehicleState(Map<String, Object> vehicleState) {
        if (CollectionUtils.isEmpty(vehicleState)) {
            return vehicleState;
        }
        Map<String, Object> normalized = new LinkedHashMap<>();
        vehicleState.forEach((key, value) -> normalized.put(key, normalizeStateValue(value)));
        return normalized;
    }

    /**
     * 递归归一状态值，嵌套的对象与数组一并处理；整数、字符串、布尔保持原样。
     */
    @SuppressWarnings("unchecked")
    private Object normalizeStateValue(Object value) {
        if (value instanceof Map<?, ?> map) {
            return normalizeVehicleState((Map<String, Object>) map);
        }
        if (value instanceof List<?> list) {
            return list.stream().map(this::normalizeStateValue).toList();
        }
        if (value instanceof Double || value instanceof Float || value instanceof BigDecimal) {
            return roundToTwoScale(value);
        }
        return value;
    }

    /**
     * 保留 2 位小数四舍五入，绝对值小于 0.005 的值会归到 0.00。
     */
    private Object roundToTwoScale(Object value) {
        if (value instanceof BigDecimal decimal) {
            return decimal.setScale(2, RoundingMode.HALF_UP);
        }
        double number = ((Number) value).doubleValue();
        if (Double.isNaN(number) || Double.isInfinite(number)) {
            // NaN、Infinity 无法转 BigDecimal，保持原值交由上层处理
            return value;
        }
        return BigDecimal.valueOf(number).setScale(2, RoundingMode.HALF_UP);
    }

    private String buildPingCodeUrl(TriggerEventDO event) {
        if (!StringUtils.hasText(pingCodeProperties.getUrlPattern())
                || !StringUtils.hasText(event.getPingcodeId())) {
            return null;
        }
        return pingCodeProperties.getUrlPattern()
                .replace("{id}", event.getPingcodeId())
                .replace("{identifier}", defaultString(event.getPingcodeNo(), ""));
    }

    /**
     * 根据车号（如 E2521_2287）查 PingCode 选项 _id。
     * 数据来源：定时任务写入的反向 Redis hash（车号 → _id）。
     */
    public String findVehicleOptionId(String vehicleName) {
        Object value = stringRedisTemplate.opsForHash()
                .get(PingCodeRedisKeyConstants.VEHICLE_OPTIONS_REVERSE, vehicleName);
        return value != null ? value.toString() : null;
    }

    /**
     * 解析事件责任人 PingCode user id。
     * 链路：Nacos 配置 triggerId -> 责任人姓名 -> 成员反向缓存 姓名 -> user id。
     * 任一环节缺失或异常均降级返回 null，不阻断工单创建。
     */
    private String resolvePingCodeAssigneeId(TriggerEventDO event) {
        // 开关关闭时不分配责任人（adc.pingcode.assignee-enabled，支持 Nacos 动态刷新）
        if (!pingCodeProperties.isAssigneeEnabled()) {
            return null;
        }
        try {
            String owner = pingCodeProperties.getTriggerOwnerMapping().get(event.getTriggerId());
            if (!StringUtils.hasText(owner)) {
                log.info("resolvePingCodeAssigneeId,trigger 未配置责任人,降级不指定,eventId={},triggerId={}", event.getEventId(), event.getTriggerId());
                return null;
            }
            String assigneeId = findProjectMemberId(owner);
            if (!StringUtils.hasText(assigneeId)) {
                log.warn("resolvePingCodeAssigneeId,成员缓存未命中,降级不指定,eventId={},triggerId={},owner={}", event.getEventId(), event.getTriggerId(), owner);
                return null;
            }
            return assigneeId;
        } catch (Exception e) {
            log.warn("resolvePingCodeAssigneeId,责任人解析异常,降级不指定,eventId={},Exception={}", event.getEventId(), e.getMessage(), e);
            return null;
        }
    }

    /**
     * 根据成员姓名查 PingCode user id，数据来源为定时任务写入的反向 Redis hash。
     */
    public String findProjectMemberId(String displayName) {
        Object value = stringRedisTemplate.opsForHash()
                .get(PingCodeRedisKeyConstants.MEMBERS_REVERSE, displayName);
        return value != null ? value.toString() : null;
    }

    /**
     * 刷新 PingCode 项目成员反向缓存（display_name -> user id）。
     * 分页拉取全量成员，只覆盖不删除：避免刷新窗口内缓存缺失导致事件找不到责任人；
     * 拉取结果为空时保留旧缓存。
     */
    public void refreshProjectMemberCache() {
        try {
            String projectId = pingCodeProperties.getProjectId();
            if (!StringUtils.hasText(projectId)) {
                log.warn("refreshProjectMemberCache,adc.pingcode.project-id 未配置,跳过刷新");
                return;
            }
            Map<String, String> reverse = new HashMap<>();
            int pageIndex = 0;
            int pageSize = 100;
            while (true) {
                PingCodePageResult<ProjectMemberResp> page = pingCodeFeignClient.listProjectMembers(projectId, pageIndex, pageSize);
                if (page == null || CollectionUtils.isEmpty(page.getValues())) {
                    break;
                }
                for (ProjectMemberResp member : page.getValues()) {
                    if (member == null || member.getUser() == null
                            || !StringUtils.hasText(member.getUser().getDisplayName())
                            || !StringUtils.hasText(member.getUser().getId())) {
                        continue;
                    }
                    reverse.put(member.getUser().getDisplayName(), member.getUser().getId());
                }
                if (reverse.size() >= page.getTotal() || page.getValues().size() < pageSize) {
                    break;
                }
                pageIndex++;
            }
            // 只覆盖不删除：空结果保留旧缓存，避免成员接口异常时清空责任人映射
            if (!reverse.isEmpty()) {
                stringRedisTemplate.opsForHash().putAll(PingCodeRedisKeyConstants.MEMBERS_REVERSE, reverse);
            }
            log.info("refreshProjectMemberCache,PingCode 成员反向缓存已写入 Redis,size={},reverseKey={}", reverse.size(), PingCodeRedisKeyConstants.MEMBERS_REVERSE);
        } catch (Exception e) {
            log.warn("refreshProjectMemberCache,PingCode 成员缓存刷新失败,Exception={}", e.getMessage(), e);
        }
    }

    @SuppressWarnings("unchecked")
    public void refreshVehicleOptionCache() {
        try {
            String projectId = pingCodeProperties.getProjectId();
            String workItemTypeId = pingCodeProperties.getWorkItemTypeId();
            if (!StringUtils.hasText(projectId)) {
                log.warn("refreshVehicleOptionCache,adc.pingcode.project-id 未配置,跳过刷新");
                return;
            }
            // 调 PingCode API 查询工作项属性定义
            Object result = pingCodeFeignClient.getWorkItemsProperties(projectId, workItemTypeId);
            // 响应为分页结构：{page_index, page_size, total, values: [属性列表]}
            List<?> properties;
            if (result instanceof Map<?, ?> page) {
                Object values = page.get("values");
                if (values instanceof List<?> list) {
                    properties = list;
                } else {
                    log.warn("refreshVehicleOptionCache,PingCode 属性响应 values 格式异常,result={}", result);
                    return;
                }
            } else if (result instanceof List<?> list) {
                properties = list;
            } else {
                log.warn("refreshVehicleOptionCache,PingCode 属性响应格式异常,result={}", result);
                return;
            }
            // 找 ceshicheliangL4biandui 属性，提取 options
            Map<String, String> reverse = new HashMap<>();
            for (Object item : properties) {
                if (!(item instanceof Map<?, ?> prop)) {
                    continue;
                }
                if (!PROPERTY_TEST_VEHICLE.equals(Objects.toString(prop.get("id"), null))) {
                    continue;
                }
                Object options = prop.get("options");
                if (!(options instanceof List<?> optionList)) {
                    continue;
                }
                for (Object opt : optionList) {
                    if (!(opt instanceof Map<?, ?> option)) {
                        continue;
                    }
                    String id = Objects.toString(option.get("_id"), null);
                    String value = Objects.toString(option.get("text"), null);
                    if (id != null && value != null) {
                        reverse.put(value, id);
                    }
                }
                break;
            }
            // 写入反向 hash（先删后写，保证干净）
            String reverseKey = PingCodeRedisKeyConstants.VEHICLE_OPTIONS_REVERSE;
            stringRedisTemplate.delete(reverseKey);
            if (!reverse.isEmpty()) {
                stringRedisTemplate.opsForHash().putAll(reverseKey, reverse);
            }
            log.info("refreshVehicleOptionCache,PingCode 车辆选项反向缓存已写入 Redis,size={},reverseKey={}", reverse.size(), reverseKey);
        } catch (Exception e) {
            log.warn("refreshVehicleOptionCache,PingCode 车辆选项缓存刷新失败,Exception={}", e.getMessage(), e);
        }
    }

    private TriggerEventDO requireTriggerEvent(String eventId) {
        TriggerEventDO data = getTriggerEvent(eventId);
        if (data == null) {
            throw new IllegalArgumentException("trigger event not found: " + eventId);
        }
        return data;
    }

    private static class FileTypeAggregate {

        private int count;

        private long totalSize;

    }

    @FunctionalInterface
    private interface EventOperation {

        void execute();

    }
}

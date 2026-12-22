package com.deepway.adc.data.collection.service.trigger;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.deepway.adc.data.collection.controller.admin.trigger.vo.TriggerConfigAckReqVO;
import com.deepway.adc.data.collection.controller.admin.trigger.vo.TriggerEventReportReqVO;
import com.deepway.adc.data.collection.controller.admin.trigger.vo.TriggerUploadAllStatusReqVO;
import com.deepway.adc.data.collection.controller.admin.trigger.vo.TriggerUploadFilesReqVO;
import com.deepway.adc.data.collection.controller.admin.trigger.vo.TriggerUploadSingleStatusReqVO;
import com.deepway.adc.data.collection.controller.admin.trigger.vo.TriggerVehicleHeartbeatPageReqVO;
import com.deepway.adc.data.collection.controller.admin.trigger.vo.TriggerVehicleOnlineDetailRespVO;
import com.deepway.adc.data.collection.controller.admin.trigger.vo.TriggerVehicleOnlineEventRespVO;
import com.deepway.adc.data.collection.controller.admin.trigger.vo.TriggerVehicleOnlineSessionRespVO;
import com.deepway.adc.data.collection.controller.admin.trigger.vo.TriggerVehicleStatsRespVO;
import com.deepway.adc.data.collection.dal.dataobject.trigger.TriggerVehicleHeartbeatDO;
import com.deepway.adc.data.collection.dal.postgresql.trigger.TriggerVehicleHeartbeatMapper;
import com.deepway.adc.data.collection.enums.trigger.TriggerConstants;
import com.deepway.adc.data.collection.enums.trigger.TriggerRedisKeyConstants;
import com.deepway.adc.data.collection.enums.trigger.TriggerTaskStatus;
import com.deepway.adc.data.collection.enums.trigger.TriggerVehicleOnlineStatus;
import com.deepway.adc.data.collection.mq.message.trigger.TriggerKafkaUpstreamMessage;
import com.deepway.adc.framework.common.pojo.PageResult;
import com.deepway.adc.framework.tenant.core.context.TenantContextHolder;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.apache.kafka.clients.consumer.ConsumerRecord;
import org.redisson.api.RLock;
import org.redisson.api.RedissonClient;
import org.springframework.stereotype.Service;
import org.springframework.util.CollectionUtils;
import org.springframework.util.StringUtils;

import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.TimeUnit;
import java.util.function.Consumer;

import static com.deepway.adc.data.collection.service.trigger.TriggerCommonUtils.OBJECT_MAPPER;
import static com.deepway.adc.data.collection.service.trigger.TriggerCommonUtils.boolValue;
import static com.deepway.adc.data.collection.service.trigger.TriggerCommonUtils.defaultString;
import static com.deepway.adc.data.collection.service.trigger.TriggerCommonUtils.doubleValue;
import static com.deepway.adc.data.collection.service.trigger.TriggerCommonUtils.firstText;
import static com.deepway.adc.data.collection.service.trigger.TriggerCommonUtils.intValue;
import static com.deepway.adc.data.collection.service.trigger.TriggerCommonUtils.isValidVin;
import static com.deepway.adc.data.collection.service.trigger.TriggerCommonUtils.longValue;
import static com.deepway.adc.data.collection.service.trigger.TriggerCommonUtils.normalizeVin;
import static com.deepway.adc.data.collection.service.trigger.TriggerCommonUtils.nodeValue;
import static com.deepway.adc.data.collection.service.trigger.TriggerCommonUtils.parseTime;
import static com.deepway.adc.data.collection.service.trigger.TriggerCommonUtils.textValue;
import static com.deepway.adc.data.collection.service.trigger.TriggerCommonUtils.toListMap;
import static com.deepway.adc.data.collection.service.trigger.TriggerCommonUtils.toMap;
import static com.deepway.adc.data.collection.service.trigger.TriggerCommonUtils.toStringList;
import static com.deepway.adc.data.collection.service.trigger.TriggerCommonUtils.toEpochMilli;
import static com.deepway.adc.data.collection.service.trigger.TriggerCommonUtils.toLocalDateTime;
import static com.deepway.adc.data.collection.service.trigger.TriggerCommonUtils.tryLock;
import static com.deepway.adc.data.collection.service.trigger.TriggerCommonUtils.unlock;

/**
 * Trigger Kafka 上行服务：消息解析、去重锁、按 serviceId 分发到各领域服务，以及心跳维护。
 */
@Service
@RequiredArgsConstructor
@Slf4j
public class TriggerKafkaUpstreamServiceImpl implements TriggerKafkaUpstreamService {

    private static final ObjectMapper PAYLOAD_OBJECT_MAPPER = new ObjectMapper();

    private final TriggerVehicleHeartbeatMapper triggerVehicleHeartbeatMapper;
    private final RedissonClient redissonClient;
    private final TriggerReleaseService releaseService;
    private final TriggerEventService eventService;
    private final TriggerUploadService uploadService;
    private final TriggerVehicleHeartbeatLogService heartbeatLogService;
    private final TriggerVehicleSlsQueryService vehicleSlsQueryService;

    @Override
    public TriggerKafkaUpstreamMessage parse(Object payload) {
        try {
            payload = unwrapPayload(payload);
            if (payload instanceof TriggerKafkaUpstreamMessage message) {
                return message;
            }
            if (payload instanceof String text) {
                return PAYLOAD_OBJECT_MAPPER.readValue(text, TriggerKafkaUpstreamMessage.class);
            }
            return PAYLOAD_OBJECT_MAPPER.convertValue(payload, TriggerKafkaUpstreamMessage.class);
        } catch (Exception e) {
            throw new IllegalArgumentException("Trigger Kafka 上行消息解析失败", e);
        }
    }

    private Object unwrapPayload(Object payload) {
        if (payload instanceof ConsumerRecord<?, ?> record) {
            return record.value();
        }
        return payload;
    }

    @Override
    public void consume(Object payload) {
        consumeKafkaUpstream(parse(payload));
    }

    public void consumeKafkaUpstream(TriggerKafkaUpstreamMessage message) {
        runWithDefaultTenant(() -> {
            Integer serviceId = intValue(message.getJsonData(), "serviceId");
            Integer serviceFunction = intValue(message.getJsonData(), "serviceFunction");
            if (serviceId == null || serviceFunction == null) {
                log.warn("consumeKafkaUpstream,serviceId/serviceFunction 为空,id={},vin={},serviceId={},serviceFunction={},traceId={}", message.getId(), message.getVin(), serviceId, serviceFunction, message.getTraceId());
                return;
            }

            // 心跳（57）允许 VIN 缺失时从报文体兜底解析；其余上行消息（配置 54、事件 55、上传 56）后续均按 VIN 定位车辆与下发记录，VIN 非法直接丢弃
            if (serviceId != 57 && !isValidVin(message.getVin())) {
                log.warn("consumeKafkaUpstream,VIN 不符合要求,丢弃消息,id={},vin={},serviceId={},serviceFunction={},traceId={}",
                        message.getId(), message.getVin(), serviceId, serviceFunction, message.getTraceId());
                return;
            }

            // serviceData 只解析一次：body 为核心数据载体，messageId 供去重锁与 ACK 透传
            JsonNode raw = parseTriggerServiceData(message);
            JsonNode body = extractServiceBody(raw);
            if (body == null) {
                log.warn("consumeKafkaUpstream,Trigger serviceData 为空或无法解析,id={},vin={},serviceId={},traceId={}", message.getId(), message.getVin(), serviceId, message.getTraceId());
                return;
            }
            String messageId = resolveMessageId(raw);
            withKafkaMessageLock(messageId, () -> dispatchTriggerKafkaUpstream(message, serviceId, serviceFunction, body, messageId));
        });
    }

    private void dispatchTriggerKafkaUpstream(TriggerKafkaUpstreamMessage message, Integer serviceId, Integer serviceFunction, JsonNode body, String messageId) {
        String vin = message.getVin();
        switch (serviceId) {
            case 54 -> consumeTriggerConfig(message, serviceFunction, body);
            case 55 -> consumeTriggerEvent(message, serviceFunction, body, vin, messageId);
            case 56 -> consumeTriggerUpload(message, serviceFunction, body, vin, messageId);
            case 57 -> consumeTriggerHeartbeat(message, serviceFunction, body, vin);
            default ->
                    log.debug("consumeKafkaUpstream,忽略未支持 Trigger serviceId,id={},vin={},serviceId={},serviceFunction={}",
                            message.getId(), vin, serviceId, serviceFunction);
        }
    }

    private void consumeTriggerConfig(TriggerKafkaUpstreamMessage message, Integer serviceFunction, JsonNode body) {
        if (serviceFunction == 1) {
            TriggerConfigAckReqVO reqVO = toConfigAckReq(body);
            releaseService.ackConfig(reqVO);
            return;
        }
        if (serviceFunction == 3) {
            log.info("consumeTriggerConfig,收到配置版本校验响应上报,id={},vin={},body={}", message.getId(), message.getVin(), body);
            return;
        }
        log.debug("consumeTriggerConfig,忽略非车端上行功能,id={},vin={},serviceFunction={}", message.getId(), message.getVin(), serviceFunction);
    }

    private void consumeTriggerEvent(TriggerKafkaUpstreamMessage message, Integer serviceFunction, JsonNode body, String vin, String messageId) {
        if (serviceFunction != 0) {
            log.warn("consumeTriggerEvent,忽略非车端上行功能,id={},vin={},serviceFunction={}", message.getId(), vin, serviceFunction);
            return;
        }
        TriggerEventReportReqVO reqVO = toEventReportReq(body, vin);
        reqVO.setUpstreamMessageId(messageId);
        eventService.reportEvent(reqVO);
    }

    private void consumeTriggerUpload(TriggerKafkaUpstreamMessage message, Integer serviceFunction, JsonNode body, String vin, String messageId) {
        switch (serviceFunction) {
            case 1 -> uploadService.handleUploadAuthAck(body);
            case 2 -> uploadService.updateSingleUploadStatus(toSingleUploadStatusReq(body));
            case 3 -> uploadService.updateAllUploadStatus(toAllUploadStatusReq(body));
            case 4 -> uploadService.handleTokenRefreshRequest(body, vin);
            case 6 -> uploadService.handleUploadFilesRequest(uploadService.toUploadFilesReq(vin, body, messageId));
            default -> log.debug("consumeTriggerUpload,忽略非车端上行功能,id={},vin={},serviceFunction={}",
                    message.getId(), vin, serviceFunction);
        }
    }

    private void consumeTriggerHeartbeat(TriggerKafkaUpstreamMessage message, Integer serviceFunction, JsonNode body, String vin) {
        if (serviceFunction == 0) {
            upsertVehicleHeartbeat(message, body, vin);
            return;
        }
        log.debug("consumeTriggerHeartbeat,忽略未知功能,id={},vin={},serviceFunction={}",
                message.getId(), vin, serviceFunction);
    }

    private void upsertVehicleHeartbeat(TriggerKafkaUpstreamMessage message, JsonNode body, String vin) {
        String resolvedVin = firstText(vin, textValue(message.getJsonData(), "vin"), textValue(body, "vin"));
        if (!StringUtils.hasText(resolvedVin)) {
            log.warn("upsertVehicleHeartbeat,心跳 VIN 为空,id={},traceId={},body={}", message.getId(), message.getTraceId(), body);
            return;
        }
        String vehicleType = textValue(body, "vehicle_type");
        String vehicleId = textValue(body, "vehicle_id");
        Map<String, Object> softwareVersions = resolveSoftwareVersions(body);
        String activeConfigId = textValue(body, "active_config_id");
        Integer activeConfigVersion = intValue(body, "active_config_version");
        String engineVersion = textValue(body, "engine_version");
        // 在离线判断以服务端时间为基准：优先用 receiveTime（平台接收时间），兜底当前时间。
        LocalDateTime heartbeatTime = parseTime(null, message.getReceiveTime());

        TriggerVehicleHeartbeatDO incoming = buildIncomingHeartbeat(
                resolvedVin, vehicleType, vehicleId, softwareVersions, engineVersion,
                activeConfigId, activeConfigVersion, heartbeatTime, body);

        String lockKey = TriggerRedisKeyConstants.VEHICLE_HEARTBEAT_LOCK + resolvedVin;
        RLock lock = redissonClient.getLock(lockKey);
        boolean locked = tryLock(lock, lockKey, 1, 5, TimeUnit.SECONDS);
        if (!locked) {
            throw new IllegalStateException("trigger vehicle heartbeat is processing: " + resolvedVin);
        }

        TriggerVehicleHeartbeatDO savedHeartbeat = null;
        boolean onlineChanged = false;
        try {
            TriggerVehicleHeartbeatDO existing = triggerVehicleHeartbeatMapper.selectOne(Wrappers.<TriggerVehicleHeartbeatDO>lambdaQuery()
                    .eq(TriggerVehicleHeartbeatDO::getVin, resolvedVin)
                    .last("limit 1"));
            if (existing == null) {
                triggerVehicleHeartbeatMapper.insert(incoming);
                savedHeartbeat = incoming;
            } else {
                onlineChanged = existing.getOnlineStatus() == TriggerVehicleOnlineStatus.OFFLINE;
                mergeHeartbeatFields(existing, incoming);
                triggerVehicleHeartbeatMapper.updateById(existing);
                savedHeartbeat = existing;
            }
        } catch (Exception e) {
            log.error("upsertVehicleHeartbeat,记录 Trigger 心跳失败,id={},vin={},vehicleType={},heartbeatTime={}",
                    message.getId(), resolvedVin, vehicleType, heartbeatTime, e);
        } finally {
            unlock(lock);
        }
        if (savedHeartbeat == null) {
            savedHeartbeat = incoming;
        }
        heartbeatLogService.logHeartbeatReceived(message, savedHeartbeat, heartbeatTime);
        if (onlineChanged) {
            heartbeatLogService.logOnlineChanged(savedHeartbeat, heartbeatTime);
        }
        log.debug("upsertVehicleHeartbeat,记录 Trigger 心跳,id={},vin={},vehicleType={},heartbeatTime={}",
                message.getId(), resolvedVin, vehicleType, heartbeatTime);
    }

    /**
     * 根据本次心跳报文构造一个完整的 TriggerVehicleHeartbeatDO 对象（未持久化）。
     */
    private TriggerVehicleHeartbeatDO buildIncomingHeartbeat(String resolvedVin, String vehicleType, String vehicleId,
                                                             Map<String, Object> softwareVersions, String engineVersion,
                                                             String activeConfigId, Integer activeConfigVersion,
                                                             LocalDateTime heartbeatTime, JsonNode body) {
        return TriggerVehicleHeartbeatDO.builder()
                .vin(resolvedVin)
                .vehicleType(vehicleType)
                .vehicleId(vehicleId)
                .softwareVersions(softwareVersions)
                .engineVersion(engineVersion)
                .masterCpuUsagePercent(doubleValue(body, "master_cpu_usage_percent"))
                .masterCpuOverLimit(doubleValue(body, "master_cpu_over_limit"))
                .masterMemUsage(doubleValue(body, "master_mem_usage"))
                .masterMemTotal(doubleValue(body, "master_mem_total"))
                .masterDiskUsage(doubleValue(body, "master_disk_usage"))
                .masterDiskTotal(doubleValue(body, "master_disk_total"))
                .masterPsb(intValue(body, "master_psb"))
                .slaveCpuUsagePercent(doubleValue(body, "slave_cpu_usage_percent"))
                .slaveCpuOverLimit(doubleValue(body, "slave_cpu_over_limit"))
                .slaveMemUsage(doubleValue(body, "slave_mem_usage"))
                .slaveMemTotal(doubleValue(body, "slave_mem_total"))
                .slaveDiskUsage(doubleValue(body, "slave_disk_usage"))
                .slaveDiskTotal(doubleValue(body, "slave_disk_total"))
                .slavePsb(intValue(body, "slave_psb"))
                .tenantId(TriggerConstants.DEFAULT_TENANT_ID)
                .onlineStatus(TriggerVehicleOnlineStatus.ONLINE)
                .lastHeartbeatTime(heartbeatTime)
                .activeConfigId(activeConfigId)
                .activeConfigVersion(activeConfigVersion)
                .build();
    }

    /**
     * 将本次心跳的非空字段合并到已有记录上。
     */
    private void mergeHeartbeatFields(TriggerVehicleHeartbeatDO existing, TriggerVehicleHeartbeatDO incoming) {
        existing.setVehicleType(defaultString(incoming.getVehicleType(), existing.getVehicleType()));
        existing.setVehicleId(defaultString(incoming.getVehicleId(), existing.getVehicleId()));
        Map<String, Object> versions = incoming.getSoftwareVersions();
        if (versions != null && !versions.isEmpty()) {
            existing.setSoftwareVersions(versions);
        }
        existing.setEngineVersion(defaultString(incoming.getEngineVersion(), existing.getEngineVersion()));
        applyResourceMetrics(existing, incoming);
        existing.setOnlineStatus(TriggerVehicleOnlineStatus.ONLINE);
        existing.setLastHeartbeatTime(incoming.getLastHeartbeatTime());
        if (isConfigSwitched(existing, incoming.getActiveConfigId(), incoming.getActiveConfigVersion())) {
            existing.setPreviousConfigId(existing.getActiveConfigId());
            existing.setPreviousConfigVersion(existing.getActiveConfigVersion());
        }
        existing.setActiveConfigId(defaultString(incoming.getActiveConfigId(), existing.getActiveConfigId()));
        if (incoming.getActiveConfigVersion() != null) {
            existing.setActiveConfigVersion(incoming.getActiveConfigVersion());
        }
    }

    /**
     * 仅当 incoming 中的系统资源指标非空时才覆盖 existing，避免旧心跳清空已有数据。
     */
    private void applyResourceMetrics(TriggerVehicleHeartbeatDO existing, TriggerVehicleHeartbeatDO incoming) {
        setIfNotNull(existing::setMasterCpuUsagePercent, incoming.getMasterCpuUsagePercent());
        setIfNotNull(existing::setMasterCpuOverLimit, incoming.getMasterCpuOverLimit());
        setIfNotNull(existing::setMasterMemUsage, incoming.getMasterMemUsage());
        setIfNotNull(existing::setMasterMemTotal, incoming.getMasterMemTotal());
        setIfNotNull(existing::setMasterDiskUsage, incoming.getMasterDiskUsage());
        setIfNotNull(existing::setMasterDiskTotal, incoming.getMasterDiskTotal());
        setIfNotNull(existing::setMasterPsb, incoming.getMasterPsb());
        setIfNotNull(existing::setSlaveCpuUsagePercent, incoming.getSlaveCpuUsagePercent());
        setIfNotNull(existing::setSlaveCpuOverLimit, incoming.getSlaveCpuOverLimit());
        setIfNotNull(existing::setSlaveMemUsage, incoming.getSlaveMemUsage());
        setIfNotNull(existing::setSlaveMemTotal, incoming.getSlaveMemTotal());
        setIfNotNull(existing::setSlaveDiskUsage, incoming.getSlaveDiskUsage());
        setIfNotNull(existing::setSlaveDiskTotal, incoming.getSlaveDiskTotal());
        setIfNotNull(existing::setSlavePsb, incoming.getSlavePsb());
    }

    private static <T> void setIfNotNull(Consumer<T> setter, T value) {
        if (value != null) {
            setter.accept(value);
        }
    }

    /**
     * 解析车端各模块版本：实车心跳以 app_version 字符串上报，形如 "ADCU1:3.0.4_test8"，
     * 多模块用逗号分隔；兼容旧版以对象形式上报的 versions/software_versions/component_versions。
     */
    private Map<String, Object> resolveSoftwareVersions(JsonNode body) {
        String appVersion = textValue(body, "app_version");
        if (!StringUtils.hasText(appVersion)) {
            return null;
        }
        Map<String, Object> parsed = new LinkedHashMap<>();
        for (String segment : appVersion.split(",")) {
            int separator = segment.indexOf(':');
            if (separator <= 0 || separator == segment.length() - 1) {
                continue;
            }
            String module = segment.substring(0, separator).trim();
            String version = segment.substring(separator + 1).trim();
            if (StringUtils.hasText(module) && StringUtils.hasText(version)) {
                parsed.putIfAbsent(module, version);
            }
        }
        return parsed;
    }

    /**
     * 判断车端配置是否发生切换：新上报的配置 id 或版本与现有生效值不同即视为切换。
     * 新上报值为空时沿用现有值，不视为切换。
     */
    private boolean isConfigSwitched(TriggerVehicleHeartbeatDO data, String activeConfigId, Integer activeConfigVersion) {
        if (StringUtils.hasText(activeConfigId) && !activeConfigId.equals(data.getActiveConfigId())) {
            return true;
        }
        return activeConfigVersion != null && !activeConfigVersion.equals(data.getActiveConfigVersion());
    }

    public PageResult<TriggerVehicleHeartbeatDO> listVehicleHeartbeats(TriggerVehicleHeartbeatPageReqVO reqVO) {
        LambdaQueryWrapper<TriggerVehicleHeartbeatDO> query = Wrappers.lambdaQuery();
        query.like(StringUtils.hasText(reqVO.getVin()), TriggerVehicleHeartbeatDO::getVin, reqVO.getVin())
                .like(StringUtils.hasText(reqVO.getVehicleId()), TriggerVehicleHeartbeatDO::getVehicleId, reqVO.getVehicleId())
                .like(StringUtils.hasText(reqVO.getVehicleType()), TriggerVehicleHeartbeatDO::getVehicleType, reqVO.getVehicleType())
                .in(!CollectionUtils.isEmpty(reqVO.getOnlineStatus()), TriggerVehicleHeartbeatDO::getOnlineStatus, reqVO.getOnlineStatus())
                .eq(StringUtils.hasText(reqVO.getActiveConfigId()), TriggerVehicleHeartbeatDO::getActiveConfigId, reqVO.getActiveConfigId())
                .like(StringUtils.hasText(reqVO.getLastReleaseBatch()), TriggerVehicleHeartbeatDO::getLastReleaseBatch, reqVO.getLastReleaseBatch())
                .in(!CollectionUtils.isEmpty(reqVO.getLastDeliveryStatus()), TriggerVehicleHeartbeatDO::getLastDeliveryStatus, reqVO.getLastDeliveryStatus())
                .gt("failed".equals(reqVO.getLastDeliveryResult()), TriggerVehicleHeartbeatDO::getDeliveryFailedCount, 0)
                .eq("success".equals(reqVO.getLastDeliveryResult()), TriggerVehicleHeartbeatDO::getDeliveryFailedCount, 0)
                // 在线车在前（CASE 表达式按列值排序），同状态内按 vin 升序
                .last("ORDER BY CASE WHEN online_status = 'online' THEN 0 ELSE 1 END, vin ASC");
        Page<TriggerVehicleHeartbeatDO> page = triggerVehicleHeartbeatMapper.selectPage(
                new Page<>(reqVO.getPageNo(), reqVO.getPageSize()), query);
        return new PageResult<>(page.getRecords(), page.getTotal());
    }

    public TriggerVehicleStatsRespVO getVehicleStats() {
        Long totalCount = triggerVehicleHeartbeatMapper.selectCount(Wrappers.<TriggerVehicleHeartbeatDO>lambdaQuery());
        Long onlineCount = triggerVehicleHeartbeatMapper.selectCount(Wrappers.<TriggerVehicleHeartbeatDO>lambdaQuery()
                .eq(TriggerVehicleHeartbeatDO::getOnlineStatus, TriggerVehicleOnlineStatus.ONLINE));
        // 异常车辆：存在失败/暂停/超时下发的车辆
        Long abnormalCount = triggerVehicleHeartbeatMapper.selectCount(Wrappers.<TriggerVehicleHeartbeatDO>lambdaQuery()
                .gt(TriggerVehicleHeartbeatDO::getDeliveryFailedCount, 0));
        return TriggerVehicleStatsRespVO.builder()
                .totalCount(totalCount)
                .onlineCount(onlineCount)
                .offlineCount(totalCount - onlineCount)
                .abnormalCount(abnormalCount)
                .build();
    }

    public TriggerVehicleOnlineDetailRespVO getVehicleOnlineDetail(String vin,
                                                                    LocalDateTime startTime,
                                                                    LocalDateTime endTime,
                                                                    Integer limit) {
        TriggerVehicleHeartbeatDO current = triggerVehicleHeartbeatMapper.selectOne(Wrappers.<TriggerVehicleHeartbeatDO>lambdaQuery()
                .eq(TriggerVehicleHeartbeatDO::getVin, vin)
                .last("limit 1"));
        TriggerVehicleSlsQueryService.VehicleOnlineEventsQueryResult slsResult =
                vehicleSlsQueryService.queryOnlineEvents(vin, startTime, endTime, limit);
        TriggerVehicleOnlineDetailRespVO.TriggerVehicleOnlineDetailRespVOBuilder builder = TriggerVehicleOnlineDetailRespVO.builder()
                .vin(current == null ? vin : current.getVin())
                .onlineStatus(current == null || current.getOnlineStatus() == null
                        ? TriggerVehicleOnlineStatus.OFFLINE.getCode()
                        : current.getOnlineStatus().getCode())
                .records(buildOnlineSessions(vin, current == null ? null : current.getVehicleId(), slsResult.getEvents()));
        if (current != null) {
            builder.vehicleId(current.getVehicleId())
                    .vehicleType(current.getVehicleType())
                    .lastHeartbeatTime(toEpochMilli(current.getLastHeartbeatTime()));
        }
        return builder.build();
    }

    /**
     * 将上线/离线事件按时间升序配对为在线会话：ONLINE 开启会话、OFFLINE 关闭会话；
     * 连续 ONLINE 视为上一会话未取到下线记录，孤立的 OFFLINE 视为上线事件在查询窗口外。
     * 结果按时间倒序返回，供在线历史表格直接展示。
     */
    private List<TriggerVehicleOnlineSessionRespVO> buildOnlineSessions(String vin, String vehicleId, List<TriggerVehicleOnlineEventRespVO> events) {
        List<TriggerVehicleOnlineEventRespVO> sorted = events.stream()
                .filter(event -> event.getEventType() != null && event.getEventTime() != null)
                .sorted(Comparator.comparing(TriggerVehicleOnlineEventRespVO::getEventTime))
                .toList();
        List<TriggerVehicleOnlineSessionRespVO> sessions = new ArrayList<>();
        TriggerVehicleOnlineSessionRespVO open = null;
        for (TriggerVehicleOnlineEventRespVO event : sorted) {
            if (event.getEventType() == TriggerVehicleOnlineStatus.ONLINE) {
                if (open != null) {
                    sessions.add(open);
                }
                open = TriggerVehicleOnlineSessionRespVO.builder().onlineTime(event.getEventTime()).build();
            } else {
                if (open == null) {
                    open = TriggerVehicleOnlineSessionRespVO.builder().build();
                }
                open.setOfflineTime(event.getEventTime());
                sessions.add(open);
                open = null;
            }
        }
        if (open != null) {
            sessions.add(open);
        }
        sessions.forEach(session -> {
            session.setVin(vin);
            session.setVehicleId(vehicleId);
            fillSessionDisplay(session);
        });
        Collections.reverse(sessions);
        return sessions;
    }

    /**
     * 填充展示字段：日期取上线时间（缺失时取下线时间），时长 = 下线 - 上线（毫秒），由前端自行格式化。
     */
    private static void fillSessionDisplay(TriggerVehicleOnlineSessionRespVO session) {
        Long baseTime = session.getOnlineTime() != null ? session.getOnlineTime() : session.getOfflineTime();
        if (baseTime != null) {
            session.setDate(toLocalDateTime(baseTime).toLocalDate().toString());
        }
        if (session.getOnlineTime() != null && session.getOfflineTime() != null) {
            session.setOnlineDuration(Math.max(0, session.getOfflineTime() - session.getOnlineTime()));
        }
    }

    public List<String> listVehicleTypes() {
        return triggerVehicleHeartbeatMapper.selectObjs(Wrappers.<TriggerVehicleHeartbeatDO>lambdaQuery()
                        .select(TriggerVehicleHeartbeatDO::getVehicleType)
                        .isNotNull(TriggerVehicleHeartbeatDO::getVehicleType)
                        .ne(TriggerVehicleHeartbeatDO::getVehicleType, "")
                        .groupBy(TriggerVehicleHeartbeatDO::getVehicleType)
                        .orderByAsc(TriggerVehicleHeartbeatDO::getVehicleType))
                .stream()
                .map(Object::toString)
                .toList();
    }

    private void withKafkaMessageLock(String messageId, Runnable operation) {
        if (!StringUtils.hasText(messageId)) {
            operation.run();
            return;
        }
        String lockKey = TriggerRedisKeyConstants.KAFKA_MESSAGE_LOCK + messageId;
        RLock lock = redissonClient.getLock(lockKey);
        boolean locked = tryLock(lock, lockKey, 6, 30, TimeUnit.SECONDS);
        if (!locked) {
            throw new IllegalStateException("trigger kafka message is processing: " + messageId);
        }
        try {
            operation.run();
        } finally {
            unlock(lock);
        }
    }

    /**
     * 取业务 body：新结构 {header:{...}, body:{...}} 取 body，旧结构整体即 body。
     */
    private JsonNode extractServiceBody(JsonNode raw) {
        if (raw == null) {
            return null;
        }
        JsonNode body = raw.path("body");
        if (!body.isMissingNode() && !body.isNull() && body.isObject()) {
            return body;
        }
        return raw;
    }

    /**
     * messageId 提取：旧结构在顶层，新结构在 header 下。
     */
    private String resolveMessageId(JsonNode raw) {
        if (raw == null) {
            return null;
        }
        return textValue(raw.path("header"), "message_id");
    }

    /**
     * serviceData 为 JSON 字符串（少数场景为对象），解析为 JsonNode 供后续取 body/messageId。
     */
    private JsonNode parseTriggerServiceData(TriggerKafkaUpstreamMessage message) {
        JsonNode jsonData = message.getJsonData();
        if (jsonData == null || jsonData.isNull()) {
            return null;
        }
        JsonNode serviceDataJson = jsonData.path("serviceData");
        if (serviceDataJson.isMissingNode() || serviceDataJson.isNull()) {
            return null;
        }
        if (serviceDataJson.isObject()) {
            return serviceDataJson;
        }
        if (!serviceDataJson.isTextual()) {
            return null;
        }
        try {
            return OBJECT_MAPPER.readTree(serviceDataJson.asText());
        } catch (JsonProcessingException e) {
            log.warn("parseTriggerServiceData,serviceData 不是合法 JSON,id={},vin={},value={}", message.getId(), message.getVin(), serviceDataJson.asText());
            return null;
        }
    }

    private void runWithDefaultTenant(Runnable operation) {
        Long tenantId = TenantContextHolder.getTenantId();
        if (tenantId != null) {
            operation.run();
            return;
        }
        try {
            TenantContextHolder.setTenantId(TriggerConstants.DEFAULT_TENANT_ID);
            operation.run();
        } finally {
            TenantContextHolder.clear();
        }
    }

    private TriggerConfigAckReqVO toConfigAckReq(JsonNode body) {
        TriggerConfigAckReqVO reqVO = new TriggerConfigAckReqVO();
        reqVO.setDeliveryId(textValue(body, "delivery_id"));
        reqVO.setConfigId(textValue(body, "config_id"));
        reqVO.setVersion(intValue(body, "version"));
        reqVO.setStatus(defaultString(textValue(body, "status"), TriggerConstants.ACK_SUCCESS));
        reqVO.setActiveVersion(intValue(body, "active_version"));
        reqVO.setErrorReason(textValue(body, "error_reason"));
        reqVO.setEngineVersion(textValue(body, "engine_version"));
        return reqVO;
    }

    private TriggerEventReportReqVO toEventReportReq(JsonNode body, String vin) {
        TriggerEventReportReqVO reqVO = new TriggerEventReportReqVO();
        reqVO.setEventId(textValue(body, "event_id"));
        reqVO.setRefEventIds(toStringList(nodeValue(body, "ref_event_ids")));
        reqVO.setVehicleId(vin);
        reqVO.setTriggerId(textValue(body, "trigger_id"));
        reqVO.setTriggerName(textValue(body, "trigger_name"));
        reqVO.setTriggerTime(longValue(body, "trigger_time"));
        reqVO.setConfigId(textValue(body, "config_id"));
        // 兼容老版本（Integer）和新版本（String）的 configVersion
        reqVO.setConfigVersion(textValue(body, "config_version"));
        reqVO.setTriggerVersion(intValue(body, "trigger_version"));
        reqVO.setReportedVehicleId(textValue(body, "vehicle_id"));
        // priority 默认值由业务层兜底，解析层如实透传
        reqVO.setPriority(textValue(body, "priority"));
        reqVO.setSceneDesc(textValue(body, "scene_desc"));
        reqVO.setVehicleState(toMap(nodeValue(body, "vehicle_state")));
        reqVO.setFiles(toListMap(nodeValue(body, "files")));
        return reqVO;
    }

    private TriggerUploadSingleStatusReqVO toSingleUploadStatusReq(JsonNode body) {
        TriggerUploadSingleStatusReqVO reqVO = new TriggerUploadSingleStatusReqVO();
        reqVO.setTaskId(textValue(body, "task_id"));
        reqVO.setEventId(textValue(body, "event_id"));
        reqVO.setFilePath(textValue(body, "file_path"));
        reqVO.setOssBucket(textValue(body, "oss_bucket", "bucket"));
        reqVO.setOssKey(textValue(body, "oss_key"));
        reqVO.setEtag(textValue(body, "etag"));
        reqVO.setFileSize(longValue(body, "file_size"));
        reqVO.setStatus(defaultString(textValue(body, "status"), "success"));
        reqVO.setCompletedTime(longValue(body, "completed_time"));
        reqVO.setErrorMessage(textValue(body, "error_message"));
        return reqVO;
    }

    private TriggerUploadAllStatusReqVO toAllUploadStatusReq(JsonNode body) {
        TriggerUploadAllStatusReqVO reqVO = new TriggerUploadAllStatusReqVO();
        reqVO.setTaskId(textValue(body, "task_id"));
        reqVO.setEventId(textValue(body, "event_id"));
        reqVO.setStatus(defaultString(textValue(body, "status"), TriggerTaskStatus.COMPLETED.getCode()));
        Boolean allUploaded = boolValue(body, "all_uploaded", "alluploaded");
        reqVO.setAllUploaded(allUploaded != null ? allUploaded : TriggerTaskStatus.COMPLETED.getCode().equals(reqVO.getStatus()));
        reqVO.setSuccessFiles(toStringList(nodeValue(body, "success_files")));
        reqVO.setFailedFiles(toStringList(nodeValue(body, "failed_files")));
        return reqVO;
    }
}

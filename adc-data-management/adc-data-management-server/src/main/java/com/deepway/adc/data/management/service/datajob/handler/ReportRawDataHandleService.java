package com.deepway.adc.data.management.service.datajob.handler;

import com.deepway.adc.data.management.service.datajob.enums.ActionType;
import com.deepway.adc.data.management.service.datajob.manager.DataJobDispatchManager;
import com.deepway.adc.data.management.service.datajob.model.AgentPayloadMessage;
import com.deepway.adc.data.management.service.datajob.model.payload.AckPayload;
import com.deepway.adc.data.management.service.datajob.model.payload.ReportRawDataPayload;
import com.deepway.adc.data.management.service.datajob.repository.DataRawIndexRepository;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;

import jakarta.annotation.Resource;
import java.util.Date;
import java.util.List;
import java.util.Objects;

/**
 * 原始数据上报处理器（Agent → 云端）
 * 处理 RAW_DATA_REPORT 消息，将原始数据索引同步到数据库
 */
@Service
@Slf4j
public class ReportRawDataHandleService extends AbstractMessageHandler<ReportRawDataPayload, AckPayload> {

    @Resource
    private DataRawIndexRepository dataRawIndexRepository;

    @Resource
    private DataJobDispatchManager dataJobDispatchManager;

    @Override
    public AgentPayloadMessage<AckPayload> doHandle(AgentPayloadMessage<ReportRawDataPayload> message) {
        log.info("磁盘在线数据上报 {}", message);
        ReportRawDataPayload payload = message.getPayloadObj();

        // 兼容报文：用 rawDatas 中最小 startTime / 最大 endTime 补充顶层字段
        if (payload.getRawDatas() != null && !payload.getRawDatas().isEmpty()) {
            Date minStartTime = payload.getRawDatas().stream()
                    .map(ReportRawDataPayload.RawDataItem::getStartTime)
                    .filter(Objects::nonNull)
                    .min(Date::compareTo)
                    .orElse(null);
            Date maxEndTime = payload.getRawDatas().stream()
                    .map(ReportRawDataPayload.RawDataItem::getEndTime)
                    .filter(Objects::nonNull)
                    .max(Date::compareTo)
                    .orElse(null);
            if (payload.getStartTime() == null && minStartTime != null) {
                payload.setStartTime(minStartTime);
            }
            if (payload.getEndTime() == null && maxEndTime != null) {
                payload.setEndTime(maxEndTime);
            }
        }

        // 参数校验
        validate(payload);

        log.info("RawData sync agentId:{} dataDay:{} carId:{} startTime:{} diskStatus:{}",
                message.getAgentId(), payload.getDataDay(), payload.getCarId(),
                payload.getStartTime(), payload.getDiskStatus());

        boolean syncSuccess = dataRawIndexRepository.fullSyncAgentDataRawIndex(payload, message.getAgentId());
        if (syncSuccess && "online".equalsIgnoreCase(payload.getDiskStatus())) {
            dataJobDispatchManager.triggerDispatchByOnlineRawData(payload, message.getAgentId());
        }
        return AgentPayloadMessage.successAckResponse(message);
    }

    private void validate(ReportRawDataPayload payload) {
        if (payload.getDataDay() == null) {
            throw new IllegalArgumentException("dataDay 不能为空");
        }
        if (payload.getCarId() == null || payload.getCarId().isEmpty()) {
            throw new IllegalArgumentException("carId 不能为空");
        }
        if (payload.getCarIdType() == null || payload.getCarIdType().isEmpty()) {
            throw new IllegalArgumentException("carIdType 不能为空");
        }
        if (!"full".equals(payload.getReportType())) {
            throw new IllegalArgumentException("目前只支持全量上报(reportType=full)");
        }
        if (payload.getStartTime() == null) {
            throw new IllegalArgumentException("startTime 不能为空");
        }
        if (payload.getEndTime() == null) {
            throw new IllegalArgumentException("endTime 不能为空");
        }
        if (!payload.getStartTime().before(payload.getEndTime())) {
            throw new IllegalArgumentException("startTime 必须早于 endTime");
        }
    }

    @Override
    public Class<ReportRawDataPayload> getPayloadClass() {
        return ReportRawDataPayload.class;
    }

    @Override
    public String getAction() {
        return ActionType.RAW_DATA_REPORT.getValue();
    }
}

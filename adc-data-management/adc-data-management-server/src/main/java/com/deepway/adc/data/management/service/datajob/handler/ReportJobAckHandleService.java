package com.deepway.adc.data.management.service.datajob.handler;

import com.deepway.adc.data.management.service.datajob.constant.BizConstant;
import com.deepway.adc.data.management.service.datajob.entity.DataJobDO;
import com.deepway.adc.data.management.service.datajob.enums.ActionType;
import com.deepway.adc.data.management.service.datajob.model.AgentPayloadMessage;
import com.deepway.adc.data.management.service.datajob.model.JobStatusFollowFactory;
import com.deepway.adc.data.management.service.datajob.model.payload.AckPayload;
import com.deepway.adc.data.management.service.datajob.model.payload.ReportJobAckPayload;
import com.deepway.adc.data.management.service.datajob.manager.DataJobStatusFollowManager;
import com.deepway.adc.data.management.service.datajob.repository.DataJobRepository;
import lombok.extern.slf4j.Slf4j;
import org.slf4j.MDC;
import org.springframework.stereotype.Service;

import jakarta.annotation.Resource;

/**
 * 作业下发 ACK 处理器（Agent → 云端）
 * Agent 收到 JOB_DISPATCH 消息后，返回的确认/失败响应
 */
@Service
@Slf4j
public class ReportJobAckHandleService extends AbstractMessageHandler<ReportJobAckPayload, AckPayload> {

    @Resource
    private DataJobRepository dataJobRepository;

    @Resource
    private DataJobStatusFollowManager dataJobStatusFollowManager;

    @Override
    public AgentPayloadMessage<AckPayload> doHandle(AgentPayloadMessage<ReportJobAckPayload> message) {
        log.info("Job Ack Report {}", message);
        ReportJobAckPayload ackPayload = message.getPayloadObj();

        if (ackPayload.getData() == null || ackPayload.getData().getJobId() == null) {
            log.warn("ReportJobAckPayload data or jobId is null, agentId:{}", message.getAgentId());
            return null;
        }

        DataJobDO dataJobDO = dataJobRepository.getById(ackPayload.getData().getJobId());
        if (dataJobDO == null) {
            log.info("ReportJobAckPayload handle jobId:{} not found", ackPayload.getData().getJobId());
            return null;
        }

        MDC.put("uri", dataJobDO.getReqJobId());
        try {
            if (ackPayload.yesSuccess()) {
                // 如果作业已提交过（status >= PROGRESS 且 sceneDataStatus >= SLICE），直接忽略
                if (yesSubmitEnd(dataJobDO)) {
                    log.info("job already submit end, jobId:{} status:{} sceneStatus:{}",
                            dataJobDO.getId(), dataJobDO.getStatus(), dataJobDO.getSceneDataStatus());
                    return null;
                }
                dataJobRepository.updateJobReportSuccess(dataJobDO, () -> {
                    dataJobStatusFollowManager.sendStatusFollowMess(
                            JobStatusFollowFactory.buildFollowJobStatus(dataJobDO));
                });
            } else {
                log.warn("job ack fail, jobId:{} code:{} msg:{}",
                        dataJobDO.getId(), ackPayload.getCode(), ackPayload.getMessage());
                dataJobRepository.updateJobSubmitFail(dataJobDO);
            }
        } finally {
            MDC.remove("uri");
        }
        return null;
    }

    /**
     * 判断作业是否已提交完成（status >= PROGRESS 且 sceneDataStatus >= SLICE）
     */
    private boolean yesSubmitEnd(DataJobDO job) {
        Integer status = job.getStatus();
        Integer sceneStatus = job.getSceneDataStatus();
        return status != null && status >= BizConstant.DataJob.STATUS_PROGRESS
                && sceneStatus != null && sceneStatus >= BizConstant.DataJob.Scene_status_SLICE;
    }

    @Override
    public Class<ReportJobAckPayload> getPayloadClass() {
        return ReportJobAckPayload.class;
    }

    @Override
    public String getAction() {
        return ActionType.JOB_DISPATCH.getValue();
    }
}

package com.deepway.adc.data.management.service.datajob.handler;

import com.deepway.adc.data.management.service.datajob.enums.ActionType;
import com.deepway.adc.data.management.service.datajob.model.AgentPayloadMessage;
import com.deepway.adc.data.management.service.datajob.model.DataSceneResultBO;
import com.deepway.adc.data.management.service.datajob.model.payload.AckPayload;
import com.deepway.adc.data.management.service.datajob.model.payload.ReportSceneResultPayload;
import com.deepway.adc.data.management.service.datajob.entity.DataJobDO;
import com.deepway.adc.data.management.service.datajob.entity.DataJobReqDO;
import com.deepway.adc.data.management.service.datajob.manager.DataJobHandleManager;
import com.deepway.adc.data.management.service.datajob.repository.DataJobRepository;
import com.deepway.adc.data.management.service.datajob.repository.DataJobReqRepository;
import lombok.extern.slf4j.Slf4j;
import org.slf4j.MDC;
import org.springframework.stereotype.Service;
import org.springframework.util.Assert;

import jakarta.annotation.Resource;

/**
 * 作业结果上报处理器
 */
@Service
@Slf4j
public class ReportSceneResultHandleService extends AbstractMessageHandler<ReportSceneResultPayload, AckPayload> {

    @Resource
    private DataJobHandleManager dataJobHandleManager;

    @Resource
    private DataJobReqRepository dataJobReqRepository;

    @Resource
    private DataJobRepository dataJobRepository;

    @Override
    public AgentPayloadMessage<AckPayload> doHandle(AgentPayloadMessage<ReportSceneResultPayload> message) {
        ReportSceneResultPayload payload = message.getPayloadObj();
        log.info("Job SceneResult Report doHandle jobId:{} sceneStatus:{} status:{} agentId:{}", payload.getJobId(), payload.getSceneStatus(), payload.getStatus(), message.getAgentId());

        // Agent 返回 error 响应（如 "Job not found"），不进入业务流程
        if ("error".equals(payload.getStatus())) {
            log.warn("Job SceneResult error from agent, jobId:{}, code:{}, message:{}", payload.getJobId(), payload.getCode(), payload.getMessage());
            return null;
        }

        if (payload.getJobId() == null || payload.getSceneStatus() == null) {
            log.warn("Job SceneResult missing required field, jobId:{}, sceneStatus:{}",
                    payload.getJobId(), payload.getSceneStatus());
            return null;
        }
        DataJobDO dataJobDO = dataJobRepository.getById(payload.getJobId());
        MDC.put("uri", payload.getReqJobId());
        Assert.isTrue(dataJobDO != null, "作业不存在");
        DataJobReqDO reqDO = dataJobReqRepository.getById(dataJobDO.getReqJobRowId());
        Assert.isTrue(reqDO != null, "作业需求不存在");

        DataSceneResultBO dataSceneResultBO = new DataSceneResultBO(dataJobDO, reqDO, payload.getSceneStatus(), payload.getSceneDatas(), payload.getErrorMessage());
        dataJobHandleManager.reportHandleJob(dataSceneResultBO);

        return AgentPayloadMessage.successAckResponse(message);
    }

    @Override
    public String getAction() {
        return ActionType.JOB_SCENE_RESULT_REPORT.getValue();
    }

    @Override
    public Class<ReportSceneResultPayload> getPayloadClass() {
        return ReportSceneResultPayload.class;
    }
}

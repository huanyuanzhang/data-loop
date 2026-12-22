package com.deepway.adc.data.management.service.datajob.manager;

import com.deepway.adc.data.management.service.datajob.RtTaskEventService;
import com.deepway.adc.data.management.service.datajob.constant.BizConstant;
import com.deepway.adc.data.management.service.datajob.config.DataJobProperties;
import com.deepway.adc.data.management.service.datajob.entity.DataJobDO;
import com.deepway.adc.data.management.service.datajob.entity.DataJobReqDO;
import com.deepway.adc.data.management.service.datajob.entity.DataSceneIndexDO;
import com.deepway.adc.data.management.service.datajob.enums.ActionType;
import com.deepway.adc.data.management.service.datajob.model.AgentPayloadMessage;
import com.deepway.adc.data.management.service.datajob.model.DataSceneResultBO;
import com.deepway.adc.data.management.service.datajob.model.JobDispatchPayload;
import com.deepway.adc.data.management.service.datajob.model.JobStatusFollowFactory;
import com.deepway.adc.data.management.service.datajob.model.payload.ReportSceneResultPayload;
import com.deepway.adc.data.management.service.datajob.repository.DataJobRepository;
import com.deepway.adc.data.management.service.datajob.repository.DataJobReqRepository;
import com.deepway.adc.data.management.service.datajob.repository.DataSceneIndexRepository;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import jakarta.annotation.Resource;

import java.time.format.DateTimeFormatter;
import java.util.List;
import java.util.Map;
import java.util.concurrent.Executor;
import java.util.stream.Collectors;

/**
 * 作业处理管理器 — 负责作业下发提交和询问
 */
@Component
@Slf4j
public class DataJobHandleManager {

    private static final ObjectMapper OBJECT_MAPPER = new ObjectMapper();
    private static final DateTimeFormatter RAW_DATA_DAY_FORMATTER = DateTimeFormatter.BASIC_ISO_DATE;

    @Resource
    private DataJobRepository dataJobRepository;

    @Resource
    private DataJobReqRepository dataJobReqRepository;

    @Resource
    private DataJobStatusFollowManager dataJobStatusFollowManager;

    @Resource
    private DataSceneIndexRepository dataSceneIndexRepository;

    @Resource
    private DataJobProperties dataJobProperties;

    @Resource
    private AgentMessageManager agentMessageManager;

    @Resource
    private RtTaskEventService rtTaskEventService;

    @Resource(name = "taskExecutor")
    private Executor execute;

    /**
     * 作业下发提交
     */
    public boolean submitHandleJob(DataJobDO jobDO) {
        try {
            execute.execute(() -> {
                try {
                    log.info("submitHandleJob: start, reqJobId={}, jobId={}, agent={}, locationType={}",
                            jobDO.getReqJobId(), jobDO.getId(), jobDO.getLocationAgent(), jobDO.getLocationType());
                    boolean result = false;

                    switch (jobDO.getLocationType()) {
                        case BizConstant.DataJob.Location_Type_Cloud:
                            // TODO: Cloud 作业处理
                            result = true;
                            break;
                        case BizConstant.DataJob.Location_Type_EDGE:
                            // 构建 payload 并通过 AgentMessageManager 发送
                            AgentPayloadMessage<JobDispatchPayload> payloadMsg = buildAgentPayloadMessage(jobDO);
                            result = agentMessageManager.send(payloadMsg);
                            break;
                        default:
                            return;
                    }
                    if (!result) {
                        log.warn("submitHandleJob: send failed, reqJobId={}, jobId={}, agent={}",
                                jobDO.getReqJobId(), jobDO.getId(), jobDO.getLocationAgent());
                    }
                    // 作业是等待状态且发送成功，更新为处理中
                    if (BizConstant.DataJob.STATUS_WAIT == jobDO.getStatus() && result) {
                        try {
                            // 简化：直接更新状态
                            dataJobRepository.lambdaUpdate()
                                    .set(DataJobDO::getStatus, BizConstant.DataJob.STATUS_PROGRESS)
                                    .eq(DataJobDO::getId, jobDO.getId())
                                    .eq(DataJobDO::getStatus, BizConstant.DataJob.STATUS_WAIT)
                                    .update();
                            jobDO.setStatus(BizConstant.DataJob.STATUS_PROGRESS);
                            dataJobStatusFollowManager.sendStatusFollowMess(
                                    JobStatusFollowFactory.buildFollowJobStatus(jobDO));
                        } catch (Exception e) {
                            log.warn("submitHandleJob: update status to PROGRESS failed, reqJobId={}, jobId={}",
                                    jobDO.getReqJobId(), jobDO.getId(), e);
                        }
                    }
                    log.info("submitHandleJob: done, reqJobId={}, jobId={}, sendResult={}", jobDO.getReqJobId(), jobDO.getId(), result);
                } catch (Exception e) {
                    log.error("error Job handle submit, reqJobId:{}, jobId:{}", jobDO.getReqJobId(), jobDO.getId(), e);
                }
            });
        } catch (Exception e) {
            log.error("error Job submit, reqJobId:{}, jobId:{}", jobDO.getReqJobId(), jobDO.getId(), e);
            return false;
        }
        return true;
    }

    /**
     * 重试发送待下发的作业（定时任务调用）
     * <p>
     * 检查 agent 是否在本节点在线，若是则发送并通过 CAS 将状态从 WAIT 推进到 PROGRESS。
     *
     * @return true 发送成功，false agent 不在线或发送失败
     */
    public boolean retrySendJob(DataJobDO jobDO) {
        // 前置检查：agent 是否在本节点在线
        if (!agentMessageManager.agentSessionManager.isAgentOnline(jobDO.getLocationAgent())) {
            log.info("retrySendJob: agent not online, skip. reqJobId={}, jobId={}, agent={}",
                    jobDO.getReqJobId(), jobDO.getId(), jobDO.getLocationAgent());
            return false;
        }
        try {
            AgentPayloadMessage<JobDispatchPayload> payloadMsg = buildAgentPayloadMessage(jobDO);
            boolean result = agentMessageManager.send(payloadMsg);
            if (result && BizConstant.DataJob.STATUS_WAIT == jobDO.getStatus()) {
                boolean updated = dataJobRepository.lambdaUpdate()
                        .set(DataJobDO::getStatus, BizConstant.DataJob.STATUS_PROGRESS)
                        .eq(DataJobDO::getId, jobDO.getId())
                        .eq(DataJobDO::getStatus, BizConstant.DataJob.STATUS_WAIT)
                        .update();
                if (updated) {
                    jobDO.setStatus(BizConstant.DataJob.STATUS_PROGRESS);
                    dataJobStatusFollowManager.sendStatusFollowMess(
                            JobStatusFollowFactory.buildFollowJobStatus(jobDO));
                    log.info("retrySendJob: success, reqJobId={}, jobId={}, agent={}",
                            jobDO.getReqJobId(), jobDO.getId(), jobDO.getLocationAgent());
                }
            }
            return result;
        } catch (Exception e) {
            log.error("retrySendJob: error, reqJobId={}, jobId={}", jobDO.getReqJobId(), jobDO.getId(), e);
            return false;
        }
    }

    /**
     * 作业询问（催促 agent 上报状态）
     */
    public boolean submitAskJob(DataJobDO jobDO) {
        try {
            log.info("submitAskJob: reqJobId={}, jobId={}, sceneStatus={}",
                    jobDO.getReqJobId(), jobDO.getId(), jobDO.getSceneDataStatus());
            Map<String, Object> askPayload = Map.of(
                    "jobId", jobDO.getId(),
                    "reqJobId", jobDO.getReqJobId(),
                    "sceneStatus", jobDO.getSceneDataStatus() != null ? jobDO.getSceneDataStatus() : 0
            );
            AgentPayloadMessage<Map<String, Object>> payloadMsg = AgentPayloadMessage.commSend(
                    ActionType.JOB_SCENE_RESULT_REPORT.getValue(), askPayload);
            payloadMsg.setAgentId(jobDO.getLocationAgent());
            return agentMessageManager.send(payloadMsg);
        } catch (Exception e) {
            log.error("submitAskJob: error, reqJobId={}, jobId={}", jobDO.getReqJobId(), jobDO.getId(), e);
            return false;
        } finally {
            log.info("submitAskJob: done, reqJobId={}, jobId={}", jobDO.getReqJobId(), jobDO.getId());
        }
    }

    /**
     * 作业结果上报处理
     */
    @Transactional(rollbackFor = Exception.class)
    public void reportHandleJob(DataSceneResultBO dataSceneResultBO) {
        DataJobReqDO dataJobReqDO = dataSceneResultBO.getDataJobReqDO();
        DataJobDO dataJobDO = dataSceneResultBO.getDataJobDO();
        if (dataSceneResultBO.getSceneStatus() == null) {
            log.warn("reportHandleJob sceneStatus is null, skip. jobId:{}", dataJobDO.getId());
            return;
        }
        // 作业已被取消（如 PingCode 参数变更/tui取消），忽略 Agent 延迟上报
        if (BizConstant.DataJob.STATUS_CANCEL == dataJobDO.getStatus()) {
            log.info("reportHandleJob job already cancelled, skip. jobId:{} sceneStatus:{}",
                    dataJobDO.getId(), dataSceneResultBO.getSceneStatus());
            return;
        }
        int sceneStatus = dataSceneResultBO.getSceneStatus();
        log.info("reportHandleJob: start, reqJobId={}, jobId={}, sceneStatus={}, agent={}", dataJobDO.getReqJobId(), dataJobDO.getId(), sceneStatus, dataJobDO.getLocationAgent());

        List<ReportSceneResultPayload.SceneData> sceneDataList = dataSceneResultBO.getSceneDataList();
        List<DataSceneIndexDO> dataSceneIndexDOList = null;
        String errorMessage = dataSceneResultBO.getErrorMessage();

        switch (sceneStatus) {
            case BizConstant.DataJob.Scene_status_SLICE:
                // 开始切片，更新作业状态为处理中
                if (BizConstant.DataJob.STATUS_WAIT == dataJobDO.getStatus()) {
                    dataJobRepository.lambdaUpdate()
                            .set(DataJobDO::getStatus, BizConstant.DataJob.STATUS_PROGRESS)
                            .set(DataJobDO::getSceneDataStatus, sceneStatus)
                            .eq(DataJobDO::getId, dataJobDO.getId())
                            .update();
                    dataJobStatusFollowManager.sendStatusFollowMess(
                            JobStatusFollowFactory.buildFollowJobStatus(dataJobDO));
                }
                if (sceneDataList == null) {
                    break;
                }
                dataSceneIndexDOList = sceneDataList.stream().map(sceneData ->
                        dataSceneResultBO.initDataSceneIndexDO(sceneData, BizConstant.DataSceneIndex.Status_Exist)
                ).collect(Collectors.toList());
                dataSceneIndexRepository.reportBatchSaveOrUpdate(dataJobDO.getId(), dataSceneIndexDOList);
                break;
            case BizConstant.DataJob.Scene_status_SLICEDD:
            case BizConstant.DataJob.Scene_status_Uploading:
                // 更新场景状态
                dataJobRepository.lambdaUpdate()
                        .set(DataJobDO::getSceneDataStatus, sceneStatus)
                        .eq(DataJobDO::getId, dataJobDO.getId())
                        .update();
                if (sceneDataList == null) {
                    break;
                }
                dataSceneIndexDOList = sceneDataList.stream().map(sceneData ->
                        dataSceneResultBO.initDataSceneIndexDO(sceneData, BizConstant.DataSceneIndex.Status_Exist)
                ).collect(Collectors.toList());
                dataSceneIndexRepository.reportBatchSaveOrUpdate(dataJobDO.getId(), dataSceneIndexDOList);
                break;
            case BizConstant.DataJob.Scene_status_Part_Upload:
                dataJobRepository.lambdaUpdate()
                        .set(DataJobDO::getSceneDataStatus, BizConstant.DataJob.Scene_status_Part_Upload)
                        .eq(DataJobDO::getId, dataJobDO.getId())
                        .update();
                if (sceneDataList == null) {
                    break;
                }
                dataSceneIndexDOList = sceneDataList.stream().map(sceneData ->
                        dataSceneResultBO.initDataSceneIndexDO(sceneData, BizConstant.DataSceneIndex.Status_Download)
                ).collect(Collectors.toList());
                dataSceneIndexRepository.reportBatchSaveOrUpdate(dataJobDO.getId(), dataSceneIndexDOList);
                break;
            case BizConstant.DataJob.Scene_status_SUCCESS:
                // 作业成功完成
                log.info("reportHandleJob: SUCCESS, reqJobId={}, jobId={}, fromStatus={}",
                        dataJobDO.getReqJobId(), dataJobDO.getId(), dataJobDO.getStatus());
                dataJobRepository.updateJobSceneStatusOver(dataJobDO,
                        BizConstant.DataJob.Scene_status_SUCCESS,
                        BizConstant.DataJob.STATUS_SUCCESS);
                try {
                    dataJobReqRepository.syncUpdateReqJobOver(dataJobReqDO, BizConstant.DataJobReq.STATUS_FINISH, () -> {
                    });
                } catch (Exception e) {
                    log.warn("syncUpdateReqJobOver skip, reqJobId:{} status:{}", dataJobReqDO.getReqJobId(), dataJobReqDO.getStatus(), e);
                }
                dataJobReqRepository.lambdaUpdate()
                        .set(DataJobReqDO::getNoticeStatus, BizConstant.DataJobReq.NOTICE_STATUS_UN)
                        .eq(DataJobReqDO::getId, dataJobReqDO.getId())
                        .update();
                dataJobReqDO.setNoticeStatus(BizConstant.DataJobReq.NOTICE_STATUS_UN);
                dataJobStatusFollowManager.sendStatusFollowMess(
                        JobStatusFollowFactory.buildFollowReqJobStatusNotice(dataJobReqDO));
                if (sceneDataList == null) {
                    log.info("sceneDataList is empty, jobId:{}", dataJobDO.getId());
                    break;
                }
                dataSceneIndexDOList = sceneDataList.stream().map(sceneData ->
                        dataSceneResultBO.initDataSceneIndexDO(sceneData, BizConstant.DataSceneIndex.Status_Download)
                ).collect(Collectors.toList());
                dataSceneIndexRepository.reportBatchSaveOrUpdate(dataJobDO.getId(), dataSceneIndexDOList);
                break;
            case BizConstant.DataJob.Scene_status_FAIL:
                // 作业失败（入口处已拦截 CANCEL，此处无需再判断）
                log.info("job update=>Scene_status_FAIL, fromStatus:{}, errorMessage:{}", dataJobDO.getStatus(), errorMessage);
                // 将错误原因落库到 data_job
                if (errorMessage != null) {
                    dataJobRepository.lambdaUpdate()
                            .set(DataJobDO::getCauseMsg, errorMessage)
                            .eq(DataJobDO::getId, dataJobDO.getId())
                            .update();
                    dataJobDO.setCauseMsg(errorMessage);
                }
                dataJobRepository.updateJobSceneStatusOver(dataJobDO,
                        BizConstant.DataJob.Scene_status_FAIL,
                        BizConstant.DataJob.STATUS_FAIL);
                // 将错误原因同步到 data_job_req
                if (errorMessage != null) {
                    dataJobReqRepository.lambdaUpdate()
                            .set(DataJobReqDO::getCauseMsg, errorMessage)
                            .eq(DataJobReqDO::getId, dataJobReqDO.getId())
                            .update();
                    dataJobReqDO.setCauseMsg(errorMessage);
                }
                try {
                    dataJobReqRepository.syncUpdateReqJobOver(dataJobReqDO, BizConstant.DataJobReq.STATUS_FAIL, () -> {
                    });
                } catch (Exception e) {
                    log.warn("syncUpdateReqJobOver skip, reqJobId:{} status:{}",
                            dataJobReqDO.getReqJobId(), dataJobReqDO.getStatus(), e);
                }
                // 记录 rt_task_events 错误状态（仅 Event 来源的作业）
                try {
                    rtTaskEventService.onNotiyReqJobResult(dataJobReqDO);
                } catch (Exception e) {
                    log.error("onNotiyReqJobResult skip, reqJobId:{}", dataJobReqDO.getReqJobId(), e);
                }
                if (sceneDataList == null) {
                    break;
                }
                dataSceneIndexDOList = sceneDataList.stream().map(sceneData ->
                        dataSceneResultBO.initDataSceneIndexDO(sceneData, BizConstant.DataSceneIndex.Status_Exist)
                ).collect(Collectors.toList());
                dataSceneIndexRepository.reportBatchSaveOrUpdate(dataJobDO.getId(), dataSceneIndexDOList);
                break;
            default:
                log.warn("unknown sceneStatus:{} jobId:{}", sceneStatus, dataJobDO.getId());
        }
        log.info("end reportHandleJob, jobId:{} reqJobId:{}", dataJobDO.getId(), dataJobReqDO.getReqJobId());
    }

    private AgentPayloadMessage<JobDispatchPayload> buildAgentPayloadMessage(DataJobDO jobDO) {
        JobDispatchPayload payload = new JobDispatchPayload();
        payload.setJobId(jobDO.getId());
        payload.setReqJobId(jobDO.getReqJobId());
        payload.setJobName(jobDO.getJobName());
        payload.setJobType(jobDO.getJobType());
        payload.setSceneType(jobDO.getSceneType());
        payload.setStatus(jobDO.getStatus());
        payload.setJobStartTime(jobDO.getJobStartTime());
        payload.setLocationType(jobDO.getLocationType());
        payload.setLocationAgent(jobDO.getLocationAgent());
        payload.setLocation(jobDO.getLocation());
        payload.setRawDataDay(jobDO.getRawDataDay() == null ? null : jobDO.getRawDataDay().format(RAW_DATA_DAY_FORMATTER));
        payload.setRawDataCarId(jobDO.getRawDataCarId());
        payload.setRawDataCarType(jobDO.getRawDataCarType());
        payload.setRawDataPattern(jobDO.getRawDataPattern());
        payload.setRawStartTime(jobDO.getRawStartTime());
        payload.setRawEndTime(jobDO.getRawEndTime());
        payload.setSceneDataStatus(jobDO.getSceneDataStatus());
        payload.setSceneLocation(jobDO.getSceneLocation());
        // 解析 param JSON 为 Map
        try {
            if (jobDO.getParam() != null) {
                payload.setParam(OBJECT_MAPPER.readValue(jobDO.getParam(), new TypeReference<Map<String, Object>>() {}));
            }
        } catch (JsonProcessingException e) {
            log.warn("parse param json failed, jobId:{}", jobDO.getId(), e);
        }

        AgentPayloadMessage<JobDispatchPayload> msg = AgentPayloadMessage.commSend(
                ActionType.JOB_DISPATCH.getValue(), payload);
        msg.setAgentId(jobDO.getLocationAgent());
        return msg;
    }

    private boolean exceedReqJobLeastWaitDuration(DataJobReqDO dataJobReqDO) {
        if (dataJobReqDO.getReqJobTime() == null) {
            return true;
        }
        long reqJobLeastWaitDuration = dataJobProperties.getReqJobLeastWaitDuration() == null
                ? 0L
                : dataJobProperties.getReqJobLeastWaitDuration();
        long costSec = (System.currentTimeMillis() - dataJobReqDO.getReqJobTime().getTime()) / 1000;
        return costSec >= reqJobLeastWaitDuration;
    }
}

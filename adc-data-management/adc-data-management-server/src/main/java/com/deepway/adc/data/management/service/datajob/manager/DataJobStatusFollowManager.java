package com.deepway.adc.data.management.service.datajob.manager;

import com.deepway.adc.data.management.repository.RtTaskEventsRepository;
import com.deepway.adc.data.management.service.datajob.config.DataJobMqProperties;
import com.deepway.adc.data.management.service.datajob.config.DataJobProperties;
import com.deepway.adc.data.management.service.datajob.constant.BizConstant;
import com.deepway.adc.data.management.service.datajob.entity.DataJobDO;
import com.deepway.adc.data.management.service.datajob.entity.DataJobReqDO;
import com.deepway.adc.data.management.service.datajob.enums.StatusCause;
import com.deepway.adc.data.management.service.datajob.infrastructure.RocketMqSender;
import com.deepway.adc.data.management.service.datajob.model.*;
import com.deepway.adc.data.management.service.datajob.repository.DataJobRepository;
import com.deepway.adc.data.management.service.datajob.repository.DataJobReqRepository;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;
import jakarta.annotation.Resource;

import java.util.Collections;
import java.util.Date;
import java.util.Objects;

/**
 * 作业状态关注管理器 — 通过 MQ 延迟消息实现重试/轮询机制
 */
@Component
@Slf4j
public class DataJobStatusFollowManager {

    private static final ObjectMapper OBJECT_MAPPER = new ObjectMapper();

    @Resource
    public RocketMqSender rocketMqSender;

    @Resource
    public DataJobProperties dataJobProperties;

    @Resource
    private DataJobReqRepository dataJobReqRepository;

    @Resource
    private DataJobRepository dataJobRepository;

    @Resource
    public DataJobDispatchManager dataJobDispatchManager;

    @Resource
    public DataJobHandleManager dataJobHandleManager;

    @Resource
    public DataJobMqProperties dataJobMqProperties;

    @Resource
    private RtTaskEventsRepository taskEventsRepository;

    private static final String REQ_JOB_ID_EVENT_PREFIX = "rtEvent";

    /**
     * 发送状态关注消息
     */
    public SendFollowResult sendStatusFollowMess(MqJobStatusFollowMessage msg) {
        log.info("sendStatusFollowMess: followType={}, reqJobId={}, jobId={}, count={}",
                msg.getFollowType(), msg.getReqJobId(), msg.getJobId(), msg.getCount());
        SendFollowResult result = new SendFollowResult(false, false, false);
        try {
            DataJobProperties.RetryDelayMqMessageConfig config = null;
            if (msg.getPolicyId() != null) {
                config = dataJobProperties.getRetryDelayMqMessageConfig(msg.getPolicyId());
            }
            if (config == null) {
                config = dataJobProperties.getRetryDelayMqMessageConfig(msg.getFollowType());
            }
            if (config == null) {
                return result;
            }
            RocketMqSender.RocketMQDelayLevel delayLevel = RocketMqSender.RocketMQDelayLevel.ofSeconds(config.getDelaySec());
            if (!msg.yesFirst()) {
                if (config.isClose()) {
                    log.info("sendStatusFollowMess: config closed, followType={}, reqJobId={}", msg.getFollowType(), msg.getReqJobId());
                    return result;
                }
                if (config.getMaxCount() != null && msg.getCount() >= config.getMaxCount()) {
                    log.info("sendStatusFollowMess: overflow count, followType={}, reqJobId={}, count>={}, maxCount={}",
                            msg.getFollowType(), msg.getReqJobId(), msg.getCount(), config.getMaxCount());
                    return new SendFollowResult(false, true, false);
                }
                if (config.getMaxDuration() != null) {
                    long costSec = (new Date().getTime() - msg.getStartTime().getTime()) / 1000;
                    if (costSec >= config.getMaxDuration()) {
                        log.info("sendStatusFollowMess: overflow duration, followType={}, reqJobId={}, costSec>={}, maxDuration={}",
                                msg.getFollowType(), msg.getReqJobId(), costSec, config.getMaxDuration());
                        return new SendFollowResult(false, false, true);
                    }
                }
            }
            msg.setCount(msg.getCount() + 1);
            String messKey = msg.getReqJobId();
            boolean sendResult;
            msg.setDelayLevel(delayLevel.getLevel());
            msg.setDelaySec(delayLevel.getSeconds());
            String messJson = toJson(msg);
            sendResult = rocketMqSender.syncDelaySendWithKey(dataJobMqProperties.getMqTopicJobStatusFollow(), messJson, messKey, delayLevel, "topicJobStatusFollowSend");
            log.info("sendStatusFollowMess: mq sent, followType={}, reqJobId={}, sendResult={}", msg.getFollowType(), msg.getReqJobId(), sendResult);
            return new SendFollowResult(true, false, false);
        } finally {
            log.info("sendStatusFollowMess: done, followType={}, reqJobId={}", msg.getFollowType(), msg.getReqJobId());
        }
    }

    /**
     * 处理状态关注消息（MQ Consumer 调用）
     */
    public void handleStatusFollowMess(MqJobStatusFollowMessage msg) {
        log.info("handleStatusFollowMess: followType={}, reqJobId={}, jobId={}, count={}",
                msg.getFollowType(), msg.getReqJobId(), msg.getJobId(), msg.getCount());
        try {
            switch (msg.getFollowType()) {
                case JobStatusFollowFactory.Watch_Dispatch:
                case JobStatusFollowFactory.Watch_Dispatch_Trigger: {
                    DataJobReqDO reqDO = dataJobReqRepository.getById(msg.getReqJobRowId());
                    if (reqDO == null) {
                        log.info("handleStatusFollowMess: Watch_Dispatch req null, reqJobRowId={}", msg.getReqJobRowId());
                        return;
                    }
                    if (isReqOver(reqDO.getStatus())) {
                        log.info("handleStatusFollowMess: Watch_Dispatch req already over, reqJobId={}, status={}",
                                reqDO.getReqJobId(), reqDO.getStatus());
                        return;
                    }
                    // 事件来源的作业：检查 rt_task_events 是否仍存在，已删除则取消作业链并停止轮询
                    if (reqDO.getReqJobId() != null && reqDO.getReqJobId().startsWith(REQ_JOB_ID_EVENT_PREFIX)) {
                        Long eventId = parseEventIdFromReqJobId(reqDO.getReqJobId());
                        if (eventId != null && taskEventsRepository.getById(eventId) == null) {
                            log.info("handleStatusFollowMess Watch_Dispatch event removed, cancelling reqJobId={}, eventId={}",
                                    reqDO.getReqJobId(), eventId);
                            cancelReqJobAndJobs(reqDO);
                            return;
                        }
                    }
                    log.info("handleStatusFollowMess: retryDispatch, followType={}, reqJobId={}, origin={}",
                            msg.getFollowType(), reqDO.getReqJobId(), reqDO.getReqJobOrigin());
                    dataJobDispatchManager.dispatchReqJob(reqDO, false);
                    SendFollowResult sfr = sendStatusFollowMess(msg);
                    // 只有成功投递下一轮延迟消息，才更新 lastDispatchTime；
                    // 这样兜底任务才能区分"MQ 轮询还活着"和"消息丢失/投递失败"。
                    if (sfr.isSuccess()) {
                        dataJobReqRepository.lambdaUpdate()
                                .set(DataJobReqDO::getLastDispatchTime, new Date())
                                .eq(DataJobReqDO::getId, reqDO.getId())
                                .update();
                    }
                    if (sfr.isOverflowCount()) {
                        log.warn("handleStatusFollowMess: Watch_Dispatch overflow count, reqJobId={}, origin={}", reqDO.getReqJobId(), reqDO.getReqJobOrigin());
                        dataJobReqRepository.updateReqJobUnknown(reqDO, StatusCause.OVERFLOW_COUNT.getCode(), StatusCause.OVERFLOW_COUNT.getDesc());
                    } else if (sfr.isOverflowDuration()) {
                        log.warn("handleStatusFollowMess: Watch_Dispatch overflow duration, reqJobId={}, origin={}", reqDO.getReqJobId(), reqDO.getReqJobOrigin());
                        dataJobReqRepository.updateReqJobUnknown(reqDO, StatusCause.OVERFLOW_DURATION.getCode(), StatusCause.OVERFLOW_DURATION.getDesc());
                    }
                    break;
                }
                case JobStatusFollowFactory.Watch_Job_Scene_Status: {
                    DataJobDO sceneJobDO = dataJobRepository.getById(msg.getJobId());
                    if (sceneJobDO == null) {
                        log.info("handleStatusFollowMess: Watch_Job_Scene_Status job null, jobId={}", msg.getJobId());
                        return;
                    }
                    boolean over = BizConstant.DataJob.STATUS_SUCCESS == sceneJobDO.getStatus() ||
                            BizConstant.DataJob.STATUS_FAIL == sceneJobDO.getStatus() ||
                            BizConstant.DataJob.STATUS_CANCEL == sceneJobDO.getStatus();
                    if (over) {
                        log.info("handleStatusFollowMess: Watch_Job_Scene_Status job already over, reqJobId={}, jobId={}, status={}",
                                sceneJobDO.getReqJobId(), sceneJobDO.getId(), sceneJobDO.getStatus());
                        return;
                    }
                    log.info("handleStatusFollowMess: submitAskJob, reqJobId={}, jobId={}", sceneJobDO.getReqJobId(), sceneJobDO.getId());
                    dataJobHandleManager.submitAskJob(sceneJobDO);
                    SendFollowResult sfr = sendStatusFollowMess(msg);
                    if (sfr.isOverflowCount()) {
                        log.warn("handleStatusFollowMess: Watch_Job_Scene_Status overflow count, reqJobId={}, jobId={}",
                                msg.getReqJobId(), msg.getJobId());
                    } else if (sfr.isOverflowDuration()) {
                        log.warn("handleStatusFollowMess: Watch_Job_Scene_Status overflow duration, reqJobId={}, jobId={}",
                                msg.getReqJobId(), msg.getJobId());
                    }
                    break;
                }
                case JobStatusFollowFactory.Watch_Req_Job_Status_Notice: {
                    DataJobReqDO noticeReqDO = dataJobReqRepository.getById(msg.getReqJobRowId());
                    if (noticeReqDO == null) {
                        log.info("handleStatusFollowMess: Watch_Req_Job_Status_Notice req null, reqJobRowId={}", msg.getReqJobRowId());
                        return;
                    }
                    if (Objects.equals(BizConstant.DataJobReq.STATUS_CANCEL, noticeReqDO.getStatus())) {
                        log.info("handleStatusFollowMess: Watch_Req_Job_Status_Notice req cancelled, reqJobId={}", noticeReqDO.getReqJobId());
                        return;
                    }
                    if (Objects.equals(BizConstant.DataJobReq.NOTICE_STATUS_ED, noticeReqDO.getNoticeStatus())) {
                        log.info("handleStatusFollowMess: Watch_Req_Job_Status_Notice already notified, reqJobId={}", noticeReqDO.getReqJobId());
                        return;
                    }
                    log.info("handleStatusFollowMess: noticeReqJob, reqJobId={}", noticeReqDO.getReqJobId());
                    boolean success = dataJobDispatchManager.noticeReqJob(noticeReqDO);
                    if (success) {
                        log.info("handleStatusFollowMess: Watch_Req_Job_Status_Notice success, reqJobId={}", noticeReqDO.getReqJobId());
                        return;
                    }
                    sendStatusFollowMess(msg);
                    break;
                }
                default:
                    log.info("handleStatusFollowMess: unknown followType={}, reqJobId={}", msg.getFollowType(), msg.getReqJobId());
            }
        } catch (Exception e) {
            log.error("handleStatusFollowMess: error, followType={}, reqJobId={}, jobId={}",
                    msg.getFollowType(), msg.getReqJobId(), msg.getJobId(), e);
        } finally {
            log.info("handleStatusFollowMess: done, followType={}, reqJobId={}, jobId={}",
                    msg.getFollowType(), msg.getReqJobId(), msg.getJobId());
        }
    }

    private boolean isReqOver(Integer status) {
        return status != null && (
                BizConstant.DataJobReq.STATUS_FINISH == status ||
                        BizConstant.DataJobReq.STATUS_PART_SUCCESS == status ||
                        BizConstant.DataJobReq.STATUS_CANCEL == status
        );
    }

    /**
     * 从 reqJobId 中解析事件 ID。格式：rtEvent{eventId}_{vin}
     */
    private Long parseEventIdFromReqJobId(String reqJobId) {
        try {
            String suffix = reqJobId.substring(REQ_JOB_ID_EVENT_PREFIX.length());
            int underscoreIdx = suffix.indexOf('_');
            if (underscoreIdx <= 0) {
                return null;
            }
            return Long.parseLong(suffix.substring(0, underscoreIdx));
        } catch (Exception e) {
            log.warn("parseEventIdFromReqJobId: parse failed, reqJobId={}", reqJobId);
            return null;
        }
    }

    /**
     * 取消 reqJob 及其关联的所有 data_job（事件记录已删除时使用）。
     */
    private void cancelReqJobAndJobs(DataJobReqDO reqDO) {
        String causeCode = StatusCause.EVENT_REMOVED.getCode();
        String causeMsg = StatusCause.EVENT_REMOVED.getDesc();
        try {
            dataJobReqRepository.modifyReqJobUpdateCancel(reqDO, causeCode, causeMsg);
        } catch (Exception e) {
            log.warn("cancelReqJobAndJobs: 取消reqJob失败 reqJobId={}, e={}", reqDO.getReqJobId(), e.getMessage());
        }
        int cancelledJobs = dataJobRepository.cancelActiveJobsByReqRowIds(
                Collections.singletonList(reqDO.getId()), causeCode, causeMsg);
        log.info("cancelReqJobAndJobs: reqJobId={}, cancelledJobs={}", reqDO.getReqJobId(), cancelledJobs);
    }

    private String toJson(Object obj) {
        try {
            return OBJECT_MAPPER.writeValueAsString(obj);
        } catch (JsonProcessingException e) {
            return obj.toString();
        }
    }
}

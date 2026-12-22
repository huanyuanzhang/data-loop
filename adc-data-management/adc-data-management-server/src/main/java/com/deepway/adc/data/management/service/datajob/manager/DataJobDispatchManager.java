package com.deepway.adc.data.management.service.datajob.manager;

import com.deepway.adc.data.management.repository.RtTaskEventsRepository;
import com.deepway.adc.data.management.service.datajob.config.DataJobProperties;
import com.deepway.adc.data.management.service.datajob.constant.BizConstant;
import com.deepway.adc.data.management.service.datajob.entity.DataJobDO;
import com.deepway.adc.data.management.service.datajob.entity.DataJobReqDO;
import com.deepway.adc.data.management.service.datajob.entity.DataRawIndexDO;
import com.deepway.adc.data.management.service.datajob.enums.ReqJobOrigin;
import com.deepway.adc.data.management.service.datajob.enums.SceneType;
import com.deepway.adc.data.management.service.datajob.enums.StatusCause;
import com.deepway.adc.data.management.service.datajob.help.DataRawBatch;
import com.deepway.adc.data.management.service.datajob.help.JobHelp;
import com.deepway.adc.data.management.service.datajob.model.JobStatusFollowFactory;
import com.deepway.adc.data.management.service.datajob.model.payload.ReportRawDataPayload;
import com.deepway.adc.data.management.service.datajob.repository.DataJobRepository;
import com.deepway.adc.data.management.service.datajob.repository.DataJobReqRepository;
import com.deepway.adc.data.management.service.datajob.repository.DataRawIndexRepository;
import com.deepway.adc.data.management.service.datajob.RtTaskEventService;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import lombok.extern.slf4j.Slf4j;
import org.springframework.context.annotation.Lazy;
import org.springframework.stereotype.Component;

import jakarta.annotation.Resource;
import java.text.SimpleDateFormat;
import java.time.LocalDate;
import java.util.*;
import java.util.concurrent.Executor;
import java.util.stream.Collectors;

/**
 * 作业分发管理器 — 复刻自 data-platform DataJobDispatchManager
 * <p>
 * 核心流程：解析 eventTime → 查询源数据索引 → 按 location 分组 → 构建 DataJob → 持久化 → 提交到 agent
 */
@Component
@Slf4j
public class DataJobDispatchManager {

    private static final ObjectMapper OBJECT_MAPPER = new ObjectMapper();

    @Resource
    private DataJobReqRepository dataJobReqRepository;

    @Resource
    private DataJobRepository dataJobRepository;

    @Resource
    private DataRawIndexRepository dataRawIndexRepository;

    @Resource(name = "taskExecutor")
    private Executor execute;

    @Resource
    private DataJobStatusFollowManager dataJobStatusFollowManager;

    @Resource
    private DataJobHandleManager dataJobHandleManager;

    @Lazy
    @Resource
    private RtTaskEventService rtTaskEventService;

    @Resource
    private RtTaskEventsRepository taskEventsRepository;

    @Resource
    private DataJobProperties dataJobProperties;

    private static final String REQ_JOB_ID_EVENT_PREFIX = "rtEvent";

    /**
     * 分发作业请求（首次分发）
     */
    public void dispatchReqJob(DataJobReqDO reqDO) {
        dispatchReqJob(reqDO, true);
    }

    /**
     * Agent 上报在线原始数据后，立即触发匹配 reqJob 的补充分发，降低等待 watch_dispatch 的延迟。
     * 活跃状态（INIT/WAIT/PROGRESS）和 FAIL 状态分开查询，FAIL 仅查最近 N 天，防止历史任务堆积。
     */
    public void triggerDispatchByOnlineRawData(ReportRawDataPayload payload, String agentId) {
        if (payload == null || payload.getStartTime() == null || payload.getEndTime() == null) {
            return;
        }
        // 活跃 reqJob：无时间窗口限制
        List<DataJobReqDO> activeReqs = dataJobReqRepository.lambdaQuery()
                .eq(DataJobReqDO::getRawDataCarType, payload.getCarIdType())
                .eq(DataJobReqDO::getRawDataCarId, payload.getCarId())
                .eq(DataJobReqDO::getRawDataDay, payload.getDataDay())
                .in(DataJobReqDO::getStatus,
                        BizConstant.DataJobReq.STATUS_INIT,
                        BizConstant.DataJobReq.STATUS_WAIT,
                        BizConstant.DataJobReq.STATUS_PROGRESS)
                .list();
        // FAIL reqJob：仅查最近 N 天，防止历史失败任务堆积导致查询变慢
        LocalDate failRetrySince = LocalDate.now().minusDays(dataJobProperties.getFailReqJobRetryDays());
        List<DataJobReqDO> failReqs = dataJobReqRepository.lambdaQuery()
                .eq(DataJobReqDO::getRawDataCarType, payload.getCarIdType())
                .eq(DataJobReqDO::getRawDataCarId, payload.getCarId())
                .eq(DataJobReqDO::getRawDataDay, payload.getDataDay())
                .eq(DataJobReqDO::getStatus, BizConstant.DataJobReq.STATUS_FAIL)
                .ge(DataJobReqDO::getCreateTime, java.sql.Date.valueOf(failRetrySince))
                .list();

        log.info("triggerDispatchByOnlineRawData: activeReqs={}, failReqs={}", activeReqs.size(), failReqs.size());

        List<DataJobReqDO> reqList = new ArrayList<>(activeReqs.size() + failReqs.size());
        reqList.addAll(activeReqs);
        reqList.addAll(failReqs);

        int triggerCount = 0;
        for (DataJobReqDO reqDO : reqList) {
            Date eventTime = parseEventTimeFromParam(reqDO.getParam());
            if (!contains(payload.getStartTime(), payload.getEndTime(), eventTime)) {
                continue;
            }
            // 事件来源的 FAIL reqJob：检查 rt_task_events 是否仍存在，不存在则取消孤儿任务
            if (BizConstant.DataJobReq.STATUS_FAIL == reqDO.getStatus()
                    && reqDO.getReqJobId() != null
                    && reqDO.getReqJobId().startsWith(REQ_JOB_ID_EVENT_PREFIX)) {
                Long eventId = parseEventIdFromReqJobId(reqDO.getReqJobId());
                if (eventId != null && taskEventsRepository.getById(eventId) == null) {
                    log.info("triggerDispatchByOnlineRawData: event removed, cancelling orphan reqJobId={}, eventId={}",
                            reqDO.getReqJobId(), eventId);
                    cancelOrphanReqJob(reqDO);
                    continue;
                }
            }
            triggerCount++;
            dispatchReqJob(reqDO, false);
        }
        log.info("triggerDispatchByOnlineRawData agentId:{} carId:{} dataDay:{} range:{}-{} activeReq:{} failReq:{} trigger:{}",
                agentId, payload.getCarId(), payload.getDataDay(), payload.getStartTime(), payload.getEndTime(),
                activeReqs.size(), failReqs.size(), triggerCount);
    }

    /**
     * 分发作业请求
     *
     * @param reqDO         作业请求 DO
     * @param firstDispatch 是否首次分发
     */
    public void dispatchReqJob(DataJobReqDO reqDO, boolean firstDispatch) {
        try {
            execute.execute(() -> {
                log.info("start Job Req dispatch execute: reqJobId={}", reqDO.getReqJobId());
                try {
                    SceneType sceneType = SceneType.fromCode(reqDO.getSceneType());
                    if (SceneType.Compatible_SLICE.equals(sceneType)) {
                        log.info("dispatchReqJob: sceneType=Compatible_SLICE, skip. reqJobId={}", reqDO.getReqJobId());
                        return;
                    }

                    // 从 param JSON 中解析 eventTime
                    Date eventTime = parseEventTimeFromParam(reqDO.getParam());
                    if (eventTime == null) {
                        log.warn("dispatchReqJob: eventTime is null, reqJobId={}", reqDO.getReqJobId());
                        return;
                    }

                    // 查询包含该时间点的源数据区间
                    List<DataRawIndexDO> rawDataList = dataRawIndexRepository.queryOnlineRawDataByCarIdAndDayAndTimeRange(
                            reqDO.getRawDataCarType(),
                            reqDO.getRawDataCarId(),
                            reqDO.getRawDataDay(),
                            eventTime, // beforeTime
                            eventTime  // afterTime
                    );
                    log.info("dispatchReqJob: reqJobId={}, carId={}, dataDay={}, eventTime={}, matchRawDataCount={}",
                            reqDO.getReqJobId(), reqDO.getRawDataCarId(), reqDO.getRawDataDay(), eventTime, rawDataList.size());

                    // 按 location 分组
                    List<DataRawBatch> dataRawBatchList = JobHelp.groupByDistribute(rawDataList, reqDO.getRawDataPattern());

                    if (firstDispatch && dataRawBatchList.isEmpty()) {
                        log.info("dispatchReqJob: firstDispatch, no rawData distribute, reqJobId={}, carId={}, dataDay={}",
                                reqDO.getReqJobId(), reqDO.getRawDataCarId(), reqDO.getRawDataDay());
                        return;
                    } else if (!firstDispatch && !dataRawBatchList.isEmpty()) {
                        // 重试时发现新的 Agent，过滤已给同一 Agent 分发过的批次
                        List<DataJobDO> existJobList = dataJobRepository.lambdaQuery()
                                .eq(DataJobDO::getReqJobRowId, reqDO.getId())
                                .ne(DataJobDO::getStatus, BizConstant.DataJob.STATUS_CANCEL)
                                .last("for update")
                                .list();
                        dataRawBatchList = JobHelp.filterDistributed(dataRawBatchList, existJobList);
                    }

                    if (dataRawBatchList.isEmpty()) {
                        log.info("dispatchReqJob: no new batch to dispatch, reqJobId={}", reqDO.getReqJobId());
                        return;
                    }

                    log.info("dispatchReqJob: reqJobId={}, locations={}", reqDO.getReqJobId(),
                            dataRawBatchList.stream().map(DataRawBatch::getLocation).collect(Collectors.toList()));

                    // 为每个源数据分布批次构建 DataJobDO
                    List<DataJobDO> dataJobDOS = new ArrayList<>();
                    for (DataRawBatch batch : dataRawBatchList) {
                        DataJobDO job = buildDataJobDO(reqDO, batch);
                        dataJobDOS.add(job);
                    }

                    // 保存本次新派发的作业 + 更新 req 状态
                    dataJobReqRepository.updateReqJobDispatch(reqDO, dataJobDOS);

                    // 逐个提交作业到 agent
                    for (DataJobDO jobDO : dataJobDOS) {
                        boolean submitSuccess = dataJobHandleManager.submitHandleJob(jobDO);
                        log.info("dispatchReqJob: submitResult={}, reqJobId={}, jobId={}, agent={}",
                                submitSuccess, reqDO.getReqJobId(), jobDO.getId(), jobDO.getLocationAgent());
                    }
                } catch (Exception e) {
                    log.error("dispatch execute error, reqJobId={}", reqDO.getReqJobId(), e);
                } finally {
                    if (firstDispatch) {
                        boolean yesProgress = reqDO.getStatus() != null &&
                                reqDO.getStatus() >= BizConstant.DataJobReq.STATUS_PROGRESS;
                        if (yesProgress) {
                            log.info("dispatchReqJob: firstDispatch done, reqJobId={}, status=PROGRESS, send watch_dispatch",
                                    reqDO.getReqJobId());
                            dataJobStatusFollowManager.sendStatusFollowMess(
                                    JobStatusFollowFactory.buildFollowDispatch(reqDO));
                        } else {
                            log.info("dispatchReqJob: firstDispatch done, reqJobId={}, status=WAIT, send watch_dispatch",
                                    reqDO.getReqJobId());
                            dataJobReqRepository.updateReqJobWait(reqDO, () ->
                                    dataJobStatusFollowManager.sendStatusFollowMess(
                                            JobStatusFollowFactory.buildFollowDispatch(reqDO))
                            );
                        }
                        dataJobReqRepository.lambdaUpdate()
                                .set(DataJobReqDO::getLastDispatchTime, new Date())
                                .eq(DataJobReqDO::getId, reqDO.getId())
                                .update();
                    }
                }
            });
        } catch (Exception e) {
            log.error("dispatch submit error", e);
        } finally {
            log.info("end Job Req dispatch submit: reqJobId={}, sceneType={}, jobType={}",
                    reqDO.getReqJobId(), reqDO.getSceneType(), reqDO.getJobType());
        }
    }

    /**
     * 通知作业结果（Event 来源时回调 roadrecon）
     */
    public boolean noticeReqJob(DataJobReqDO reqDO) {
        log.info("noticeReqJob {}", reqDO);
        try {
            if (!rtTaskEventService.onNotiyReqJobResult(reqDO)) {
                log.info("noticeReqJob fail, reqJobId:{}", reqDO.getReqJobId());
                return false;
            }
        } catch (Exception e) {
            log.error("noticeReqJob error, reqJobId:{}", reqDO.getReqJobId(), e);
            return false;
        }
        dataJobReqRepository.lambdaUpdate()
                .set(DataJobReqDO::getNoticeStatus, BizConstant.DataJobReq.NOTICE_STATUS_ED)
                .eq(DataJobReqDO::getId, reqDO.getId())
                .update();
        reqDO.setNoticeStatus(BizConstant.DataJobReq.NOTICE_STATUS_ED);
        log.info("noticeReqJob success, reqJobId:{}", reqDO.getReqJobId());
        return true;
    }

    /**
     * 构建 DataJobDO
     */
    private DataJobDO buildDataJobDO(DataJobReqDO reqDO, DataRawBatch batch) {
        return DataJobDO.builder()
                .reqJobRowId(reqDO.getId())
                .reqJobId(reqDO.getReqJobId())
                .jobName(reqDO.getJobName())
                .sceneType(reqDO.getSceneType())
                .jobType(reqDO.getJobType())
                .param(reqDO.getParam())
                .rawDataDay(reqDO.getRawDataDay())
                .rawDataCarId(reqDO.getRawDataCarId())
                .rawDataCarType(reqDO.getRawDataCarType())
                .rawDataPattern(reqDO.getRawDataPattern())
                .locationType(batch.getLocationType())
                .locationAgent(batch.getLocationAgent())
                .location(batch.getLocation())
                .rawStartTime(batch.getRawStartTime())
                .rawEndTime(batch.getRawEndTime())
                .status(BizConstant.DataJob.STATUS_WAIT)
                .sceneDataStatus(BizConstant.DataJob.Scene_Status_INIT)
                .jobStartTime(new Date())
                .build();
    }

    /**
     * 从 param JSON 中解析第一个事件的 eventTime
     */
    private Date parseEventTimeFromParam(String param) {
        if (param == null || param.isEmpty()) {
            log.warn("parseEventTimeFromParam: param is empty");
            return null;
        }
        try {
            Map<String, Object> paramMap = OBJECT_MAPPER.readValue(param, new TypeReference<Map<String, Object>>() {
            });
            Object eventsObj = paramMap.get("events");
            if (eventsObj instanceof List) {
                List<?> events = (List<?>) eventsObj;
                if (!events.isEmpty() && events.get(0) instanceof Map) {
                    Map<?, ?> eventMap = (Map<?, ?>) events.get(0);
                    Object eventTimeObj = eventMap.get("eventTime");
                    if (eventTimeObj != null) {
                        SimpleDateFormat sdf = new SimpleDateFormat("yyyy-MM-dd HH:mm:ss");
                        return sdf.parse(eventTimeObj.toString());
                    }
                }
            }
            log.warn("parseEventTimeFromParam: no eventTime found in param={}", param);
            return null;
        } catch (Exception e) {
            log.error("parseEventTimeFromParam error, param={}", param, e);
            return null;
        }
    }

    private boolean contains(Date startTime, Date endTime, Date eventTime) {
        if (startTime == null || endTime == null || eventTime == null) {
            return false;
        }
        return !eventTime.before(startTime) && !eventTime.after(endTime);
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
     * 取消孤儿 reqJob 及其关联 data_job（rt_task_events 已被物理删除时使用）。
     */
    private void cancelOrphanReqJob(DataJobReqDO reqDO) {
        String causeCode = StatusCause.EVENT_REMOVED.getCode();
        String causeMsg = StatusCause.EVENT_REMOVED.getDesc();
        try {
            dataJobReqRepository.modifyReqJobUpdateCancel(reqDO, causeCode, causeMsg);
        } catch (Exception e) {
            log.warn("cancelOrphanReqJob: 取消reqJob失败 reqJobId={}, e={}", reqDO.getReqJobId(), e.getMessage());
        }
        int cancelledJobs = dataJobRepository.cancelActiveJobsByReqRowIds(
                Collections.singletonList(reqDO.getId()), causeCode, causeMsg);
        log.info("cancelOrphanReqJob: reqJobId={}, cancelledJobs={}", reqDO.getReqJobId(), cancelledJobs);
    }
}

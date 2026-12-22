package com.deepway.adc.data.collection.service.trigger;

import com.deepway.adc.data.collection.dal.dataobject.trigger.TriggerEventDO;
import com.deepway.adc.data.collection.dal.dataobject.trigger.TriggerEventHistoryDO;
import com.deepway.adc.data.collection.dal.dataobject.trigger.TriggerUploadFileDO;
import com.deepway.adc.data.collection.dal.dataobject.trigger.TriggerUploadTaskDO;
import com.deepway.adc.data.collection.dal.postgresql.trigger.TriggerEventHistoryMapper;
import com.deepway.adc.data.collection.enums.trigger.TriggerEventStatus;
import com.deepway.adc.data.collection.enums.trigger.TriggerFileStatus;
import com.deepway.adc.data.collection.enums.trigger.TriggerHistoryLevel;
import com.deepway.adc.data.collection.enums.trigger.TriggerTaskStatus;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

import java.time.LocalDateTime;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

@Service
@RequiredArgsConstructor
@Slf4j
public class TriggerEventHistoryService {

    private final TriggerEventHistoryMapper triggerEventHistoryMapper;

    public void eventReported(TriggerEventDO event) {
        record(event, null, null, "event/report", TriggerEventStatus.ACCEPTED.getCode(), TriggerHistoryLevel.INFO, "event/report received");
    }

    public void eventDuplicated(TriggerEventDO event, TriggerUploadTaskDO task) {
        record(event, task == null ? null : task.getTaskId(), null, "event/report", TriggerEventStatus.DUPLICATED.getCode(), TriggerHistoryLevel.WARNING, "event/report duplicated");
    }

    public void uploadTaskExists(TriggerEventDO event, TriggerUploadTaskDO task) {
        record(event, task.getTaskId(), null, "upload/task", "exists", TriggerHistoryLevel.INFO, "upload task already exists");
    }

    public void uploadTaskRejected(TriggerEventDO event, String reason) {
        record(event, null, null, "upload/task", "rejected", TriggerHistoryLevel.WARNING, reason);
    }

    public void uploadTaskCreated(TriggerEventDO event, TriggerUploadTaskDO task) {
        record(event, task.getTaskId(), null, "upload/task", "created", TriggerHistoryLevel.INFO, "upload task created");
    }

    public void uploadTaskFailed(TriggerEventDO event, String message) {
        record(event, null, null, "upload/task", TriggerEventStatus.FAILED.getCode(), TriggerHistoryLevel.ERROR, message);
    }

    public void uploadTaskRetry(TriggerUploadTaskDO task) {
        record(task, "upload/task", "retry", TriggerHistoryLevel.INFO, "upload task retry");
    }

    public void uploadTaskExpired(TriggerUploadTaskDO task) {
        record(task, "upload/task", TriggerTaskStatus.EXPIRED.getCode(), TriggerHistoryLevel.WARNING, "STS token expired");
    }

    public void uploadTaskResumed(TriggerUploadTaskDO task) {
        record(task, "upload/auth", TriggerTaskStatus.UPLOADING.getCode(), TriggerHistoryLevel.INFO,
                "expired task resumed by upload/auth ack");
    }

    public void uploadTaskAggregated(TriggerUploadTaskDO task) {
        record(task, "upload/task", task.getTaskStatus().getCode(), taskLevel(task.getTaskStatus()), "upload task completed by file status aggregation");
    }


    public void uploadAuthSent(TriggerEventDO event, TriggerUploadTaskDO task) {
        record(event, task.getTaskId(), null, "upload/auth", "sent", TriggerHistoryLevel.INFO, "upload/auth sent");
    }

    public void uploadAuthFailed(TriggerEventDO event, TriggerUploadTaskDO task, String message) {
        record(event, task.getTaskId(), null, "upload/auth", TriggerEventStatus.FAILED.getCode(), TriggerHistoryLevel.ERROR, message);
    }

    public void uploadFileStatus(TriggerUploadTaskDO task, TriggerUploadFileDO file) {
        Map<String, Object> detail = new LinkedHashMap<>();
        detail.put("completed_files", task.getCompletedFiles());
        detail.put("failed_files", task.getFailedFiles());
        detail.put("total_files", task.getTotalFiles());
        // 文案明确到具体文件名及本次上传成功/失败；任务级计数仅保留在 detail 中
        boolean succeeded = file.getUploadStatus() == TriggerFileStatus.COMPLETED;
        String message = (succeeded ? "file upload completed: " : "file upload failed: ") + file.getFileName();
        record(task, file.getFilePath(), "upload/file", file.getUploadStatus().getCode(), succeeded ? TriggerHistoryLevel.SUCCESS : TriggerHistoryLevel.ERROR, message, detail);
    }

    public void uploadAllStatus(TriggerUploadTaskDO task) {
        record(task, "upload/all", task.getTaskStatus().getCode(), taskLevel(task.getTaskStatus()), "upload/all status received");
    }

    public void dataLakeSent(TriggerUploadTaskDO task, List<TriggerUploadFileDO> files) {
        Map<String, Object> detail = new LinkedHashMap<>();
        detail.put("file_count", files.size());
        detail.put("files", files.stream().map(TriggerUploadFileDO::getFilePath).toList());
        record(task, null, "datalake/send", "sent", TriggerHistoryLevel.SUCCESS, "%s files sent to data lake".formatted(files.size()), detail);
    }

    public void pingCodeSkipped(TriggerEventDO event, String message) {
        record(event, null, null, "pingcode/create", "skipped", TriggerHistoryLevel.WARNING, message);
    }

    public void pingCodeCreateFailed(TriggerEventDO event, String message) {
        record(event, null, null, "pingcode/create", TriggerEventStatus.FAILED.getCode(), TriggerHistoryLevel.ERROR, message);
    }

    public void pingCodeCreated(TriggerEventDO event) {
        record(event, null, null, "pingcode/create", "created", TriggerHistoryLevel.SUCCESS, event.getPingcodeCreateReason());
    }

    /**
     * 责任人分配成功：事件合并完成后已将工单责任人 patch 到 PingCode。
     */
    public void pingCodeAssigneeAssigned(TriggerEventDO event, String assigneeId) {
        record(event, null, null, "pingcode/assign", "assigned", TriggerHistoryLevel.SUCCESS,
                "pingcode assignee assigned: " + assigneeId);
    }

    public void eventStatusChanged(TriggerEventDO event, TriggerUploadTaskDO task) {
        record(event, task.getTaskId(), null, "event/status", event.getEventStatus().getCode(), eventLevel(event.getEventStatus()),
                "event status changed to " + event.getEventStatus().getCode());
    }

    /**
     * 数据合并完成：合并模块已在 dm_trigger_data 落记录，事件进入 MERGED 终态。
     */
    public void eventDataMerged(TriggerEventDO event, String previousStatus) {
        record(event, null, null, "data/merge", TriggerEventStatus.MERGED.getCode(), TriggerHistoryLevel.SUCCESS,
                "data merged by downstream module, previous status: " + previousStatus);
    }


    private String buildOssPath(TriggerUploadFileDO file) {
        if (file.getOssBucket() == null) {
            return file.getOssKey();
        }
        return "bos://%s/%s".formatted(file.getOssBucket(), file.getOssKey());
    }

    /**
     * 按任务终态定级：完成/合并 success，失败 error，其余 info。
     */
    private TriggerHistoryLevel taskLevel(TriggerTaskStatus status) {
        if (TriggerTaskStatus.COMPLETED.equals(status) || TriggerTaskStatus.MERGED.equals(status)) {
            return TriggerHistoryLevel.SUCCESS;
        }
        if (TriggerTaskStatus.FAILED.equals(status)) {
            return TriggerHistoryLevel.ERROR;
        }
        return TriggerHistoryLevel.INFO;
    }

    /**
     * 按事件状态定级：完成/合并 success，失败/超时 error，跳过上传 warning，其余 info。
     */
    private TriggerHistoryLevel eventLevel(TriggerEventStatus status) {
        if (TriggerEventStatus.COMPLETED.equals(status) || TriggerEventStatus.MERGED.equals(status)) {
            return TriggerHistoryLevel.SUCCESS;
        }
        if (TriggerEventStatus.FAILED.equals(status) || TriggerEventStatus.TIMEOUT.equals(status)) {
            return TriggerHistoryLevel.ERROR;
        }
        if (TriggerEventStatus.REJECTED_UPLOAD.equals(status)) {
            return TriggerHistoryLevel.WARNING;
        }
        return TriggerHistoryLevel.INFO;
    }

    private void record(TriggerUploadTaskDO task, String operation, String status,
                        TriggerHistoryLevel level, String message) {
        record(task, null, operation, status, level, message, null);
    }

    private void record(TriggerUploadTaskDO task, String filePath, String operation, String status,
                        TriggerHistoryLevel level, String message, Map<String, Object> detail) {
        if (task == null) {
            return;
        }
        record(task.getEventId(), task.getVehicleId(), task.getTaskId(), filePath, operation, status, level, message, detail);
    }

    private void record(TriggerEventDO event, String taskId, String filePath,
                        String operation, String status, TriggerHistoryLevel level, String message) {
        record(event, taskId, filePath, operation, status, level, message, null);
    }

    private void record(TriggerEventDO event, String taskId, String filePath,
                        String operation, String status, TriggerHistoryLevel level,
                        String message, Map<String, Object> detail) {
        record(event == null ? null : event.getEventId(),
                event == null ? null : event.getVehicleId(), taskId, filePath,
                operation, status, level, message, detail);
    }

    private void record(String eventId, String vehicleId, String taskId, String filePath,
                        String operation, String status, TriggerHistoryLevel level,
                        String message, Map<String, Object> detail) {
        if (!StringUtils.hasText(eventId)) {
            return;
        }
        try {
            triggerEventHistoryMapper.insert(TriggerEventHistoryDO.builder()
                    .eventId(eventId)
                    .vehicleId(vehicleId)
                    .taskId(taskId)
                    .filePath(filePath)
                    .operation(operation)
                    .status(status)
                    .level(level.getCode())
                    .message(message)
                    .detailJson(detail)
                    .occurredAt(LocalDateTime.now())
                    .build());
        } catch (Exception e) {
            log.warn("recordEventHistory,写入事件历史失败,eventId={},operation={},Exception={}",
                    eventId, operation, e.getMessage(), e);
        }
    }
}

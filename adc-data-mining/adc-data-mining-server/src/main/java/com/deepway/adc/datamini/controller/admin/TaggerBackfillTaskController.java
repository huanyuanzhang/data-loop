package com.deepway.adc.datamini.controller.admin;

import com.deepway.adc.datamini.controller.vo.tagger.TaggerBackfillProgressRespVO;
import com.deepway.adc.datamini.controller.vo.tagger.TaggerBackfillTaskCreateReqVO;
import com.deepway.adc.datamini.controller.vo.tagger.TaggerBackfillTaskPageRespVO;
import com.deepway.adc.datamini.controller.vo.tagger.TaggerBackfillTaskRespVO;
import com.deepway.adc.datamini.dal.dataobject.TaggerBackfillSegmentDO;
import com.deepway.adc.datamini.dal.dataobject.TaggerTaggingTaskDO;
import com.deepway.adc.datamini.service.tagger.TaggerAuditService;
import com.deepway.adc.datamini.service.tagger.TaggerBackfillTaskService;
import com.deepway.adc.framework.common.pojo.CommonResult;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.web.bind.annotation.*;

import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

/**
 * 补扫作业控制器（统一前缀 /adc-data-mining/admin-api/taggerBackfillTask，D-04 / D-05 / D-06）。
 * <p>
 * 提供创建、暂停、恢复（含版本落后拦截）、结束与详情。发起推进由调度器驱动，不在接口内同步执行。
 */
@Tag(name = "Tagger 补扫作业")
@RestController
@RequestMapping("/taggerBackfillTask")
public class TaggerBackfillTaskController {

    @Autowired
    private TaggerBackfillTaskService backfillTaskService;
    @Autowired
    private TaggerAuditService auditService;

    @Operation(summary = "创建补扫作业（BACKFILL/RETAG/RETRY；target_version 取当前 ACTIVE，冻结分母）")
    @PostMapping("/create")
    public CommonResult<Long> create(@RequestBody TaggerBackfillTaskCreateReqVO request) {
        Long taskId = backfillTaskService.createBackfillTask(request.getTaggerId(), request.getTaskType(),
                request.getTriggerMode(), request.getBatchSize(), request.getRateLimit(),
                request.getDispatchTimeoutSec(), auditService.currentOperator());
        return CommonResult.success(taskId);
    }

    @Operation(summary = "暂停作业（RUNNING → PAUSED，仅停止新发起，不停平台算力）")
    @PostMapping("/pause")
    public CommonResult<Boolean> pause(@Parameter(description = "作业行 ID") @RequestParam("id") Long id) {
        backfillTaskService.pause(id, auditService.currentOperator());
        return CommonResult.success(true);
    }

    @Operation(summary = "恢复作业（PAUSED → RUNNING；若版本已落后则触发批量终结）")
    @PostMapping("/resume")
    public CommonResult<Boolean> resume(@Parameter(description = "作业行 ID") @RequestParam("id") Long id) {
        backfillTaskService.resume(id);
        return CommonResult.success(true);
    }

    @Operation(summary = "结束作业（PAUSED → CLOSED，不可逆；释放名下非在途未达成项，可选定向移交）")
    @PostMapping("/close")
    public CommonResult<Boolean> close(
            @Parameter(description = "作业行 ID") @RequestParam("id") Long id,
            @Parameter(description = "接收方任务 ID（可选；指定后将释放的缺口定向移交到该任务）")
            @RequestParam(value = "receiveTaskId", required = false) Long receiveTaskId) {
        backfillTaskService.close(id, receiveTaskId);
        return CommonResult.success(true);
    }

    @Operation(summary = "作业详情（作业行 + 分段列表）")
    @GetMapping("/detail")
    public CommonResult<TaggerBackfillTaskRespVO> detail(
            @Parameter(description = "作业行 ID") @RequestParam("id") Long id) {
        TaggerTaggingTaskDO task = backfillTaskService.getTask(id);
        if (task == null) {
            return CommonResult.success(null);
        }
        List<TaggerBackfillSegmentDO> segments = backfillTaskService.listSegments(id);
        return CommonResult.success(toRespVO(task, segments, backfillTaskService.getTaggerName(task.getTaggerId())));
    }

    @Operation(summary = "作业行分页列表（仅 BACKFILL/RETAG/RETRY 作业行，不含 REALTIME 实例行；按创建时间倒序）")
    @GetMapping("/page")
    public CommonResult<TaggerBackfillTaskPageRespVO> page(
            @Parameter(description = "状态过滤，逗号分隔 RUNNING,PAUSED,COMPLETED,COMPLETED_WITH_ERRORS,CLOSED")
            @RequestParam(value = "status", required = false) String status,
            @Parameter(description = "目标 tagger ID")
            @RequestParam(value = "taggerId", required = false) Long taggerId,
            @Parameter(description = "声明版本")
            @RequestParam(value = "targetVersion", required = false) String targetVersion,
            @Parameter(description = "作业类型过滤，逗号分隔 BACKFILL,RETAG,RETRY")
            @RequestParam(value = "taskType", required = false) String taskType,
            @RequestParam(value = "pageNum", defaultValue = "1") int pageNum,
            @RequestParam(value = "pageSize", defaultValue = "20") int pageSize) {
        List<String> statuses = splitCsv(status);
        List<String> taskTypes = splitCsv(taskType);
        TaggerBackfillTaskPageRespVO result = new TaggerBackfillTaskPageRespVO();
        result.setTotal(backfillTaskService.pageJobsCount(statuses, taggerId, targetVersion, taskTypes));
        List<TaggerTaggingTaskDO> jobs = backfillTaskService.pageJobs(statuses, taggerId, targetVersion, taskTypes, pageNum, pageSize);
        // 列表页批量回填 taggerName：一次 IN 查询防 N+1
        Map<Long, String> taggerNames = backfillTaskService.mapTaggerNames(
                jobs.stream().map(TaggerTaggingTaskDO::getTaggerId).collect(Collectors.toList()));
        result.setRows(jobs.stream()
                .map(task -> toRespVO(task, null, taggerNames.get(task.getTaggerId())))
                .collect(Collectors.toList()));
        return CommonResult.success(result);
    }

    @Operation(summary = "作业进度（任务信息 + 分段进度 + 缺口统计 + 批次状态）")
    @GetMapping("/progress")
    public CommonResult<TaggerBackfillProgressRespVO> progress(
            @Parameter(description = "作业行 ID") @RequestParam("id") Long id) {
        return CommonResult.success(backfillTaskService.getProgress(id));
    }

    private TaggerBackfillTaskRespVO toRespVO(TaggerTaggingTaskDO task, List<TaggerBackfillSegmentDO> segments, String taggerName) {
        TaggerBackfillTaskRespVO vo = new TaggerBackfillTaskRespVO();
        vo.setId(task.getId());
        vo.setTaskType(task.getTaskType());
        vo.setTriggerMode(task.getTriggerMode());
        vo.setStatus(task.getStatus());
        vo.setTaggerId(task.getTaggerId());
        vo.setTaggerName(taggerName);
        vo.setTargetVersion(task.getTargetVersion());
        vo.setBatchSize(task.getBatchSize());
        vo.setDispatchTimeoutSec(task.getDispatchTimeoutSec());
        vo.setRateLimit(task.getRateLimit());
        vo.setEndReason(task.getEndReason());
        vo.setPausedBy(task.getPausedBy());
        vo.setPausedAt(task.getPausedAt());
        vo.setCreatedBy(task.getCreatedBy());
        vo.setCreatedAt(task.getCreatedAt());
        vo.setFinishedAt(task.getFinishedAt());
        vo.setSegments(segments == null ? null : segments.stream().map(seg -> {
            TaggerBackfillTaskRespVO.Segment s = new TaggerBackfillTaskRespVO.Segment();
            s.setId(seg.getId());
            s.setSegmentNo(seg.getSegmentNo());
            s.setSeqFrom(seg.getSeqFrom());
            s.setSeqTo(seg.getSeqTo());
            s.setCursor(seg.getCursor());
            s.setStatus(seg.getStatus());
            return s;
        }).collect(Collectors.toList()));
        return vo;
    }

    /** 逗号分隔过滤参数解析：去空白项，空串返回空集合表示不过滤 */
    private static List<String> splitCsv(String csv) {
        return csv == null || csv.isBlank() ? List.of()
                : Arrays.stream(csv.split(",")).map(String::trim).filter(s -> !s.isEmpty()).toList();
    }
}

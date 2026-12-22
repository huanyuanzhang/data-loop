package com.deepway.adc.data.management.controller.admin.dataset.sync;

import com.deepway.adc.data.management.controller.admin.dataset.sync.vo.DatasetSyncReplicaMatrixRespVO;
import com.deepway.adc.data.management.controller.admin.dataset.sync.vo.DatasetSyncTaskClipPageReqVO;
import com.deepway.adc.data.management.controller.admin.dataset.sync.vo.DatasetSyncTaskClipRespVO;
import com.deepway.adc.data.management.controller.admin.dataset.sync.vo.DatasetSyncTaskCreateReqVO;
import com.deepway.adc.data.management.controller.admin.dataset.sync.vo.DatasetSyncTaskCreateRespVO;
import com.deepway.adc.data.management.controller.admin.dataset.sync.vo.DatasetSyncTaskPageReqVO;
import com.deepway.adc.data.management.controller.admin.dataset.sync.vo.DatasetSyncTaskRespVO;
import com.deepway.adc.data.management.controller.admin.dataset.sync.vo.DatasetSyncWithoutRecordReqVO;
import com.deepway.adc.data.management.controller.admin.dataset.sync.vo.DatasetSyncWithoutRecordRespVO;
import com.deepway.adc.data.management.service.dataset.sync.DatasetSyncService;
import com.deepway.adc.framework.common.pojo.CommonResult;
import com.deepway.adc.framework.common.pojo.PageResult;
import com.deepway.adc.framework.tenant.core.aop.TenantIgnore;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.annotation.security.PermitAll;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.validation.annotation.Validated;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import static com.deepway.adc.framework.common.pojo.CommonResult.success;

/**
 * 数据集版本跨云同步
 */
@Tag(name = "数据集跨云同步")
@RestController
@RequestMapping("/data/dataset-sync")
@Validated
@RequiredArgsConstructor
public class DatasetSyncController {

    private final DatasetSyncService datasetSyncService;

    @GetMapping("/dataset/{id}/replicas")
    @Operation(summary = "获得数据集副本矩阵（行=版本，列=同步目标）")
    @Parameter(name = "id", description = "数据集编号", required = true, example = "1024")
    public CommonResult<DatasetSyncReplicaMatrixRespVO> getReplicaMatrix(@PathVariable("id") Long datasetId) {
        return success(datasetSyncService.getReplicaMatrix(datasetId));
    }

    @PostMapping("/sync/task")
    @Operation(summary = "创建跨云同步任务（幂等：同版本同目标活动任务直接返回原任务）")
    @PreAuthorize("@ss.hasRole('super_admin')")
    public CommonResult<DatasetSyncTaskCreateRespVO> createTask(@Valid @RequestBody DatasetSyncTaskCreateReqVO reqVO) {
        return success(datasetSyncService.createTask(reqVO));
    }

    @GetMapping("/sync/task/page")
    @Operation(summary = "分页获得跨云同步任务列表")
    public CommonResult<PageResult<DatasetSyncTaskRespVO>> getTaskPage(@Valid DatasetSyncTaskPageReqVO pageReqVO) {
        return success(datasetSyncService.getTaskPage(pageReqVO));
    }

    @GetMapping("/sync/task/{id}")
    @Operation(summary = "获得同步任务详情（进度抽屉头部，含 layout 示例）")
    @Parameter(name = "id", description = "任务编号", required = true, example = "1024")
    public CommonResult<DatasetSyncTaskRespVO> getTask(@PathVariable("id") Long id) {
        return success(datasetSyncService.getTask(id));
    }

    @GetMapping("/sync/task/{id}/clips")
    @Operation(summary = "分页获得同步任务 Clip 明细")
    @Parameter(name = "id", description = "任务编号", required = true, example = "1024")
    public CommonResult<PageResult<DatasetSyncTaskClipRespVO>> getTaskClips(@PathVariable("id") Long id,
                                                                            @Valid DatasetSyncTaskClipPageReqVO pageReqVO) {
        return success(datasetSyncService.getTaskClips(id, pageReqVO));
    }

    @PostMapping("/sync/task/{id}/retry")
    @Operation(summary = "重试同步任务（默认仅 FAILED/PENDING 行重置增量重跑；force=true 强制重同步：删目标标记+全部明细重置后整体重跑）")
    @Parameter(name = "id", description = "任务编号", required = true, example = "1024")
    @Parameter(name = "force", description = "强制重同步（含已成功 Clip 整体重跑），默认 false", example = "false")
    @PreAuthorize("@ss.hasRole('super_admin')")
    public CommonResult<Boolean> retryTask(@PathVariable("id") Long id,
                                           @RequestParam(value = "force", required = false, defaultValue = "false") boolean force) {
        datasetSyncService.retryTask(id, force);
        return success(true);
    }

    @PostMapping("/sync/task/{id}/cancel")
    @Operation(summary = "取消同步（仅活动任务；明细 PENDING 行置 CANCELLED，成功记录保留）")
    @Parameter(name = "id", description = "任务编号", required = true, example = "1024")
    @PreAuthorize("@ss.hasRole('super_admin')")
    public CommonResult<Boolean> cancelTask(@PathVariable("id") Long id) {
        datasetSyncService.cancelTask(id);
        return success(true);
    }

    @PostMapping("/internal/clips/without-record")
    @Operation(summary = "内部·未同步 Clip 清单判定（Pipeline 节点一调用，不区分任务跨任务复用成功记录）")
    @PermitAll
    @TenantIgnore
    public CommonResult<DatasetSyncWithoutRecordRespVO> listClipsWithoutRecord(
            @Valid @RequestBody DatasetSyncWithoutRecordReqVO reqVO) {
        return success(datasetSyncService.listClipsWithoutRecord(reqVO));
    }
}

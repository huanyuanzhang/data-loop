package com.deepway.adc.data.management.controller.admin.dataset;

import com.deepway.adc.data.management.controller.admin.dataset.vo.DatasetLineageRespVO;
import com.deepway.adc.data.management.controller.admin.dataset.vo.DatasetVersionCreateReqVO;
import com.deepway.adc.data.management.controller.admin.dataset.vo.DatasetVersionDiffRespVO;
import com.deepway.adc.data.management.controller.admin.dataset.vo.DatasetVersionFreezeReqVO;
import com.deepway.adc.data.management.controller.admin.dataset.vo.DatasetVersionRespVO;
import com.deepway.adc.data.management.controller.admin.dataset.vo.DatasetVersionUpdateDescriptionReqVO;
import com.deepway.adc.data.management.dal.dataobject.dataset.DatasetVersionDO;
import com.deepway.adc.data.management.service.dataset.DatasetLineageService;
import com.deepway.adc.data.management.service.dataset.DatasetPreheatService;
import com.deepway.adc.data.management.service.dataset.DatasetVersionService;
import com.deepway.adc.framework.common.pojo.CommonResult;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import lombok.RequiredArgsConstructor;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

import static com.deepway.adc.framework.common.pojo.CommonResult.success;

/**
 * 管理后台 - 数据集版本
 */
@Tag(name = "管理后台 - 数据集版本")
@RestController
@RequestMapping("/data/dataset")
@Validated
@RequiredArgsConstructor
public class DatasetVersionController {

    private final DatasetVersionService datasetVersionService;
    private final DatasetLineageService datasetLineageService;
    private final DatasetPreheatService datasetPreheatService;

    @PostMapping("/version/create")
    @Operation(summary = "创建版本（BUILDING，草稿）。成功返回版本 ID；失败返回具体原因"
            + "（如数据集只读、已存在草稿、锁冲突等）")
    public CommonResult<Long> createVersion(@Valid @RequestBody DatasetVersionCreateReqVO reqVO) {
        DatasetVersionDO version = datasetVersionService.createVersion(reqVO);
        return success(version.getId());
    }

    @GetMapping("/versions")
    @Operation(summary = "根据数据集 ID 获取版本列表")
    @Parameter(name = "datasetId", description = "数据集 ID", required = true, example = "1")
    public CommonResult<List<DatasetVersionRespVO>> listVersions(
            @RequestParam @NotNull(message = "数据集 ID 不能为空") Long datasetId) {
        return success(datasetVersionService.listByDatasetId(datasetId));
    }

    @GetMapping("/versions/by-mining-task")
    @Operation(summary = "根据挖掘任务 ID 获取其绑定数据集的所有版本")
    @Parameter(name = "miningTaskId", description = "挖掘任务 ID", required = true, example = "1024")
    public CommonResult<List<DatasetVersionRespVO>> listVersionsByMiningTask(
            @RequestParam @NotNull(message = "挖掘任务 ID 不能为空") Long miningTaskId) {
        return success(datasetVersionService.listByMiningTaskId(miningTaskId));
    }

    @GetMapping("/version/get")
    @Operation(summary = "获取版本详情")
    public CommonResult<DatasetVersionRespVO> getVersion(
            @RequestParam @NotNull(message = "版本 ID 不能为空") Long versionId) {
        return success(datasetVersionService.getVersion(versionId));
    }

    @PostMapping("/version/release")
    @Operation(summary = "发布版本（BUILDING -> relaese），生成资产文件；useType 指定使用类型（仿真类型发布后触发预热）")
    public CommonResult<Long> releaseVersion(@Valid @RequestBody DatasetVersionFreezeReqVO reqVO) {
        DatasetVersionDO version = datasetVersionService.releaseVersion(reqVO.getVersionId(), reqVO.getUseType());
        return success(version.getId());
    }

    @PostMapping("/version/deprecate")
    @Operation(summary = "弃用版本")
    public CommonResult<Long> deprecateVersion(
            @RequestParam @NotNull(message = "版本 ID 不能为空") Long versionId) {
        DatasetVersionDO version = datasetVersionService.deprecateVersion(versionId);
        return success(version.getId());
    }

    @PostMapping("/version/update-description")
    @Operation(summary = "更新版本变更说明（仅更新 description 字段，不校验版本状态）")
    public CommonResult<Boolean> updateVersionDescription(
            @Valid @RequestBody DatasetVersionUpdateDescriptionReqVO reqVO) {
        datasetVersionService.updateDescription(reqVO.getVersionId(), reqVO.getDescription());
        return success(true);
    }

    // ==================== 预热 ====================

    @PostMapping("/version/trigger-preheat")
    @Operation(summary = "触发版本预热（仅预热失败或已取消的仿真数据集版本可重新触发）")
    @Parameter(name = "versionId", description = "版本 ID", required = true, example = "1024")
    public CommonResult<Boolean> triggerPreheat(
            @RequestParam @NotNull(message = "版本 ID 不能为空") Long versionId) {
        datasetPreheatService.triggerPreheatByVersionId(versionId);
        return success(true);
    }

    // ==================== Diff ====================

    @GetMapping("/version/diff")
    @Operation(summary = "版本对比（条目差集）")
    public CommonResult<DatasetVersionDiffRespVO> diffVersions(
            @RequestParam @NotNull(message = "版本 1 ID 不能为空") Long versionId1,
            @RequestParam @NotNull(message = "版本 2 ID 不能为空") Long versionId2) {
        return success(datasetVersionService.diffVersions(versionId1, versionId2));
    }

    // ==================== Lineage ====================

    @GetMapping("/lineage")
    @Operation(summary = "查询下游版本的血缘关系")
    public CommonResult<List<DatasetLineageRespVO>> listLineageByToVersionId(
            @RequestParam @NotNull(message = "下游版本 ID 不能为空") Long toVersionId) {
        return success(datasetLineageService.listByToVersionId(toVersionId));
    }
}

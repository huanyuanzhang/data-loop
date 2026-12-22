package com.deepway.adc.data.management.controller.admin.dataset;

import com.deepway.adc.data.management.controller.admin.dataset.vo.DatasetCreateReqVO;
import com.deepway.adc.data.management.controller.admin.dataset.vo.DatasetPreviewOverviewReqVO;
import com.deepway.adc.data.management.controller.admin.dataset.vo.DatasetPreviewOverviewRespVO;
import com.deepway.adc.data.management.controller.admin.dataset.vo.DatasetPreviewPageReqVO;
import com.deepway.adc.data.management.controller.admin.dataset.vo.DatasetPreviewPageRespVO;
import com.deepway.adc.data.management.controller.admin.dataset.vo.DatasetDetailStatisticsRespVO;
import com.deepway.adc.data.management.controller.admin.dataset.vo.DatasetGtInfoRespVO;
import com.deepway.adc.data.management.controller.admin.dataset.vo.DatasetGtItemBatchAddReqVO;
import com.deepway.adc.data.management.controller.admin.dataset.vo.DatasetGtItemBatchAddRespVO;
import com.deepway.adc.data.management.controller.admin.dataset.vo.DatasetItemClipCursorRespVO;
import com.deepway.adc.data.management.controller.admin.dataset.vo.DatasetJoinCandidateRespVO;
import com.deepway.adc.data.management.controller.admin.dataset.vo.DatasetMiningRoundRespVO;
import com.deepway.adc.data.management.controller.admin.dataset.vo.DatasetPageReqVO;
import com.deepway.adc.data.management.controller.admin.dataset.vo.DatasetRespVO;
import com.deepway.adc.data.management.controller.admin.dataset.vo.DatasetSimplePageReqVO;
import com.deepway.adc.data.management.controller.admin.dataset.vo.DatasetSimpleRespVO;
import com.deepway.adc.data.management.controller.admin.dataset.vo.DatasetStatisticsRespVO;
import com.deepway.adc.data.management.controller.admin.dataset.vo.DatasetSyncReqVO;
import com.deepway.adc.data.management.controller.admin.dataset.vo.MiningTaskCandidateRespVO;
import com.deepway.adc.data.management.controller.admin.dataset.vo.MiningTaskDatasetRespVO;
import com.deepway.adc.data.management.dal.dataobject.dataset.DatasetDO;
import com.deepway.adc.data.management.dal.dataobject.dataset.DatasetVersionDO;
import com.deepway.adc.data.management.enums.dataset.TagStatSortEnum;
import com.deepway.adc.data.management.framework.rpc.tagdist.TagDistItemResp;
import com.deepway.adc.data.management.framework.rpc.tagdist.TagOverviewResultResp;
import com.deepway.adc.data.management.controller.admin.dataset.vo.TagKeyDetailRespVO;
import com.deepway.adc.data.management.service.dataset.DatasetImportService;
import com.deepway.adc.data.management.service.dataset.DatasetService;
import com.deepway.adc.data.management.service.dataset.support.DatasetNoGenerator;
import com.deepway.adc.framework.common.pojo.CommonResult;
import com.deepway.adc.framework.common.pojo.PageResult;
import com.deepway.adc.framework.tenant.core.aop.TenantIgnore;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.annotation.security.PermitAll;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import lombok.RequiredArgsConstructor;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

import static com.deepway.adc.framework.common.pojo.CommonResult.success;

/**
 * 管理后台 - 数据集
 */
@Tag(name = "管理后台 - 数据集")
@RestController
@RequestMapping("/data/dataset")
@Validated
@RequiredArgsConstructor
public class DatasetController {

    private final DatasetService datasetService;
    private final DatasetImportService datasetImportService;
    private final DatasetNoGenerator datasetNoGenerator;

    @GetMapping("/no/preview")
    @Operation(summary = "预览数据集编号")
    public CommonResult<String> previewDatasetNo(
            @RequestParam String datasetType,
            @RequestParam(required = false) String usageType,
            @RequestParam(required = false) String taskType) {
        DatasetDO probe = new DatasetDO();
        probe.setDatasetType(datasetType);
        probe.setUsageType(usageType != null ? usageType : "GENERAL");
        probe.setTaskType(taskType);
        return success(datasetNoGenerator.generate(probe));
    }

    @PostMapping("/create")
    @Operation(summary = "创建数据集")
    public CommonResult<Long> createDataset(@Valid @RequestBody DatasetCreateReqVO reqVO) {
        DatasetDO datasetDO = datasetService.createDataset(reqVO);
        return success(datasetDO.getId());
    }

    @PostMapping("/gt/items/batchAdd")
    @Operation(summary = "GT 数据集批量添加条目：按 taskType 查找/自动创建 GT 数据集，复用或新建草稿（BUILDING），条目 storage_uri 取 exportPath")
    @PermitAll
    public CommonResult<DatasetGtItemBatchAddRespVO> addGtItemsByTaskType(
            @Valid @RequestBody DatasetGtItemBatchAddReqVO reqVO) {
        return success(datasetService.addGtItemsByTaskType(reqVO));
    }

    @GetMapping("/gt/getByTaskType")
    @Operation(summary = "根据任务类型获取 GT 数据集信息（含最新版本编号）；taskType 的 GT 数据集全局唯一，"
            + "不存在时：传 tenantId 则在该租户下兜底创建（含初始草稿（BUILDING）），不传则使用默认租户id")
    @Parameter(name = "taskType", description = "任务类型", required = true, example = "traffic_light")
    @Parameter(name = "tenantId", description = "租户 ID，GT 数据集不存在时在该租户下兜底创建；不传使用默认租户", example = "1")
    @PermitAll
    @TenantIgnore
    public CommonResult<DatasetGtInfoRespVO> getGtDatasetByTaskType(
            @RequestParam @NotBlank(message = "任务类型不能为空") String taskType,
            @RequestParam(required = false) Long tenantId) {
        return success(datasetService.getGtDatasetByTaskType(taskType, tenantId));
    }

    @PostMapping("/create/preview/overview")
    @Operation(summary = "新建数据集前预览总览：全量校验，返回总数/通过数/失败数")
    public CommonResult<DatasetPreviewOverviewRespVO> previewOverview(
            @Valid @RequestBody DatasetPreviewOverviewReqVO reqVO) {
        return success(datasetService.previewOverview(reqVO));
    }

    @PostMapping("/create/preview/page")
    @Operation(summary = "新建数据集前预览分页：仅校验当前页，返回 clip 明细")
    public CommonResult<DatasetPreviewPageRespVO> previewPage(
            @Valid @RequestBody DatasetPreviewPageReqVO reqVO) {
        return success(datasetService.previewPage(reqVO));
    }

    @GetMapping("/detail-statistics")
    @Operation(summary = "数据集详情统计：最新版本 clip 数、总帧数、总时长")
    @Parameter(name = "datasetId", description = "数据集 ID", required = true, example = "1")
    public CommonResult<DatasetDetailStatisticsRespVO> getDetailStatistics(
            @RequestParam("datasetId") @NotNull Long datasetId) {
        return success(datasetService.getDetailStatistics(datasetId));
    }

    @GetMapping("/tag-overview")
    @Operation(summary = "数据集详情标签总览：场景维度统计（透传外部接口）。versionId 不传取最新版本；sort 支持目录排序/命中次数/缺口值")
    @Parameter(name = "datasetId", description = "数据集 ID", required = true, example = "16")
    @Parameter(name = "versionId", description = "数据集版本 ID（不传取最新版本）", example = "25")
    @Parameter(name = "sort", description = "排序方式：default 目录排序（默认）/ clip_cnt 命中次数降序 / missing_cnt 缺口值降序（汇总行固定置首）", example = "clip_cnt")
    public CommonResult<TagOverviewResultResp.TagOverviewData> getTagOverview(
            @RequestParam("datasetId") @NotNull Long datasetId,
            @RequestParam(value = "versionId", required = false) Long versionId,
            @RequestParam(value = "sort", required = false, defaultValue = "default") String sort) {
        return success(datasetService.getTagOverview(datasetId, versionId, TagStatSortEnum.parse(sort)));
    }

    @GetMapping("/tag-key-details")
    @Operation(summary = "数据集详情标签 KEY 及分布明细：按二级场景查询标签 KEY 列表及其分布明细（透传外部接口）；versionId 不传取最新版本；l2Code 不传默认 ALL 查全部二级场景；l3Code 不传默认 ALL 查全部三级场景；sort 支持目录排序/命中次数/缺口值")
    @Parameter(name = "datasetId", description = "数据集 ID", required = true, example = "16")
    @Parameter(name = "versionId", description = "数据集版本 ID（不传取最新版本）", example = "25")
    @Parameter(name = "l2Code", description = "二级场景编码（不传默认 ALL 查全部二级场景）", example = "cate_participant_attr")
    @Parameter(name = "l3Code", description = "三级场景编码（不传默认 ALL 查全部三级场景）", example = "cate_pedestrian")
    @Parameter(name = "sort", description = "排序方式：default 目录排序（默认）/ clip_cnt 命中次数降序 / missing_cnt 缺口值降序", example = "clip_cnt")
    public CommonResult<List<TagKeyDetailRespVO>> getTagKeyDetails(
            @RequestParam("datasetId") @NotNull Long datasetId,
            @RequestParam(value = "versionId", required = false) Long versionId,
            @RequestParam(value = "l2Code", required = false, defaultValue = "ALL") String l2Code,
            @RequestParam(value = "l3Code", required = false, defaultValue = "ALL") String l3Code,
            @RequestParam(value = "sort", required = false, defaultValue = "default") String sort) {
        return success(datasetService.getTagKeyDetails(datasetId, versionId, l2Code, l3Code, TagStatSortEnum.parse(sort)));
    }

    @PostMapping("/sync")
    @Operation(summary = "同步挖掘数据（创建新版本并全量拉取 clipNo）。不传 roundNo 同步最新轮次；传 roundNo 同步指定轮次（已导入/导入中会返回具体原因）")
    public CommonResult<Long> syncDataset(@Valid @RequestBody DatasetSyncReqVO reqVO) {
        DatasetVersionDO version = datasetImportService.syncMiningVersion(reqVO.getDatasetId(), reqVO.getRoundNo());
        return success(version.getId());
    }

    @GetMapping("/mining-latest-round")
    @Operation(summary = "检查挖掘任务最新轮次：数据集最新版本轮次落后时返回最新轮次情况，已对齐返回 null")
    @Parameter(name = "datasetId", description = "数据集 ID", required = true, example = "1")
    public CommonResult<DatasetMiningRoundRespVO> getMiningLatestRound(
            @RequestParam @NotNull(message = "数据集 ID 不能为空") Long datasetId) {
        return success(datasetImportService.getLatestRoundIfNewer(datasetId));
    }

    @PostMapping("/page")
    @Operation(summary = "分页查询数据集")
    public CommonResult<PageResult<DatasetRespVO>> getDatasetPage(@RequestBody DatasetPageReqVO reqVO) {
        return success(datasetService.getDatasetPage(reqVO));
    }

    @PreAuthorize("@ss.hasRole('super_admin')")
    @DeleteMapping("/delete")
    @Operation(summary = "删除数据集（逻辑删除）：仅送标（ANNOTATION）数据集支持删除；"
            + "已发布版本的 BOS manifest.json 状态置为 DEPRECATED，数据集、全部版本与条目逻辑删除")
    @Parameter(name = "datasetId", description = "数据集 ID", required = true, example = "16")
    public CommonResult<Boolean> deleteDataset(
            @RequestParam @NotNull(message = "数据集 ID 不能为空") Long datasetId) {
        datasetService.deleteDataset(datasetId);
        return success(true);
    }

    @GetMapping("/get")
    @Operation(summary = "获取数据集详情")
    @Parameter(name = "id", description = "数据集 ID", required = true, example = "1")
    public CommonResult<DatasetRespVO> getDataset(
            @RequestParam @NotNull(message = "数据集 ID 不能为空") Long id) {
        return success(datasetService.getDataset(id));
    }

    @GetMapping("/clips")
    @Operation(summary = "根据数据集编号和版本号（版本游标）游标分页获取 clip 条目精简列表，返回 itemId / itemNo / bosUrl；"
            + "addedOnly=true 时仅返回当前版本中创建时间晚于上一版本发布时间的条目")
    @Parameter(name = "datasetNo", description = "数据集编号", required = true, example = "DS20260901001")
    @Parameter(name = "versionNo", description = "数据集版本号（版本游标）", required = true, example = "V1")
    @Parameter(name = "cursor", description = "分页游标：上一批最后一条的 itemId，首页不传", example = "1024")
    @Parameter(name = "limit", description = "每页条数，默认 1000，最大 5000", example = "1000")
    @Parameter(name = "clipIdList", description = "条目 ID 列表（dataset_item.id），非空时仅返回指定条目", example = "1,2,3")
    @Parameter(name = "addedOnly", description = "是否仅返回当前版本中创建时间晚于上一版本发布时间的条目，默认 false 返回全量", example = "false")
    @PermitAll
    @TenantIgnore
    public CommonResult<DatasetItemClipCursorRespVO> getDatasetClips(
            @RequestParam @NotBlank(message = "数据集编号不能为空") String datasetNo,
            @RequestParam @NotBlank(message = "数据集版本号不能为空") String versionNo,
            @RequestParam(value = "cursor", required = false) Long cursor,
            @RequestParam(value = "limit", required = false) Integer limit,
            @RequestParam(value = "clipIdList", required = false) List<Long> clipIdList,
            @RequestParam(value = "addedOnly", required = false, defaultValue = "false") Boolean addedOnly) {
        return success(datasetService.getDatasetClips(datasetNo, versionNo, cursor, limit, clipIdList, addedOnly));
    }

    @PostMapping("/by-mining-tasks")
    @Operation(summary = "根据挖掘任务 ID 列表批量获取绑定的数据集及最新版本轮次")
    @PermitAll
    public CommonResult<List<MiningTaskDatasetRespVO>> listBoundByMiningTasks(
            @RequestBody @NotNull(message = "挖掘任务 ID 列表不能为空") List<Long> miningTaskIds) {
        return success(datasetService.listBoundByMiningTaskIds(miningTaskIds));
    }

    @GetMapping("/mining-task/unbound")
    @Operation(summary = "获取未绑定数据集的已完成挖掘任务列表（过滤已绑定，按关键字过滤，最多返回 1000 条）")
    @Parameter(name = "keyword", description = "关键字（任务名称/编号模糊）", example = "质量")
    public CommonResult<List<MiningTaskCandidateRespVO>> listUnboundMiningTasks(
            @RequestParam(required = false) String keyword) {
        return success(datasetService.listUnboundMiningTasks(keyword));
    }

    @GetMapping("/join-candidates")
    @Operation(summary = "查询可加入的候选数据集（ACTIVE 且来源为人工/挖掘），含草稿（BUILDING）信息")
    @Parameter(name = "datasetType", description = "数据集类型：CLIP | SLICE_DATA", example = "CLIP")
    public CommonResult<List<DatasetJoinCandidateRespVO>> listJoinCandidates(
            @RequestParam(required = false) String datasetType) {
        return success(datasetService.listJoinCandidates(datasetType));
    }

    @PostMapping("/usage/page")
    @Operation(summary = "按用途分页查询数据集（usageType 不传查全部；关键字按名称/编号模糊匹配），返回数据集名称、编码及其已发布版本列表（含预热状态）")
    public CommonResult<PageResult<DatasetSimpleRespVO>> listByUsageType(
            @Valid @RequestBody DatasetSimplePageReqVO reqVO) {
        return success(datasetService.listByUsageType(reqVO));
    }

    @GetMapping("/statistics")
    @Operation(summary = "数据集列表页顶部统计（总数/状态分布/已发布版本数/GT 累计 Clip 数）")
    public CommonResult<DatasetStatisticsRespVO> getStatistics() {
        return success(datasetService.getStatistics());
    }

    @PostMapping("/freeze")
    @Operation(summary = "冻结数据集（ACTIVE -> LOCKED），冻结后只读")
    public CommonResult<Boolean> freezeDataset(
            @RequestParam @NotNull(message = "数据集 ID 不能为空") Long id) {
        datasetService.freezeDataset(id);
        return success(true);
    }

    @PostMapping("/archive")
    @Operation(summary = "归档数据集（需先冻结，LOCKED -> ARCHIVED）")
    public CommonResult<Boolean> archiveDataset(
            @RequestParam @NotNull(message = "数据集 ID 不能为空") Long id) {
        datasetService.archiveDataset(id);
        return success(true);
    }
}

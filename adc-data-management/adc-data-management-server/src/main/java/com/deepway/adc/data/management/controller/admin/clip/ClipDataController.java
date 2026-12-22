package com.deepway.adc.data.management.controller.admin.clip;

import com.deepway.adc.data.management.controller.admin.clip.vo.*;
import com.deepway.adc.data.management.convert.ClipDataConvert;
import com.deepway.adc.data.management.service.clip.ClipBagFileRefService;
import com.deepway.adc.data.management.service.clip.ClipService;
import com.deepway.adc.framework.common.pojo.CommonResult;
import com.deepway.adc.framework.common.pojo.PageResult;
import com.deepway.adc.framework.tenant.core.aop.TenantIgnore;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.annotation.security.PermitAll;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import lombok.RequiredArgsConstructor;
import org.springframework.security.access.prepost.PreAuthorize;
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
 * 管理后台 - Clip 数据
 */
@Tag(name = "管理后台 - Clip 数据")
@RestController
@RequestMapping("/data/clip")
@Validated
@RequiredArgsConstructor
public class ClipDataController {

    private final ClipService clipService;
    private final ClipBagFileRefService clipBagFileRefService;

    @GetMapping("/statistics")
    @Operation(summary = "Clip 统计卡片")
    public CommonResult<ClipStatisticsRespVO> getStatistics() {
        return success(clipService.getStatistics());
    }

    @GetMapping("/page")
    @Operation(summary = "Clip 分页列表")
    public CommonResult<PageResult<ClipRespVO>> getClipPage(@Valid ClipPageReqVO reqVO) {
        return success(clipService.getClipPage(reqVO));
    }

    @PostMapping("/page")
    @Operation(summary = "Clip 分页列表（POST，支持 sourceRefIds/cutSourceIds 多选，避免 URL 超长）")
    public CommonResult<PageResult<ClipRespVO>> getClipPageByPost(@RequestBody @Valid ClipPageReqVO reqVO) {
        return success(clipService.getClipPage(reqVO));
    }

    @PostMapping("/label-status/delete-key")
    @Operation(summary = "批量删除 Clip label_status 中的指定任务类型键：按 clipNo 定位，"
            + "仅含该键的行会被更新（其余行不动），删除后视为未送该类型标")
    @TenantIgnore
    @PermitAll
    public CommonResult<Integer> deleteLabelStatusKey(@RequestBody @Valid ClipLabelStatusDeleteReqVO reqVO) {
        return success(clipService.deleteLabelStatusKey(reqVO));
    }

    @PostMapping("/gt/revoke")
    @Operation(summary = "撤销单个 Clip 指定任务类型的 GT 版本交付：按 clipNo + taskType + gtVersion 匹配当前可用的 GT 产物，"
            + "命中后产物置为废弃并删除 label_status 中对应任务类型明细；版本不匹配或已撤销的跳过，接口幂等")
//    @PreAuthorize("@ss.hasRole('super_admin')")
    public CommonResult<Integer> revokeGtArtifact(@RequestBody @Valid ClipGtRevokeReqVO reqVO) {
        return success(clipService.revokeGtArtifact(reqVO));
    }

    @PostMapping("/export-search")
    @Operation(summary = "数据挖掘页面查询条件游标分批导出 Clip 清单：形态对齐挖掘页 /query 但仅覆盖非标签查询条件"
            + "（标签检索、预热状态由挖掘服务实现，本接口不支持）；仅导出存在 ebag 形态 raw_segment 产物的 Clip（缺失或仅 db3 的剔除）；"
            + "ebag_bos_path = raw_segment 产物路径拼接 clip_no.ebag；gt_bos_path = clip_path 拼接 /gt（无 GT 产物时为空）；"
            + "gt_task_type = 全部 GT 产物名称（无 GT 产物时为空数组）；"
            + "cursor.lastClipId 首批不传从 0 开始，后续批次透传上批返回值，hasMore=false 结束")
    public CommonResult<ClipSearchExportPageRespVO> exportSearchClips(@RequestBody ClipSearchExportReqVO reqVO) {
        return success(clipService.exportSearchClipsPage(reqVO));
    }

    @PostMapping("/list-by-source-refs")
    @Operation(summary = "按 PingCode ID 批量查询 Clip 列表，单次最多 1000 个")
    @PermitAll
    @TenantIgnore
    public CommonResult<List<ClipBySourceRefRespVO>> getClipListByPingCodeNos(
            @RequestBody @Valid ClipListBySourceRefsReqVO reqVO) {
        return success(clipService.getClipListByPingCodeNos(reqVO.getPingCodeNoList()));
    }

    @GetMapping("/artifacts")
    @Operation(summary = "Clip 产物清单（按类型分组）")
    @Parameter(name = "clipId", description = "Clip ID", required = true, example = "1")
    public CommonResult<List<ClipArtifactGroupRespVO>> getClipArtifacts(
            @RequestParam @NotNull(message = "clipId 不能为空") Long clipId) {
        return success(clipService.getClipArtifacts(clipId));
    }

    @GetMapping("/bag-file-refs")
    @Operation(summary = "Clip 关联 BagFile 列表")
    @Parameter(name = "clipId", description = "Clip ID", required = true, example = "1")
    public CommonResult<List<ClipBagFileRefRespVO>> getClipBagFileRefs(
            @RequestParam @NotNull(message = "clipId 不能为空") Long clipId) {
        return success(ClipDataConvert.INSTANCE.convertBagRefList(
                clipBagFileRefService.listByClipId(clipId)));
    }

    @PostMapping("/annotation/callback")
    @Operation(summary = "标注回传（批量）：合并更新 Clip 标注状态（labelStatus JSONB），已验收项异步拷贝 GT")
    @PermitAll
    public CommonResult<Boolean> annotationCallback(
            @RequestBody @NotEmpty(message = "回传列表不能为空") List<ClipAnnotationCallbackReqVO> reqVOs) {
        clipService.annotationCallback(reqVOs);
        return success(true);
    }

}

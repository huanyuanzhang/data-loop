package com.deepway.adc.datamini.controller.admin;

import com.deepway.adc.datamini.controller.vo.tagger.TaggerGapConditionImportReqVO;
import com.deepway.adc.datamini.controller.vo.tagger.TaggerGapConditionImportRespVO;
import com.deepway.adc.datamini.controller.vo.tagger.TaggerGapImportFilterReqVO;
import com.deepway.adc.datamini.controller.vo.tagger.TaggerGapImportPreviewRespVO;
import com.deepway.adc.datamini.controller.vo.tagger.TaggerGapReconcileReqVO;
import com.deepway.adc.datamini.controller.vo.tagger.TaggerGapReconcileRespVO;
import com.deepway.adc.datamini.controller.vo.tagger.TaggerWarehouseGapImportReqVO;
import com.deepway.adc.datamini.service.tagger.TaggerAuditService;
import com.deepway.adc.datamini.service.tagger.TaggerGapReconcileService;
import com.deepway.adc.datamini.service.dto.tagger.WarehouseGapCandidate;
import com.deepway.adc.framework.common.pojo.CommonResult;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.stream.Collectors;

/**
 * gap 增量对账导入控制器（统一前缀 /adc-data-mining/admin-api/taggerGapReconcile，D-02 / D-03）。
 * <p>
 * 消费数仓候选清单，应用侧按当前配置复核后增量补入无主待处理缺口；候选清单不是删除指令，
 * 调度字段（归属 / 追溯 / 失败归集）一律不由对账覆盖，无主多余行清理需显式开启。
 */
@Tag(name = "Tagger 对账导入")
@RestController
@RequestMapping("/taggerGapReconcile")
@RequiredArgsConstructor
public class TaggerGapReconcileController {

    private final TaggerGapReconcileService gapReconcileService;
    private final TaggerAuditService auditService;

    @Operation(summary = "导入对账候选清单（逐项复核补入无主缺口；返回互斥处理结论摘要）")
    @PostMapping("/import")
    public CommonResult<TaggerGapReconcileRespVO> importCandidates(
            @RequestBody TaggerGapReconcileReqVO request) {
        return CommonResult.success(gapReconcileService.importCandidates(request));
    }

    @Operation(summary = "导入数仓结构化缺口候选（数仓 T+1 直推五元组，应用侧按 achieved 复核补入无主缺口）")
    @PostMapping("/importWarehouse")
    public CommonResult<TaggerGapReconcileRespVO> importWarehouse(
            @RequestBody TaggerWarehouseGapImportReqVO request) {
        boolean cleanup = request.getCleanupObsolete() != null && request.getCleanupObsolete();
        List<WarehouseGapCandidate> candidates = request.getCandidates().stream()
                .map(c -> new WarehouseGapCandidate(c.getClipNo(), c.getTaggerId(),
                        c.getVersion(), c.getClipCreatedAt(), c.getSourceType()))
                .collect(Collectors.toList());
        return CommonResult.success(
                gapReconcileService.importWarehouseCandidates(request.getSnapshotId(), candidates, cleanup));
    }

    @Operation(summary = "条件导入预览计数（无副作用：命中已标准化 clip 数与单次上限比对，超限禁导并提示收窄条件）")
    @PostMapping("/importByCondition/preview")
    public CommonResult<TaggerGapImportPreviewRespVO> previewByCondition(
            @Valid @RequestBody TaggerGapImportFilterReqVO filter) {
        return CommonResult.success(gapReconcileService.previewByCondition(filter));
    }

    @Operation(summary = "条件导入（按 dm_clip 条件批量圈选已标准化 clip 并对账导入缺口，分页并行处理后"
            + "按本次新插入缺口扇出 BACKFILL 补扫作业（已存在缺口不在扇出范围），进度走补扫作业列表）")
    @PostMapping("/importByCondition")
    public CommonResult<TaggerGapConditionImportRespVO> importByCondition(
            @Valid @RequestBody TaggerGapConditionImportReqVO request) {
        return CommonResult.success(
                gapReconcileService.importByCondition(request, auditService.currentOperator()));
    }
}

package com.deepway.adc.datamini.controller.admin;

import com.deepway.adc.datamini.controller.vo.tagger.RequirementResolveRespVO;
import com.deepway.adc.datamini.service.dto.tagger.RequirementMatchItem;
import com.deepway.adc.datamini.service.dto.tagger.RequirementResolveResult;
import com.deepway.adc.datamini.service.tagger.RequirementResolver;
import com.deepway.adc.datamini.service.dto.tagger.RequirementUnmatchItem;
import com.deepway.adc.framework.common.pojo.CommonResult;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.tags.Tag;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * 判定引擎控制器（统一前缀 /adc-data-mining/admin-api/taggerRequirement，G4 单 clip 判定）
 * <p>
 * 只读：返回该 clip 应被哪些 (tagger, 目标版本) 打标及未命中原因，不产生任何缺口。
 */
@Tag(name = "Requirement 判定")
@RestController
@RequestMapping("/taggerRequirement")
@RequiredArgsConstructor
public class TaggerRequirementController {

    private final RequirementResolver requirementResolver;

    @Operation(summary = "单 clip 判定（命中列表 + 未命中原因）")
    @GetMapping("/resolve")
    public CommonResult<RequirementResolveRespVO> resolve(
            @Parameter(description = "上游业务编号") @RequestParam("clipNo") String clipNo) {
        RequirementResolveResult bo = requirementResolver.resolve(clipNo);
        return CommonResult.success(convertToRespVO(bo));
    }

    // ==================== BO → VO 转换 ====================

    private RequirementResolveRespVO convertToRespVO(RequirementResolveResult bo) {
        RequirementResolveRespVO vo = new RequirementResolveRespVO();
        vo.setClipNo(bo.getClipNo());
        vo.setSourceType(bo.getSourceType());
        vo.setClipCreatedAt(bo.getClipCreatedAt());
        vo.setMatched(bo.getMatched().stream().map(this::convertMatchItem).collect(java.util.stream.Collectors.toList()));
        vo.setUnmatched(bo.getUnmatched().stream().map(this::convertUnmatchItem).collect(java.util.stream.Collectors.toList()));
        return vo;
    }

    private RequirementResolveRespVO.MatchItem convertMatchItem(RequirementMatchItem bo) {
        RequirementResolveRespVO.MatchItem vo = new RequirementResolveRespVO.MatchItem();
        vo.setTaggerId(bo.getTaggerId());
        vo.setTaggerCode(bo.getTaggerCode());
        vo.setTaggerName(bo.getTaggerName());
        vo.setTargetVersion(bo.getTargetVersion());
        return vo;
    }

    private RequirementResolveRespVO.UnmatchItem convertUnmatchItem(RequirementUnmatchItem bo) {
        RequirementResolveRespVO.UnmatchItem vo = new RequirementResolveRespVO.UnmatchItem();
        vo.setTaggerId(bo.getTaggerId());
        vo.setTaggerCode(bo.getTaggerCode());
        vo.setTaggerName(bo.getTaggerName());
        vo.setReason(bo.getReason());
        return vo;
    }
}

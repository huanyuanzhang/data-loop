package com.deepway.adc.datamini.controller.admin;

import com.deepway.adc.datamini.controller.vo.tagger.TaggerScopeSaveReqVO;
import com.deepway.adc.datamini.controller.vo.tagger.TaggerScopeRespVO;
import com.deepway.adc.datamini.service.tagger.TaggerScopeService;
import com.deepway.adc.framework.common.pojo.CommonResult;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.tags.Tag;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

/**
 * Tagger 适用范围控制器（统一前缀 /adc-data-mining/admin-api/taggerScope，G2 scope 配置）
 */
@Tag(name = "Tagger 适用范围")
@RestController
@RequestMapping("/taggerScope")
@RequiredArgsConstructor
public class TaggerScopeController {

    private final TaggerScopeService taggerScopeService;

    @Operation(summary = "保存适用规则（upsert：带 id 更新，否则按 tagger+来源类型定位）")
    @PostMapping("/save")
    public CommonResult<Long> save(@RequestBody TaggerScopeSaveReqVO request) {
        return CommonResult.success(taggerScopeService.save(request.getId(), request.getTaggerId(),
                request.getSourceType(), request.getEnabled(), request.getEffectiveFrom(),
                request.getEffectiveTo()));
    }

    @Operation(summary = "删除适用规则")
    @PostMapping("/delete")
    public CommonResult<Boolean> delete(@Parameter(description = "规则 ID") @RequestParam("id") Long id) {
        taggerScopeService.delete(id);
        return CommonResult.success(true);
    }

    @Operation(summary = "tagger 的适用规则列表")
    @GetMapping("/list")
    public CommonResult<List<TaggerScopeRespVO>> list(
            @Parameter(description = "tagger ID") @RequestParam("taggerId") Long taggerId) {
        return CommonResult.success(taggerScopeService.listByTaggerId(taggerId));
    }
}

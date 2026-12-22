package com.deepway.adc.datamini.controller.admin;

import com.deepway.adc.datamini.controller.vo.tagger.TaggerVersionRegisterReqVO;
import com.deepway.adc.datamini.controller.vo.tagger.TaggerVersionRespVO;
import com.deepway.adc.datamini.service.tagger.TaggerVersionService;
import com.deepway.adc.framework.common.pojo.CommonResult;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

/**
 * Tagger 版本管理控制器（统一前缀 /adc-data-mining/admin-api/taggerVersion，G2 版本历史）
 */
@Tag(name = "Tagger 版本管理")
@RestController
@RequestMapping("/taggerVersion")
@RequiredArgsConstructor
public class TaggerVersionController {

    private final TaggerVersionService taggerVersionService;

    @Operation(summary = "登记新版本（默认 DEPRECATED，登记后需显式激活）")
    @PostMapping("/register")
    public CommonResult<Long> register(@Valid @RequestBody TaggerVersionRegisterReqVO request) {
        return CommonResult.success(taggerVersionService.register(request.getTaggerId(), request.getVersion(),
                request.getReleaseNote()));
    }

    @Operation(summary = "激活版本（同一 tagger 旧 ACTIVE 自动废弃，联动当前生效版本）")
    @PostMapping("/activate")
    public CommonResult<Boolean> activate(@Parameter(description = "版本行 ID") @RequestParam("id") Long id) {
        taggerVersionService.activate(id);
        return CommonResult.success(true);
    }

    @Operation(summary = "版本历史（登记时间倒序）")
    @GetMapping("/list")
    public CommonResult<List<TaggerVersionRespVO>> list(
            @Parameter(description = "tagger ID") @RequestParam("taggerId") Long taggerId) {
        return CommonResult.success(taggerVersionService.listByTaggerId(taggerId));
    }

    @Operation(summary = "当前 ACTIVE 版本")
    @GetMapping("/get/active")
    public CommonResult<TaggerVersionRespVO> getActive(
            @Parameter(description = "tagger ID") @RequestParam("taggerId") Long taggerId) {
        return CommonResult.success(taggerVersionService.getActiveVersion(taggerId));
    }
}

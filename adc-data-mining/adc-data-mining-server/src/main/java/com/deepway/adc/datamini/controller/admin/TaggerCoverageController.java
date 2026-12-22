package com.deepway.adc.datamini.controller.admin;

import com.deepway.adc.datamini.controller.vo.tagger.TaggerCoverageImportReqVO;
import com.deepway.adc.datamini.controller.vo.tagger.TaggerCoverageRespVO;
import com.deepway.adc.datamini.service.tagger.TaggerCoverageService;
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

/**
 * Tagger 覆盖率控制器（统一前缀 /adc-data-mining/admin-api/taggerCoverage，D-02 / §4.4 / §4.8）。
 * <p>
 * 提供数仓快照导入与展示查询。覆盖率仅供展示，不参与在线发起判定；只消费已完整发布的不可变批次。
 */
@Tag(name = "Tagger 覆盖率")
@RestController
@RequestMapping("/taggerCoverage")
@RequiredArgsConstructor
public class TaggerCoverageController {

    private final TaggerCoverageService coverageService;

    @Operation(summary = "导入覆盖率快照（数仓 T+1 完整发布；completeFlag 标记发布完整性，仅 TRUE 参与展示）")
    @PostMapping("/import")
    public CommonResult<Integer> importSnapshot(@RequestBody TaggerCoverageImportReqVO request) {
        return CommonResult.success(coverageService.importSnapshot(request));
    }

    @Operation(summary = "覆盖率展示（最新完整快照；C/N，N=0 无适用数据，无快照待统计，旧配置单列）")
    @GetMapping("/detail")
    public CommonResult<TaggerCoverageRespVO> detail(
            @Parameter(description = "Tagger ID") @RequestParam("taggerId") Long taggerId) {
        return CommonResult.success(coverageService.getCoverage(taggerId));
    }
}

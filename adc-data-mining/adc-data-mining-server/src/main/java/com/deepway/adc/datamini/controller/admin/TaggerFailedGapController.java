package com.deepway.adc.datamini.controller.admin;

import com.deepway.adc.datamini.controller.vo.tagger.TaggerFailedGapDeleteReqVO;
import com.deepway.adc.datamini.controller.vo.tagger.TaggerFailedGapPageRespVO;
import com.deepway.adc.datamini.controller.vo.tagger.TaggerFailedGapRetryReqVO;
import com.deepway.adc.datamini.service.tagger.TaggerFailedGapService;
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

/**
 * FAILED 缺口人工处理控制器（统一前缀 /adc-data-mining/admin-api/taggerFailedGap）。
 * <p>
 * fail_count 达上限不再自动重试的 FAILED 行转本域人工兜底：分页排查 / 删除 / 人工重试
 * （清零 fail_count + 立即认领进 MANUAL RETRY 任务直接发起）。
 */
@Tag(name = "Tagger FAILED 缺口人工处理")
@RestController
@RequestMapping("/taggerFailedGap")
@RequiredArgsConstructor
public class TaggerFailedGapController {

    private final TaggerFailedGapService failedGapService;

    @Operation(summary = "FAILED 缺口分页（id 倒序；taggerCode / clipNo / targetVersion / attemptStatus / "
            + "errorCode 可选过滤，附 taggerCode、最新尝试态与归属任务态）")
    @GetMapping("/page")
    public CommonResult<TaggerFailedGapPageRespVO> page(
            @Parameter(description = "tagger 业务编码（精确匹配，未登记编码返回空页）")
            @RequestParam(value = "taggerCode", required = false) String taggerCode,
            @Parameter(description = "clip 业务编号（精确匹配）")
            @RequestParam(value = "clipNo", required = false) String clipNo,
            @Parameter(description = "目标版本（精确匹配）")
            @RequestParam(value = "targetVersion", required = false) String targetVersion,
            @Parameter(description = "最新尝试状态（如 FAILED / DISPATCHED）")
            @RequestParam(value = "attemptStatus", required = false) String attemptStatus,
            @Parameter(description = "最新尝试错误码（如 TIMEOUT）")
            @RequestParam(value = "errorCode", required = false) String errorCode,
            @RequestParam(value = "pageNum", defaultValue = "1") int pageNum,
            @RequestParam(value = "pageSize", defaultValue = "20") int pageSize) {
        return CommonResult.success(failedGapService.pageFailedGaps(
                taggerCode, clipNo, targetVersion, attemptStatus, errorCode, pageNum, pageSize));
    }

    @Operation(summary = "删除 FAILED 缺口（仅滞留行：无主或挂终态任务且无在途，非滞留拒删；"
            + "status 行不动，fail_count 延续连续失败语义）")
    @PostMapping("/delete")
    public CommonResult<Integer> delete(@Valid @RequestBody TaggerFailedGapDeleteReqVO request) {
        return CommonResult.success(failedGapService.deleteFailedGaps(request.getIds()));
    }

    @Operation(summary = "人工重试 FAILED 缺口（版本落后行按调度轮口径直接删行：等数仓每日全量重刷按当前 ACTIVE "
            + "重建；版本高于 ACTIVE 的异常行拒绝；其余清零 fail_count + 立即认领进单个跨 tagger MANUAL RETRY "
            + "任务一次性放一起跑直接发起；存在在途尝试则中止；全部为版本落后行时不建任务、data 返回 null）")
    @PostMapping("/retry")
    public CommonResult<Long> retry(@Valid @RequestBody TaggerFailedGapRetryReqVO request) {
        return CommonResult.success(failedGapService.retryFailedGaps(request.getIds()));
    }

}

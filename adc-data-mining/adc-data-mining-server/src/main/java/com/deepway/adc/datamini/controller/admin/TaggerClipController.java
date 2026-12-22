package com.deepway.adc.datamini.controller.admin;

import com.deepway.adc.datamini.controller.vo.tagger.TaggerClipDetailRespVO;
import com.deepway.adc.datamini.controller.vo.tagger.TaggerClipStatusPageRespVO;
import com.deepway.adc.datamini.mq.message.PipelineCallbackMessage;
import com.deepway.adc.datamini.service.tagger.PipelineCallbackService;
import com.deepway.adc.datamini.service.tagger.RealtimeGapService;
import com.deepway.adc.datamini.service.tagger.TaggerClipService;
import com.deepway.adc.framework.common.exception.ServiceException;
import com.deepway.adc.framework.common.pojo.CommonResult;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.tags.Tag;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.*;

/**
 * Clip 打标查询控制器（统一前缀 /adc-data-mining/admin-api/taggerClip，G3 查询页 / G5 详情页）
 */
@Tag(name = "Clip 打标查询")
@RestController
@RequestMapping("/taggerClip")
@RequiredArgsConstructor
public class TaggerClipController {

    private final TaggerClipService taggerClipService;
    private final RealtimeGapService realtimeGapService;

    @Operation(summary = "打标最新态分页（G3：tagger_clip_tag_status 行视图，join tagger/dm_clip；按 clip 精确 / tagger / 尝试状态过滤，updated_at 倒序）")
    @GetMapping("/status/page")
    public CommonResult<TaggerClipStatusPageRespVO> statusPage(
            @Parameter(description = "clip 业务编号（精确）") @RequestParam(value = "clipNo", required = false) String clipNo,
            @Parameter(description = "tagger ID") @RequestParam(value = "taggerId", required = false) Long taggerId,
            @Parameter(description = "尝试状态（§3.4 A，如 FAILED/SUCCESS/DISPATCHED）")
            @RequestParam(value = "attemptStatus", required = false) String attemptStatus,
            @RequestParam(value = "pageNum", defaultValue = "1") int pageNum,
            @RequestParam(value = "pageSize", defaultValue = "20") int pageSize) {
        return CommonResult.success(taggerClipService.pageStatuses(clipNo, taggerId, attemptStatus,
                pageNum, pageSize));
    }

    @Operation(summary = "Clip 打标详情（覆盖视图 + 执行历史追溯）")
    @GetMapping("/get/detail")
    public CommonResult<TaggerClipDetailRespVO> detail(
            @Parameter(description = "clip 业务编号") @RequestParam("clipNo") String clipNo,
            @Parameter(description = "历史条数上限") @RequestParam(value = "historyLimit", defaultValue = "50") int historyLimit) {
        return CommonResult.success(taggerClipService.detail(clipNo, historyLimit));
    }

    @Operation(summary = "补发 ClipCreated 判定（事件丢失人工兜底入口，链路幂等可重复调用）")
    @PostMapping("/replayClipCreated")
    public CommonResult<Boolean> replayClipCreated(
            @Parameter(description = "clip 业务编号") @RequestParam("clipNo") String clipNo) {
        try {
            realtimeGapService.onClipCreated(clipNo);
            return CommonResult.success(true);
        } catch (ServiceException e) {
            return CommonResult.error(e.getCode(), e.getMessage());
        }
    }

    private final PipelineCallbackService pipelineCallbackService;

    @PostMapping("/callBack")
    public void callBack(@RequestBody PipelineCallbackMessage message) {
        pipelineCallbackService.handleCallback(message);
    }
}

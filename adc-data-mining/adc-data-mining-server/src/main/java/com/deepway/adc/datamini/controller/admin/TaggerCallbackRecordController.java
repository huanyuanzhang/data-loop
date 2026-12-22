package com.deepway.adc.datamini.controller.admin;

import com.deepway.adc.datamini.controller.vo.tagger.TaggerCallbackRecordPageRespVO;
import com.deepway.adc.datamini.service.tagger.TaggerCallbackRecordService;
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
 * 回调到达记录查询控制器（统一前缀 /adc-data-mining/admin-api/taggerCallbackRecord）。
 * <p>
 * 面向失败排查：只查 exec_status='FAILED' 的到达记录，tagger_code / clip_no 等值过滤，
 * error_message 前缀过滤，最新到达在前。
 */
@Tag(name = "Tagger 回调到达记录")
@RestController
@RequestMapping("/taggerCallbackRecord")
@RequiredArgsConstructor
public class TaggerCallbackRecordController {

    private final TaggerCallbackRecordService callbackRecordService;

    @Operation(summary = "失败回调记录分页（exec_status='FAILED'；tagger_code / clip_no 等值，"
            + "error_message 前缀过滤，id 倒序）")
    @GetMapping("/page")
    public CommonResult<TaggerCallbackRecordPageRespVO> page(
            @Parameter(description = "tagger 编码（精确匹配）")
            @RequestParam(value = "taggerCode", required = false) String taggerCode,
            @Parameter(description = "clip 业务编号（精确匹配）")
            @RequestParam(value = "clipNo", required = false) String clipNo,
            @Parameter(description = "错误信息（前缀匹配，如 standardization output is missing for clip）")
            @RequestParam(value = "errorMessage", required = false) String errorMessage,
            @RequestParam(value = "pageNum", defaultValue = "1") int pageNum,
            @RequestParam(value = "pageSize", defaultValue = "20") int pageSize) {
        return CommonResult.success(callbackRecordService.pageFailedRecords(taggerCode, clipNo, errorMessage,
                pageNum, pageSize));
    }
}

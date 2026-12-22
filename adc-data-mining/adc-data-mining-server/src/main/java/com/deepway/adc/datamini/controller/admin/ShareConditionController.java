package com.deepway.adc.datamini.controller.admin;

import com.deepway.adc.datamini.controller.vo.share.ShareConditionReqVO;
import com.deepway.adc.datamini.service.ShareConditionService;
import com.deepway.adc.framework.common.pojo.CommonResult;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.Parameter;
import jakarta.annotation.Resource;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.Map;

/**
 * 短链条件控制器（预留）
 * <p>
 * 分享条件不存在由 Service 抛 ServiceException（404），框架 GlobalExceptionHandler 统一转 HTTP 200 + CommonResult.error。
 */
@RestController
@RequestMapping("/conditions/share")
public class ShareConditionController {

    @Resource
    private ShareConditionService shareConditionService;

    @Operation(summary = "创建条件分享短链")
    @PostMapping
    public CommonResult<Map<String, String>> createShare(@RequestBody ShareConditionReqVO request) {
        return CommonResult.success(shareConditionService.createShare(request));
    }

    @Operation(summary = "根据短链 ID 获取分享条件")
    @GetMapping("/{shareId}")
    public CommonResult<ShareConditionReqVO> getShare(@Parameter(description = "分享短链 ID") @PathVariable String shareId) {
        return CommonResult.success(shareConditionService.getShare(shareId));
    }

}

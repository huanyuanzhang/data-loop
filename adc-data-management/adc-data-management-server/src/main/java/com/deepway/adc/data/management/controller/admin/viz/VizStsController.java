package com.deepway.adc.data.management.controller.admin.viz;

import com.deepway.adc.data.management.controller.admin.viz.vo.VizStsTokenReqVO;
import com.deepway.adc.data.management.controller.admin.viz.vo.VizStsTokenRespVO;
import com.deepway.adc.data.management.service.viz.VizStsService;
import com.deepway.adc.framework.common.pojo.CommonResult;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.annotation.security.PermitAll;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import static com.deepway.adc.framework.common.pojo.CommonResult.success;

/**
 * clip 目录 BOS 上传凭证控制器（无登录态）
 *
 * <p>快速标注场景：前端拿到凭证后用 BOS SDK 直传标注结果到 clip 目录，
 * 权限由 STS ACL 限定在该 clip 目录（bucket/clipKey/*），时效 60~7200 秒。</p>
 */
@Tag(name = "可视化 - BOS 上传凭证")
@RestController
@RequestMapping("/data/viz/sts")
@PermitAll
@RequiredArgsConstructor
public class VizStsController {

    private final VizStsService vizStsService;

    @PostMapping("/token")
    @Operation(summary = "获取 clip 目录的 BOS 上传临时凭证（STS）")
    public CommonResult<VizStsTokenRespVO> getStsToken(@Valid @RequestBody VizStsTokenReqVO reqVO) {
        return success(vizStsService.getStsToken(reqVO.getClipRoot(), reqVO.getDurationSeconds()));
    }
}

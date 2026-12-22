package com.deepway.adc.data.management.controller.admin.viz;

import com.deepway.adc.data.management.controller.admin.viz.vo.DatasetIndexVO;
import com.deepway.adc.data.management.controller.admin.viz.vo.SignedLabelMembersVO;
import com.deepway.adc.data.management.service.viz.VizLabelService;
import com.deepway.adc.data.management.service.viz.source.MemberBytes;
import com.deepway.adc.framework.common.exception.ServiceException;
import com.deepway.adc.framework.common.pojo.CommonResult;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.annotation.security.PermitAll;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.CacheControl;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.function.Supplier;

import static com.deepway.adc.framework.common.pojo.CommonResult.success;

/**
 * label 数据控制器（raw 数据，无登录态）
 *
 * <p>label 无版本 / profile，成员寻址为「bos:/ 路径直取」，与标准化 clips/* 并行。</p>
 */
@Tag(name = "可视化 - Label 数据")
@RestController
@RequestMapping("/data/viz/label")
@PermitAll
@RequiredArgsConstructor
@Slf4j
public class VizLabelController {

    private final VizLabelService vizLabelService;
    private final ObjectMapper objectMapper;

    public record LabelIndexReqVO(String raw) {
    }

    public record LabelMembersReqVO(List<String> paths, Boolean raw, Integer height) {
    }

    public record LabelSignMembersReqVO(List<String> paths) {
    }

    @PostMapping("/index")
    @Operation(summary = "label 数据集索引（raw → DatasetIndex）")
    public CommonResult<DatasetIndexVO> getIndex(@RequestBody LabelIndexReqVO reqVO) {
        if (reqVO == null) {
            throw new ServiceException(400, "缺少 raw 参数");
        }
        return success(vizLabelService.getIndex(reqVO.raw()));
    }

    @GetMapping("/member")
    @Operation(summary = "单个成员字节（图片可选按 height 压 WebP；PCD 等非图片原样返回）")
    public ResponseEntity<byte[]> getMember(@RequestParam("path") String path,
                                            @RequestParam(value = "height", required = false) Integer height) {
        return binary(() -> {
            MemberBytes mb = vizLabelService.getMember(path, height);
            return ResponseEntity.ok()
                    .contentType(MediaType.parseMediaType(mb.contentType()))
                    .cacheControl(CacheControl.maxAge(java.time.Duration.ofHours(1)).cachePublic())
                    .contentLength(mb.buf().length)
                    .body(mb.buf());
        });
    }

    @PostMapping("/members")
    @Operation(summary = "批量成员字节，按 BIMG 打包；默认压 150p WebP，raw=true 原图")
    public ResponseEntity<byte[]> postMembers(@RequestBody LabelMembersReqVO reqVO) {
        if (reqVO == null) {
            throw new ServiceException(400, "缺少 paths 参数");
        }
        return binary(() -> {
            byte[] payload = vizLabelService.getMembers(reqVO.paths(),
                    Boolean.TRUE.equals(reqVO.raw()), reqVO.height());
            return ResponseEntity.ok()
                    .contentType(MediaType.APPLICATION_OCTET_STREAM)
                    .cacheControl(CacheControl.noCache())
                    .contentLength(payload.length)
                    .body(payload);
        });
    }

    @PostMapping("/sign-members")
    @Operation(summary = "批量成员预签名（浏览器直连 BOS：只返回签名 URL，不经手字节流）")
    public CommonResult<SignedLabelMembersVO> signMembers(@RequestBody LabelSignMembersReqVO reqVO) {
        if (reqVO == null) {
            throw new ServiceException(400, "缺少 paths 参数");
        }
        return success(vizLabelService.signMembers(reqVO.paths()));
    }

    // ==================== 私有：二进制端点错误映射 ====================

    private ResponseEntity<byte[]> binary(Supplier<ResponseEntity<byte[]>> call) {
        try {
            return call.get();
        } catch (ServiceException e) {
            return errorResponse(e.getCode(), e.getMessage());
        } catch (Exception e) {
            log.error("[binary][label 成员读取失败]", e);
            return errorResponse(500, "label 成员读取失败: " + e.getMessage());
        }
    }

    private ResponseEntity<byte[]> errorResponse(int code, String message) {
        int status = code >= 400 && code <= 599 ? code : 500;
        try {
            String body = objectMapper.writeValueAsString(CommonResult.error(code, message));
            return ResponseEntity.status(status)
                    .contentType(MediaType.APPLICATION_JSON)
                    .body(body.getBytes(StandardCharsets.UTF_8));
        } catch (Exception ex) {
            return ResponseEntity.status(status).build();
        }
    }
}

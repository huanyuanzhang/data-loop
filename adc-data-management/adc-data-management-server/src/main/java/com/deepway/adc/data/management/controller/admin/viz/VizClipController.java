package com.deepway.adc.data.management.controller.admin.viz;

import com.deepway.adc.data.management.service.viz.VizClipService;
import com.deepway.adc.data.management.service.viz.source.MemberBytes;
import com.deepway.adc.data.management.service.viz.source.MemberRef;
import com.deepway.adc.data.management.service.viz.source.ProfilesResult;
import com.deepway.adc.data.management.service.viz.source.TopicRef;
import com.deepway.adc.data.management.service.viz.source.VersionInfo;
import com.deepway.adc.data.management.controller.admin.viz.vo.SignedFileVO;
import com.deepway.adc.data.management.controller.admin.viz.vo.SignedMembersVO;
import com.deepway.adc.data.management.controller.admin.viz.vo.SignedTopicsVO;
import com.deepway.adc.data.management.controller.admin.viz.vo.TopicFrameVO;
import com.deepway.adc.data.management.controller.admin.viz.vo.TopicFramesVO;
import com.deepway.adc.data.management.controller.admin.viz.vo.TopicInfoVO;
import com.deepway.adc.framework.common.exception.ServiceException;
import com.deepway.adc.framework.common.pojo.CommonResult;
import com.fasterxml.jackson.databind.JsonNode;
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
 * Clip v2 数据控制器（cloud_viewer 前端数据服务，无登录态）
 *
 * <p>JSON 接口统一 CommonResult 包装；member/members 返回裸二进制
 * （WebP / 自定义 BIMG 打包，前后端字节级契约，勿改动格式）。</p>
 *
 * <p>快速标注场景复用 /index：profile 传 label_10hz，topics 传需收集的
 * perception topic 通道列表，frames[].topics 即携带各 topic 的 parquet 句柄。</p>
 */
@Tag(name = "可视化 - Clip 数据")
@RestController
@RequestMapping("/data/viz/clips")
@PermitAll
@RequiredArgsConstructor
@Slf4j
public class VizClipController {

    private final VizClipService vizClipService;
    private final ObjectMapper objectMapper;

    public record VersionsReqVO(String clipRoot) {
    }

    public record ProfilesReqVO(String clipRoot, String version) {
    }

    /** calibOverride：自定义标定（前端内联 JSON，标准结构或 hardware_config 结构），缺省读 clip 自带标定 */
    public record IndexReqVO(String clipRoot, String version, String profile, List<String> topics,
                             JsonNode calibOverride) {
    }

    public record MembersReqVO(String clipRoot, String version, List<MemberRef> refs, Boolean raw, Integer height) {
    }

    public record TopicsReqVO(String clipRoot, String version) {
    }

    public record SignTopicsReqVO(String clipRoot, String version, List<String> topicPaths) {
    }

    /** path：clipRoot 下相对路径（限定 viewer/ 前缀，如 viewer/camera_video/front_long_camera/video.mp4） */
    public record SignFileReqVO(String clipRoot, String path) {
    }

    public record TopicFramesReqVO(String clipRoot, String version, List<TopicRef> refs) {
    }

    @PostMapping("/versions")
    @Operation(summary = "列出 clip_standardization 下所有版本")
    public CommonResult<List<VersionInfo>> listVersions(@RequestBody VersionsReqVO reqVO) {
        return success(vizClipService.listVersions(reqVO == null ? null : reqVO.clipRoot()));
    }

    @PostMapping("/profiles")
    @Operation(summary = "列出某版本的对齐 profile（含 primary）")
    public CommonResult<ProfilesResult> listProfiles(@RequestBody ProfilesReqVO reqVO) {
        if (reqVO == null) {
            throw new ServiceException(400, "缺少 clipRoot/version 参数");
        }
        return success(vizClipService.listProfiles(reqVO.clipRoot(), reqVO.version()));
    }

    @PostMapping("/index")
    @Operation(summary = "完整数据集索引（标定 + 对齐帧 + 精确 member 句柄；topics 指定需收集的 topic 通道，缺省不收集）")
    public CommonResult<Object> getIndex(@RequestBody IndexReqVO reqVO) {
        if (reqVO == null) {
            throw new ServiceException(400, "缺少 clipRoot/version/profile 参数");
        }
        return success(vizClipService.getIndex(reqVO.clipRoot(), reqVO.version(), reqVO.profile(),
                reqVO.topics(), reqVO.calibOverride()));
    }

    @GetMapping("/member")
    @Operation(summary = "单个 TAR 成员字节（图片可选按 height 压 WebP；PCD 等非图片原样返回）")
    public ResponseEntity<byte[]> getMember(@RequestParam("clipRoot") String clipRoot,
                                            @RequestParam("version") String version,
                                            @RequestParam("tar") String tar,
                                            @RequestParam("frame") String frame,
                                            @RequestParam(value = "height", required = false) Integer height) {
        return binary(() -> {
            MemberBytes mb = vizClipService.getMember(clipRoot, version, tar, frame, height);
            return ResponseEntity.ok()
                    .contentType(MediaType.parseMediaType(mb.contentType()))
                    .cacheControl(CacheControl.maxAge(java.time.Duration.ofHours(1)).cachePublic())
                    .contentLength(mb.buf().length)
                    .body(mb.buf());
        });
    }

    @PostMapping("/members")
    @Operation(summary = "批量成员字节，按 BIMG 打包；默认压 150p WebP，raw=true 返回原图")
    public ResponseEntity<byte[]> postMembers(@RequestBody MembersReqVO reqVO) {
        if (reqVO == null) {
            throw new ServiceException(400, "缺少 clipRoot/version/refs 参数");
        }
        return binary(() -> {
            byte[] payload = vizClipService.getMembers(reqVO.clipRoot(), reqVO.version(),
                    reqVO.refs(), Boolean.TRUE.equals(reqVO.raw()), reqVO.height());
            return ResponseEntity.ok()
                    .contentType(MediaType.APPLICATION_OCTET_STREAM)
                    .cacheControl(CacheControl.noCache())
                    .contentLength(payload.length)
                    .body(payload);
        });
    }

    @PostMapping("/sign-members")
    @Operation(summary = "批量成员预签名（浏览器直连 BOS 寻址：只返回签名 URL + 字节区间，不经手字节流）")
    public CommonResult<SignedMembersVO> getSignedMembers(@RequestBody MembersReqVO reqVO) {
        if (reqVO == null) {
            throw new ServiceException(400, "缺少 clipRoot/version/refs 参数");
        }
        return success(vizClipService.getSignedMembers(reqVO.clipRoot(), reqVO.version(), reqVO.refs()));
    }

    @PostMapping("/topics")
    @Operation(summary = "列出 clip 所有 topic（快速标注画布资源面板 Topic Tab 用）")
    public CommonResult<List<TopicInfoVO>> listTopics(@RequestBody TopicsReqVO reqVO) {
        if (reqVO == null) {
            throw new ServiceException(400, "缺少 clipRoot/version 参数");
        }
        return success(vizClipService.listTopics(reqVO.clipRoot(), reqVO.version()));
    }

    @PostMapping("/sign-topics")
    @Operation(summary = "Topic parquet 预签名（浏览器直连 BOS：整文件签名 + 大小，不经手字节流）")
    public CommonResult<SignedTopicsVO> getSignedTopics(@RequestBody SignTopicsReqVO reqVO) {
        if (reqVO == null) {
            throw new ServiceException(400, "缺少 clipRoot/version/topicPaths 参数");
        }
        return success(vizClipService.getSignedTopics(reqVO.clipRoot(), reqVO.version(), reqVO.topicPaths()));
    }

    @PostMapping("/sign-file")
    @Operation(summary = "物理文件预签名（浏览器直连 BOS：viewer/ 下文件签名 URL，视频流式播放用，不经手字节流）")
    public CommonResult<SignedFileVO> getSignedFile(@RequestBody SignFileReqVO reqVO) {
        if (reqVO == null) {
            throw new ServiceException(400, "缺少 clipRoot/path 参数");
        }
        return success(vizClipService.getSignedFile(reqVO.clipRoot(), reqVO.path()));
    }

    @GetMapping("/topic-frame")
    @Operation(summary = "按 frameId 读取单帧 topic 的 payload_json（快速标注画布渲染用）")
    public CommonResult<TopicFrameVO> getTopicFrame(@RequestParam("clipRoot") String clipRoot,
                                                    @RequestParam("version") String version,
                                                    @RequestParam("topicPath") String topicPath,
                                                    @RequestParam("frameId") String frameId) {
        log.info("[topic-frame][入口] clipRoot={} version={} topicPath={} frameId={} frameIdLen={}",
                clipRoot, version, topicPath, frameId, frameId == null ? -1 : frameId.length());
        TopicFrameVO result = vizClipService.getTopicFrame(clipRoot, version, topicPath, frameId);
        log.info("[topic-frame][出口] topicPath={} frameId={} result={}",
                topicPath, frameId, result == null ? "null" : "payloadKeys=" + (result.payload() == null ? "null" : result.payload().fieldNames().toString()));
        return success(result);
    }

    @PostMapping("/topic-frames")
    @Operation(summary = "批量按 frameId 读取多路 topic 帧（严格同步播放用，一次请求拉取多路×多帧）")
    public CommonResult<TopicFramesVO> getTopicFrames(@RequestBody TopicFramesReqVO reqVO) {
        if (reqVO == null) {
            throw new ServiceException(400, "缺少 clipRoot/version/refs 参数");
        }
        return success(vizClipService.getTopicFrames(reqVO.clipRoot(), reqVO.version(), reqVO.refs()));
    }

    // ==================== 私有：二进制端点错误映射 ====================

    /**
     * 二进制端点的错误处理：前端依赖 resp.ok / HTTP 状态码识别失败，
     * 必须返回真实 HTTP 错误状态（不走 HTTP 200 + CommonResult 的全局异常处理）。
     */
    private ResponseEntity<byte[]> binary(Supplier<ResponseEntity<byte[]>> call) {
        try {
            return call.get();
        } catch (ServiceException e) {
            return errorResponse(e.getCode(), e.getMessage());
        } catch (Exception e) {
            log.error("[binary][成员读取失败]", e);
            return errorResponse(500, "成员读取失败: " + e.getMessage());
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

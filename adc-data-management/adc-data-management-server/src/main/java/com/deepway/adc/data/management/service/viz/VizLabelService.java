package com.deepway.adc.data.management.service.viz;

import com.deepway.adc.data.management.controller.admin.viz.vo.DatasetIndexVO;
import com.deepway.adc.data.management.controller.admin.viz.vo.SignedLabelMembersVO;
import com.deepway.adc.data.management.framework.viz.bos.VizBosIo;
import com.deepway.adc.data.management.service.viz.source.LocalClipSource;
import com.deepway.adc.data.management.service.viz.source.MemberBytes;
import com.deepway.adc.data.management.service.viz.tech.BimgPacker;
import com.deepway.adc.data.management.service.viz.tech.WebPCompressor;
import com.deepway.adc.data.management.util.BosUtil;
import com.deepway.adc.framework.common.exception.ServiceException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.stereotype.Service;
import org.springframework.web.client.RestClient;

import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.Executor;

/**
 * label 数据服务（raw 数据，非标准化 clip）
 *
 * <p>label 无版本 / profile，成员寻址为「bos:/ 路径直取」，与标准化 clips/* 并行：
 * POST /admin-api/data/viz/label/index → label 数据集索引（raw → DatasetIndex）</p>
 * <p>GET /admin-api/data/viz/label/member → 单个成员字节（?path=bos:/...&height=）</p>
 * <p>POST /admin-api/data/viz/label/members → 批量成员字节（BIMG 打包）</p>
 */
@Service
@Slf4j
@RequiredArgsConstructor
public class VizLabelService {

    /** 批量成员接口单次最大路径数 */
    private static final int MAX_MEMBER_PATHS = 50;

    /** label 签名允许的桶名前缀（接口 @PermitAll 无鉴权，白名单防越权签名） */
    private static final String LABEL_BUCKET_PREFIX = "adc-data-label-";

    /** label 签名允许的对象 key 前缀 */
    private static final String LABEL_KEY_PREFIX = "send_label_online/";

    private final VizBosIo bos;
    private final WebPCompressor webPCompressor;
    private final ObjectMapper objectMapper;
    private final BosUtil bosUtil;
    @Qualifier("vizSegmentExecutor")
    private final Executor segmentExecutor;

    private final RestClient restClient = RestClient.builder()
            .requestFactory(new SimpleClientHttpRequestFactory())
            .build();

    /** 读取完整数据集索引（raw → 标定 → DatasetIndex） */
    public DatasetIndexVO getIndex(String rawUrl) {
        if (rawUrl == null || rawUrl.trim().isEmpty()) {
            throw new ServiceException(400, "缺少 raw 参数");
        }
        JsonNode raw = fetchClipRaw(rawUrl.trim());
        JsonNode hwConfig = fetchHardwareConfig(raw);
        return LabelIndexBuilder.buildLabelIndex(raw, hwConfig);
    }

    /** 单个成员字节；height > 0 且为图片时压缩为 WebP */
    public MemberBytes getMember(String path, Integer height) {
        if (path == null || path.trim().isEmpty()) {
            throw new ServiceException(400, "缺少 path 查询参数");
        }
        String[] bk = VizBosIo.parseBosUri(path.trim());
        byte[] buf = bos.getObject(bk[0], bk[1]);
        String contentType = LocalClipSource.memberContentType(bk[1]);
        if (height != null && height > 0 && contentType.startsWith("image/")) {
            return new MemberBytes(
                    webPCompressor.compressToWebP(buf, height, WebPCompressor.DEFAULT_QUALITY), "image/webp");
        }
        return new MemberBytes(buf, contentType);
    }

    /** 批量成员字节 → BIMG 打包；raw=true 返回原始字节，否则按 height 压 WebP（默认 150p） */
    public byte[] getMembers(List<String> paths, boolean raw, Integer height) {
        if (paths == null || paths.isEmpty()) {
            throw new ServiceException(400, "paths 不能为空");
        }
        if (paths.size() > MAX_MEMBER_PATHS) {
            paths = paths.subList(0, MAX_MEMBER_PATHS);
        }
        List<String> items = new ArrayList<>();
        for (String p : paths) {
            if (p == null || p.trim().isEmpty()) {
                throw new ServiceException(400, "paths 每项需为 bos:/ 路径字符串");
            }
            items.add(p.trim());
        }

        List<CompletableFuture<MemberBytes>> futures = new ArrayList<>(items.size());
        for (String p : items) {
            futures.add(CompletableFuture.supplyAsync(() -> {
                try {
                    return getMember(p, null);
                } catch (Exception e) {
                    // 失败项保持 null，由上层按失败帧处理
                    return null;
                }
            }, segmentExecutor));
        }
        CompletableFuture.allOf(futures.toArray(new CompletableFuture[0])).join();
        List<MemberBytes> results = new ArrayList<>(items.size());
        for (CompletableFuture<MemberBytes> f : futures) {
            results.add(f.join());
        }

        List<byte[]> frames;
        if (raw) {
            frames = results.stream().map(mb -> mb == null ? null : mb.buf()).toList();
        } else {
            frames = webPCompressor.compressMembers(results, height);
        }
        return BimgPacker.pack(frames);
    }

    /**
     * 批量成员预签名（POST /label/sign-members）——浏览器直连 BOS 的寻址入口
     *
     * <p>纯签名计算，不经手字节流（2 万用户规模下严禁 Java 代理帧字节，防 OOM）。
     * label 成员为独立对象（非 tar 内偏移），签名 URL 供浏览器整对象 GET 直连拉取。
     *
     * <p>白名单（接口 @PermitAll 无鉴权，必须防越权签名）：
     * 桶名以 {@code adc-data-label-} 开头 且 对象 key 以 {@code send_label_online/} 开头；
     * 越权 / 格式非法的项返回 null（与请求同序，前端按失败帧处理，不回退代理接口）。
     */
    public SignedLabelMembersVO signMembers(List<String> paths) {
        if (paths == null || paths.isEmpty()) {
            throw new ServiceException(400, "paths 不能为空");
        }
        if (paths.size() > MAX_MEMBER_PATHS) {
            paths = paths.subList(0, MAX_MEMBER_PATHS);
        }
        int expireSeconds = bosUtil.getDefaultExpireSeconds();
        List<String> signedUrls = new ArrayList<>(paths.size());
        for (String p : paths) {
            signedUrls.add(signLabelMember(p, expireSeconds));
        }
        return new SignedLabelMembersVO(expireSeconds, signedUrls);
    }

    /** 签名单个 label 成员；格式非法 / 越权白名单返回 null */
    private String signLabelMember(String path, int expireSeconds) {
        if (path == null || path.trim().isEmpty()) {
            return null;
        }
        String[] bk;
        try {
            bk = VizBosIo.parseBosUri(path.trim());
        } catch (IllegalArgumentException e) {
            return null;
        }
        if (!bk[0].startsWith(LABEL_BUCKET_PREFIX) || !bk[1].startsWith(LABEL_KEY_PREFIX)) {
            log.warn("[signLabelMember][path={} 越权白名单，拒绝签名]", path);
            return null;
        }
        String signed = bosUtil.generatePresignedDownloadUrl(path.trim(), expireSeconds);
        // BosClient 未初始化时工具类兜底返回原路径，对浏览器直连不可用，按失败处理
        if (signed == null || signed.startsWith("bos://") || signed.startsWith("bos:/")) {
            log.warn("[signLabelMember][path={} 签名失败（BosClient 未初始化或路径异常）]", path);
            return null;
        }
        return signed;
    }

    // ==================== 私有 ====================

    /** 直接 GET raw URL（预签名），返回 clip_raw_data.json 对象 */
    private JsonNode fetchClipRaw(String rawUrl) {
        if (!rawUrl.startsWith("http://") && !rawUrl.startsWith("https://")) {
            throw new ServiceException(400, "raw 必须是 http(s) 地址");
        }
        try {
            JsonNode body = restClient.get().uri(rawUrl).retrieve().body(JsonNode.class);
            if (body == null) {
                throw new ServiceException(400, "clip_raw_data.json 拉取失败，请检查 raw 地址/签名是否有效");
            }
            return body;
        } catch (org.springframework.web.client.HttpStatusCodeException e) {
            throw new ServiceException(400, String.format(
                    "clip_raw_data.json 拉取失败 (HTTP %d)，请检查 raw 地址/签名是否有效",
                    e.getStatusCode().value()));
        } catch (Exception e) {
            throw new ServiceException(400, "clip_raw_data.json 拉取失败: " + e.getMessage());
        }
    }

    /** 由 calibration 字段（bos:/ 路径）走 AK/SK 拉取 hardware_config.json */
    private JsonNode fetchHardwareConfig(JsonNode raw) {
        String calibPath = raw.path("calibration").asText("");
        if (calibPath.isEmpty()) {
            throw new ServiceException(500, "clip_raw_data.json 缺少 calibration 字段");
        }
        String[] bk = VizBosIo.parseBosUri(calibPath);
        byte[] bytes;
        try {
            bytes = bos.getObject(bk[0], bk[1]);
        } catch (ServiceException e) {
            throw new ServiceException(500, String.format("hardware_config.json 读取失败 (HTTP %d)", e.getCode()));
        }
        try {
            return new com.fasterxml.jackson.databind.ObjectMapper().readTree(bytes);
        } catch (Exception e) {
            throw new ServiceException(500, "hardware_config.json 解析失败: " + e.getMessage());
        }
    }
}

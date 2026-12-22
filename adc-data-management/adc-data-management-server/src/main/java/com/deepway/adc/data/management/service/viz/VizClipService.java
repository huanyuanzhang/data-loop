package com.deepway.adc.data.management.service.viz;

import com.deepway.adc.data.management.controller.admin.viz.vo.DatasetIndexVO;
import com.deepway.adc.data.management.controller.admin.viz.vo.SignedFileVO;
import com.deepway.adc.data.management.controller.admin.viz.vo.SignedMembersVO;
import com.deepway.adc.data.management.controller.admin.viz.vo.SignedTopicsVO;
import com.deepway.adc.data.management.controller.admin.viz.vo.TopicFrameVO;
import com.deepway.adc.data.management.controller.admin.viz.vo.TopicFramesVO;
import com.deepway.adc.data.management.controller.admin.viz.vo.TopicInfoVO;
import com.deepway.adc.data.management.service.viz.source.BosClipSource;
import com.deepway.adc.data.management.service.viz.source.ClipSource;
import com.deepway.adc.data.management.service.viz.source.ClipSourceFactory;
import com.deepway.adc.data.management.service.viz.source.MemberBytes;
import com.deepway.adc.data.management.service.viz.source.MemberLocation;
import com.deepway.adc.data.management.service.viz.source.MemberRef;
import com.deepway.adc.data.management.service.viz.source.ProfilesResult;
import com.deepway.adc.data.management.service.viz.source.TopicLocation;
import com.deepway.adc.data.management.service.viz.source.TopicRef;
import com.deepway.adc.data.management.service.viz.source.VersionInfo;
import com.deepway.adc.data.management.service.viz.tech.BimgPacker;
import com.deepway.adc.data.management.service.viz.tech.WebPCompressor;
import com.deepway.adc.data.management.util.BosUtil;
import com.deepway.adc.data.management.util.StoragePathUtil;
import com.deepway.adc.framework.common.exception.ServiceException;
import com.fasterxml.jackson.databind.JsonNode;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * Clip v2 数据服务
 *
 * <p>POST /admin-api/data/viz/clips/versions → 列出 clip_standardization 下所有版本</p>
 * <p>POST /admin-api/data/viz/clips/profiles → 列出某版本的对齐 profile（含 primary）</p>
 * <p>POST /admin-api/data/viz/clips/index → 完整数据集索引（标定 + 对齐帧 + 精确 member 句柄；
 * topics 指定需收集的 topic 通道，如快速标注场景 profile=label_10hz + topics=[perception/em/obstacles, ...]）</p>
 * <p>GET /admin-api/data/viz/clips/member → 单个 TAR 成员字节（?clipRoot&version&tar&frame[&height]）</p>
 * <p>POST /admin-api/data/viz/clips/members → 批量成员字节（BIMG 打包；raw=true 原图，否则按 height 压 WebP，默认 150p）</p>
 * <p>POST /admin-api/data/viz/clips/topics → 列出 clip 所有 topic（快速标注画布资源面板 Topic Tab 用）</p>
 * <p>GET /admin-api/data/viz/clips/topic-frame → 按 frameId 读取单帧 topic 的 payload_json（快速标注画布渲染用）</p>
 */
@Service
@RequiredArgsConstructor
public class VizClipService {

    /** 批量成员接口单次最大帧数（支持多路相机同帧批量：9 路 × 7 帧 = 63 帧） */
    private static final int MAX_MEMBER_REFS = 200;

    /** 批量 topic 接口单次最大帧数（多路 × 多帧，如 4 路 × 50 帧 = 200，上限放宽到 512 预留余量） */
    private static final int MAX_TOPIC_REFS = 512;

    private final ClipSourceFactory clipSourceFactory;
    private final WebPCompressor webPCompressor;
    private final BosClipSource bosClipSource;
    private final BosUtil bosUtil;

    /** 列出版本：latest 置顶，其余按名称倒序（与 Node 版排序一致） */
    public List<VersionInfo> listVersions(String clipRoot) {
        requireText(clipRoot, "clipRoot");
        ClipSource source = clipSourceFactory.create(clipRoot);
        List<VersionInfo> versions = new ArrayList<>(source.listVersions(clipRoot));
        versions.sort((a, b) -> {
            if (a.isLatest() != b.isLatest()) {
                return a.isLatest() ? -1 : 1;
            }
            return b.name().compareTo(a.name());
        });
        return versions;
    }

    public ProfilesResult listProfiles(String clipRoot, String version) {
        requireText(clipRoot, "clipRoot");
        requireText(version, "version");
        return clipSourceFactory.create(clipRoot).listProfiles(clipRoot, version);
    }

    /**
     * 完整数据集索引：topics 入参指定需在 frames[].topics 里携带句柄的 topic 通道
     * （如快速标注场景的 perception/em/*），缺省不收集；不存在的 topic 安全忽略
     *
     * @param calibOverride 自定义标定（前端内联 JSON，标准结构或 hardware_config 结构），
     *                      null = 读 clip 自带标定；格式错误抛 400；加载成功时 calibWarnings
     *                      首条固定为加载成功提示，其后为通道缺失/字段不全告警
     */
    public DatasetIndexVO getIndex(String clipRoot, String version, String profile, List<String> topics,
                                   JsonNode calibOverride) {
        requireText(clipRoot, "clipRoot");
        requireText(version, "version");
        requireText(profile, "profile");
        CalibOverride.Normalized normalized = CalibOverride.normalize(calibOverride);
        DatasetIndexVO vo = clipSourceFactory.create(clipRoot)
                .readIndex(clipRoot, version, profile, topics, normalized == null ? null : normalized.node());
        if (normalized == null) {
            return vo;
        }
        // 首条固定为加载成功提示（前端绿色 toast），其后为通道告警（前端中性色 toast）
        List<String> warnings = new ArrayList<>();
        warnings.add("自定义标定文件已加载");
        warnings.addAll(CalibOverride.warningsFor(normalized.node(), vo));
        return new DatasetIndexVO(vo.dataset(), vo.frameCount(), vo.cameras(), vo.lidars(), vo.frames(),
                vo.clipRoot(), warnings);
    }

    /** 单成员字节；height > 0 且为图片时压缩为 WebP，PCD 等非图片原样返回 */
    public MemberBytes getMember(String clipRoot, String version, String tar, String frame, Integer height) {
        requireText(clipRoot, "clipRoot");
        requireText(version, "version");
        requireText(tar, "tar");
        requireText(frame, "frame");
        MemberBytes mb = clipSourceFactory.create(clipRoot)
                .readMemberBytes(clipRoot, version, tar, frame);
        if (height != null && height > 0 && mb.contentType().startsWith("image/")) {
            byte[] webp = webPCompressor.compressToWebP(mb.buf(), height, WebPCompressor.DEFAULT_QUALITY);
            return new MemberBytes(webp, "image/webp");
        }
        return mb;
    }

    /** 批量成员字节 → BIMG 打包；raw=true 返回原始字节，否则按 height 压 WebP（默认 150p） */
    public byte[] getMembers(String clipRoot, String version, List<MemberRef> refs, boolean raw, Integer height) {
        requireText(clipRoot, "clipRoot");
        requireText(version, "version");
        if (refs == null || refs.isEmpty()) {
            throw new ServiceException(400, "refs 不能为空");
        }
        if (refs.size() > MAX_MEMBER_REFS) {
            throw new ServiceException(400, "refs 数量超出上限 " + MAX_MEMBER_REFS + "（当前 " + refs.size() + "），请减少单次请求帧数");
        }
        for (MemberRef ref : refs) {
            if (ref == null || ref.tar() == null || ref.frame() == null) {
                throw new ServiceException(400, "refs 每项需包含 tar 与 frame 字符串");
            }
        }

        List<MemberBytes> results = clipSourceFactory.create(clipRoot).readMembers(clipRoot, version, refs);

        List<byte[]> frames;
        if (raw) {
            frames = results.stream().map(mb -> mb == null ? null : mb.buf()).toList();
        } else {
            frames = webPCompressor.compressMembers(results, height);
        }
        return BimgPacker.pack(frames);
    }

    /**
     * 批量成员预签名（POST /clips/sign-members）——浏览器直连 BOS 的寻址入口
     *
     * <p>只做寻址（查 index.parquet 偏移）+ 生成预签名 URL，不经手字节流。
     * 同一 tar 只签一次（预签名不覆盖 Range 头，浏览器可用同一签名发任意
     * Range GET）。本地数据源不支持直连签名，抛 400 让前端走旧接口降级。</p>
     */
    public SignedMembersVO getSignedMembers(String clipRoot, String version, List<MemberRef> refs) {
        requireText(clipRoot, "clipRoot");
        requireText(version, "version");
        if (refs == null || refs.isEmpty()) {
            throw new ServiceException(400, "refs 不能为空");
        }
        if (refs.size() > MAX_MEMBER_REFS) {
            throw new ServiceException(400, "refs 数量超出上限 " + MAX_MEMBER_REFS + "（当前 " + refs.size() + "），请减少单次请求帧数");
        }
        if (!ClipSourceFactory.isBosPath(clipRoot)) {
            throw new ServiceException(400, "本地数据源不支持预签名直连，请走 /members 接口");
        }

        List<MemberLocation> locations = bosClipSource.resolveMemberLocations(clipRoot, version, refs);
        int expireSeconds = bosUtil.getDefaultExpireSeconds();

        // 按 tarKey 去重签名（同一 tar 的多个成员共享签名）
        Map<String, String> signedUrls = new HashMap<>();
        List<SignedMembersVO.SignedMemberItemVO> items = new ArrayList<>(locations.size());
        for (MemberLocation loc : locations) {
            if (loc == null) {
                items.add(null);
                continue;
            }
            String signedUrl = signedUrls.computeIfAbsent(loc.tarKey(),
                    k -> bosUtil.generatePresignedDownloadUrl(StoragePathUtil.buildUri("bos", loc.bucket(), loc.tarKey()), expireSeconds));
            items.add(new SignedMembersVO.SignedMemberItemVO(
                    loc.tarKey(), signedUrl, loc.start(), loc.start() + loc.size() - 1));
        }
        return new SignedMembersVO(expireSeconds, items);
    }

    /**
     * Topic parquet 预签名（POST /clips/sign-topics）——topic 数据浏览器直连入口
     *
     * <p>每路 topic 返回 data.parquet 整文件的预签名 URL + 文件大小，
     * 浏览器整文件下载后本地解析做最近邻帧对齐，Java 不经手字节流。
     * 本地数据源不支持直连签名，抛 400 让前端走旧接口降级。</p>
     */
    public SignedTopicsVO getSignedTopics(String clipRoot, String version, List<String> topicPaths) {
        requireText(clipRoot, "clipRoot");
        requireText(version, "version");
        if (topicPaths == null || topicPaths.isEmpty()) {
            throw new ServiceException(400, "topicPaths 不能为空");
        }
        if (topicPaths.size() > MAX_TOPIC_REFS) {
            throw new ServiceException(400, "topicPaths 数量超出上限 " + MAX_TOPIC_REFS);
        }
        if (!ClipSourceFactory.isBosPath(clipRoot)) {
            throw new ServiceException(400, "本地数据源不支持预签名直连，请走 /topic-frames 接口");
        }

        List<TopicLocation> locations = bosClipSource.resolveTopicLocations(clipRoot, version, topicPaths);
        int expireSeconds = bosUtil.getDefaultExpireSeconds();

        List<SignedTopicsVO.SignedTopicItemVO> items = new ArrayList<>(locations.size());
        for (int i = 0; i < locations.size(); i++) {
            TopicLocation loc = locations.get(i);
            if (loc == null) {
                items.add(null);
                continue;
            }
            String signedUrl = bosUtil.generatePresignedDownloadUrl(
                    StoragePathUtil.buildUri("bos", loc.bucket(), loc.parquetKey()), expireSeconds);
            items.add(new SignedTopicsVO.SignedTopicItemVO(topicPaths.get(i), signedUrl, loc.size()));
        }
        return new SignedTopicsVO(expireSeconds, items);
    }

    /**
     * 物理文件预签名（POST /clips/sign-file）——viewer/ 下任意物理文件的浏览器直连入口
     *
     * <p>主画面视频（viewer/camera_video/&lt;cam&gt;/video.mp4）用：返回预签名 URL，
     * 浏览器直接交给 &lt;video src&gt;，BOS 原生 Range 支持流式播放与快速 seek，
     * Java 不经手字节流。path 限定 viewer/ 前缀 + 防穿越校验；
     * 本地数据源不支持直连签名，抛 400 让前端走 /file 接口降级。</p>
     */
    public SignedFileVO getSignedFile(String clipRoot, String path) {
        requireText(clipRoot, "clipRoot");
        requireText(path, "path");
        if (!ClipSourceFactory.isBosPath(clipRoot)) {
            throw new ServiceException(400, "本地数据源不支持预签名直连，请走 /file 接口");
        }
        String rel = path.trim();
        if (!rel.startsWith("viewer/") || rel.contains("..") || rel.contains("\\") || rel.contains("//")) {
            throw new ServiceException(400, "path 必须为 viewer/ 下的相对路径");
        }
        String fullPath = StoragePathUtil.join(clipRoot.trim(), rel);
        int expireSeconds = bosUtil.getDefaultExpireSeconds();
        String url = bosUtil.generatePresignedDownloadUrl(fullPath, expireSeconds);
        return new SignedFileVO(expireSeconds, url);
    }

    private static void requireText(String value, String name) {
        if (value == null || value.trim().isEmpty()) {
            throw new ServiceException(400, "缺少 " + name + " 参数");
        }
    }

    /** 列出 clip 所有 topic（parsed/topics/ 下含 data.parquet 的叶子目录） */
    public List<TopicInfoVO> listTopics(String clipRoot, String version) {
        requireText(clipRoot, "clipRoot");
        requireText(version, "version");
        return clipSourceFactory.create(clipRoot).listTopics(clipRoot, version);
    }

    /**
     * 按 frameId 读取单帧 topic 的 payload_json
     *
     * <p>从 parsed/topics/{topicPath}/data.parquet 按 frame_id 列精确匹配；
     * 找不到时取最近邻行。topic 不存在或 parquet 为空返回 null。
     */
    public TopicFrameVO getTopicFrame(String clipRoot, String version, String topicPath, String frameId) {
        requireText(clipRoot, "clipRoot");
        requireText(version, "version");
        requireText(topicPath, "topicPath");
        requireText(frameId, "frameId");
        return clipSourceFactory.create(clipRoot).readTopicFrame(clipRoot, version, topicPath, frameId);
    }

    /**
     * 批量读取 topic 帧（POST /clips/topic-frames）
     *
     * <p>一次请求读取多路 topic × 多帧，把 topic 请求次数从 O(帧数×路数) 降到 O(1)，
     * 解决 strict-wait 下 topic 单条请求成为播放瓶颈的问题。每个 ref 直接复用
     * {@link #getTopicFrame} 的 Caffeine + 最近邻缓存逻辑，返回帧与请求同序，
     * 未命中的 ref 对应 frame 为 null（前端据此标记缺失帧）。
     */
    public TopicFramesVO getTopicFrames(String clipRoot, String version, List<TopicRef> refs) {
        requireText(clipRoot, "clipRoot");
        requireText(version, "version");
        if (refs == null || refs.isEmpty()) {
            throw new ServiceException(400, "refs 不能为空");
        }
        if (refs.size() > MAX_TOPIC_REFS) {
            throw new ServiceException(400, "refs 数量超出上限 " + MAX_TOPIC_REFS + "（当前 " + refs.size() + "），请减少单次请求帧数");
        }
        ClipSource source = clipSourceFactory.create(clipRoot);
        List<TopicFramesVO.TopicFrameItemVO> items = new ArrayList<>(refs.size());
        for (TopicRef ref : refs) {
            if (ref == null || ref.topicPath() == null || ref.topicPath().trim().isEmpty()
                    || ref.frameId() == null || ref.frameId().trim().isEmpty()) {
                throw new ServiceException(400, "refs 每项需包含 topicPath 与 frameId 字符串");
            }
            TopicFrameVO frame = source.readTopicFrame(clipRoot, version, ref.topicPath(), ref.frameId());
            items.add(new TopicFramesVO.TopicFrameItemVO(ref.topicPath(), frame));
        }
        return new TopicFramesVO(items);
    }
}

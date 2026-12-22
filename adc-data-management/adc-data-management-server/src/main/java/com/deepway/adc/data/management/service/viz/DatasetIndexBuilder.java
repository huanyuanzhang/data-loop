package com.deepway.adc.data.management.service.viz;

import com.deepway.adc.data.management.controller.admin.viz.vo.DatasetIndexVO;
import com.deepway.adc.data.management.service.viz.source.ProfilesResult;
import com.deepway.adc.framework.common.exception.ServiceException;
import com.fasterxml.jackson.databind.JsonNode;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 数据集索引构建（本地与 BOS 共用的纯逻辑）
 *
 * <p>将"authoritative 元数据"（manifest / calib / aligned index / profile）转换为
 * cloud_viewer 前端的 DatasetIndex。两种数据源只负责"如何把某相对路径的 JSON 读出来"，
 * 其余构建逻辑完全一致。</p>
 */
public final class DatasetIndexBuilder {

    /** 读取 version 目录下某相对路径 JSON 的能力（本地 / BOS 各自注入），失败返回 null */
    @FunctionalInterface
    public interface JsonReader {
        JsonNode read(String relPath);
    }

    private DatasetIndexBuilder() {
    }

    /** 从 main_sensor_topic 提取通道名，如 //data_interface/sensor/front_long_lidar/pointcloud → front_long_lidar */
    static String channelFromTopic(String topic) {
        String[] parts = topic.split("/");
        for (int i = 0; i < parts.length; i++) {
            if ("sensor".equals(parts[i]) && i + 1 < parts.length) {
                return parts[i + 1];
            }
        }
        return topic;
    }

    /** 从 clip_manifest.json 提取 profile 列表与 primary */
    public static ProfilesResult profilesFromManifest(JsonNode manifest) {
        JsonNode alignmentProfiles = manifest == null ? null : manifest.path("alignment_profiles");
        String primary = manifest == null ? "" : manifest.path("primary_alignment_profile").asText("");

        List<ProfilesResult.ProfileInfo> profiles = new ArrayList<>();
        if (alignmentProfiles != null && alignmentProfiles.isObject()) {
            alignmentProfiles.fields().forEachRemaining(entry -> {
                JsonNode p = entry.getValue();
                profiles.add(new ProfilesResult.ProfileInfo(
                        entry.getKey(),
                        p.path("frame_count").asLong(0),
                        channelFromTopic(p.path("main_sensor_topic").asText(""))));
            });
        }
        return new ProfilesResult(profiles, primary);
    }

    /**
     * 构建完整数据集索引
     *
     * @param readJson      读取 version 目录下相对路径 JSON（不存在/失败返回 null）
     * @param version       版本目录名（用于 fallback clipNo）
     * @param profile       对齐 profile 名称
     * @param topicChannels 需要在 frames[].topics 里携带句柄的 topic 通道白名单（null = 不收集）
     * @param overrideCalib 自定义标定（标准结构，已由 {@link CalibOverride} 归一化），null = 读 clip 自带标定
     */
    public static DatasetIndexVO buildClipIndex(JsonReader readJson, String version, String profile,
                                                boolean hasViewer, List<String> topicChannels,
                                                JsonNode overrideCalib) {
        JsonNode manifest = readJson.read("clip_manifest.json");
        JsonNode alignmentProfiles = manifest == null ? null : manifest.path("alignment_profiles");

        // profile 目录：优先 manifest 声明的 relative_path；否则在 aligned/ 与 artifacts/aligned/ 下探测
        String declaredPath = alignmentProfiles == null ? ""
                : alignmentProfiles.path(profile).path("relative_path").asText("");
        List<String> baseCandidates = declaredPath.isEmpty()
                ? List.of("aligned/" + profile, "artifacts/aligned/" + profile)
                : List.of(declaredPath);

        // 探测第一个存在 index.json 的对齐目录（aligned 与 artifacts/aligned 兜底）
        String profileRelPath = null;
        JsonNode alignedIndex = null;
        for (String base : baseCandidates) {
            JsonNode idx = readJson.read(base + "/index.json");
            if (idx != null && !idx.isMissingNode() && idx.isObject()) {
                profileRelPath = base;
                alignedIndex = idx;
                break;
            }
        }
        if (alignedIndex == null) {
            throw new ServiceException(404, "对齐帧索引 (" + String.join(" 或 ", baseCandidates) + ")");
        }

        // 自定义标定优先；缺省读 clip 自带标定（calibration/calib.json，兜底 calib/calib.json）
        JsonNode calib = overrideCalib;
        if (calib == null) {
            calib = readJson.read("calibration/calib.json");
            if (calib == null) {
                calib = readJson.read("calib/calib.json");
            }
        }
        JsonNode profileJson = readJson.read(profileRelPath + "/profile.json");
        if (profileJson == null) {
            throw new ServiceException(404, "对齐 profile (" + profileRelPath + "/profile.json)");
        }

        List<JsonNode> rawFrames = asList(alignedIndex.path("frames"));
        JsonNode channelsMeta = profileJson.path("channels");
        final JsonNode calibFinal = calib;

        String clipNo = manifest == null ? version : manifest.path("clip_no").asText(version);

        // 1. 从 profile.json 的 channels 权威确定相机 / lidar 列表
        List<DatasetIndexVO.CameraInfoVO> cameras = new ArrayList<>();
        List<DatasetIndexVO.LidarInfoVO> lidars = new ArrayList<>();
        Map<String, String> channelToCameraId = new LinkedHashMap<>();
        Map<String, String> channelToLidarId = new LinkedHashMap<>();
        if (channelsMeta.isObject()) {
            channelsMeta.fields().forEachRemaining(entry -> {
                String channelName = entry.getKey();
                String sensorKind = entry.getValue().path("sensor_kind").asText("");
                if ("camera".equals(sensorKind)) {
                    DatasetIndexVO.CameraInfoVO info = buildCameraInfo(channelName, calibFinal);
                    cameras.add(info);
                    channelToCameraId.put(channelName, info.id());
                } else if ("lidar".equals(sensorKind)) {
                    DatasetIndexVO.LidarInfoVO info = buildLidarInfo(channelName, calibFinal);
                    lidars.add(info);
                    channelToLidarId.put(channelName, info.id());
                }
                // topic（json）暂不处理（仅相机 + 点云）
            });
        }

        // 2. 转换所有帧
        List<DatasetIndexVO.FrameVO> frames = new ArrayList<>(rawFrames.size());
        for (int index = 0; index < rawFrames.size(); index++) {
            JsonNode rf = rawFrames.get(index);
            Map<String, String> images = new LinkedHashMap<>();
            Map<String, String> pointClouds = new LinkedHashMap<>();
            Map<String, String> topics = topicChannels == null ? null : new LinkedHashMap<>();

            JsonNode channels = rf.path("channels");
            if (channels.isObject()) {
                channels.fields().forEachRemaining(entry -> {
                    String channelName = entry.getKey();
                    JsonNode ch = entry.getValue();
                    String frameId = ch.path("frame_id").asText("");
                    String path = ch.path("path").asText("");
                    if (frameId.isEmpty()) {
                        return;
                    }
                    // 快速标注 topic 通道（如 perception/em/obstacles）：成员为 data.parquet 而非 TAR，
                    // 句柄同样为「path#frameId」，该帧未对齐时通道为 null（frameId 为空）自然跳过
                    if (topics != null && topicChannels.contains(channelName)) {
                        if (!path.isEmpty()) {
                            topics.put(channelName, path + "#" + frameId);
                        }
                        return;
                    }
                    if (!path.endsWith(".tar")) {
                        return;
                    }
                    // 显式 member 句柄：tarRelPath#frameId（扩展名由 readMemberBytes 在 index.parquet 里精确解析）
                    if (channelToCameraId.containsKey(channelName)) {
                        // 存在 viewer 时，相机图片改从 viewer 目录读取；点云/主题仍走 clip_standardization
                        String cameraRef = (hasViewer ? ViewerLayout.cameraTarPath(channelName) : path) + "#" + frameId;
                        images.put(channelToCameraId.get(channelName), cameraRef);
                    } else if (channelToLidarId.containsKey(channelName)) {
                        pointClouds.put(channelToLidarId.get(channelName), path + "#" + frameId);
                    }
                });
            }

            // timestamp 输出原始纳秒数字字符串（与 parsed/topics/{topic}/data.parquet 的 frame_id 列格式一致）
            // 前端 AnnotationCanvas 把此值作为 frameId 回传给 /clips/topic-frame 接口
            // 后端 TopicFrameCache.getPayload 用 Long.parseLong 解析后做 TreeMap 最近邻查询
            // 此前曾格式化为 "yyyy-MM-dd HH:mm:ss.SSS" 时间字符串，导致 Long.parseLong 失败返回 null
            // UI 显示需要时间字符串的组件（FrameControl / TimelineBar）由前端自行格式化
            JsonNode ts = rf.path("effective_timestamp_ns");
            String timestamp = ts.canConvertToLong()
                    ? String.valueOf(ts.asLong())
                    : String.valueOf(index);

            frames.add(new DatasetIndexVO.FrameVO(index, timestamp, images, pointClouds, true, topics));
        }

        return new DatasetIndexVO(clipNo, frames.size(), cameras, lidars, frames, null, null);
    }

    private static DatasetIndexVO.CameraInfoVO buildCameraInfo(String channelName, JsonNode calib) {
        String id = SensorRegistry.sensorNameToId(channelName);
        JsonNode intrinsics = calib == null ? null
                : calib.path("camera").path("intrinsics").path(channelName);
        JsonNode extrinsics = calib == null ? null
                : calib.path("camera").path("extrinsics").path(channelName);

        List<Double> distortion = new ArrayList<>();
        JsonNode distNode = intrinsics == null ? null : intrinsics.path("distortion");
        if (distNode != null && distNode.isArray()) {
            distNode.forEach(d -> distortion.add(d.asDouble(0)));
        }

        return new DatasetIndexVO.CameraInfoVO(
                id,
                SensorRegistry.CAMERA_NAME_MAP.getOrDefault(id, id),
                channelName,
                channelName,
                SensorRegistry.inferGroup(channelName),
                intrinsics == null ? 0 : intrinsics.path("image_width").asLong(0),
                intrinsics == null ? 0 : intrinsics.path("image_height").asLong(0),
                intrinsics == null ? 0 : intrinsics.path("fx").asDouble(0),
                intrinsics == null ? 0 : intrinsics.path("fy").asDouble(0),
                intrinsics == null ? 0 : intrinsics.path("cx").asDouble(0),
                intrinsics == null ? 0 : intrinsics.path("cy").asDouble(0),
                intrinsics == null || intrinsics.path("camera_model").asText("").isEmpty()
                        ? "PINHOLE" : intrinsics.path("camera_model").asText(),
                distortion,
                rotation(extrinsics),
                translation(extrinsics));
    }

    private static DatasetIndexVO.LidarInfoVO buildLidarInfo(String channelName, JsonNode calib) {
        String id = SensorRegistry.sensorNameToId(channelName);
        JsonNode lidarExtrinsics = calib == null ? null
                : calib.path("lidar").path("extrinsics").path(channelName);

        return new DatasetIndexVO.LidarInfoVO(
                id,
                SensorRegistry.LIDAR_NAME_MAP.getOrDefault(id, id),
                channelName,
                channelName,
                rotation(lidarExtrinsics),
                translation(lidarExtrinsics));
    }

    private static DatasetIndexVO.RotationVO rotation(JsonNode extrinsics) {
        return new DatasetIndexVO.RotationVO(
                extrinsics == null ? 0 : extrinsics.path("yaw").asDouble(0),
                extrinsics == null ? 0 : extrinsics.path("pitch").asDouble(0),
                extrinsics == null ? 0 : extrinsics.path("roll").asDouble(0));
    }

    private static DatasetIndexVO.TranslationVO translation(JsonNode extrinsics) {
        return new DatasetIndexVO.TranslationVO(
                extrinsics == null ? 0 : extrinsics.path("x").asDouble(0),
                extrinsics == null ? 0 : extrinsics.path("y").asDouble(0),
                extrinsics == null ? 0 : extrinsics.path("z").asDouble(0));
    }

    private static List<JsonNode> asList(JsonNode array) {
        List<JsonNode> list = new ArrayList<>();
        if (array != null && array.isArray()) {
            array.forEach(list::add);
        }
        return list;
    }
}

package com.deepway.adc.data.management.service.viz;

import com.deepway.adc.data.management.controller.admin.viz.vo.DatasetIndexVO;
import com.fasterxml.jackson.databind.JsonNode;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * label 数据源 → DatasetIndex（纯逻辑，与 buildClipIndex 并列）
 *
 * <p>label 结构与标准化 clip 完全不同：无版本 / profile / index.parquet / payload.tar；
 * clip_raw_data.json 的 frames 为「传感器名 → bos:/ 路径」的扁平结构；
 * 标定来自 hardware_config.json 的 camParam / lidarParam 扁平数组。
 * 本模块只做「两个 JSON 对象 → DatasetIndex」的映射，不含任何 I/O。</p>
 */
public final class LabelIndexBuilder {

    /** 帧内的元信息保留字段（非传感器通道） */
    private static final Set<String> FRAME_META_KEYS = Set.of("frame_index", "timestamp", "complete");

    private LabelIndexBuilder() {
    }

    /**
     * 构建 label 数据集的 DatasetIndex
     *
     * @param raw      clip_raw_data.json 已解析对象
     * @param hwConfig hardware_config.json 已解析对象
     */
    public static DatasetIndexVO buildLabelIndex(JsonNode raw, JsonNode hwConfig) {
        List<JsonNode> camParams = asList(hwConfig == null ? null : hwConfig.path("camParam"));
        List<JsonNode> lidarParams = asList(hwConfig == null ? null : hwConfig.path("lidarParam"));
        List<JsonNode> rawFrames = asList(raw == null ? null : raw.path("frames"));

        // 帧里实际采集的传感器名（以首帧为准，clip 内各帧传感器集合一致）
        Set<String> collectedNames = new LinkedHashSet<>();
        if (!rawFrames.isEmpty()) {
            rawFrames.get(0).fieldNames().forEachRemaining(name -> {
                if (!FRAME_META_KEYS.contains(name)) {
                    collectedNames.add(name);
                }
            });
        }

        // 相机 / 雷达：按标定数组顺序，仅纳入帧里实际采集的那些
        List<DatasetIndexVO.CameraInfoVO> cameras = new ArrayList<>();
        List<DatasetIndexVO.LidarInfoVO> lidars = new ArrayList<>();
        Map<String, String> camIdByName = new LinkedHashMap<>();
        Map<String, String> lidarIdByName = new LinkedHashMap<>();
        for (JsonNode p : camParams) {
            String name = p.path("name").asText("");
            if (name.endsWith("_camera") && collectedNames.contains(name)) {
                DatasetIndexVO.CameraInfoVO info = buildLabelCameraInfo(name, p);
                cameras.add(info);
                camIdByName.put(name, info.id());
            }
        }
        for (JsonNode p : lidarParams) {
            String name = p.path("name").asText("");
            // 判定是否为「对齐」lidar（排除 *_real 原始点云）
            if (name.endsWith("_lidar") && !name.endsWith("_real") && collectedNames.contains(name)) {
                DatasetIndexVO.LidarInfoVO info = buildLabelLidarInfo(name, p);
                lidars.add(info);
                lidarIdByName.put(name, info.id());
            }
        }

        List<DatasetIndexVO.FrameVO> frames = new ArrayList<>(rawFrames.size());
        for (int i = 0; i < rawFrames.size(); i++) {
            JsonNode rf = rawFrames.get(i);
            Map<String, String> images = new LinkedHashMap<>();
            Map<String, String> pointClouds = new LinkedHashMap<>();

            rf.fields().forEachRemaining(entry -> {
                String name = entry.getKey();
                if (FRAME_META_KEYS.contains(name)) {
                    return;
                }
                String ref = entry.getValue().asText("");
                if (ref.isEmpty()) {
                    return;
                }
                if (camIdByName.containsKey(name)) {
                    images.put(camIdByName.get(name), ref);
                } else if (lidarIdByName.containsKey(name)) {
                    pointClouds.put(lidarIdByName.get(name), ref);
                }
            });

            // timestamp 输出纳秒数字字符串（与 DatasetIndexBuilder 保持一致）
            // sec * 1_000_000_000 + nanosec = 纳秒，与 parquet frame_id 列格式一致
            JsonNode ts = rf.path("timestamp");
            long epochNanos = ts.path("sec").asLong(0) * 1_000_000_000L + ts.path("nanosec").asLong(0);
            String timestamp = String.valueOf(epochNanos);

            frames.add(new DatasetIndexVO.FrameVO(
                    rf.path("frame_index").asInt(i),
                    timestamp,
                    images,
                    pointClouds,
                    !"false".equals(rf.path("complete").asText("true")),
                    null));
        }

        String fallbackName = raw == null ? "label-clip"
                : raw.path("business_info").path("project_code").asText("label-clip");
        String clipAddr = raw == null ? "" : raw.path("clip_addr").asText("");
        // clip 根路径（去尾部斜杠）供前端文件树直连列举；缺失时传 null（序列化省略，前端安全降级）
        String clipRoot = clipAddr.trim().replaceAll("/+$", "");

        return new DatasetIndexVO(datasetFromClipAddr(clipAddr, fallbackName), frames.size(), cameras, lidars, frames,
                clipRoot.isEmpty() ? null : clipRoot, null);
    }

    /** 从 clip_addr 提取 clip 名作为 dataset 标识 */
    private static String datasetFromClipAddr(String clipAddr, String fallback) {
        String[] segments = clipAddr.replaceAll("/+$", "").split("/");
        for (int i = segments.length - 1; i >= 0; i--) {
            if (!segments[i].isEmpty()) {
                return segments[i];
            }
        }
        return fallback;
    }

    private static DatasetIndexVO.CameraInfoVO buildLabelCameraInfo(String name, JsonNode p) {
        String id = SensorRegistry.sensorNameToId(name);
        JsonNode rotation = p.path("rotation");
        JsonNode translation = p.path("translation");

        List<Double> distortion = new ArrayList<>();
        JsonNode distNode = p.path("distortion");
        if (distNode.isArray()) {
            distNode.forEach(d -> distortion.add(d.asDouble(0)));
        }
        String cameraModel = p.path("cameraModel").asText("");

        return new DatasetIndexVO.CameraInfoVO(
                id,
                SensorRegistry.CAMERA_NAME_MAP.getOrDefault(id, id),
                name,
                name,
                SensorRegistry.inferGroup(name),
                p.path("imageWidth").asLong(0),
                p.path("imageHeight").asLong(0),
                p.path("fx").asDouble(0),
                p.path("fy").asDouble(0),
                p.path("cx").asDouble(0),
                p.path("cy").asDouble(0),
                cameraModel.isEmpty() ? "PINHOLE" : cameraModel,
                distortion,
                new DatasetIndexVO.RotationVO(
                        rotation.path("yaw").asDouble(0),
                        rotation.path("pitch").asDouble(0),
                        rotation.path("roll").asDouble(0)),
                new DatasetIndexVO.TranslationVO(
                        translation.path("x").asDouble(0),
                        translation.path("y").asDouble(0),
                        translation.path("z").asDouble(0)));
    }

    private static DatasetIndexVO.LidarInfoVO buildLabelLidarInfo(String name, JsonNode p) {
        String id = SensorRegistry.sensorNameToId(name);
        JsonNode rotation = p.path("rotation");
        JsonNode translation = p.path("translation");

        return new DatasetIndexVO.LidarInfoVO(
                id,
                SensorRegistry.LIDAR_NAME_MAP.getOrDefault(id, id),
                name,
                name,
                new DatasetIndexVO.RotationVO(
                        rotation.path("yaw").asDouble(0),
                        rotation.path("pitch").asDouble(0),
                        rotation.path("roll").asDouble(0)),
                new DatasetIndexVO.TranslationVO(
                        translation.path("x").asDouble(0),
                        translation.path("y").asDouble(0),
                        translation.path("z").asDouble(0)));
    }

    private static List<JsonNode> asList(JsonNode array) {
        List<JsonNode> list = new ArrayList<>();
        if (array != null && array.isArray()) {
            array.forEach(list::add);
        }
        return list;
    }
}

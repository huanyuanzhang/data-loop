package com.deepway.adc.data.management.service.viz;

import com.deepway.adc.data.management.controller.admin.viz.vo.DatasetIndexVO;
import com.deepway.adc.framework.common.exception.ServiceException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.JsonNodeFactory;
import com.fasterxml.jackson.databind.node.ObjectNode;

import java.util.ArrayList;
import java.util.List;

/**
 * 自定义标定覆盖：格式归一化 + 索引通道完备性告警（纯逻辑，无 I/O）
 *
 * <p>支持两种输入结构：</p>
 * <ul>
 *   <li>标准结构（后端唯一消费格式，直接使用）：
 *       camera.intrinsics[通道]{fx,fy,cx,cy,image_width,image_height,camera_model,distortion[]}、
 *       camera.extrinsics[通道]{yaw,pitch,roll,x,y,z}、lidar.extrinsics[通道]{同 6 字段}</li>
 *   <li>hardware_config 结构（自动转换为标准结构）：
 *       camParam[] / lidarParam[] 数组，按 name 展开为 map；
 *       imageWidth/imageHeight/cameraModel 改写下划线命名，rotation{}+translation{} 拍平为外参</li>
 * </ul>
 *
 * <p>校验分三档：① 结构级错误（超限 / 非对象 / 消费节点类型错 / 结构不识别）→ 400；
 * ② 索引通道在标定中缺条目 → 告警（构建器填 0，不阻断）；
 * ③ 条目存在但关键字段全部缺失/null → 告警。比对键为通道名（sensorKey）。</p>
 */
public final class CalibOverride {

    /** 标定 JSON 允许的最大长度（按字符数，约对应 2MB；前端已按文件体积预检，此处兜底） */
    private static final int MAX_CALIB_LENGTH = 2 * 1024 * 1024;

    /** 相机内参关键字段（全部缺失/null 时告警） */
    private static final String[] INTRINSIC_KEYS = {"fx", "fy", "cx", "cy"};

    /** 外参关键字段（相机 / 雷达共用，全部缺失/null 时告警） */
    private static final String[] EXTRINSIC_KEYS = {"yaw", "pitch", "roll", "x", "y", "z"};

    /** 归一化结果：node = 标准结构标定 JSON（标准输入时为原节点）；converted = 是否由 hardware_config 转换而来 */
    public record Normalized(JsonNode node, boolean converted) {
    }

    private CalibOverride() {
    }

    /**
     * 将用户上传的标定 JSON 归一化为后端消费的标准结构
     *
     * @param raw 前端内联传入的标定 JSON（可为 null，表示不覆盖）
     * @return 归一化结果；raw 为 null 时返回 null
     * @throws ServiceException 400 超限 / 非对象 / 消费节点类型错 / 结构无法识别 / 无有效条目
     */
    public static Normalized normalize(JsonNode raw) {
        if (raw == null) {
            return null;
        }
        if (raw.toString().length() > MAX_CALIB_LENGTH) {
            throw new ServiceException(400, "标定文件内容超过 2MB 上限");
        }
        if (!raw.isObject()) {
            throw new ServiceException(400, "标定文件必须是 JSON 对象");
        }

        // 标准结构：含 camera 或 lidar 节点（类型错误直接 400，避免构建器静默填 0）
        boolean hasCamera = raw.has("camera");
        boolean hasLidar = raw.has("lidar");
        if (hasCamera || hasLidar) {
            requireObject(raw.get("camera"), "camera");
            requireObject(raw.get("lidar"), "lidar");
            if (hasCamera) {
                requireObjectIfPresent(raw.get("camera"), "intrinsics", "camera.intrinsics");
                requireObjectIfPresent(raw.get("camera"), "extrinsics", "camera.extrinsics");
            }
            if (hasLidar) {
                requireObjectIfPresent(raw.get("lidar"), "extrinsics", "lidar.extrinsics");
            }
            return new Normalized(raw, false);
        }

        // hardware_config 结构：camParam / lidarParam 数组，自动转换为标准结构
        if (raw.has("camParam") || raw.has("lidarParam")) {
            requireArray(raw.get("camParam"), "camParam");
            requireArray(raw.get("lidarParam"), "lidarParam");
            return new Normalized(convertHardwareConfig(raw), true);
        }

        throw new ServiceException(400, "无法识别的标定文件结构（应包含 camera/lidar 或 camParam/lidarParam）");
    }

    /**
     * 对照索引通道生成标定告警（不阻断请求）
     *
     * <p>通道缺条目 → 提示填 0；条目在但关键字段全部缺失/null → 提示缺少关键字段。
     * 容忍额外字段（xi / __msgtype__ 等），不校验 camera_model 取值与 distortion 长度。</p>
     *
     * @param calib 已归一化的标准结构标定
     * @param vo    已构建的数据集索引（cameras/lidars 的 sensorKey 即通道名）
     */
    public static List<String> warningsFor(JsonNode calib, DatasetIndexVO vo) {
        List<String> warnings = new ArrayList<>();
        for (DatasetIndexVO.CameraInfoVO cam : vo.cameras()) {
            String key = cam.sensorKey();
            JsonNode intrinsics = calib.path("camera").path("intrinsics").path(key);
            JsonNode extrinsics = calib.path("camera").path("extrinsics").path(key);
            boolean intrMissing = intrinsics.isMissingNode();
            boolean extMissing = extrinsics.isMissingNode();
            if (intrMissing && extMissing) {
                warnings.add("相机 " + key + " 未在标定文件中（内参/外参按 0 填充）");
                continue;
            }
            if (intrMissing) {
                warnings.add("相机 " + key + " 缺少内参（按 0 填充）");
            } else if (allMissing(intrinsics, INTRINSIC_KEYS)) {
                warnings.add("相机 " + key + " 内参缺少关键字段 (fx/fy/cx/cy)");
            }
            if (extMissing) {
                warnings.add("相机 " + key + " 缺少外参（按 0 填充）");
            } else if (allMissing(extrinsics, EXTRINSIC_KEYS)) {
                warnings.add("相机 " + key + " 外参缺少关键字段 (yaw/pitch/roll/x/y/z)");
            }
        }
        for (DatasetIndexVO.LidarInfoVO lidar : vo.lidars()) {
            String key = lidar.sensorKey();
            JsonNode extrinsics = calib.path("lidar").path("extrinsics").path(key);
            if (extrinsics.isMissingNode()) {
                warnings.add("雷达 " + key + " 未在标定文件中（外参按 0 填充）");
            } else if (allMissing(extrinsics, EXTRINSIC_KEYS)) {
                warnings.add("雷达 " + key + " 外参缺少关键字段 (yaw/pitch/roll/x/y/z)");
            }
        }
        return warnings;
    }

    // ==================== 私有：hardware_config → 标准结构 ====================

    private static JsonNode convertHardwareConfig(JsonNode raw) {
        ObjectNode root = JsonNodeFactory.instance.objectNode();
        ObjectNode camera = root.putObject("camera");
        ObjectNode intrinsics = camera.putObject("intrinsics");
        ObjectNode cameraExtrinsics = camera.putObject("extrinsics");
        ObjectNode lidar = root.putObject("lidar");
        ObjectNode lidarExtrinsics = lidar.putObject("extrinsics");

        int camCount = convertCameraParams(raw.get("camParam"), intrinsics, cameraExtrinsics);
        int lidarCount = convertLidarParams(raw.get("lidarParam"), lidarExtrinsics);
        if (camCount + lidarCount == 0) {
            throw new ServiceException(400, "标定文件无有效标定条目（条目缺少 name 字段）");
        }
        return root;
    }

    /** camParam[] → camera.intrinsics[name] + camera.extrinsics[name]；无 name 的条目跳过 */
    private static int convertCameraParams(JsonNode camParam, ObjectNode intrinsics, ObjectNode extrinsics) {
        if (camParam == null) {
            return 0;
        }
        int count = 0;
        for (JsonNode p : camParam) {
            String name = p.path("name").asText("");
            if (name.isEmpty() || !p.isObject()) {
                continue;
            }
            ObjectNode intr = intrinsics.putObject(name);
            p.fields().forEachRemaining(entry -> {
                switch (entry.getKey()) {
                    case "name", "rotation", "translation" -> {
                        // name 为展开键；rotation/translation 拍平进 extrinsics，不入内参
                    }
                    case "imageWidth" -> intr.set("image_width", entry.getValue());
                    case "imageHeight" -> intr.set("image_height", entry.getValue());
                    case "cameraModel" -> intr.set("camera_model", entry.getValue());
                    // fx/fy/cx/cy/distortion 及其余额外字段（xi 等）原样拷贝
                    default -> intr.set(entry.getKey(), entry.getValue());
                }
            });
            extrinsics.set(name, flattenExtrinsics(p));
            count++;
        }
        return count;
    }

    /** lidarParam[] → lidar.extrinsics[name]；无 name 的条目跳过 */
    private static int convertLidarParams(JsonNode lidarParam, ObjectNode lidarExtrinsics) {
        if (lidarParam == null) {
            return 0;
        }
        int count = 0;
        for (JsonNode p : lidarParam) {
            String name = p.path("name").asText("");
            if (name.isEmpty() || !p.isObject()) {
                continue;
            }
            lidarExtrinsics.set(name, flattenExtrinsics(p));
            count++;
        }
        return count;
    }

    /** rotation{yaw,pitch,roll} + translation{x,y,z} 拍平为外参 6 字段（缺失字段不写入，由构建器填 0） */
    private static ObjectNode flattenExtrinsics(JsonNode p) {
        ObjectNode ext = JsonNodeFactory.instance.objectNode();
        JsonNode rotation = p.path("rotation");
        JsonNode translation = p.path("translation");
        for (String k : EXTRINSIC_KEYS) {
            JsonNode v = "yaw".equals(k) || "pitch".equals(k) || "roll".equals(k)
                    ? rotation.path(k) : translation.path(k);
            if (!v.isMissingNode() && !v.isNull()) {
                ext.set(k, v);
            }
        }
        return ext;
    }

    // ==================== 私有：校验工具 ====================

    /** 条目存在但 keys 对应字段全部缺失/null（关键字段全缺 → 告警档） */
    private static boolean allMissing(JsonNode node, String[] keys) {
        for (String k : keys) {
            JsonNode v = node.path(k);
            if (!v.isMissingNode() && !v.isNull()) {
                return false;
            }
        }
        return true;
    }

    private static void requireObject(JsonNode node, String name) {
        if (node != null && !node.isObject()) {
            throw new ServiceException(400, "标定节点 " + name + " 类型错误（应为对象）");
        }
    }

    private static void requireObjectIfPresent(JsonNode parent, String field, String fullName) {
        JsonNode node = parent.get(field);
        if (node != null && !node.isObject()) {
            throw new ServiceException(400, "标定节点 " + fullName + " 类型错误（应为对象）");
        }
    }

    private static void requireArray(JsonNode node, String name) {
        if (node != null && !node.isArray()) {
            throw new ServiceException(400, "标定节点 " + name + " 类型错误（应为数组）");
        }
    }
}

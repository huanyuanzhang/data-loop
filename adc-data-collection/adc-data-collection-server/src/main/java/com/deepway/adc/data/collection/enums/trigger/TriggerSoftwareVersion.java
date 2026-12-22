package com.deepway.adc.data.collection.enums.trigger;

import com.baomidou.mybatisplus.annotation.EnumValue;
import com.fasterxml.jackson.annotation.JsonValue;
import io.swagger.v3.oas.annotations.media.Schema;
import lombok.AllArgsConstructor;
import lombok.Getter;

import java.util.Map;
import java.util.Objects;

/**
 * Trigger 配置适用的软件版本枚举。
 * <p>
 * 用于标识配置适用于哪种软件版本的车辆：
 * <ul>
 *     <li>{@link #RD_AND_STABLE} - RD 和 STABLE 版本通用</li>
 *     <li>{@link #RD_ONLY} - 仅适用于 RD 版本</li>
 *     <li>{@link #STABLE_ONLY} - 仅适用于 STABLE 版本</li>
 * </ul>
 * <p>
 * 匹配逻辑：RD 只看后缀含 RD，STABLE 只看后缀含 STABLE，RD_AND_STABLE 两个都看。
 */
@Getter
@AllArgsConstructor
@Schema(description = "Trigger 配置适用软件版本枚举")
public enum TriggerSoftwareVersion {

    RD_AND_STABLE("RD_STABLE", "RD+STABLE 通用", new String[]{"RD", "STABLE"}),
    RD_ONLY("RD", "仅 RD", new String[]{"RD"}),
    STABLE_ONLY("STABLE", "仅 STABLE", new String[]{"STABLE"});

    @EnumValue
    @JsonValue
    private final String code;

    private final String desc;

    /**
     * 该版本类型支持的版本后缀。
     */
    private final String[] suffixes;

    /**
     * 判断车辆的软件版本是否匹配配置的适用版本。
     * <p>
     * 车辆软件版本从心跳的 softwareVersions 中获取，格式如 {"ADCU1":"V2.9.1.2-26W36-RD","ADCU3":"V2.9.1.2-26W36-STABLE"}。
     * 判断逻辑：车辆任一软件版本包含 {@link #suffixes} 中的任一后缀即匹配。
     *
     * @param vehicleSoftwareVersions 车辆软件版本映射，如 {"ADCU1":"V2.9.1.2-26W36-RD"}
     * @return true 表示匹配
     */
    public boolean matches(Map<String, Object> vehicleSoftwareVersions) {
        if (vehicleSoftwareVersions == null || vehicleSoftwareVersions.isEmpty()) {
            return false;
        }
        return vehicleSoftwareVersions.values().stream()
                .filter(Objects::nonNull)
                .map(Object::toString)
                .anyMatch(this::matches);
    }

    /**
     * 判断单个车辆软件版本是否匹配当前配置的软件版本类型。
     */
    public boolean matches(String vehicleSoftwareVersion) {
        if (vehicleSoftwareVersion == null) {
            return false;
        }
        for (String suffix : suffixes) {
            if (vehicleSoftwareVersion.contains(suffix)) {
                return true;
            }
        }
        return false;
    }
}

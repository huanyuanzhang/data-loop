package com.deepway.adc.data.management.service.viz.source;

import java.util.List;

/**
 * listProfiles 返回：对齐 profile 列表 + primary
 */
public record ProfilesResult(List<ProfileInfo> profiles, String primary) {

    /** 对齐 profile 摘要 */
    public record ProfileInfo(String name, long frameCount, String mainSensorChannel) {
    }
}

package com.deepway.adc.data.management.repository;

import java.util.Map;

/**
 * PingCode 相关 Redis 缓存操作
 */
public interface PingCodeCacheRepository {

    /**
     * 缓存 chuangjianlaiyuan 属性中 tui 选项的 _id
     */
    void saveChuangjianlaiyuanTuiId(String projectId, String tuiId);

    /**
     * 获取缓存的 chuangjianlaiyuan tui _id
     */
    String getChuangjianlaiyuanTuiId(String projectId);

    /**
     * 缓存 chuangjianlaiyuan 属性中 trigger 选项的 _id
     */
    void saveChuangjianlaiyuanTriggerId(String projectId, String triggerId);

    /**
     * 获取缓存的 chuangjianlaiyuan trigger _id
     */
    String getChuangjianlaiyuanTriggerId(String projectId);

    /**
     * 缓存 chuangjianlaiyuan 属性中 mpci 选项的 _id（选项存在时才缓存）
     */
    void saveChuangjianlaiyuanMpciId(String projectId, String mpciId);

    /**
     * 缓存 PingCode 车辆属性选项（_id -> 车号）
     */
    void saveVehicleOptions(String projectId, Map<String, String> options);

    /**
     * 根据 PingCode 选项 _id 查询车号
     */
    String getVehicleNoByOptionId(String projectId, String optionId);

    /**
     * 缓存 PingCode bug级别属性选项（_id -> 级别文本）
     */
    void saveBugLevelOptions(String projectId, Map<String, String> options);

    /**
     * 根据 PingCode bug级别选项 _id 查询级别文本
     */
    String getBugLevelByOptionId(String projectId, String optionId);
}

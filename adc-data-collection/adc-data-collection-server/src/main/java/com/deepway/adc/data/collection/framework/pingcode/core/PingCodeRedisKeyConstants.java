package com.deepway.adc.data.collection.framework.pingcode.core;

/**
 * PingCode 相关 Redis key 常量。
 */
public interface PingCodeRedisKeyConstants {

    /**
     * 车辆选项反向缓存 hash key（车号 -> option _id），由定时任务写入。
     */
    String VEHICLE_OPTIONS_REVERSE = "adc-data-collection:pingcodeVehicleOptionsReverse";

    /**
     * 项目成员反向缓存 hash key（display_name -> user id），由定时任务写入。
     */
    String MEMBERS_REVERSE = "pingcodeMembersReverse";

}

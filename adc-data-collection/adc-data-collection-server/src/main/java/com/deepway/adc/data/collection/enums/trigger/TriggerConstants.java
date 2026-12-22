package com.deepway.adc.data.collection.enums.trigger;

/**
 * Trigger 业务常量。
 */
public interface TriggerConstants {

    Long DEFAULT_TENANT_ID = 1L;

    String ACK_SUCCESS = "success";

    String DELIVERY_SCOPE_VEHICLE_TYPE = "VEHICLE_TYPE";

    /**
     * VIN 标准长度：ISO 3779 规定车辆识别代号固定 17 位，不满足长度的 VIN 视为非法数据。
     */
    int VIN_STANDARD_LENGTH = 17;

}

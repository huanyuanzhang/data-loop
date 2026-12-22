package com.deepway.adc.data.collection.dal.dataobject.trigger;

import com.baomidou.mybatisplus.annotation.FieldFill;
import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableField;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import com.deepway.adc.data.collection.enums.trigger.TriggerConfigDeliveryStatus;
import com.deepway.adc.data.collection.enums.trigger.TriggerVehicleOnlineStatus;
import com.deepway.adc.data.collection.framework.mybatis.typehandler.PostgresJsonbMapTypeHandler;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.LocalDateTime;
import java.util.Map;

/**
 * Trigger 车辆心跳状态 DO
 */
@TableName(value = "trigger_vehicle_heartbeat", autoResultMap = true)
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class TriggerVehicleHeartbeatDO {

    @TableId(type = IdType.AUTO)
    private Long id;

    private String vin;

    private String vehicleType;

    private Long tenantId;

    private TriggerVehicleOnlineStatus onlineStatus;

    private LocalDateTime lastHeartbeatTime;

    /**
     * 车端当前生效的 trigger 配置 id（心跳 body.active_config_id）。
     */
    private String activeConfigId;

    /**
     * 车端当前生效的 trigger 配置版本（心跳 body.active_config_version）。
     */
    private Integer activeConfigVersion;

    /**
     * 车端上一次生效的 trigger 配置 id，配置切换时由 active_config_id 转入，供回滚使用。
     */
    private String previousConfigId;

    /**
     * 车端上一次生效的 trigger 配置版本，配置切换时由 active_config_version 转入，供回滚使用。
     */
    private Integer previousConfigVersion;

    /**
     * 车端上报的业务车号（心跳 body.vehicle_id），如 E2521。
     */
    private String vehicleId;

    /**
     * 车端各模块版本（心跳 body.versions），如 {"ADCU1":"v2.1.0","ADCU3":"v1.5.2"}。
     */
    @TableField(typeHandler = PostgresJsonbMapTypeHandler.class)
    private Map<String, Object> softwareVersions;

    /**
     * 车端 trigger 引擎版本（心跳 body.engine_version），如 trigger-engine-1.4.0。
     */
    private String engineVersion;

    /**
     * 主 CPU 使用率百分比（心跳 body.master_cpu_usage_percent）。
     */
    private Double masterCpuUsagePercent;

    /**
     * 主 CPU 过载阈值（百分比）（心跳 body.master_cpu_over_limit）。
     */
    private Double masterCpuOverLimit;

    /**
     * 主内存使用量（心跳 body.master_mem_usage）。
     */
    private Double masterMemUsage;

    /**
     * 主内存总量（心跳 body.master_mem_total）。
     */
    private Double masterMemTotal;

    /**
     * 主磁盘使用量（心跳 body.master_disk_usage）。
     */
    private Double masterDiskUsage;

    /**
     * 主磁盘总量（心跳 body.master_disk_total）。
     */
    private Double masterDiskTotal;

    /**
     * 主 PSB 状态（心跳 body.master_psb），整数状态码。
     */
    private Integer masterPsb;

    /**
     * 从 CPU 使用率百分比（心跳 body.slave_cpu_usage_percent）。
     */
    private Double slaveCpuUsagePercent;

    /**
     * 从 CPU 过载阈值（百分比）（心跳 body.slave_cpu_over_limit）。
     */
    private Double slaveCpuOverLimit;

    /**
     * 从内存使用量（心跳 body.slave_mem_usage）。
     */
    private Double slaveMemUsage;

    /**
     * 从内存总量（心跳 body.slave_mem_total）。
     */
    private Double slaveMemTotal;

    /**
     * 从磁盘使用量（心跳 body.slave_disk_usage）。
     */
    private Double slaveDiskUsage;

    /**
     * 从磁盘总量（心跳 body.slave_disk_total）。
     */
    private Double slaveDiskTotal;

    /**
     * 从 PSB 状态（心跳 body.slave_psb），整数状态码。
     */
    private Integer slavePsb;

    /**
     * 最近一次针对该车辆配置下发的 delivery_id，下发状态流转时由 trigger_config_delivery 刷新。
     */
    private String lastDeliveryId;

    /**
     * 最近一次配置下发的发布批次。
     */
    private String lastReleaseBatch;

    /**
     * 最近一次配置下发状态。
     */
    private TriggerConfigDeliveryStatus lastDeliveryStatus;

    /**
     * 最近一次配置下发状态更新时间。
     */
    private LocalDateTime lastDeliveryTime;

    /**
     * 下发变更次数：已到终态（成功/失败/暂停/超时）的下发记录数。
     */
    private Integer deliveryTotalCount;

    /**
     * 下发成功次数。
     */
    private Integer deliverySuccessCount;

    /**
     * 下发失败/暂停次数（含失败、暂停、超时）。
     */
    private Integer deliveryFailedCount;

    /**
     * 创建时间，由 MetaObjectHandler 自动填充。
     */
    @TableField(fill = FieldFill.INSERT)
    private LocalDateTime createTime;

    /**
     * 更新时间，由 MetaObjectHandler 自动填充。
     */
    @TableField(fill = FieldFill.INSERT_UPDATE)
    private LocalDateTime updateTime;
}
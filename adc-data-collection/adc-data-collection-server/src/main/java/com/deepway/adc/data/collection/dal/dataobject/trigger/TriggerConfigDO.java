package com.deepway.adc.data.collection.dal.dataobject.trigger;

import com.baomidou.mybatisplus.annotation.FieldFill;
import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableField;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import com.deepway.adc.data.collection.enums.trigger.TriggerConfigStatus;
import com.deepway.adc.data.collection.enums.trigger.TriggerSoftwareVersionCompareOperator;
import com.deepway.adc.data.collection.enums.trigger.TriggerSoftwareVersion;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.LocalDateTime;

/**
 * Trigger配置主表 DO
 */
@TableName(value = "trigger_config", autoResultMap = true)
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class TriggerConfigDO {

    @TableId(type = IdType.AUTO)
    private Long id;

    private String configId;

    private String configName;

    /**
     * 车型标识，取值与车端心跳上报的 vehicle_type 一致。
     * 同一车型 + 软件版本组合只允许存在一个配置。
     */
    private String vehicleType;

    /**
     * 配置适用的软件版本：RD+STABLE 通用、仅 RD、仅 STABLE。
     */
    private TriggerSoftwareVersion softwareVersion;

    /**
     * 软件版本比较目标。格式如 V2.9.1.2-26W36。
     */
    private String minSoftwareVersion;

    /**
     * 软件版本比较符，默认大于。
     */
    private TriggerSoftwareVersionCompareOperator softwareVersionCompareOperator;

    private String description;

    private Integer currentVersion;

    private TriggerConfigStatus status;

    private Long tenantId;

    private String creator;

    @TableField(fill = FieldFill.INSERT)
    private LocalDateTime createTime;

    private String updater;

    @TableField(fill = FieldFill.INSERT_UPDATE)
    private LocalDateTime updateTime;

    private Boolean deleted;

}

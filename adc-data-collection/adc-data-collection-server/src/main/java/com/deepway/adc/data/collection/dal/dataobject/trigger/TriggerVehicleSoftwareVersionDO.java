package com.deepway.adc.data.collection.dal.dataobject.trigger;

import com.baomidou.mybatisplus.annotation.FieldFill;
import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableField;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.LocalDateTime;

/**
 * 车辆软件版本去重记录：只保留出现过的 app_version，不记录具体车辆。
 */
@TableName(value = "trigger_vehicle_software_version", autoResultMap = true)
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class TriggerVehicleSoftwareVersionDO {

    @TableId(type = IdType.AUTO)
    private Long id;

    private String appVersion;

    private LocalDateTime firstReportTime;

    private Long tenantId;

    @TableField(fill = FieldFill.INSERT)
    private LocalDateTime createTime;

    @TableField(fill = FieldFill.INSERT_UPDATE)
    private LocalDateTime updateTime;

}

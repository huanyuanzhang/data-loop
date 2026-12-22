package com.deepway.adc.data.collection.dal.dataobject.trigger;

import com.baomidou.mybatisplus.annotation.FieldFill;
import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableField;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import com.deepway.adc.data.collection.enums.trigger.TriggerConfigVersionStatus;
import com.deepway.adc.data.collection.framework.mybatis.typehandler.PostgresJsonbMapTypeHandler;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.LocalDateTime;
import java.util.Map;

/**
 * Trigger配置版本 DO
 */
@TableName(value = "trigger_config_version", autoResultMap = true)
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class TriggerConfigVersionDO {

    @TableId(type = IdType.AUTO)
    private Long id;

    private String configId;

    /**
     * 车型标识，创建版本时从所属 trigger_config 快照而来。
     */
    private String vehicleType;

    private Integer version;

    private String checksum;

    @TableField(typeHandler = PostgresJsonbMapTypeHandler.class)
    private Map<String, Object> configJson;

    /**
     * 全局配置，下发时填充 global_settings 字段
     */
    @TableField(typeHandler = PostgresJsonbMapTypeHandler.class)
    private Map<String, Object> globalSetting;

    /**
     * 信号源配置，下发时填充 signal_sources 字段
     */
    @TableField(typeHandler = PostgresJsonbMapTypeHandler.class)
    private Map<String, Object> signalSources;

    @TableField(typeHandler = PostgresJsonbMapTypeHandler.class)
    private Map<String, Object> grayReleaseRules;

    private TriggerConfigVersionStatus status;

    private String comment;

    /**
     * 是否为 JSON 导入创建的版本。
     */
    private Boolean jsonImport;

    private Long tenantId;

    private String creator;

    private String updater;

    @TableField(fill = FieldFill.INSERT)
    private LocalDateTime createTime;

    @TableField(fill = FieldFill.INSERT_UPDATE)
    private LocalDateTime updateTime;

    private Boolean deleted;

}

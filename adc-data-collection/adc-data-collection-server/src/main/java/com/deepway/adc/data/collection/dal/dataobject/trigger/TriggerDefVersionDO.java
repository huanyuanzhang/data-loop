package com.deepway.adc.data.collection.dal.dataobject.trigger;

import com.baomidou.mybatisplus.annotation.FieldFill;
import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableField;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import com.deepway.adc.data.collection.enums.trigger.TriggerDefVersionStatus;
import com.deepway.adc.data.collection.framework.mybatis.typehandler.PostgresJsonbMapTypeHandler;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.LocalDateTime;
import java.util.Map;

/**
 * Trigger规则版本 DO
 */
@TableName(value = "trigger_def_version", autoResultMap = true)
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class TriggerDefVersionDO {

    @TableId(type = IdType.AUTO)
    private Long id;

    private String triggerId;

    private Integer version;

    @TableField(typeHandler = PostgresJsonbMapTypeHandler.class)
    private Map<String, Object> conditions;

    @TableField(typeHandler = PostgresJsonbMapTypeHandler.class)
    private Map<String, Object> dataCollection;

    @TableField(typeHandler = PostgresJsonbMapTypeHandler.class)
    private Map<String, Object> uploadPolicy;

    @TableField(typeHandler = PostgresJsonbMapTypeHandler.class)
    private Map<String, Object> logConfig;

    @TableField(typeHandler = PostgresJsonbMapTypeHandler.class)
    private Map<String, Object> topicGroups;

    @TableField(typeHandler = PostgresJsonbMapTypeHandler.class)
    private Map<String, Object> region;

    @TableField(typeHandler = PostgresJsonbMapTypeHandler.class)
    private Map<String, Object> schedule;

    /**
     * 是否唤醒 CDCU 录音（语音上传开关），默认 false
     */
    private Boolean wakeUpCdcuRecord;

    private TriggerDefVersionStatus status;

    private String comment;

    private String creator;

    private String updater;

    @TableField(fill = FieldFill.INSERT)
    private LocalDateTime createTime;

    @TableField(fill = FieldFill.INSERT_UPDATE)
    private LocalDateTime updateTime;

    private Boolean deleted;

    private Long tenantId;

}

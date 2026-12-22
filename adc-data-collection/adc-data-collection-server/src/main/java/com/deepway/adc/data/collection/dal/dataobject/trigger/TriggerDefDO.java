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
 * Trigger规则定义 DO
 */
@TableName(value = "trigger_def", autoResultMap = true)
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class TriggerDefDO {

    @TableId(type = IdType.AUTO)
    private Long id;

    private String triggerId;

    private String name;

    private String description;

    private String triggerType;

    private Boolean enabled;

    private String priority;

    private String ownerTeam;

    private Integer currentVersion;

    /**
     * 最新生效的规则版本号（trigger_def_version.status=EFFECTIVE 的最大 version）。
     */
    private Integer currentActiveVersion;

    private Long tenantId;

    private String creator;

    @TableField(fill = FieldFill.INSERT)
    private LocalDateTime createTime;

    private String updater;

    @TableField(fill = FieldFill.INSERT_UPDATE)
    private LocalDateTime updateTime;

    private Boolean deleted;

}

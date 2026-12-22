package com.deepway.adc.data.collection.dal.dataobject.trigger;

import com.baomidou.mybatisplus.annotation.FieldFill;
import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableField;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import com.deepway.adc.data.collection.framework.mybatis.typehandler.PostgresJsonbMapTypeHandler;
import com.deepway.adc.data.collection.enums.trigger.TriggerTaskStatus;
import io.swagger.v3.oas.annotations.media.Schema;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.LocalDateTime;
import java.util.Map;

/**
 * 云端下发给车端的上传任务 DO
 */
@TableName(value = "trigger_upload_task", autoResultMap = true)
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class TriggerUploadTaskDO {

    @TableId(type = IdType.AUTO)
    private Long id;

    private String taskId;

    private String eventId;

    private String vehicleId;

    private String uploadPriority;

    @TableField(typeHandler = PostgresJsonbMapTypeHandler.class)
    private Map<String, Object> uploadStrategyJson;

    @TableField(typeHandler = PostgresJsonbMapTypeHandler.class)
    private Map<String, Object> stsMetaJson;

    @Schema(description = "上传任务状态")
    private TriggerTaskStatus taskStatus;

    private Integer totalFiles;

    private Integer completedFiles;

    private Integer failedFiles;

    private Long tenantId;

    private String creator;

    @TableField(fill = FieldFill.INSERT)
    private LocalDateTime createTime;

    private String updater;

    @TableField(fill = FieldFill.INSERT_UPDATE)
    private LocalDateTime updateTime;

    private Boolean deleted;

    private LocalDateTime completedAt;

}

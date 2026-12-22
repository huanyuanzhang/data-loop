package com.deepway.adc.data.collection.dal.dataobject.trigger;

import com.baomidou.mybatisplus.annotation.FieldFill;
import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableField;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import com.deepway.adc.data.collection.framework.mybatis.typehandler.PostgresJsonbListTypeHandler;
import com.deepway.adc.data.collection.enums.trigger.TriggerFileStatus;
import io.swagger.v3.oas.annotations.media.Schema;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;

/**
 * 单个文件上传状态 DO
 */
@TableName(value = "trigger_upload_file", autoResultMap = true)
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class TriggerUploadFileDO {

    @TableId(type = IdType.AUTO)
    private Long id;

    private String taskId;

    private String eventId;

    private String filePath;

    private String fileName;

    private Long fileSize;

    private String fileType;

    @Schema(description = "数据类型")
    @TableField(exist = false)
    private String dataType;

    @Schema(description = "下载地址")
    @TableField(exist = false)
    private String downloadUrl;

    @TableField(typeHandler = PostgresJsonbListTypeHandler.class)
    private List<Map<String, Object>> sensorModulesJson;

    private String ossBucket;

    private String ossKey;

    @Schema(description = "上传状态")
    private TriggerFileStatus uploadStatus;

    private String etag;

    private String errorMessage;

    private LocalDateTime completedTime;

    @Schema(description = "是否已数据入湖")
    private Boolean dataLakeSent;

    @TableField(fill = FieldFill.INSERT)
    private LocalDateTime createTime;

    @TableField(fill = FieldFill.INSERT_UPDATE)
    private LocalDateTime updateTime;

}

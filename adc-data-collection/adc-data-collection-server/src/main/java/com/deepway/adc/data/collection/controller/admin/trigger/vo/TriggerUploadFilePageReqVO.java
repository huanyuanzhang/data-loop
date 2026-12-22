package com.deepway.adc.data.collection.controller.admin.trigger.vo;

import com.deepway.adc.framework.common.pojo.PageParam;
import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;
import lombok.EqualsAndHashCode;
import lombok.ToString;
import org.springframework.util.StringUtils;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

@Schema(description = "管理后台 - Trigger 上传文件分页 Request VO")
@Data
@EqualsAndHashCode(callSuper = true)
@ToString(callSuper = true)
public class TriggerUploadFilePageReqVO extends PageParam {

    @Schema(description = "任务 ID")
    private String taskId;

    @Schema(description = "事件 ID")
    private String eventId;

    @Schema(description = "文件名，模糊匹配")
    private String fileName;

    @Schema(description = "文件类型")
    private String fileType;

    @Schema(description = "数据类型")
    private String dataType;

    @Schema(description = "上传状态")
    private List<String> uploadStatus = new ArrayList<>();

    public void setTaskId(String taskId) {
        this.taskId = emptyToNull(taskId);
    }

    public void setEventId(String eventId) {
        this.eventId = emptyToNull(eventId);
    }

    public void setFileName(String fileName) {
        this.fileName = emptyToNull(fileName);
    }

    public void setFileType(String fileType) {
        this.fileType = emptyToNull(fileType);
    }

    public void setDataType(String dataType) {
        this.dataType = emptyToNull(dataType);
    }

    public void setUploadStatus(String uploadStatus) {
        this.uploadStatus = splitToList(uploadStatus);
    }

    public void setUploadStatus(List<String> uploadStatus) {
        this.uploadStatus = trimList(uploadStatus);
    }

    private String emptyToNull(String value) {
        return StringUtils.hasText(value) ? value.trim() : null;
    }

    private List<String> splitToList(String value) {
        if (!StringUtils.hasText(value)) {
            return null;
        }
        return trimList(Arrays.asList(value.split(",")));
    }

    private List<String> trimList(List<String> values) {
        if (values == null) {
            return null;
        }
        List<String> result = values.stream()
                .filter(StringUtils::hasText)
                .map(String::trim)
                .toList();
        return result.isEmpty() ? null : result;
    }

}

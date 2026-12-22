package com.deepway.adc.data.collection.controller.admin.trigger.vo;

import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.NotEmpty;
import lombok.Data;

import java.util.List;

@Data
@Schema(description = "文件级别重新上传请求")
public class TriggerResendFilesReqVO {

    @NotEmpty(message = "filePaths 不能为空")
    @Schema(description = "需要重新上传的文件路径列表（对应 trigger_upload_file.file_path）",
            example = "[\"/data/can.log.zstd\", \"/data/front_camera_001.zstd\"]")
    private List<String> filePaths;

}

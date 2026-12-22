package com.deepway.adc.data.management.controller.admin.viz.vo;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

import java.time.LocalDateTime;

@Schema(description = "管理后台 - 可视化数据 Response VO")
@Data
public class VizDataRespVO {

    @Schema(description = "主键", example = "1")
    private Long id;

    @Schema(description = "可视化数据编号", example = "VIZ-xxx")
    private String vizNo;

    @Schema(description = "类型", example = "mcap")
    private String type;

    @Schema(description = "来源类型", example = "slice")
    private String sourceType;

    @Schema(description = "来源ID", example = "SL-xxx")
    private String sourceId;

    @Schema(description = "可视化数据格式", example = "mcap")
    private String vizFormat;

    @Schema(description = "可视化数据路径", example = "bos:/xxx/yyy.mcap")
    private String vizDataPath;

    @Schema(description = "可视化数据版本", example = "v1")
    private String vizDataVersion;

    @Schema(description = "文件大小（字节）", example = "1024000")
    private Long fileSize;

    @Schema(description = "转换工具", example = "rosbag2")
    private String convertTool;

    @Schema(description = "转换配置")
    private String convertConfig;

    @Schema(description = "转换状态", example = "pending")
    private String convertStatus;

    @Schema(description = "转换开始时间")
    private LocalDateTime convertStartTime;

    @Schema(description = "转换结束时间")
    private LocalDateTime convertEndTime;

    @Schema(description = "流水线实例ID", example = "1001")
    private Long pipelineInstanceId;

    @Schema(description = "流水线任务ID", example = "2001")
    private Long pipelineTaskId;

    @Schema(description = "流水线实例编码", example = "PI-xxx")
    private String pipelineInstanceCode;

    @Schema(description = "创建时间")
    private LocalDateTime createTime;

    @Schema(description = "Foxglove 访问地址")
    private String foxgloveUrl;

}

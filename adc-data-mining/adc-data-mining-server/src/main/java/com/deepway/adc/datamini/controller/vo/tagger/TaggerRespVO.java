package com.deepway.adc.datamini.controller.vo.tagger;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

import java.time.LocalDateTime;

/**
 * Tagger 基础信息响应（替代 TaggerDO 对外透出）
 */
@Data
@Schema(description = "Tagger 基础信息响应")
public class TaggerRespVO {

    @Schema(description = "Tagger 自增主键", example = "1")
    private Long id;

    @Schema(description = "业务唯一码", example = "weather")
    private String taggerCode;

    @Schema(description = "显示名", example = "天气标签器")
    private String taggerName;

    @Schema(description = "状态：ONLINE / OFFLINE", example = "OFFLINE")
    private String status;

    @Schema(description = "当前生效版本 ID", example = "10")
    private Long versionId;

    @Schema(description = "当前生效版本号（冗余字段）", example = "v1.4")
    private String versionNo;

    @Schema(description = "宿主流水线 ID；NULL=未绑定", example = "pipeline-001")
    private String pipelineId;

    @Schema(description = "宿主流水线名称（known-pipelines 匹配，未命中为空）", example = "示例打标流水线")
    private String pipelineName;

    @Schema(description = "责任人", example = "zhangsan")
    private String owner;

    @Schema(description = "说明")
    private String description;

    @Schema(description = "标签个数（tagger_tag 有效行数，值粒度；仅列表页按当页批量聚合回填，get / detail 不返回）", example = "3")
    private Integer tagCnt;

    @Schema(description = "创建人")
    private String createdBy;

    @Schema(description = "更新人")
    private String updatedBy;

    @Schema(description = "创建时间")
    private LocalDateTime createdAt;

    @Schema(description = "更新时间")
    private LocalDateTime updatedAt;
}

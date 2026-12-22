package com.deepway.adc.datamini.api.tag.dto;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

import java.time.LocalDateTime;

/**
 * 实体标签结果 RPC 响应 DTO。
 */
@Data
public class TagResultRespDTO {

    @Schema(description = "打标结果 ID。")
    private Long id;

    @Schema(description = "被打标实体类型。")
    private String entityType;

    @Schema(description = "被打标实体 ID。")
    private String entityId;

    @Schema(description = "被打标实体 VIN。")
    private String entityVin;

    @Schema(description = "目标物 ID。")
    private String targetId;

    @Schema(description = "标签编码。")
    private String tagCode;

    @Schema(description = "标签名称。")
    private String tagName;

    @Schema(description = "标签值类型。")
    private String valueType;

    @Schema(description = "标签值单位。")
    private String valueUnit;

    @Schema(description = "标签值。")
    private String tagValue;

    @Schema(description = "标签值的数值表示。")
    private Double tagValueNum;

    @Schema(description = "打标结果置信度。")
    private Double confidence;

    @Schema(description = "标签生效时间起点。")
    private Long startTime;

    @Schema(description = "标签生效时间终点。")
    private Long endTime;

    @Schema(description = "打标结果来源。")
    private String source;

    @Schema(description = "来源业务数据 ID。")
    private String sourceId;

    @Schema(description = "来源扩展信息。")
    private String sourceExt;

    @Schema(description = "结果来源，取值为 TagResultSourceEnum 的 code。")
    private String resultSource;

    @Schema(description = "打标器标识：自动打标链路的 tagger_code，数采人工链路与 resultSource 同值；历史未填制的行为空串。")
    private String taggerKey;

    @Schema(description = "标签树版本编码。")
    private String tagTreeVersion;

    @Schema(description = "打标结果状态。")
    private Integer status;

    @Schema(description = "打标结果创建人。")
    private String creator;

    @Schema(description = "打标结果创建时间。")
    private LocalDateTime createTime;

    @Schema(description = "打标结果更新人。")
    private String updater;

    @Schema(description = "打标结果更新时间。")
    private LocalDateTime updateTime;
}

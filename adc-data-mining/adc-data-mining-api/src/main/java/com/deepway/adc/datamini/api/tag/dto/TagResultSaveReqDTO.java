package com.deepway.adc.datamini.api.tag.dto;

import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import lombok.Data;

/**
 * 实体标签结果新增或修改 RPC 请求 DTO。
 */
@Data
public class TagResultSaveReqDTO {

    @Schema(description = "打标结果 ID，修改时必填，新增时不传。")
    private Long id;

    @Schema(description = "被打标实体类型。")
    @NotBlank(message = "实体类型不能为空")
    private String entityType;

    @Schema(description = "被打标实体 ID。")
    @NotBlank(message = "实体 ID 不能为空")
    private String entityId;

    @Schema(description = "被打标实体 VIN。")
    @NotBlank(message = "实体 VIN 不能为空")
    @Size(max = 128, message = "实体 VIN 不能超过 128 个字符")
    private String entityVin;

    @Schema(description = "目标物 ID。")
    @Size(max = 128, message = "目标物 ID 不能超过 128 个字符")
    private String targetId;

    @Schema(description = "用于打标的标签编码。")
    @NotBlank(message = "标签编码不能为空")
    private String tagCode;

    @Schema(description = "标签值；枚举标签直接传枚举名称")
    @NotBlank(message = "标签值不能为空")
    private String tagValue;

    @Schema(description = "打标结果置信度，取值范围为 0 到 1。")
    @DecimalMin(value = "0.0", message = "置信度不能小于 0")
    @DecimalMax(value = "1.0", message = "置信度不能大于 1")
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

    @Schema(description = "结果来源，取值必须是 TagResultSourceEnum 中的 code。")
    @Size(max = 64, message = "结果来源不能超过 64 个字符")
    private String resultSource;

    @Schema(description = "打标器标识，必填：自动打标链路填 tagger 注册表的 tagger_code，人工与数采链路填与 resultSource 同值的来源编码（如 DC_MANUAL）；空白值拒绝写入。")
    @Size(max = 64, message = "打标器标识不能超过 64 个字符")
    private String taggerKey;

    @Schema(description = "标签树版本编码；调用方传入则以其为准（如 CLIP 人工打标按命中记录所属计划快照），不传时服务端回退当前上线版本。")
    @Size(max = 32, message = "标签树版本编码不能超过 32 个字符")
    private String tagTreeVersion;

    @Schema(description = "打标结果创建人名称，新增时非必填；不传时不自动获取登录用户。")
    @Size(max = 64, message = "创建人名称不能超过 64 个字符")
    private String creator;

    @Schema(description = "打标结果更新人名称，非必填；不传时不自动获取登录用户。")
    @Size(max = 64, message = "更新人名称不能超过 64 个字符")
    private String updater;
}

package com.deepway.adc.datamini.api.tag.dto;

import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import lombok.Data;

/**
 * 按实体身份删除标签结果 RPC 请求 DTO。
 *
 * <p>用于 CLIP 重新匹配「先删该 CLIP 旧 DC_MANUAL 结果再写」，以 entity_type + entity_id + source
 * 限定责任边界，不影响其他来源结果。</p>
 */
@Data
public class TagResultDeleteByEntityReqDTO {

    @Schema(description = "被打标实体类型，如 CLIP。")
    @NotBlank(message = "实体类型不能为空")
    @Size(max = 32, message = "实体类型不能超过 32 个字符")
    private String entityType;

    @Schema(description = "被打标实体 ID，如 CLIP 全名。")
    @NotBlank(message = "实体 ID 不能为空")
    @Size(max = 128, message = "实体 ID 不能超过 128 个字符")
    private String entityId;

    @Schema(description = "结果来源，如 DC_MANUAL；只删该来源结果。")
    @NotBlank(message = "来源不能为空")
    @Size(max = 32, message = "来源不能超过 32 个字符")
    private String source;
}

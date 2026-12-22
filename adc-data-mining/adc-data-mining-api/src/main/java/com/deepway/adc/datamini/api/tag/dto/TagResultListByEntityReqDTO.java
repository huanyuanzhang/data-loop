package com.deepway.adc.datamini.api.tag.dto;

import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.AssertTrue;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import lombok.Data;

import java.time.LocalDateTime;
import java.util.List;

/**
 * 按实体身份查询标签结果 RPC 请求 DTO。
 */
@Data
public class TagResultListByEntityReqDTO {

    @Schema(description = "被打标实体类型，如 CLIP。", requiredMode = Schema.RequiredMode.REQUIRED)
    @NotBlank(message = "实体类型不能为空")
    @Size(max = 32, message = "实体类型不能超过 32 个字符")
    private String entityType;

    @Schema(description = "被打标实体 ID，如 CLIP 全名。", requiredMode = Schema.RequiredMode.REQUIRED)
    @NotBlank(message = "实体 ID 不能为空")
    @Size(max = 128, message = "实体 ID 不能超过 128 个字符")
    private String entityId;

    @Schema(description = "来源，不传则查询该实体全部来源。")
    @Size(max = 32, message = "来源不能超过 32 个字符")
    private String source;

    @Schema(description = "结果来源列表，不传则不限定结果来源；传值时只返回这些 result_source 的行。")
    @Size(max = 8, message = "结果来源不能超过 8 个")
    private List<String> resultSources;

    @Schema(description = "创建时间起，必填，用于 infra_tag_result 分区裁剪。", requiredMode = Schema.RequiredMode.REQUIRED)
    @NotNull(message = "创建时间起不能为空")
    private LocalDateTime createTimeStart;

    @Schema(description = "创建时间止（不含），必填，用于 infra_tag_result 分区裁剪。", requiredMode = Schema.RequiredMode.REQUIRED)
    @NotNull(message = "创建时间止不能为空")
    private LocalDateTime createTimeEnd;

    @Schema(description = "分区时间范围是否合法", hidden = true)
    @AssertTrue(message = "创建时间范围非法或超过 1 年")
    public boolean isCreateTimeRangeValid() {
        if (createTimeStart == null || createTimeEnd == null) {
            return true;
        }
        return !createTimeEnd.isBefore(createTimeStart)
                && !createTimeEnd.isAfter(createTimeStart.plusYears(1));
    }
}

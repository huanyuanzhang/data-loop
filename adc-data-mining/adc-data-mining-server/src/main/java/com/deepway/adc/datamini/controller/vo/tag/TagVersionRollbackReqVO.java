package com.deepway.adc.datamini.controller.vo.tag;

import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import lombok.Data;

/**
 * 基于驳回或废弃版本快照创建回滚草稿请求 VO。
 */
@Schema(description = "管理后台 - 标签树历史版本回滚 Request VO")
@Data
public class TagVersionRollbackReqVO {

    @Schema(description = "作为回滚基线的历史版本编码，来源版本状态只能是已驳回或已废弃。", requiredMode = Schema.RequiredMode.REQUIRED, example = "v1.0.0")
    @NotBlank(message = "目标历史版本编码不能为空")
    @Pattern(regexp = "^v\\d+\\.\\d+\\.\\d+$", message = "目标历史版本编码格式必须为 v1.0.0")
    private String targetVersionCode;
}

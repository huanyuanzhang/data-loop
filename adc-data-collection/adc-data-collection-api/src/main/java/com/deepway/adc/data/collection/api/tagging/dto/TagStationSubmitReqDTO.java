package com.deepway.adc.data.collection.api.tagging.dto;

import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import lombok.Data;

/**
 * 打标台提交作业 Request DTO。提交会先结算仍在进行中的打点，再把作业置为已提交。
 */
@Schema(description = "打标台 - 提交作业 Request DTO")
@Data
public class TagStationSubmitReqDTO {

    @Schema(description = "会话令牌", requiredMode = Schema.RequiredMode.REQUIRED)
    @NotBlank(message = "会话令牌不能为空")
    private String stationToken;

    @Schema(description = "备注")
    @Size(max = 512, message = "备注不能超过 512 个字符")
    private String remark;
}

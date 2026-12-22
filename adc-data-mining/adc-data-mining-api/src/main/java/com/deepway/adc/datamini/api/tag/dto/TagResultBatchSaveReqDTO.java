package com.deepway.adc.datamini.api.tag.dto;

import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotEmpty;
import lombok.Data;

import java.util.List;

/**
 * 批量创建实体标签结果 RPC 请求 DTO。
 */
@Data
public class TagResultBatchSaveReqDTO {

    @Schema(description = "待批量创建的打标结果列表。")
    @Valid
    @NotEmpty(message = "标签结果不能为空")
    private List<TagResultSaveReqDTO> results;
}

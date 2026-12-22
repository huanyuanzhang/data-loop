package com.deepway.adc.datamini.controller.vo.tag;

import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotEmpty;
import lombok.Data;

import java.util.List;

/**
 * 批量创建实体标签结果请求 VO。
 */
@Data
public class TagResultBatchSaveReqVO {

    @Schema(description = "待批量创建的打标结果列表。")
    @Valid
    @NotEmpty(message = "标签结果不能为空")
    private List<TagResultSaveReqVO> results;
}

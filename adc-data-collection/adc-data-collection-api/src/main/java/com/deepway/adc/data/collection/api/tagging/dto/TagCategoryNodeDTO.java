package com.deepway.adc.data.collection.api.tagging.dto;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

/**
 * 目录链节点 DTO。打标计划明细落库时，把标签所属目录从根到叶子的整条链快照成
 * {@code List<TagCategoryNodeDTO>}，面板据此还原多级目录树，不反查 mining 标签树。
 */
@Schema(description = "标签目录链节点 DTO")
@Data
public class TagCategoryNodeDTO {

    @Schema(description = "目录编码")
    private String categoryCode;

    @Schema(description = "目录名称")
    private String categoryName;
}

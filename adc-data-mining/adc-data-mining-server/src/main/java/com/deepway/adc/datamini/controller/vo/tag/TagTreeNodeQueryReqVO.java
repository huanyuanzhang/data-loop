package com.deepway.adc.datamini.controller.vo.tag;

import com.deepway.adc.framework.common.pojo.PageParam;
import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.NotBlank;
import lombok.Data;
import lombok.EqualsAndHashCode;

/**
 * 标签树直接下级目录查询请求 VO。
 */
@Schema(description = "管理后台 - 标签树直接下级目录查询 Request VO")
@Data
@EqualsAndHashCode(callSuper = true)
public class TagTreeNodeQueryReqVO extends PageParam {

    @Schema(description = "查询范围：CURRENT_CHANGE、ACTIVE、VERSION", requiredMode = Schema.RequiredMode.REQUIRED)
    @NotBlank(message = "标签树查询范围不能为空")
    private String scope;

    @Schema(description = "父目录编码，查询根目录时不传或传空字符串", example = "cate_road")
    private String parentCategoryCode;

    @Schema(description = "目录编码或名称关键字；传值时在整个查询范围内搜索")
    private String keyword;

    @Schema(description = "指定版本编码，scope 为 VERSION 时必填")
    private String tagTreeVersionCode;
}

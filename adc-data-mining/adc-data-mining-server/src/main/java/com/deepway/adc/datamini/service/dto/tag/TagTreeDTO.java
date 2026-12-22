package com.deepway.adc.datamini.service.dto.tag;

import lombok.Data;

import java.util.List;

/**
 * 标签树业务对象，承载版本快照、草稿物化和业务规则计算。
 */
@Data
public class TagTreeDTO {

    /** 标签树版本编码。 */
    private String versionCode;

    /** 标签树目录总数。 */
    private Integer totalCategories;

    /** 标签树标签总数。 */
    private Integer totalTags;

    /** 标签树根目录列表。 */
    private List<TagCategoryDTO> tree;
}

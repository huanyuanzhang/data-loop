package com.deepway.adc.datamini.service.dto.tag;

import lombok.Data;

import java.time.LocalDateTime;
import java.util.List;

/**
 * 标签目录业务对象，目录层级和标签挂载规则均基于该对象处理。
 */
@Data
public class TagCategoryDTO {

    private String parentCategoryCode;
    private String categoryCode;
    private String categoryName;
    private Integer level;
    private String categoryPath;
    private Integer sortOrder;
    private String description;
    private Integer status;
    private String creator;
    private LocalDateTime createTime;
    private String updater;
    private LocalDateTime updateTime;
    private List<TagCategoryDTO> children;
    private List<TagDefinitionDTO> tags;
}

package com.deepway.adc.datamini.service.dto.tag;

import lombok.Data;

import java.time.LocalDateTime;

/**
 * 标签定义业务对象，用于草稿编辑、差异计算和发布投影生成。
 */
@Data
public class TagDefinitionDTO {

    private String tagCode;
    private String tagName;
    private String categoryCode;
    private String tagPath;
    private String valueType;
    private Object valueConfig;
    private String valueUnit;
    private String description;
    private Integer status;
    private String creator;
    private LocalDateTime createTime;
    private String updater;
    private LocalDateTime updateTime;
}

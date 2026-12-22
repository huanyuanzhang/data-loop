package com.deepway.adc.data.management.controller.admin.layout.vo;

import lombok.Data;

import java.util.Date;

@Data
public class LayoutConfigVO {

    private Long id;

    private String userId;

    private String bagName;

    private String configName;

    private String configType;

    private String configJson;

    private String createBy;

    private Date createTime;

    private Date updateTime;
}

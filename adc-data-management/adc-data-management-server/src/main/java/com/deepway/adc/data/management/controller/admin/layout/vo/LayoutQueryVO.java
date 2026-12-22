package com.deepway.adc.data.management.controller.admin.layout.vo;


import lombok.Data;

@Data
public class LayoutQueryVO {

    private String configName;

    private String configType;

    private String bagName;

    private Integer page = 1;

    private Integer size = 10;

    private String userId;

    private String apiType = "inner";
}

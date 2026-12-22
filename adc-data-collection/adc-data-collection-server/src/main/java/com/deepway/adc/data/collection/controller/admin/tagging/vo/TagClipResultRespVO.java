package com.deepway.adc.data.collection.controller.admin.tagging.vo;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

import java.time.LocalDateTime;

/**
 * CLIP 详情中的标签结果 Response VO。
 */
@Schema(description = "管理后台 - CLIP 标签结果 Response VO")
@Data
public class TagClipResultRespVO {

    private Long id;
    private String entityType;
    private String entityId;
    private String entityVin;
    private String targetId;
    private String tagCode;
    private String tagName;
    private String valueType;
    private String valueUnit;
    private String tagValue;
    private Double tagValueNum;
    private Double confidence;
    private Long startTime;
    private Long endTime;
    private String source;
    private String sourceId;
    private String sourceExt;
    private String resultSource;
    private String tagTreeVersion;
    private Integer status;
    private String creator;
    private LocalDateTime createTime;
    private String updater;
    private LocalDateTime updateTime;
}

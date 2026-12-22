package com.deepway.adc.data.collection.controller.admin.tagging.vo;

import com.deepway.adc.framework.common.pojo.PageParam;
import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;
import lombok.EqualsAndHashCode;

/**
 * 人员访问码分页 Request VO。
 */
@Schema(description = "管理后台 - 人员访问码分页 Request VO")
@Data
@EqualsAndHashCode(callSuper = true)
public class TagAccessCodePageReqVO extends PageParam {

    @Schema(description = "打标人员姓名，模糊")
    private String tagger;

    @Schema(description = "码状态：1生效中，2已过期，3已停用")
    private Integer codeStatus;
}

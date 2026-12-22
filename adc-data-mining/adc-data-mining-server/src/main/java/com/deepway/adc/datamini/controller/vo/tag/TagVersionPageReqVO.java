package com.deepway.adc.datamini.controller.vo.tag;

import com.deepway.adc.framework.common.pojo.PageParam;
import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;
import lombok.EqualsAndHashCode;

/**
 * 标签树版本分页查询请求 VO。
 */
@Schema(description = "管理后台 - 标签树版本分页查询 Request VO")
@Data
@EqualsAndHashCode(callSuper = true)
public class TagVersionPageReqVO extends PageParam {

    @Schema(description = "版本号，按包含关系模糊匹配")
    private String versionCode;

    @Schema(description = "版本名称，按包含关系模糊匹配")
    private String versionName;

    @Schema(description = "版本状态：0草稿，1待审核，2已发布，3已驳回，4已废弃")
    private Integer status;

    @Schema(description = "是否为当前上线版本：1 是，0 否")
    private Integer isActive;
}

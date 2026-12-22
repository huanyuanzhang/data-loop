package com.deepway.adc.datamini.controller.vo.tag;

import com.deepway.adc.framework.common.pojo.PageParam;
import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.NotBlank;
import lombok.Data;
import lombok.EqualsAndHashCode;

/**
 * 标签修改记录分页查询请求 VO。
 *
 * <p>待确认列表（recordStatus=1）与修改历史共用，按创建时间倒序。</p>
 */
@Schema(description = "管理后台 - 标签修改记录分页查询 Request VO")
@Data
@EqualsAndHashCode(callSuper = true)
public class TagModifyPageReqVO extends PageParam {

    @Schema(description = "Clip 编号", requiredMode = Schema.RequiredMode.REQUIRED, example = "clip_E2521_1927")
    @NotBlank(message = "clipNo 不能为空")
    private String clipNo;

    @Schema(description = "记录状态：1待确认，2已生效，3已撤销；不传查全部")
    private Integer recordStatus;

    @Schema(description = "操作类型：1新增，2修改，3删除；不传查全部")
    private Integer operationType;
}

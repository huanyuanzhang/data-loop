package com.deepway.adc.datamini.controller.vo.tag;

import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotEmpty;
import lombok.Data;

import java.util.List;

/**
 * 标签修改批量提交请求 VO。
 *
 * <p>records 数组即本次提交的全部修改记录（单条为数组长度 1 的特例）。
 * 后端在单个数据库事务内逐条校验并写入：全部成功才提交，任一条失败整批回滚。</p>
 */
@Schema(description = "管理后台 - 标签修改批量提交 Request VO")
@Data
public class TagModifySubmitReqVO {

    @Schema(description = "修改记录列表", requiredMode = Schema.RequiredMode.REQUIRED)
    @NotEmpty(message = "提交记录不能为空")
    @Valid
    private List<TagModifySubmitItemVO> records;
}

package com.deepway.adc.datamini.controller.vo.tag;

import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import lombok.Data;

/**
 * 标签修改批量提交单条记录请求 VO。
 *
 * <p>起止时间为纳秒，以字符串传输（纳秒超出 JS Number 安全整数上限，防精度丢失）。</p>
 */
@Schema(description = "管理后台 - 标签修改批量提交单条记录 Request VO")
@Data
public class TagModifySubmitItemVO {

    @Schema(description = "Clip 编号", requiredMode = Schema.RequiredMode.REQUIRED, example = "clip_E2521_1927")
    @NotBlank(message = "clipNo 不能为空")
    private String clipNo;

    @Schema(description = "标签编码", requiredMode = Schema.RequiredMode.REQUIRED)
    @NotBlank(message = "tagCode 不能为空")
    private String tagCode;

    @Schema(description = "修改后的新值，CREATE/UPDATE 必填")
    private String tagValue;

    @Schema(description = "NUMBER 类型的数值，可空（为空时后端按 tagValue 解析）")
    private Double tagValueNum;

    @Schema(description = "修改/删除前的旧值（原始行定位键），UPDATE/DELETE 必传；ENUM 必须非空白，"
            + "NUMBER/BOOL 允许空串（valueless 折叠边界）；CREATE 忽略", example = "lane_line_solid")
    private String tagValueOld;

    @Schema(description = "值类型：ENUM / NUMBER / BOOL", requiredMode = Schema.RequiredMode.REQUIRED, example = "ENUM")
    @NotBlank(message = "valueType 不能为空")
    private String valueType;

    @Schema(description = "区间起始时间（纳秒字符串），必填（DELETE 传被删除目标的原区间）",
            example = "1731402588000000000")
    private String startTime;

    @Schema(description = "区间结束时间（纳秒字符串），必填（DELETE 传被删除目标的原区间）",
            example = "1731402598000000000")
    private String endTime;

    @Schema(description = "帧级目标标识，有 target 的标签必填，当前人工打标可空")
    private String targetId;

    @Schema(description = "操作类型：1新增，2修改，3删除", requiredMode = Schema.RequiredMode.REQUIRED, example = "1")
    @NotNull(message = "operationType 不能为空")
    private Integer operationType;

    @Schema(description = "修改原因", example = "模型漏检补打")
    private String remark;
}

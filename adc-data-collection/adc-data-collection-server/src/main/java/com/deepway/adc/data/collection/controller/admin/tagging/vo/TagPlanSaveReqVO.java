package com.deepway.adc.data.collection.controller.admin.tagging.vo;

import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import lombok.Data;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;

/**
 * 打标计划新增 / 修改 Request VO。
 *
 * <p>新增时不传 id；修改时必传 id，明细按 (plan_id, tag_code, tag_value) 复活式覆盖，
 * 保证 plan_item_id 稳定，历史记录的溯源不断链。</p>
 */
@Schema(description = "管理后台 - 打标计划新增/修改 Request VO")
@Data
public class TagPlanSaveReqVO {

    @Schema(description = "计划ID，修改时必填")
    private Long id;

    @Schema(description = "计划名称", requiredMode = Schema.RequiredMode.REQUIRED)
    @NotBlank(message = "计划名称不能为空")
    @Size(max = 128, message = "计划名称不能超过 128 个字符")
    private String planName;

    @Schema(description = "上线标签树版本编码，作为该计划下记录写结果的版本快照", requiredMode = Schema.RequiredMode.REQUIRED)
    @NotBlank(message = "标签树版本不能为空")
    @Size(max = 32, message = "标签树版本不能超过 32 个字符")
    private String tagTreeVersion;

    @Schema(description = "车辆白名单，打标人员只能从中选车", requiredMode = Schema.RequiredMode.REQUIRED)
    @NotEmpty(message = "车辆白名单不能为空")
    private List<String> vehicleScope;

    @Schema(description = "可打标日期范围起", requiredMode = Schema.RequiredMode.REQUIRED)
    @NotNull(message = "开始日期不能为空")
    private LocalDate dateFrom;

    @Schema(description = "可打标日期范围止", requiredMode = Schema.RequiredMode.REQUIRED)
    @NotNull(message = "结束日期不能为空")
    private LocalDate dateTo;

    @Schema(description = "计划关闭提醒时间，可空，不作为链接有效期")
    private LocalDateTime expireTime;

    @Schema(description = "备注")
    @Size(max = 512, message = "备注不能超过 512 个字符")
    private String remark;

    @Schema(description = "圈选的标签明细", requiredMode = Schema.RequiredMode.REQUIRED)
    @Valid
    @NotEmpty(message = "未圈选任何标签值")
    private List<TagPlanItemVO> items;
}

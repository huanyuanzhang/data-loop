package com.deepway.adc.datamini.controller.vo.mining;

import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import lombok.Data;

/**
 * 创建挖掘任务请求（6.1）
 * <p>
 * 入参不得携带 {@code sort}（快照不含分页/排序，C3/H9）与 {@code creator}
 * （Q3：一期 creator 服务端写死，入参一律忽略）——多余字段按 Jackson 默认忽略。
 */
@Data
@Schema(description = "创建挖掘任务请求")
public class MiningTaskCreateReqVO {

    @Schema(description = "任务名称", example = "高速场景挖掘任务")
    @NotBlank(message = "任务名称不能为空")
    @Size(max = 128, message = "任务名称最长 128 字符")
    private String name;

    @Schema(description = "备注", example = "用于挖掘高速场景数据")
    @Size(max = 512, message = "备注最长 512 字符")
    private String remark;

    @Schema(description = "条件快照（collectTime 必填）")
    @Valid
    @NotNull(message = "条件（condition）不能为空")
    private MiningTaskConditionSnapshotReqVO condition;
}

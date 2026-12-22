package com.deepway.adc.datamini.controller.vo.clip;

import com.deepway.adc.datamini.framework.validation.MaxConditionDepth;
import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.List;

/**
 * 标签命中首尾帧单查入参：一个 clipNo + 搜索接口同款查询条件。
 * <p>
 * 条件结构与 {@code /clips/query} 保持一致（collectTime / tagFilter），
 * 仅保留帧范围计算所需字段，去除 dataset / metadataFilter / page / sort；
 * 搜索接口不再批量回填首尾帧，需要时按 clipNo 逐个调用本接口。
 */
@Schema(description = "Clip 标签命中首尾帧查询请求")
@Data
@NoArgsConstructor
@AllArgsConstructor
public class TagFrameRangeReqVO {

    @Schema(description = "Clip 编号（只查这一个）", example = "E2520_0038")
    @NotBlank
    private String clipNo;

    @Schema(description = "采集时间范围（必填，与搜索接口一致）")
    @NotNull
    @Valid
    private TimeRangeReqVO collectTime;

    @Schema(description = "标签条件分组列表（组间 AND，组内 AND/OR 嵌套，与搜索接口一致）；为空时返回空列表")
    @Valid
    @MaxConditionDepth
    private List<ConditionGroupReqVO> tagFilter;
}

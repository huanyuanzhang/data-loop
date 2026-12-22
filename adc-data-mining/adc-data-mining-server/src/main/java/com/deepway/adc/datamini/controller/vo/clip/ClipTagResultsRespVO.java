package com.deepway.adc.datamini.controller.vo.clip;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.io.Serializable;
import java.util.List;

/**
 * Clip 标签结果明细按 clip 分组出参（POST /clips/tagResults/by/clipNos/tagCode）—
 * 一个 clipNo 一条，内含该 clip 的全部明细行（{@link ClipTagResultRespVO}）。
 */
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
@Schema(description = "Clip 标签结果明细（按 clipNo 分组）")
public class ClipTagResultsRespVO implements Serializable {

    @Schema(description = "Clip 业务编号", example = "E2520_0038")
    private String clipNo;

    @Schema(description = "该 clip 的标签结果明细行列表；无匹配行时为空数组")
    private List<ClipTagResultRespVO> results;
}
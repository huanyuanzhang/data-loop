package com.deepway.adc.datamini.controller.vo.clip;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.io.Serializable;

/**
 * Clip 标签结果明细行出参（POST /clips/tagResults/by/clipNos/tagCode）— {@code infra_tag_result}
 * 按 clipNo + tagCode（+ 可选 tagValue）过滤后的明细行，一行一条，不做分组 / 切段；
 * start_time / end_time 归一化为纳秒并按 clip 对齐帧对齐。
 */
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
@Schema(description = "Clip 标签结果明细行")
public class ClipTagResultRespVO implements Serializable {

    @Schema(description = "标签编码", example = "tag_ego_speed")
    private String tagCode;

    @Schema(description = "标签名称", example = "自车速度")
    private String tagName;

    @Schema(description = "目标物ID", example = "22003")
    private String targetId;

    @Schema(description = "标签值类型", example = "NUMBER")
    private String valueType;

    @Schema(description = "标签值", example = "80.5")
    private String tagValue;

    @Schema(description = "结果来源", example = "RULE")
    private String resultSource;

    @Schema(description = "层级：CLIP（clip 级）/ FRAME（帧级）；统计表有分组但明细无段时为 null", example = "FRAME")
    private String level;

    @Schema(description = "开始时间（纳秒 ts，字符串避免前端 JS 精度丢失）：已按 clip 对齐帧归一化——"
            + "FRAME 行落帧（漂移就近吸附到最近帧），CLIP 行区间首向外取帧（null 退化为帧 1）；"
            + "无对齐帧时仅做毫秒/纳秒单位归一化", example = "1789450034487306000")
    private String startTime;

    @Schema(description = "结束时间（纳秒 ts，字符串）：对齐口径同 startTime——CLIP 行区间尾向外取帧"
            + "（null 退化为帧 N），FRAME 行同 start；无对齐帧时仅单位归一化", example = "1789450094187306000")
    private String endTime;
}
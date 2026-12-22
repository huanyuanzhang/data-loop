package com.deepway.adc.datamini.controller.vo.clip;

import com.deepway.adc.datamini.dal.mapper.tag.dto.TagCodeValue;
import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.NotEmpty;
import lombok.Data;

import java.util.List;

/**
 * Clip 标签结果明细批量查询入参（POST /clips/tagResults/by/clipNos/tagCode）。
 * <p>
 * clipNos 去重（保持首次出现顺序）后上限 500 个；tagCode/tagValue 非空时并入
 * tagCodeValues，合并去重后组合上限 100 个。上限校验均在 Service 侧（抛 30010）。
 */
@Data
@Schema(description = "Clip 标签结果明细批量查询请求")
public class ClipTagResultQueryReqVO {

    @Schema(description = "Clip 业务编号列表（必填，去重后最多 500 个；不存在的编号跳过）")
    @NotEmpty(message = "clipNos 不能为空")
    private List<String> clipNos;

    @Schema(description = "标签编码（可选，旧单组合字段；非空时与 tagValue 一起并入 tagCodeValues，为空时 tagValue 忽略）")
    private String tagCode;

    @Schema(description = "标签值（可空，空串视为空，不做值过滤；仅随 tagCode 生效）")
    private String tagValue;

    @Schema(description = "标签编码+标签值组合列表（可选，与 tagCode/tagValue 合并去重后最多 100 个；"
            + "组合内 tagValue 可空表示该 tagCode 不过滤值，组合间为 OR 并集；与 tagCode 不能同时为空）")
    private List<TagCodeValue> tagCodeValues;
}
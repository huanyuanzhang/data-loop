package com.deepway.adc.datamini.controller.vo.clip;

import com.deepway.adc.datamini.enums.ClipQuerySourceEnum;
import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import lombok.Data;
import lombok.EqualsAndHashCode;
import lombok.NoArgsConstructor;
import lombok.ToString;

import java.util.List;

/**
 * 统一查询入参
 * <p>
 * 条件部分见 {@link ClipQueryConditionReqVO}；本类追加分页、排序与查询来源。
 * tagFilter 为分组列表：每个元素是一个独立条件组（组内 AND/OR 嵌套），组间为 AND 关系（求交）。
 * 分组边界在 frame 维度查询时保留——同组条件在同一查询中组合，组间分别查询后求交，
 * 避免所有条件行级 AND 一起下推导致跨组（如 EGO 与 TARGET）数据查不出来。
 */
@Schema(description = "Clip 统一查询请求")
@Data
@NoArgsConstructor
@EqualsAndHashCode(callSuper = true)
@ToString(callSuper = true)
public class ClipQueryReqVO extends ClipQueryConditionReqVO {

    @Schema(description = "分页参数（必填）")
    @Valid
    @NotNull
    private PageReqVO page;

    @Schema(description = "排序条件列表")
    private List<SortReqVO> sort;

    @Schema(description = "查询来源：MINING_SEARCH=挖掘检索，DATASET=数据集，EXPORT=检索导出；"
            + "数据集与检索导出不返回标签信息，不传时按挖掘检索处理")
    private ClipQuerySourceEnum querySource;

    public ClipQueryReqVO(TimeRangeReqVO collectTime, DatasetRefReqVO dataset, MetadataFilterReqVO metadataFilter,
                          List<ConditionGroupReqVO> tagFilter, List<String> resultSources,
                          PageReqVO page, List<SortReqVO> sort, ClipQuerySourceEnum querySource) {
        super(collectTime, dataset, metadataFilter, tagFilter, resultSources);
        this.page = page;
        this.sort = sort;
        this.querySource = querySource;
    }
}

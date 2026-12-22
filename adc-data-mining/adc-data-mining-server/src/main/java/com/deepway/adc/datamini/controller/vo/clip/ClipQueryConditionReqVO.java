package com.deepway.adc.datamini.controller.vo.clip;

import com.deepway.adc.datamini.framework.validation.MaxConditionDepth;
import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.List;

/**
 * Clip 查询条件入参（/query、/statistics、/clipNoList 共用的条件部分）
 * <p>
 * tagFilter 为分组列表：每个元素是一个独立条件组（组内 AND/OR 嵌套），组间为 AND 关系（求交）。
 */
@Schema(description = "Clip 查询条件请求")
@Data
@NoArgsConstructor
@AllArgsConstructor
public class ClipQueryConditionReqVO {

    @Schema(description = "采集时间范围（必填）")
    @NotNull
    private TimeRangeReqVO collectTime;

    @Schema(description = "数据集引用（datasetId 与 versionId 必须同时传入）")
    @Valid
    private DatasetRefReqVO dataset;

    @Schema(description = "Metadata 过滤条件")
    @Valid
    private MetadataFilterReqVO metadataFilter;

    @Schema(description = "标签条件分组列表（组间 AND，组内 AND/OR 嵌套）")
    @Valid
    @MaxConditionDepth
    private List<ConditionGroupReqVO> tagFilter;

    @Schema(description = "打标来源编码列表（TagResultSourceEnum code，多选 IN；空/不传=不过滤）")
    private List<String> resultSources;
}

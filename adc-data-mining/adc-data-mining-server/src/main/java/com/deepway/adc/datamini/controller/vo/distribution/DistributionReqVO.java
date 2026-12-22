package com.deepway.adc.datamini.controller.vo.distribution;

import com.deepway.adc.datamini.controller.vo.clip.ClipQueryReqVO;
import com.deepway.adc.datamini.controller.vo.clip.ConditionGroupReqVO;
import com.deepway.adc.datamini.controller.vo.clip.MetadataFilterReqVO;
import com.deepway.adc.datamini.controller.vo.clip.TimeRangeReqVO;
import com.deepway.adc.datamini.enums.DistributionTypeEnum;
import com.deepway.adc.datamini.framework.validation.MaxConditionDepth;
import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import lombok.Data;

import java.util.List;

/**
 * 分布统计入参
 * <p>
 * tagFilter 为分组列表（同 {@link ClipQueryReqVO#getTagFilter()}）：组间 AND（求交），
 * 组内保留自身 AND/OR 结构。
 */
@Data
@Schema(description = "分布统计请求")
public class DistributionReqVO {

    @Schema(description = "采集时间范围（必填）")
    @NotNull
    private TimeRangeReqVO collectTime;

    @Schema(description = "Metadata 过滤条件")
    @Valid
    private MetadataFilterReqVO metadataFilter;

    @Schema(description = "标签条件分组列表（组间 AND，组内 AND/OR 嵌套）")
    @Valid
    @MaxConditionDepth
    private List<ConditionGroupReqVO> tagFilter;

    @Schema(description = "打标来源编码列表（TagResultSourceEnum code，多选 IN；空/不传=不过滤）")
    private List<String> resultSources;

    @Schema(description = "分布类型")
    private DistributionTypeEnum distributionType;

    @Schema(description = "分布桶规格")
    private BucketSpecReqVO bucketSpec;
}

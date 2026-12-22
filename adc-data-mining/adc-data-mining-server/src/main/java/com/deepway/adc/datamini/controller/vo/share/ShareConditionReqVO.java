package com.deepway.adc.datamini.controller.vo.share;

import com.deepway.adc.datamini.controller.vo.clip.ClipQueryReqVO;
import com.deepway.adc.datamini.controller.vo.clip.ConditionGroupReqVO;
import com.deepway.adc.datamini.controller.vo.clip.MetadataFilterReqVO;
import com.deepway.adc.datamini.framework.validation.MaxConditionDepth;
import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.Valid;
import lombok.Data;

import java.util.List;

/**
 * 短链条件分享请求
 * <p>
 * tagFilter 为分组列表（同 {@link ClipQueryReqVO#getTagFilter()}）：组间 AND（求交），
 * 组内保留自身 AND/OR 结构；分享回放后可直接用于查询入参。
 */
@Data
@Schema(description = "短链条件分享请求")
public class ShareConditionReqVO {

    @Schema(description = "分享条件名称", example = "高速场景-自车速度>80")
    private String name;

    @Schema(description = "标签条件分组列表（组间 AND，组内 AND/OR 嵌套）")
    @Valid
    @MaxConditionDepth
    private List<ConditionGroupReqVO> tagFilter;

    @Schema(description = "Metadata 过滤条件")
    @Valid
    private MetadataFilterReqVO metadataFilter;
}

package com.deepway.adc.datamini.controller.vo.tagger;

import com.deepway.adc.datamini.config.TaggerProperties;
import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

import java.util.List;

/**
 * 表单字典响应：平台侧已知流水线元信息 + 来源类型枚举（供适用范围下拉）
 */
@Data
@Schema(description = "Tagger 表单字典响应")
public class TaggerPipelineMetadataRespVO {

    @Schema(description = "平台侧已知流水线元信息列表（F2 只读同步，供绑定管理选择 pipeline_id）")
    private List<TaggerProperties.KnownPipeline> pipelines;

    @Schema(description = "来源类型枚举名称列表（供适用范围下拉；首位 ALL 表示适用全部来源类型，其余为 SourceType 枚举值）")
    private List<String> sourceTypes;
}

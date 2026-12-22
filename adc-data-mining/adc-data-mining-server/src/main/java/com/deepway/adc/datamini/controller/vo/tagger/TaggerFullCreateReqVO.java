package com.deepway.adc.datamini.controller.vo.tagger;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

import java.time.LocalDateTime;
import java.util.List;

/**
 * Tagger 一站式创建请求（G1 新建表单；基础信息 + 版本登记/激活 + 流水线绑定 + 适用范围 + 初始标签清单，单事务完成）
 * <p>
 * 仅用于初始建档：version / pipelineId / scopes / tags 均可缺省；创建后的部分新增/调整仍走各自单项接口。
 * 标签清单（tagger_tag）与建档同事务写入，校验口径与 /taggerTag/save 完全一致。
 */
@Data
@Schema(description = "Tagger 一站式创建请求")
public class TaggerFullCreateReqVO {

    @Schema(description = "业务唯一码（如 weather），必填", example = "weather")
    private String taggerCode;

    @Schema(description = "显示名", example = "天气标签器")
    private String taggerName;

    @Schema(description = "责任人", example = "zhangsan")
    private String owner;

    @Schema(description = "说明")
    private String description;

    @Schema(description = "初始绑定流水线（可空；空则创建后再走 /tagger/bind）", example = "pipeline-001")
    private String pipelineId;

    @Schema(description = "初始版本登记（可空；不传则创建后再走 /taggerVersion/register）")
    private VersionItem version;

    @Schema(description = "初始适用规则（可空；不传则创建后再走 /taggerScope/save）")
    private List<ScopeItem> scopes;

    @Schema(description = "初始标签清单（可空；不传则创建后再走 /taggerTag/save。传入时按发布标签树整批校验，不合法整单回滚）")
    private List<TaggerTagItemReqVO> tags;

    /** 初始版本登记项 */
    @Data
    @Schema(description = "初始版本登记项")
    public static class VersionItem {

        @Schema(description = "版本号（如 v1.4），提供本项时必填", example = "v1.4")
        private String version;

        @Schema(description = "变更说明（人工填，用于追溯）")
        private String releaseNote;

        @Schema(description = "登记后是否立即激活（缺省 true；false 时保持 DEPRECATED）", example = "true")
        private Boolean activate;
    }

    /** 初始适用规则项 */
    @Data
    @Schema(description = "初始适用规则项")
    public static class ScopeItem {

        @Schema(description = "适用来源类型（必填）", example = "ADC")
        private String sourceType;

        @Schema(description = "是否启用（NULL 视为 false）", example = "true")
        private Boolean enabled;

        @Schema(description = "生效时间窗起（NULL = 不限）")
        private LocalDateTime effectiveFrom;

        @Schema(description = "生效时间窗止（NULL = 不限）")
        private LocalDateTime effectiveTo;
    }
}

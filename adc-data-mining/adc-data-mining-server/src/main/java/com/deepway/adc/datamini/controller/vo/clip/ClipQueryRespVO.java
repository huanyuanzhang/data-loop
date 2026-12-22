package com.deepway.adc.datamini.controller.vo.clip;

import com.fasterxml.jackson.annotation.JsonInclude;
import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.List;

/**
 * 查询响应
 */
@Schema(description = "Clip 查询响应")
@Data
@NoArgsConstructor
public class ClipQueryRespVO {

    @Schema(description = "查询唯一标识")
    private String queryId;

    @Schema(description = "Clip 列表")
    private List<ClipRespVO> clips;

    @Schema(description = "分页信息")
    private PageInfoRespVO pageInfo;

    @Schema(description = "数据源执行明细")
    private List<SourceExecutionDetailRespVO> sourceExecutions;

    @Schema(description = "错误信息列表")
    private List<ErrorInfoRespVO> errors;

    @Schema(description = "告警信息列表")
    private List<WarningInfoRespVO> warnings;

    /** 仅配置 dataclip.query.engine.sql-trace-enabled=true 且执行了标签查询时返回 */
    @Schema(description = "首批标签查询实际执行的 SQL（参数已内联，仅供验证数据）")
    @JsonInclude(JsonInclude.Include.NON_NULL)
    private String tagQuerySql;

    @Schema(description = "是否可查询条件命中首尾帧（COMBINE 表模式且请求含可计算标签条件时为 true）；" +
            "true 时前端可展示入口按钮，按 clipNo 调 POST /clips/tagHitFrameRange 获取首尾帧数据")
    private boolean tagFrameRangeAvailable;

    public ClipQueryRespVO(String queryId, List<ClipRespVO> clips, PageInfoRespVO pageInfo,
                           List<SourceExecutionDetailRespVO> sourceExecutions, List<ErrorInfoRespVO> errors,
                           List<WarningInfoRespVO> warnings) {
        this.queryId = queryId;
        this.clips = clips;
        this.pageInfo = pageInfo;
        this.sourceExecutions = sourceExecutions;
        this.errors = errors;
        this.warnings = warnings;
    }

}

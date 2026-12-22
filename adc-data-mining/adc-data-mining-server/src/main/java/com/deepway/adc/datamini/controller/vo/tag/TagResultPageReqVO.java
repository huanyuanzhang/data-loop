package com.deepway.adc.datamini.controller.vo.tag;

import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import lombok.Data;

import java.time.LocalDateTime;

/**
 * 实体标签结果游标翻页查询请求 VO。
 *
 * <p>不再使用 pageNo/total 翻页，改为游标翻页：首页不传 cursor，翻页时回传上一页响应里的
 * nextCursor/prevCursor 并指明 direction。过滤条件每页都要原样带上，后端不保存翻页状态。</p>
 *
 * <p>检索条件只保留实体类型、实体 ID、结果来源和创建时间范围四项，全部精确匹配，不支持模糊查询。
 * 收窄的原因：结果表两亿多行，模糊匹配会让 entity_id 前导索引失效退化成全分区扫描。</p>
 */
@Data
public class TagResultPageReqVO {

    @Schema(description = "每页条数。", requiredMode = Schema.RequiredMode.REQUIRED, example = "10")
    @NotNull(message = "每页条数不能为空")
    @Min(value = 1, message = "每页条数最小值为 1")
    @Max(value = 200, message = "每页条数最大值为 200")
    private Integer pageSize = 10;

    @Schema(description = "翻页游标，首页不传；翻下一页传上页的 nextCursor，翻上一页传当前页的 prevCursor。")
    private String cursor;

    @Schema(description = "翻页方向：NEXT-下一页、PREV-上一页；不传按 NEXT 处理。", example = "NEXT")
    @Pattern(regexp = "^(?:\\s*|NEXT|PREV)$", message = "翻页方向必须为空或为 NEXT、PREV")
    private String direction;

    @Schema(description = "被打标实体类型，精确匹配。")
    private String entityType;

    @Schema(description = "实体 ID，精确匹配。")
    private String entityId;

    @Schema(description = "结果来源，取值为 TagResultSourceEnum 的 code，精确匹配。")
    private String resultSource;

    @Schema(description = "创建时间范围起点，用于结果表分区裁剪。", requiredMode = Schema.RequiredMode.REQUIRED)
    @NotNull(message = "创建时间范围起点不能为空")
    private LocalDateTime createTimeStart;

    @Schema(description = "创建时间范围终点，用于结果表分区裁剪，单次查询范围不能超过一年。", requiredMode = Schema.RequiredMode.REQUIRED)
    @NotNull(message = "创建时间范围终点不能为空")
    private LocalDateTime createTimeEnd;
}

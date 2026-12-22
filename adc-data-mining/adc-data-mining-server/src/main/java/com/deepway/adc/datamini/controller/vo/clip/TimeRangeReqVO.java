package com.deepway.adc.datamini.controller.vo.clip;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.io.Serializable;

/**
 * 时间范围
 * <p>
 * 两种形态互斥（days 非空 = 相对时间，否则固定范围）：
 * <ol>
 *   <li>固定范围：{@code start}/{@code end}（ISO 8601 时间戳），在线检索与挖掘任务共用，回显具体日期；</li>
 *   <li>相对时间：{@code days}（近 N 天，仅挖掘任务使用），不持久化具体日期、不回显到检索主页面，
 *       执行时以执行当日为终点物化为固定范围（见 {@code DtRangeResolver.materialize}）。</li>
 * </ol>
 */
@Schema(description = "时间范围（固定范围 start/end 与相对时间 days 二选一）")
@Data
@NoArgsConstructor
@AllArgsConstructor
public class TimeRangeReqVO implements Serializable {

    @Schema(description = "开始时间（ISO 8601 时间戳）", example = "2025-01-01T00:00:00Z")
    private String start;

    @Schema(description = "结束时间（ISO 8601 时间戳）", example = "2025-01-31T23:59:59Z")
    private String end;

    @Schema(description = "相对时间模式：近 N 天；null = 固定范围模式（start/end）", example = "7")
    private Integer days;
}

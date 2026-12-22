package com.deepway.adc.datamini.service.adapter.tagging;

import com.deepway.adc.datamini.controller.vo.clip.TimeRangeReqVO;
import org.springframework.stereotype.Component;

import java.time.LocalDate;
import java.time.format.DateTimeFormatter;

/**
 * dt 分区范围解析（R1 / 设计文档 2.10）— 把 collectTime 派生为标签表分区范围
 * <p>
 * dtStart = date(collectTime.start)，dtEnd = date(collectTime.end)，闭区间下推。
 * 日期格式对齐物理表 dt 列（yyyyMMdd，附录 A.0.6 确认后固定为常量，如有出入仅需改此处）。
 * <p>
 * collectTime 支持两种形态：固定范围（start/end）与相对时间（days，近 N 天，仅挖掘任务使用）。
 * 相对时间在 {@link #materialize} 中以执行当日为终点物化为固定范围后再派生 dt。
 * <p>
 * collectTime 缺失时返回 null，调用方必须拒绝查询 —— 缺 dt 条件下发即全表扫
 * （等价于阻塞项 1 的事故），绝不允许。
 */
@Component
public class DtRangeResolver {

    /** 物理表 dt 列格式（SelectDB 分区列惯例 yyyyMMdd） */
    private static final DateTimeFormatter DT_FORMAT = DateTimeFormatter.ofPattern("yyyyMMdd");

    /** ISO 日期格式（相对时间物化后的 start/end 用 yyyy-MM-dd，parseDate 取前 10 位兼容） */
    private static final DateTimeFormatter ISO_DATE_FMT = DateTimeFormatter.ISO_LOCAL_DATE;

    /**
     * 相对时间物化：days 非空时以 baseDate（执行当日）为终点向前推 N 天，物化为固定范围
     * [baseDate - (N-1), baseDate]（闭区间共 N 天，含执行当日）；固定范围或 null 原样返回。
     * <p>
     * 物化结果的 days 置 null，之后整条链路（引擎/适配器/在线检索）按固定范围处理，无需感知相对时间；
     * 挖掘任务执行时以轮次行 startTime（派发时刻）为 baseDate，保证同一轮内每页范围一致。
     *
     * @param collectTime 原始采集时间（可为 null / 固定范围 / 相对时间）
     * @param baseDate    执行当日（相对时间终点）
     * @return 物化后的固定范围（days 置 null）；输入 null 时原样返回 null
     */
    public TimeRangeReqVO materialize(TimeRangeReqVO collectTime, LocalDate baseDate) {
        if (collectTime == null || collectTime.getDays() == null || collectTime.getDays() <= 0) {
            return collectTime;
        }
        LocalDate start = baseDate.minusDays(collectTime.getDays() - 1L);
        return new TimeRangeReqVO(start.format(ISO_DATE_FMT), baseDate.format(ISO_DATE_FMT), null);
    }

    /**
     * 由 collectTime 派生 [dtStart, dtEnd]；collectTime 或起止时间为空时返回 null（调用方拒绝，不得全表扫）
     *
     * @param collectTime 入参时间范围（可为 null；相对时间按当前日物化，正常链路应在调用前先物化）
     * @return dt 分区闭区间；缺失时 null
     */
    public DtRange resolve(TimeRangeReqVO collectTime) {
        TimeRangeReqVO fixed = materialize(collectTime, LocalDate.now());
        if (fixed == null || isBlank(fixed.getStart()) || isBlank(fixed.getEnd())) {
            return null;
        }
        LocalDate start = parseDate(fixed.getStart());
        LocalDate end = parseDate(fixed.getEnd());
        if (start == null || end == null) {
            return null;
        }
        // 闭区间：起止倒置时对调，保证下推范围非空
        if (start.isAfter(end)) {
            LocalDate tmp = start;
            start = end;
            end = tmp;
        }
        return new DtRange(start.format(DT_FORMAT), end.format(DT_FORMAT));
    }

    private boolean isBlank(String s) {
        return s == null || s.isBlank();
    }

    /**
     * ISO 8601 时间戳取日期部分解析；解析失败返回 null
     */
    private LocalDate parseDate(String iso) {
        try {
            return LocalDate.parse(iso.substring(0, 10));
        } catch (Exception e) {
            return null;
        }
    }

    /**
     * dt 分区闭区间
     */
    public record DtRange(String dtStart, String dtEnd) {
    }
}

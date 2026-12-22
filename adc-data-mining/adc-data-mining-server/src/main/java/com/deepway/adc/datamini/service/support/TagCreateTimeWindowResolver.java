package com.deepway.adc.datamini.service.support;

import com.deepway.adc.datamini.dal.mapper.selectdb.dto.ClipTagDateDO;
import com.deepway.adc.datamini.dal.mapper.tag.dto.CreateTimeWindow;
import com.deepway.adc.datamini.enums.QueryEngineErrorCodeEnum;
import com.deepway.adc.datamini.repository.selectdb.ClipTagDateRepository;
import com.deepway.adc.datamini.service.dto.query.GuardedResult;
import com.deepway.adc.framework.common.exception.ServiceException;
import jakarta.annotation.Resource;
import lombok.extern.slf4j.Slf4j;
import org.apache.commons.lang3.StringUtils;
import org.springframework.stereotype.Component;

import java.time.LocalDate;
import java.time.YearMonth;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.List;
import java.util.TreeSet;

/**
 * 结果表 create_time 分区窗口解析器（标签汇总与修改记录确认写回共用）。
 *
 * <p>结果表 {@code infra_tag_result} 按 create_time 分区，任何查询都必须带分区窗口：
 * 数仓「Clip 标签生成日期汇总」（{@code v_dwd_clip_tag_date}）取 tag_date →
 * 解析为 {@link YearMonth} 集合（恒含当月，兜底数仓 T+1 延迟）→ 相邻月合并 →
 * 裸左闭右开 {@link CreateTimeWindow} 列表。SQL 逐 OR 分支渲染
 * {@code create_time >= ? AND create_time < ?}，不在 SQL 内做日期运算，分区裁剪逐分支生效。</p>
 *
 * <p>包守卫（{@code clip-tag-summary} 数据源），熔断/超时失败不做任何查库降级，直接抛错误码。</p>
 */
@Component
@Slf4j
public class TagCreateTimeWindowResolver {

    /** 守卫数据源名，与 application.yml 的 dataclip.query.circuit-breaker.per-source 同名 */
    private static final String SOURCE_NAME = "clip-tag-summary";

    @Resource
    private ClipTagDateRepository clipTagDateRepository;
    @Resource
    private QueryExecutor queryExecutor;

    /**
     * 单 clip 分区窗口：月份集合恒含当月（当月首次人工修改的数据可能不在数仓日期集合中），
     * 叠加 tag_date 收敛出的月份后相邻月合并。包守卫，失败不降级。
     */
    public List<CreateTimeWindow> resolve(String clipNo) {
        GuardedResult<String> guarded = queryExecutor.executeGuarded(SOURCE_NAME,
                () -> clipTagDateRepository.selectTagDateByClipNo(clipNo));
        ensureSourceSuccess(guarded);
        TreeSet<YearMonth> months = new TreeSet<>();
        months.add(YearMonth.now());
        collectTagDateMonths(clipNo, guarded.value(), months);
        return mergeMonthsToWindows(months);
    }

    /**
     * 批量分区窗口（并集）：一次 IN 取回多 clip 的 tag_date，所有 clip 的月份取并集（恒含当月）
     * 后统一相邻月合并，供批量 IN 扫描共用一组窗口。
     *
     * <p>并集取舍：跨 clip 月份并集的裁剪粒度粗于单 clip（批次跨月很广时窗口变宽），但恒不劣于无窗口；
     * 数仓缺行的 clip 自然不贡献月份。一次 IN，禁止逐 clip 查库形成 N+1。包守卫，失败不降级。</p>
     */
    public List<CreateTimeWindow> resolveBatch(List<String> clipNos) {
        GuardedResult<List<ClipTagDateDO>> guarded = queryExecutor.executeGuarded(SOURCE_NAME,
                () -> clipTagDateRepository.selectTagDateByClipNos(clipNos));
        ensureSourceSuccess(guarded);
        TreeSet<YearMonth> months = new TreeSet<>();
        months.add(YearMonth.now());
        if (guarded.value() != null) {
            for (ClipTagDateDO row : guarded.value()) {
                collectTagDateMonths(row.getClipId(), row.getTagDate(), months);
            }
        }
        return mergeMonthsToWindows(months);
    }

    /**
     * tag_date 原文（去重、逗号分隔、乱序，如 {@code 2026-09-01,2026-09-14}）逐元素解析为
     * {@link YearMonth} 收敛进 months；空白元素跳过，非 yyyy-MM-dd 元素跳过并 WARN，不因脏数据整链失败。
     */
    private void collectTagDateMonths(String clipNo, String tagDate, TreeSet<YearMonth> months) {
        if (StringUtils.isBlank(tagDate)) {
            return;
        }
        for (String item : tagDate.split(",")) {
            if (StringUtils.isBlank(item)) {
                continue;
            }
            try {
                months.add(YearMonth.from(LocalDate.parse(item.trim())));
            } catch (DateTimeParseException e) {
                log.warn("[tag-create-time-window] clipNo={} tag_date 含非 yyyy-MM-dd 元素，已跳过：{}", clipNo, item);
            }
        }
    }

    /**
     * 月份集合（{@link TreeSet} 升序）相邻月合并成裸左闭右开窗口以减少 OR 分支；边界全部在 Java 侧用
     * {@link YearMonth} 计算，SQL 只渲染区间，保证每个 OR 分支都直接约束分区键、分区裁剪逐分支生效。
     * months 恒含当月故非空，返回至少一个窗口。
     */
    private static List<CreateTimeWindow> mergeMonthsToWindows(TreeSet<YearMonth> months) {
        List<CreateTimeWindow> windows = new ArrayList<>();
        YearMonth windowStart = null;
        YearMonth previous = null;
        for (YearMonth month : months) {
            if (windowStart == null) {
                windowStart = month;
            } else if (!previous.plusMonths(1).equals(month)) {
                windows.add(toWindow(windowStart, previous));
                windowStart = month;
            }
            previous = month;
        }
        windows.add(toWindow(windowStart, previous));
        return windows;
    }

    /** 月份闭区间 [start, endInclusive] → create_time 左闭右开窗口 [start 首日 00:00, end 次月首日 00:00) */
    private static CreateTimeWindow toWindow(YearMonth start, YearMonth endInclusive) {
        return new CreateTimeWindow(start.atDay(1).atStartOfDay(), endInclusive.plusMonths(1).atDay(1).atStartOfDay());
    }

    /**
     * guarded 失败（熔断打开 / 超时 / 查询异常）→ 抛对应错误码，不做任何查库降级。
     * 错误码复用既有 {@link QueryEngineErrorCodeEnum}，不新增。
     */
    private void ensureSourceSuccess(GuardedResult<?> guarded) {
        if (guarded.success()) {
            return;
        }
        String error = guarded.error();
        QueryEngineErrorCodeEnum errorCode = QueryEngineErrorCodeEnum.matchError(error)
                .orElse(QueryEngineErrorCodeEnum.SOURCE_UNAVAILABLE);
        log.error("[tag-create-time-window] 数据源查询失败，不做查库降级：{}", error);
        throw new ServiceException(Integer.valueOf(errorCode.getValue()),
                errorCode.getDescription() + "：" + errorCode.detail(error));
    }
}
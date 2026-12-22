package com.deepway.adc.datamini.repository.query.tag;

import com.deepway.adc.datamini.controller.vo.clip.GtPreheatStatusConditionReqVO;
import com.deepway.adc.datamini.enums.DirectionEnum;

import java.util.List;

/**
 * Tag 搜索入参 — 不可变
 * <p>
 * 支持统一宽表搜索与 stats 统计两种场景。clip/frame 已合并查询，不再区分模式。
 */
public record TagSearchQuery(
        String searchScheme,                      // tag_only / stats（预留策略选择）
        String tagWhereClause,                    // 统一宽表：tag 条件 WHERE 片段（含 #{} 占位符）
        List<Object> tagValues,                   // tagWhereClause 中 #{query.tagValues[i]} 占位符对应的值
        String cursor,                            // 游标分页（预留）
        Integer limit,                            // 分页大小，默认 50
        Integer offset,                           // 分页偏移量
        // 跨源过滤下推
        List<String> clipIds,                     // 预过滤 clipId 集合
        // stats 模式
        String groupBy,                           // tag_value / tag_code / tag_value_combo
        List<String> groupTags,
        List<String> groupColumns,                // stats 模式：DWD 扁平列标记（"tag_code,tag_value"）
        String dtStart,                           // dt 分区范围起（由 collectTime 派生，R1），缺失时禁止下发
        String dtEnd,                             // dt 分区范围止（由 collectTime 派生，R1）
        // 双向游标（cursor 按方向渲染）：PREV 反向（&lt; / &lt;=，DESC），NEXT 正向（&gt; / &gt;=，ASC）；null 视为 NEXT
        DirectionEnum direction,
        // true → 内部循环游标含等号（&gt;= / &lt;=）；null/false → 外部翻页锚点严格比较（&gt; / &lt;）
        Boolean cursorInclusive,
        // 数据集引用（仅统一宽表查询路径使用，datasetId 非空时追加 clip_id IN 子查询）
        Long datasetId,
        Long versionId,
        // 数据集条目预热状态过滤（仅 dataset 子查询生效时渲染）：clip 预热状态多选；GT 预热条件项间 OR
        List<String> clipPreheatStatusList,
        List<GtPreheatStatusConditionReqVO> gtPreheatStatusList,
        // 仅版本增量（仅 dataset 子查询生效时渲染）：onlyVersionIncrement=true 时追加 create_time > versionReleaseTime
        Boolean onlyVersionIncrement,
        String versionReleaseTime,
        // Clip 编号过滤（metadataFilter.clipNo 下推，仅统一宽表查询路径使用，非空时追加 clip_id 过滤）
        String clipNoFilter,
        // true → clipNoFilter 长度=60（完整 clip_id），按 clip_id 精确等值；null/false → LIKE '%…%'
        Boolean clipNoExact,
        // Clip 编号批量过滤（metadataFilter.clipNos 下推，仅统一宽表查询路径使用，精确 IN；空=不过滤）
        List<String> clipNos,
        // 打标来源过滤（result_source IN，仅统一宽表查询路径使用；空=不过滤，调用方负责预校验与归一化）
        List<String> resultSources
) {

    /** 兼容无打标来源过滤的构造（stats 等不消费该字段的链路）。 */
    public TagSearchQuery(String searchScheme, String tagWhereClause, List<Object> tagValues,
                          String cursor, Integer limit, Integer offset,
                          List<String> clipIds, String groupBy, List<String> groupTags,
                          List<String> groupColumns, String dtStart, String dtEnd,
                          DirectionEnum direction, Boolean cursorInclusive,
                          Long datasetId, Long versionId,
                          List<String> clipPreheatStatusList,
                          List<GtPreheatStatusConditionReqVO> gtPreheatStatusList,
                          Boolean onlyVersionIncrement, String versionReleaseTime,
                          String clipNoFilter, Boolean clipNoExact) {
        this(searchScheme, tagWhereClause, tagValues, cursor, limit, offset, clipIds, groupBy, groupTags,
                groupColumns, dtStart, dtEnd, direction, cursorInclusive, datasetId, versionId,
                clipPreheatStatusList, gtPreheatStatusList, onlyVersionIncrement, versionReleaseTime,
                clipNoFilter, clipNoExact, null, null);
    }
}

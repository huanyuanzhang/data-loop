package com.deepway.adc.datamini.service.adapter.tagging;

import com.deepway.adc.datamini.controller.vo.clip.ConditionGroupReqVO;
import com.deepway.adc.datamini.controller.vo.clip.DatasetRefReqVO;
import com.deepway.adc.datamini.enums.DirectionEnum;
import com.deepway.adc.datamini.enums.TagTableModeEnum;
import com.deepway.adc.datamini.dal.mapper.selectdb.dto.TagClipRow;
import com.deepway.adc.datamini.repository.query.tag.TagFrameRangeQuery;
import com.deepway.adc.datamini.repository.query.tag.TagSearchQuery;
import com.deepway.adc.datamini.service.adapter.tagging.DtRangeResolver.DtRange;
import com.deepway.adc.datamini.service.adapter.tagging.TagFormRouter.RowDomainGroup;

import java.util.LinkedHashMap;
import java.util.List;

/**
 * 标签检索策略：按物理表结构构建 {@link TagSearchQuery}，并路由到对应的分页与计数执行入口。
 * <p>
 * 新增查询方式只需新增实现并注册为 Spring Bean，由 {@link TagTableQueryStrategyResolver} 按配置选择。
 */
public interface TagTableQueryStrategy {

    TagTableModeEnum mode();

    List<TagClipRow> query(TagSearchQuery query);

    long count(TagSearchQuery query);

    /**
     * 渲染 {@link #query(TagSearchQuery)} 实际执行的 SQL（参数已内联），仅供前端展示与人工验证
     */
    String renderQuerySql(TagSearchQuery query);

    /**
     * @param foldedTagFilter 左结合折叠树（可为 null，仅现状行域路径渲染）
     * @param rowDomainGroups 行域分组（组间 AND 求交）
     * @param cursor          游标值（可为 null）
     * @param direction       游标方向（null 视为 NEXT）
     * @param cursorInclusive 内部循环游标含等号；外部翻页锚点严格比较
     * @param limit           返回条数上限
     * @param offset          偏移量
     * @param dtRange         由 collectTime 派生的日期闭区间（必填）
     * @param dataset         数据集引用（可为 null）
     */
    default TagSearchQuery convertForUnified(List<ConditionGroupReqVO> foldedTagFilter,
                                             List<RowDomainGroup> rowDomainGroups,
                                             String cursor, DirectionEnum direction, boolean cursorInclusive,
                                             int limit, int offset, DtRange dtRange, DatasetRefReqVO dataset) {
        return convertForUnified(foldedTagFilter, rowDomainGroups, cursor, direction, cursorInclusive,
                limit, offset, dtRange, dataset, null, null);
    }

    /**
     * @param clipNoFilter  Clip 编号过滤值（metadataFilter.clipNo 下推，可为 null）；
     *                      非空时完整 SELECT 追加 clip_id 过滤，块级片段路径由 mapper XML 骨架承载
     * @param clipNoExact   true → clipNoFilter 长度=60（完整 clip_id）按精确等值渲染；null/false → LIKE '%…%'
     */
    default TagSearchQuery convertForUnified(List<ConditionGroupReqVO> foldedTagFilter,
                                             List<RowDomainGroup> rowDomainGroups,
                                             String cursor, DirectionEnum direction, boolean cursorInclusive,
                                             int limit, int offset, DtRange dtRange, DatasetRefReqVO dataset,
                                             String clipNoFilter, Boolean clipNoExact) {
        return convertForUnified(foldedTagFilter, rowDomainGroups, cursor, direction, cursorInclusive,
                limit, offset, dtRange, dataset, clipNoFilter, clipNoExact, null, null);
    }

    /**
     * 兼容无 clipNos 的历史调用方：clipNos 视为未传。
     */
    default TagSearchQuery convertForUnified(List<ConditionGroupReqVO> foldedTagFilter,
                                             List<RowDomainGroup> rowDomainGroups,
                                             String cursor, DirectionEnum direction, boolean cursorInclusive,
                                             int limit, int offset, DtRange dtRange, DatasetRefReqVO dataset,
                                             String clipNoFilter, Boolean clipNoExact,
                                             List<String> resultSources) {
        return convertForUnified(foldedTagFilter, rowDomainGroups, cursor, direction, cursorInclusive,
                limit, offset, dtRange, dataset, clipNoFilter, clipNoExact, null, resultSources);
    }

    /**
     * @param clipNos Clip 编号批量过滤（metadataFilter.clipNos 下推，精确 IN，可空；空列表且无行域组时不下发查询）
     * @param resultSources 打标来源过滤（result_source IN，可空）；空列表且无行域组时不下发查询
     */
    TagSearchQuery convertForUnified(List<ConditionGroupReqVO> foldedTagFilter,
                                     List<RowDomainGroup> rowDomainGroups,
                                     String cursor, DirectionEnum direction, boolean cursorInclusive,
                                     int limit, int offset, DtRange dtRange, DatasetRefReqVO dataset,
                                     String clipNoFilter, Boolean clipNoExact,
                                     List<String> clipNos,
                                     List<String> resultSources);

    /**
     * 命中首尾帧聚合查询构建（帧范围补查）：每个计算单元渲染为一对
     * {@code MIN/MAX(CASE WHEN …) } 聚合列；全部单元不可渲染时返回 null（调用方跳过补查）。
     * 实现位于 {@link AbstractTagTableQueryBuilder} 模板层，查询结果由 {@link #queryFrameRanges} 消费。
     */
    TagFrameRangeQuery buildFrameRangeQuery(List<TagFrameRangeUnit> units, List<String> clipNos, DtRange dtRange);

    /**
     * 执行命中首尾帧聚合查询（单次批量）。不支持帧范围补查的策略返回空列表
     * （基类默认实现，如 FRAME 宽表）；COMBINE 策略覆盖为真实执行。
     */
    List<LinkedHashMap<String, Object>> queryFrameRanges(TagFrameRangeQuery query);

    /**
     * 是否支持命中首尾帧补查：COMBINE 策略覆盖为 true，其余（如 FRAME 宽表）默认 false。
     * /clips/query 据此与「请求含可计算标签单元」回填 {@code tagFrameRangeAvailable}，
     * 前端决定是否展示单查入口（POST /clips/tagHitFrameRange）。
     */
    default boolean supportsFrameRangeQuery() {
        return false;
    }
}

package com.deepway.adc.datamini.service.dto.query;

import com.deepway.adc.datamini.controller.vo.clip.*;
import com.deepway.adc.datamini.enums.DirectionEnum;
import com.deepway.adc.datamini.service.dto.query.SourceQueryResult;

import java.util.*;

/**
 * 查询上下文 — 贯穿整个查询生命周期
 * <p>
 * 游标双轨（外部翻页游标与内部循环游标分离）：
 * <ul>
 *   <li>pageCursor + direction：外部翻页锚点（严格比较，NEXT &gt; / PREV &lt;），仅首批查询生效</li>
 *   <li>loopCursor：内部循环游标（含等号，NEXT &gt;= / PREV &lt;=），引擎循环批次推进用，
 *       与上一批边界行重复由引擎去重兜底</li>
 * </ul>
 * 适配器取游标时 loopCursor 优先：非 null 即内部循环模式，否则用外部翻页锚点。
 */
public class QueryContext {

    private final String requestId;
    private final TimeRangeReqVO collectTime;
    private final DatasetRefReqVO dataset;
    private final MetadataFilterReqVO metadataFilter;
    private final List<ConditionGroupReqVO> tagFilter;
    private final List<String> resultSources;
    private final PageReqVO page;
    private final List<SortReqVO> sort;
    private final DirectionEnum direction;
    private final String pageCursor; // 前端分页传的游标
    private String loopCursor; //内部数据不足，再次循环补充数据时传的游标
    private List<String> clipIds;
    /**
     * 首批 tag 分页查询实际执行的 SQL（参数已内联，仅供前端展示）：循环批次仅游标不同，只保留首批。
     * 由查询线程池写入、引擎主线程读取，故 volatile
     */
    private volatile String tagQuerySql;

    private final Map<String, SourceQueryResult> sourceResults = new LinkedHashMap<>();
    private final List<SourceExecutionDetailRespVO> executionDetails = new ArrayList<>();
    private final List<String> errors = new ArrayList<>();

    public QueryContext(String requestId, TimeRangeReqVO collectTime, DatasetRefReqVO dataset,
                        MetadataFilterReqVO metadataFilter,
                        List<ConditionGroupReqVO> tagFilter, List<String> resultSources,
                        PageReqVO page, List<SortReqVO> sort) {
        this(requestId, collectTime, dataset, metadataFilter, tagFilter, resultSources, page, sort,
                page != null ? page.anchorClipId() : null,
                page != null ? page.getDirection() : DirectionEnum.NEXT);
    }

    public QueryContext(String requestId, TimeRangeReqVO collectTime, DatasetRefReqVO dataset,
                        MetadataFilterReqVO metadataFilter,
                        List<ConditionGroupReqVO> tagFilter, List<String> resultSources,
                        PageReqVO page, List<SortReqVO> sort,
                        String pageCursor, DirectionEnum direction) {
        this.requestId = requestId;
        this.collectTime = collectTime;
        this.dataset = dataset;
        this.metadataFilter = metadataFilter;
        this.tagFilter = tagFilter;
        this.resultSources = resultSources;
        this.page = page;
        this.sort = sort != null ? sort : List.of();
        this.pageCursor = pageCursor;
        this.direction = direction != null ? direction : DirectionEnum.NEXT;
    }

    public String requestId() { return requestId; }
    public TimeRangeReqVO collectTime() { return collectTime; }
    public DatasetRefReqVO dataset() { return dataset; }
    public MetadataFilterReqVO metadataFilter() { return metadataFilter; }
    public List<ConditionGroupReqVO> tagFilter() { return tagFilter; }
    public List<String> resultSources() { return resultSources; }
    public PageReqVO page() { return page; }
    public List<SortReqVO> sort() { return sort; }
    public DirectionEnum direction() { return direction; }
    public String pageCursor() { return pageCursor; }
    public String loopCursor() { return loopCursor; }
    public List<String> clipIds() { return clipIds; }
    public Map<String, SourceQueryResult> sourceResults() { return sourceResults; }
    public List<SourceExecutionDetailRespVO> executionDetails() { return executionDetails; }
    public List<String> errors() { return errors; }
    public String tagQuerySql() { return tagQuerySql; }

    public void addSourceResult(String sourceName, SourceQueryResult result) {
        sourceResults.put(sourceName, result);
    }

    public void addError(String error) {
        errors.add(error);
    }

    public void updateLoopCursor(String loopCursor) {
        this.loopCursor = loopCursor;
    }

    public void updateClipIds(List<String> clipIds) {
        this.clipIds = clipIds;
    }

    public void updateTagQuerySql(String tagQuerySql) {
        this.tagQuerySql = tagQuerySql;
    }
}

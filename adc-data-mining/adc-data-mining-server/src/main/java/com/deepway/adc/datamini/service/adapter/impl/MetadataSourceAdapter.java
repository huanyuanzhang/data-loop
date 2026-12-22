package com.deepway.adc.datamini.service.adapter.impl;

import com.deepway.adc.datamini.dal.mapper.ClipMapper;
import com.deepway.adc.datamini.dal.mapper.selectdb.ClipSelectdbMapper;
import com.deepway.adc.datamini.controller.vo.clip.ConditionGroupReqVO;
import com.deepway.adc.datamini.enums.DirectionEnum;
import com.deepway.adc.datamini.repository.ClipRepository;
import com.deepway.adc.datamini.repository.selectdb.ClipSelectdbRepository;
import com.deepway.adc.datamini.service.adapter.*;
import com.deepway.adc.datamini.service.adapter.metadata.MetadataQueryBuilder;
import com.deepway.adc.datamini.service.dto.query.AggregationSpec;
import com.deepway.adc.datamini.service.dto.query.QueryContext;
import com.deepway.adc.datamini.service.dto.query.SourceAggResult;
import com.deepway.adc.datamini.service.dto.query.SourceCountResult;
import com.deepway.adc.datamini.service.dto.query.SourceQueryResult;
import jakarta.annotation.Resource;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Metadata 数据源适配器
 */
@Component
@ConditionalOnProperty(prefix = "dataclip.query.sources.metadata", name = "enabled", havingValue = "true", matchIfMissing = true)
public class MetadataSourceAdapter extends AbstractDataSourceAdapter {

    /**
     * look-ahead 冗余条数（与引擎 QueryEngineImpl.LOOK_AHEAD_SIZE 对齐）：
     * LIMIT 放大后引擎侧以「返回条数 &gt; pageSize」判定 hasMore（游标语义），
     * 否则 pageNum 恒为 1 时 hasMore = pageNum &lt; totalPages 恒为 true（见 H1）。
     */
    private static final int LOOK_AHEAD_SIZE = 10;

    @Resource
    private ClipRepository clipRepository;
    @Resource
    private ClipSelectdbRepository clipSelectdbRepository;
    private final MetadataQueryBuilder queryBuilder = new MetadataQueryBuilder();

    @Override
    public String getSourceName() {
        return "metadata";
    }

    @Override
    public Set<String> getSupportedFields() {
        return Set.of("clipNo", "collectTime", "vehicleIds", "sourceTypes", "pingcodes", "qualityStatus",
                "standardizationStatus", "artifactTypes", "lifecycleStatus", "labelingStatus", "datasetStatus",
                "sourceRefIds", "cutSourceType", "cutSourceIds", "taskType", "taskTypeList");
    }

    @Override
    public boolean supports(ConditionGroupReqVO conditions) {
        return true; // 结构即路由
    }

    @Override
    protected SourceQueryResult doQuery(QueryContext context) {
        Map<String, Object> conditions = queryBuilder.buildConditions(context.metadataFilter(), context.collectTime(), context.dataset());
        if (conditions.isEmpty()) {
            return SourceQueryResult.empty(0);
        }
        // IN 验证模式（clipIds 非空）：跳过游标条件，仅用 clipIds 精确过滤
        //   此时 loopCursor 来自 tagging 阶段，与 clipIds 无必然关系，同时生效会互相冲突导致数据查不到
        if (context.clipIds() != null && !context.clipIds().isEmpty()) {
            // 仅保留方向用于反转（PREV 反转回 ASC），不下游标比较符
            conditions.put("direction", context.direction() != null ? context.direction().name() : "NEXT");
        } else {
            // 添加游标条件（内部循环游标优先，否则用外部翻页锚点）
            String cursor = context.loopCursor() != null ? context.loopCursor() : context.pageCursor();
            if (cursor != null && !cursor.isBlank()) {
                conditions.put("clipNo", cursor);
            }
            // 方向用于游标比较符（NEXT: >=, PREV: <=）
            conditions.put("direction", context.direction() != null ? context.direction().name() : "NEXT");
            // 分批遍历：非 IN 验证模式（clipIds 为空）时下推 LIMIT，避免一次性拉取全量（配合游标循环）
            //   LIMIT 放大 LOOK_AHEAD_SIZE 供引擎 look-ahead 探测 hasMore（游标语义），响应前引擎截断到 pageSize
            if (context.page() != null) {
                conditions.put("limit", context.page().getPageSize() + LOOK_AHEAD_SIZE);
            }
        }
        // 1. 查询满足条件的数据总量（不含游标/分页）
        long totalCount = clipSelectdbRepository.selectCountByConditions(conditions, context.clipIds());
        // 2. 分页查询 clipId 列表（LIMIT 含 look-ahead 冗余，由引擎截断）
        List<String> clipIds = clipSelectdbRepository.selectClipIdsByConditions(conditions, context.loopCursor(), context.page().getPageSize() + LOOK_AHEAD_SIZE, context.clipIds());
        // PREV 批次为 DESC，反转为 ASC 统一批次顺序——引擎累积/锚点与前端展示均按 ASC 消费（与 TaggingSourceAdapter 契约一致）
        if (context.direction() == DirectionEnum.PREV && clipIds.size() > 1) {
            List<String> reversed = new ArrayList<>(clipIds);
            Collections.reverse(reversed);
            clipIds = reversed;
        }
        return new SourceQueryResult(clipIds, clipIds.size(), totalCount, 0, false, null);
    }

    @Override
    protected SourceAggResult doAggregate(QueryContext context, AggregationSpec spec) {
        // 按聚合类型分发（TIME / QUALITY）
        return new SourceAggResult(Map.of(), 0);
    }

    @Override
    protected SourceCountResult doCount(QueryContext context) {
        Map<String, Object> conditions = queryBuilder.buildConditions(context.metadataFilter(), context.collectTime(), context.dataset());
        if (conditions.isEmpty()) {
            return new SourceCountResult(0, 0);
        }
        long totalCount = clipSelectdbRepository.selectCountByConditions(conditions, context.clipIds());
        return new SourceCountResult(totalCount, 0);
    }
}

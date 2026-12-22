package com.deepway.adc.datamini.service.support;

import com.deepway.adc.datamini.controller.vo.clip.ClipQueryReqVO;
import com.deepway.adc.datamini.controller.vo.clip.ConditionGroupReqVO;
import com.deepway.adc.datamini.controller.vo.clip.MetadataFilterReqVO;
import com.deepway.adc.datamini.enums.StandardizationStatusEnum;
import com.deepway.adc.datamini.service.adapter.DataSourceAdapter;
import com.deepway.adc.datamini.service.dto.query.QueryPlan;
import jakarta.annotation.Resource;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

import java.util.ArrayList;
import java.util.List;

/**
 * 查询计划构建器 — Phase 1：解析条件 → 按结构路由拆分到各源
 */
@Component
public class QueryPlanBuilder {

    private static final Logger log = LoggerFactory.getLogger(QueryPlanBuilder.class);

    /** 无同名 bean，@Resource 回退按类型解析，收集全部 DataSourceAdapter 实现。 */
    @Resource
    private List<DataSourceAdapter> adapters;

    /**
     * 根据请求构建执行计划，仅将包含有效条件的数据源加入计划。
     * 路由规则：metadataFilter → MetadataSourceAdapter，tagFilter → TaggingSourceAdapter
     * <p>
     * 当 metadata 与 tag 条件均为空时，自动回退：若 collectTime / dataset
     * 任一非空，则以 Metadata 源构建计划（这些顶层字段由 MetadataQueryBuilder / 适配器
     * 独立渲染为 SQL 条件）；否则返回空计划。
     * <p>
     * tag 源的 collectTime 时间过滤由 TaggingSourceAdapter 自行下推（dt 分区天粒度约束），
     * tag-only 计划无需补挂 Metadata 源参与交集。
     */
    public QueryPlan build(ClipQueryReqVO request) {
        List<QueryPlan.SourcePlan> plans = new ArrayList<>(adapters.stream()
                .filter(adapter -> shouldIncludeSource(adapter, request))
                .map(adapter -> new QueryPlan.SourcePlan(adapter.getSourceName(), adapter))
                .toList());

        if (plans.isEmpty()) {
            // metadata 与 tag 条件均为空：回退到 Metadata 源（collectTime / dataset 任一非空即可驱动）
            if (hasFallbackCondition(request)) {
                adapters.stream()
                        .filter(adapter -> "metadata".equals(adapter.getSourceName()))
                        .map(adapter -> new QueryPlan.SourcePlan(adapter.getSourceName(), adapter))
                        .forEach(plans::add);
            } else {
                log.warn("No data source matched for the request, skipping query execution");
            }
        }

        return new QueryPlan(plans);
    }

    /**
     * 检查是否存在可驱动 Metadata 源回退查询的顶层条件（collectTime / dataset 任一非空）。
     */
    private boolean hasFallbackCondition(ClipQueryReqVO request) {
        return request.getCollectTime() != null
                || request.getDataset() != null;
    }

    /**
     * 根据请求中对应源的条件是否有实际内容，决定是否将该源加入执行计划。
     */
    private boolean shouldIncludeSource(DataSourceAdapter adapter, ClipQueryReqVO request) {
        String sourceName = adapter.getSourceName();
        if ("metadata".equals(sourceName)) {
            return hasMetadataFilter(request.getMetadataFilter());
        }
        if ("tagging".equals(sourceName)) {
            // 仅打标来源过滤（无 tagFilter）同样需要 tagging 源参与：否则来源条件被静默忽略
            return hasTagFilter(request.getTagFilter()) || TagResultSourceCodes.hasAny(request.getResultSources());
        }
        log.warn("Unknown data source '{}', skipped from query plan", sourceName);
        return false;
    }

    /**
     * 检查 MetadataFilterReqVO 是否包含任何有效的过滤条件（至少一个字段非空/非空列表）。
     * <p>
     * clipNo / clipNos 不参与本判定：二者是跨源下推条件（metadata 源经 MetadataQueryBuilder 渲染、
     * tagging 源经 resolveClipNoFilter/resolveClipNos 下推宽表 SQL），任一源在计划中即被渲染；
     * 且 collectTime 必传，纯 clipNo(s) 请求经 fallback 必达 metadata 源，单独出现不应驱动
     * 计划组成（否则 clipNos-only + tagFilter 会被误路由到策略D，与单参数 clipNo 语义不一致）。
     * <p>
     * 新增 MetadataFilterReqVO 字段时，需与 {@link #hasDistributionSqlUnexpressibleFilter}、
     * {@link #hasWarehouseUnexpressibleFilter} 的字段清单一并核查语义归属，避免新增条件静默漏判。
     */
    public boolean hasMetadataFilter(MetadataFilterReqVO filter) {
        if (filter == null) {
            return false;
        }
        return (filter.getVehicleIds() != null && !filter.getVehicleIds().isEmpty())
                || (filter.getSourceTypes() != null && !filter.getSourceTypes().isEmpty())
                || filter.getQualityStatus() != null
                || filter.getStandardizationStatus() != null && filter.getStandardizationStatus() != StandardizationStatusEnum.STANDARDIZED
                || (filter.getArtifactTypes() != null && !filter.getArtifactTypes().isEmpty())
                || filter.getLifecycleStatus() != null
                || filter.getLabelingStatus() != null
                || (filter.getTaskType() != null && !filter.getTaskType().isBlank())
                || (filter.getTaskTypeList() != null && !filter.getTaskTypeList().isEmpty())
                || filter.getDatasetStatus() != null
                || (filter.getSourceRefIds() != null && !filter.getSourceRefIds().isEmpty())
                || (filter.getCutSourceType() != null && !filter.getCutSourceType().isBlank())
                || (filter.getCutSourceIds() != null && !filter.getCutSourceIds().isEmpty())
                || (filter.getPingcodes() != null && !filter.getPingcodes().isEmpty());
    }

    /**
     * metadataFilter 是否含数仓标签表无法表达的字段：数仓直查支持 clipNo（clip_id LIKE，长度=60 精确等值）、
     * clipNos（clip_id IN 批量精确）、vehicleIds（entity_vin IN）与 standardizationStatus（准入门禁，
     * 数仓仅标准化数据，无需渲染条件），其余字段任一非空即不可直查 → dist-tag 快查门禁
     * （DistributionServiceImpl#canTagFastQuery）拒绝快路径走交集路径。
     * <p>
     * 注意与 {@link #hasMetadataFilter} / {@link #hasDistributionSqlUnexpressibleFilter} 语义均不同：
     * 三者分别服务条件存在性（引擎计划）、分布 SQL 可表达性（dist-time/dist-quality 直查）、
     * 数仓可表达性（本方法，dist-tag 直查），字段集合各异、不可互换（pingcodes / qualityStatus /
     * labelingStatus 分布 SQL 可表达但数仓不可表达，clipNo / vehicleIds 两侧均可表达）；
     * 新增 MetadataFilterReqVO 字段时三份清单需逐一核查归属。
     */
    public boolean hasWarehouseUnexpressibleFilter(MetadataFilterReqVO filter) {
        if (filter == null) {
            return false;
        }
        return (filter.getPingcodes() != null && !filter.getPingcodes().isEmpty())
                || (filter.getSourceTypes() != null && !filter.getSourceTypes().isEmpty())
                || filter.getQualityStatus() != null
                || (filter.getArtifactTypes() != null && !filter.getArtifactTypes().isEmpty())
                || filter.getLifecycleStatus() != null
                || filter.getLabelingStatus() != null
                || (filter.getTaskType() != null && !filter.getTaskType().isBlank())
                || (filter.getTaskTypeList() != null && !filter.getTaskTypeList().isEmpty())
                || filter.getDatasetStatus() != null
                || (filter.getSourceRefIds() != null && !filter.getSourceRefIds().isEmpty())
                || (filter.getCutSourceType() != null && !filter.getCutSourceType().isBlank())
                || (filter.getCutSourceIds() != null && !filter.getCutSourceIds().isEmpty());
    }

    /**
     * metadataFilter 是否含分布 SQL（selectTimeDistribution / selectQualityDistribution，单表聚合 clip 表）
     * 无法表达的字段：分布 SQL 可表达 collectTimeStart/End、vehicleIds、sourceTypes（pingcodes 由
     * buildConditions 并入 sourceTypes/sourceRefIds）、qualityStatus、standardizationStatus（→process_status）、
     * lifecycleStatus、sourceRefIds、cutSourceType、cutSourceIds、clipNo（clip_no 等值/LIKE）、
     * labelingStatus/taskType/taskTypeList（label_status 存在性，与条件查询 SQL 同片段渲染）；
     * 仅 artifactTypes / datasetStatus 任一非空即不可直查 → dist-time/dist-quality 直查守卫
     * （DistributionServiceImpl#canDirectQuery）拒绝直查走交集路径。
     * <p>
     * 注意与 {@link #hasMetadataFilter} / {@link #hasWarehouseUnexpressibleFilter} 语义均不同：
     * 三者分别服务条件存在性（引擎计划）、分布 SQL 可表达性（本方法，dist-time/dist-quality 直查）、
     * 数仓可表达性（dist-tag 直查），字段集合各异、不可互换；新增 MetadataFilterReqVO 字段时
     * 三份清单需逐一核查归属。
     */
    public boolean hasDistributionSqlUnexpressibleFilter(MetadataFilterReqVO filter) {
        if (filter == null) {
            return false;
        }
        return (filter.getArtifactTypes() != null && !filter.getArtifactTypes().isEmpty())
                || filter.getDatasetStatus() != null;
    }

    /**
     * 检查标签条件分组列表是否包含任何有效的过滤条件（任一组有 conditions 或 children 即视为有效）。
     */
    public boolean hasTagFilter(List<ConditionGroupReqVO> tagFilter) {
        if (tagFilter == null || tagFilter.isEmpty()) {
            return false;
        }
        return tagFilter.stream().anyMatch(g -> g != null && (
                (g.getConditions() != null && !g.getConditions().isEmpty())
                        || (g.getChildren() != null && !g.getChildren().isEmpty())));
    }
}

package com.deepway.adc.datamini.service.support;

import com.deepway.adc.datamini.controller.vo.clip.ErrorInfoRespVO;
import com.deepway.adc.datamini.controller.vo.clip.PageInfoRespVO;
import com.deepway.adc.datamini.controller.vo.clip.PageReqVO;
import com.deepway.adc.datamini.enums.QueryEngineErrorCodeEnum;
import com.deepway.adc.datamini.service.dto.query.QueryContext;
import com.deepway.adc.datamini.service.dto.query.SourceQueryResult;
import org.springframework.stereotype.Component;

import java.util.*;

/**
 * 结果合并器 — Phase 3：严格一致性检查 + 有序交集 + 分页
 */
@Component
public class ResultMerger {

    /**
     * 合并多源结果，返回分页后的 clipId 列表
     */
    public MergeResult merge(QueryContext context) {
        Map<String, SourceQueryResult> results = context.sourceResults();

        // 严格一致性检查：任一源失败则整体失败
        List<ErrorInfoRespVO> errorInfos = new ArrayList<>();
        for (Map.Entry<String, SourceQueryResult> entry : results.entrySet()) {
            SourceQueryResult r = entry.getValue();
            if (r.isTimeout()) {
                errorInfos.add(new ErrorInfoRespVO(QueryEngineErrorCodeEnum.SOURCE_TIMEOUT.getValue(), QueryEngineErrorCodeEnum.SOURCE_TIMEOUT.error(entry.getKey()),
                        "数据源 " + entry.getKey() + " 查询超时"));
            } else if (r.errorMsg() != null) {
                errorInfos.add(new ErrorInfoRespVO(QueryEngineErrorCodeEnum.SOURCE_UNAVAILABLE.getValue(), QueryEngineErrorCodeEnum.SOURCE_UNAVAILABLE.error(entry.getKey()),
                        "数据源 " + entry.getKey() + " 不可用"));
            }
        }

        if (!errorInfos.isEmpty()) {
            return new MergeResult(List.of(), 0, new PageInfoRespVO(1, 20, 0, 0, false), errorInfos);
        }

        // 全部源正常 → 取交集
        List<String> mergedIds = intersect(results);

        // 排序（默认按 collectTime DESC，由 Metadata 源保证顺序）
        // 当前实现：Metadata 源返回有序列表，以它为基准

        long total = mergedIds.size();

        // 分页
        PageReqVO page = context.page();
        int pageNum = page != null ? page.getPageNum() : 1;
        int pageSize = page != null ? page.getPageSize() : 20;
        int fromIndex = (pageNum - 1) * pageSize;
        int toIndex = Math.min(fromIndex + pageSize, mergedIds.size());

        List<String> pagedIds = (fromIndex < mergedIds.size())
                ? mergedIds.subList(fromIndex, toIndex)
                : List.of();

        int totalPages = (int) Math.ceil((double) total / pageSize);
        PageInfoRespVO pageInfo = new PageInfoRespVO(pageNum, pageSize, total, totalPages, total > 0? true:false);

        return new MergeResult(pagedIds, total, pageInfo, List.of());
    }

    /**
     * 多源结果取交集，以第一个源的顺序为基准
     */
    private List<String> intersect(Map<String, SourceQueryResult> results) {
        if (results.isEmpty()) {
            return List.of();
        }

        // 找到有数据的源，以第一个为基准
        List<String> baseList = null;
        Set<String> intersection = null;

        for (SourceQueryResult result : results.values()) {
            if (result.clipIds() == null || result.clipIds().isEmpty()) {
                return List.of(); // 任一源空集 → 交集为空
            }
            if (baseList == null) {
                baseList = result.clipIds();
                intersection = new LinkedHashSet<>(result.clipIds());
            } else {
                intersection.retainAll(new HashSet<>(result.clipIds()));
            }
        }

        if (baseList == null) {
            return List.of();
        }

        // 保留基准源的顺序
        Set<String> finalSet = intersection;
        return baseList.stream().filter(finalSet::contains).toList();
    }

    public record MergeResult(
            List<String> clipIds,
            long total,
            PageInfoRespVO pageInfo,
            List<ErrorInfoRespVO> errors
    ) {
    }
}

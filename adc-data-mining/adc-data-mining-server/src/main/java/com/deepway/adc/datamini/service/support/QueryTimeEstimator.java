package com.deepway.adc.datamini.service.support;

import com.deepway.adc.datamini.controller.vo.clip.ClipQueryReqVO;
import com.deepway.adc.datamini.controller.vo.clip.ConditionGroupReqVO;
import com.deepway.adc.datamini.controller.vo.clip.MetadataFilterReqVO;
import org.springframework.stereotype.Component;

/**
 * 查询耗时预估评估器（预留，异步任务使用）
 */
@Component
public class QueryTimeEstimator {

    /**
     * 预估查询耗时（秒）
     */
    public double estimate(ClipQueryReqVO request) {
        int conditionCount = 0;
        if (request.getCollectTime() != null) {
            conditionCount++;
        }
        if (request.getMetadataFilter() != null) {
            conditionCount += countNonNullFields(request.getMetadataFilter());
        }
        if (request.getTagFilter() != null) {
            for (ConditionGroupReqVO group : request.getTagFilter()) {
                if (group == null) {
                    continue;
                }
                if (group.getConditions() != null) {
                    conditionCount += group.getConditions().size();
                }
                if (group.getChildren() != null) {
                    conditionCount += group.getChildren().size();
                }
            }
        }
        return conditionCount * 0.5;
    }

    private int countNonNullFields(Object filter) {
        int count = 0;
        MetadataFilterReqVO mf = (MetadataFilterReqVO) filter;
        if (mf.getVehicleIds() != null && !mf.getVehicleIds().isEmpty()) {
            count++;
        }
        if ((mf.getSourceTypes() != null && !mf.getSourceTypes().isEmpty())
                || (mf.getPingcodes() != null && !mf.getPingcodes().isEmpty())) {
            // pingcodes 非空时 sourceTypes 会被插入 PINGCODE，source_type IN 条件必然渲染
            count++;
        }
        if (mf.getQualityStatus() != null) {
            count++;
        }
        if (mf.getStandardizationStatus() != null) {
            count++;
        }
        if (mf.getArtifactTypes() != null && !mf.getArtifactTypes().isEmpty()) {
            count++;
        }
        if (mf.getLifecycleStatus() != null) {
            count++;
        }
        if (mf.getLabelingStatus() != null) {
            count++;
        }
        if ((mf.getTaskTypeList() != null && !mf.getTaskTypeList().isEmpty())
                || (mf.getTaskType() != null && !mf.getTaskType().isBlank())) {
            // taskTypeList 优先、回退 taskType，无论单值或多值都渲染同一条 label_status 条件，仅计一条
            count++;
        }
        if (mf.getDatasetStatus() != null) {
            count++;
        }
        if ((mf.getPingcodes() != null && !mf.getPingcodes().isEmpty())
                || (mf.getSourceRefIds() != null && !mf.getSourceRefIds().isEmpty())) {
            // pingcodes 与 sourceRefIds 合并去重后渲染为同一条 source_ref_id IN 条件，仅计一条
            count++;
        }
        if (mf.getCutSourceType() != null && !mf.getCutSourceType().isBlank()) {
            count++;
        }
        if (mf.getCutSourceIds() != null && !mf.getCutSourceIds().isEmpty()) {
            count++;
        }
        return count;
    }
}

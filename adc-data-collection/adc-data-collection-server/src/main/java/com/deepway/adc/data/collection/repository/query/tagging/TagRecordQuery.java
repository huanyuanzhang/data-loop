package com.deepway.adc.data.collection.repository.query.tagging;

import com.deepway.adc.data.collection.dal.dataobject.tagging.TagRecordDO;
import com.deepway.adc.framework.common.pojo.PageParam;
import com.deepway.adc.framework.mybatis.core.query.LambdaQueryWrapperX;
import lombok.Data;
import lombok.EqualsAndHashCode;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;

/**
 * 打标记录分页查询条件（管理端 P4 富筛选）。
 *
 * <p>业务日期仅供管理筛选，与 CLIP 匹配无关。目录含子级筛选由 Service 解析成
 * {@link #tagCodeList} 后下推，Repository 只按编码集合过滤。</p>
 */
@Data
@EqualsAndHashCode(callSuper = true)
public class TagRecordQuery extends PageParam {

    private Long id;
    private Long planId;
    private Long taskId;
    private String vehicleNo;
    /** 单个标签编码精确筛选。 */
    private String tagCode;
    /** 目录含子级解析出的标签编码集合，与 tagCode 二选一使用。 */
    private List<String> tagCodeList;
    private String tagValue;
    /** 记录状态多选。 */
    private List<Integer> recordStatusList;
    private Integer inputMode;
    private String tagger;
    private LocalDate bizDateFrom;
    private LocalDate bizDateTo;
    private LocalDateTime createTimeStart;
    private LocalDateTime createTimeEnd;
    /** 排序字段，仅白名单列，默认按 id 倒序。 */
    private String orderBy;

    public LambdaQueryWrapperX<TagRecordDO> toWrapper() {
        LambdaQueryWrapperX<TagRecordDO> wrapper = new LambdaQueryWrapperX<>();
        wrapper.eqIfPresent(TagRecordDO::getId, id);
        wrapper.eqIfPresent(TagRecordDO::getPlanId, planId);
        wrapper.eqIfPresent(TagRecordDO::getTaskId, taskId);
        wrapper.eq(vehicleNo != null && !vehicleNo.isBlank(), TagRecordDO::getVehicleNo, vehicleNo);
        wrapper.eq(tagCode != null && !tagCode.isBlank(), TagRecordDO::getTagCode, tagCode);
        wrapper.inIfPresent(TagRecordDO::getTagCode, tagCodeList);
        wrapper.eq(tagValue != null && !tagValue.isBlank(), TagRecordDO::getTagValue, tagValue);
        wrapper.inIfPresent(TagRecordDO::getRecordStatus, recordStatusList);
        wrapper.eqIfPresent(TagRecordDO::getInputMode, inputMode);
        wrapper.likeIfPresent(TagRecordDO::getTagger, tagger);
        wrapper.geIfPresent(TagRecordDO::getBizDate, bizDateFrom);
        wrapper.leIfPresent(TagRecordDO::getBizDate, bizDateTo);
        wrapper.geIfPresent(TagRecordDO::getCreateTime, createTimeStart);
        wrapper.leIfPresent(TagRecordDO::getCreateTime, createTimeEnd);
        appendOrderBy(wrapper);
        return wrapper;
    }

    /** 排序列走白名单，杜绝把前端字符串直接拼进 ORDER BY 造成注入。 */
    private void appendOrderBy(LambdaQueryWrapperX<TagRecordDO> wrapper) {
        if ("startTimeAsc".equals(orderBy)) {
            wrapper.orderByAsc(TagRecordDO::getStartTime);
        } else if ("startTimeDesc".equals(orderBy)) {
            wrapper.orderByDesc(TagRecordDO::getStartTime);
        } else if ("createTimeAsc".equals(orderBy)) {
            wrapper.orderByAsc(TagRecordDO::getCreateTime);
        } else {
            wrapper.orderByDesc(TagRecordDO::getId);
        }
    }
}

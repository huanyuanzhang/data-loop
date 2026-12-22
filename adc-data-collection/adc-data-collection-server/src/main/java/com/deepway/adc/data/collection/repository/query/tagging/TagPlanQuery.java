package com.deepway.adc.data.collection.repository.query.tagging;

import com.deepway.adc.data.collection.dal.dataobject.tagging.TagPlanDO;
import com.deepway.adc.framework.common.pojo.PageParam;
import com.deepway.adc.framework.mybatis.core.query.LambdaQueryWrapperX;
import lombok.Data;
import lombok.EqualsAndHashCode;

/**
 * 打标计划分页查询条件。计划页按名称模糊、状态、计划号精确筛选。
 */
@Data
@EqualsAndHashCode(callSuper = true)
public class TagPlanQuery extends PageParam {

    /** 计划名称，模糊。 */
    private String planName;
    /** 计划状态，精确。 */
    private Integer planStatus;
    /** 计划号，精确。 */
    private String planNo;

    public LambdaQueryWrapperX<TagPlanDO> toWrapper() {
        LambdaQueryWrapperX<TagPlanDO> wrapper = new LambdaQueryWrapperX<>();
        wrapper.likeIfPresent(TagPlanDO::getPlanName, planName);
        wrapper.eqIfPresent(TagPlanDO::getPlanStatus, planStatus);
        // 计划号是精确筛选，用 eq 不用 like；空白串不当有效值。
        wrapper.eq(planNo != null && !planNo.isBlank(), TagPlanDO::getPlanNo, planNo);
        wrapper.orderByDesc(TagPlanDO::getId);
        return wrapper;
    }
}

package com.deepway.adc.data.collection.repository.query.tagging;

import com.deepway.adc.data.collection.dal.dataobject.tagging.TagTaskDO;
import com.deepway.adc.framework.common.pojo.PageParam;
import com.deepway.adc.framework.mybatis.core.query.LambdaQueryWrapperX;
import lombok.Data;
import lombok.EqualsAndHashCode;

import java.time.LocalDate;

/**
 * 打标作业分页查询条件（管理端 P2）。
 */
@Data
@EqualsAndHashCode(callSuper = true)
public class TagTaskQuery extends PageParam {

    private Long planId;
    private String vehicleNo;
    private String tagger;
    private Integer taskStatus;
    private LocalDate bizDateFrom;
    private LocalDate bizDateTo;

    public LambdaQueryWrapperX<TagTaskDO> toWrapper() {
        LambdaQueryWrapperX<TagTaskDO> wrapper = new LambdaQueryWrapperX<>();
        wrapper.eqIfPresent(TagTaskDO::getPlanId, planId);
        wrapper.eq(vehicleNo != null && !vehicleNo.isBlank(), TagTaskDO::getVehicleNo, vehicleNo);
        wrapper.likeIfPresent(TagTaskDO::getTagger, tagger);
        wrapper.eqIfPresent(TagTaskDO::getTaskStatus, taskStatus);
        wrapper.geIfPresent(TagTaskDO::getBizDate, bizDateFrom);
        wrapper.leIfPresent(TagTaskDO::getBizDate, bizDateTo);
        wrapper.orderByDesc(TagTaskDO::getId);
        return wrapper;
    }
}

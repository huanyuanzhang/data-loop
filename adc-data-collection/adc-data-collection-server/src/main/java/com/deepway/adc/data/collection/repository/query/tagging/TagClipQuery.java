package com.deepway.adc.data.collection.repository.query.tagging;

import com.deepway.adc.data.collection.dal.dataobject.tagging.TagClipDO;
import com.deepway.adc.framework.common.pojo.PageParam;
import com.deepway.adc.framework.mybatis.core.query.LambdaQueryWrapperX;
import lombok.Data;
import lombok.EqualsAndHashCode;

import java.time.LocalDate;

/**
 * CLIP 台账分页查询条件。车编号或日期区间至少一项由 Service 强制校验后下推。
 */
@Data
@EqualsAndHashCode(callSuper = true)
public class TagClipQuery extends PageParam {

    private String clipId;
    private String vehicleNo;
    private LocalDate bizDateFrom;
    private LocalDate bizDateTo;
    private Integer matchStatus;

    public LambdaQueryWrapperX<TagClipDO> toWrapper() {
        LambdaQueryWrapperX<TagClipDO> wrapper = new LambdaQueryWrapperX<>();
        wrapper.likeIfPresent(TagClipDO::getClipId, clipId);
        wrapper.eq(vehicleNo != null && !vehicleNo.isBlank(), TagClipDO::getVehicleNo, vehicleNo);
        wrapper.geIfPresent(TagClipDO::getBizDate, bizDateFrom);
        wrapper.leIfPresent(TagClipDO::getBizDate, bizDateTo);
        wrapper.eqIfPresent(TagClipDO::getMatchStatus, matchStatus);
        wrapper.orderByDesc(TagClipDO::getId);
        return wrapper;
    }

    /** 状态统计复用同一组过滤条件，但不带分页与排序，供 statusCount 聚合。 */
    public LambdaQueryWrapperX<TagClipDO> toCountWrapper() {
        LambdaQueryWrapperX<TagClipDO> wrapper = new LambdaQueryWrapperX<>();
        wrapper.likeIfPresent(TagClipDO::getClipId, clipId);
        wrapper.eq(vehicleNo != null && !vehicleNo.isBlank(), TagClipDO::getVehicleNo, vehicleNo);
        wrapper.geIfPresent(TagClipDO::getBizDate, bizDateFrom);
        wrapper.leIfPresent(TagClipDO::getBizDate, bizDateTo);
        return wrapper;
    }
}

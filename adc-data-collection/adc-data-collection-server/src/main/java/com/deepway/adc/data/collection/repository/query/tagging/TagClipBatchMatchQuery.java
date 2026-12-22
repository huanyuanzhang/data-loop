package com.deepway.adc.data.collection.repository.query.tagging;

import com.deepway.adc.data.collection.dal.dataobject.tagging.TagClipDO;
import com.deepway.adc.framework.mybatis.core.query.LambdaQueryWrapperX;
import lombok.Data;

import java.time.LocalDate;

/** 批量匹配精确过滤条件，与管理台模糊搜索隔离。 */
@Data
public class TagClipBatchMatchQuery {

    private String clipId;
    private String vehicleNo;
    private LocalDate bizDate;
    private String clipSource;
    private String msgId;
    private Integer matchStatus;
    private String creator;
    private String updater;

    public LambdaQueryWrapperX<TagClipDO> toWrapper() {
        LambdaQueryWrapperX<TagClipDO> wrapper = new LambdaQueryWrapperX<>();
        wrapper.eq(clipId != null, TagClipDO::getClipId, clipId);
        wrapper.eq(vehicleNo != null, TagClipDO::getVehicleNo, vehicleNo);
        wrapper.eq(bizDate != null, TagClipDO::getBizDate, bizDate);
        wrapper.eq(clipSource != null, TagClipDO::getClipSource, clipSource);
        wrapper.eq(msgId != null, TagClipDO::getMsgId, msgId);
        wrapper.eq(matchStatus != null, TagClipDO::getMatchStatus, matchStatus);
        wrapper.eq(creator != null, TagClipDO::getCreator, creator);
        wrapper.eq(updater != null, TagClipDO::getUpdater, updater);
        return wrapper;
    }
}

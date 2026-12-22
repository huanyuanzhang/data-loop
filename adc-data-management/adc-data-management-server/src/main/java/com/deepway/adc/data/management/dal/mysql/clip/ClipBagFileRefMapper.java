package com.deepway.adc.data.management.dal.mysql.clip;

import com.deepway.adc.data.management.dal.dataobject.clip.ClipBagFileRefDO;
import com.deepway.adc.framework.mybatis.core.mapper.BaseMapperX;
import com.deepway.adc.framework.mybatis.core.query.LambdaQueryWrapperX;
import org.apache.ibatis.annotations.Mapper;

import java.util.List;

/**
 * Clip 与 Bag 文件关联 Mapper
 */
@Mapper
public interface ClipBagFileRefMapper extends BaseMapperX<ClipBagFileRefDO> {

    default List<ClipBagFileRefDO> selectByClipId(Long clipId) {
        return selectList(new LambdaQueryWrapperX<ClipBagFileRefDO>()
                .eq(ClipBagFileRefDO::getClipId, clipId)
                .orderByAsc(ClipBagFileRefDO::getStartNs));
    }

}

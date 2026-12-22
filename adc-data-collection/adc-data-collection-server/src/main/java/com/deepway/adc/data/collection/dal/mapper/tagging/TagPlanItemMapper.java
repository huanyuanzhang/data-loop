package com.deepway.adc.data.collection.dal.mapper.tagging;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.deepway.adc.data.collection.dal.dataobject.tagging.TagPlanItemDO;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

/**
 * 计划标签明细 Mapper。
 */
@Mapper
public interface TagPlanItemMapper extends BaseMapper<TagPlanItemDO> {

    /**
     * 按业务唯一键 (plan_id, tag_code, tag_value) 查询，包含已软删行。
     * 复活策略需要先看到 deleted=1 的旧行，故不能用 @TableLogic 自动追加 deleted=0 的 Wrapper。
     * SQL 见 mapper/tagging/TagPlanItemMapper.xml。
     */
    TagPlanItemDO selectByUniqueKeyIncludeDeleted(@Param("planId") Long planId, @Param("tagCode") String tagCode, @Param("tagValue") String tagValue);

    /**
     * 复活一条已软删明细：deleted 置 0、刷新快照列与 update_time。SQL 见 mapper/tagging/TagPlanItemMapper.xml。
     */
    int reviveById(@Param("item") TagPlanItemDO item);
}

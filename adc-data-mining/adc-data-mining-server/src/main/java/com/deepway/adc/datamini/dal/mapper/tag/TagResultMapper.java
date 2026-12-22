package com.deepway.adc.datamini.dal.mapper.tag;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.deepway.adc.datamini.dal.dataobject.tag.TagResultDO;
import com.deepway.adc.datamini.dal.mapper.tag.dto.CreateTimeWindow;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import java.util.List;

/**
 * 实体标签结果 Mapper。
 */
@Mapper
public interface TagResultMapper extends BaseMapper<TagResultDO> {

    /** 物理删除业务身份和生效时间完全相同的标签结果，targetId 为空白时不参与判重，SQL 见 mapper/pg/TagResultMapper.xml。 */
    int deleteByIdentity(@Param("entityType") String entityType, @Param("entityId") String entityId, @Param("tagCode") String tagCode, @Param("source") String source, @Param("sourceId") String sourceId, @Param("targetId") String targetId, @Param("tagValue") String tagValue, @Param("startTime") Long startTime, @Param("endTime") Long endTime);

    /** 批量物理删除业务身份和生效时间完全相同的标签结果。 */
    int deleteByIdentityBatch(@Param("tagResultList") List<TagResultDO> tagResultList);

    /** 按实体类型 + 实体ID + 来源物理删除全部标签结果，供 CLIP 重匹配先删旧结果再写，SQL 见 mapper/pg/TagResultMapper.xml。 */
    int deleteByEntity(@Param("entityType") String entityType, @Param("entityId") String entityId, @Param("source") String source);

    /**
     * 按快照行的主键 (create_time, id) 精确物理删除，供确认写回删旧：
     * create_time 是分区键，逐 OR 分支等值约束触发分区裁剪，不限季度（历史旧行也要删净）。
     * SQL 见 mapper/pg/TagResultMapper.xml。
     */
    int deleteByPrimaryKeys(@Param("rows") List<TagResultDO> rows);

    /**
     * 确认写回定位原行：按业务键（clip + 标签 + 值 + target）在分区窗口内查有效行，
     * 区间全等由调用方在 Java 侧归一比较。tagValue 空白时不带值条件（valueless 删除）；
     * targetId 为 null 时只匹配无目标行（NULL 或空串）。SQL 见 mapper/pg/TagResultMapper.xml。
     */
    List<TagResultDO> selectOriginalRowsForConfirm(@Param("clipNo") String clipNo, @Param("tagCode") String tagCode,
                                                   @Param("tagValue") String tagValue, @Param("targetId") String targetId,
                                                   @Param("timeWindows") List<CreateTimeWindow> timeWindows);
}

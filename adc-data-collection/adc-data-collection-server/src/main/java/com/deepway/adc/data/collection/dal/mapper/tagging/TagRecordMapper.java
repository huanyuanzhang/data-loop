package com.deepway.adc.data.collection.dal.mapper.tagging;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.deepway.adc.data.collection.dal.dataobject.tagging.TagRecordDO;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import java.util.Collection;
import java.util.List;

/**
 * 打标时段记录 Mapper（核心事实表）。
 */
@Mapper
public interface TagRecordMapper extends BaseMapper<TagRecordDO> {

    /**
     * CLIP 匹配候选查询：同车 + record_status=2 + deleted=0 + 绝对毫秒半开区间正重叠。
     * 不使用业务日期。命中行的重叠交集由匹配引擎在内存计算，本 SQL 只做粗筛。
     * SQL 见 mapper/tagging/TagRecordMapper.xml（对应技术方案 3.2）。
     *
     * @param vehicleNo    CLIP 车编号
     * @param clipStart    CLIP 开始毫秒
     * @param clipEnd      CLIP 结束毫秒
     */
    List<TagRecordDO> selectMatchCandidates(@Param("vehicleNo") String vehicleNo, @Param("clipStart") Long clipStart, @Param("clipEnd") Long clipEnd);

    /**
     * 批量把记录改到目标状态（确认 / 撤回 / 作废），带原状态集合做乐观约束，返回实际改动行数。
     * SQL 见 mapper/tagging/TagRecordMapper.xml。
     *
     * @param ids            记录ID集合
     * @param targetStatus   目标状态
     * @param allowedFromStatuses 允许的源状态集合，命中其一才更新
     * @param updater        操作人，写入 updater 审计列
     */
    int batchUpdateStatus(@Param("ids") Collection<Long> ids, @Param("targetStatus") Integer targetStatus, @Param("allowedFromStatuses") Collection<Integer> allowedFromStatuses, @Param("updater") String updater);
}

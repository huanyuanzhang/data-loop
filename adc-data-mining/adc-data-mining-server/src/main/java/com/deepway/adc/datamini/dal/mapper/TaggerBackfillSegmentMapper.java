package com.deepway.adc.datamini.dal.mapper;

import com.deepway.adc.datamini.dal.dataobject.TaggerBackfillSegmentDO;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import java.util.List;

/**
 * 补扫分段 Mapper（PostgreSQL tagger_backfill_segment，设计文档 §4.5，D-04）
 * <p>
 * 一行 = 补扫作业行的一个数据分段，段间串行续跑；游标只表示扫描位置（§7.2），
 * 恢复从 cursor 续跑，不用 cursor − seq_from 差值充当扫描条数或进度（D-04）。
 */
@Mapper
public interface TaggerBackfillSegmentMapper {

    /**
     * 新建分段（幂等：UK(task_id, segment_no) 冲突则忽略）
     */
    int insertIgnore(TaggerBackfillSegmentDO segment);

    /**
     * 作业行名下全部分段（按 segment_no 升序，串行续跑取序）
     */
    List<TaggerBackfillSegmentDO> selectByTaskId(@Param("taskId") Long taskId);

    /**
     * 取下一个待跑分段（status 非 DONE，segment_no 最小）；无则返回 null
     */
    TaggerBackfillSegmentDO selectNextRunnable(@Param("taskId") Long taskId);

    /**
     * 每页推进持久化游标（§7.2 断点续跑）
     */
    int updateCursor(@Param("id") Long id, @Param("cursor") Long cursor);

    /**
     * 更新分段状态（PENDING/RUNNING/DONE/FAILED，FAILED 非终态）
     */
    int updateStatus(@Param("id") Long id, @Param("status") String status);

    /**
     * 统计作业行下未完成（非 DONE）分段数（判定作业是否可结算）
     */
    long countUnfinished(@Param("taskId") Long taskId);
}

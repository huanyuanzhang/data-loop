package com.deepway.adc.datamini.repository;

import com.deepway.adc.datamini.dal.dataobject.TaggerBackfillSegmentDO;
import com.deepway.adc.datamini.dal.mapper.TaggerBackfillSegmentMapper;
import jakarta.annotation.Resource;
import org.springframework.stereotype.Repository;

import java.util.List;

/**
 * 补扫分段 Repository（PostgreSQL tagger_backfill_segment，设计文档 §4.5，D-04），
 * 单层委托 {@link TaggerBackfillSegmentMapper}，集中收敛分段建行、取序、游标断点推进、
 * 状态推进与结算清点入口。
 * <p>
 * 一行 = 补扫作业行的一个数据分段，段间串行续跑；游标只表示扫描位置（§7.2），
 * 恢复从 cursor 续跑，不用 cursor − seq_from 差值充当扫描条数或进度（D-04）。
 */
@Repository
public class TaggerBackfillSegmentRepository {

    @Resource
    private TaggerBackfillSegmentMapper backfillSegmentMapper;

    /**
     * 新建分段（幂等：UK(task_id, segment_no) 冲突则忽略）
     */
    public int insertIgnore(TaggerBackfillSegmentDO segment) {
        return backfillSegmentMapper.insertIgnore(segment);
    }

    /**
     * 作业行名下全部分段（按 segment_no 升序，串行续跑取序）
     */
    public List<TaggerBackfillSegmentDO> selectByTaskId(Long taskId) {
        return backfillSegmentMapper.selectByTaskId(taskId);
    }

    /**
     * 取下一个待跑分段（status 非 DONE，segment_no 最小）；无则返回 null
     */
    public TaggerBackfillSegmentDO selectNextRunnable(Long taskId) {
        return backfillSegmentMapper.selectNextRunnable(taskId);
    }

    /**
     * 每页推进持久化游标（§7.2 断点续跑）
     */
    public int updateCursor(Long id, Long cursor) {
        return backfillSegmentMapper.updateCursor(id, cursor);
    }

    /**
     * 更新分段状态（PENDING/RUNNING/DONE/FAILED，FAILED 非终态）
     */
    public int updateStatus(Long id, String status) {
        return backfillSegmentMapper.updateStatus(id, status);
    }

    /**
     * 统计作业行下未完成（非 DONE）分段数（判定作业是否可结算）
     */
    public long countUnfinished(Long taskId) {
        return backfillSegmentMapper.countUnfinished(taskId);
    }
}

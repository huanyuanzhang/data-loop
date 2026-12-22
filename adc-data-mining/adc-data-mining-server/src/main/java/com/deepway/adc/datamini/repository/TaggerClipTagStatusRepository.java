package com.deepway.adc.datamini.repository;

import com.deepway.adc.datamini.dal.dataobject.ClipTagStatusRowDO;
import com.deepway.adc.datamini.dal.dataobject.TaggerClipTagStatusDO;
import com.deepway.adc.datamini.dal.mapper.TaggerClipTagStatusMapper;
import jakarta.annotation.Resource;
import org.springframework.stereotype.Repository;

import java.time.LocalDateTime;
import java.util.List;

/**
 * 打标账本最新态 Repository（PostgreSQL clip_tag_status，设计文档 §4.3，方案 D 行内正交双维度），
 * 集中封装 A 组·达成态推进、B 组·尝试态收敛与查询/分页入口。
 * <p>
 * A 组·达成态：单调前进，版本比较在 service 层用 VersionCompare 完成后写入（{@link #advanceAchieved}）；
 * B 组·尝试态收敛规则（§3.3）：仅当 (新版本 > 当前版本) 或 (版本相同且新结果时间更晚) 才覆盖，
 * 比较逻辑在 service 层实现（SELECT ... FOR UPDATE 锁行后内存比较，防乱序回调）。
 */
@Repository
public class TaggerClipTagStatusRepository {

    @Resource
    private TaggerClipTagStatusMapper clipTagStatusMapper;

    /**
     * 发起时尝试态置 DISPATCHED（§8.1，仅写 B 组，不动 A 组）：
     * 无行插入；有行且"同版本已 SUCCESS"不降级，其余覆盖为在途
     */
    public int upsertDispatched(String clipNo, Long taggerId, String attemptVersion, String attemptRunId) {
        return clipTagStatusMapper.upsertDispatched(clipNo, taggerId, attemptVersion, attemptRunId);
    }

    /**
     * A 组·达成态推进（§6.2）：入账 SUCCESS 且版本更高（service 层 VersionCompare 已判定）时写入；
     * 单调不减，天然幂等抗乱序，并发安全由 A 组已持有的 FOR UPDATE 行锁覆盖
     */
    public int advanceAchieved(String clipNo, Long taggerId, String achievedVersion, LocalDateTime achievedAt,
                               Long achievedHistoryId) {
        return clipTagStatusMapper.advanceAchieved(clipNo, taggerId, achievedVersion, achievedAt, achievedHistoryId);
    }

    /**
     * 插入最新态行（收敛判定后无行场景，A/B 两组一次写齐）
     */
    public int insert(TaggerClipTagStatusDO status) {
        return clipTagStatusMapper.insert(status);
    }

    /**
     * 行级锁查询（入账收敛比较用，§5.3 回调乱序防护）
     */
    public TaggerClipTagStatusDO selectByClipNoAndTaggerIdForUpdate(String clipNo, Long taggerId) {
        return clipTagStatusMapper.selectByClipNoAndTaggerIdForUpdate(clipNo, taggerId);
    }

    /**
     * 按 (clip, tagger) 查询
     */
    public TaggerClipTagStatusDO selectByClipNoAndTaggerId(String clipNo, Long taggerId) {
        return clipTagStatusMapper.selectByClipNoAndTaggerId(clipNo, taggerId);
    }

    /**
     * B 组·尝试态收敛更新（service 层已判定"更新"才调用；不触碰 A 组 achieved_*）
     */
    public int updateConverged(TaggerClipTagStatusDO status) {
        return clipTagStatusMapper.updateConverged(status);
    }

    /**
     * 某 clip 的全部 tagger 最新态（Clip 详情页 §9.5）
     */
    public List<TaggerClipTagStatusDO> selectByClipNo(String clipNo) {
        return clipTagStatusMapper.selectByClipNo(clipNo);
    }

    /**
     * 多 clip 批量取全部 tagger 最新态：页级复核用，调用方按 clip_no 分组，
     * 替代循环内逐 clip {@link #selectByClipNo} 的 N+1。
     */
    public List<TaggerClipTagStatusDO> selectByClipNos(List<String> clipNos) {
        return clipTagStatusMapper.selectByClipNos(clipNos);
    }

    /**
     * 打标最新态分页（G3，join tagger / dm_clip 的行视图，updated_at 倒序）
     */
    public List<ClipTagStatusRowDO> selectStatusPage(String clipNo, Long taggerId, String attemptStatus,
                                                     int limit, int offset) {
        return clipTagStatusMapper.selectStatusPage(clipNo, taggerId, attemptStatus, limit, offset);
    }

    /**
     * 打标最新态分页总数（同条件）
     */
    public long countStatusPage(String clipNo, Long taggerId, String attemptStatus) {
        return clipTagStatusMapper.countStatusPage(clipNo, taggerId, attemptStatus);
    }

    /**
     * 某 run 名下仍在途（attempt_status = DISPATCHED）的 clip 状态行（超时巡检兜底）
     */
    public List<TaggerClipTagStatusDO> selectByRunIdAndDispatched(String pipelineRunId) {
        return clipTagStatusMapper.selectByRunIdAndDispatched(pipelineRunId);
    }

    /**
     * 超时兜底：run 名下在途行尝试态置 FAILED，attempt_error_code 记 TIMEOUT（§3.4 超时视同 FAILED）
     */
    public int updateToFailedByRunId(String pipelineRunId, String errorCode) {
        return clipTagStatusMapper.updateToFailedByRunId(pipelineRunId, errorCode);
    }

    /**
     * 人工重试前置守卫：清零 fail_count（仅非在途行）；0 行 = 同 (clip, tagger) 存在 DISPATCHED 在途，调用方中止
     */
    public int resetFailCountGuarded(String clipNo, Long taggerId) {
        return clipTagStatusMapper.resetFailCountGuarded(clipNo, taggerId);
    }
}

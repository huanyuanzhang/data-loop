package com.deepway.adc.datamini.dal.mapper;

import com.deepway.adc.datamini.dal.dataobject.ClipTagStatusRowDO;
import com.deepway.adc.datamini.dal.dataobject.TaggerClipTagStatusDO;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import java.time.LocalDateTime;
import java.util.List;

/**
 * 打标账本最新态 Mapper（PostgreSQL clip_tag_status，设计文档 §4.3，方案 D 行内正交双维度）
 * <p>
 * A 组·达成态：单调前进，版本比较在 service 层用 VersionCompare 完成后写入（{@link #advanceAchieved}）；
 * B 组·尝试态收敛规则（§3.3）：仅当 (新版本 > 当前版本) 或 (版本相同且新结果时间更晚) 才覆盖，
 * 比较逻辑在 service 层实现（SELECT ... FOR UPDATE 锁行后内存比较，防乱序回调）。
 */
@Mapper
public interface TaggerClipTagStatusMapper {

    /**
     * 发起时尝试态置 DISPATCHED（§8.1，仅写 B 组，不动 A 组）：
     * 无行插入；有行且"同版本已 SUCCESS"不降级，其余覆盖为在途
     */
    int upsertDispatched(@Param("clipNo") String clipNo,
                         @Param("taggerId") Long taggerId,
                         @Param("attemptVersion") String attemptVersion,
                         @Param("attemptRunId") String attemptRunId);

    /**
     * A 组·达成态推进（§6.2）：入账 SUCCESS 且版本更高（service 层 VersionCompare 已判定）时写入；
     * 单调不减，天然幂等抗乱序，并发安全由 A 组已持有的 FOR UPDATE 行锁覆盖
     */
    int advanceAchieved(@Param("clipNo") String clipNo,
                        @Param("taggerId") Long taggerId,
                        @Param("achievedVersion") String achievedVersion,
                        @Param("achievedAt") LocalDateTime achievedAt,
                        @Param("achievedHistoryId") Long achievedHistoryId);

    /**
     * 插入最新态行（收敛判定后无行场景，A/B 两组一次写齐）
     */
    int insert(TaggerClipTagStatusDO status);

    /**
     * 行级锁查询（入账收敛比较用，§5.3 回调乱序防护）
     */
    TaggerClipTagStatusDO selectByClipNoAndTaggerIdForUpdate(@Param("clipNo") String clipNo,
                                                       @Param("taggerId") Long taggerId);

    /**
     * 按 (clip, tagger) 查询
     */
    TaggerClipTagStatusDO selectByClipNoAndTaggerId(@Param("clipNo") String clipNo,
                                              @Param("taggerId") Long taggerId);

    /**
     * B 组·尝试态收敛更新（service 层已判定"更新"才调用；不触碰 A 组 achieved_*）
     */
    int updateConverged(TaggerClipTagStatusDO status);

    /**
     * 某 clip 的全部 tagger 最新态（Clip 详情页 §9.5）
     */
    List<TaggerClipTagStatusDO> selectByClipNo(@Param("clipNo") String clipNo);

    /**
     * 多 clip 批量取全部 tagger 最新态：页级复核用，调用方按 clip_no 分组，
     * 替代循环内逐 clip {@link #selectByClipNo} 的 N+1。
     */
    List<TaggerClipTagStatusDO> selectByClipNos(@Param("clipNos") List<String> clipNos);

    /**
     * 打标最新态分页（G3，join tagger / dm_clip 的行视图，updated_at 倒序）
     */
    List<ClipTagStatusRowDO> selectStatusPage(@Param("clipNo") String clipNo,
                                              @Param("taggerId") Long taggerId,
                                              @Param("attemptStatus") String attemptStatus,
                                              @Param("limit") int limit,
                                              @Param("offset") int offset);

    /**
     * 打标最新态分页总数（同条件）
     */
    long countStatusPage(@Param("clipNo") String clipNo,
                         @Param("taggerId") Long taggerId,
                         @Param("attemptStatus") String attemptStatus);

    /**
     * 某 run 名下仍在途（attempt_status = DISPATCHED）的 clip 状态行（超时巡检兜底）
     */
    List<TaggerClipTagStatusDO> selectByRunIdAndDispatched(@Param("pipelineRunId") String pipelineRunId);

    /**
     * 超时兜底：run 名下在途行尝试态置 FAILED，attempt_error_code 记 TIMEOUT（§3.4 超时视同 FAILED）
     */
    int updateToFailedByRunId(@Param("pipelineRunId") String pipelineRunId,
                              @Param("errorCode") String errorCode);

    /**
     * 人工重试前置守卫：清零 fail_count（仅非在途行）；0 行 = 同 (clip, tagger) 存在 DISPATCHED 在途，调用方中止
     */
    int resetFailCountGuarded(@Param("clipNo") String clipNo,
                              @Param("taggerId") Long taggerId);
}

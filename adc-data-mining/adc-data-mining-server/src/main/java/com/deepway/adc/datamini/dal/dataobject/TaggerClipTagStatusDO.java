package com.deepway.adc.datamini.dal.dataobject;

import lombok.Data;

import java.time.LocalDateTime;

/**
 * 打标账本最新态数据对象（PostgreSQL clip_tag_status，设计文档 §4.3，方案 D 行内正交双维度）
 * <p>
 * 一行 = 一个 (clip, tagger) 的两个正交结论，UK(clip_no, tagger_id)：
 * <ul>
 *   <li><b>A 组·达成态</b>（achievedVersion / achievedAt / achievedHistoryId）：当前挂在 clip 上的
 *       标签版本，单调不减；仅入账 SUCCESS 且版本更高时前进，是 history 的真投影、可重建；</li>
 *   <li><b>B 组·尝试态</b>（attemptVersion / attemptStatus / attemptErrorCode / attemptRunId /
 *       attemptHistoryId / failCount）：最近一次针对最新目标的尝试进展，由发起 + 回调 + 超时兜底
 *       事件驱动（§3.3 收敛规则）；发起不写 history，<b>显式声明不可从 history 重建</b>。</li>
 * </ul>
 */
@Data
public class TaggerClipTagStatusDO {

    /** 自增主键 */
    private Long id;

    /** 上游业务编号（dm_clip.clip_no） */
    private String clipNo;

    /** tagger */
    private Long taggerId;

    // ---------------- A 组 · 达成态（history 的真投影，单调不减，可重建） ----------------

    /** 当前已达成（挂在 clip 上）的版本；仅回调 SUCCESS 且版本更高时前进 */
    private String achievedVersion;

    /** achievedVersion 的达成时间，与 achieved_version 成对 */
    private LocalDateTime achievedAt;

    /** 达成该版本的 history 行 ID */
    private Long achievedHistoryId;

    // ---------------- B 组 · 尝试态（事件驱动，非投影、不可重建） ----------------

    /** 最近一次尝试的目标版本（发起/回调覆盖，§3.3 收敛规则） */
    private String attemptVersion;

    /** 最近一次尝试的执行状态（§3.4 A）；DISPATCHED = clip 级在途标记 */
    private String attemptStatus;

    /** 最近一次失败的错误码（超时兜底记 TIMEOUT），成功时置 NULL */
    private String attemptErrorCode;

    /** 最近一次平台 run 实例 ID */
    private String attemptRunId;

    /** 最近一次入账的 history 行 ID（失败行也指向它） */
    private Long attemptHistoryId;

    private LocalDateTime updatedAt;

    /** 行首次落库时间（首次发起插入或首次入账时生成，之后不变；纯留痕） */
    private LocalDateTime createdAt;

    /** 连续失败次数（驱动重试上限与 DEAD 判定，P1 起用） */
    private Integer failCount;
}

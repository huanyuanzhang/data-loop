package com.deepway.adc.datamini.dal.dataobject;

import lombok.Data;

import java.time.LocalDateTime;

/**
 * 打标最新态分页行（G3 Clip 查询页，tagger_clip_tag_status × tagger × dm_clip 联查视图）
 * <p>
 * 非单表 DO：以 tagger_clip_tag_status 行为主体（方案 D 双维度字段原样透出），
 * join tagger 补 tagger_code/tagger_name、join dm_clip 补 source_type，供列表直读。
 */
@Data
public class ClipTagStatusRowDO {

    /** tagger_clip_tag_status.id */
    private Long id;

    /** 上游业务编号（dm_clip.clip_no） */
    private String clipNo;

    /** tagger */
    private Long taggerId;

    /** tagger 业务唯一码（join tagger） */
    private String taggerCode;

    /** tagger 显示名（join tagger） */
    private String taggerName;

    /** clip 来源类型（join dm_clip；clip 不存在时为 NULL） */
    private String sourceType;

    // ---------------- A 组 · 达成态 ----------------

    /** 当前已达成（挂在 clip 上）的版本 */
    private String achievedVersion;

    /** achievedVersion 的达成时间 */
    private LocalDateTime achievedAt;

    /** 达成该版本的 history 行 ID */
    private Long achievedHistoryId;

    // ---------------- B 组 · 尝试态 ----------------

    /** 最近一次尝试的目标版本 */
    private String attemptVersion;

    /** 最近一次尝试的执行状态（§3.4 A） */
    private String attemptStatus;

    /** 最近一次失败的错误码（超时兜底记 TIMEOUT） */
    private String attemptErrorCode;

    /** 最近一次平台 run 实例 ID */
    private String attemptRunId;

    /** 最近一次入账的 history 行 ID */
    private Long attemptHistoryId;

    private LocalDateTime updatedAt;

    /** 连续失败次数 */
    private Integer failCount;
}

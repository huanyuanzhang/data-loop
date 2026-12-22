package com.deepway.adc.datamini.service.dto.tagger;

import lombok.Data;

/**
 * 滞留 FAILED 缺口分组（BO）：滞留 FAILED 行（无主或挂在终态任务上、且无在途）按 (tagger, targetVersion) 聚合，
 * 供 sweep 判定版本不符删行 / 版本匹配释放后重建 BACKFILL。
 * <p>
 * eligibleCount = status.fail_count 未达上限的可重派行数（status 行缺失视为可重派），
 * 为 0 的分组不建作业（FAIL_LIMIT_EXCEEDED，滞留交人工）。
 */
@Data
public class TaggerFailedGapGroupBO {

    private Long taggerId;

    private String targetVersion;

    /** 分组滞留 FAILED 总行数 */
    private long failedCount;

    /** 其中挂在终态任务上（task_id 非空）待释放的行数 */
    private long heldCount;

    /** fail_count 未达上限的可重派行数 */
    private long eligibleCount;
}

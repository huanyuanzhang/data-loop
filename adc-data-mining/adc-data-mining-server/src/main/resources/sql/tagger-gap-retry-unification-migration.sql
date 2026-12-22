-- =====================================================================
-- Tagger 统一失败重跑（RETRY 接管 FAILED + 超时）— PostgreSQL 迁移脚本
-- 定位：超时结算改「释放 + 置 FAILED」，RETRY 调度轮每 tagger 扫一页 FAILED 行（含滞留行）
--       直接认领发起；fail_count 达上限行不再自动重试，转人工分页/删除/重试；
--       BACKFILL 扫描排除 FAILED，失败域边界清晰。
-- 关联查询入口：TaggerClipTagGapMapper.scanFailedForRetry / pageFailedGaps / scanFailedGroups
-- =====================================================================

-- 超时待重试旁路下线：超时结算改「释放 + 置 FAILED」，统一走 FAILED 域（列与配套索引一并移除）
ALTER TABLE tagger_clip_tag_gap DROP COLUMN IF EXISTS timeout_retry_flag;
DROP INDEX IF EXISTS idx_tagger_clip_tag_gap_retry;

-- 统一失败重跑扫描索引（自 sweep schema 迁来）：每 tagger 按 (tagger_id, target_version) 扫一页
-- FAILED 行（含挂在终态任务上的滞留行，task_id 非空），部分索引只按 gap_type 收窄
CREATE INDEX IF NOT EXISTS idx_tagger_clip_tag_gap_failed_sweep
    ON tagger_clip_tag_gap (tagger_id, target_version)
    WHERE gap_type = 'FAILED';

-- =====================================================================
-- V3: 检索历史按调用用户隔离
-- 门户调用方经 X-Mining-User-Id 传入身份，历史记录需要区分「是谁搜的」；
-- 本地前端仍看全部，因此老数据统一归属 anonymous。
-- =====================================================================

ALTER TABLE mining_search_history
    ADD COLUMN IF NOT EXISTS user_id VARCHAR(64) NOT NULL DEFAULT 'anonymous';

CREATE INDEX IF NOT EXISTS idx_mining_search_history_user_created
    ON mining_search_history (user_id, created_at DESC);

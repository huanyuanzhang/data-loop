-- 标签结果分页查询优化（生产环境迁移脚本）
--
-- 目标：建立动态分页的通用时间访问路径，并优化已观测到的来源筛选慢查询。
-- 说明：infra_tag_result 是分区表；以下父表索引会为现有分区建立对应索引，
--       包括 DEFAULT 分区。生产执行前请按数据库变更规范评估锁影响，
--       大表建议在低峰期逐分区建立 CONCURRENTLY 索引后再挂接父索引。

CREATE INDEX IF NOT EXISTS idx_infra_tag_result_create_time_alive
    ON public.infra_tag_result (create_time DESC, id DESC)
    WHERE deleted = 0;

CREATE INDEX IF NOT EXISTS idx_infra_tag_result_source_time_alive
    ON public.infra_tag_result (source, create_time DESC, id DESC)
    WHERE deleted = 0;

-- entity_id/entity_vin/target_id 均为包含式匹配；实体类型索引不能让 entity_id 阻断时间排序。
CREATE INDEX IF NOT EXISTS idx_infra_tag_result_entity_type_time_alive
    ON public.infra_tag_result (entity_type, create_time DESC, id DESC)
    WHERE deleted = 0;

-- CLIP 台账详情按 entity_type + entity_id 精确查最近匹配季度内的结果；create_time 仍作为分区裁剪条件。
CREATE INDEX IF NOT EXISTS idx_infra_tag_result_entity_exact_time_alive
    ON public.infra_tag_result (entity_type, entity_id, create_time DESC, id DESC)
    WHERE deleted = 0;

DROP INDEX IF EXISTS public.idx_infra_tag_result_entity_time;

-- status 受检查约束限制为 1，该索引没有区分度，且已被 create_time 索引覆盖。
DROP INDEX IF EXISTS public.idx_infra_tag_result_status_time;

-- 建完索引后刷新父表及分区统计信息，帮助优化器选择新索引。
ANALYZE public.infra_tag_result;

-- 若 EXPLAIN (ANALYZE, BUFFERS) 仍显示大量 Heap Fetches，需在低峰期对命中的活跃分区执行：
-- VACUUM (ANALYZE) public.infra_tag_result_yyyy_qn;
--
-- 以下三个字段使用 LIKE '%keyword%'，普通 B-Tree 无法加速。只有慢查询统计确认它们是高频条件后，
-- 才启用 pg_trgm 和对应 GIN 索引；GIN 会增加磁盘占用及写入成本，不作为默认迁移项。
-- CREATE EXTENSION IF NOT EXISTS pg_trgm;
-- CREATE INDEX idx_infra_tag_result_entity_id_trgm_alive
--     ON public.infra_tag_result USING GIN (entity_id gin_trgm_ops) WHERE deleted = 0;
-- CREATE INDEX idx_infra_tag_result_entity_vin_trgm_alive
--     ON public.infra_tag_result USING GIN (entity_vin gin_trgm_ops) WHERE deleted = 0;
-- CREATE INDEX idx_infra_tag_result_target_id_trgm_alive
--     ON public.infra_tag_result USING GIN (target_id gin_trgm_ops) WHERE deleted = 0;

-- 回滚（确认不再需要该优化索引后执行）：
-- CREATE INDEX idx_infra_tag_result_status_time
--     ON public.infra_tag_result (status, create_time DESC, id DESC) WHERE deleted = 0;
-- CREATE INDEX idx_infra_tag_result_entity_time
--     ON public.infra_tag_result (entity_type, entity_id, create_time DESC, id DESC)
--     WHERE deleted = 0;
-- DROP INDEX IF EXISTS public.idx_infra_tag_result_entity_type_time_alive;
-- DROP INDEX IF EXISTS public.idx_infra_tag_result_entity_exact_time_alive;
-- DROP INDEX IF EXISTS public.idx_infra_tag_result_source_time_alive;
-- DROP INDEX IF EXISTS public.idx_infra_tag_result_create_time_alive;

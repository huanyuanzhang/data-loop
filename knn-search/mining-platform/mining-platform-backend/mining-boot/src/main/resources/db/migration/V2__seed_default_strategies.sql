-- =====================================================================
-- V2: 预置默认检索策略模板（可直接用于文搜图与 A/B 对比）
-- =====================================================================

INSERT INTO mining_search_strategy (
    code, name,
    enable_image_vec, enable_text_vec, enable_fulltext,
    fulltext_fields, fulltext_match_mode, recall_top_k,
    fusion_method, rrf_k, weight_image_vec, weight_text_vec, weight_fulltext,
    rerank_enabled, rerank_top_k, rerank_fail_open, is_default, description
) VALUES
(
    'hybrid-rrf-default',
    '三路加权 RRF（图向量+文向量+中文分词）',
    TRUE, TRUE, TRUE,
    'caption_zh', 'MATCH_ANY', 100,
    'WEIGHTED_RRF', 60, 0.50, 0.30, 0.20,
    FALSE, 30, TRUE, TRUE,
    '默认推荐策略：图向量为主，结合描述文本向量与中文 BM25 分词召回，采用加权 RRF 消除分数尺度差异。'
),
(
    'image-vec-only',
    '纯图向量检索（跨模态视觉）',
    TRUE, FALSE, FALSE,
    'caption_zh', 'MATCH_ANY', 100,
    'WEIGHTED_RRF', 60, 1.00, 0.00, 0.00,
    FALSE, 30, TRUE, FALSE,
    '仅使用多模态图像向量 image_vec 召回，适合尚未生成 caption 的存量帧或纯视觉语义评测。'
),
(
    'dual-vec-minmax',
    '双向量归一化加权（图向量+文向量）',
    TRUE, TRUE, FALSE,
    'caption_zh', 'MATCH_ANY', 100,
    'MINMAX_WEIGHTED', 60, 0.60, 0.40, 0.00,
    FALSE, 30, TRUE, FALSE,
    '图向量与描述文本向量各路做 Min-Max 归一化后按 6:4 线性加权，便于与 RRF 对比。'
),
(
    'fulltext-bm25-only',
    '纯中文分词检索（BM25）',
    FALSE, FALSE, TRUE,
    'caption_zh,tags_text', 'MATCH_ANY', 100,
    'WEIGHTED_RRF', 60, 0.00, 0.00, 1.00,
    FALSE, 30, TRUE, FALSE,
    '纯关键词/智驾专有名词分词召回（如防撞缓冲车、反光锥桶、潮汐车道）。'
)
ON CONFLICT (code) DO NOTHING;

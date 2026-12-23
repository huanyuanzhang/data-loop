-- =====================================================================
-- V1: 多模态数据挖掘平台元数据核心表
-- =====================================================================

CREATE TABLE IF NOT EXISTS mining_object_storage (
    id                  BIGSERIAL PRIMARY KEY,
    code                VARCHAR(64)  NOT NULL UNIQUE,
    name                VARCHAR(128) NOT NULL,
    storage_type        VARCHAR(16)  NOT NULL, -- BOS | OSS
    endpoint            VARCHAR(256) NOT NULL,
    region              VARCHAR(64)  NOT NULL DEFAULT '',
    default_bucket      VARCHAR(128) NOT NULL DEFAULT '',
    access_key          VARCHAR(256) NOT NULL DEFAULT '',
    secret_key_cipher   TEXT,
    description         TEXT         NOT NULL DEFAULT '',
    enabled             BOOLEAN      NOT NULL DEFAULT TRUE,
    created_at          TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS mining_vector_datasource (
    id                  BIGSERIAL PRIMARY KEY,
    code                VARCHAR(64)  NOT NULL UNIQUE,
    name                VARCHAR(128) NOT NULL,
    engine_type         VARCHAR(32)  NOT NULL, -- SELECTDB | MILVUS
    host                VARCHAR(256) NOT NULL,
    port                INTEGER      NOT NULL,
    database_name       VARCHAR(128) NOT NULL DEFAULT '',
    username            VARCHAR(128) NOT NULL DEFAULT '',
    password_cipher     TEXT,
    extra_config_json   TEXT         NOT NULL DEFAULT '{}',
    description         TEXT         NOT NULL DEFAULT '',
    enabled             BOOLEAN      NOT NULL DEFAULT TRUE,
    last_check_status   VARCHAR(32)  NOT NULL DEFAULT 'UNKNOWN',
    last_check_message  TEXT         NOT NULL DEFAULT '',
    last_checked_at     TIMESTAMPTZ,
    created_at          TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS mining_embedding_model (
    id                          BIGSERIAL PRIMARY KEY,
    code                        VARCHAR(64)  NOT NULL UNIQUE,
    name                        VARCHAR(128) NOT NULL,
    provider_type               VARCHAR(32)  NOT NULL, -- QWEN3_VL_HTTP | OPENAI_COMPAT
    endpoint_url                VARCHAR(512) NOT NULL,
    model_name                  VARCHAR(128) NOT NULL DEFAULT '',
    api_key_cipher              TEXT,
    modalities                  VARCHAR(64)  NOT NULL DEFAULT 'MULTIMODAL', -- TEXT | IMAGE | MULTIMODAL
    dimension                   INTEGER      NOT NULL DEFAULT 1024,
    normalize                   BOOLEAN      NOT NULL DEFAULT TRUE,
    default_text_instruction    TEXT         NOT NULL DEFAULT 'Retrieve driving scene frames matching this description.',
    default_image_instruction   TEXT         NOT NULL DEFAULT 'Represent this camera frame for retrieval.',
    timeout_ms                  INTEGER      NOT NULL DEFAULT 60000,
    extra_config_json           TEXT         NOT NULL DEFAULT '{}',
    description                 TEXT         NOT NULL DEFAULT '',
    enabled                     BOOLEAN      NOT NULL DEFAULT TRUE,
    created_at                  TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    updated_at                  TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS mining_reranker_model (
    id                  BIGSERIAL PRIMARY KEY,
    code                VARCHAR(64)  NOT NULL UNIQUE,
    name                VARCHAR(128) NOT NULL,
    provider_type       VARCHAR(32)  NOT NULL, -- QWEN3_VL_RERANKER | COHERE_COMPAT | CUSTOM_HTTP
    endpoint_url        VARCHAR(512) NOT NULL,
    model_name          VARCHAR(128) NOT NULL DEFAULT '',
    api_key_cipher      TEXT,
    input_mode          VARCHAR(32)  NOT NULL DEFAULT 'IMAGE_TEXT', -- IMAGE_TEXT | TEXT_ONLY
    timeout_ms          INTEGER      NOT NULL DEFAULT 60000,
    extra_config_json   TEXT         NOT NULL DEFAULT '{}',
    description         TEXT         NOT NULL DEFAULT '',
    enabled             BOOLEAN      NOT NULL DEFAULT TRUE,
    created_at          TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS mining_retrieval_index (
    id                          BIGSERIAL PRIMARY KEY,
    code                        VARCHAR(64)  NOT NULL UNIQUE,
    name                        VARCHAR(128) NOT NULL,
    datasource_id               BIGINT       NOT NULL REFERENCES mining_vector_datasource(id),
    collection_or_table         VARCHAR(128) NOT NULL,
    embedding_ver_filter        VARCHAR(64)  NOT NULL DEFAULT '',
    image_embedding_model_id    BIGINT       NOT NULL REFERENCES mining_embedding_model(id),
    text_embedding_model_id     BIGINT       REFERENCES mining_embedding_model(id),
    storage_id                  BIGINT       REFERENCES mining_object_storage(id),
    field_mapping_json          TEXT         NOT NULL DEFAULT '{}',
    description                 TEXT         NOT NULL DEFAULT '',
    enabled                     BOOLEAN      NOT NULL DEFAULT TRUE,
    created_at                  TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    updated_at                  TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS mining_search_strategy (
    id                      BIGSERIAL PRIMARY KEY,
    code                    VARCHAR(64)      NOT NULL UNIQUE,
    name                    VARCHAR(128)     NOT NULL,
    enable_image_vec        BOOLEAN          NOT NULL DEFAULT TRUE,
    enable_text_vec         BOOLEAN          NOT NULL DEFAULT TRUE,
    enable_fulltext         BOOLEAN          NOT NULL DEFAULT TRUE,
    fulltext_fields         VARCHAR(256)     NOT NULL DEFAULT 'caption_zh',
    fulltext_match_mode     VARCHAR(32)      NOT NULL DEFAULT 'MATCH_ANY', -- MATCH_ANY | MATCH_ALL | MATCH_PHRASE
    recall_top_k            INTEGER          NOT NULL DEFAULT 100,
    fusion_method           VARCHAR(32)      NOT NULL DEFAULT 'WEIGHTED_RRF', -- WEIGHTED_RRF | MINMAX_WEIGHTED
    rrf_k                   INTEGER          NOT NULL DEFAULT 60,
    weight_image_vec        DOUBLE PRECISION NOT NULL DEFAULT 0.5,
    weight_text_vec         DOUBLE PRECISION NOT NULL DEFAULT 0.3,
    weight_fulltext         DOUBLE PRECISION NOT NULL DEFAULT 0.2,
    rerank_enabled          BOOLEAN          NOT NULL DEFAULT FALSE,
    reranker_model_id       BIGINT           REFERENCES mining_reranker_model(id),
    rerank_top_k            INTEGER          NOT NULL DEFAULT 30,
    rerank_fail_open        BOOLEAN          NOT NULL DEFAULT TRUE,
    is_default              BOOLEAN          NOT NULL DEFAULT FALSE,
    description             TEXT             NOT NULL DEFAULT '',
    created_at              TIMESTAMPTZ      NOT NULL DEFAULT NOW(),
    updated_at              TIMESTAMPTZ      NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS mining_search_history (
    id                      BIGSERIAL PRIMARY KEY,
    search_type             VARCHAR(32)  NOT NULL, -- TEXT_TO_IMAGE | IMAGE_TO_IMAGE | COMPARE
    index_codes             VARCHAR(256) NOT NULL,
    strategy_code           VARCHAR(64)  NOT NULL DEFAULT '',
    strategy_snapshot_json  TEXT         NOT NULL DEFAULT '{}',
    query_text              TEXT         NOT NULL DEFAULT '',
    query_image_hint        VARCHAR(512) NOT NULL DEFAULT '',
    filter_json             TEXT         NOT NULL DEFAULT '{}',
    result_count            INTEGER      NOT NULL DEFAULT 0,
    total_latency_ms        BIGINT       NOT NULL DEFAULT 0,
    latency_breakdown_json  TEXT         NOT NULL DEFAULT '{}',
    created_at              TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_mining_search_history_created_at
    ON mining_search_history (created_at DESC);

-- P0 可靠性闭环增量迁移：在切换消费者与发起入口前执行。
ALTER TABLE tagger_dispatch_batch
    ADD COLUMN IF NOT EXISTS dispatch_state VARCHAR(16) NOT NULL DEFAULT 'PREPARED',
    ADD COLUMN IF NOT EXISTS dispatch_started_at TIMESTAMP,
    ADD COLUMN IF NOT EXISTS dispatch_error VARCHAR(512);

CREATE TABLE IF NOT EXISTS tagger_pending_event (
    id BIGSERIAL PRIMARY KEY,
    event_type VARCHAR(32) NOT NULL,
    status VARCHAR(16) NOT NULL DEFAULT 'WAITING',
    topic VARCHAR(128) NOT NULL,
    tag VARCHAR(128) NOT NULL DEFAULT '',
    consumer_group VARCHAR(128) NOT NULL,
    message_id VARCHAR(128) NOT NULL,
    payload TEXT NOT NULL,
    pipeline_id VARCHAR(128),
    pipeline_run_id VARCHAR(64),
    clip_no VARCHAR(64),
    retry_count INT NOT NULL DEFAULT 0,
    last_error VARCHAR(512),
    first_received_at TIMESTAMP NOT NULL DEFAULT NOW(),
    next_retry_at TIMESTAMP NOT NULL DEFAULT NOW(),
    lease_until TIMESTAMP,
    completed_at TIMESTAMP,
    created_at TIMESTAMP NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMP NOT NULL DEFAULT NOW(),
    CONSTRAINT uk_tagger_pending_event_message UNIQUE (topic, consumer_group, message_id)
);
COMMENT ON TABLE tagger_pending_event IS '打标待处理MQ事件';
CREATE INDEX IF NOT EXISTS idx_tagger_pending_event_ready
    ON tagger_pending_event (status, next_retry_at);

## 修改点：
```sql
CREATE TABLE infra_tag_modify_record (
  id                 BIGSERIAL PRIMARY KEY,

  -- 修改目标身份（与结果表业务身份对齐）
  clip_no            VARCHAR(128) NOT NULL,    -- = infra_tag_result.entity_id
  entity_type        VARCHAR(16)  NOT NULL,    -- CLIP / FRAME
  entity_vin         VARCHAR(64)  NOT NULL,    -- 车牌号
  target_id          VARCHAR(64),              -- 识别出的目标ID=
  
  tag_code           VARCHAR(128) NOT NULL,
  tag_name           VARCHAR(256) NOT NULL,   【 允许为null，  增加 tagvalue】
  tag_value          VARCHAR(256),
  value_type         VARCHAR(32)  NOT NULL,    -- ENUM / NUMBER /BOOLEAN
  start_time         BIGINT,                   -- 统一纳秒（§4.5）
  end_time           BIGINT,                   -- 统一纳秒（§4.5）
 
- ## 修改点 ： 【状态改为数字】
  operation_type     VARCHAR(16)  NOT NULL,    -- CREATE / UPDATE / DELETE   
- ## 修改点 ： 【状态改为数字】
  record_status      VARCHAR(16)  NOT NULL DEFAULT 'SUBMITTED', -- SUBMITTED / CONFIRMED  / CANCELLED

  source_snapshot    JSONB,                    -- 修改之前 的历史 标签数据；用于后续的数据溯源

  
  -- 操作人与审计
  operator_id        BIGINT       NOT NULL,    -- 登录态解析所得，前端不可伪造
  operator_name      VARCHAR(64),
  confirm_time       TIMESTAMP,
  remark             VARCHAR(512),             -- 修改原因

  -- 常规列（工程 BaseDO 约定）
  creator            VARCHAR(64)  NOT NULL DEFAULT '',
  create_time        TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updater            VARCHAR(64)  NOT NULL DEFAULT '',
  update_time        TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  deleted            INT          NOT NULL DEFAULT 0
);
COMMENT ON TABLE infra_tag_modify_record IS '标签修改记录（提交-自确认两段式，永久审计留痕）';
- ##修改点：增加联合主键：clip_no、tag_code、tag_value、start_time、 end_time ， 唯一索引
CREATE INDEX idx_modify_clip_tag ON infra_tag_modify_record (clip_no, tag_code);
CREATE INDEX idx_modify_status   ON infra_tag_modify_record (clip_no，record_status);
```

## 补充：
是否需要  ：source_identity    JSONB        NOT NULL,    -- 同步定位键（结构见 §4.3）
你当时增加这个字段的逻辑是什么？

package com.deepway.adc.datamini.dal.dataobject;

import lombok.Data;

import java.time.LocalDateTime;

/**
 * 审计日志数据对象（PostgreSQL audit_log，设计文档 §12）
 * <p>
 * P0 仅覆盖配置类操作留痕：注册 tagger、登记/激活版本、绑定变更、上下线、scope 配置变更。
 */
@Data
public class TaggerAuditLogDO {

    /** 自增主键 */
    private Long id;

    /** 操作人（登录用户昵称 / ID，兜底配置固定值） */
    private String operator;

    /** 操作类型：CREATE / UPDATE / ONLINE / OFFLINE / REGISTER_VERSION / ACTIVATE_VERSION / BINDING_CHANGE / SCOPE_CHANGE */
    private String action;

    /** 操作对象类型：TAGGER / TAGGER_VERSION / TAGGER_SCOPE / TAGGER_TASK_BINDING */
    private String targetType;

    /** 操作对象 ID */
    private String targetId;

    /** 变更前后值 JSON */
    private String detail;

    private LocalDateTime createdAt;
}

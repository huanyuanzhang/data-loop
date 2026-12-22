package com.deepway.adc.datamini.dal.mapper;

import com.deepway.adc.datamini.dal.dataobject.TaggerAuditLogDO;
import org.apache.ibatis.annotations.Mapper;

/**
 * 审计日志 Mapper（PostgreSQL audit_log，设计文档 §12，P0 仅配置类操作留痕）
 */
@Mapper
public interface TaggerAuditLogMapper {

    /**
     * 留痕追加（操作人 / 操作类型 / 对象 / 时间 / 前后值）
     */
    int insert(TaggerAuditLogDO auditLog);
}

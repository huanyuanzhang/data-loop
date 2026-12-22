package com.deepway.adc.datamini.repository;

import com.deepway.adc.datamini.dal.dataobject.TaggerAuditLogDO;
import com.deepway.adc.datamini.dal.mapper.TaggerAuditLogMapper;
import jakarta.annotation.Resource;
import org.springframework.stereotype.Repository;

/**
 * 审计日志 Repository（PostgreSQL audit_log，设计文档 §12，P0 仅配置类操作留痕），
 * 集中封装审计留痕的追加写入。
 */
@Repository
public class TaggerAuditLogRepository {

    @Resource
    private TaggerAuditLogMapper taggerAuditLogMapper;

    /**
     * 留痕追加（操作人 / 操作类型 / 对象 / 时间 / 前后值）
     */
    public int insert(TaggerAuditLogDO auditLog) {
        return taggerAuditLogMapper.insert(auditLog);
    }
}

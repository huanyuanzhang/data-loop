package com.deepway.adc.datamini.service.tagger;

import com.deepway.adc.datamini.dal.dataobject.TaggerAuditLogDO;
import com.deepway.adc.datamini.repository.TaggerAuditLogRepository;
import com.deepway.adc.datamini.config.TaggerProperties;
import com.deepway.adc.datamini.framework.util.JsonUtils;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;

import static com.deepway.adc.framework.security.core.util.SecurityFrameworkUtils.*;

/**
 * 审计留痕服务（设计文档 §12）
 * <p>
 * P0 仅覆盖配置类操作留痕：注册 tagger、登记/激活版本、绑定变更、上下线、scope 配置变更。
 * 与调用方同事务写入，保证业务变更与审计原子生效。
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class TaggerAuditService {

    /** 审计动作：注册 tagger */
    public static final String ACTION_CREATE = "CREATE";
    /** 审计动作：更新基础信息 */
    public static final String ACTION_UPDATE = "UPDATE";
    /** 审计动作：上线 */
    public static final String ACTION_ONLINE = "ONLINE";
    /** 审计动作：下线 */
    public static final String ACTION_OFFLINE = "OFFLINE";
    /** 审计动作：登记版本 */
    public static final String ACTION_REGISTER_VERSION = "REGISTER_VERSION";
    /** 审计动作：激活版本 */
    public static final String ACTION_ACTIVATE_VERSION = "ACTIVATE_VERSION";
    /** 审计动作：绑定变更 */
    public static final String ACTION_BINDING_CHANGE = "BINDING_CHANGE";
    /** 审计动作：适用范围配置变更 */
    public static final String ACTION_SCOPE_CHANGE = "SCOPE_CHANGE";

    /** 审计对象类型 */
    public static final String TARGET_TAGGER = "TAGGER";
    public static final String TARGET_TAGGER_VERSION = "TAGGER_VERSION";
    public static final String TARGET_TAGGER_SCOPE = "TAGGER_SCOPE";

    private final TaggerAuditLogRepository auditLogRepository;
    private final TaggerProperties taggerProperties;

    /**
     * 留痕追加（与调用方同事务）；detail 为变更前后值，自动序列化为 JSON
     */
    public void record(String action, String targetType, String targetId, Object detail) {
        TaggerAuditLogDO auditLog = new TaggerAuditLogDO();
        auditLog.setOperator(currentOperator());
        auditLog.setAction(action);
        auditLog.setTargetType(targetType);
        auditLog.setTargetId(targetId);
        auditLog.setDetail(JsonUtils.toJson(detail));
        auditLogRepository.insert(auditLog);
    }

    /**
     * 操作人：登录昵称优先，其次登录 ID，均无（系统线程 / MQ 链路）兜底配置固定值。
     * 供各管理服务复用（created_by / updated_by 与审计同源）。
     */
    public String currentOperator() {
        String nickname = getLoginUserNickname();
        if (nickname != null && !nickname.isBlank()) {
            return nickname;
        }
        Long userId = getLoginUserId();
        if (userId != null) {
            return String.valueOf(userId);
        }
        return taggerProperties.getCreator();
    }
}

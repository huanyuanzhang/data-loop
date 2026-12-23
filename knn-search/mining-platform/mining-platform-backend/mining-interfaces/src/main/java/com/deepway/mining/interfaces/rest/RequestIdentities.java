package com.deepway.mining.interfaces.rest;

import com.deepway.mining.domain.MiningDomain.DomainException;

/**
 * 公开端点侧的用户标识口径，与对内接口 InternalSemanticController 保持一致：
 * 空白归一为 null（未鉴权/本地调试），超长直接 400 而不是让历史静默丢失。
 */
final class RequestIdentities {
    /** 与 mining_search_history.user_id VARCHAR(64) 对齐。 */
    static final int MAX_USER_ID_LEN = 64;

    private RequestIdentities() {}

    static String validatedUserId(String raw) {
        if (raw == null || raw.isBlank()) {
            return null;
        }
        String value = raw.trim();
        if (value.length() > MAX_USER_ID_LEN) {
            throw new DomainException("INVALID_ARGUMENT",
                    "用户标识需在 " + MAX_USER_ID_LEN + " 字符内，当前 " + value.length() + " 字符");
        }
        return value;
    }
}

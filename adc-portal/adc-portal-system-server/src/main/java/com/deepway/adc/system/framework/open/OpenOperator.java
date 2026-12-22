package com.deepway.adc.system.framework.open;

import com.deepway.adc.framework.security.core.util.SecurityFrameworkUtils;

/**
 * 开放平台审计操作人解析。
 */
public final class OpenOperator {

    private OpenOperator() {
    }

    /**
     * 当前登录用户昵称。开放平台 creator/updater 存姓名而非用户 ID（与 tag 模块口径一致），
     * 无登录态时返回空串而非 null：字段一旦非 null，DefaultDBFieldHandler 就不再回填用户 ID，避免同列混存两种口径。
     */
    public static String currentName() {
        String nickname = SecurityFrameworkUtils.getLoginUserNickname();
        return nickname == null ? "" : nickname;
    }

}

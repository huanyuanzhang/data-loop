package com.deepway.adc.datamini.enums;

import lombok.AllArgsConstructor;
import lombok.Getter;

/**
 * 社交用户绑定类型，值域对齐 portal 的 system_social_user_bind.social_type
 * （canonical 定义在 adc-portal-module-system-api 的 SocialTypeEnum）。
 * <p>
 * 本模块只用到钉钉一种：任务完成通知按 creatorUserId → 社交绑定 → openid 找收件人。
 * 未引 portal 的 api 模块只为拿一个常量值，故在此镜像；portal 侧若调整钉钉的 type 值，
 * 这里必须同步。
 */
@Getter
@AllArgsConstructor
public enum SocialTypeEnum {

    /** 钉钉，绑定表里的 openid 即钉钉 userId。 */
    DINGTALK(20, "钉钉");

    private final Integer value;
    private final String description;
}

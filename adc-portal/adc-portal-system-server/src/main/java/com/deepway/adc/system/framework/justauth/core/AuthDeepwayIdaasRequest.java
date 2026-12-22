package com.deepway.adc.system.framework.justauth.core;

import cn.hutool.core.util.StrUtil;
import cn.hutool.extra.spring.SpringUtil;
import com.alibaba.fastjson.JSONObject;
import com.deepway.adc.system.enums.social.SocialTypeEnum;
import com.deepway.adc.system.feign.IdaasFeignClient;
import com.deepway.adc.system.feign.dto.IdaasUserRespDTO;
import com.deepway.adc.system.framework.justauth.config.AuthDeepwayIdaasConfig;
import lombok.extern.slf4j.Slf4j;
import me.zhyd.oauth.cache.AuthStateCache;
import me.zhyd.oauth.config.AuthDefaultSource;
import me.zhyd.oauth.enums.AuthResponseStatus;
import me.zhyd.oauth.exception.AuthException;
import me.zhyd.oauth.model.AuthCallback;
import me.zhyd.oauth.model.AuthToken;
import me.zhyd.oauth.model.AuthUser;
import me.zhyd.oauth.request.AuthDefaultRequest;

/**
 * Deepway IDaaS 认证请求
 * 用于对接公司的 IDaaS SSO 登录，完全像钉钉一样作为第三方社交登录集成
 *
 * @author deepway
 */
@Slf4j
public class AuthDeepwayIdaasRequest extends AuthDefaultRequest {
    private final AuthDeepwayIdaasConfig config;
    private final AuthStateCache authStateCache;

    // 构造方法：接收自定义配置类
    public AuthDeepwayIdaasRequest(AuthDeepwayIdaasConfig config, AuthStateCache authStateCache) {
        super(config, AuthDefaultSource.DINGTALK, authStateCache);
        // 给当前类成员赋值
        this.config = config;
        this.authStateCache = authStateCache;
    }

    @Override
    public AuthToken getAccessToken(AuthCallback authCallback) {
        // IDaaS 的流程比较特殊，不是标准 OAuth2
        // authCallback.getCode() 其实就是我们从前端传过来的 token（可以是从 cookie 中读取的 dw-open-token）
        String token = authCallback.getCode();
        log.info("[AuthDeepwayIdaasRequest][getAccessToken] 获取到 token: {}", token);

        if (StrUtil.isBlank(token)) {
            throw new AuthException(AuthResponseStatus.PARAMETER_INCOMPLETE);
        }

        return AuthToken.builder()
                .accessToken(token)
                .build();
    }

    @Override
    public AuthUser getUserInfo(AuthToken authToken) {
        String token = authToken.getAccessToken();
        log.info("[AuthDeepwayIdaasRequest][getUserInfo] 开始验证 token 获取用户信息: {}", token);

        try {
            // 从 config 中直接获取，简洁明了！
            String appCode = config.getClientId();
            String poolCode = config.getClientSecret();

            // 用 SpringUtil 从 Spring 上下文获取 Feign 客户端
            IdaasFeignClient feignClient = SpringUtil.getBean(IdaasFeignClient.class);

            // 调用 IDaaS 接口获取用户信息
            log.info("[AuthDeepwayIdaasRequest][getUserInfo] 调用 IDaaS 接口, appCode={}, poolCode={}", appCode, poolCode);
            IdaasUserRespDTO idaasUser = feignClient.getUser(appCode, token, poolCode);

            log.info("[AuthDeepwayIdaasRequest][getUserInfo] 获取用户信息成功: {}", idaasUser);

            // 验证响应状态
            if (!"00000".equals(idaasUser.getCode())) {
                log.warn("[AuthDeepwayIdaasRequest][getUserInfo] IDaaS 响应失败: code={}, message={}", idaasUser.getCode(), idaasUser.getMessage());
                throw new AuthException(AuthResponseStatus.FAILURE);
            }

            // 构建 AuthUser
            IdaasUserRespDTO.IdaasUserDataDTO userData = idaasUser.getData();
            // deepway 公司 IDASS 用户中心 userName 为空，优先用邮箱前缀作为身份名（用于匹配存量账号）；
            // 邮箱为空时不再拦截（无邮箱用户由注册逻辑改用昵称拼音生成账号）
            String username = null;
            if (StrUtil.isNotBlank(userData.getEmail())) {
                username = StrUtil.subBefore(userData.getEmail(), "@", true);
            } else if (StrUtil.isNotBlank(userData.getUsername())) {
                username = userData.getUsername();
            }
            // 使用 userId 作为 uuid，如果没有 userId 就使用 id
            String uuid = userData.getUserId() != null ? String.valueOf(userData.getUserId()) : String.valueOf(userData.getId());

            return AuthUser.builder()
                    .uuid(uuid)
                    .username(username)
                    .nickname(StrUtil.isNotBlank(userData.getNickName()) ? userData.getNickName() : userData.getName())
                    .avatar(userData.getAvatar())
                    .email(userData.getEmail())
                    .token(authToken)
                    .rawUserInfo(JSONObject.parseObject(JSONObject.toJSONString(userData)))
                    .source(SocialTypeEnum.IDAAS.getSource())
                    .build();

        } catch (Exception e) {
            log.error("[AuthDeepwayIdaasRequest][getUserInfo] 获取用户信息失败", e);
            throw new AuthException(AuthResponseStatus.FAILURE);
        }
    }

    @Override
    public String authorize(String state) {
        String loginBaseUrl = config.getLoginBaseUrl();
        if (StrUtil.isBlank(loginBaseUrl)) {
            loginBaseUrl = "https://ihome-dev01.deepway-inc.com/open/login";
        }

        // 直接从 config 中获取，更简洁！
        String appCode = config.getClientId();
        String poolCode = config.getClientSecret();
        String redirectUri = config.getRedirectUri();

        StringBuilder sb = new StringBuilder(loginBaseUrl);
        sb.append("?appCode=").append(appCode);

        if (StrUtil.isNotBlank(poolCode)) {
            sb.append("&poolCode=").append(poolCode);
        }

        sb.append("&redirect=").append(redirectUri).append("&state=").append(state);

        // 保存 state - 因为我们已经设置了 ignore-check-state 为 true，这里简单缓存一下即可
        authStateCache.cache(state, state);

        String authUrl = sb.toString();
        log.info("[AuthDeepwayIdaasRequest][authorize] 生成授权 URL: {}", authUrl);
        return authUrl;
    }
}

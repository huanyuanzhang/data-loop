package com.deepway.mining.interfaces.rest;

/**
 * 门户 Bearer token 核验契约。
 *
 * 返回门户用户 ID（字符串形态，过滤器注入 X-Mining-User-Id 复用对内身份链路）；
 * 返回 null 表示 token 无效/过期；抛 {@link Unavailable} 表示核验服务本身不可达，
 * 此时不能武断宣称用户凭证有问题，调用侧回 503 与 401 区分排障语义。
 */
public interface PortalTokenVerifier {
    String verify(String accessToken);

    class Unavailable extends RuntimeException {
        public Unavailable(String message) {
            super(message);
        }

        public Unavailable(String message, Throwable cause) {
            super(message, cause);
        }
    }
}

package com.deepway.adc.system.enums.open;

/**
 * 开放平台 Redis Key 常量。
 *
 * <p>放在契约 jar 中，使缓存键成为 portal 与 adc-open 两侧共同遵守的显式契约：
 * 键由 adc-open 写入与读取，由 portal 在管控面数据变更时删除。
 * 缓存值的结构完全内聚在 adc-open，portal 只执行 DEL，不读写值。</p>
 *
 * <p>adc-open 本地的 open:nonce: 防重放键不在此处，portal 全程不读不写不删，
 * 放进共享契约只会让 portal 依赖一个与己无关的常量。</p>
 */
public interface OpenCacheKeyConstants {

    /**
     * 鉴权缓存：open:auth:{appId}，Value 为 path:method → API 鉴权信息 的 JSON
     * 单 key 存储整个应用的鉴权映射，授权变更时 DEL 单 key 即可，避免 SCAN；
     * 用主键而非 app_code，按服务组反查出的 appId 可直接拼 key，无需回主表转换
     */
    String AUTH_CACHE = "open:auth:";

    /**
     * 应用凭证缓存：open:app:{appKey}，Value 为应用凭证的 JSON（含明文密钥）
     * 密钥重置与应用启停时由 portal 同步删除，TTL 仅作删除失败时的兜底
     */
    String APP_CREDENTIAL = "open:app:";

    /**
     * 租户授权校验缓存：open:tenant:{appId}:{tenantId}，Value 为 "1"
     * 授权与撤销时由 portal 同步删除，TTL 仅作删除失败时的兜底
     */
    String TENANT_AUTHORIZED = "open:tenant:";

    /**
     * 复合键分隔符，用于 open:tenant:{appId}:{tenantId} 这类多段键的拼接
     */
    String KEY_SEPARATOR = ":";

}

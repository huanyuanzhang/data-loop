package com.deepway.adc.datamini.dal.redis;

/**
 * 钉钉相关 Redis key 常量。
 */
public interface DingTalkRedisKeyConstants {

    /**
     * 钉钉 access_token 缓存 key（string），TTL 基于 expireIn 预留缓冲期。
     * <p>
     * 与 collection 服务共用同一 key：token 归属钉钉应用（appKey）而非服务，
     * 两服务配置同一钉钉应用凭据时 token 相同，共用可共享缓存、减少 token 接口调用。
     * （若将来某服务换用不同应用凭据，才需要拆分独立 key）
     */
    String ACCESS_TOKEN = "dingtalkAccessToken";

}

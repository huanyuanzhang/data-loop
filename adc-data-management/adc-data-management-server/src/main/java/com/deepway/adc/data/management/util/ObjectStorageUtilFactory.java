package com.deepway.adc.data.management.util;

import com.deepway.adc.data.management.framework.storage.config.ObjectStorageProperties;
import jakarta.annotation.PreDestroy;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;

import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.Function;

/**
 * 通用对象存储客户端工厂：按存储协议懒建客户端并全局缓存复用（按 scheme 缓存，应用级共享），
 * 避免各业务各建一份连接池。调用方按 scheme 或路径（从路径前缀截取 bos/oss/s3）取客户端，
 * 不感知具体实现类。
 */
@Slf4j
@Component
public class ObjectStorageUtilFactory {

    /**
     * scheme -> 客户端构造策略（表驱动分发，无 if/else）
     */
    private final Map<String, Function<ObjectStorageProperties.ClientConfig, ObjectStorageUtil>> creators;

    /**
     * scheme -> 客户端实例（懒建缓存，应用级复用）
     */
    private final Map<String, ObjectStorageUtil> cache = new ConcurrentHashMap<>();

    private final ObjectStorageProperties objectStorageProperties;

    public ObjectStorageUtilFactory(ObjectStorageProperties objectStorageProperties, BosUtil bosUtil) {
        this.objectStorageProperties = objectStorageProperties;
        this.creators = Map.of(
                OssUtil.SCHEME, config -> {
                    ObjectStorageProperties.ClientConfig c = requireConfig(OssUtil.SCHEME, config);
                    return new OssUtil(c.getEndpoint(), c.getAccessKey(), c.getSecretKey());
                },
                S3Util.SCHEME, config -> {
                    ObjectStorageProperties.ClientConfig c = requireConfig(S3Util.SCHEME, config);
                    return new S3Util(c.getEndpoint(), c.getAccessKey(), c.getSecretKey(),
                            c.getRegion(), Boolean.TRUE.equals(c.getPathStyleAccess()));
                },
                // BOS 复用既有 BosUtil 单例（连接配置在 adc.object-storage.clients.bos），全应用单连接池
                BosObjectStorageUtil.SCHEME, config -> new BosObjectStorageUtil(bosUtil)
        );
    }

    /**
     * 按存储协议 scheme（oss / bos / s3）获取客户端
     */
    public ObjectStorageUtil getByScheme(String scheme) {
        return cache.computeIfAbsent(scheme, s -> {
            Function<ObjectStorageProperties.ClientConfig, ObjectStorageUtil> creator = creators.get(s);
            if (creator == null) {
                throw new IllegalStateException("对象存储协议不支持: " + s);
            }
            return creator.apply(clientConfig(s));
        });
    }

    /**
     * 按路径获取客户端：从路径前缀截取 scheme（bos:/ / oss:// / s3://）
     */
    public ObjectStorageUtil getByPath(String path) {
        String scheme = StoragePathUtil.schemeOf(path);
        if (scheme == null) {
            throw new IllegalStateException("无法从路径识别存储协议: " + path);
        }
        return getByScheme(scheme);
    }

    /**
     * scheme 对应的连接配置（未配置返回 null）
     */
    public ObjectStorageProperties.ClientConfig clientConfig(String scheme) {
        Map<String, ObjectStorageProperties.ClientConfig> clients = objectStorageProperties.getClients();
        return clients == null ? null : clients.get(scheme);
    }

    private ObjectStorageProperties.ClientConfig requireConfig(String scheme,
                                                              ObjectStorageProperties.ClientConfig config) {
        if (config == null) {
            throw new IllegalStateException("对象存储协议未配置: " + scheme);
        }
        return config;
    }

    @PreDestroy
    public void destroy() {
        cache.values().forEach(client -> {
            if (!(client instanceof AutoCloseable closeable)) {
                return;
            }
            try {
                closeable.close();
            } catch (Exception e) {
                log.warn("[destroy][关闭存储客户端失败, scheme:{}]", client.scheme(), e);
            }
        });
        cache.clear();
    }
}

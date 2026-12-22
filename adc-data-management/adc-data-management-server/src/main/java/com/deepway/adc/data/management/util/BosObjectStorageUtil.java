package com.deepway.adc.data.management.util;

import com.baidubce.BceServiceException;

import java.nio.charset.StandardCharsets;

/**
 * BOS 协议的对象存储实现：适配既有 {@link BosUtil}（Spring 单例，连接配置在 adc.object-storage.clients.bos），
 * 纳入 {@link ObjectStorageUtilFactory} 统一入口。
 * 底层 BosClient 由 BosUtil 持有并统一关停，本类不负责关闭。
 */
public class BosObjectStorageUtil implements ObjectStorageUtil, AutoCloseable {

    public static final String SCHEME = "bos";

    private static final int HTTP_STATUS_NOT_FOUND = 404;
    private static final String BOS_ERROR_CODE_NO_SUCH_KEY = "NoSuchKey";

    private final BosUtil bosUtil;

    public BosObjectStorageUtil(BosUtil bosUtil) {
        this.bosUtil = bosUtil;
    }

    @Override
    public String scheme() {
        return SCHEME;
    }

    @Override
    public String getString(String bucket, String key) {
        try {
            return new String(bosUtil.getBytes(bucket, key), StandardCharsets.UTF_8);
        } catch (BceServiceException e) {
            // 对象不存在按「无该对象」处理，与 oss/s3 实现口径一致
            if (e.getStatusCode() == HTTP_STATUS_NOT_FOUND
                    || BOS_ERROR_CODE_NO_SUCH_KEY.equalsIgnoreCase(e.getErrorCode())) {
                return null;
            }
            throw e;
        }
    }

    @Override
    public void putString(String bucket, String key, String content) {
        bosUtil.putString(bucket, key, content, "application/json");
    }

    @Override
    public void deleteObject(String bucket, String key) {
        // BOS DELETE 幂等：对象不存在不报错
        bosUtil.getClient().deleteObject(bucket, key);
    }

    @Override
    public void close() {
        // BosClient 由 BosUtil(Spring 单例) 持有，此处不关闭共享实例
    }
}

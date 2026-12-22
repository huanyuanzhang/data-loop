package com.deepway.adc.data.management.util;

/**
 * 对象存储客户端统一策略接口：跨云同步平台侧读/写目标存储的 _SYNC_SUCCESS 标记使用。
 * 实现类：OssUtil（阿里云 OSS）、S3Util（S3 兼容协议，SeaweedFS 等）、BosObjectStorageUtil（百度 BOS）。
 * 实例由 ObjectStorageUtilFactory 按 scheme 懒建并缓存复用，应用级共享；
 * 资源释放由工厂统一负责（调用实现类的 {@link AutoCloseable#close()}），业务代码不感知。
 */
public interface ObjectStorageUtil {

    /**
     * 目标存储 URI scheme（oss / s3 / bos），用于工厂分发与目标路径展示口径
     */
    String scheme();

    /**
     * 读取对象内容；对象不存在返回 null，其他错误抛异常
     */
    String getString(String bucket, String key);

    /**
     * 写入文本对象
     */
    void putString(String bucket, String key, String content);

    /**
     * 删除对象；对象不存在时静默返回（幂等）
     */
    void deleteObject(String bucket, String key);
}

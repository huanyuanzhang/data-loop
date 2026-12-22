package com.deepway.adc.data.management.util;

import com.aliyun.oss.ClientException;
import com.aliyun.oss.OSS;
import com.aliyun.oss.OSSClientBuilder;
import com.aliyun.oss.OSSException;
import com.aliyun.oss.model.OSSObject;
import com.aliyun.oss.model.ObjectMetadata;

import java.io.BufferedReader;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;

/**
 * 阿里云 OSS 官方 SDK 客户端（仅 GET/PUT 文本对象），供跨云同步平台侧读/写 _SYNC_SUCCESS 标记使用。
 * 实例由 ObjectStorageUtilFactory 按 scheme 懒建并缓存复用，应用级共享，由工厂统一关闭。
 */
public class OssUtil implements ObjectStorageUtil, AutoCloseable {

    /**
     * 目标存储 URI scheme
     */
    public static final String SCHEME = "oss";

    private final OSS ossClient;

    public OssUtil(String endpoint, String accessKey, String secretKey) {
        this.ossClient = new OSSClientBuilder().build(endpoint, accessKey, secretKey);
    }

    @Override
    public String scheme() {
        return SCHEME;
    }

    @Override
    public String getString(String bucket, String key) {
        try (OSSObject object = ossClient.getObject(bucket, key);
             BufferedReader reader = new BufferedReader(
                     new InputStreamReader(object.getObjectContent(), StandardCharsets.UTF_8))) {
            StringBuilder sb = new StringBuilder();
            String line;
            while ((line = reader.readLine()) != null) {
                sb.append(line).append('\n');
            }
            return sb.isEmpty() ? "" : sb.substring(0, sb.length() - 1);
        } catch (OSSException e) {
            if ("NoSuchKey".equals(e.getErrorCode())) {
                return null;
            }
            throw new IllegalStateException("OSS GET 失败: " + e.getErrorCode() + " - " + e.getErrorMessage(), e);
        } catch (ClientException | IOException e) {
            throw new IllegalStateException("OSS GET 异常: " + e.getMessage(), e);
        }
    }

    @Override
    public void putString(String bucket, String key, String content) {
        try {
            byte[] bytes = content.getBytes(StandardCharsets.UTF_8);
            ObjectMetadata metadata = new ObjectMetadata();
            metadata.setContentLength(bytes.length);
            metadata.setContentType("application/json");
            ossClient.putObject(bucket, key, new ByteArrayInputStream(bytes), metadata);
        } catch (OSSException e) {
            throw new IllegalStateException("OSS PUT 失败: " + e.getErrorCode() + " - " + e.getErrorMessage(), e);
        } catch (ClientException e) {
            throw new IllegalStateException("OSS PUT 异常: " + e.getMessage(), e);
        }
    }

    @Override
    public void deleteObject(String bucket, String key) {
        try {
            // OSS DELETE 幂等：对象不存在不报错
            ossClient.deleteObject(bucket, key);
        } catch (OSSException e) {
            throw new IllegalStateException("OSS DELETE 失败: " + e.getErrorCode() + " - " + e.getErrorMessage(), e);
        } catch (ClientException e) {
            throw new IllegalStateException("OSS DELETE 异常: " + e.getMessage(), e);
        }
    }

    @Override
    public void close() {
        ossClient.shutdown();
    }
}

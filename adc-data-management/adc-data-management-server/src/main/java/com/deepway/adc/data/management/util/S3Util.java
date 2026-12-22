package com.deepway.adc.data.management.util;

import software.amazon.awssdk.auth.credentials.AwsBasicCredentials;
import software.amazon.awssdk.auth.credentials.StaticCredentialsProvider;
import software.amazon.awssdk.core.sync.RequestBody;
import software.amazon.awssdk.regions.Region;
import software.amazon.awssdk.services.s3.S3Client;
import software.amazon.awssdk.services.s3.S3Configuration;
import software.amazon.awssdk.services.s3.model.GetObjectRequest;
import software.amazon.awssdk.services.s3.model.NoSuchKeyException;
import software.amazon.awssdk.services.s3.model.PutObjectRequest;

import java.net.URI;

/**
 * AWS S3 官方 SDK 客户端（仅 GET/PUT 文本对象），供跨云同步平台侧读/写目标存储的 _SYNC_SUCCESS 标记使用。
 * 支持路径风格（SeaweedFS）与虚拟主机风格寻址；实例由 ObjectStorageUtilFactory 按 scheme 懒建并缓存复用，
 * 应用级共享，由工厂统一关闭。
 */
public class S3Util implements ObjectStorageUtil, AutoCloseable {

    /**
     * 目标存储 URI scheme
     */
    public static final String SCHEME = "s3";

    private final S3Client s3Client;

    public S3Util(String endpoint, String accessKey, String secretKey, String region, boolean pathStyle) {
        this.s3Client = S3Client.builder()
                .endpointOverride(URI.create(endpoint))
                .region(Region.of(region == null || region.isBlank() ? "us-east-1" : region))
                .credentialsProvider(StaticCredentialsProvider.create(
                        AwsBasicCredentials.create(accessKey, secretKey)))
                .serviceConfiguration(S3Configuration.builder()
                        .pathStyleAccessEnabled(pathStyle)
                        .build())
                .build();
    }

    @Override
    public String scheme() {
        return SCHEME;
    }

    @Override
    public String getString(String bucket, String key) {
        try {
            return s3Client.getObjectAsBytes(GetObjectRequest.builder()
                    .bucket(bucket).key(key).build()).asUtf8String();
        } catch (NoSuchKeyException e) {
            return null;
        } catch (Exception e) {
            throw new IllegalStateException("S3 GET 失败: " + e.getMessage(), e);
        }
    }

    @Override
    public void putString(String bucket, String key, String content) {
        try {
            s3Client.putObject(PutObjectRequest.builder()
                    .bucket(bucket).key(key).contentType("application/json").build(),
                    RequestBody.fromString(content));
        } catch (Exception e) {
            throw new IllegalStateException("S3 PUT 失败: " + e.getMessage(), e);
        }
    }

    @Override
    public void deleteObject(String bucket, String key) {
        try {
            // S3 DELETE 幂等：对象不存在返回成功
            s3Client.deleteObject(software.amazon.awssdk.services.s3.model.DeleteObjectRequest.builder()
                    .bucket(bucket).key(key).build());
        } catch (Exception e) {
            throw new IllegalStateException("S3 DELETE 失败: " + e.getMessage(), e);
        }
    }

    @Override
    public void close() {
        s3Client.close();
    }
}

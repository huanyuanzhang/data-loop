package com.deepway.adc.data.collection.util;

import com.baidubce.auth.DefaultBceCredentials;
import com.baidubce.services.bos.BosClient;
import com.baidubce.services.bos.BosClientConfiguration;
import com.baidubce.services.bos.model.BosObjectSummary;
import com.baidubce.services.bos.model.ListObjectsRequest;
import com.baidubce.services.bos.model.ListObjectsResponse;
import com.baidubce.services.sts.StsClient;
import com.baidubce.services.sts.model.GetSessionTokenRequest;
import com.baidubce.services.sts.model.GetSessionTokenResponse;
import com.deepway.adc.data.collection.controller.admin.bos.vo.BosCredentialsVO;
import com.deepway.adc.data.collection.framework.bos.config.BosProperties;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.annotation.PreDestroy;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;

import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.TimeZone;

/**
 * BOS 客户端工具（单例）
 */
@Component
@RequiredArgsConstructor
@Slf4j
public class BosUtil {

    private static final String BOS_URI_PREFIX = "bos:/";

    private static final ObjectMapper OBJECT_MAPPER = new ObjectMapper();

    private final BosProperties bosProperties;

    private volatile BosClient client;

    private volatile StsClient stsClient;

    /**
     * 获取 BOS 客户端单例
     */
    public BosClient getClient() {
        if (client == null) {
            synchronized (this) {
                if (client == null) {
                    BosClientConfiguration config = new BosClientConfiguration();
                    config.setCredentials(new DefaultBceCredentials(
                            bosProperties.getAccessKeyId(),
                            bosProperties.getSecretAccessKey()));
                    config.setEndpoint(bosProperties.getEndpoint());
                    client = new BosClient(config);
                    log.info("[getClient][endpoint={}] BOS 客户端初始化完成", bosProperties.getEndpoint());
                }
            }
        }
        return client;
    }

    /**
     * 获取 STS 客户端单例
     */
    public StsClient getStsClient() {
        if (stsClient == null) {
            synchronized (this) {
                if (stsClient == null) {
                    if (!org.springframework.util.StringUtils.hasText(bosProperties.getAccessKeyId())) {
                        log.warn("[getStsClient][BosClient 未初始化，请检查 adc.bos.access-key-id 配置]");
                        return null;
                    }
                    String endpoint = bosProperties.getStsEndpoint();
                    BosClientConfiguration config = new BosClientConfiguration();
                    config.setCredentials(new DefaultBceCredentials(
                            bosProperties.getAccessKeyId(),
                            bosProperties.getSecretAccessKey()));
                    config.setEndpoint(endpoint);
                    stsClient = new StsClient(config);
                    log.info("[getStsClient][endpoint={}] STS 客户端初始化完成", endpoint);
                }
            }
        }
        return stsClient;
    }

    /**
     * 默认下载过期时间：使用配置文件中的过期时间（分钟转秒）
     */
    public int getDefaultExpireSeconds() {
        return bosProperties.getDownloadExpirationMinutes() * 60;
    }

    /**
     * 生成BOS文件预签名下载链接
     *
     * @param filePath          BOS文件路径
     * @param expirationSeconds 过期时间，单位秒
     * @return 预签名URL
     */
    public String generatePresignedDownloadUrl(String filePath, int expirationSeconds) {
        BosClient bosClient = getClient();
        if (bosClient == null) {
            log.warn("[generatePresignedDownloadUrl][BosClient 未初始化，请检查 adc.bos.access-key-id 配置]");
            return filePath;
        }
        // 兼容 bos:// 和 bos:/ 两种前缀
        String withoutPrefix;
        if (filePath.startsWith("bos://")) {
            withoutPrefix = filePath.substring("bos://".length());
        } else if (filePath.startsWith(BOS_URI_PREFIX)) {
            withoutPrefix = filePath.substring(BOS_URI_PREFIX.length());
        } else {
            log.warn("[generatePresignedDownloadUrl][filePath={} 格式异常，缺少bos前缀]", filePath);
            return filePath;
        }
        int slashIndex = withoutPrefix.indexOf('/');
        if (slashIndex <= 0) {
            log.warn("[generatePresignedDownloadUrl][filePath={} 格式异常，找不到bucket]", filePath);
            return filePath;
        }
        String bucketName = withoutPrefix.substring(0, slashIndex);
        String objectKey = withoutPrefix.substring(slashIndex + 1);
        log.debug("[generatePresignedDownloadUrl][bucket={}, key={}, expire={}s]", bucketName, objectKey, expirationSeconds);

        return bosClient.generatePresignedUrl(bucketName, objectKey, expirationSeconds).toString();
    }

    /**
     * 为目录下所有文件生成预签名下载链接列表
     *
     * @param dirPath           BOS目录路径
     * @param expirationSeconds 过期时间，单位秒
     * @param excludeSuffixes   需要排除的文件后缀（如.yaml/.yml），为空则不排除
     * @return 下载链接列表
     */
    public List<String> generatePresignedDownloadUrlsForDir(String dirPath, int expirationSeconds, String... excludeSuffixes) {
        BosClient bosClient = getClient();
        if (bosClient == null) {
            log.warn("[generatePresignedDownloadUrlsForDir][BosClient 未初始化，请检查 adc.bos.access-key-id 配置]");
            return Collections.singletonList(dirPath);
        }
        // 解析bucket和目录前缀
        String withoutPrefix;
        if (dirPath.startsWith("bos://")) {
            withoutPrefix = dirPath.substring("bos://".length());
        } else if (dirPath.startsWith(BOS_URI_PREFIX)) {
            withoutPrefix = dirPath.substring(BOS_URI_PREFIX.length());
        } else {
            log.warn("[generatePresignedDownloadUrlsForDir][dirPath={} 格式异常，缺少bos前缀]", dirPath);
            return Collections.singletonList(dirPath);
        }
        int slashIndex = withoutPrefix.indexOf('/');
        if (slashIndex <= 0) {
            log.warn("[generatePresignedDownloadUrlsForDir][dirPath={} 格式异常，找不到bucket]", dirPath);
            return Collections.singletonList(dirPath);
        }
        String bucketName = withoutPrefix.substring(0, slashIndex);
        String prefix = withoutPrefix.substring(slashIndex + 1);
        // 确保前缀以/结尾
        if (!prefix.endsWith("/")) {
            prefix = prefix + "/";
        }
        log.debug("[generatePresignedDownloadUrlsForDir][bucket={}, prefix={}, expire={}s]", bucketName, prefix, expirationSeconds);

        List<String> downloadUrls = new ArrayList<>();
        String marker = null;
        do {
            ListObjectsRequest listRequest = new ListObjectsRequest(bucketName);
            listRequest.setPrefix(prefix);
            if (marker != null) {
                listRequest.setMarker(marker);
            }
            ListObjectsResponse listResponse = bosClient.listObjects(listRequest);
            // 添加所有文件对象（排除目录占位符和指定后缀文件）
            for (BosObjectSummary objectSummary : listResponse.getContents()) {
                String key = objectSummary.getKey();
                // 跳过目录占位符（以/结尾的对象）
                if (key.endsWith("/")) {
                    continue;
                }
                // 跳过指定后缀的文件
                boolean exclude = false;
                if (excludeSuffixes != null) {
                    for (String suffix : excludeSuffixes) {
                        if (key.endsWith(suffix)) {
                            exclude = true;
                            break;
                        }
                    }
                }
                if (exclude) {
                    continue;
                }
                String url = bosClient.generatePresignedUrl(bucketName, key, expirationSeconds).toString();
                downloadUrls.add(url);
            }
            marker = listResponse.isTruncated() ? listResponse.getNextMarker() : null;
        } while (marker != null);
        return downloadUrls;
    }

    /**
     * 获取 BOS STS 临时访问凭证
     *
     * @param bucketName       BOS Bucket 名称
     * @param durationSeconds  临时凭证有效时长（秒）
     * @param permissions      权限列表，如 READ、WRITE 等
     * @return STS 临时凭证
     */
    public BosCredentialsVO getSessionToken(String bucketName, int durationSeconds, List<String> permissions) {
        return getSessionToken(bucketName, null, durationSeconds, permissions);
    }

    /**
     * 获取限定前缀的 BOS STS 临时访问凭证。
     *
     * @param bucketName       BOS Bucket 名称
     * @param objectPrefix     对象前缀，空时授权整个 Bucket
     * @param durationSeconds  临时凭证有效时长（秒）
     * @param permissions      权限列表
     * @return STS 临时凭证
     */
    public BosCredentialsVO getSessionToken(String bucketName, String objectPrefix, int durationSeconds, List<String> permissions) {
        StsClient stsClient = getStsClient();
        if (stsClient == null) {
            log.warn("[getSessionToken][StsClient 未初始化，请检查 adc.bos.access-key-id 配置]");
            return null;
        }
        GetSessionTokenRequest request = new GetSessionTokenRequest();
        request.setDurationSeconds(durationSeconds);
        request.setAcl(buildStsAclJson(bucketName, objectPrefix, permissions));
        GetSessionTokenResponse response = stsClient.getSessionToken(request);

        BosCredentialsVO vo = new BosCredentialsVO();
        vo.setAccessKeyId(response.getAccessKeyId());
        vo.setSecretAccessKey(response.getSecretAccessKey());
        vo.setSessionToken(response.getSessionToken());
        if (response.getExpiration() != null) {
            SimpleDateFormat sdf = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ssXXX");
            sdf.setTimeZone(TimeZone.getTimeZone("Asia/Shanghai"));
            vo.setExpiration(sdf.format(response.getExpiration()));
        }
        return vo;
    }
    /**
     * 构建 STS ACL JSON 字符串
     */
    private String buildStsAclJson(String bucketName, String objectPrefix, List<String> permissions) {
        Map<String, Object> acl = new LinkedHashMap<>();
        acl.put("id", "adc-data-collection");

        Map<String, Object> control = new LinkedHashMap<>();
        control.put("service", "bce:bos");
        control.put("region", "bj");
        control.put("effect", "Allow");
        control.put("resource", Collections.singletonList(buildStsResource(bucketName, objectPrefix)));
        control.put("permission", permissions);

        acl.put("accessControlList", Collections.singletonList(control));
        try {
            return OBJECT_MAPPER.writeValueAsString(acl);
        } catch (JsonProcessingException e) {
            throw new RuntimeException("构建 STS ACL JSON 失败", e);
        }
    }

    private String buildStsResource(String bucketName, String objectPrefix) {
        if (!org.springframework.util.StringUtils.hasText(objectPrefix)) {
            return bucketName + "/*";
        }
        String normalizedPrefix = objectPrefix.startsWith("/") ? objectPrefix.substring(1) : objectPrefix;
        return bucketName + "/" + normalizedPrefix + "*";
    }

    @PreDestroy
    public void destroy() {
        if (client != null) {
            client.shutdown();
            log.info("[destroy] BOS 客户端已关闭");
        }
        if (stsClient != null) {
            stsClient.shutdown();
            log.info("[destroy] STS 客户端已关闭");
        }
    }

}

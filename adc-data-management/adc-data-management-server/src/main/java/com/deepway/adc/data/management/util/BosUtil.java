package com.deepway.adc.data.management.util;

import com.baidubce.BceServiceException;
import com.baidubce.auth.DefaultBceCredentials;
import com.baidubce.services.bos.BosClient;
import com.baidubce.services.bos.BosClientConfiguration;
import com.baidubce.services.bos.model.AbortMultipartUploadRequest;
import com.baidubce.services.bos.model.BosObjectSummary;
import com.baidubce.services.bos.model.CompleteMultipartUploadRequest;
import com.baidubce.services.bos.model.InitiateMultipartUploadRequest;
import com.baidubce.services.bos.model.ListObjectsRequest;
import com.baidubce.services.bos.model.ListObjectsResponse;
import com.baidubce.services.bos.model.ObjectMetadata;
import com.baidubce.services.bos.model.PartETag;
import com.baidubce.services.bos.model.PutObjectRequest;
import com.baidubce.services.bos.model.UploadPartRequest;
import com.deepway.adc.data.management.framework.bos.config.BosProperties;
import com.deepway.adc.data.management.framework.storage.config.ObjectStorageProperties;
import jakarta.annotation.PreDestroy;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FilterInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

/**
 * BOS 客户端工具（单例）
 */
@Component
@RequiredArgsConstructor
@Slf4j
public class BosUtil {

    private static final String BOS_URI_PREFIX = "bos:/";

    /** 对象不存在的 HTTP 状态码与 BOS 错误码，读取时按「没有这个产物」处理，不当故障抛出。 */
    private static final int HTTP_STATUS_NOT_FOUND = 404;

    private static final String BOS_ERROR_CODE_NO_SUCH_KEY = "NoSuchKey";

    private final BosProperties bosProperties;

    private final ObjectStorageProperties objectStorageProperties;

    private volatile BosClient client;

    /**
     * 获取 BOS 客户端单例（连接参数取自 adc.object-storage.clients.bos，全应用单连接池）
     */
    public BosClient getClient() {
        if (client == null) {
            synchronized (this) {
                if (client == null) {
                    ObjectStorageProperties.ClientConfig config = bosClientConfig();
                    BosClientConfiguration bosConfig = new BosClientConfiguration();
                    bosConfig.setCredentials(new DefaultBceCredentials(
                            config.getAccessKey(), config.getSecretKey()));
                    bosConfig.setEndpoint(config.getEndpoint());
                    client = new BosClient(bosConfig);
                    log.info("[getClient][endpoint={}] BOS 客户端初始化完成", config.getEndpoint());
                }
            }
        }
        return client;
    }

    /**
     * BOS 连接配置：统一取自 adc.object-storage.clients.bos
     */
    private ObjectStorageProperties.ClientConfig bosClientConfig() {
        ObjectStorageProperties.ClientConfig config = objectStorageProperties.getClients() == null
                ? null : objectStorageProperties.getClients().get(BosObjectStorageUtil.SCHEME);
        if (config == null || !org.springframework.util.StringUtils.hasText(config.getEndpoint())) {
            throw new IllegalStateException("BOS 未配置，请检查 adc.object-storage.clients.bos");
        }
        return config;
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
            log.warn("[generatePresignedDownloadUrl][BosClient 未初始化，请检查 adc.object-storage.clients.bos 配置]");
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
            log.warn("[generatePresignedDownloadUrlsForDir][BosClient 未初始化，请检查 adc.object-storage.clients.bos 配置]");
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
     * 从 BOS 路径中提取 bucket 名称
     *
     * @param filePath BOS文件路径，支持 bos:// 和 bos:/ 前缀
     * @return bucket 名称，格式异常时返回 null
     */
    public String getBucketName(String filePath) {
        if (filePath == null || filePath.isEmpty()) {
            return null;
        }
        String withoutPrefix = stripBosPrefix(filePath);
        if (withoutPrefix == null) {
            log.warn("[getBucketName][filePath={} 格式异常，缺少bos前缀]", filePath);
            return null;
        }
        int slashIndex = withoutPrefix.indexOf('/');
        if (slashIndex <= 0) {
            log.warn("[getBucketName][filePath={} 格式异常，找不到bucket]", filePath);
            return null;
        }
        return withoutPrefix.substring(0, slashIndex);
    }

    /**
     * 从 BOS 路径中提取不含 bucket 的 object key
     *
     * @param filePath BOS文件路径，支持 bos:// 和 bos:/ 前缀
     * @return object key（不含 bucket），格式异常时返回原路径
     */
    public String getPathNoBucket(String filePath) {
        if (filePath == null || filePath.isEmpty()) {
            return filePath;
        }
        String withoutPrefix = stripBosPrefix(filePath);
        if (withoutPrefix == null) {
            log.warn("[getPathNoBucket][filePath={} 格式异常，缺少bos前缀]", filePath);
            return filePath;
        }
        int slashIndex = withoutPrefix.indexOf('/');
        if (slashIndex <= 0) {
            log.warn("[getPathNoBucket][filePath={} 格式异常，找不到bucket]", filePath);
            return filePath;
        }
        return withoutPrefix.substring(slashIndex + 1);
    }

    /**
     * 去掉 BOS 路径的 bos:// 或 bos:/ 前缀
     *
     * @param filePath BOS文件路径
     * @return 去掉前缀后的路径（已去除可能的前导/），格式异常返回 null
     */
    private String stripBosPrefix(String filePath) {
        String withoutPrefix;
        if (filePath.startsWith("bos://")) {
            withoutPrefix = filePath.substring("bos://".length());
        } else if (filePath.startsWith(BOS_URI_PREFIX)) {
            withoutPrefix = filePath.substring(BOS_URI_PREFIX.length());
        } else {
            return null;
        }
        // bos:/ 单斜杠前缀去掉后可能以 / 开头，需要去掉前导 /
        while (withoutPrefix.startsWith("/")) {
            withoutPrefix = withoutPrefix.substring(1);
        }
        return withoutPrefix;
    }

    /**
     * 计算BOS目录下所有文件的总大小（字节），排除yaml文件
     *
     * @param dirPath BOS目录路径
     * @return 总大小（字节）
     */
    public Long calculateDirectoryTotalSize(String dirPath) {
        BosClient bosClient = getClient();
        if (bosClient == null) {
            log.warn("[calculateDirectoryTotalSize][BosClient 未初始化，请检查 adc.object-storage.clients.bos 配置]");
            return 0L;
        }
        // 解析bucket和目录前缀
        String withoutPrefix;
        if (dirPath.startsWith("bos://")) {
            withoutPrefix = dirPath.substring("bos://".length());
        } else if (dirPath.startsWith(BOS_URI_PREFIX)) {
            withoutPrefix = dirPath.substring(BOS_URI_PREFIX.length());
        } else {
            log.warn("[calculateDirectoryTotalSize][dirPath={} 格式异常，缺少bos前缀]", dirPath);
            return 0L;
        }
        int slashIndex = withoutPrefix.indexOf('/');
        if (slashIndex <= 0) {
            log.warn("[calculateDirectoryTotalSize][dirPath={} 格式异常，找不到bucket]", dirPath);
            return 0L;
        }
        String bucketName = withoutPrefix.substring(0, slashIndex);
        String prefix = withoutPrefix.substring(slashIndex + 1);
        // 确保前缀以/结尾
        if (!prefix.endsWith("/")) {
            prefix = prefix + "/";
        }
        log.info("[calculateDirectoryTotalSize][bucket={}, prefix={}]", bucketName, prefix);

        long totalSize = 0L;
        String marker = null;
        do {
            ListObjectsRequest listRequest = new ListObjectsRequest(bucketName);
            listRequest.setPrefix(prefix);
            if (marker != null) {
                listRequest.setMarker(marker);
            }
            ListObjectsResponse listResponse = bosClient.listObjects(listRequest);
            // 累加所有文件对象大小（排除目录占位符和yaml/yml元数据文件）
            for (BosObjectSummary objectSummary : listResponse.getContents()) {
                String key = objectSummary.getKey();
                // 跳过目录占位符（以/结尾的对象）
                if (key.endsWith("/")) {
                    continue;
                }
                // 跳过yaml/yml元数据文件
                if (!key.endsWith(".ebag") && !key.endsWith(".db3")) {
                    continue;
                }
                totalSize += objectSummary.getSize();
            }
            marker = listResponse.isTruncated() ? listResponse.getNextMarker() : null;
        } while (marker != null);
        return totalSize;
    }

    /**
     * 计算BOS目录下文件数量，排除yaml文件和目录占位符
     *
     * @param dirPath BOS目录路径
     * @return 文件数量
     */
    public Integer countDirectoryFiles(String dirPath) {
        BosClient bosClient = getClient();
        if (bosClient == null) {
            log.warn("[countDirectoryFiles][BosClient 未初始化，请检查 adc.object-storage.clients.bos 配置]");
            return 0;
        }
        // 解析bucket和目录前缀
        String withoutPrefix;
        if (dirPath.startsWith("bos://")) {
            withoutPrefix = dirPath.substring("bos://".length());
        } else if (dirPath.startsWith(BOS_URI_PREFIX)) {
            withoutPrefix = dirPath.substring(BOS_URI_PREFIX.length());
        } else {
            log.warn("[countDirectoryFiles][dirPath={} 格式异常，缺少bos前缀]", dirPath);
            return 0;
        }
        int slashIndex = withoutPrefix.indexOf('/');
        if (slashIndex <= 0) {
            log.warn("[countDirectoryFiles][dirPath={} 格式异常，找不到bucket]", dirPath);
            return 0;
        }
        String bucketName = withoutPrefix.substring(0, slashIndex);
        String prefix = withoutPrefix.substring(slashIndex + 1);
        // 确保前缀以/结尾
        if (!prefix.endsWith("/")) {
            prefix = prefix + "/";
        }
        log.debug("[countDirectoryFiles][bucket={}, prefix={}]", bucketName, prefix);

        int fileCount = 0;
        String marker = null;
        do {
            ListObjectsRequest listRequest = new ListObjectsRequest(bucketName);
            listRequest.setPrefix(prefix);
            if (marker != null) {
                listRequest.setMarker(marker);
            }
            ListObjectsResponse listResponse = bosClient.listObjects(listRequest);
            // 统计文件数量（排除目录占位符和yaml/yml元数据文件）
            for (BosObjectSummary objectSummary : listResponse.getContents()) {
                String key = objectSummary.getKey();
                // 跳过目录占位符（以/结尾的对象）
                if (key.endsWith("/")) {
                    continue;
                }
                // 跳过yaml/yml元数据文件
                if (!key.endsWith(".ebag") && !key.endsWith(".db3")) {
                    continue;
                }
                fileCount++;
            }
            marker = listResponse.isTruncated() ? listResponse.getNextMarker() : null;
        } while (marker != null);
        return fileCount;
    }

    /**
     * 获取BOS目录下指定后缀的文件key列表
     *
     * @param dirPath BOS目录路径
     * @param suffix  文件后缀，如.ebag
     * @return 文件key列表
     */
    public List<String> listDirectoryFilesBySuffix(String dirPath, String suffix) {
        BosClient bosClient = getClient();
        if (bosClient == null) {
            log.warn("[listDirectoryFilesBySuffix][BosClient 未初始化，请检查 adc.object-storage.clients.bos 配置]");
            return Collections.emptyList();
        }
        // 解析bucket和目录前缀
        String withoutPrefix;
        if (dirPath.startsWith("bos://")) {
            withoutPrefix = dirPath.substring("bos://".length());
        } else if (dirPath.startsWith(BOS_URI_PREFIX)) {
            withoutPrefix = dirPath.substring(BOS_URI_PREFIX.length());
        } else {
            log.warn("[listDirectoryFilesBySuffix][dirPath={} 格式异常，缺少bos前缀]", dirPath);
            return Collections.emptyList();
        }
        int slashIndex = withoutPrefix.indexOf('/');
        if (slashIndex <= 0) {
            log.warn("[listDirectoryFilesBySuffix][dirPath={} 格式异常，找不到bucket]", dirPath);
            return Collections.emptyList();
        }
        String bucketName = withoutPrefix.substring(0, slashIndex);
        String prefix = withoutPrefix.substring(slashIndex + 1);
        // 确保前缀以/结尾
        if (!prefix.endsWith("/")) {
            prefix = prefix + "/";
        }
        log.debug("[listDirectoryFilesBySuffix][bucket={}, prefix={}, suffix={}]", bucketName, prefix, suffix);

        List<String> fileKeys = new ArrayList<>();
        String marker = null;
        do {
            ListObjectsRequest listRequest = new ListObjectsRequest(bucketName);
            listRequest.setPrefix(prefix);
            if (marker != null) {
                listRequest.setMarker(marker);
            }
            ListObjectsResponse listResponse = bosClient.listObjects(listRequest);
            for (BosObjectSummary objectSummary : listResponse.getContents()) {
                String key = objectSummary.getKey();
                // 跳过目录占位符
                if (key.endsWith("/")) {
                    continue;
                }
                // 匹配指定后缀
                if (key.endsWith(suffix)) {
                    fileKeys.add(key);
                }
            }
            marker = listResponse.isTruncated() ? listResponse.getNextMarker() : null;
        } while (marker != null);
        return fileKeys;
    }

    /**
     * 判断目录下是否存在指定后缀且不等于 excludeKey 的文件（找到即返回，不列举全部）
     *
     * @param dirPath    BOS目录路径
     * @param suffix     文件后缀，如.ebag
     * @param excludeKey 需要排除的对象 key（如刚被删除的文件），为空则不排除
     * @return true=存在其他匹配文件
     */
    public boolean existsOtherDirectoryFileBySuffix(String dirPath, String suffix, String excludeKey) {
        BosClient bosClient = getClient();
        if (bosClient == null) {
            log.warn("[existsOtherDirectoryFileBySuffix][BosClient 未初始化，请检查 adc.object-storage.clients.bos 配置]");
            return false;
        }
        String withoutPrefix;
        if (dirPath.startsWith("bos://")) {
            withoutPrefix = dirPath.substring("bos://".length());
        } else if (dirPath.startsWith(BOS_URI_PREFIX)) {
            withoutPrefix = dirPath.substring(BOS_URI_PREFIX.length());
        } else {
            log.warn("[existsOtherDirectoryFileBySuffix][dirPath={} 格式异常，缺少bos前缀]", dirPath);
            return false;
        }
        int slashIndex = withoutPrefix.indexOf('/');
        if (slashIndex <= 0) {
            log.warn("[existsOtherDirectoryFileBySuffix][dirPath={} 格式异常，找不到bucket]", dirPath);
            return false;
        }
        String bucketName = withoutPrefix.substring(0, slashIndex);
        String prefix = withoutPrefix.substring(slashIndex + 1);
        if (!prefix.endsWith("/")) {
            prefix = prefix + "/";
        }

        String marker = null;
        do {
            ListObjectsRequest listRequest = new ListObjectsRequest(bucketName);
            listRequest.setPrefix(prefix);
            listRequest.setMaxKeys(100);
            if (marker != null) {
                listRequest.setMarker(marker);
            }
            ListObjectsResponse listResponse = bosClient.listObjects(listRequest);
            for (BosObjectSummary objectSummary : listResponse.getContents()) {
                String key = objectSummary.getKey();
                if (key.endsWith("/")) {
                    continue;
                }
                if (key.endsWith(suffix) && !key.equals(excludeKey)) {
                    return true;
                }
            }
            marker = listResponse.isTruncated() ? listResponse.getNextMarker() : null;
        } while (marker != null);
        return false;
    }

    /**
     * 根据 bucket 和 object key 构建上层目录的 BOS 存储路径
     * <p>
     * 例如 bucket=my-bucket, objectKey=rawdata/recording/metadata.yaml，
     * 返回 bos://my-bucket/rawdata/recording
     *
     * @param bucket    BOS bucket 名称
     * @param objectKey 对象 key（含目录的文件路径）
     * @return 上层目录的 BOS 路径，格式 bos:/bucket/dir
     */
    public String buildParentStoragePath(String bucket, String objectKey) {
        int lastSlash = objectKey.lastIndexOf('/');
        String dirPath = lastSlash >= 0 ? objectKey.substring(0, lastSlash) : "";
        // 上层为空即桶根，key 传 "/"（空 key 会被 buildUri 判为非法返回 null）
        return StoragePathUtil.buildUri("bos", bucket, dirPath.isEmpty() ? "/" : dirPath);
    }

    /**
     * 根据 bucket 和 object key 构建文件的完整 BOS 存储路径
     * <p>
     * 例如 bucket=my-bucket, objectKey=rawdata/recording/a.ebag，
     * 返回 bos:/my-bucket/rawdata/recording/a.ebag
     *
     * @param bucket    BOS bucket 名称
     * @param objectKey 对象 key
     * @return 文件的完整 BOS 路径，格式 bos:/bucket/objectKey
     */
    public String buildStoragePath(String bucket, String objectKey) {
        return StoragePathUtil.buildUri("bos", bucket, objectKey);
    }

    /**
     * 标准化 BOS 路径前缀，将 bos:// 统一替换为 bos:/。
     * 传入 null 时返回 null。
     */
    public static String normalizePrefix(String bosPath) {
        if (bosPath == null) {
            return null;
        }
        if (bosPath.startsWith("bos://")) {
            return "bos:/" + bosPath.substring("bos://".length());
        }
        return bosPath;
    }

    /**
     * 获取BOS路径中的文件名
     *
     * @param bosPath BOS文件路径，支持bos://和bos:/前缀
     * @return 文件名
     */
    public String getFileName(String bosPath) {
        if (bosPath == null || bosPath.isEmpty()) {
            return "";
        }
        // 去掉bos前缀
        String path = bosPath;
        if (path.startsWith("bos://")) {
            path = path.substring("bos://".length());
        } else if (path.startsWith(BOS_URI_PREFIX)) {
            path = path.substring(BOS_URI_PREFIX.length());
        }
        // 去掉末尾的/（如果是目录路径）
        if (path.endsWith("/")) {
            path = path.substring(0, path.length() - 1);
        }
        // 找最后一个/的位置
        int lastSlashIndex = path.lastIndexOf('/');
        if (lastSlashIndex < 0) {
            // 没有/，直接返回原路径
            return path;
        }
        // 截取最后一个/后面的部分
        return path.substring(lastSlashIndex + 1);
    }

    /**
     * 获取BOS路径的上级目录路径
     * <p>规则：
     * <ul>
     *     <li>路径以/结尾（目录）：返回截至倒数第二个/位置的路径（以/结尾）</li>
     *     <li>路径不以/结尾（文件）：返回截至倒数第一个/位置的路径（以/结尾）</li>
     * </ul>
     *
     * @param bosPath BOS文件/目录路径，支持bos://和bos:/前缀
     * @return 上级目录路径，已经是根目录则返回原路径
     */
    public String getParentDirectoryPath(String bosPath) {
        if (bosPath == null || bosPath.isEmpty()) {
            return bosPath;
        }
        String workPath = bosPath;
        boolean endWithSlash = workPath.endsWith("/");
        if (endWithSlash) {
            // 目录路径先去掉末尾的/，方便统一找最后一个/
            workPath = workPath.substring(0, workPath.length() - 1);
        }
        int lastSlashIndex = workPath.lastIndexOf('/');
        if (lastSlashIndex < 0) {
            // 没有/，已经是根路径
            return bosPath;
        }
        // 截取到最后一个/的位置（包含/）
        return workPath.substring(0, lastSlashIndex + 1);
    }

    /**
     * 按 marker 分页列举 BOS 目录（每页默认最多 1000 条，由调用方 do-while 循环处理直到 isTruncated=false）
     *
     * @param dirPath BOS目录路径
     * @param marker  上一页返回的 nextMarker，首页传 null
     * @return 列举响应：getContents() 本页对象摘要（含 key/size），isTruncated()/getNextMarker() 判断翻页
     */
    public ListObjectsResponse listObjectsPage(String dirPath, String marker) {
        BosClient bosClient = getClient();
        String withoutPrefix = stripBosPrefix(dirPath);
        if (bosClient == null || withoutPrefix == null) {
            log.warn("[listObjectsPage][dirPath={} 无法列举（客户端未初始化或缺少bos前缀）]", dirPath);
            return null;
        }
        int slashIndex = withoutPrefix.indexOf('/');
        if (slashIndex <= 0) {
            log.warn("[listObjectsPage][dirPath={} 格式异常，找不到bucket]", dirPath);
            return null;
        }
        String bucketName = withoutPrefix.substring(0, slashIndex);
        String prefix = withoutPrefix.substring(slashIndex + 1);
        if (!prefix.endsWith("/")) {
            prefix = prefix + "/";
        }
        ListObjectsRequest listRequest = new ListObjectsRequest(bucketName);
        listRequest.setPrefix(prefix);
        if (marker != null) {
            listRequest.setMarker(marker);
        }
        return bosClient.listObjects(listRequest);
    }

    /**
     * 目录指定后缀文件统计结果：文件个数与总大小（字节）
     */
    public record DirectorySuffixStat(int fileCount, long totalSizeBytes) {
    }

    /**
     * 分页列举 BOS 目录，统计指定后缀文件的个数与总大小（跳过目录占位符）
     *
     * @param dirPath BOS目录路径，支持 bos:// 和 bos:/ 前缀
     * @param suffix  文件后缀，如 .json
     * @return 统计结果；目录列举失败（客户端未初始化/路径缺少bos前缀）返回 null，由调用方决定如何处理
     */
    public DirectorySuffixStat statDirectoryFilesBySuffix(String dirPath, String suffix) {
        long totalSizeBytes = 0L;
        int fileCount = 0;
        String marker = null;
        do {
            ListObjectsResponse page = listObjectsPage(dirPath, marker);
            if (page == null) {
                log.warn("[statDirectoryFilesBySuffix][dirPath={} 列举失败]", dirPath);
                return null;
            }
            for (BosObjectSummary summary : page.getContents()) {
                String key = summary.getKey();
                if (key.endsWith("/") || !key.endsWith(suffix)) {
                    continue;
                }
                totalSizeBytes += summary.getSize();
                fileCount++;
            }
            marker = page.isTruncated() ? page.getNextMarker() : null;
        } while (marker != null);
        return new DirectorySuffixStat(fileCount, totalSizeBytes);
    }

    /**
     * 拷贝 BOS 对象（支持跨 bucket）
     */
    public void copyObject(String srcBucket, String srcKey, String dstBucket, String dstKey) {
        getClient().copyObject(srcBucket, srcKey, dstBucket, dstKey);
        log.info("[copyObject][bos://{}/{} -> bos://{}/{} 拷贝完成]", srcBucket, srcKey, dstBucket, dstKey);
    }

    /**
     * 获取 BOS 对象元数据
     */
    public ObjectMetadata getObjectMetadata(String bucket, String key) {
        return getClient().getObjectMetadata(bucket, key);
    }

    /**
     * 读取对象全部字节（仅用于 manifest.json 等小对象，勿用于大文件）
     */
    public byte[] getBytes(String bucket, String key) {
        try (InputStream in = getClient().getObject(bucket, key).getObjectContent()) {
            return in.readAllBytes();
        } catch (IOException e) {
            throw new IllegalStateException("BOS 读取对象失败: bos://" + bucket + "/" + key, e);
        }
    }

    /**
     * 读取 BOS 对象全部字节，对象不存在时返回 null 而不是抛异常。
     * <p>
     * 与 {@link #getBytes(String, String)} 的区别只在于容错：404 / NoSuchKey 被当成「这个产物还没产出」，
     * 属于业务上的正常分支（例如历史 CLIP 没有 latest.json、标准化产物被清理过），调用方按 null 走跳过逻辑；
     * 其余 BOS 异常（鉴权失败、网络中断、限流）原样抛出，交给调用方决定是重试还是记失败。
     * <p>
     * 一次性把对象读进内存，只适用于 index.json（实测约 3.6MB）、latest.json（百字节级）这类小对象。
     *
     * @param filePath BOS 文件全路径，支持 bos:// 与 bos:/ 两种前缀
     * @return 对象字节；对象不存在或路径格式异常返回 null
     */
    public byte[] getBytesIfPresent(String filePath) {
        String bucketName = getBucketName(filePath);
        if (bucketName == null) {
            return null;
        }
        String objectKey = getPathNoBucket(filePath);
        try (InputStream in = getClient().getObject(bucketName, objectKey).getObjectContent()) {
            return in.readAllBytes();
        } catch (BceServiceException e) {
            if (e.getStatusCode() == HTTP_STATUS_NOT_FOUND || BOS_ERROR_CODE_NO_SUCH_KEY.equalsIgnoreCase(e.getErrorCode())) {
                log.warn("[getBytesIfPresent][对象不存在 bucket={}, key={}]", bucketName, objectKey);
                return null;
            }
            throw e;
        } catch (IOException e) {
            throw new IllegalStateException("BOS 读取对象失败: " + filePath, e);
        }
    }

    /**
     * 上传字符串内容到 BOS
     *
     * @param bucket      bucket 名称
     * @param key         对象 key
     * @param content     字符串内容
     * @param contentType MIME 类型（如 application/json），为空则不设置
     */
    public void putString(String bucket, String key, String content, String contentType) {
        putBytes(bucket, key, content.getBytes(StandardCharsets.UTF_8), contentType);
    }

    /**
     * 上传二进制内容到 BOS
     *
     * @param bucket      bucket 名称
     * @param key         对象 key
     * @param content     二进制内容
     * @param contentType MIME 类型（如 application/octet-stream），为空则不设置
     */
    public void putBytes(String bucket, String key, byte[] content, String contentType) {
        putBytes(bucket, key, content, 0, content.length, contentType);
    }

    /**
     * 上传二进制内容（指定区间）到 BOS，避免大数组二次拷贝
     */
    public void putBytes(String bucket, String key, byte[] content, int offset, int length, String contentType) {
        BosClient bosClient = getClient();
        ObjectMetadata metadata = new ObjectMetadata();
        metadata.setContentLength(length);
        if (contentType != null && !contentType.isEmpty()) {
            metadata.setContentType(contentType);
        }
        bosClient.putObject(new PutObjectRequest(bucket, key,
                new ByteArrayInputStream(content, offset, length), metadata));
        log.info("[putBytes][bos:/{}/{} 上传完成，{} bytes]", bucket, key, length);
    }

    /**
     * 上传本地文件到 BOS（按文件大小自动分流）：
     * <ul>
     *     <li>文件小于单片大小：单次 putObject 流式上传（1 次 RTT，不占堆内存）；</li>
     *     <li>否则走 multipart 分片并行上传。</li>
     * </ul>
     * 未完成 multipart 残留分片不在此清理（每次上传多一次 RTT），由 BOS 桶 lifecycle 规则兜底回收。
     */
    public void uploadFromFile(String bucket, String key, File file,
                               long partSizeBytes, int parallelism, String contentType) {
        if (file.length() < partSizeBytes) {
            putFile(bucket, key, file, contentType);
        } else {
            uploadMultipartFromFile(bucket, key, file, partSizeBytes, parallelism, contentType);
        }
    }

    /**
     * 单次流式上传本地文件（putObject）：FileInputStream 边读边发，文件内容不进 JVM 堆，
     * 适用于小于分片阈值的小文件
     */
    public void putFile(String bucket, String key, File file, String contentType) {
        ObjectMetadata metadata = new ObjectMetadata();
        metadata.setContentLength(file.length());
        if (contentType != null && !contentType.isEmpty()) {
            metadata.setContentType(contentType);
        }
        try (InputStream in = new FileInputStream(file)) {
            getClient().putObject(new PutObjectRequest(bucket, key, in, metadata));
            log.info("[putFile][bos:/{}/{} 上传完成，{} bytes]", bucket, key, file.length());
        } catch (Exception e) {
            throw new IllegalStateException("BOS 单文件上传失败: " + key, e);
        }
    }

    /**
     * 从本地文件分片并行上传到 BOS（multipart）。
     * 每个分片任务独立从文件偏移处流式读取，内存占用与文件大小无关；
     * 任一分片失败时 abort 本次上传并重抛。
     *
     * @param partSizeBytes 单片大小（字节），最后一片允许不足
     * @param parallelism   并行上传线程数
     */
    public void uploadMultipartFromFile(String bucket, String key, File file,
                                        long partSizeBytes, int parallelism, String contentType) {
        BosClient bosClient = getClient();

        ObjectMetadata metadata = new ObjectMetadata();
        if (contentType != null && !contentType.isEmpty()) {
            metadata.setContentType(contentType);
        }
        String uploadId = bosClient.initiateMultipartUpload(
                new InitiateMultipartUploadRequest(bucket, key).withMetadata(metadata)).getUploadId();
        boolean success = false;
        ExecutorService executor = Executors.newFixedThreadPool(Math.max(1, parallelism));
        try {
            long fileLength = file.length();
            int partCount = (int) ((fileLength + partSizeBytes - 1) / partSizeBytes);
            List<Future<PartETag>> futures = new ArrayList<>(partCount);
            for (int partNumber = 1; partNumber <= partCount; partNumber++) {
                final int pn = partNumber;
                final long offset = (long) (partNumber - 1) * partSizeBytes;
                final long length = Math.min(partSizeBytes, fileLength - offset);
                futures.add(executor.submit(() -> {
                    try (InputStream in = openRange(file, offset, length)) {
                        UploadPartRequest partRequest = new UploadPartRequest()
                                .withBucketName(bucket)
                                .withKey(key)
                                .withUploadId(uploadId)
                                .withPartNumber(pn)
                                .withInputStream(in)
                                .withPartSize(length);
                        return new PartETag(pn, bosClient.uploadPart(partRequest).getETag());
                    }
                }));
            }
            List<PartETag> parts = new ArrayList<>(partCount);
            for (Future<PartETag> future : futures) {
                parts.add(future.get());
            }
            parts.sort(Comparator.comparingInt(PartETag::getPartNumber));
            bosClient.completeMultipartUpload(new CompleteMultipartUploadRequest(bucket, key, uploadId, parts));
            success = true;
            log.info("[uploadMultipartFromFile][bos:/{}/{} 上传完成，{} bytes，{} 片，并行度={}]",
                    bucket, key, fileLength, partCount, parallelism);
        } catch (Exception e) {
            throw new IllegalStateException("BOS 分片上传失败: " + key, e);
        } finally {
            executor.shutdown();
            if (!success) {
                try {
                    bosClient.abortMultipartUpload(new AbortMultipartUploadRequest(bucket, key, uploadId));
                } catch (Exception ex) {
                    log.warn("[uploadMultipartFromFile][abort 失败，待下次上传前清理 bucket={} key={} uploadId={}]",
                            bucket, key, uploadId, ex);
                }
            }
        }
    }

    /**
     * 打开文件并跳到 offset，返回最多读取 length 字节（到界即 EOF）的输入流
     */
    private static InputStream openRange(File file, long offset, long length) throws IOException {
        FileInputStream fis = new FileInputStream(file);
        long remaining = offset;
        while (remaining > 0) {
            long skipped = fis.skip(remaining);
            if (skipped <= 0) {
                fis.close();
                throw new IOException("skip 到偏移 " + offset + " 失败，文件=" + file.getAbsolutePath());
            }
            remaining -= skipped;
        }
        return new FilterInputStream(fis) {
            private long remaining = length;

            @Override
            public int read() throws IOException {
                if (remaining <= 0) {
                    return -1;
                }
                int b = super.read();
                if (b >= 0) {
                    remaining--;
                }
                return b;
            }

            @Override
            public int read(byte[] b, int off, int len) throws IOException {
                if (remaining <= 0) {
                    return -1;
                }
                int n = super.read(b, off, (int) Math.min(len, remaining));
                if (n > 0) {
                    remaining -= n;
                }
                return n;
            }
        };
    }

    @PreDestroy
    public void destroy() {
        if (client != null) {
            client.shutdown();
            log.info("[destroy] BOS 客户端已关闭");
        }
    }

}

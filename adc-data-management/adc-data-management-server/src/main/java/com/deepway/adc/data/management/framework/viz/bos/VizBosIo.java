package com.deepway.adc.data.management.framework.viz.bos;

import com.baidubce.BceServiceException;
import com.baidubce.services.bos.model.BosObject;
import com.baidubce.services.bos.model.DeleteMultipleObjectsRequest;
import com.baidubce.services.bos.model.DeleteMultipleObjectsResponse;
import com.baidubce.services.bos.model.Errors;
import com.baidubce.services.bos.model.GetObjectRequest;
import com.baidubce.services.bos.model.ListObjectsRequest;
import com.baidubce.services.bos.model.ListObjectsResponse;
import com.deepway.adc.data.management.util.BosUtil;
import com.deepway.adc.framework.common.exception.ServiceException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.List;

/**
 * Clip 可视化专用 BOS 读取器（对齐 Node 版 bosRange.ts 的能力面）
 *
 * <p>基于已有 BosClient（BosUtil），提供：</p>
 * <ul>
 *     <li>getRange：Range GET（只取 [start, end] 字节段，带 429/5xx 退避重试与长度校验）</li>
 *     <li>getObject：全量 GET（读取 JSON 元数据等小对象）</li>
 *     <li>readJsonSafe：安全读取 JSON（不存在/失败返回 null）</li>
 *     <li>listDirs：列举前缀下一级子目录（delimiter=/）</li>
 *     <li>listObjects：分页列举前缀下全部对象</li>
 *     <li>headSize：HEAD 取对象大小</li>
 * </ul>
 */
@Component
@Slf4j
@RequiredArgsConstructor
public class VizBosIo {

    private final BosUtil bosUtil;
    private final ObjectMapper objectMapper;

    /** BOS 对象（key + size） */
    public record BosObjectLite(String key, long size) {
    }

    /** 解析 bos:/bucket/some/key → { bucket, key } */
    public static String[] parseBosUri(String bosPath) {
        String p = bosPath.trim();
        if (p.startsWith("bos://")) {
            p = p.substring(6);
        } else if (p.startsWith("bos:/")) {
            p = p.substring(5);
        }
        p = p.replaceAll("^/+", "");
        int slashIdx = p.indexOf('/');
        if (slashIdx <= 0) {
            throw new IllegalArgumentException("无效的 BOS 路径: " + bosPath);
        }
        return new String[]{p.substring(0, slashIdx), p.substring(slashIdx + 1).replaceAll("^/+", "")};
    }

    /** 拼接对象 key，中间斜杠去重 */
    public static String joinKey(String... parts) {
        StringBuilder sb = new StringBuilder();
        for (String part : parts) {
            if (part == null || part.isEmpty()) {
                continue;
            }
            String p = part.replaceAll("^/+|/+$", "");
            if (p.isEmpty()) {
                continue;
            }
            if (sb.length() > 0) {
                sb.append('/');
            }
            sb.append(p);
        }
        return sb.toString();
    }

    /**
     * Range GET — 只取 [start, end] 字节（含端点），带退避重试与长度校验
     */
    public byte[] getRange(String bucket, String key, long start, long end) {
        if (start < 0 || end < start) {
            throw new IllegalArgumentException("非法 BOS Range: " + start + "-" + end);
        }
        long expected = end - start + 1;
        RuntimeException lastError = null;
        for (int attempt = 0; attempt < 3; attempt++) {
            try {
                GetObjectRequest request = new GetObjectRequest(bucket, key);
                request.setRange(start, end);
                BosObject object = bosUtil.getClient().getObject(request);
                byte[] buf = readAll(object.getObjectContent());
                if (buf.length != expected) {
                    throw new IllegalStateException(String.format(
                            "BOS Range 响应长度不匹配：期望 %d，实际 %d (%s)", expected, buf.length, key));
                }
                return buf;
            } catch (BceServiceException e) {
                if (!shouldRetry(e.getStatusCode())) {
                    throw toServiceException(e, key);
                }
                lastError = e;
            } catch (RuntimeException e) {
                lastError = e;
            }
            backoff(attempt);
        }
        throw lastError != null ? new IllegalStateException("BOS Range GET 失败: " + key, lastError)
                : new IllegalStateException("BOS Range GET 失败: " + key);
    }

    /** 全量 GET（元数据 JSON、label 成员等小对象） */
    public byte[] getObject(String bucket, String key) {
        try {
            return bosUtil.getBytes(bucket, key);
        } catch (BceServiceException e) {
            throw toServiceException(e, key);
        }
    }

    /**
     * 流式 GET（大对象场景：zip 打包等，字节直通不落堆）
     *
     * <p>与 {@link #getObject} 的区别：不执行 readAll，返回的 {@link BosObject}
     * 内部持有网络响应流，由调用方消费 {@code getObjectContent()} 后关闭。
     * <b>调用方必须 try-with-resources 或 finally 关闭</b>，否则泄漏 HTTP 连接。
     */
    public BosObject getObjectStream(String bucket, String key) {
        try {
            return bosUtil.getClient().getObject(new GetObjectRequest(bucket, key));
        } catch (BceServiceException e) {
            throw toServiceException(e, key);
        }
    }

    /** 安全读取 BOS JSON（不存在/失败返回 null，对齐 Node bosReadJsonSafe） */
    public JsonNode readJsonSafe(String bucket, String key) {
        try {
            byte[] raw = bosUtil.getBytes(bucket, key);
            return objectMapper.readTree(raw);
        } catch (BceServiceException e) {
            if (e.getStatusCode() == 404 || "NoSuchKey".equalsIgnoreCase(e.getErrorCode())) {
                return null;
            }
            log.warn("[readJsonSafe][BOS JSON 读取失败 key={} status={}]", key, e.getStatusCode());
            return null;
        } catch (Exception e) {
            log.warn("[readJsonSafe][BOS JSON 读取失败 key={} err={}]", key, e.getMessage());
            return null;
        }
    }

    /** 列举 BOS 前缀下的一级"子目录"（通过 delimiter=/；单页，对齐 Node bosListDirs） */
    public List<String> listDirs(String bucket, String prefix) {
        try {
            ListObjectsRequest request = new ListObjectsRequest(bucket, prefix);
            request.setDelimiter("/");
            ListObjectsResponse resp = bosUtil.getClient().listObjects(request);
            return new ArrayList<>(resp.getCommonPrefixes() == null ? List.of() : resp.getCommonPrefixes());
        } catch (BceServiceException e) {
            log.warn("[listDirs][BOS 列举失败 prefix={} status={}]", prefix, e.getStatusCode());
            return List.of();
        }
    }

    /** 分页列举前缀下全部对象（对齐 Node BosService.listObjects 的 marker 分页） */
    public List<BosObjectLite> listObjects(String bucket, String prefix) {
        List<BosObjectLite> result = new ArrayList<>();
        String marker = null;
        while (true) {
            ListObjectsResponse resp = listObjectsPage(bucket, prefix, marker);
            resp.getContents().forEach(o -> result.add(new BosObjectLite(o.getKey(), o.getSize())));
            if (!"true".equalsIgnoreCase(String.valueOf(resp.isTruncated()))) {
                break;
            }
            marker = resp.getNextMarker();
            if (marker == null || marker.isEmpty()) {
                break;
            }
        }
        return result;
    }

    /**
     * 单页列举（marker 分页）：返回单页响应，由调用方控制循环
     *
     * <p>与 {@link #listObjects} 的区别：不把全部对象一次性装入内存，
     * 调用方可在翻页过程中按需短路（如打包规划达到上限即中止列举）。
     */
    public ListObjectsResponse listObjectsPage(String bucket, String prefix, String marker) {
        try {
            ListObjectsRequest request = new ListObjectsRequest(bucket, prefix);
            if (marker != null) {
                request.setMarker(marker);
            }
            return bosUtil.getClient().listObjects(request);
        } catch (BceServiceException e) {
            throw toServiceException(e, prefix);
        }
    }

    /** BOS 批量删除单次请求上限（MultiDelete 协议限制） */
    private static final int DELETE_BATCH_SIZE = 1000;

    /** 批量删除结果：成功删除的 key + 失败明细（code/message 透出，便于定位权限等问题） */
    public record DeleteFailure(String key, String code, String message) {
    }

    public record DeleteResult(List<String> deletedKeys, List<DeleteFailure> failures) {
    }

    /**
     * 批量删除对象（MultiDelete，>1000 自动分批）
     *
     * <p>幂等：对象不存在视为删除成功（BOS 不返回错误）。
     * 部分失败不中断：失败的 key 连同 BOS 返回的 code/message 聚合，由调用方决定提示方式。
     *
     * @param bucket bucket 名
     * @param keys   对象 key 列表（空列表直接返回空结果）
     * @return 成功的 key 列表 + 失败明细
     */
    public DeleteResult deleteObjects(String bucket, List<String> keys) {
        List<String> deleted = new ArrayList<>();
        List<DeleteFailure> failures = new ArrayList<>();
        if (keys == null || keys.isEmpty()) {
            return new DeleteResult(deleted, failures);
        }
        for (int i = 0; i < keys.size(); i += DELETE_BATCH_SIZE) {
            List<String> batch = keys.subList(i, Math.min(i + DELETE_BATCH_SIZE, keys.size()));
            try {
                DeleteMultipleObjectsRequest request = new DeleteMultipleObjectsRequest()
                        .withBucketName(bucket);
                request.setObjectKeys(batch);
                DeleteMultipleObjectsResponse resp = bosUtil.getClient().deleteMultipleObjects(request);
                List<Errors> errors = resp.getErrors() == null ? List.of() : resp.getErrors();
                if (errors.isEmpty()) {
                    deleted.addAll(batch);
                } else {
                    for (Errors error : errors) {
                        failures.add(new DeleteFailure(error.getKey(), error.getCode(), error.getMessage()));
                    }
                    List<String> errorKeys = errors.stream().map(Errors::getKey).toList();
                    deleted.addAll(batch.stream().filter(k -> !errorKeys.contains(k)).toList());
                    log.warn("[deleteObjects][bucket={} 部分删除失败: {}]", bucket, errors);
                }
            } catch (BceServiceException e) {
                // 整批失败：透出 HTTP 状态与错误码（如 AccessDenied = 凭证无 DeleteObject 权限）
                log.warn("[deleteObjects][BOS 批量删除失败 bucket={} status={} errorCode={} msg={}]",
                        bucket, e.getStatusCode(), e.getErrorCode(), e.getMessage());
                String code = e.getErrorCode() != null ? e.getErrorCode() : String.valueOf(e.getStatusCode());
                for (String key : batch) {
                    failures.add(new DeleteFailure(key, code, e.getMessage()));
                }
            }
        }
        return new DeleteResult(deleted, failures);
    }

    /** HEAD 取对象大小；对象不存在抛 ServiceException(404) */
    public long headSize(String bucket, String key) {
        try {
            return bosUtil.getClient().getObjectMetadata(bucket, key).getContentLength();
        } catch (BceServiceException e) {
            throw toServiceException(e, key);
        }
    }

    // ==================== 私有 ====================

    private static boolean shouldRetry(int status) {
        return status == 429 || status >= 500;
    }

    private static RuntimeException toServiceException(BceServiceException e, String key) {
        int status = e.getStatusCode() > 0 ? e.getStatusCode() : 502;
        if ("NoSuchKey".equalsIgnoreCase(e.getErrorCode()) || status == 404) {
            return new ServiceException(404, "对象不存在: " + key);
        }
        String msg = String.format("BOS 对象读取失败 (HTTP %d): %s", status, key);
        return new ServiceException(status, msg);
    }

    private static void backoff(int attempt) {
        try {
            Thread.sleep(200L * (attempt + 1));
        } catch (InterruptedException ie) {
            Thread.currentThread().interrupt();
        }
    }

    private static byte[] readAll(InputStream in) {
        try (InputStream is = in) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[64 * 1024];
            int n;
            while ((n = is.read(buf)) != -1) {
                out.write(buf, 0, n);
            }
            return out.toByteArray();
        } catch (Exception e) {
            throw new IllegalStateException("BOS 响应流读取失败", e);
        }
    }
}

package com.deepway.adc.data.management.util;

/**
 * 存储路径规范化：统一 scheme 前缀（bos 系列 bos:/，oss 系列 oss://，s3 系列 s3://），
 * 目录路径强制以单个 "/" 结尾。
 * <p>
 * 入库（MyBatis 拦截器 {@code StoragePathInterceptor}）与「调用方拿到的路径与库中字段比对」
 * 必须共用本类，否则两侧格式不一致会永远比不中。
 */
public final class StoragePathUtil {

    private static final String BOS_PREFIX = "bos:/";
    private static final String OSS_PREFIX = "oss://";
    private static final String S3_PREFIX = "s3://";

    private StoragePathUtil() {
    }

    /**
     * 从路径前缀提取存储协议 scheme（bos / oss / s3）；无已知前缀返回 null。
     */
    public static String schemeOf(String path) {
        if (path == null || path.isEmpty()) {
            return null;
        }
        if (path.startsWith("bos:")) {
            return "bos";
        }
        if (path.startsWith("oss:")) {
            return "oss";
        }
        if (path.startsWith("s3:")) {
            return "s3";
        }
        return null;
    }

    /**
     * 自动判定：末段含 "." 视为文件（不补尾斜杠），否则视为目录（补单个尾斜杠）。
     * 与拦截器 AUTO 口径一致。
     */
    public static String normalize(String path) {
        if (path == null || path.isEmpty()) {
            return path;
        }
        String normalized = normalizeScheme(path);
        return isDirectory(normalized) ? ensureDirectorySuffix(normalized) : normalized;
    }

    /**
     * 强制目录：去尾斜杠后补单个 "/"。
     */
    public static String normalizeDirectory(String path) {
        if (path == null || path.isEmpty()) {
            return path;
        }
        return ensureDirectorySuffix(normalizeScheme(path));
    }

    /**
     * 拼接基础路径与子路径，边界斜杠归一：base 的尾部 "/" 与 child 的首部 "/" 合并为单个分隔符，
     * 避免出现 "//"。只处理边界，不改动 scheme（如 bos://）内部的 "//"，也不改动内部已有的 "//"。
     * 任一为空时返回另一个；child 的尾部 "/" 原样保留。
     */
    public static String join(String base, String child) {
        if (base == null || base.isEmpty()) {
            return child;
        }
        if (child == null || child.isEmpty()) {
            return base;
        }
        int end = base.length();
        while (end > 0 && base.charAt(end - 1) == '/') {
            end--;
        }
        int start = 0;
        while (start < child.length() && child.charAt(start) == '/') {
            start++;
        }
        return base.substring(0, end) + "/" + child.substring(start);
    }

    /**
     * 多段拼接：按顺序逐段应用 {@link #join(String, String)}，边界斜杠归一。
     */
    public static String join(String... parts) {
        if (parts == null || parts.length == 0) {
            return null;
        }
        String result = parts[0];
        for (int i = 1; i < parts.length; i++) {
            result = join(result, parts[i]);
        }
        return result;
    }

    /**
     * 按 scheme + bucket + key 组装完整存储路径：bos 系列 {@code bos:/bucket/key}，oss 系列 {@code oss://bucket/key}，
     * s3 系列 {@code s3://bucket/key}。边界斜杠归一（与 {@link #join} 同一口径），key 的尾斜杠原样保留。
     * scheme 未知、bucket 或 key 为空时返回 null。
     */
    public static String buildUri(String scheme, String bucket, String key) {
        String prefix = prefixOf(scheme);
        if (prefix == null || bucket == null || bucket.isEmpty() || key == null || key.isEmpty()) {
            return null;
        }
        int start = 0;
        while (start < bucket.length() && bucket.charAt(start) == '/') {
            start++;
        }
        return join(prefix + bucket.substring(start), key);
    }

    /**
     * 仅统一 scheme 前缀（bos 系列 bos:/、oss 系列 oss://、s3 系列 s3://），不处理尾斜杠；
     * 无已知前缀（本地路径等）原样返回。
     */
    public static String normalizeScheme(String path) {
        if (path == null || path.isEmpty()) {
            return path;
        }
        String prefix;
        if (path.startsWith("bos:")) {
            prefix = BOS_PREFIX;
        } else if (path.startsWith("oss:")) {
            prefix = OSS_PREFIX;
        } else if (path.startsWith("s3:")) {
            prefix = S3_PREFIX;
        } else {
            return path;
        }
        String rest = path.substring(path.indexOf(':') + 1);
        while (rest.startsWith("/")) {
            rest = rest.substring(1);
        }
        return prefix + rest;
    }

    private static String prefixOf(String scheme) {
        if (scheme == null) {
            return null;
        }
        switch (scheme) {
            case "bos":
                return BOS_PREFIX;
            case "oss":
                return OSS_PREFIX;
            case "s3":
                return S3_PREFIX;
            default:
                return null;
        }
    }

    private static boolean isDirectory(String path) {
        int end = path.length();
        while (end > 0 && path.charAt(end - 1) == '/') {
            end--;
        }
        if (end <= 0) {
            return true;
        }
        int start = path.lastIndexOf('/', end - 1);
        String lastSegment = path.substring(start + 1, end);
        return lastSegment.indexOf('.') < 0;
    }

    private static String ensureDirectorySuffix(String path) {
        int end = path.length();
        while (end > 0 && path.charAt(end - 1) == '/') {
            end--;
        }
        return path.substring(0, end) + "/";
    }
}

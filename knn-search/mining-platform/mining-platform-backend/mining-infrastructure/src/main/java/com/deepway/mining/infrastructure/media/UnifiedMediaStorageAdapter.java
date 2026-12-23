package com.deepway.mining.infrastructure.media;

import com.baidubce.auth.DefaultBceCredentials;
import com.baidubce.services.bos.BosClient;
import com.baidubce.services.bos.BosClientConfiguration;
import com.baidubce.services.bos.model.BosObject;
import com.baidubce.services.bos.model.GetObjectRequest;
import com.deepway.mining.application.Ports.ConnectionCheckResult;
import com.deepway.mining.application.Ports.MediaContent;
import com.deepway.mining.application.Ports.MediaStoragePort;
import com.deepway.mining.application.Ports.SecretVault;
import com.deepway.mining.domain.MiningDomain.DomainException;
import com.deepway.mining.domain.MiningDomain.ObjectStorageConfig;
import com.deepway.mining.domain.MiningDomain.StorageType;
import org.apache.avro.generic.GenericRecord;
import org.apache.hadoop.conf.Configuration;
import org.apache.parquet.avro.AvroParquetReader;
import org.apache.parquet.hadoop.ParquetReader;
import org.apache.parquet.io.DelegatingSeekableInputStream;
import org.apache.parquet.io.InputFile;
import org.apache.parquet.io.SeekableInputStream;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import javax.imageio.ImageIO;
import java.awt.Graphics2D;
import java.awt.RenderingHints;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.ZoneOffset;
import java.time.ZonedDateTime;
import java.time.format.DateTimeFormatter;
import java.util.Base64;
import java.util.Collections;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * 统一帧图媒体读取适配器：
 * 1. BOS tar 偏移直读：bos://<bucket>/<prefix>/data.tar#data/<frame_id>.jpg
 *    解析同目录 index.parquet（LRU 缓存 frame_id -> offset/length），再用 BOS Range GET 读取单帧 JPEG。
 * 2. BOS 独立对象直读：bos://<bucket>/<key>
 * 3. OSS 独立对象直读：oss://<bucket>/<key>（标准 OSS V1 HMAC-SHA1 签名，零重量级依赖冲突）
 * 4. HTTP(S) 图片直读
 */
@Component
public class UnifiedMediaStorageAdapter implements MediaStoragePort {
    private static final Pattern URI_SCHEME = Pattern.compile("^(bos|oss)://([^/]+)/(.+)$");
    private static final Pattern FRAME_FILE_ID = Pattern.compile("^(?:.*/)?([^/]+?)\\.[^.]+$");
    private static final DateTimeFormatter RFC1123 = DateTimeFormatter.ofPattern("EEE, dd MMM yyyy HH:mm:ss 'GMT'", Locale.US);

    private final SecretVault secretVault;
    private final HttpClient httpClient;
    private final Map<String, Map<String, TarSlice>> parquetIndexCache;

    public record TarSlice(long offset, long length) {}

    public UnifiedMediaStorageAdapter(
            SecretVault secretVault,
            @Value("${mining.media.parquet-index-cache-size:256}") int cacheSize
    ) {
        this.secretVault = secretVault;
        this.httpClient = HttpClient.newBuilder()
                .connectTimeout(Duration.ofSeconds(10))
                .followRedirects(HttpClient.Redirect.NORMAL)
                .build();
        int maxEntries = Math.max(16, cacheSize);
        this.parquetIndexCache = Collections.synchronizedMap(new LinkedHashMap<>(maxEntries, 0.75f, true) {
            @Override
            protected boolean removeEldestEntry(Map.Entry<String, Map<String, TarSlice>> eldest) {
                return size() > maxEntries;
            }
        });
    }

    @Override
    public MediaContent readFrame(ObjectStorageConfig storage, String uri, Integer targetWidth) {
        if (uri == null || uri.isBlank()) {
            throw new DomainException("INVALID_MEDIA_URI", "图片 URI 不能为空");
        }
        String trimmed = uri.trim();
        byte[] raw;
        String contentType = guessContentType(trimmed);

        if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) {
            raw = fetchHttp(trimmed);
        } else {
            Matcher m = URI_SCHEME.matcher(trimmed);
            if (!m.matches()) {
                throw new DomainException("INVALID_MEDIA_URI", "不支持的图片 URI 协议：" + trimmed);
            }
            String scheme = m.group(1);
            String bucket = m.group(2);
            String objectPath = m.group(3);
            if (storage == null) {
                throw new DomainException("STORAGE_NOT_BOUND", "未配置对象存储凭据，无法读取：" + trimmed);
            }
            if ("bos".equals(scheme)) {
                raw = readFromBos(storage, bucket, objectPath);
            } else {
                raw = readFromOss(storage, bucket, objectPath);
            }
        }

        if (targetWidth != null && targetWidth > 0 && targetWidth < 4096) {
            byte[] resized = resizeImage(raw, targetWidth);
            if (resized != null) {
                return new MediaContent(resized, "image/jpeg");
            }
        }
        return new MediaContent(raw, contentType);
    }

    @Override
    public ConnectionCheckResult testConnection(ObjectStorageConfig storage) {
        long start = System.currentTimeMillis();
        try {
            if (storage.storageType() == StorageType.BOS) {
                BosClient client = buildBosClient(storage);
                try {
                    if (storage.defaultBucket() != null && !storage.defaultBucket().isBlank()) {
                        boolean exists = client.doesBucketExist(storage.defaultBucket());
                        long elapsed = System.currentTimeMillis() - start;
                        return exists
                                ? new ConnectionCheckResult(true, "BOS 连接成功，Bucket 存在：" + storage.defaultBucket(), elapsed, List.of())
                                : new ConnectionCheckResult(false, "BOS Bucket 不存在：" + storage.defaultBucket(), elapsed, List.of());
                    }
                    int count = client.listBuckets().getBuckets().size();
                    return new ConnectionCheckResult(true, "BOS 连接成功，可见 Bucket 数：" + count, System.currentTimeMillis() - start, List.of());
                } finally {
                    client.shutdown();
                }
            }
            // OSS 测试：对默认 bucket 发 HEAD 请求验证连通与签名
            String bucket = storage.defaultBucket();
            if (bucket == null || bucket.isBlank()) {
                return new ConnectionCheckResult(false, "请在 OSS 配置中填写 defaultBucket 用于连通性校验", System.currentTimeMillis() - start, List.of());
            }
            String url = buildOssUrl(storage.endpoint(), bucket, "");
            String date = ZonedDateTime.now(ZoneOffset.UTC).format(RFC1123);
            HttpRequest.Builder rb = HttpRequest.newBuilder()
                    .uri(URI.create(url))
                    .timeout(Duration.ofSeconds(10))
                    .header("Date", date)
                    .method("HEAD", HttpRequest.BodyPublishers.noBody());
            signOssRequest(rb, "HEAD", date, "/" + bucket + "/", storage);
            HttpResponse<Void> resp = httpClient.send(rb.build(), HttpResponse.BodyHandlers.discarding());
            long elapsed = System.currentTimeMillis() - start;
            boolean ok = resp.statusCode() >= 200 && resp.statusCode() < 400;
            return new ConnectionCheckResult(ok, ok ? "OSS 连接与签名校验成功" : "OSS 返回 HTTP " + resp.statusCode(), elapsed, List.of());
        } catch (Exception ex) {
            return new ConnectionCheckResult(false, "对象存储连接失败：" + ex.getMessage(), System.currentTimeMillis() - start, List.of());
        }
    }

    private byte[] readFromBos(ObjectStorageConfig storage, String bucket, String objectPath) {
        BosClient client = buildBosClient(storage);
        try {
            int hashIdx = objectPath.indexOf('#');
            if (hashIdx < 0) {
                return readBosBytes(client, bucket, objectPath, null, null);
            }
            // 形如 clips/l4/.../front_wide_camera/data.tar#data/1784252088648304674.jpg
            String tarKey = objectPath.substring(0, hashIdx);
            String entryPath = objectPath.substring(hashIdx + 1);
            String frameId = extractFrameId(entryPath);
            int lastSlash = tarKey.lastIndexOf('/');
            String dirPrefix = lastSlash >= 0 ? tarKey.substring(0, lastSlash + 1) : "";
            String indexKey = dirPrefix + "index.parquet";
            String cacheKey = storage.id() + ":" + bucket + ":" + indexKey;

            Map<String, TarSlice> indexMap = parquetIndexCache.get(cacheKey);
            if (indexMap == null) {
                byte[] parquetBytes = readBosBytes(client, bucket, indexKey, null, null);
                indexMap = parseParquetIndex(parquetBytes);
                parquetIndexCache.put(cacheKey, indexMap);
            }
            TarSlice slice = indexMap.get(frameId);
            if (slice == null) {
                throw new DomainException("MEDIA_NOT_FOUND", "index.parquet 中未找到帧 " + frameId + "（" + indexKey + "）");
            }
            return readBosBytes(client, bucket, tarKey, slice.offset(), slice.offset() + slice.length() - 1);
        } finally {
            client.shutdown();
        }
    }

    static String extractFrameId(String entryPath) {
        Matcher m = FRAME_FILE_ID.matcher(entryPath.trim());
        if (m.matches()) {
            return m.group(1);
        }
        return entryPath.trim();
    }

    static Map<String, TarSlice> parseParquetIndex(byte[] parquetBytes) {
        Map<String, TarSlice> map = new HashMap<>();
        try (ParquetReader<GenericRecord> reader = AvroParquetReader.<GenericRecord>builder(new ByteArrayInputFile(parquetBytes))
                .withConf(new Configuration())
                .build()) {
            GenericRecord rec;
            while ((rec = reader.read()) != null) {
                String frameId = asText(rec.get("frame_id"));
                if (frameId == null || frameId.isBlank()) {
                    frameId = asText(rec.get("sample_id"));
                }
                if (frameId == null || frameId.isBlank()) continue;
                long offset = asLong(rec.get("payload_offset"));
                long length = asLong(rec.get("payload_length"));
                if (length > 0) {
                    map.put(frameId, new TarSlice(offset, length));
                }
            }
            return map;
        } catch (IOException ex) {
            throw new DomainException("MEDIA_READ_ERROR", "解析 index.parquet 失败：" + ex.getMessage());
        }
    }

    private byte[] readBosBytes(BosClient client, String bucket, String key, Long start, Long end) {
        GetObjectRequest req = new GetObjectRequest(bucket, key);
        if (start != null && end != null) {
            req.setRange(start, end);
        }
        try (BosObject obj = client.getObject(req); InputStream in = obj.getObjectContent()) {
            return in.readAllBytes();
        } catch (Exception ex) {
            throw new DomainException("MEDIA_READ_ERROR", "读取 BOS 对象失败（" + bucket + "/" + key + "）：" + ex.getMessage());
        }
    }

    private BosClient buildBosClient(ObjectStorageConfig storage) {
        String sk = secretVault.decrypt(storage.secretKeyCipher());
        BosClientConfiguration cfg = new BosClientConfiguration();
        cfg.setCredentials(new DefaultBceCredentials(storage.accessKey(), sk == null ? "" : sk));
        cfg.setEndpoint(storage.endpoint());
        cfg.setConnectionTimeoutInMillis(10_000);
        cfg.setSocketTimeoutInMillis(30_000);
        return new BosClient(cfg);
    }

    private byte[] readFromOss(ObjectStorageConfig storage, String bucket, String key) {
        try {
            String url = buildOssUrl(storage.endpoint(), bucket, key);
            String date = ZonedDateTime.now(ZoneOffset.UTC).format(RFC1123);
            HttpRequest.Builder rb = HttpRequest.newBuilder()
                    .uri(URI.create(url))
                    .timeout(Duration.ofSeconds(30))
                    .header("Date", date)
                    .GET();
            signOssRequest(rb, "GET", date, "/" + bucket + "/" + key, storage);
            HttpResponse<byte[]> resp = httpClient.send(rb.build(), HttpResponse.BodyHandlers.ofByteArray());
            if (resp.statusCode() < 200 || resp.statusCode() >= 300) {
                throw new DomainException("MEDIA_READ_ERROR", "读取 OSS 对象失败 HTTP " + resp.statusCode());
            }
            return resp.body();
        } catch (DomainException ex) {
            throw ex;
        } catch (Exception ex) {
            throw new DomainException("MEDIA_READ_ERROR", "读取 OSS 对象异常：" + ex.getMessage());
        }
    }

    private void signOssRequest(HttpRequest.Builder rb, String method, String date, String canonicalResource, ObjectStorageConfig storage) throws Exception {
        String ak = storage.accessKey();
        String sk = secretVault.decrypt(storage.secretKeyCipher());
        if (ak == null || ak.isBlank() || sk == null || sk.isBlank()) {
            return;
        }
        String stringToSign = method + "\n\n\n" + date + "\n" + canonicalResource;
        Mac mac = Mac.getInstance("HmacSHA1");
        mac.init(new SecretKeySpec(sk.getBytes(StandardCharsets.UTF_8), "HmacSHA1"));
        String sig = Base64.getEncoder().encodeToString(mac.doFinal(stringToSign.getBytes(StandardCharsets.UTF_8)));
        rb.header("Authorization", "OSS " + ak + ":" + sig);
    }

    private static String buildOssUrl(String endpoint, String bucket, String key) {
        String ep = endpoint.trim();
        String scheme = "https://";
        if (ep.startsWith("http://")) {
            scheme = "http://";
            ep = ep.substring("http://".length());
        } else if (ep.startsWith("https://")) {
            ep = ep.substring("https://".length());
        }
        while (ep.endsWith("/")) ep = ep.substring(0, ep.length() - 1);
        String cleanKey = key.startsWith("/") ? key.substring(1) : key;
        return scheme + bucket + "." + ep + "/" + cleanKey;
    }

    private byte[] fetchHttp(String url) {
        try {
            HttpRequest req = HttpRequest.newBuilder()
                    .uri(URI.create(url))
                    .timeout(Duration.ofSeconds(30))
                    .GET()
                    .build();
            HttpResponse<byte[]> resp = httpClient.send(req, HttpResponse.BodyHandlers.ofByteArray());
            if (resp.statusCode() < 200 || resp.statusCode() >= 300) {
                throw new DomainException("MEDIA_READ_ERROR", "下载网络图片失败 HTTP " + resp.statusCode());
            }
            return resp.body();
        } catch (DomainException ex) {
            throw ex;
        } catch (Exception ex) {
            throw new DomainException("MEDIA_READ_ERROR", "下载网络图片失败：" + ex.getMessage());
        }
    }

    private static byte[] resizeImage(byte[] raw, int targetWidth) {
        try {
            BufferedImage src = ImageIO.read(new ByteArrayInputStream(raw));
            if (src == null || src.getWidth() <= targetWidth) {
                return null;
            }
            int targetHeight = Math.max(1, (int) Math.round((double) src.getHeight() * targetWidth / src.getWidth()));
            BufferedImage dst = new BufferedImage(targetWidth, targetHeight, BufferedImage.TYPE_INT_RGB);
            Graphics2D g = dst.createGraphics();
            g.setRenderingHint(RenderingHints.KEY_INTERPOLATION, RenderingHints.VALUE_INTERPOLATION_BICUBIC);
            g.drawImage(src, 0, 0, targetWidth, targetHeight, null);
            g.dispose();
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            ImageIO.write(dst, "jpg", out);
            return out.toByteArray();
        } catch (Exception ignored) {
            return null;
        }
    }

    private static String guessContentType(String uri) {
        String lower = uri.toLowerCase(Locale.ROOT);
        if (lower.endsWith(".png")) return "image/png";
        if (lower.endsWith(".webp")) return "image/webp";
        return "image/jpeg";
    }

    private static String asText(Object val) {
        return val == null ? null : val.toString();
    }

    private static long asLong(Object val) {
        if (val instanceof Number n) return n.longValue();
        return val == null ? 0L : Long.parseLong(val.toString());
    }

    private static final class ByteArrayInputFile implements InputFile {
        private final byte[] bytes;

        ByteArrayInputFile(byte[] bytes) {
            this.bytes = bytes;
        }

        @Override
        public long getLength() {
            return bytes.length;
        }

        @Override
        public SeekableInputStream newStream() {
            return new DelegatingSeekableInputStream(new SeekableByteArrayInputStream(bytes)) {
                @Override
                public long getPos() {
                    return ((SeekableByteArrayInputStream) getStream()).pos();
                }

                @Override
                public void seek(long newPos) {
                    ((SeekableByteArrayInputStream) getStream()).seek((int) newPos);
                }
            };
        }
    }

    private static final class SeekableByteArrayInputStream extends ByteArrayInputStream {
        SeekableByteArrayInputStream(byte[] buf) {
            super(buf);
        }

        long pos() {
            return this.pos;
        }

        void seek(int newPos) {
            this.pos = Math.max(0, Math.min(newPos, this.count));
        }
    }
}

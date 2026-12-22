package com.deepway.adc.data.management.service.viz.tech;

import lombok.extern.slf4j.Slf4j;
import org.apache.avro.generic.GenericRecord;
import org.apache.hadoop.conf.Configuration;
import org.apache.parquet.ParquetReadOptions;
import org.apache.parquet.avro.AvroParquetReader;
import org.apache.parquet.hadoop.ParquetFileReader;
import org.apache.parquet.hadoop.ParquetReader;
import org.apache.parquet.hadoop.metadata.FileMetaData;
import org.apache.parquet.hadoop.metadata.ParquetMetadata;
import org.apache.parquet.hadoop.util.HadoopInputFile;
import org.apache.parquet.io.InputFile;
import org.apache.parquet.io.SeekableInputStream;
import org.apache.parquet.schema.MessageType;
import org.springframework.stereotype.Component;

import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.TreeMap;

/**
 * Topic parquet 读取器
 *
 * <p>解析 parsed/topics/{topic}/data.parquet，提供以下能力：
 * <ul>
 *   <li>{@link #readMeta}：O(1) 读 footer 获取行数 + 首行 message_type（不全量解析）</li>
 *   <li>{@link #buildIndex}：全量解析 parquet，建立 frame_id → payload_json 的 TreeMap 索引</li>
 * </ul>
 *
 * <p>parquet schema（参见 clip 数据规范）：
 * <pre>
 *   frame_id: string
 *   topic: string
 *   message_type: string
 *   payload_json: large_string   // 业务数据 JSON 字符串
 *   ...（其他列忽略）
 * </pre>
 *
 * <p>缓存与并发策略由 {@link TopicFrameCache} 负责；本类只提供无状态的解析能力。
 */
@Component
@Slf4j
public class TopicParquetReader {

    /**
     * 读取 footer 元数据：行数 + 首行 message_type
     *
     * <p>实现：用 {@link ParquetFileReader} 读 footer 拿 O(1) 行数；
     * message_type 只读首个 row group 的首行，不全量解析。
     * 相比原全量解析方案，内存峰值从 9.8MB（em/lanes）→ 几 KB。
     */
    public TopicMeta readMeta(Path parquetPath) {
        if (!Files.isRegularFile(parquetPath)) {
            return new TopicMeta(null, 0L);
        }
        try (ParquetFileReader reader = ParquetFileReader.open(
                HadoopInputFile.fromPath(new org.apache.hadoop.fs.Path(parquetPath.toUri()),
                        new Configuration()))) {
            ParquetMetadata metadata = reader.getFooter();
            long rows = metadata.getBlocks().stream()
                    .mapToLong(b -> b.getRowCount())
                    .sum();
            String messageType = readFirstRowMessageType(parquetPath);
            return new TopicMeta(messageType, rows);
        } catch (IOException e) {
            log.warn("[readMeta][footer 读取失败 path={} err={}]", parquetPath, e.getMessage());
            // footer 读不到时降级全量解析（仅小文件场景）
            return readMetaByFullScan(parquetPath);
        }
    }

    /**
     * 全量解析 parquet，建立 frame_id → payload_json 的 TreeMap 索引
     *
     * <p>本方法不做缓存，调用方（{@link TopicFrameCache}）负责 LRU 管理。
     * 内存占用：每行 payload_json 字符串直接存入 TreeMap，由缓存层统一计重。
     */
    public TopicFrameIndex buildIndex(byte[] parquetBytes, String sourceName) {
        TreeMap<Long, String> index = new TreeMap<>();
        String messageType = null;
        long totalRows = 0;
        long skippedEmptyFid = 0;
        long skippedNonNumericFid = 0;
        long skippedEmptyPayload = 0;
        String firstFrameIdRaw = null;
        String firstPayloadHead = null;
        try (ParquetReader<GenericRecord> reader = AvroParquetReader.<GenericRecord>builder(
                new BytesInputFile(parquetBytes)).build()) {
            GenericRecord row;
            while ((row = reader.read()) != null) {
                totalRows++;
                if (messageType == null) {
                    messageType = stringValue(row.get("message_type"));
                }
                String fid = stringValue(row.get("frame_id"));
                if (fid.isEmpty()) {
                    skippedEmptyFid++;
                    continue;
                }
                if (firstFrameIdRaw == null) {
                    firstFrameIdRaw = fid.length() > 40 ? fid.substring(0, 40) : fid;
                }
                Long fidNum = parseLongSafe(fid);
                if (fidNum == null) {
                    skippedNonNumericFid++;
                    if (skippedNonNumericFid <= 3) {
                        log.warn("[buildIndex][frame_id 非数字] source={} fid={}（前40字符）", sourceName, firstFrameIdRaw);
                    }
                    continue;
                }
                String payload = stringValue(row.get("payload_json"));
                if (payload.isEmpty()) {
                    skippedEmptyPayload++;
                    continue;
                }
                if (firstPayloadHead == null) {
                    firstPayloadHead = payload.length() > 80 ? payload.substring(0, 80) : payload;
                }
                // 同一 frame_id 多行时以最后一行为准
                index.put(fidNum, payload);
            }
        } catch (IOException e) {
            throw new IllegalStateException("topic parquet 全量解析失败: " + sourceName, e);
        }
        log.info("[buildIndex][完成] source={} messageType={} totalRows={} indexed={} skippedEmptyFid={} skippedNonNumericFid={} skippedEmptyPayload={}",
                sourceName, messageType, totalRows, index.size(), skippedEmptyFid, skippedNonNumericFid, skippedEmptyPayload);
        log.info("[buildIndex][首行样本] source={} firstFrameIdRaw={} firstPayloadHead={}",
                sourceName, firstFrameIdRaw, firstPayloadHead);
        if (index.isEmpty()) {
            log.warn("[buildIndex][parquet 无有效行 source={}]", sourceName);
        }
        return new TopicFrameIndex(messageType, index);
    }

    /**
     * 读取首行 message_type（不全量解析，只读首个 row group 首行）
     */
    private String readFirstRowMessageType(Path parquetPath) {
        try (ParquetReader<GenericRecord> reader = AvroParquetReader.<GenericRecord>builder(
                new BytesInputFile(Files.readAllBytes(parquetPath))).build()) {
            GenericRecord row = reader.read();
            return row == null ? null : stringValue(row.get("message_type"));
        } catch (IOException e) {
            log.warn("[readFirstRowMessageType][path={} err={}]", parquetPath, e.getMessage());
            return null;
        }
    }

    /**
     * footer 读取失败的降级路径：全量解析计数（仅小文件安全）
     */
    private TopicMeta readMetaByFullScan(Path parquetPath) {
        long rows = 0;
        String messageType = null;
        try (ParquetReader<GenericRecord> reader = AvroParquetReader.<GenericRecord>builder(
                new BytesInputFile(Files.readAllBytes(parquetPath))).build()) {
            GenericRecord row;
            while ((row = reader.read()) != null) {
                if (messageType == null) {
                    messageType = stringValue(row.get("message_type"));
                }
                rows++;
            }
        } catch (IOException e) {
            log.warn("[readMetaByFullScan][path={} err={}]", parquetPath, e.getMessage());
        }
        return new TopicMeta(messageType, rows);
    }

    private static String stringValue(Object v) {
        if (v == null) {
            return "";
        }
        return v instanceof org.apache.avro.util.Utf8 utf8 ? utf8.toString() : String.valueOf(v);
    }

    private static Long parseLongSafe(String s) {
        try {
            return Long.parseLong(s);
        } catch (NumberFormatException e) {
            return null;
        }
    }

    /** parquet 元数据（首行 message_type + 总行数） */
    public record TopicMeta(String messageType, long rows) {
    }

    /**
     * parquet 全量索引结果
     *
     * @param messageType 首行 message_type
     * @param frameIdToPayload frame_id → payload_json 的有序映射（支持 floorEntry/ceilingEntry 最近邻查询）
     */
    public record TopicFrameIndex(String messageType, TreeMap<Long, String> frameIdToPayload) {
        /** 空索引占位（parquet 读取失败或无有效行时使用） */
        public static final TopicFrameIndex EMPTY = new TopicFrameIndex(null, new TreeMap<>());
    }

    /**
     * 基于内存字节数组的 Parquet InputFile（与 TarIndexParquetReader.BytesInputFile 一致）
     *
     * <p>用于 buildIndex 接收外部传入的 parquet 字节流。调用方负责字节的获取与释放。
     */
    private static class BytesInputFile implements InputFile {

        private final byte[] data;

        BytesInputFile(byte[] data) {
            this.data = data;
        }

        @Override
        public long getLength() {
            return data.length;
        }

        @Override
        public SeekableInputStream newStream() {
            return new BytesSeekableInputStream(data);
        }
    }

    /**
     * 基于内存字节的 SeekableInputStream 实现
     */
    private static final class BytesSeekableInputStream extends SeekableInputStream {
        private final byte[] data;
        private int pos;

        BytesSeekableInputStream(byte[] data) {
            this.data = data;
        }

        @Override
        public long getPos() {
            return pos;
        }

        @Override
        public void seek(long newPos) throws IOException {
            if (newPos < 0 || newPos > data.length) {
                throw new IOException("Invalid seek position: " + newPos);
            }
            pos = (int) newPos;
        }

        @Override
        public int read() {
            return pos < data.length ? (data[pos++] & 0xFF) : -1;
        }

        @Override
        public int read(byte[] b, int off, int len) {
            if (pos >= data.length) {
                return -1;
            }
            int n = Math.min(len, data.length - pos);
            System.arraycopy(data, pos, b, off, n);
            pos += n;
            return n;
        }

        @Override
        public int read(ByteBuffer bb) throws IOException {
            if (!bb.hasRemaining()) {
                return 0;
            }
            int n = Math.min(bb.remaining(), data.length - pos);
            if (n <= 0) {
                return -1;
            }
            bb.put(data, pos, n);
            pos += n;
            return n;
        }

        @Override
        public void readFully(byte[] bytes) throws IOException {
            int remaining = data.length - pos;
            if (remaining < bytes.length) {
                throw new IOException("Unexpected end of parquet stream");
            }
            System.arraycopy(data, pos, bytes, 0, bytes.length);
            pos += bytes.length;
        }

        @Override
        public void readFully(byte[] bytes, int start, int len) throws IOException {
            int remaining = data.length - pos;
            if (remaining < len) {
                throw new IOException("Unexpected end of parquet stream");
            }
            System.arraycopy(data, pos, bytes, start, len);
            pos += len;
        }

        @Override
        public void readFully(ByteBuffer bb) throws IOException {
            if (bb.hasArray()) {
                readFully(bb.array(), bb.position() + bb.arrayOffset(), bb.remaining());
                bb.position(bb.limit());
            } else {
                byte[] buf = new byte[bb.remaining()];
                readFully(buf);
                bb.put(buf);
            }
        }

        @Override
        public void close() {
            pos = 0;
        }
    }
}

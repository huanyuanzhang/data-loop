package com.deepway.adc.data.management.service.viz.tech;

import com.deepway.adc.data.management.service.viz.source.TarMemberEntry;
import lombok.extern.slf4j.Slf4j;
import org.apache.avro.generic.GenericRecord;
import org.apache.parquet.avro.AvroParquetReader;
import org.apache.parquet.hadoop.ParquetReader;
import org.apache.parquet.io.InputFile;
import org.apache.parquet.io.SeekableInputStream;
import org.springframework.stereotype.Component;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.util.HashMap;
import java.util.Map;

/**
 * index.parquet 解析器
 *
 * <p>将 payload.tar 同目录的 index.parquet（4 列：frame_id / logical_path /
 * payload_offset / payload_length）解析为 frame_id → 成员偏移 的映射。
 * 索引键使用 frame_id 列（与 aligned/index.json 里 channel.frame_id 一一对应），
 * 成员寻址不依赖对扩展名的字符串猜测。</p>
 */
@Component
@Slf4j
public class TarIndexParquetReader {

    /**
     * 解析 index.parquet 字节，返回 frame_id → 成员偏移 的映射
     *
     * @throws IllegalStateException 无有效行
     */
    public Map<String, TarMemberEntry> parse(byte[] parquetBytes, String sourceName) {
        Map<String, TarMemberEntry> index = new HashMap<>();
        try (ParquetReader<GenericRecord> reader = AvroParquetReader.<GenericRecord>builder(
                new BytesInputFile(parquetBytes)).build()) {
            GenericRecord row;
            while ((row = reader.read()) != null) {
                String frameId = stringValue(row.get("frame_id"));
                String logicalPath = stringValue(row.get("logical_path"));
                Long start = longValue(row.get("payload_offset"));
                Long size = longValue(row.get("payload_length"));
                // 显式判空：避免"偏移缺失"的坏行被误判为合法 start=0
                if (frameId.isEmpty() || logicalPath.isEmpty() || start == null || size == null
                        || start < 0 || size <= 0) {
                    continue;
                }
                index.put(frameId, new TarMemberEntry(start, size, logicalPath));
            }
        } catch (IOException e) {
            throw new IllegalStateException("index.parquet 解析失败: " + sourceName, e);
        }
        if (index.isEmpty()) {
            throw new IllegalStateException("index.parquet 不含有效 TAR 偏移: " + sourceName);
        }
        return index;
    }

    private static String stringValue(Object v) {
        if (v == null) {
            return "";
        }
        String s = v instanceof org.apache.avro.util.Utf8 utf8
                ? utf8.toString() : String.valueOf(v);
        return s.replaceAll("^/+", "");
    }

    private static Long longValue(Object v) {
        return v instanceof Number n ? n.longValue() : null;
    }

    /**
     * 基于内存字节数组的 Parquet InputFile（index.parquet 体积小，全量读入内存后随机访问）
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
            return new SeekableInputStream() {
                private final ByteArrayInputStream in = new ByteArrayInputStream(data);
                private long pos;

                @Override
                public void seek(long newPos) throws IOException {
                    in.reset();
                    long skip = newPos;
                    while (skip > 0) {
                        long n = in.skip(skip);
                        if (n <= 0) {
                            break;
                        }
                        skip -= n;
                    }
                    pos = newPos;
                }

                @Override
                public long getPos() {
                    return pos;
                }

                @Override
                public int read() {
                    int b = in.read();
                    if (b >= 0) {
                        pos++;
                    }
                    return b;
                }

                @Override
                public int read(byte[] b, int off, int len) {
                    int n = in.read(b, off, len);
                    if (n > 0) {
                        pos += n;
                    }
                    return n;
                }

                @Override
                public int read(ByteBuffer bb) throws IOException {
                    if (!bb.hasRemaining()) {
                        return 0;
                    }
                    int n;
                    if (bb.hasArray()) {
                        n = in.read(bb.array(), bb.position() + bb.arrayOffset(), bb.remaining());
                    } else {
                        byte[] buf = new byte[bb.remaining()];
                        n = in.read(buf);
                        if (n > 0) {
                            bb.put(buf, 0, n);
                        }
                    }
                    if (n > 0) {
                        pos += n;
                    }
                    return n;
                }

                @Override
                public void readFully(byte[] bytes) throws IOException {
                    int off = 0;
                    while (off < bytes.length) {
                        int n = in.read(bytes, off, bytes.length - off);
                        if (n < 0) {
                            throw new IOException("Unexpected end of parquet stream");
                        }
                        off += n;
                    }
                    pos += off;
                }

                @Override
                public void readFully(byte[] bytes, int start, int len) throws IOException {
                    byte[] tmp = new byte[len];
                    readFully(tmp);
                    System.arraycopy(tmp, 0, bytes, start, len);
                }

                @Override
                public void readFully(ByteBuffer bb) throws IOException {
                    byte[] buf = new byte[bb.remaining()];
                    readFully(buf);
                    bb.put(buf);
                }

                @Override
                public void close() {
                    in.reset();
                }
            };
        }
    }
}

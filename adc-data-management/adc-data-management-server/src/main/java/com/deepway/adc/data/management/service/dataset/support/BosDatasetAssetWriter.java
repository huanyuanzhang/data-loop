package com.deepway.adc.data.management.service.dataset.support;

import cn.hutool.core.util.StrUtil;
import com.baidubce.BceServiceException;
import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.deepway.adc.data.management.dal.dataobject.clip.ClipDO;
import com.deepway.adc.data.management.dal.dataobject.dataset.DatasetDO;
import com.deepway.adc.data.management.dal.dataobject.dataset.DatasetItemDO;
import com.deepway.adc.data.management.dal.dataobject.dataset.DatasetVersionDO;
import com.deepway.adc.data.management.dal.mysql.dataset.DatasetItemMapper;
import com.deepway.adc.data.management.dal.mysql.clip.ArtifactMapper;
import com.deepway.adc.data.management.dal.mysql.clip.ClipMapper;
import com.deepway.adc.data.management.enums.dataset.DatasetItemTypeEnum;
import com.deepway.adc.data.management.enums.dataset.DatasetVersionStatusEnum;
import com.deepway.adc.data.management.framework.biz.config.DataBizProperties;
import com.deepway.adc.data.management.util.BosUtil;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import jakarta.annotation.PostConstruct;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.apache.avro.Schema;
import org.apache.avro.SchemaBuilder;
import org.apache.avro.generic.GenericData;
import org.apache.avro.generic.GenericRecord;
import org.apache.hadoop.conf.Configuration;
import org.apache.hadoop.io.compress.CodecPool;
import org.apache.hadoop.io.compress.CompressionOutputStream;
import org.apache.hadoop.io.compress.Compressor;
import org.apache.parquet.avro.AvroParquetWriter;
import org.apache.parquet.hadoop.ParquetWriter;
import org.apache.parquet.hadoop.codec.SnappyCodec;
import org.apache.parquet.hadoop.metadata.CompressionCodecName;
import org.apache.parquet.io.OutputFile;
import org.apache.parquet.io.PositionOutputStream;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.stereotype.Component;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.HexFormat;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionException;
import java.util.concurrent.Executor;
import java.util.stream.Collectors;

/**
 * 基于 BOS 的数据集资产写入器
 *
 * <p>资产清单：</p>
 * <ul>
 *     <li>items.parquet：条目数据（Avro + Parquet，snappy 压缩），分批从 DB 加载，内存只保留一批</li>
 *     <li>statistics.json：统计信息</li>
 *     <li>manifest.json：资产清单（schema_version=dataset-manifest/v1）</li>
 * </ul>
 */
@Component
@Slf4j
@RequiredArgsConstructor
public class BosDatasetAssetWriter implements DatasetAssetWriter {

    private static final int BATCH_SIZE = 5000;

    private static final String SCHEMA_VERSION = "dataset-manifest/v1";
    private static final String ITEMS_FILE_NAME = "items.parquet";
    private static final String STATISTICS_FILE_NAME = "statistics.json";
    private static final String CHECKSUM_ALGORITHM = "sha256";
    private static final String PARQUET_CONTENT_TYPE = "application/vnd.apache.parquet";

    /** 展示用时间格式：2026-08-29 14:28:10.089 */
    private static final DateTimeFormatter DISPLAY_TS_FORMATTER =
            DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss.SSS");

    /** items.parquet 的 Avro schema */
    private static final Schema ITEM_SCHEMA = SchemaBuilder.record("DatasetItem").namespace("com.deepway.adc.dataset")
            .fields()
            .requiredLong("item_id")
            .requiredString("item_type")
            .optionalLong("item_ref_id")
            .requiredString("item_no")
            .nullableString("item_checksum", "")
            .requiredString("status")
            .nullableString("storage_uri", "")
            .nullableString("item_path", "")
            .nullableString("payload", "")
            .name("created_at_ms").type().nullable().longType().noDefault()
            .nullableString("created_at", "")
            .name("updated_at_ms").type().nullable().longType().noDefault()
            .nullableString("updated_at", "")
            .endRecord();

    private final DataBizProperties dataBizProperties;
    private final DatasetAssetPathResolver pathResolver;
    private final BosUtil bosUtil;
    private final ObjectMapper objectMapper;
    private final DatasetItemMapper datasetItemMapper;
    private final ArtifactMapper artifactMapper;
    private final ClipMapper clipMapper;

    @Qualifier("datasetAssetUploadExecutor")
    private final Executor assetUploadExecutor;

    /**
     * 预热 Snappy 本地库与 CodecPool：parquet-hadoop 写 SNAPPY 默认使用 parquet 自带的
     * org.apache.parquet.hadoop.codec.SnappyCodec（基于 snappy-java），而非 hadoop-common 的 SnappyCodec，
     * CodecPool 按 codec 类借还，必须预热同一个类。首次压缩会触发 snappy 本地库释放与加载（数百毫秒），
     * 放在启动阶段而非首次发布时；compressor 用后归还池中供发布复用
     */
    @PostConstruct
    public void warmUpSnappyCodec() {
        long start = System.currentTimeMillis();
        try {
            Configuration conf = new Configuration();
            SnappyCodec codec = new SnappyCodec();
            codec.setConf(conf);
            // 与 parquet CodecFactory 相同的借还路径：首次借出即 new compressor（Got brand-new compressor）
            Compressor compressor = CodecPool.getCompressor(codec, conf);
            try {
                // 完整压缩一小段：触发 snappy-java 本地库的释放与 dlopen（耗时大头）
                try (CompressionOutputStream out = codec.createOutputStream(
                        java.io.OutputStream.nullOutputStream(), compressor)) {
                    out.write(new byte[]{1, 2, 3, 4, 5, 6, 7, 8});
                    out.finish();
                }
            } finally {
                // 归还到 parquet SnappyCodec 对应的池；借出方 reinit(conf) 会 reset，可安全复用
                CodecPool.returnCompressor(compressor);
            }
            log.info("[warmUpSnappyCodec][snappy codec 预热完成，{}ms]", System.currentTimeMillis() - start);
        } catch (Throwable e) {
            // 预热失败不阻断启动：首次写入时仍会懒加载，只是首次发布稍慢
            log.warn("[warmUpSnappyCodec][snappy codec 预热失败，将在首次发布时懒加载]", e);
        }
    }

    @Override
    public WriteResult write(DatasetDO dataset, DatasetVersionDO version) {
        String bucket = dataBizProperties.getDatasetAssetBucket();
        String datasetNo = dataset.getDatasetNo();
        String versionNo = version.getVersionNo();
        Long versionId = version.getId();

        // 1. 分批查询 + 分批写 parquet 到本地临时文件（内存占用与版本大小无关），同时累加统计
        File tempFile;
        try {
            tempFile = File.createTempFile("dataset-items-", ".parquet");
        } catch (IOException e) {
            throw new IllegalStateException("创建临时文件失败", e);
        }
        Map<String, Long> statusBreakdown = new LinkedHashMap<>();
        int itemCount = 0;
        try {
            try (ParquetWriter<GenericRecord> writer = AvroParquetWriter.<GenericRecord>builder(
                            new TempFileOutputFile(tempFile))
                    .withSchema(ITEM_SCHEMA)
                    .withCompressionCodec(CompressionCodecName.SNAPPY)
                    .build()) {

                Long lastId = 0L;
                while (true) {
                    List<DatasetItemDO> batch = datasetItemMapper.selectPageByVersionId(versionId, lastId, BATCH_SIZE);
                    if (batch.isEmpty()) {
                        break;
                    }
                    Map<Long, String> clipPathByItemId = resolveClipPathByItemId(batch);
                    for (DatasetItemDO item : batch) {
                        String clipPath = clipPathByItemId.get(item.getItemRefId());
                        // CLIP 条目 storage_uri 为空（如挖掘导入/手动加入路径未写入）时回填 clip_path；
                        // 统一规范为 bos:/ 单斜杠，保证流水线读到的前缀与平台明细一致
                        String storageUri = StrUtil.isNotBlank(item.getStorageUri()) ? item.getStorageUri() : clipPath;
                        storageUri = BosUtil.normalizePrefix(storageUri);
                        clipPath = BosUtil.normalizePrefix(clipPath);
                        writer.write(toRecord(item, storageUri, clipPath));
                        statusBreakdown.merge(item.getStatus(), 1L, Long::sum);
                    }
                    itemCount += batch.size();
                    lastId = batch.get(batch.size() - 1).getId();
                    if (batch.size() < BATCH_SIZE) {
                        break;
                    }
                }
            } catch (Exception e) {
                throw new IllegalStateException("写入 items.parquet 失败", e);
            }

            if (itemCount == 0) {
                throw new IllegalStateException("版本下没有任何条目，无法生成资产文件");
            }

            // 版本总大小直接取版本表字段（条目加入/复制时已维护），不再实时聚合 artifact
            long totalSizeBytes = version.getTotalSizeBytes() == null ? 0L : version.getTotalSizeBytes();

            // 总帧数发布时一次性聚合（DB 侧 JSONB 求和），写入 statistics 快照供详情统计接口直接读取
            Long frameCount = artifactMapper.sumFrameCountByVersionId(versionId);

            // 2. 整文件 SHA-256（顺序流读，page cache 命中，成本近零），manifest 内容依赖它，先本地算完
            String itemsChecksum = sha256Hex(tempFile);

            // 3. 准备三个对象的 key 与内容（均为独立对象，可并行上传）
            long partSizeBytes = dataBizProperties.getDatasetAssetUploadPartSizeMb() * 1024L * 1024L;
            int parallelism = Math.max(1, dataBizProperties.getDatasetAssetUploadParallelism());
            String itemsKey = pathResolver.itemsKey(datasetNo, versionNo);

            String statisticsJson = buildStatisticsJson(dataset, version, itemCount, totalSizeBytes,
                    frameCount == null ? 0L : frameCount, statusBreakdown);
            String statisticsKey = pathResolver.statisticsKey(datasetNo, versionNo);

            // status=RELEASED：write 仅服务发布流程，casFreeze 紧随其后
            String manifestContent = buildManifestJson(dataset, version, itemCount, itemsChecksum,
                    DatasetVersionStatusEnum.RELEASED.getStatus());
            String manifestKey = pathResolver.manifestKey(datasetNo, versionNo);

            // 4. 三对象并行上传：items 小于分片阈值走单次 putObject，否则走分片并行
            CompletableFuture<Void> itemsFuture = CompletableFuture.runAsync(
                    () -> bosUtil.uploadFromFile(bucket, itemsKey, tempFile, partSizeBytes, parallelism,
                            PARQUET_CONTENT_TYPE),
                    assetUploadExecutor);
            CompletableFuture<Void> statisticsFuture = CompletableFuture.runAsync(
                    () -> bosUtil.putString(bucket, statisticsKey, statisticsJson, "application/json"),
                    assetUploadExecutor);
            CompletableFuture<Void> manifestFuture = CompletableFuture.runAsync(
                    () -> bosUtil.putString(bucket, manifestKey, manifestContent, "application/json"),
                    assetUploadExecutor);
            awaitAll(itemsFuture, statisticsFuture, manifestFuture);

            String manifestChecksum = sha256Hex(manifestContent);
            String manifestUri = pathResolver.manifestUri(datasetNo, versionNo);

            log.info("[write][datasetNo={}, versionNo={}, itemCount={}, totalSize={}, parquetBytes={}, manifestUri={}]",
                    datasetNo, versionNo, itemCount, totalSizeBytes, tempFile.length(), manifestUri);
            return new WriteResult(manifestUri, manifestChecksum, statisticsJson, itemCount, totalSizeBytes);
        } finally {
            if (!tempFile.delete() && tempFile.exists()) {
                log.warn("[write][临时文件删除失败 path={}]", tempFile.getAbsolutePath());
            }
        }
    }

    // ==================== 单条转换 ====================

    @Override
    public String updateManifestStatus(DatasetDO dataset, DatasetVersionDO version) {
        String bucket = dataBizProperties.getDatasetAssetBucket();
        String manifestKey = pathResolver.manifestKey(dataset.getDatasetNo(), version.getVersionNo());
        String updated;
        try {
            byte[] raw = bosUtil.getBytes(bucket, manifestKey);
            ObjectNode root = (ObjectNode) objectMapper.readTree(raw);
            root.put("status", version.getStatus());
            updated = objectMapper.writeValueAsString(root);
        } catch (BceServiceException e) {
            if ("NoSuchKey".equalsIgnoreCase(e.getErrorCode())) {
                // 存量已发布版本可能无 manifest：跳过更新不阻断废弃
                log.warn("[updateManifestStatus][manifest 不存在，跳过更新 bos:///{}/{}]", bucket, manifestKey);
                return null;
            }
            throw new IllegalStateException("BOS 读取 manifest 失败: " + manifestKey, e);
        } catch (Exception e) {
            throw new IllegalStateException("更新 manifest.json 状态失败: " + manifestKey, e);
        }
        bosUtil.putString(bucket, manifestKey, updated, "application/json");
        return sha256Hex(updated);
    }

    /**
     * 批量解析 CLIP 条目的 clip_path：只查 id + clip_path 两列，分批 5000 内参数量安全
     */
    private Map<Long, String> resolveClipPathByItemId(List<DatasetItemDO> batch) {
        List<Long> clipIds = batch.stream()
                .filter(item -> DatasetItemTypeEnum.CLIP.name().equals(item.getItemType()))
                .map(DatasetItemDO::getItemRefId)
                .filter(Objects::nonNull)
                .distinct()
                .toList();
        if (clipIds.isEmpty()) {
            return Collections.emptyMap();
        }
        return clipMapper.selectList(new LambdaQueryWrapper<ClipDO>()
                        .select(ClipDO::getId, ClipDO::getClipPath)
                        .in(ClipDO::getId, clipIds))
                .stream()
                .filter(c -> c.getClipPath() != null)
                .collect(Collectors.toMap(ClipDO::getId, ClipDO::getClipPath, (a, b) -> a));
    }

    private GenericRecord toRecord(DatasetItemDO item, String storageUri, String clipPath) {
        GenericRecord record = new GenericData.Record(ITEM_SCHEMA);
        record.put("item_id", item.getId());
        record.put("item_type", item.getItemType() == null ? "" : item.getItemType());
        record.put("item_ref_id", item.getItemRefId());
        record.put("item_no", item.getItemNo() == null ? "" : item.getItemNo());
        record.put("item_checksum", item.getItemChecksum());
        record.put("status", item.getStatus() == null ? "" : item.getStatus());
        record.put("storage_uri", storageUri == null ? "" : storageUri);
        record.put("item_path", clipPath == null ? "" : clipPath);
        record.put("payload", item.getPayload());
        record.put("created_at_ms", toEpochMilli(item.getCreateTime()));
        record.put("created_at", formatTs(item.getCreateTime()));
        record.put("updated_at_ms", toEpochMilli(item.getUpdateTime()));
        record.put("updated_at", formatTs(item.getUpdateTime()));
        return record;
    }

    private static Long toEpochMilli(LocalDateTime ts) {
        return ts == null ? null : ts.atZone(ZoneId.systemDefault()).toInstant().toEpochMilli();
    }

    private static String formatTs(LocalDateTime ts) {
        return ts == null ? null : ts.format(DISPLAY_TS_FORMATTER);
    }

    // ==================== statistics.json ====================

    private String buildStatisticsJson(DatasetDO dataset, DatasetVersionDO version, int itemCount,
                                       long totalSizeBytes, long frameCount, Map<String, Long> statusBreakdown) {
        Map<String, Object> stats = new LinkedHashMap<>();
        stats.put("dataset_no", dataset.getDatasetNo());
        stats.put("version_no", version.getVersionNo());
        stats.put("item_count", itemCount);
        stats.put("total_size_bytes", totalSizeBytes);
        stats.put("frame_count", frameCount);
        LocalDateTime generatedAt = LocalDateTime.now();
        stats.put("generated_at_ms", toEpochMilli(generatedAt));
        stats.put("generated_at", generatedAt.format(DISPLAY_TS_FORMATTER));
        stats.put("status_breakdown", statusBreakdown);
        try {
            return objectMapper.writeValueAsString(stats);
        } catch (Exception e) {
            throw new IllegalStateException("序列化 statistics.json 失败", e);
        }
    }

    // ==================== manifest.json ====================

    private String buildManifestJson(DatasetDO dataset, DatasetVersionDO version, int itemCount,
                                     String itemsChecksum, String status) {
        try {
            ObjectNode root = objectMapper.createObjectNode();
            root.put("schema_version", SCHEMA_VERSION);
            root.put("dataset_no", dataset.getDatasetNo());
            root.put("name", dataset.getName());
            root.put("version_no", version.getVersionNo());
            root.put("status", status);
            if (version.getCreateTime() != null) {
                root.put("created_at_ms", toEpochMilli(version.getCreateTime()));
                root.put("created_at", version.getCreateTime().format(DISPLAY_TS_FORMATTER));
            }
            root.put("dataset_type", dataset.getDatasetType());
            root.put("usage_type", dataset.getUsageType());
            if (dataset.getTaskType() != null) {
                root.put("task_type", dataset.getTaskType());
            }
            root.put("item_count", itemCount);
            // 发布时间即冻结时间（casFreeze 中 release_time = freeze_time），由调用方在发布前写入 version 内存对象，
            // 保证 manifest 与 DB release_time 一致；兜底为空时取当前时间
            LocalDateTime releaseTime = version.getReleaseTime() != null
                    ? version.getReleaseTime() : LocalDateTime.now();
            root.put("released_at_ms", toEpochMilli(releaseTime));
            root.put("released_at", releaseTime.format(DISPLAY_TS_FORMATTER));
            root.put("items_file", ITEMS_FILE_NAME);

            ObjectNode checksumNode = root.putObject("items_checksum");
            checksumNode.put("algorithm", CHECKSUM_ALGORITHM);
            checksumNode.put("value", itemsChecksum);

            root.put("statistics_file", STATISTICS_FILE_NAME);
            return objectMapper.writeValueAsString(root);
        } catch (Exception e) {
            throw new IllegalStateException("序列化 manifest.json 失败", e);
        }
    }

    // ==================== 摘要与本地文件输出 ====================

    private static void awaitAll(CompletableFuture<?>... futures) {
        CompletionException first = null;
        for (CompletableFuture<?> future : futures) {
            try {
                future.join();
            } catch (CompletionException e) {
                if (first == null) {
                    first = e;
                } else {
                    first.addSuppressed(e.getCause() != null ? e.getCause() : e);
                }
            }
        }
        if (first != null) {
            throw new IllegalStateException("数据集资产并行上传失败",
                    first.getCause() != null ? first.getCause() : first);
        }
    }

    private static String sha256Hex(String content) {
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            byte[] bytes = content.getBytes(StandardCharsets.UTF_8);
            return HexFormat.of().formatHex(digest.digest(bytes));
        } catch (Exception e) {
            throw new IllegalStateException("SHA-256 计算失败", e);
        }
    }

    private static String sha256Hex(File file) {
        try (InputStream in = new FileInputStream(file)) {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) > 0) {
                digest.update(buf, 0, n);
            }
            return HexFormat.of().formatHex(digest.digest());
        } catch (Exception e) {
            throw new IllegalStateException("SHA-256 计算失败", e);
        }
    }

    /**
     * 基于本地临时文件的 Parquet OutputFile：边写边落盘，内存占用与版本大小无关。
     */
    private static class TempFileOutputFile implements OutputFile {
        private final File file;

        TempFileOutputFile(File file) {
            this.file = file;
        }

        @Override
        public PositionOutputStream create(long blockSizeHint) {
            return stream();
        }

        @Override
        public PositionOutputStream createOrOverwrite(long blockSizeHint) {
            return stream();
        }

        private PositionOutputStream stream() {
            try {
                FileOutputStream out = new FileOutputStream(file);
                return new PositionOutputStream() {
                    @Override public long getPos() throws IOException { return out.getChannel().position(); }
                    @Override public void write(int b) throws IOException { out.write(b); }
                    @Override public void write(byte[] b, int off, int len) throws IOException { out.write(b, off, len); }
                    @Override public void flush() throws IOException { out.flush(); }
                    @Override public void close() throws IOException { out.close(); }
                };
            } catch (IOException e) {
                throw new IllegalStateException("打开临时文件失败: " + file.getAbsolutePath(), e);
            }
        }

        @Override public boolean supportsBlockSize() { return true; }
        @Override public long defaultBlockSize() { return 4 * 1024L * 1024L; }
    }
}

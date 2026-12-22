package com.deepway.adc.data.management.service.dataset.support;

import com.deepway.adc.data.management.dal.dataobject.dataset.DatasetDO;
import com.deepway.adc.data.management.dal.dataobject.dataset.DatasetVersionDO;

/**
 * 数据集资产文件写入器
 * <p>
 * 冻结版本时生成 manifest.json / items.parquet / statistics.json 并上传到资产桶。
 * 实现内部按批次从数据库加载条目，避免一次性把大版本全部加载到内存。
 */
public interface DatasetAssetWriter {

    /**
     * 写入资产文件（内部按批次遍历版本下条目）
     *
     * @param dataset 数据集
     * @param version 版本
     * @return 写入结果（包含 manifestUri / manifestChecksum / 统计 JSON）
     */
    WriteResult write(DatasetDO dataset, DatasetVersionDO version);

    /**
     * 重写 manifest.json 的版本状态（版本废弃时调用）：读回 BOS 上现有 manifest、
     * 更新 status 字段为 version.getStatus() 后写回原 key，其余字段保持不变
     *
     * @return 重写后 manifest 内容的 sha256 checksum；manifest 不存在时返回 null（跳过更新）
     */
    String updateManifestStatus(DatasetDO dataset, DatasetVersionDO version);

    /**
     * 写入结果
     */
    class WriteResult {
        private final String manifestUri;
        private final String manifestChecksum;
        private final String statisticsJson;
        private final int itemCount;
        private final long totalSizeBytes;

        public WriteResult(String manifestUri, String manifestChecksum, String statisticsJson,
                           int itemCount, long totalSizeBytes) {
            this.manifestUri = manifestUri;
            this.manifestChecksum = manifestChecksum;
            this.statisticsJson = statisticsJson;
            this.itemCount = itemCount;
            this.totalSizeBytes = totalSizeBytes;
        }

        public String getManifestUri() { return manifestUri; }
        public String getManifestChecksum() { return manifestChecksum; }
        public String getStatisticsJson() { return statisticsJson; }
        public int getItemCount() { return itemCount; }
        public long getTotalSizeBytes() { return totalSizeBytes; }
    }
}

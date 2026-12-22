package com.deepway.adc.data.management.service.viz.source;

/**
 * Topic parquet 文件的 BOS 物理位置（纯寻址结果，不含字节）
 *
 * <p>供「预签名直连」使用：浏览器拿到 (bucket, parquetKey, size) 后
 * 对预签名 URL 整文件下载，Java 不经手字节流。</p>
 *
 * @param bucket     BOS 桶名
 * @param parquetKey data.parquet 完整对象 key（含标准化版本与 topic 路径）
 * @param size       文件字节数（HEAD 获取）
 */
public record TopicLocation(String bucket, String parquetKey, long size) {
}

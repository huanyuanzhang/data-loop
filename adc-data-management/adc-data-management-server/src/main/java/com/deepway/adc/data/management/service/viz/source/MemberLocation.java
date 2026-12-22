package com.deepway.adc.data.management.service.viz.source;

/**
 * TAR 成员的 BOS 物理位置（纯寻址结果，不含字节）
 *
 * <p>供「预签名直连」使用：浏览器拿到 (bucket, tarKey, start, size) 后
 * 直接对 BOS 发 Range GET，Java 不再经手字节流。</p>
 *
 * @param bucket BOS 桶名
 * @param tarKey tar 包完整对象 key（已按 viewer/标准化路径路由）
 * @param start  成员字节起始偏移（含）
 * @param size   成员字节长度
 */
public record MemberLocation(String bucket, String tarKey, long start, long size) {
}

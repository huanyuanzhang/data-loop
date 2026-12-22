package com.deepway.adc.data.management.controller.admin.viz.vo;

import java.util.List;

/**
 * Topic parquet 预签名结果（POST /clips/sign-topics 返回）
 *
 * <p>供「浏览器直连 BOS」使用：每项对应一路 topic 的 data.parquet 整文件
 * 预签名 URL，浏览器整文件下载后本地解析帧对齐，Java 不经手字节流。
 */
public record SignedTopicsVO(
        /** 签名有效期（秒） */
        long expireSeconds,
        /** 每路 topic 的签名结果，与请求 topicPaths 同序；对象不存在的项为 null */
        List<SignedTopicItemVO> topics) {

    /** 单路 topic 的预签名定位 */
    public record SignedTopicItemVO(
            /** topic 通道路径（如 perception/em/lanes） */
            String topicPath,
            /** 预签名下载 URL（默认有效期见 BosProperties） */
            String signedUrl,
            /** parquet 文件字节数（HEAD 获取，供前端免 HEAD 预估内存） */
            long size) {
    }
}

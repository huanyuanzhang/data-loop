package com.deepway.adc.data.management.controller.admin.viz.vo;

/**
 * 物理文件预签名结果（POST /clips/sign-file 返回）
 *
 * <p>供「浏览器直连 BOS」使用：如主画面视频 viewer/camera_video/&lt;cam&gt;/video.mp4，
 * 浏览器拿预签名 URL 直接交给 &lt;video src&gt;，BOS 原生 Range 支持边下边播与快速 seek，
 * Java 不经手字节流。
 */
public record SignedFileVO(
        /** 签名有效期（秒） */
        long expireSeconds,
        /** 预签名下载 URL（默认有效期见 BosProperties） */
        String url) {
}
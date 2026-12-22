package com.deepway.adc.data.management.controller.admin.viz.vo;

import java.util.List;

/**
 * label 成员批量预签名结果（POST /label/sign-members 返回）
 *
 * <p>供「浏览器直连 BOS」使用：纯签名计算，不经手字节流。
 * label 成员为独立对象（非 tar 内偏移），浏览器拿签名 URL 整对象 GET 直连拉取。
 */
public record SignedLabelMembersVO(
        /** 签名有效期（秒） */
        long expireSeconds,
        /** 每个请求路径的签名结果，与请求 paths 同序；失败 / 越权白名单的项为 null */
        List<String> signedUrls) {
}

package com.deepway.adc.data.management.controller.admin.viz.vo;

import java.util.List;

/**
 * 批量成员预签名结果（POST /clips/sign-members 返回）
 *
 * <p>供「浏览器直连 BOS」使用：每项对应一个请求 ref 的预签名 URL + 字节区间，
 * 浏览器按 Range GET 直连拉取，Java 不经手字节流。
 * 同一 tar 的多个成员共享相同签名（预签名不覆盖 Range 头，可复用）。
 */
public record SignedMembersVO(
        /** 签名有效期（秒） */
        long expireSeconds,
        /** 每个请求引用的签名结果，与请求 refs 同序；帧不存在或本地源的项为 null */
        List<SignedMemberItemVO> members) {

    /** 单个成员的预签名定位 */
    public record SignedMemberItemVO(
            /** tar 完整对象 key（同 tar 的多项相同，前端按此键缓存签名） */
            String tarKey,
            /** 预签名下载 URL（60 分钟级有效期） */
            String signedUrl,
            /** 成员字节起始偏移（含） */
            long start,
            /** 成员字节结束偏移（含，= start + size - 1），直接用于 Range: bytes=start-end */
            long end) {
    }
}

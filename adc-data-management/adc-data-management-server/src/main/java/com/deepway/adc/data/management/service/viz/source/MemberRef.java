package com.deepway.adc.data.management.service.viz.source;

/**
 * 批量成员引用（tar + frame 两段，与前端 member 句柄拆分结果一致）
 */
public record MemberRef(String tar, String frame) {
}

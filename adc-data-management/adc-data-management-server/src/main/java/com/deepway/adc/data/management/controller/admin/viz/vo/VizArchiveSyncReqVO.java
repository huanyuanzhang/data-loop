package com.deepway.adc.data.management.controller.admin.viz.vo;

import java.util.List;

/**
 * GT 归档目录同步请求（按期望集清理孤儿对象）
 *
 * @param clipRoot     clip 根路径（bos:/bucket/clips/.../clip_xxx）
 * @param prefix       相对 clipRoot 的归档前缀（如 gt/fz_quick_label/v1/）
 * @param expectedKeys 期望保留的对象 key（相对 clipRoot；其余现有文件视为孤儿批量删除）
 */
public record VizArchiveSyncReqVO(
        String clipRoot,
        String prefix,
        List<String> expectedKeys) {
}

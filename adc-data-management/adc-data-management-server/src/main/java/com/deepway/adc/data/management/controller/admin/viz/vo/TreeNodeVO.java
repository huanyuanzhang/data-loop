package com.deepway.adc.data.management.controller.admin.viz.vo;

import java.util.List;

/**
 * 物理文件树节点（与 Node 版 TreeNode 结构对齐）
 */
public record TreeNodeVO(
        String name,
        String path,
        String type,
        Long size,
        List<TreeNodeVO> children) {

    public static TreeNodeVO dir(String name, String path, List<TreeNodeVO> children) {
        return new TreeNodeVO(name, path, "dir", null, children);
    }

    public static TreeNodeVO file(String name, String path, long size) {
        return new TreeNodeVO(name, path, "file", size, null);
    }
}

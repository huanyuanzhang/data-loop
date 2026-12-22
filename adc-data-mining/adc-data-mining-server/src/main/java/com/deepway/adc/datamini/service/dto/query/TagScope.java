package com.deepway.adc.datamini.service.dto.query;

/**
 * 标签使用范围 — 由 ETL 派生的标签实体范围表（v_tag_code_entity_type）按
 * clip(ego) &gt; target &gt; frame 优先次序判定后给出，三值
 * <p>
 * 内部路由概念，不对外暴露（放在 tagging 包而非 controller/admin/enums）。
 * 对应列渲染：
 * <ul>
 *   <li>EGO → clip 表 {@code scene_tags['code']}</li>
 *   <li>TARGET → clip 表 {@code extra_tags['code']}</li>
 *   <li>FRAME → frame 表 {@code tags['code']}（clip 表禁止出现，见设计文档 2.1 / 2.3）</li>
 * </ul>
 */
public enum TagScope {
    // clip 表 scene_tags['code']
    EGO,
    // clip 表 extra_tags['code']
    TARGET,
    // frame 表 tags['code']
    FRAME
}

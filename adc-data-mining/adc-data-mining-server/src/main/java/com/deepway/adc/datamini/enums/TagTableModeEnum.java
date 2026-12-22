package com.deepway.adc.datamini.enums;

/**
 * 标签检索物理表模式（配置项 dataclip.query.sources.tagging.table-mode）
 */
public enum TagTableModeEnum {
    /**
     * v_tag_result_frame：scene_tags / extra_tags / frame_tags 三列按范围分开存储
     */
    FRAME,

    /**
     * v_tag_result_retrieval：单列 tags（tag_code -&gt; 去重值数组）承载当前帧全部标签，按 clip_start_date 过滤采集时间
     */
    COMBINE
}

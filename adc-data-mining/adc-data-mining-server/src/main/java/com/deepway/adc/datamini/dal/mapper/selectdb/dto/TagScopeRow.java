package com.deepway.adc.datamini.dal.mapper.selectdb.dto;

/**
 * 标签实体范围表行 — 不可变（v_tag_code_entity_type，由 ETL 自动派生）
 * <p>
 * 一个标签可能同时命中多个范围（如 is_clip 与 is_clip_target 同时为 1），
 * 查询时实际使用的范围由 TagScopeRegistry 按 clip(ego) > target > frame
 * 优先次序判定，此处仅承载原始标志位。
 *
 * @param tagCode        标签编码
 * @param isClip         标签是否属于 clip 表（即 ego 自车行）
 * @param isFrame        标签是否属于 frame 表
 * @param isClipTarget   标签在 clip 表中是否属于 target 行
 * @param isFrameTarget  标签在 frame 表中是否属于 target 行
 */
public record TagScopeRow(String tagCode, boolean isClip, boolean isFrame,
                          boolean isClipTarget, boolean isFrameTarget) {
}

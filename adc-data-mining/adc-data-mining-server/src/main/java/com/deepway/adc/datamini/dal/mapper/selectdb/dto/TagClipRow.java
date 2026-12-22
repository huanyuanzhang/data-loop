package com.deepway.adc.datamini.dal.mapper.selectdb.dto;

import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

/**
 * Tag 搜索出参 — clip 级结果行（clip/frame 已合并查询）
 * <p>
 * 对应 v_tag_clip_detail 视图的 SELECT 列。
 * 用于 tagSearchClipUnified 检索。
 * <p>
 * 由 MyBatis 自动映射填充，允许部分字段为空，故使用可变 class 而非 record。
 */
@Data
@NoArgsConstructor
@AllArgsConstructor
public class TagClipRow {
    /** clip ID */
    private String clipId;
    /** 车辆 VIN */
    private String entityVin;
    /** 目标 ID */
    private String targetId;
    /** 目标名称 */
    private String targetName;
    /** VARIANT 标签 JSON 字符串 */
    private String tags;
    /** 扩展属性 */
    private String extProps;
    /** 更新时间 */
    private String updatedAt;
}
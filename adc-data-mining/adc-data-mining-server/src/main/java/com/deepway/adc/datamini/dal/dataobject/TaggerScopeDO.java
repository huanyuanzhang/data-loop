package com.deepway.adc.datamini.dal.dataobject;

import lombok.Data;

import java.time.LocalDateTime;

/**
 * Tagger 适用范围数据对象（PostgreSQL tagger_scope，设计文档 §4.2）
 */
@Data
public class TaggerScopeDO {

    /** 通配来源类型：适用全部 source_type（含未来新增），新增来源类型零配置自动覆盖 */
    public static final String SOURCE_TYPE_ALL = "ALL";

    /** 自增主键 */
    private Long id;

    /** 归属 tagger */
    private Long taggerId;

    /** 适用来源类型 */
    private String sourceType;

    /** 是否启用 */
    private Boolean enabled;

    /** 生效时间窗起（NULL = 不限）：界定"管哪段时间产生的 clip" */
    private LocalDateTime effectiveFrom;

    /** 生效时间窗止（NULL = 不限） */
    private LocalDateTime effectiveTo;

    private LocalDateTime createdAt;

    private LocalDateTime updatedAt;
}

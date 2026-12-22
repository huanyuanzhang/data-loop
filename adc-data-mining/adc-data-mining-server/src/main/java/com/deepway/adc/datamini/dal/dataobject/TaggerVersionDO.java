package com.deepway.adc.datamini.dal.dataobject;

import lombok.Data;

import java.time.LocalDateTime;

/**
 * Tagger 版本表数据对象（PostgreSQL tagger_version，设计文档 §4.2）
 */
@Data
public class TaggerVersionDO {

    /** 自增主键 */
    private Long id;

    /** 归属 tagger */
    private Long taggerId;

    /** 版本号（如 v1.4）；发起时作为声明版本携带（§6 防线①②） */
    private String version;

    /** 状态：ACTIVE / DEPRECATED（登记默认 DEPRECATED，同一 tagger 至多一个 ACTIVE） */
    private String status;

    /** 变更说明（人工填，用于追溯） */
    private String releaseNote;

    /** 激活时间 */
    private LocalDateTime activatedAt;

    /** 激活人 */
    private String activatedBy;

    private LocalDateTime createdAt;

    private LocalDateTime updatedAt;
}

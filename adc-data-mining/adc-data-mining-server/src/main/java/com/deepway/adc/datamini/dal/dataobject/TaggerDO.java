package com.deepway.adc.datamini.dal.dataobject;

import lombok.Data;

import java.time.LocalDateTime;

/**
 * Tagger 注册表数据对象（PostgreSQL tagger，设计文档 §4.2）
 */
@Data
public class TaggerDO {

    /** 自增主键 */
    private Long id;

    /** 业务唯一码（如 weather） */
    private String taggerCode;

    /** 显示名 */
    private String taggerName;

    /** 状态：ONLINE / OFFLINE（初始 OFFLINE） */
    private String status;

    /** 当前生效版本 ID（指向 tagger_version.id） */
    private Long versionId;

    /** 当前生效版本号（冗余字段，避免额外查询） */
    private String versionNo;

    /** 宿主流水线（平台权威，本系统只登记）；NULL=未绑定，未绑定不可上线（§6） */
    private String pipelineId;

    /** 责任人 */
    private String owner;

    /** 说明 */
    private String description;

    private String createdBy;

    private String updatedBy;

    private LocalDateTime createdAt;

    private LocalDateTime updatedAt;
}

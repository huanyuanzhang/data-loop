package com.deepway.adc.datamini.dal.dataobject;

import lombok.Data;

import java.time.LocalDateTime;

/**
 * 快捷查询条件数据对象（PostgreSQL mining_quick_condition）
 */
@Data
public class QuickConditionDO {

    /** 自增主键 */
    private Long id;

    /** 查询名称 */
    private String name;

    /** 条件快照 JSON 文本（collectTime/metadataFilter/tagFilter，与正式查询条件同构） */
    private String conditionSnapshot;

    /** 可见范围：USER 仅自己可见 / SHARED 所有人可见 */
    private String visibility;

    /** 创建人用户 ID（登录态） */
    private Long userId;

    /** 最近更新操作人用户 ID（创建时=创建人，删除时=操作人） */
    private Long updaterUserId;

    private LocalDateTime createTime;

    private LocalDateTime updateTime;

    /** 删除状态：0 未删除 / 1 已删除（软删除） */
    private Integer deleted;
}
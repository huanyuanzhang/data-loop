package com.deepway.adc.datamini.dal.dataobject;

import lombok.Data;

import java.time.LocalDateTime;

/**
 * Tagger 标签关联数据对象（PostgreSQL tagger_tag）：
 * 一行 = tagger 产出的一个标签值（tagger_code + tag_code + tag_value）。
 * <p>
 * 由 /taggerTag 保存接口与 /tagger 登记接口写入，写入前按发布标签树校验标签编码与标签值；
 * 删除一律走 deleted 逻辑删除，同一唯一键的历史行由保存时复活复用。
 */
@Data
public class TaggerTagDO {

    /** 自增主键 */
    private Long id;

    /** 归属 tagger 编码（关联键；线上表无 tagger_id 列） */
    private String taggerCode;

    /** 标签编码 */
    private String tagCode;

    /** 标签值；NUMBER / STRING 类为空串哨兵，计算口径记在 remark */
    private String tagValue;

    /** 值类型，取自发布标签定义 value_type：ENUM / NUMBER / STRING */
    private String tagValueType;

    /** 说明：值口径、单位或算法窗口 */
    private String remark;

    /** 逻辑删除：0 未删除，1 已删除 */
    private Integer deleted;

    private LocalDateTime createTime;

    private LocalDateTime updateTime;
}

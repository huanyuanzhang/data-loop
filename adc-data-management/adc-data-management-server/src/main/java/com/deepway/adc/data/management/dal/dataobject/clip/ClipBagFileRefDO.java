package com.deepway.adc.data.management.dal.dataobject.clip;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.KeySequence;
import com.baomidou.mybatisplus.annotation.TableField;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;

import java.time.LocalDateTime;

/**
 * Clip 与 Bag 文件关联关系 DO
 */
@TableName(value = "dm_clip_bag_file_ref", autoResultMap = true)
@KeySequence("dm_clip_bag_file_ref_seq")
@Data
public class ClipBagFileRefDO {

    @TableId(type = IdType.AUTO)
    private Long id;

    /**
     * 关联 clip.id
     */
    private Long clipId;

    /**
     * 关联 bag_file.id
     */
    private Long bagFileId;

    /**
     * 在该文件中的起始时间戳（ns）
     */
    private Long startNs;

    /**
     * 在该文件中的结束时间戳（ns）
     */
    private Long endNs;

    private LocalDateTime createTime;

    /**
     * 分片序号（0-based），来自 dm_bag_file.seq_index，非持久化字段
     */
    @TableField(exist = false)
    private Integer seqIndex;

    /**
     * Bag 文件路径（BOS URI），来自 dm_bag_file.file_uri，非持久化字段
     */
    @TableField(exist = false)
    private String fileUri;

}

package com.deepway.adc.datamini.dal.dataobject;

import lombok.Data;

import java.time.LocalDateTime;

/**
 * 挖掘任务结果数据对象（PostgreSQL dm_mining_task_result，设计文档 3.3）
 * <p>
 * 只存 clip_no 快照（历史命中语义，H22），JOIN dm_clip 回显时须左连接处理缺失行。
 */
@Data
public class MiningTaskResultDO {

    /** 自增主键 */
    private Long id;

    /** 任务 id */
    private Long taskId;

    /** 轮次即版本（首次命中轮次，C6） */
    private Integer roundNo;

    /** 命中 Clip 的 dm_clip.clip_no（⚠️ 不是 dm_clip.id，H2） */
    private String clipNo;

    private LocalDateTime createTime;
}

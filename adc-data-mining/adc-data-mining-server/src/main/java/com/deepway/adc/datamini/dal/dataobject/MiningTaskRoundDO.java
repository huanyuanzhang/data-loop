package com.deepway.adc.datamini.dal.dataobject;

import lombok.Data;

import java.time.LocalDateTime;

/**
 * 挖掘任务轮次数据对象（PostgreSQL dm_mining_task_round，设计文档 3.2）
 * <p>
 * 轮次统计的权威源；任务表汇总字段只是它的冷存快照。页级原子累加 + 心跳都落本表。
 */
@Data
public class MiningTaskRoundDO {

    /** 自增主键 */
    private Long id;

    /** 任务 id */
    private Long taskId;

    /** 轮次（即版本号） */
    private Integer roundNo;

    /** RUNNING / SUCCESS / FAILED */
    private String status;

    /** 本轮查询命中总数（含去重跳过，页级累加） */
    private Long hitCount;

    /** 本轮新增数（INSERT 影响行数累加） */
    private Long incrementCount;

    /** 已处理页数（对报 max-pages） */
    private Integer pageCount;

    /** 本轮最近游标（断点/排查，并用于游标未推进检测） */
    private String lastCursor;

    /** 本轮增量预览 JSON 文本（前 N 条 clipNo，C8） */
    private String incrementPreview;

    /** 页级心跳（看护机制依据，C11） */
    private LocalDateTime heartbeatTime;

    /** 轮次开始（派发时插入本行） */
    private LocalDateTime startTime;

    /** 轮次结束（收尾时写） */
    private LocalDateTime endTime;

    private String errorMsg;
}

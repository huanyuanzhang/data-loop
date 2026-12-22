package com.deepway.adc.datamini.dal.dataobject;

import lombok.Data;

import java.time.LocalDateTime;

/**
 * 补扫分段数据对象（PostgreSQL tagger_backfill_segment，设计文档 §4.5，D-04）
 * <p>
 * 一行 = 补扫任务（BACKFILL / RETAG / RETRY 作业行）的一个数据分段，段间串行续跑；
 * 扫描键取真实稳定序（稳定 ID 或已发布导入批次 / 冻结清单序号），游标只表示扫描位置，
 * 不用 cursor − seq_from 差值充当扫描条数或进度（D-04）。
 */
@Data
public class TaggerBackfillSegmentDO {

    /** 自增主键 */
    private Long id;

    /** 归属 tagger_tagging_task 作业行 ID */
    private Long taskId;

    /** 段序号（段间串行续跑） */
    private Integer segmentNo;

    /** 段负责的稳定扫描键区间起点（含）；初始游标应置为 seq_from − 1，配合扫描条件 id > cursor 开区间使首扫从 seq_from 起 */
    private Long seqFrom;

    /** 段负责的稳定扫描键区间终点（含） */
    private Long seqTo;

    /** 段内游标断点（每页推进持久化，§7.2）；只表示扫描位置 */
    private Long cursor;

    /** 分段状态：PENDING / RUNNING / DONE / FAILED（FAILED 非终态，恢复从 cursor 续跑，§4.5） */
    private String status;

    private LocalDateTime createdAt;

    private LocalDateTime updatedAt;
}

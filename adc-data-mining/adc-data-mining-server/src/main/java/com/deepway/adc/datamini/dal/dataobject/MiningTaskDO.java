package com.deepway.adc.datamini.dal.dataobject;

import lombok.Data;

import java.time.LocalDateTime;

/**
 * 挖掘任务数据对象（PostgreSQL dm_mining_task，设计文档 3.1）
 */
@Data
public class MiningTaskDO {

    /** 自增主键 */
    private Long id;

    /** 任务编号（C2 规则生成：MT + 日期 + 序列，唯一索引兜底） */
    private String taskNo;

    /** 任务名称 */
    private String taskName;

    /** 备注 */
    private String remark;

    /** 条件快照 JSON 文本（C3：collectTime/metadataFilter/tagFilter，不含 page/sort） */
    private String conditionSnapshot;

    /** 是否每日自动续跑（相对时间任务创建时置 TRUE，H18；每日 02:00 续跑扫描直接按此列筛） */
    private Boolean dailyRerun;

    /** 运行状态：PENDING / RUNNING / SUCCESS / FAILED（C1） */
    private String status;

    /** 创建人用户 ID（C12：登录用户 ID，兜底取配置固定值） */
    private String creatorUserId;

    /** 创建人昵称（C12：一期服务端写死固定值，Q3） */
    private String creator;

    /** 总命中数量（各轮次增量累计，C10；口径见 H7） */
    private Long totalHitCount;

    /** 当前轮次（创建时置 1，重跑 +1；兼作乐观版本号） */
    private Integer totalRounds;

    /** 最新轮次增量计数（列表接口避免 N+1 而冷存） */
    private Long latestIncrementCount;

    /** 派发失败计数（C11；派发成功/重跑时必须清零） */
    private Integer dispatchFailCount;

    /** 最近错误信息 */
    private String lastError;

    private LocalDateTime createTime;

    private LocalDateTime updateTime;
}

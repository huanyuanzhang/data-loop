package com.deepway.adc.datamini.enums;

/**
 * 任务状态机（设计文档 §4.5，全行型统一一套；D-05 已确认五态，删除 CANCELLED）。
 * <p>
 * REALTIME 实例行使用子集：READY（攒批中）→ RUNNING → COMPLETED / COMPLETED_WITH_ERRORS；
 * CREATED / PAUSED / CLOSED 仅作业行适用。
 * <p>
 * 终态 COMPLETED / COMPLETED_WITH_ERRORS / CLOSED 均不可逆；CLOSED 仅由 PAUSED 进入（D-05）。
 * 停止发起由 PAUSED 承担、不再执行由 CLOSED 承担，已删除 CANCELLED 概念。
 */
public enum TaggerTaskStatusEnum {
    /** 已建行，初始化中（仅作业行）：按导入摘要 / 缺口计数异步预估规模，完成转 READY */
    CREATED,
    /** REALTIME：攒批中，开放归入；作业行：就绪待启动 */
    READY,
    /** REALTIME：已关窗按 pipeline 分组发起；作业行：固定输入范围 + 游标扫描 + 统一入口限速单次发起 */
    RUNNING,
    /** 人工暂停（仅作业行，非终态）：只停止本系统新发起、保留归属与游标，可人工恢复为 RUNNING */
    PAUSED,
    /** 扫描到清单末尾 且 无在途 run 且 名下所有项均达成（不可逆终态） */
    COMPLETED,
    /** 扫描到清单末尾 且 无在途 run 但存在失败项（真实执行失败、超时、版本落后等，不可逆终态） */
    COMPLETED_WITH_ERRORS,
    /** 人工结束（仅作业行，不可逆终态）：PAUSED 任务确认不再执行时人工切入，结束前释放非在途未达成项 */
    CLOSED
}

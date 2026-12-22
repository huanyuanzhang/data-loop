package com.deepway.adc.datamini.enums;

/**
 * 发起批次阶段状态（tagger_dispatch_batch.dispatch_state）
 * <p>
 * 描述一次发起动作在本地与平台之间的交互进展，与 {@link TaggerDispatchBatchStatusEnum}（批次业务状态）正交。
 */
public enum TaggerDispatchStateEnum {

    /** 批次已构建，尚未发起平台调用 */
    PREPARED,

    /** 已取得发送权，正在调用平台 */
    SENDING,

    /** 平台已受理（run 已登记） */
    ACCEPTED,

    /** 多流水线分组部分发起成功（批次已有部分 run 在途，失败组缺口不在此处置） */
    PARTIAL,

    /** 发起异常巡检已认领，正在收尾 */
    RECOVERING,

    /** 发起失败终态（平台明确拒绝或本地收尾） */
    FAILED,

    /** 平台响应未知（网络异常 / 受理状态不明），等待巡检判定 */
    UNKNOWN
}

package com.deepway.adc.datamini.dal.dataobject;

import lombok.Data;

/**
 * Clip 对齐帧数据对象（PostgreSQL {@code dm_clip_frame}）
 * <p>
 * 只承载标签汇总链路需要的两列。{@code frameIds} 是 jsonb 数组的文本形态，元素为纳秒时间戳字符串
 * （形如 {@code ["1789450034487306000","1789450034587306000"]}），排序去重与帧号编排在应用侧完成
 * （见 {@code ClipTagSummaryServiceImpl}）。
 */
@Data
public class ClipFrameDO {

    /** 业务编号（{@code dm_clip_frame.clip_no}，与数仓各表的 clip_id 同值，无需 ID 转换） */
    private String clipNo;

    /** 对齐帧纳秒时间戳数组（jsonb 文本） */
    private String frameIds;
}

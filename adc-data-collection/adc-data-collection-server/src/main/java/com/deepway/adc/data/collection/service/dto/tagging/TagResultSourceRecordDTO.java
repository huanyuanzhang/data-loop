package com.deepway.adc.data.collection.service.dto.tagging;

import lombok.Data;

import java.io.Serializable;

/**
 * 写入 infra_tag_result.source_ext 的单条贡献记录（技术方案 3.3）。
 *
 * <p>一个结果行（合并后的覆盖段）可能由多条打标记录拼接而成，本结构逐条留痕，
 * 供追溯「这段时间到底是哪几条人工记录凑出来的」。</p>
 */
@Data
public class TagResultSourceRecordDTO implements Serializable {

    /** 贡献记录ID，即 dc_tag_record.id。 */
    private Long recordId;
    /** 该记录与 CLIP 的重叠毫秒数。 */
    private Long overlapMs;
    /** 记录本身的开始毫秒（绝对时间戳）。 */
    private Long startTime;
    /** 记录本身的结束毫秒（绝对时间戳，左闭右开）。 */
    private Long endTime;
    /** 记录与 CLIP 交集的开始毫秒。 */
    private Long overlapStartTime;
    /** 记录与 CLIP 交集的结束毫秒（左闭右开）。 */
    private Long overlapEndTime;
}

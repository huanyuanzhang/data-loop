package com.deepway.adc.datamini.service.dto.tagger;

import lombok.Data;

/**
 * 条件导入批次内单个 (tagger, targetVersion) 的新插入缺口跨度（BO）。
 * <p>
 * 仅统计 insertIgnore 成功行（UK 冲突行不计）；gap id 为 bigserial 单调递增≈生成时间，
 * [minId, maxId] 即"本批缺口生成时间窗"的 id 区间表达，供补扫扇出冻结分段（D-04）。
 */
@Data
public class TaggerGapSpanBO {

    private Long taggerId;

    private String targetVersion;

    /** 本批新插入缺口数 */
    private long count;

    /** 本批新插入缺口最小 gap id（含） */
    private long minId = Long.MAX_VALUE;

    /** 本批新插入缺口最大 gap id（含） */
    private long maxId = Long.MIN_VALUE;
}

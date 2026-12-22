package com.deepway.adc.datamini.dal.dataobject;

import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

/**
 * 数据集条目预热状态行（ads_dm_dataset_item 按 item_no 取 CLIP 条目预热状态）
 * <p>
 * 非单表 DO：仅透出回填所需的 item_no / preheat_status / gt_preheat_status 三列；
 * gtPreheatStatus 为 jsonb 原文 string，由调用方解析。
 */
@Data
@NoArgsConstructor
@AllArgsConstructor
public class DatasetPreheatStatusDO {

    /** 条目编号（clip_no） */
    private String itemNo;

    /** 预热状态 */
    private String preheatStatus;

    /** GT 预热状态（jsonb 原文 string） */
    private String gtPreheatStatus;
}

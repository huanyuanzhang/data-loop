package com.deepway.adc.datamini.repository.query.tag;

import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.List;

/**
 * dist-tag 数仓直查入参 — 不可变
 * <p>
 * 数仓在 v_tag_code_stat_clip_di 新增 entity_vin（车辆）/ clip_start_date（采集日期，yyyy-MM-dd）
 * 冗余维度列，快路径单表直查即可按 collectTime / vehicleIds / clipNo / clipNos 过滤，无需 join clip 表；
 * 与 {@link TagSearchQuery}（交集 clipIds 下推统计）互不影响。
 */
@Data
@NoArgsConstructor
@AllArgsConstructor
public class TagStatWarehouseQuery {

    /** clip_start_date 闭区间起（yyyy-MM-dd，由 collectTime.start 派生） */
    private String clipStartDateStart;
    /** clip_start_date 闭区间止（yyyy-MM-dd，由 collectTime.end 派生） */
    private String clipStartDateEnd;
    /** 车辆 ID 列表（entity_vin IN 过滤，可空） */
    private List<String> vehicleIds;
    /** Clip 编号过滤（clipNoExact 为 true 精确等值，否则 clip_id LIKE '%…%' 模糊匹配，可空） */
    private String clipNoFilter;
    /** clipNo 长度=60（完整 clip_id）→ true 精确等值；null/其他长度 → LIKE '%…%' */
    private Boolean clipNoExact;
    /** Clip 编号批量过滤（clip_id IN 精确匹配，可空；服务端已 trim/去空/去重） */
    private List<String> clipNos;
    /** tag_value（按标签值分布）/ tag_code（全标签分布） */
    private String groupBy;
    /** 最大桶数（SQL 端 ORDER BY clipCount DESC LIMIT 截断，单次查询无跨批失真） */
    private Integer limit;

}

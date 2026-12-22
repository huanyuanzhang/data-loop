package com.deepway.adc.datamini.dal.dataobject;

import lombok.Data;

/**
 * Tagger 标签聚合计数对象（PostgreSQL tagger_tag 分组结果，非表实体）
 * <p>
 * 一次 GROUP BY 取回每个 tagger_code 名下的标签行数，供列表页「标签个数」列与
 * 标签反查「命中几家」汇总使用，避免逐 tagger 查询造成 N+1。
 */
@Data
public class TaggerTagCountDO {

    /** 归属 tagger 编码 */
    private String taggerCode;

    /** 该 tagger 名下的标签行数（值粒度，已过滤逻辑删除） */
    private Integer tagCnt;
}

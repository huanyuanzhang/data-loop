package com.deepway.adc.datamini.dal.mapper.selectdb;

import com.deepway.adc.datamini.repository.query.tag.TagSearchQuery;
import com.deepway.adc.datamini.repository.query.tag.TagStatWarehouseQuery;
import com.deepway.adc.datamini.dal.dataobject.TagStatResponseDO;
import com.deepway.adc.datamini.dal.mapper.selectdb.dto.TagGroupRow;
import com.deepway.adc.datamini.dal.mapper.selectdb.dto.TagStatsRow;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import java.util.List;


@Mapper
public interface TagStatMapper {

    List<TagStatResponseDO> selectTagsByClipNos(@Param("clipNos") List<String> clipNos);

    /**
     * 标签汇总分组清单（GET /clips/tagSummary/byNo）：单 clip 按 (tag_code, tag_value, result_source)
     * 分组，附带 tag_name 与 value_type，行序稳定（tag_code、tag_value、result_source 依次升序）。
     * <p>
     * 数仓分组统计表是本接口「展示哪些行 + 行序」的唯一权威：明细有段但本清单无对应分组时丢弃该段。
     * <p>
     * ⚠️ 与 {@link #selectTagsByClipNos} 是两条独立链路，不要合并或改动后者——它在分布统计链路上
     * （{@code ClipDetailFetcher}），改了会波及 {@code /clips/query} 的 tagDetails。
     *
     * @param clipNo           Clip 业务编号
     * @param includedTagCodes 统计限定的叶子 tagCode（非空时 IN 过滤，质量标签汇总使用）
     * @param excludedTagCodes 统计排除目录展开的叶子 tagCode（非空时 NOT IN 过滤）
     * @return 分组清单行（数值型标签的多值行由应用侧按 value_type 折叠为一组）
     */
    List<TagGroupRow> selectTagGroupsByClipNo(@Param("clipNo") String clipNo,
                                              @Param("includedTagCodes") List<String> includedTagCodes,
                                              @Param("excludedTagCodes") List<String> excludedTagCodes);

    /**
     * 标签汇总分组清单批量版（GET /clips/tagSummary/batchByNo）：与 {@link #selectTagGroupsByClipNo}
     * 同源同口径，多带出 clip_id 并按 (clip_id, tag_code, tag_value, result_source) 分组与排序，
     * 供多个 clip 一次 IN 查询；行序在 Java 侧按 clipNo 分桶后沿用。
     *
     * @param clipNos          Clip 业务编号集合（调用方已去重，≤50 个）
     * @param includedTagCodes 统计限定的叶子 tagCode（非空时 IN 过滤）
     * @param excludedTagCodes 统计排除目录展开的叶子 tagCode（非空时 NOT IN 过滤）
     * @return 分组清单行（clipNo 列装 clip_id）
     */
    List<TagGroupRow> selectTagGroupsByClipNos(@Param("clipNos") List<String> clipNos,
                                               @Param("includedTagCodes") List<String> includedTagCodes,
                                               @Param("excludedTagCodes") List<String> excludedTagCodes);

    /**
     * 统计聚合（三种 group_by: tag_value / tag_code / tag_value_combo）
     * <p>
     * 基于 v_tag_code_stat_clip_di 表（无 dt 分区），供 {@link com.deepway.adc.datamini.service.DistributionService}
     * 分布统计使用。
     *
     * @param query            搜索参数（需设置 groupBy）
     * @param excludedTagCodes 统计排除目录展开的叶子 tagCode（非空时 NOT IN 过滤）
     * @return 统计结果行
     */
    List<TagStatsRow> tagSearchStats(@Param("query") TagSearchQuery query,
                                     @Param("excludedTagCodes") List<String> excludedTagCodes);

    /**
     * dist-tag 快路径数仓直查统计（v_tag_code_stat_clip_di 单表）
     * <p>
     * 数仓已冗余 entity_vin / clip_start_date（yyyy-MM-dd）维度列，按 collectTime 派生的日期
     * 闭区间 + vehicleIds（entity_vin IN）+ clipNo（clip_id LIKE）条件直查聚合，
     * 跳过 intersectClipIds 预过滤与分批下推。
     * <p>
     * 本语句带 SQL 端 LIMIT：excludedTagCodes 必须在 SQL 内过滤，Java 侧事后过滤会让
     * 被排除标签占用 top-N 名额。
     *
     * @param query            直查参数（需设置 groupBy 与 clip_start_date 闭区间）
     * @param excludedTagCodes 统计排除目录展开的叶子 tagCode（非空时 NOT IN 过滤）
     * @return 统计结果行（tag_code 分组时 tagName 为 null）
     */
    List<TagStatsRow> tagSearchStatsWarehouse(@Param("query") TagStatWarehouseQuery query,
                                              @Param("excludedTagCodes") List<String> excludedTagCodes);
}

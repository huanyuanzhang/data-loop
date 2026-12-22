package com.deepway.adc.datamini.dal.mapper.selectdb;

import com.deepway.adc.datamini.dal.mapper.selectdb.dto.ClipTagDateDO;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import java.util.List;

@Mapper
public interface ClipTagDateMapper {

    /**
     * Clip 标签生成日期汇总（标签汇总链路单 clip 的 create_time 分区窗口来源）：
     * {@code v_dwd_clip_tag_date} 单 clip 点查，返回 tag_date 原文——该 clip 被打标的日期汇总
     * （去重、逗号分隔、乱序，如 {@code 2026-09-01,2026-09-14}），无行返回 null。
     * <p>
     * clip_id 列装 clip_no（与 {@code v_tag_code_stat_clip_di} 同口径）；
     * 日期 → 月份窗口的收敛在 Java 侧（ClipTagSummaryServiceImpl）完成，SQL 不做日期运算。
     *
     * @param clipNo Clip 业务编号
     * @return tag_date 原文（yyyy-MM-dd 逗号分隔串）；数仓无该 clip 行时为 null
     */
    String selectTagDateByClipNo(@Param("clipNo") String clipNo);

    /**
     * Clip 标签生成日期汇总批量版（批量汇总链路一次 IN 取回多 clip，避免逐 clip 查库 N+1）：
     * 每 clip 一行，数仓无行的 clip 不返回；月份并集收敛在 Java 侧（ClipTagSummaryServiceImpl）完成。
     * <p>
     * 不加 LIMIT：视图每 clip 一行，历史覆盖写入若留多行，重复行只是重复贡献相同月份（TreeSet 去重无害）。
     *
     * @param clipNos Clip 业务编号集合（调用方已去重、非空）
     * @return 各 clip 的 tag_date 原文行（clipId 装 clip_no）；无匹配行时为空列表
     */
    List<ClipTagDateDO> selectTagDateByClipNos(@Param("clipNos") List<String> clipNos);
}
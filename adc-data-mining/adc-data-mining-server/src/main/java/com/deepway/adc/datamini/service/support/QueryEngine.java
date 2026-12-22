package com.deepway.adc.datamini.service.support;

import com.deepway.adc.datamini.controller.vo.clip.ClipQueryConditionReqVO;
import com.deepway.adc.datamini.controller.vo.clip.ClipQueryReqVO;
import com.deepway.adc.datamini.controller.vo.clip.ClipQueryRespVO;
import com.deepway.adc.datamini.controller.vo.clip.ClipStatisticsRespVO;
import com.deepway.adc.datamini.controller.vo.clip.ConditionGroupReqVO;
import com.deepway.adc.datamini.controller.vo.clip.DatasetRefReqVO;
import com.deepway.adc.datamini.controller.vo.clip.MetadataFilterReqVO;
import com.deepway.adc.datamini.controller.vo.clip.TimeRangeReqVO;
import java.util.List;

/**
 * 查询引擎核心接口
 */
public interface QueryEngine {

    /** 执行查询 */
    ClipQueryRespVO execute(ClipQueryReqVO request);

    /** 执行计数 */
    ClipStatisticsRespVO count(ClipQueryConditionReqVO request);

    /**
     * 取满足过滤条件的 clipId 交集（不分页）
     * <p>
     * 数据源熔断/超时/异常与 dt 缺失时直接抛错中止，绝不返回部分/空结果。
     *
     * @param collectTime    采集时间范围（必传，用于标签查询 dt 分区派生）
     * @param metadataFilter 元数据过滤条件
     * @param tagFilter      标签过滤条件（分组列表，组间 AND 求交）
     * @param resultSources  打标来源过滤（result_source IN，可空）
     * @return 交集 clipId 列表
     */
    List<String> intersectClipIds(TimeRangeReqVO collectTime, MetadataFilterReqVO metadataFilter,
                                  List<ConditionGroupReqVO> tagFilter, List<String> resultSources);

    /**
     * 取满足过滤条件的 clipId 交集，命中数达到 maxSize 时立即停止查询
     * <p>
     * 上限下推到引擎：累积到 maxSize 即中止后续批次拉取并返回已取得的结果（最多 maxSize 条），
     * 不报错。数据源熔断/超时/异常与 dt 缺失时仍直接抛错中止，绝不返回部分/空结果。
     *
     * @param collectTime    采集时间范围（必传，用于标签查询 dt 分区派生）
     * @param dataset        数据集引用（可空）
     * @param metadataFilter 元数据过滤条件
     * @param tagFilter      标签过滤条件（分组列表，组间 AND 求交）
     * @param resultSources  打标来源过滤（result_source IN，可空）
     * @param maxSize        结果数量上限（达标即停）
     * @return 交集 clipId 列表（最多 maxSize 条）
     */
    List<String> intersectClipNoList(TimeRangeReqVO collectTime, DatasetRefReqVO dataset,
                                     MetadataFilterReqVO metadataFilter, List<ConditionGroupReqVO> tagFilter,
                                     List<String> resultSources, int maxSize);
}

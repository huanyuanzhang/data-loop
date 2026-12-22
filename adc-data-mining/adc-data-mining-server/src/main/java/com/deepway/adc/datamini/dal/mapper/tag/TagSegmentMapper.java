package com.deepway.adc.datamini.dal.mapper.tag;

import com.baomidou.mybatisplus.annotation.InterceptorIgnore;
import com.deepway.adc.datamini.dal.mapper.tag.dto.CreateTimeWindow;
import com.deepway.adc.datamini.dal.mapper.tag.dto.TagCodeValue;
import com.deepway.adc.datamini.dal.mapper.tag.dto.TagSegmentFullGroupRow;
import com.deepway.adc.datamini.dal.mapper.tag.dto.TagSegmentRow;
import com.deepway.adc.datamini.dal.mapper.tag.dto.TargetRow;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import java.util.Collection;
import java.util.List;

/**
 * 标签汇总段 Mapper（PostgreSQL {@code infra_tag_result}）— 单 clip 一次扫描同时产出
 * 帧级 U-段、clip 级区间与 U 全集
 * <p>
 * {@code infra_tag_result} 是行模型、字段最全（entity_type / entity_id / tag_code / tag_value /
 * result_source / start_time / end_time 均为独立列），点查明细无需 map 列 explode。
 */
@Mapper
public interface TagSegmentMapper {

    /**
     * 按 clipNo 点查标签段。
     * <p>
     * 跳过租户改写（{@code tenantLine}）：本语句是 CTE + UNION ALL 多段 SQL，
     * TenantLineInnerInterceptor 会向所有 FROM 项（含 d / uf / seg 等 CTE 引用）追加
     * {@code tenant_id} 条件，运行期直接报列不存在；且唯一调用方在查询前已在租户内
     * 校验 clip 存在（ClipRepository），entity_id 装的是 clip_no，无需再租户过滤。
     *
     * @param clipNo            Clip 业务编号（entity_id 列装的就是 clip_no）
     * @param valuelessTagCodes 值类型属于 NUMBER / BOOL / JSON 的标签编码，SQL 侧把它们的分组值抹除为 NULL；
     *                          空集合时 CASE 退化为直接取 tag_value
     * @param includedTagCodes  限定返回的标签编码（质量标签清单下推）：非空时 FRAME / CLIP 分支只返回这些
     *                          tagCode 的段；空集合不过滤。U 全集（UNIVERSE 行）始终跨全部标签不过滤——
     *                          空洞语义是「无任何标签命中的帧」，过滤会错切帧级段
     * @param timeWindows       create_time 时间分区窗口集合（非空，左闭右开，相邻月份已在服务层合并），
     *                          口径同 {@link #selectTagSegmentsByFullGroupKey}：加在基表扫描层（CTE d）做分区裁剪
     * @return FRAME / CLIP / UNIVERSE 三类行的混合列表
     */
    @InterceptorIgnore(tenantLine = "true")
    List<TagSegmentRow> selectTagSegments(@Param("clipNo") String clipNo,
                                          @Param("valuelessTagCodes") Collection<String> valuelessTagCodes,
                                          @Param("includedTagCodes") Collection<String> includedTagCodes,
                                          @Param("timeWindows") List<CreateTimeWindow> timeWindows);

    /**
     * 按 clipNo 点查标签段（完整分组键 GET /clips/tagSummary/byFullGroupKey）。
     * <p>
     * 与 {@link #selectTagSegments} 的差异：分组清单直接来自 {@code infra_tag_result}（不再依赖数仓统计表），
     * FRAME 岛与 CLIP 区间都按 {@code (tag_code, g_value, result_source, target_id)} 完整分组键切分。
     * valueless 折叠与 {@link #selectTagSegments} 同口径：{@code valuelessTagCodes} 非空时把清单内
     * tag_code 的 {@code tag_value} 抹除为 NULL；同时保留行自身 {@code value_type} 为
     * NUMBER / BOOL / JSON 时的折叠——空清单下退化为纯行级折叠，与不传清单行为一致。
     * <p>
     * 必须携带 {@code create_time} 时间分区条件做分区裁剪；分区窗口由服务层按数仓日期汇总
     * （{@code v_dwd_clip_tag_date} 的 tag_date）收敛出的月份集合 + 当月在 Java 侧展开，SQL 内绝不做日期运算，
     * 每个窗口渲染为裸左闭右开区间并以 OR 连接，确保每个 OR 分支都直接约束分区键。
     * U 全集（UNIVERSE 行）仍基于全部 FRAME 行、不随 target 过滤——空洞是 clip 级属性。
     * <p>
     * 跳过租户改写（{@code tenantLine}）同 {@link #selectTagSegments}：{@code infra_tag_result}
     * 无 tenant_id 列，调用前已在租户内校验 clip 存在。
     *
     * @param clipNo            Clip 业务编号（entity_id 列装的就是 clip_no）
     * @param valuelessTagCodes 值类型属于 NUMBER / BOOL / JSON 的标签编码清单，SQL 侧把它们的分组值抹除为 NULL；
     *                          空集合时仅按行自身 value_type 折叠
     * @param timeWindows       时间分区窗口集合（非空，左闭右开，相邻月份已在服务层合并）
     * @return FRAME / CLIP / UNIVERSE 三类行的混合列表，额外携带 targetId / tagName / valueType
     */
    @InterceptorIgnore(tenantLine = "true")
    List<TagSegmentFullGroupRow> selectTagSegmentsByFullGroupKey(
            @Param("clipNo") String clipNo,
            @Param("valuelessTagCodes") Collection<String> valuelessTagCodes,
            @Param("timeWindows") List<CreateTimeWindow> timeWindows);

    /**
     * 按 clipNo 集合批量查标签段（GET /clips/tagSummary/batchByNo）。
     * <p>
     * 与 {@link #selectTagSegments} 同源同口径，U 全集与 gaps-and-islands 全部按 {@code entity_id}
     * 分区（u_no / island 都不能跨 clip 混算），并多带出 entity_id 作为 clipNo 列。
     * 跳过租户改写（{@code tenantLine}）同 {@link #selectTagSegments}：{@code infra_tag_result}
     * 无 tenant_id 列，调用前已在租户内批量校验 clip 存在。
     *
     * @param clipNos           Clip 业务编号集合（entity_id 列装的就是 clip_no，调用方已去重，≤50 个）
     * @param valuelessTagCodes 值类型属于 NUMBER / BOOL / JSON 的标签编码（全批次并集），SQL 侧把
     *                          它们的分组值抹除为 NULL；空集合时 CASE 退化为直接取 tag_value
     * @param timeWindows       create_time 时间分区窗口集合（全批次月份并集 + 当月，非空，左闭右开），
     *                          口径同 {@link #selectTagSegmentsByFullGroupKey}：加在基表扫描层（CTE d）做分区裁剪
     * @return FRAME / CLIP / UNIVERSE 三类行的混合列表（clipNo 列装 entity_id）
     */
    @InterceptorIgnore(tenantLine = "true")
    List<TagSegmentRow> selectTagSegmentsByClipNos(@Param("clipNos") List<String> clipNos,
                                                   @Param("valuelessTagCodes") Collection<String> valuelessTagCodes,
                                                   @Param("timeWindows") List<CreateTimeWindow> timeWindows);

    /**
     * 按 clipNo + 标签分组点查帧级命中帧的原始 start_time（去重）。
     * <p>
     * 跳过租户改写（{@code tenantLine}）同 {@link #selectTagSegments}：{@code infra_tag_result} 无 tenant_id 列，
     * 且调用前已在租户内校验 clip 存在（ClipRepository）。返回的 ts 单位由写入方决定（毫秒或纳秒），
     * 不在 SQL 侧乘系数放大，由 Java 侧按量级归一化。
     *
     * @param clipNo       Clip 业务编号（entity_id 列装的就是 clip_no）
     * @param tagCode      标签编码
     * @param tagValue     标签值；valueless（NUMBER / BOOL / JSON）为 null，此时不做值过滤，与汇总分组口径一致
     * @param resultSource 结果来源
     * @param timeWindows  create_time 时间分区窗口集合（非空，左闭右开），口径同
     *                     {@link #selectTagSegmentsByFullGroupKey}：直接约束分区键做分区裁剪
     * @return 命中帧的原始 start_time 去重列表
     */
    @InterceptorIgnore(tenantLine = "true")
    List<Long> selectTagFrames(@Param("clipNo") String clipNo,
                               @Param("tagCode") String tagCode,
                               @Param("tagValue") String tagValue,
                               @Param("resultSource") String resultSource,
                               @Param("timeWindows") List<CreateTimeWindow> timeWindows);

    /**
     * 按 clipNo + 标签分组点查 clip 级明细区间（去重后的 start_time / end_time）。
     * <p>
     * 用于 CLIP 级命中帧查询：clip 级标签在明细里只有区间、没有逐帧行，必须先把区间换算成帧号，
     * 才能校验/求交调用方传入的帧段，避免任意帧号也能切出数据。
     * <p>
     * 跳过租户改写同 {@link #selectTagSegments}。start_time / end_time 可为 null（表示覆盖整个 clip），
     * 单位由写入方决定（毫秒或纳秒），由 Java 侧归一化。
     *
     * @param clipNo       Clip 业务编号（entity_id 列装的就是 clip_no）
     * @param tagCode      标签编码
     * @param tagValue     标签值；valueless（NUMBER / BOOL / JSON）为 null，此时不做值过滤
     * @param resultSource 结果来源
     * @param timeWindows  create_time 时间分区窗口集合（非空，左闭右开），口径同
     *                     {@link #selectTagSegmentsByFullGroupKey}：直接约束分区键做分区裁剪
     * @return 行结构复用 {@link TagSegmentRow}（lvl=CLIP），仅本方法用到的 tagCode/tagValue/resultSource/firstTs/lastTs 有值
     */
    @InterceptorIgnore(tenantLine = "true")
    List<TagSegmentRow> selectTagClipIntervals(@Param("clipNo") String clipNo,
                                               @Param("tagCode") String tagCode,
                                               @Param("tagValue") String tagValue,
                                               @Param("resultSource") String resultSource,
                                               @Param("timeWindows") List<CreateTimeWindow> timeWindows);

    /**
     * 按 clipNo 点查目标物标签明细行（{@code target_id} 非空的原始行，保留 target_id 作分组维度）。
     * <p>
     * 与 {@link #selectTagSegments} 同源但不复用：后者用 {@code DISTINCT} 折叠了 {@code target_id}，
     * 目标物列表链路必须保留 {@code target_id} 作为分组维度。
     * 不加 {@code entity_type IN ('CLIP','FRAME')} 过滤：只要 {@code target_id} 非空都算目标物，
     * 加过滤反而可能漏掉潜在形态。
     * <p>
     * 跳过租户改写（{@code tenantLine}）同 {@link #selectTagSegments}：{@code infra_tag_result} 无
     * tenant_id 列，且调用前已在租户内校验 clip 存在（ClipRepository）。start_time / end_time 单位由
     * 写入方决定（毫秒或纳秒），不在 SQL 侧乘系数放大，由 Java 侧按量级归一化。
     *
     * @param clipNo      Clip 业务编号（entity_id 列装的就是 clip_no）
     * @param timeWindows create_time 时间分区窗口集合（非空，左闭右开），口径同
     *                    {@link #selectTagSegmentsByFullGroupKey}：直接约束分区键做分区裁剪
     * @return 目标物标签明细行，按 target_id、tag_code、result_source 升序
     */
    @InterceptorIgnore(tenantLine = "true")
    List<TargetRow> selectTargetRows(@Param("clipNo") String clipNo,
                                     @Param("timeWindows") List<CreateTimeWindow> timeWindows);

    /**
     * 按 clipNo + targetId 点查单个目标物的标签明细行（按帧聚合链路）。
     * <p>
     * 与 {@link #selectTargetRows} 同源，多一个 target_id 精确过滤；其余口径一致：
     * 只要 target_id 非空都算目标物、不按 entity_type 过滤、跳过租户改写、ts 单位由 Java 侧归一化。
     *
     * @param clipNo      Clip 业务编号（entity_id 列装的就是 clip_no）
     * @param targetId    目标物标识
     * @param timeWindows create_time 时间分区窗口集合（非空，左闭右开），口径同
     *                    {@link #selectTagSegmentsByFullGroupKey}：直接约束分区键做分区裁剪
     * @return 该目标物的标签明细行，按 tag_code、result_source 升序
     */
    @InterceptorIgnore(tenantLine = "true")
    List<TargetRow> selectTargetRowsByTargetId(@Param("clipNo") String clipNo,
                                               @Param("targetId") String targetId,
                                               @Param("timeWindows") List<CreateTimeWindow> timeWindows);

    /**
     * 按 clipNo 集合 + tagCode/tagValue 组合列表批量查标签结果明细行（POST /clips/tagResults/by/clipNos/tagCode）。
     * <p>
     * 原始行逐行回传（含 target_id 为空的自车行），不做 DISTINCT / 分组 / 切段；
     * 行结构复用 {@link TargetRow}（entityType 供服务层派生 level），多带出 entity_id 作为 clipNo 列
     * 供服务层按 clip 分桶。组合间为 OR 并集，一次 IN 扫描内渲染 OR 组；
     * 组合内 tagValue 为 null / 空串时该组合不做值过滤。
     * 跳过租户改写（{@code tenantLine}）同 {@link #selectTagSegments}：{@code infra_tag_result}
     * 无 tenant_id 列，且调用前已在租户内批量校验 clip 存在（ClipRepository）。start_time / end_time
     * 单位由写入方决定（毫秒或纳秒），原样回传，不做归一化。
     *
     * @param clipNos       Clip 业务编号集合（entity_id 列装的就是 clip_no，调用方已去重，≤500 个）
     * @param tagCodeValues 标签编码+标签值组合列表（调用方已归一化去重，≤100 个，非空）
     * @param timeWindows   create_time 时间分区窗口集合（全批次月份并集 + 当月，非空，左闭右开），
     *                      口径同 {@link #selectTagSegmentsByFullGroupKey}：直接约束分区键做分区裁剪
     * @return 标签结果明细行（clipNo 列装 entity_id），按 entity_id、tag_code、entity_type、target_id、start_time 升序
     */
    @InterceptorIgnore(tenantLine = "true")
    List<TargetRow> selectTagResultRowsByClipNos(@Param("clipNos") List<String> clipNos,
                                                 @Param("tagCodeValues") List<TagCodeValue> tagCodeValues,
                                                 @Param("timeWindows") List<CreateTimeWindow> timeWindows);
}

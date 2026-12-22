package com.deepway.adc.datamini.service;

import com.deepway.adc.datamini.controller.vo.clip.ClipTagFramesRespVO;
import com.deepway.adc.datamini.controller.vo.clip.ClipTagResultsRespVO;
import com.deepway.adc.datamini.controller.vo.clip.ClipTagSummaryFullGroupRespVO;
import com.deepway.adc.datamini.controller.vo.clip.ClipTagSummaryRespVO;
import com.deepway.adc.datamini.controller.vo.clip.ClipTargetFramesRespVO;
import com.deepway.adc.datamini.controller.vo.clip.ClipTargetListRespVO;
import com.deepway.adc.datamini.dal.mapper.tag.dto.TagCodeValue;

import java.util.List;

/**
 * Clip 标签汇总服务（GET /clips/tagSummary/byNo）
 * <p>
 * 与 {@code TagFrameRangeService}（{@code /clips/query} 的**查询条件**命中首尾帧补查）是两条独立链路，
 * 互不影响：本服务枚举一个 clip 拥有的全部标签，按分组给出首尾帧与帧编号。
 */
public interface ClipTagSummaryService {

    /**
     * 按 clipNo 汇总该 clip 的全部标签（标签 × 首尾帧）。
     * <p>
     * 失败：Clip 不存在抛 404；数仓熔断 / 超时 / 查询异常抛对应错误码，
     * 一律不做查库降级、不返回半成品数据。
     *
     * @param clipNo Clip 业务编号
     * @return 标签汇总；clip 无对齐帧数据时 frameCount=0、groups 为空列表（不抛错）
     */
    ClipTagSummaryRespVO getTagSummary(String clipNo);

    /**
     * 按 clipNo 汇总该 clip 在质量标签目录下的全部标签（标签 × 首尾帧），
     * GET /clips/tagSummary/quality/byNo。
     * <p>
     * 数据范围为 {@code dataclip.query.tag-stat.quality-category-codes}（默认 {@code cate_clip_metric}）
     * 所列目录及全部子孙目录下的叶子标签，与 {@link #getTagSummary} 是同一套组装算法，
     * 仅把统计范围从「全部标签减去排除目录」换成「质量标签目录」。
     * <p>
     * 失败：Clip 不存在抛 404；数仓熔断 / 超时 / 查询异常抛对应错误码，
     * 一律不做查库降级、不返回半成品数据。质量目录未配置或未解析到标签时返回空分组（不抛错）。
     *
     * @param clipNo Clip 业务编号
     * @return 质量标签汇总；clip 无对齐帧数据时 frameCount=0、groups 为空列表
     */
    ClipTagSummaryRespVO getQualityTagSummary(String clipNo);

    /**
     * 按 clipNo 汇总该 clip 的全部标签（完整分组键 GET /clips/tagSummary/byFullGroupKey）。
     * <p>
     * 分组键为 {@code tagCode + tagValue + resultSource + targetId}，再按 level（CLIP / FRAME）拆组。
     * 与 {@link #getTagSummary} 的差异：分组清单直接汇总自 {@code infra_tag_result}（不再取数仓统计表），
     * 查询前把数仓日期汇总（{@code v_dwd_clip_tag_date}）的月份集合 + 当月展开为 {@code create_time} 左闭右开分区窗口
     * （相邻月合并、OR 连接，逐分支分区裁剪）；
     * 对齐帧、空洞切段、帧号映射、同层合并与目录路径解析复用同一套算法。
     * <p>
     * 失败：Clip 不存在抛 404；数据源守卫失败（熔断 / 超时 / 查询异常）抛对应错误码，
     * 不做查库降级、不返回半成品数据。
     *
     * @param clipNo Clip 业务编号
     * @return 标签汇总；clip 无对齐帧数据时 frameCount=0、groups 为空列表（不抛错）
     */
    ClipTagSummaryFullGroupRespVO getTagSummaryByFullGroupKey(String clipNo);

    /**
     * 按 clipNo 集合批量汇总各 clip 的全部标签（GET /clips/tagSummary/batchByNo）。
     * <p>
     * 与 {@link #getTagSummary} 同源同口径：①②③ 三步各做一次批量 IN 查询后，
     * 按 clip 分桶复用单 clip 的组装算法，单条结果的字段与结构完全一致。
     * <p>
     * 入参去重（保持首次出现顺序）后上限 {@code MAX_BATCH_SIZE=50}，超出抛 30010；
     * 不存在的 clipNo 跳过（WARN 不抛错），响应中仅含存在的 clip；clip 无对齐帧数据时
     * 对应条目 frameCount=0、groups 为空列表（不抛错，与单接口一致）。
     * 数仓熔断 / 超时 / 查询异常抛对应错误码，不做查库降级、不返回半成品数据。
     *
     * @param clipNos Clip 业务编号列表（原样传入即可，内部去重与裁剪）
     * @return 各 clip 的标签汇总，顺序与入参首次出现顺序一致
     */
    List<ClipTagSummaryRespVO> getTagSummaryBatch(List<String> clipNos);

    /**
     * 按 clipNo + 标签分组首尾帧段获取段内命中的具体帧（GET /clips/tagSummary/frames）。
     * <p>
     * CLIP 级：先把该标签的实际 clip 级区间换算成帧号并与请求段求交，只返回标签真实覆盖的帧；
     * FRAME 级：取 {@code infra_tag_result} 的实际命中帧，按帧去重。两级都不会返回标签未覆盖的帧。
     * <p>
     * 失败：Clip 不存在抛 404；level 非 CLIP/FRAME、帧号区间非法抛 30009；
     * 对齐帧为空或段区间整体越界时返回 frameCount=0 + 空 frames（不抛错）。
     *
     * @param clipNo       Clip 业务编号
     * @param level        层级：CLIP / FRAME
     * @param tagCode      标签编码（两级均用于定位明细分组）
     * @param tagValue     标签值；valueless 类型为 null
     * @param resultSource 结果来源
     * @param firstFrameNo 段首帧编号（≥1）
     * @param lastFrameNo  段尾帧编号（≥ firstFrameNo）
     * @return 段内命中的帧列表
     */
    ClipTagFramesRespVO getTagFrames(String clipNo, String level, String tagCode, String tagValue,
                                     String resultSource, Integer firstFrameNo, Integer lastFrameNo);

    /**
     * 按 clipNo 列出该 clip 的全部目标物（目标物 × 标签 × 首尾帧，GET /clips/tagSummary/targets）。
     * <p>
     * 与 {@link #getTagSummary} 是两条独立链路：本方法按 {@code target_id} 分组，
     * 每个目标物组一行，内含该目标物的全部标签（去重键 {@code (tag_code, tag_value折叠后, result_source)}）
     * 与汇总后的首尾帧（首尾帧时间 + 帧编号）。
     * <p>
     * 失败：Clip 不存在抛 404；数仓熔断 / 超时 / 查询异常抛对应错误码，
     * 一律不做查库降级、不返回半成品数据。
     *
     * @param clipNo Clip 业务编号
     * @return 目标物列表；clip 无对齐帧数据或无 {@code target_id} 非空行时 targets 为空数组（不抛错）
     */
    ClipTargetListRespVO getTargetList(String clipNo);

    /**
     * 按 clipNo + targetId 查询单个目标物的标签数据（GET /clips/tagSummary/targetFrames），
     * 按「标签组 × 首尾帧段」展示：全部标签范围一致时聚为一行；范围不一致时按断点精确分段拆行。
     * <p>
     * CLIP 级标签按区间分段，每段列出整段都命中的标签（如小型车、位姿 4-8 与 位置 5-10 →
     * 『小型车、位姿』4-5；『小型车、位姿、位置』5-8；『位置』8-10）；FRAME 级标签每个命中帧
     * 单独成段，首尾帧值相同（字段统一）。段内标签只保留展示必需字段（tagName/valueType/tagValue/level），
     * NUMBER 等值类型不折叠、tagValue 原样返回，去重键 {@code (tag_code, tag_value)}。
     * <p>
     * 失败：Clip 不存在抛 404；数仓熔断 / 超时 / 查询异常抛对应错误码，
     * 一律不做查库降级、不返回半成品数据。
     *
     * @param clipNo   Clip 业务编号
     * @param targetId 目标物标识
     * @return 标签段列表；clip 无对齐帧数据或目标物无标签行时 segments 为空数组（不抛错）
     */
    ClipTargetFramesRespVO getTargetFrames(String clipNo, String targetId);

    /**
     * 按 clipNo 集合 + tagCode/tagValue 组合批量查询标签结果明细行，按 clipNo 分组返回
     * （POST /clips/tagResults/by/clipNos/tagCode）。
     * <p>
     * {@code infra_tag_result} 明细行逐行返回（含 target_id 为空的自车行），不做分组 / 切段。
     * start_time / end_time 先按量级归一化为纳秒，再对齐到各 clip 自己的对齐帧（{@code dm_clip_frame.frame_ids}）：
     * FRAME 行精确落帧、漂移 ts 就近吸附到最近帧；CLIP 行区间向外取帧（null 退化为帧 1 / N）。
     * 无对齐帧数据时仅做单位归一化、不做帧对齐。level 由行 entity_type 派生（CLIP / FRAME，其余为 null）。
     * <p>
     * 标签条件：tagCode 非空时与 tagValue 一起并入 tagCodeValues（tagCode 为空时 tagValue 忽略），
     * 合并后按 (tagCode, tagValue) 去重（保持首次出现顺序），组合间为 OR 并集，一次查询下推；
     * 组合内 tagValue 为 null / 空串 / 纯空白视为空，该组合不做值过滤。
     * 合并去重后组合上限 {@code MAX_TAG_CODE_VALUE_BATCH_SIZE=100}，超出或组合全空抛 30010。
     * <p>
     * clipNos 去重（保持首次出现顺序）后上限 {@code MAX_TAG_RESULT_BATCH_SIZE=500}，超出抛 30010；
     * 不存在的 clipNo 跳过（WARN 不抛错），响应中仅含存在的 clip；存在的 clip 无匹配行时
     * 对应条目 results 为空数组（不抛错）。结果顺序与入参首次出现顺序一致。
     * 数仓熔断 / 超时 / 查询异常抛对应错误码，不做查库降级、不返回半成品数据。
     *
     * @param clipNos       Clip 业务编号列表（原样传入即可，内部去重与裁剪）
     * @param tagCode       标签编码（旧单组合字段，可空；非空时并入 tagCodeValues）
     * @param tagValue      标签值（旧单组合字段，仅随 tagCode 生效）；null / 空串 / 纯空白视为空，不做值过滤
     * @param tagCodeValues 标签编码+标签值组合列表（可空；与 tagCode 不能同时为空）
     * @return 各 clip 的标签结果明细行分组；全部 clipNo 不存在时为空列表（不抛错）
     */
    List<ClipTagResultsRespVO> getTagResultsByClipNosAndTagCode(List<String> clipNos, String tagCode, String tagValue,
                                                                List<TagCodeValue> tagCodeValues);
}

package com.deepway.adc.datamini.controller.admin;

import com.deepway.adc.datamini.controller.vo.clip.ClipRespVO;
import com.deepway.adc.datamini.controller.vo.clip.ClipTagFramesRespVO;
import com.deepway.adc.datamini.controller.vo.clip.ClipTagResultQueryReqVO;
import com.deepway.adc.datamini.controller.vo.clip.ClipTagResultsRespVO;
import com.deepway.adc.datamini.controller.vo.clip.ClipTagSummaryFullGroupRespVO;
import com.deepway.adc.datamini.controller.vo.clip.ClipTagSummaryRespVO;
import com.deepway.adc.datamini.controller.vo.clip.ClipTargetFramesRespVO;
import com.deepway.adc.datamini.controller.vo.clip.ClipTargetListRespVO;
import com.deepway.adc.datamini.service.ClipDetailService;
import com.deepway.adc.datamini.service.ClipTagSummaryService;
import com.deepway.adc.framework.common.pojo.CommonResult;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.Parameter;
import jakarta.annotation.Resource;
import jakarta.validation.Valid;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.Arrays;
import java.util.List;

/**
 * Clip 详情控制器
 * <p>
 * Clip 不存在由 Service 抛 ServiceException（404），框架 GlobalExceptionHandler 统一转 HTTP 200 + CommonResult.error。
 */
@RestController
@RequestMapping("/clips")
public class ClipDetailController {

    @Resource
    private ClipDetailService clipDetailService;
    @Resource
    private ClipTagSummaryService clipTagSummaryService;

    @Operation(summary = "根据 clipNo 获取 Clip 详情")
    @GetMapping("/getOne/byNo")
    public CommonResult<ClipRespVO> getDetail(@Parameter(description = "Clip 编号") @RequestParam("clipNo") String clipNo) {
        return CommonResult.success(clipDetailService.getDetail(clipNo));
    }

    /**
     * Clip 标签汇总：该 clip 拥有的全部标签按 (tagCode, tagValue, resultSource) 分组，
     * 每组给出首尾帧时间与帧编号（段上以 levels 标注来源层级 CLIP / FRAME）。
     * <p>
     * 数仓熔断 / 超时 / 查询异常由 Service 抛 ServiceException 转错误码，不做查库降级、不返回半成品数据。
     */
    @Operation(summary = "根据 clipNo 获取 Clip 标签汇总（标签 × 首尾帧）")
    @GetMapping("/tagSummary/byNo")
    public CommonResult<ClipTagSummaryRespVO> getTagSummary(@Parameter(description = "Clip 编号") @RequestParam("clipNo") String clipNo) {
        return CommonResult.success(clipTagSummaryService.getTagSummary(clipNo));
    }

    /**
     * Clip 标签汇总（完整分组键）：按 (tagCode, tagValue, resultSource, targetId) 完整分组键分组，
     * 再按层级（level=CLIP/FRAME）拆分，每组给出首尾帧时间与帧编号。
     * <p>
     * 分组清单直接汇总自 PG {@code infra_tag_result}；查询前把数仓日期汇总（{@code v_dwd_clip_tag_date}）的月份集合 + 当月
     * 展开为 create_time 左闭右开分区窗口。数据源守卫失败由 Service 抛 ServiceException 转错误码，
     * 不做查库降级、不返回半成品数据。
     */
    @Operation(summary = "根据 clipNo 获取 Clip 标签汇总（完整分组键：标签值 + 来源 + 层级 + 目标物）")
    @GetMapping("/tagSummary/byFullGroupKey")
    public CommonResult<ClipTagSummaryFullGroupRespVO> getTagSummaryByFullGroupKey(
            @Parameter(description = "Clip 编号") @RequestParam("clipNo") String clipNo) {
        return CommonResult.success(clipTagSummaryService.getTagSummaryByFullGroupKey(clipNo));
    }

    /**
     * Clip 质量标签汇总：只返回质量标签目录（默认 {@code cate_clip_metric}）下全部标签的
     * 分组与首尾帧，响应结构与 {@link #getTagSummary} 完全一致。
     */
    @Operation(summary = "根据 clipNo 获取质量标签汇总（cate_clip_metric 目录下标签 × 首尾帧）")
    @GetMapping("/tagSummary/quality/byNo")
    public CommonResult<ClipTagSummaryRespVO> getQualityTagSummary(@Parameter(description = "Clip 编号") @RequestParam("clipNo") String clipNo) {
        return CommonResult.success(clipTagSummaryService.getQualityTagSummary(clipNo));
    }

    /**
     * Clip 标签汇总批量版：每条结果的字段与结构同 {@link #getTagSummary}（clipNo 可用于对应）。
     * 入参逗号分隔、去重后上限 50 个；不存在的 clipNo 跳过（不报错），响应仅含存在的 clip；
     * 数仓熔断 / 超时 / 查询异常由 Service 抛 ServiceException 转错误码，不做查库降级、不返回半成品数据。
     */
    @Operation(summary = "根据 clipNo 列表批量获取 Clip 标签汇总（标签 × 首尾帧，最多 50 个）")
    @GetMapping("/tagSummary/batchByNo")
    public CommonResult<List<ClipTagSummaryRespVO>> getTagSummaryBatch(
            @Parameter(description = "Clip 编号列表（逗号分隔，去重后最多 50 个；不存在的编号跳过）")
            @RequestParam("clipNos") String clipNos) {
        List<String> clipNoList = Arrays.stream(clipNos.split(",")).map(String::trim).toList();
        return CommonResult.success(clipTagSummaryService.getTagSummaryBatch(clipNoList));
    }

    /**
     * Clip 标签命中帧明细：按汇总接口返回的某个首尾帧段（firstFrameNo/lastFrameNo），
     * 返回该段内该标签真实命中的帧。CLIP 级与实际 clip 级区间求交、FRAME 级取实际命中帧（按帧去重）。
     */
    @Operation(summary = "根据 clipNo + 标签分组首尾帧段获取该段内命中的具体帧")
    @GetMapping("/tagSummary/frames")
    public CommonResult<ClipTagFramesRespVO> getTagFrames(
            @Parameter(description = "Clip 编号") @RequestParam("clipNo") String clipNo,
            @Parameter(description = "层级：CLIP / FRAME") @RequestParam("level") String level,
            @Parameter(description = "标签编码") @RequestParam("tagCode") String tagCode,
            @Parameter(description = "标签值（valueless 类型不传）") @RequestParam(value = "tagValue", required = false) String tagValue,
            @Parameter(description = "结果来源") @RequestParam("resultSource") String resultSource,
            @Parameter(description = "段首帧编号（≥1）") @RequestParam("firstFrameNo") Integer firstFrameNo,
            @Parameter(description = "段尾帧编号（≥ firstFrameNo）") @RequestParam("lastFrameNo") Integer lastFrameNo) {
        return CommonResult.success(clipTagSummaryService.getTagFrames(
                clipNo, level, tagCode, tagValue, resultSource, firstFrameNo, lastFrameNo));
    }

    /**
     * Clip 目标物列表：该 clip 的全部目标物按 target_id 分组，每组给出该目标物的全部标签
     * （去重键 tagCode + tagValue + resultSource）与汇总后的首尾帧（时间 + 帧编号）。
     * <p>
     * 数仓熔断 / 超时 / 查询异常由 Service 抛 ServiceException 转错误码，不做查库降级、不返回半成品数据。
     */
    @Operation(summary = "根据 clipNo 获取 Clip 目标物列表（目标物 × 标签 × 首尾帧）")
    @GetMapping("/tagSummary/targets")
    public CommonResult<ClipTargetListRespVO> getTargetList(@Parameter(description = "Clip 编号") @RequestParam("clipNo") String clipNo) {
        return CommonResult.success(clipTagSummaryService.getTargetList(clipNo));
    }

    /**
     * Clip 目标物按帧标签：单个目标物的标签数据按「标签组 × 首尾帧段」展示——
     * 全部标签范围一致时聚为一行；范围不一致时按断点精确分段拆行，每段列出整段都命中的标签；
     * FRAME 级标签每个命中帧单独成段，首尾帧值相同（字段统一）。
     * <p>
     * 数仓熔断 / 超时 / 查询异常由 Service 抛 ServiceException 转错误码，不做查库降级、不返回半成品数据。
     */
    @Operation(summary = "根据 clipNo + targetId 获取目标物标签数据（标签组 × 首尾帧段）")
    @GetMapping("/tagSummary/targetFrames")
    public CommonResult<ClipTargetFramesRespVO> getTargetFrames(
            @Parameter(description = "Clip 编号") @RequestParam("clipNo") String clipNo,
            @Parameter(description = "目标物标识") @RequestParam("targetId") String targetId) {
        return CommonResult.success(clipTagSummaryService.getTargetFrames(clipNo, targetId));
    }

    /**
     * Clip 标签结果明细批量版：按 clipNo 列表 + tagCode/tagValue 组合查询标签结果表，
     * 结果按 clipNo 分组返回，每个 clip 内明细行逐行返回（含 target_id 为空的自车行），不做分组 / 切段；
     * start_time / end_time 归一化为纳秒并按各 clip 对齐帧对齐（FRAME 落帧 / 漂移就近吸附，CLIP 区间向外取帧）。
     * <p>
     * 标签条件：旧 tagCode/tagValue 非空时并入 tagCodeValues，合并去重后组合上限 100 个，
     * 组合间 OR 并集、组合内 tagValue 可空（不过滤值）；
     * clipNos 去重后上限 500 个；不存在的 clipNo 跳过（不报错），响应仅含存在的 clip；
     * 数仓熔断 / 超时 / 查询异常由 Service 抛 ServiceException 转错误码，不做查库降级、不返回半成品数据。
     */
    @Operation(summary = "根据 clipNo 列表 + tagCode/tagValue 组合批量查询标签结果明细行（按 clipNo 分组，组合最多 100 个，clipNo 最多 500 个）")
    @PostMapping("/tagResults/by/clipNos/tagCode")
    public CommonResult<List<ClipTagResultsRespVO>> getTagResultsByClipNosAndTagCode(@Valid @RequestBody ClipTagResultQueryReqVO reqVO) {
        return CommonResult.success(clipTagSummaryService.getTagResultsByClipNosAndTagCode(
                reqVO.getClipNos(), reqVO.getTagCode(), reqVO.getTagValue(), reqVO.getTagCodeValues()));
    }

}

package com.deepway.adc.datamini.service.support.impl;

import com.deepway.adc.datamini.controller.vo.clip.ClipQueryConditionReqVO;
import com.deepway.adc.datamini.controller.vo.clip.ClipQueryReqVO;
import com.deepway.adc.datamini.controller.vo.clip.ClipQueryRespVO;
import com.deepway.adc.datamini.controller.vo.clip.ClipRespVO;
import com.deepway.adc.datamini.controller.vo.clip.ClipStatisticsRespVO;
import com.deepway.adc.datamini.controller.vo.clip.ConditionGroupReqVO;
import com.deepway.adc.datamini.controller.vo.clip.DatasetRefReqVO;
import com.deepway.adc.datamini.controller.vo.clip.ErrorInfoRespVO;
import com.deepway.adc.datamini.controller.vo.clip.MetadataFilterReqVO;
import com.deepway.adc.datamini.controller.vo.clip.PageInfoRespVO;
import com.deepway.adc.datamini.controller.vo.clip.PageReqVO;
import com.deepway.adc.datamini.controller.vo.clip.SourceExecutionDetailRespVO;
import com.deepway.adc.datamini.controller.vo.clip.TimeRangeReqVO;
import com.deepway.adc.datamini.enums.ConditionLogicEnum;
import com.deepway.adc.datamini.enums.DirectionEnum;
import com.deepway.adc.datamini.enums.QueryEngineErrorCodeEnum;
import com.deepway.adc.datamini.framework.exception.ConditionValueInvalidException;
import com.deepway.adc.datamini.framework.observability.QueryMetricsRecorder;
import com.deepway.adc.datamini.framework.util.QueryIdGenerator;
import com.deepway.adc.datamini.service.dto.query.QueryContext;
import com.deepway.adc.datamini.service.dto.query.QueryPlan;
import com.deepway.adc.datamini.service.dto.query.SourceQueryResult;
import com.deepway.adc.datamini.service.adapter.tagging.ConditionRange;
import com.deepway.adc.datamini.service.adapter.tagging.DtRangeResolver;
import com.deepway.adc.datamini.service.adapter.tagging.DtRangeResolver.DtRange;
import com.deepway.adc.datamini.service.adapter.tagging.TagFilterFolder;
import com.deepway.adc.datamini.service.adapter.tagging.TagFormRouter;
import com.deepway.adc.datamini.service.support.ClipDetailFetcher;
import com.deepway.adc.datamini.service.support.QueryEngine;
import com.deepway.adc.datamini.service.support.QueryExecutor;
import com.deepway.adc.datamini.service.support.QueryPlanBuilder;
import com.deepway.adc.datamini.service.support.TagResultSourceCodes;
import jakarta.annotation.Resource;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;
import org.springframework.util.CollectionUtils;

import java.util.*;

import static com.deepway.adc.datamini.enums.ErrorCodeConstants.CLIP_INTERSECT_QUERY_FAILED;
import static com.deepway.adc.datamini.enums.ErrorCodeConstants.CONDITION_VALUE_INVALID;
import static com.deepway.adc.datamini.enums.ErrorCodeConstants.FORM_REJECTED;
import static com.deepway.adc.datamini.enums.ErrorCodeConstants.MISSING_COLLECT_TIME;
import static com.deepway.adc.datamini.enums.ErrorCodeConstants.TAG_RESULT_SOURCE_INVALID;
import static com.deepway.adc.framework.common.exception.util.ServiceExceptionUtil.exception;

/**
 * 查询引擎实现 — 策略路由执行
 * <p>
 * 根据条件存在性选择不同策略路径：
 * <ul>
 *   <li><b>metadata-only</b>：走 MetadataSourceAdapter，分页后补详情</li>
 *   <li><b>tag-only</b>：走 TaggingSourceAdapter，分页已下推，补详情</li>
 *   <li><b>intersection</b>（fallback，现阶段停用）：守卫失败/异常一律直接返回错误，不再降级查库</li>
 * </ul>
 */
@Component
public class QueryEngineImpl implements QueryEngine {

    private static final Logger log = LoggerFactory.getLogger(QueryEngineImpl.class);

    /**
     * 策略D 游标分页的 look-ahead 探测冗余条数
     * <p>
     * 判定「反方向是否还有数据」理论上只需多累积 1 条，此处放大到 10 条：策略D 的结果要
     * 依次经过 SelectDB 标签过滤与 PG metadata 验证两道过滤，单条探测极易被批次边界与
     * 过滤抖动吞掉，冗余条数让 hasMore=false（真正到底）更可信。多取的条数只用于探测，
     * 响应前一律截断到 pageSize。
     */
    private static final int LOOK_AHEAD_SIZE = 10;

    @Resource
    private QueryPlanBuilder planBuilder;
    @Resource
    private QueryExecutor queryExecutor;
    @Resource
    private ClipDetailFetcher detailFetcher;
    @Resource
    private QueryMetricsRecorder metricsRecorder;
    @Resource
    private TagFilterFolder tagFilterFolder;
    @Resource
    private TagFormRouter tagFormRouter;
    @Resource
    private DtRangeResolver dtRangeResolver;

    @Override
    public ClipQueryRespVO execute(ClipQueryReqVO request) {
        long start = System.currentTimeMillis();
        String queryId = QueryIdGenerator.generateQueryId();
        String requestId = QueryIdGenerator.generateRequestId();

        // 条件值合法性校验（NUMBER 区间 A+B 方案）：无条件执行（tag-scope 开关短路之外）——
        // 非法区间值直接确定性错误 20006，绝不静默丢条件下发（丢条件的后果是结果集偏大而非报错）
        String invalidDetail = validateConditionValues(request.getTagFilter());
        if (invalidDetail != null) {
            return guardedErrorResponse(queryId, request,
                    QueryEngineErrorCodeEnum.CONDITION_RANGE_INVALID.error(invalidDetail), start);
        }

        // 打标来源过滤校验（fail-closed）：非法 code 绝不静默丢条件下发
        String invalidResultSource = TagResultSourceCodes.firstInvalid(request.getResultSources());
        if (invalidResultSource != null) {
            return guardedErrorResponse(queryId, request,
                    QueryEngineErrorCodeEnum.RESULT_SOURCE_INVALID.error("打标来源非法：" + invalidResultSource), start);
        }
        request.setResultSources(TagResultSourceCodes.normalize(request.getResultSources()));

        // 协议先于结构变换校验，避免归一化产生的容器掩盖非法嵌套 joiner。
        String protocolReject = tagFilterFolder.validateProtocol(request.getTagFilter());
        if (protocolReject != null) {
            return guardedErrorResponse(queryId, request,
                    QueryEngineErrorCodeEnum.FORM_REJECTED_CROSS_DOMAIN_OR.error(protocolReject), start);
        }
        // v4（2.10 前置）：tagFilter 按行域归一化分组（EGO/TARGET 范围条件归自车/参与者组，
        //   FRAME 条件锚定同父类行域组），保证 frame 阶段2 同组条件同帧共现验证边界正确
        request = normalizeTagFilter(request);

        // 构建执行计划（空条件自动回退到 Metadata 源），根据 plan 中的 sourcePlans 判断策略路由
        QueryPlan plan = planBuilder.build(request);

        boolean hasMetadata = plan.sourcePlans().stream().anyMatch(s -> "metadata".equals(s.sourceName()));
        boolean hasTag = plan.sourcePlans().stream().anyMatch(s -> "tagging".equals(s.sourceName()));

        try {
            if (hasMetadata && hasTag) {
                // 策略D
                return executeTogetherMerge(request, queryId, requestId, start, plan);
            } else if (hasMetadata) {
                // 策略A: metadata-only — 走现有 adapter，内存分页
                return executeMetadataOnly(request, queryId, requestId, start, plan);
            } else if (hasTag) {
                // 策略B: tag-only — 走 TaggingSourceAdapter，分页已下推
                return executeTagOnly(request, queryId, requestId, start, plan);
            }
        } catch (ConditionValueInvalidException e) {
            // fail-closed 保险丝（A+B 方案三层联动第 3 层）：builder 绕检抛出（经数据源层豁免 +
            // 执行器透传到达此处）→ 归一为确定性 20006，不重试
            log.warn("Condition value invalid (fail-closed), rejecting query: {}", e.getMessage());
            return guardedErrorResponse(queryId, request,
                    QueryEngineErrorCodeEnum.CONDITION_RANGE_INVALID.error(e.getMessage()), start);
        }

        return emptyResponse(queryId, request.getPage(), start);
    }

    /**
     * 归一化请求 tagFilter：条件按行域分组（EGO/TARGET 范围条件归自车/参与者组，
     * FRAME 条件锚定同一级父类行域组；归一化后仅一组时数据不动，返回原请求）
     */
    private ClipQueryReqVO normalizeTagFilter(ClipQueryReqVO request) {
        List<ConditionGroupReqVO> normalized = tagFormRouter.normalizeFrameGrouping(request.getTagFilter());
        if (normalized == request.getTagFilter()) {
            return request;
        }
        return new ClipQueryReqVO(request.getCollectTime(), request.getDataset(),
                request.getMetadataFilter(), normalized, request.getResultSources(),
                request.getPage(), request.getSort(), request.getQuerySource());
    }

    @Override
    public ClipStatisticsRespVO count(ClipQueryConditionReqVO request) {
        // 条件值校验（A+B 方案，必做）：count 只取 pageInfo.total 与 sourceExecutions，
        // execute() 里的 errorInfos 被整包丢弃——不在此拦截会让 20006 静默变成 total=0
        String invalidDetail = validateConditionValues(request.getTagFilter());
        if (invalidDetail != null) {
            throw exception(CONDITION_VALUE_INVALID, invalidDetail);
        }
        // 打标来源过滤校验（与 execute 同口径）：count 丢弃 errorInfos，必须在此拦截
        String invalidResultSource = TagResultSourceCodes.firstInvalid(request.getResultSources());
        if (invalidResultSource != null) {
            log.warn("Invalid result source '{}' in count request", invalidResultSource);
            throw exception(TAG_RESULT_SOURCE_INVALID);
        }
        request.setResultSources(TagResultSourceCodes.normalize(request.getResultSources()));
        // 计数：走 execute，从 total 字段取（tag-only 路径的 total 来自 adapter 独立 COUNT 查询）；
        // total 口径与分页无关，执行请求取默认分页参数即可
        ClipQueryReqVO execRequest = new ClipQueryReqVO(request.getCollectTime(), request.getDataset(),
                request.getMetadataFilter(), request.getTagFilter(), request.getResultSources(),
                new PageReqVO(1, 20), null, null);
        ClipQueryRespVO response = execute(execRequest);
        if (response.getErrors() != null) {
            for (ErrorInfoRespVO error : response.getErrors()) {
                String errorCode = error.getErrorCode();
                if (QueryEngineErrorCodeEnum.FORM_REJECTED_CROSS_DOMAIN_OR.getValue().equals(errorCode)
                        || QueryEngineErrorCodeEnum.RESULT_SOURCE_INVALID.getValue().equals(errorCode)) {
                    throw exception(FORM_REJECTED, errorCode, error.getMessage());
                }
            }
        }
        return new ClipStatisticsRespVO(response.getPageInfo().getTotal(), response.getSourceExecutions());
    }

    @Override
    public List<String> intersectClipIds(TimeRangeReqVO collectTime, MetadataFilterReqVO metadataFilter,
                                         List<ConditionGroupReqVO> tagFilter, List<String> resultSources) {
        return intersect(collectTime, null, metadataFilter, tagFilter, resultSources, null);
    }

    @Override
    public List<String> intersectClipNoList(TimeRangeReqVO collectTime, DatasetRefReqVO dataset,
                                            MetadataFilterReqVO metadataFilter, List<ConditionGroupReqVO> tagFilter,
                                            List<String> resultSources, int maxSize) {
        return intersect(collectTime, dataset, metadataFilter, tagFilter, resultSources, maxSize);
    }

    /**
     * 交集查询入口：值/来源/协议校验与 fail-closed 归一。
     *
     * @param maxSize 结果数量上限，null 表示不限制（全量累积）
     */
    private List<String> intersect(TimeRangeReqVO collectTime, DatasetRefReqVO dataset,
                                   MetadataFilterReqVO metadataFilter, List<ConditionGroupReqVO> tagFilter,
                                   List<String> resultSources, Integer maxSize) {
        // 条件值校验（A+B 方案，必做）：注入校验独立于协议预检，非法区间值 → 明确错误 30007，
        // 不退化为空桶（统计静默归零与静默放大同属误导）
        String invalidDetail = validateConditionValues(tagFilter);
        if (invalidDetail != null) {
            throw exception(CONDITION_VALUE_INVALID, invalidDetail);
        }
        // 打标来源校验（与 execute 同口径）：非法 code 明确报错，不退化为空桶
        String invalidResultSource = TagResultSourceCodes.firstInvalid(resultSources);
        if (invalidResultSource != null) {
            log.warn("Invalid result source '{}' in intersect query", invalidResultSource);
            throw exception(TAG_RESULT_SOURCE_INVALID);
        }
        resultSources = TagResultSourceCodes.normalize(resultSources);
        String protocolReject = tagFilterFolder.validateProtocol(tagFilter);
        if (protocolReject != null) {
            throw exception(FORM_REJECTED, "20007", protocolReject);
        }
        try {
            return doIntersect(collectTime, dataset, metadataFilter, tagFilter, resultSources, maxSize);
        } catch (ConditionValueInvalidException e) {
            // fail-closed 保险丝（A+B 方案三层联动第 3 层）：builder 绕检抛出（历史任务/绕过预检）
            // → 归一为 30007，不退化为空桶
            log.warn("Condition value invalid (fail-closed) in intersect query: {}", e.getMessage());
            throw exception(CONDITION_VALUE_INVALID, e.getMessage());
        }
    }

    /**
     * 交集查询主实现——入口值校验与 fail-closed 归一由调用方承担；
     * 数据源失败（熔断/超时/异常）与 dt 缺失一律抛错中止，绝不返回部分/空结果。
     * maxSize 非 null 时，累积达到上限立即停止拉取后续批次，返回前 maxSize 条。
     */
    private List<String> doIntersect(TimeRangeReqVO collectTime, DatasetRefReqVO dataset,
                                     MetadataFilterReqVO metadataFilter, List<ConditionGroupReqVO> tagFilter,
                                     List<String> resultSources, Integer maxSize) {
        if (maxSize != null && maxSize <= 0) {
            return List.of();
        }
        // 过渡期使用：根据条件类型选择不同策略路径，全部返回交集 clipIds（仅 maxSize 触达时截断）
        String requestId = QueryIdGenerator.generateRequestId();
        // 无分页限制，固定批次大小（不超过 PageReqVO pageSize 上限 5000）；有上限时批次不超过上限
        int batchLimit = maxSize == null ? 3000 : Math.min(3000, maxSize);

        // v4（2.10 前置）：tagFilter 按行域归一化分组（EGO/TARGET 范围条件归自车/参与者组，
        //   FRAME 条件锚定同父类行域组），保证 frame 阶段2 同组条件同帧共现验证边界正确
        tagFilter = tagFormRouter.normalizeFrameGrouping(tagFilter);

        ClipQueryReqVO queryReq = new ClipQueryReqVO(collectTime, dataset, metadataFilter, tagFilter, resultSources,
                new PageReqVO(1, batchLimit), null, null);
        QueryPlan plan = planBuilder.build(queryReq);

        boolean hasMetadata = plan.sourcePlans().stream().anyMatch(s -> "metadata".equals(s.sourceName()));
        boolean hasTag = plan.sourcePlans().stream().anyMatch(s -> "tagging".equals(s.sourceName()));

        // 预检：协议拒绝（20007）与 dt 缺失（R1）——直接抛错，绝不执行任何标签查询
        if (hasTag) {
            String precheck = precheckTagQuery(tagFilter, collectTime);
            if (precheck != null) {
                if (precheck.startsWith("20007:")) {
                    throw exception(FORM_REJECTED, "20007", precheck.substring("20007:".length()));
                }
                throw exception(MISSING_COLLECT_TIME);
            }
        }
        // 有序去重：保持 tagging 批次 ASC 顺序，contains 为 O(1)（全量累积可达数十万条）
        Set<String> accumulatedClipIds = new LinkedHashSet<>();

        if (hasMetadata && hasTag) {
            // combined: 策略D — SelectDB 标签过滤优先 → PG metadata 验证，循环累积全部交集结果
            QueryContext context = new QueryContext(requestId, collectTime, dataset, metadataFilter, tagFilter,
                    resultSources, new PageReqVO(1, batchLimit), null, null, DirectionEnum.NEXT);

            while (true) {
                // Step 1: SelectDB 标签过滤 + 游标分页（熔断守卫）
                queryExecutor.executeAppointPlan(plan, context, "tagging");
                SourceQueryResult tagResult = safeSourceResult(context, "tagging");
                if (tagResult == null) {
                    throw exception(CLIP_INTERSECT_QUERY_FAILED, "tagging 熔断/超时/异常");
                }
                List<String> tagBatch = tagResult.clipIds();
                if (tagBatch.isEmpty()) {
                    break; // 数据耗尽
                }

                // Step 1.5: 游标推进（必须用阶段1 末条，frame 收窄会改变末条导致游标回退死循环）
                context.updateLoopCursor(tagBatch.get(tagBatch.size() - 1));

                // Step 2: metadata 验证
                context.updateClipIds(tagBatch);
                queryExecutor.executeAppointPlan(plan, context, "metadata");
                SourceQueryResult metadataResult = safeSourceResult(context, "metadata");
                if (metadataResult == null) {
                    throw exception(CLIP_INTERSECT_QUERY_FAILED, "metadata 熔断/超时/异常");
                }
                // Step 3: 累积 + 去重——顺序以 tagging 批次为基准：metadata 验证模式下 PG 无
                //   ORDER BY，返回顺序不可依赖，仅取通过集合按 tagBatch ASC 重排；
                //   本批全被 metadata 过滤时不累积，仍走 Step 4 判断，后续批次可能仍有匹配
                Set<String> verified = new HashSet<>(metadataResult.clipIds());
                for (String id : tagBatch) {
                    if (verified.contains(id)) {
                        accumulatedClipIds.add(id);
                    }
                }

                // Step 4: 退出条件（游标已通过 context.updateLoopCursor 推进）
                if (maxSize != null && accumulatedClipIds.size() >= maxSize) {
                    break; // 达到上限：剩余结果对调用方无意义，立即停止拉取
                }
                if (tagBatch.size() < batchLimit) {
                    break; // 数据耗尽
                }
            }
        } else if (hasMetadata) {
            // 仅 metadata: 游标分页循环取全部（分批拉取，防止一次性数据量过大）
            QueryContext context = new QueryContext(requestId, collectTime, dataset, metadataFilter, null,
                    null, new PageReqVO(1, batchLimit), null);
            List<String> metadataClipIds = collectAllMetadataClipIds(plan, context, maxSize);
            if (metadataClipIds == null) {
                throw exception(CLIP_INTERSECT_QUERY_FAILED, "metadata 熔断/超时/异常");
            }
            accumulatedClipIds.addAll(metadataClipIds);
        } else if (hasTag) {
            // 仅 tag: 参照 executeTagOnly — 循环取全部（无分页限制）
            // v4（R1）：collectTime 独立传递，标签查询据此派生 dt 分区范围
            QueryContext context = new QueryContext(requestId, collectTime, dataset, metadataFilter, tagFilter,
                    resultSources, new PageReqVO(1, batchLimit), null, null, DirectionEnum.NEXT);

            while (true) {
                queryExecutor.executeAppointPlan(plan, context, "tagging");
                SourceQueryResult tagResult = safeSourceResult(context, "tagging");
                if (tagResult == null) {
                    throw exception(CLIP_INTERSECT_QUERY_FAILED, "tagging 熔断/超时/异常");
                }
                List<String> tagBatch = tagResult.clipIds();
                if (tagBatch.isEmpty()) {
                    break; // 数据耗尽
                }

                // 累积 + 去重（游标推进用阶段1 末条）
                accumulatedClipIds.addAll(tagBatch);

                // 更新游标
                context.updateLoopCursor(tagBatch.get(tagBatch.size() - 1));

                // 退出条件：达到上限立即停止，否则看本批是否取空
                if (maxSize != null && accumulatedClipIds.size() >= maxSize) {
                    break; // 达到上限：剩余结果对调用方无意义，立即停止拉取
                }
                if (tagBatch.size() < batchLimit) {
                    break; // 数据耗尽
                }
            }
        }

        List<String> result = new ArrayList<>(accumulatedClipIds);
        if (maxSize != null && result.size() > maxSize) {
            return new ArrayList<>(result.subList(0, maxSize));
        }
        return result;
    }

    // ==================== 策略路径 ====================

    /**
     * 策略D: SelectDB 标签过滤优先 → PG metadata 验证 → 循环累积至 pageSize + look-ahead
     * <p>
     * 每次从 SelectDB v_tag_clip_detail 按 tag 条件 + 游标取 batchLimit 条（max(pageSize*2, 500)），
     * 再到 PG dm_clip 按 metadata 条件验证过滤，
     * 不足目标条数时以最后一条 clipId 为游标继续循环。
     * 双向游标：首批用外部翻页锚点（严格 > / <），后续循环用内部游标（含等号 >= / <=，
     * 边界重复行去重兜底）；PREV 批次由 adapter 反转为 ASC，此处推进条取批次首条，
     * 且新批次前插累积（PREV 批次 clipId 更小，前插才能保持整体 ASC）。
     * 顺序契约：结果顺序以 SelectDB 标签批次 ASC 为唯一基准——metadata 仅做通过/不通过验证
     * （IN 验证模式下 PG 查询无 ORDER BY，返回顺序由执行计划决定不可依赖），累积时取其
     * 通过集合按 tagBatch 顺序重排，保证页内顺序与锚点（firstClipId/lastClipId）语义正确。
     * <p>
     * 分页判定（look-ahead）：本方法不做全量 COUNT，无法给出全局总数，故 total 取本页实际
     * 条数、totalPages 恒为 0；翻页只依赖 hasMore / hasPrev + firstClipId / lastClipId。
     * hasMore（NEXT 方向）/ hasPrev（PREV 方向）由「累积数是否超出 pageSize」探测得出，
     * 反方向则由「本次请求是否带翻页锚点」判定。
     * 熔断仅覆盖查询步骤，数据组装（detailFetcher.fetch）不受熔断影响。
     */
    private ClipQueryRespVO executeTogetherMerge(ClipQueryReqVO request, String queryId,
                                              String requestId, long start, QueryPlan plan) {
        int pageSize = request.getPage().getPageSize();
        int batchLimit = Math.max(pageSize * 2, 500);
        // look-ahead 目标：多累积若干条用于探测下一页/上一页是否存在，响应前截断到 pageSize
        int fetchTarget = pageSize + LOOK_AHEAD_SIZE;

        // 预检：协议拒绝（20007）与 dt 缺失（R1）——直接返回错误，不执行任何查询
        String precheck = precheckTagQuery(request.getTagFilter(), request.getCollectTime());
        if (precheck != null) {
            return guardedErrorResponse(queryId, request, precheck, start);
        }
        List<String> accumulatedClipIds = new ArrayList<>();
        List<SourceExecutionDetailRespVO> executionDetails = new ArrayList<>();
        List<String> errors = new ArrayList<>();
        DirectionEnum direction = request.getPage().getDirection();
        String pageCursor = request.getPage().anchorClipId();
        // 执行明细在 context 中随循环累积；多轮循环时同一源会追加多条记录，
        // 此处按 sourceName 去重（LinkedHashMap 覆盖保留最后一次执行记录），保证每种源一条
        Map<String, SourceExecutionDetailRespVO> dedupedDetails = new LinkedHashMap<>();

        // 构建上下文（首批用外部翻页锚点，循环推进后切换内部游标）
        QueryContext context = new QueryContext(
                requestId, request.getCollectTime(), request.getDataset(), request.getMetadataFilter(), request.getTagFilter(),
                request.getResultSources(), new PageReqVO(1, batchLimit), request.getSort(), pageCursor, direction);

        // ---- 循环查询 ----
        while (accumulatedClipIds.size() < fetchTarget) {
            // Step 1: SelectDB 标签过滤 + 游标分页（熔断守卫）
            // tag查询执行
            queryExecutor.executeAppointPlan(plan, context, "tagging");
            // 熔断开启时 executeAppointPlan 提前返回、不追加 detail，故用 ifPresent 安全取值
            context.executionDetails().stream()
                    .filter(e -> e.getSourceName().equals("tagging"))
                    .reduce((first, second) -> second)
                    .ifPresent(detail -> dedupedDetails.put("tagging", detail));
            errors.addAll(context.errors());

            SourceQueryResult tagResult = safeSourceResult(context, "tagging");
            if (tagResult == null) {
                break; // 熔断/超时/源异常：停止查询
            }
            List<String> tagBatch = tagResult.clipIds();
            if (tagBatch.isEmpty()) {
                break; // 数据耗尽
            }
            boolean tagExhausted = tagBatch.size() < batchLimit;

            // Step 1.5: 游标推进（必须用阶段1 批次边界，frame 收窄会改变边界导致游标回退死循环）
            //   NEXT 推进用批次末条（ASC 最大）；PREV 推进用批次首条（ASC 最小，adapter 已反转为 ASC）
            context.updateLoopCursor(direction == DirectionEnum.PREV
                    ? tagBatch.get(0) : tagBatch.get(tagBatch.size() - 1));

            // Step 2: metadata 验证
            context.updateClipIds(tagBatch);
            queryExecutor.executeAppointPlan(plan, context, "metadata");
            context.executionDetails().stream()
                    .filter(e -> e.getSourceName().equals("metadata"))
                    .reduce((first, second) -> second)
                    .ifPresent(detail -> dedupedDetails.put("metadata", detail));
            errors.addAll(context.errors());

            SourceQueryResult metadataResult = safeSourceResult(context, "metadata");
            if (metadataResult == null) {
                break; // 熔断/超时/源异常：停止查询
            }
            List<String> metadataClipIds = metadataResult.clipIds();
            if (metadataClipIds.isEmpty()) {
                if (tagExhausted) {
                    break; // 本批无满足 metadata 条件的记录且阶段1 已耗尽
                }
                continue; // 仅本批被 metadata 过滤空，游标已推进，取下一批（不可视为数据耗尽）
            }

            // Step 3: 累积 + 去重——顺序以 tagging 批次为唯一基准：metadata 验证模式（clipIds 非空）
            //   下 PG 查询无 ORDER BY，返回顺序由执行计划决定不可依赖，只取其通过集合，按 tagBatch
            //   ASC 顺序重排累积，保证页内顺序与锚点（firstClipId/lastClipId）语义正确；
            //   PREV 时新批次 clipId 更小，前插以保持累积整体 ASC
            Set<String> verified = new HashSet<>(metadataClipIds);
            List<String> roundIds = new ArrayList<>();
            for (String id : tagBatch) {
                if (accumulatedClipIds.size() + roundIds.size() >= fetchTarget) {
                    break;
                }
                if (verified.contains(id) && !accumulatedClipIds.contains(id) && !roundIds.contains(id)) {
                    roundIds.add(id);
                }
            }
            if (direction == DirectionEnum.PREV) {
                accumulatedClipIds.addAll(0, roundIds);
            } else {
                accumulatedClipIds.addAll(roundIds);
            }

            // Step 4: 退出条件
            if (tagExhausted) {
                break; // 数据耗尽
            }
        }

        executionDetails.addAll(dedupedDetails.values());

        // ---- look-ahead 判定 + 截断到 pageSize ----
        // 累积数超出 pageSize ⇒ 当前翻页方向上还有数据；多出的条数仅用于探测，不返回给前端
        boolean overflow = accumulatedClipIds.size() > pageSize;
        // 本次请求带锚点（非空）⇒ 来源页存在 ⇒ 反方向必然还有数据
        //   前端首页请求可能传空字符串锚点，null 判断不足以识别"未翻页"，否则第一页也能点"上一页"
        boolean pagedIn = pageCursor != null && !pageCursor.isBlank();
        List<String> pageClipIds = accumulatedClipIds;
        if (overflow) {
            // NEXT：多出的在尾部（clipId 更大）；PREV：多出的在头部（clipId 更小，离锚点更远）
            pageClipIds = direction == DirectionEnum.PREV
                    ? accumulatedClipIds.subList(accumulatedClipIds.size() - pageSize, accumulatedClipIds.size())
                    : accumulatedClipIds.subList(0, pageSize);
        }
        boolean hasMore = direction == DirectionEnum.PREV ? pagedIn : overflow;
        boolean hasPrev = direction == DirectionEnum.PREV ? overflow : pagedIn;

        // ---- 数据组装（不参与熔断） ----
        List<ClipRespVO> clips = detailFetcher.fetchByClipNo(pageClipIds, request.getDataset(), request.getQuerySource());

        // 语义A：策略D 无全量 COUNT，total 取本页实际条数，totalPages 无意义置 0，
        // 前端翻页只依赖 hasMore / hasPrev + firstClipId / lastClipId
        long total = clips.size();
        // 锚点取本页 clipId 边界（与 SelectDB clip_id 游标同源，保证回传后可直接续翻）
        PageInfoRespVO pageInfo = new PageInfoRespVO(request.getPage().getPageNum(), pageSize, total, 0, hasMore,
                pageClipIds.isEmpty() ? null : pageClipIds.get(0),
                pageClipIds.isEmpty() ? null : pageClipIds.get(pageClipIds.size() - 1),
                hasPrev);

        long cost = System.currentTimeMillis() - start;
        metricsRecorder.record(queryId, requestId, cost, "full", executionDetails, total, errors);

        ClipQueryRespVO response = new ClipQueryRespVO(queryId, clips, pageInfo, executionDetails,
                errors.stream()
                        .map(e -> new ErrorInfoRespVO(QueryEngineErrorCodeEnum.resolveCode(e), e, resolveErrorMessage(e)))
                        .toList(),
                List.of());
        // 回填首批标签查询 SQL（仅 sql-trace-enabled 开启且已执行标签查询时非空）
        response.setTagQuerySql(context.tagQuerySql());
        return response;
    }

    /**
     * 从 context 中安全获取单源查询结果
     * <p>
     * 熔断开启时 executeAppointPlan 不写入 sourceResults（get 返回 null），
     * 超时/源异常时结果携带错误标记；以上均视为查询失败，返回 null。
     */
    private SourceQueryResult safeSourceResult(QueryContext context, String sourceName) {
        SourceQueryResult result = context.sourceResults().get(sourceName);
        if (result == null || result.isTimeout() || result.errorMsg() != null) {
            return null;
        }
        return result;
    }

    /**
     * 仅 metadata 源：游标分页循环取全部 clipIds（分批拉取，防止一次性数据量过大）
     * <p>
     * 批大小取 context.page().pageSize()（LIMIT 已由 MetadataSourceAdapter 下推），
     * 每批以最后一条 clipId 为游标推进；失败（熔断/超时/源异常）时返回 null。
     * maxSize 非 null 时累积达到上限立即返回，不再拉取后续批次。
     */
    private List<String> collectAllMetadataClipIds(QueryPlan plan, QueryContext context, Integer maxSize) {
        List<String> accumulated = new ArrayList<>();
        while (true) {
            queryExecutor.executeAppointPlan(plan, context, "metadata");
            SourceQueryResult result = safeSourceResult(context, "metadata");
            if (result == null) {
                return null; // 熔断/超时/源异常：停止查询
            }
            List<String> clipIds = result.clipIds();
            if (clipIds.isEmpty()) {
                return accumulated; // 数据耗尽
            }

            // 累积 + 去重（clip_id >= 游标 使下一批首条与上一批末条重复）
            for (String id : clipIds) {
                if (!accumulated.contains(id)) {
                    accumulated.add(id);
                }
                if (maxSize != null && accumulated.size() >= maxSize) {
                    return accumulated; // 达到上限：立即返回，不再拉取后续批次
                }
            }

            // 更新游标
            context.updateLoopCursor(clipIds.get(clipIds.size() - 1));

            // 退出条件
            if (clipIds.size() < context.page().getPageSize()) {
                return accumulated; // 数据耗尽
            }
        }
    }

    /**
     * 策略A: metadata-only — 走现有 adapter，内存分页
     */
    private ClipQueryRespVO executeMetadataOnly(ClipQueryReqVO request, String queryId,
                                                   String requestId, long start, QueryPlan plan) {
        QueryContext context = new QueryContext(requestId, request.getCollectTime(), request.getDataset(), request.getMetadataFilter(),
                null, null, request.getPage(), request.getSort());

        queryExecutor.execute(plan, context);

        if (!context.errors().isEmpty()) {
            long cost = System.currentTimeMillis() - start;
            metricsRecorder.record(queryId, requestId, cost, "errors", context.executionDetails(), 0, context.errors());

            return errorResponse(queryId, context, start);
        }

        // metadata 是单源，直接取结果
        SourceQueryResult result = context.sourceResults().values().stream()
                .findFirst().orElse(SourceQueryResult.empty(0));
        // H27：源侧异常不得静默吞掉（否则本页结果偏少/为空会被当作“最后一页”提前收尾）
        if (result.isTimeout() || result.errorMsg() != null) {
            String error = result.isTimeout()
                    ? QueryEngineErrorCodeEnum.SOURCE_TIMEOUT.error("metadata")
                    : QueryEngineErrorCodeEnum.SOURCE_UNAVAILABLE.error("metadata");
            return guardedErrorResponse(queryId, request, error, start);
        }

        List<String> allClipIds = result.clipIds();
        long hitCount = result.hitCount();
        long total = result.totalCount();

        // 内存分页
        PageReqVO page = request.getPage();
        int pageNum = page.getPageNum();
        int pageSize = page.getPageSize();
        DirectionEnum direction = page.getDirection();

        // look-ahead 探测（与策略D对齐）：adapter 的 LIMIT 已放大 LOOK_AHEAD_SIZE，
        // 返回条数超出 pageSize 即当前方向还有数据（游标语义的 hasMore，非 pageNum < totalPages）
        boolean overflow = allClipIds.size() > pageSize;
        // 方向感知截断（与策略D对齐）：PREV 批次 adapter 已反转为 ASC，多出的在头部（离锚点更远）取尾部；
        // NEXT 多出的在尾部取头部
        List<String> pageClipIds = overflow
                ? (direction == DirectionEnum.PREV
                        ? allClipIds.subList(allClipIds.size() - pageSize, allClipIds.size())
                        : allClipIds.subList(0, pageSize))
                : allClipIds;
        // hasMore / hasPrev 方向感知（与策略D对齐）：带锚点（非空）⇒ 来源页存在 ⇒ 反方向必然还有数据
        String pageCursor = page.anchorClipId();
        boolean pagedIn = pageCursor != null && !pageCursor.isBlank();
        boolean hasMore = direction == DirectionEnum.PREV ? pagedIn : overflow;
        boolean hasPrev = direction == DirectionEnum.PREV ? overflow : pagedIn;

        List<ClipRespVO> clips = detailFetcher.fetchByClipNo(pageClipIds, request.getDataset(), request.getQuerySource());
        int totalPages = (int) Math.ceil((double) total / pageSize);

        long cost = System.currentTimeMillis() - start;
        metricsRecorder.record(queryId, requestId, cost, "metadata_only",
                context.executionDetails(), hitCount, context.errors());

        // H27：错误上报与策略D/errorResponse 对齐（正常路径 errors 为空，防御性保留）
        List<ErrorInfoRespVO> errorInfos = context.errors().stream()
                .map(e -> new ErrorInfoRespVO(QueryEngineErrorCodeEnum.resolveCode(e), e, resolveErrorMessage(e)))
                .toList();

        return new ClipQueryRespVO(queryId, clips,
                new PageInfoRespVO(pageNum, pageSize, total, totalPages, hasMore,
                        pageClipIds.isEmpty() ? null : pageClipIds.get(0),
                        pageClipIds.isEmpty() ? null : pageClipIds.get(pageClipIds.size() - 1),
                        hasPrev),
                context.executionDetails(), errorInfos, List.of());
    }

    /**
     * 策略B: tag-only — 走 TaggingSourceAdapter（统一宽表单次查询），分页已下推
     * <p>
     * 预检协议拒绝（20007）与 dt 缺失（R1）。total 来自 adapter 的独立
     * COUNT(DISTINCT clip_id) 查询（窗口函数值仅随分页附带，不作为真实总数）。
     */
    private ClipQueryRespVO executeTagOnly(ClipQueryReqVO request, String queryId,
                                              String requestId, long start, QueryPlan plan) {
        // 预检：协议拒绝（20007）与 dt 缺失（R1）——直接返回错误，不执行任何查询
        String precheck = precheckTagQuery(request.getTagFilter(), request.getCollectTime());
        if (precheck != null) {
            return guardedErrorResponse(queryId, request, precheck, start);
        }
        // v4（R1）：collectTime 独立传递，标签查询据此派生 dt 分区范围
        QueryContext context = new QueryContext(requestId, request.getCollectTime(), request.getDataset(), request.getMetadataFilter(),
                request.getTagFilter(), request.getResultSources(), request.getPage(), request.getSort());

        queryExecutor.execute(plan, context);

        if (!context.errors().isEmpty()) {
            long cost = System.currentTimeMillis() - start;
            metricsRecorder.record(queryId, requestId, cost, "errors", context.executionDetails(), 0, context.errors());

            ClipQueryRespVO response = errorResponse(queryId, context, start);
            // 回填首批标签查询 SQL（仅 sql-trace-enabled 开启且已执行标签查询时非空）
            response.setTagQuerySql(context.tagQuerySql());
            return response;
        }

        // tag 是单源，直接取结果（分页已由 TaggingSourceAdapter 下推）
        SourceQueryResult result = context.sourceResults().values().stream()
                .findFirst().orElse(SourceQueryResult.empty(0));
        // H27：源侧异常不得静默吞掉（否则本页结果偏少/为空会被当作“最后一页”提前收尾）
        if (result.isTimeout() || result.errorMsg() != null) {
            String error = result.isTimeout()
                    ? QueryEngineErrorCodeEnum.SOURCE_TIMEOUT.error("tagging")
                    : QueryEngineErrorCodeEnum.SOURCE_UNAVAILABLE.error("tagging");
            ClipQueryRespVO response = guardedErrorResponse(queryId, request, error, start);
            response.setTagQuerySql(context.tagQuerySql());
            return response;
        }

        List<String> clipIds = result.clipIds();
        long hitCount = result.hitCount();
        long total = result.totalCount(); // 来自 TaggingSourceAdapter.doCount 的独立 COUNT(DISTINCT clip_id) 查询

        // look-ahead 截断（与策略D对齐）：adapter 的 LIMIT 已放大 LOOK_AHEAD_SIZE，
        // 收窄/集合差只减不增且不改变 ASC 顺序；返回条数超出 pageSize 即当前方向还有数据
        PageReqVO page = request.getPage();
        int pageNum = page.getPageNum();
        int pageSize = page.getPageSize();
        DirectionEnum direction = page.getDirection();
        boolean overflow = clipIds.size() > pageSize;
        // 方向感知截断（与策略D对齐）：PREV 批次 adapter 已反转为 ASC，多出的在头部（离锚点更远）取尾部；
        // NEXT 多出的在尾部取头部
        List<String> pageClipIds = overflow
                ? (direction == DirectionEnum.PREV
                        ? clipIds.subList(clipIds.size() - pageSize, clipIds.size())
                        : clipIds.subList(0, pageSize))
                : clipIds;
        // hasMore / hasPrev 方向感知（与策略D对齐）：带锚点（非空）⇒ 来源页存在 ⇒ 反方向必然还有数据
        String pageCursor = page.anchorClipId();
        boolean pagedIn = pageCursor != null && !pageCursor.isBlank();
        boolean hasMore = direction == DirectionEnum.PREV ? pagedIn : overflow;
        boolean hasPrev = direction == DirectionEnum.PREV ? overflow : pagedIn;

        List<ClipRespVO> clips = detailFetcher.fetchByClipNo(pageClipIds, request.getDataset(), request.getQuerySource());
        int totalPages = (int) Math.ceil((double) total / pageSize);

        long cost = System.currentTimeMillis() - start;
        metricsRecorder.record(queryId, requestId, cost, "tag_only",
                context.executionDetails(), hitCount, context.errors());

        // H27：错误上报与策略D/errorResponse 对齐（正常路径 errors 为空，防御性保留）
        List<ErrorInfoRespVO> errorInfos = context.errors().stream()
                .map(e -> new ErrorInfoRespVO(QueryEngineErrorCodeEnum.resolveCode(e), e, resolveErrorMessage(e)))
                .toList();

        ClipQueryRespVO response = new ClipQueryRespVO(queryId, clips,
                new PageInfoRespVO(pageNum, pageSize, total, totalPages, hasMore,
                        pageClipIds.isEmpty() ? null : pageClipIds.get(0),
                        pageClipIds.isEmpty() ? null : pageClipIds.get(pageClipIds.size() - 1),
                        hasPrev),
                context.executionDetails(), errorInfos, List.of());
        response.setTagQuerySql(context.tagQuerySql());
        return response;
    }

    // ==================== 辅助方法 ====================

    /**
     * 条件值合法性校验（NUMBER 区间 A+B 方案）：无条件在
     * {@link #execute} / {@link #count} / {@link #intersectClipIds} / {@link #intersectClipNoList} 顶层入口执行，
     * 返回首个非法定位明细（null = 全部通过）。
     * <p>
     * 不寄生进 {@link #precheckTagQuery}——后者语义是「标签查询协议预检」，把值合法性塞进去
     * 会在后续重构中再次被误伤。校验细节见 {@link ConditionRange#validateFilter}。
     */
    private String validateConditionValues(List<ConditionGroupReqVO> tagFilter) {
        return ConditionRange.validateFilter(tagFilter);
    }

    // ==================== 标签查询预检（协议 / 跨行域 / dt） ====================

    /**
     * 预检：协议拒绝（20007）与 dt 缺失（R1）
     * <p>
     * 在 executeTagOnly / executeTogetherMerge / intersectClipIds / intersectClipNoList 入口调用，
     * 命中拒绝条件时直接返回错误响应，绝不执行任何标签查询
     * （QueryExecutor 会把 adapter 错误归一化为 source_unavailable 丢失语义，故必须引擎预检拦截）。
     * <p>
     * 20007（joiner 协议 / 跨行域 OR，设计文档 §4.2/§4.3/§5.7）：先协议校验、再左结合折叠，
     * 跨行域校验在折叠后的树上判定（§5.7，折叠不改变组内结构）。
     *
     * @return 非空表示拒绝原因（错误串："20007:reason" / "missing_collect_time:reason"），
     *         null 表示可通过
     */
    private String precheckTagQuery(List<ConditionGroupReqVO> tagFilter, TimeRangeReqVO collectTime) {
        // joiner 协议校验（§4.2）：仅顶层组合法，嵌套子组出现即拒绝 20007
        String protocolReject = tagFilterFolder.validateProtocol(tagFilter);
        if (protocolReject != null) {
            return QueryEngineErrorCodeEnum.FORM_REJECTED_CROSS_DOMAIN_OR.error(protocolReject);
        }
        // 顶层左结合折叠（§4.2）：无 OR joiner 时原样返回（同一性，向后兼容）
        List<ConditionGroupReqVO> foldedTagFilter = tagFilterFolder.fold(tagFilter);
        // 跨行域 OR 行域一致性校验（§4.3 / §5.7）：Phase 1 拒绝 20007，Phase 2 放开为 UNION 编译
        String crossDomainReject = tagFormRouter.validateCrossDomainOr(foldedTagFilter);
        if (crossDomainReject != null) {
            return crossDomainReject;
        }
        // dt 缺失拒绝（R1）：不进入熔断失败计数
        DtRange dtRange = dtRangeResolver.resolve(collectTime);
        if (dtRange == null) {
            return QueryEngineErrorCodeEnum.DT_MISSING.error("缺少采集时间范围（collectTime），无法派生 dt 分区，已拒绝标签查询（R1）");
        }
        return null;
    }

    private ClipQueryRespVO emptyResponse(String queryId, PageReqVO page, long start) {
        return new ClipQueryRespVO(queryId, List.of(),
                new PageInfoRespVO(1, page != null ? page.getPageSize() : 20, 0, 0, false),
                List.of(), List.of(), List.of());
    }

    private ClipQueryRespVO errorResponse(String queryId, QueryContext context, long start) {
        List<ErrorInfoRespVO> errorInfos = context.errors().stream()
                .map(e -> new ErrorInfoRespVO(QueryEngineErrorCodeEnum.resolveCode(e), e, resolveErrorMessage(e)))
                .toList();
        return new ClipQueryRespVO(queryId, List.of(),
                new PageInfoRespVO(1, context.page().getPageSize(), 0, 0, false),
                context.executionDetails(), errorInfos, List.of());
    }

    /**
     * 守卫失败或执行异常时构造错误响应，并记录 metrics（与兄弟路径错误分支对齐）
     */
    private ClipQueryRespVO guardedErrorResponse(String queryId, ClipQueryReqVO request,
                                                    String error, long start) {
        List<ErrorInfoRespVO> errorInfos = List.of(
                new ErrorInfoRespVO(QueryEngineErrorCodeEnum.resolveCode(error), error, resolveErrorMessage(error)));
        long cost = System.currentTimeMillis() - start;
        metricsRecorder.record(queryId, QueryIdGenerator.generateRequestId(),
                cost, "errors", List.of(), 0, List.of(error));
        return new ClipQueryRespVO(queryId, List.of(),
                new PageInfoRespVO(1, request.getPage().getPageSize(), 0, 0, false),
                List.of(), errorInfos, List.of());
    }

    /**
     * 错误串 → 对外文案：数据源类错误按前缀取数据源名套模板；形态拒绝（20004/20005）冒号后即产品文案；
     * 区间值非法（20006）在定位明细前补产品文案前缀；dt 缺失的错误串本身已是完整文案（含前缀），
     * 原样透出以保持既有响应不变。
     */
    private String resolveErrorMessage(String error) {
        QueryEngineErrorCodeEnum matched = QueryEngineErrorCodeEnum.matchError(error).orElse(null);
        if (matched == null || !matched.hasDetail(error)) {
            return error;
        }
        String detail = matched.detail(error);
        return switch (matched) {
            case SOURCE_TIMEOUT -> "数据源 " + detail + " 查询超时";
            case SOURCE_CIRCUIT_OPEN -> "数据源 " + detail + " 熔断开启";
            case SOURCE_UNAVAILABLE -> "数据源 " + detail + " 不可用";
            case FORM_REJECTED_OR_NEGATION, FORM_REJECTED_FRAME_DRIVEN, FORM_REJECTED_CROSS_DOMAIN_OR -> detail;
            case RESULT_SOURCE_INVALID -> detail;
            case CONDITION_RANGE_INVALID -> "标签条件区间值非法：" + detail;
            default -> error;
        };
    }
}
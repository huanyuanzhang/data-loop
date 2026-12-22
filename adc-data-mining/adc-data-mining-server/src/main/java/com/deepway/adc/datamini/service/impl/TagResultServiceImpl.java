package com.deepway.adc.datamini.service.impl;

import com.deepway.adc.datamini.service.TagResultService;
import com.deepway.adc.framework.common.util.json.JsonUtils;
import com.deepway.adc.datamini.controller.vo.tag.TagResultPageReqVO;
import com.deepway.adc.datamini.controller.vo.tag.TagResultPageRespVO;
import com.deepway.adc.datamini.controller.vo.tag.TagResultRespVO;
import com.deepway.adc.datamini.controller.vo.tag.TagResultSaveReqVO;
import com.deepway.adc.datamini.controller.vo.tag.TagResultSourceSimpleRespVO;
import com.deepway.adc.datamini.dal.dataobject.tag.TagCategoryDO;
import com.deepway.adc.datamini.dal.dataobject.tag.TagDefinitionDO;
import com.deepway.adc.datamini.dal.dataobject.tag.TagResultDO;
import com.deepway.adc.datamini.dal.dataobject.tag.TagTreeVersionDO;
import com.deepway.adc.datamini.repository.tag.TagCategoryRepository;
import com.deepway.adc.datamini.repository.tag.TagDefinitionRepository;
import com.deepway.adc.datamini.repository.tag.TagResultPageSlice;
import com.deepway.adc.datamini.repository.tag.TagResultRepository;
import com.deepway.adc.datamini.repository.tag.TagTreeVersionRepository;
import com.deepway.adc.datamini.repository.query.tag.TagResultQuery;
import com.deepway.adc.datamini.enums.TagResultSourceEnum;
import com.deepway.adc.datamini.enums.tag.TagEnableStatusEnum;
import com.deepway.adc.datamini.enums.tag.TagResultPageDirectionEnum;
import com.deepway.adc.datamini.enums.tag.TagResultStatusEnum;
import com.deepway.adc.datamini.enums.tag.TagValueTypeEnum;
import com.deepway.adc.datamini.service.support.TagDraftManager;
import com.deepway.adc.datamini.service.support.TagResultCursor;
import com.deepway.adc.datamini.service.support.TagResultPersistenceWorker;
import com.deepway.adc.datamini.service.support.TagTreeSnapshotIndex;
import jakarta.annotation.Resource;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.validation.annotation.Validated;

import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collection;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionException;
import java.util.concurrent.Executor;

import static com.deepway.adc.framework.common.exception.util.ServiceExceptionUtil.exception;
import static com.deepway.adc.datamini.enums.ErrorCodeConstants.TAG_RESULT_CONFIDENCE_INVALID;
import static com.deepway.adc.datamini.enums.ErrorCodeConstants.TAG_RESULT_DEFINITION_OFFLINE;
import static com.deepway.adc.datamini.enums.ErrorCodeConstants.TAG_RESULT_QUERY_TIME_RANGE_INVALID;
import static com.deepway.adc.datamini.enums.ErrorCodeConstants.TAG_RESULT_QUERY_TIME_RANGE_TOO_LARGE;
import static com.deepway.adc.datamini.enums.ErrorCodeConstants.TAG_RESULT_QUERY_TIME_REQUIRED;
import static com.deepway.adc.datamini.enums.ErrorCodeConstants.TAG_RESULT_SOURCE_INVALID;
import static com.deepway.adc.datamini.enums.ErrorCodeConstants.TAG_RESULT_TAGGER_KEY_INVALID;
import static com.deepway.adc.datamini.enums.ErrorCodeConstants.TAG_RESULT_TIME_RANGE_INVALID;
import static com.deepway.adc.datamini.enums.ErrorCodeConstants.TAG_RESULT_VALUE_INVALID;
import static com.deepway.adc.datamini.service.support.TagResultConcurrencyConstants.PARALLEL_THRESHOLD;
import static com.deepway.adc.datamini.service.support.TagResultConcurrencyConstants.PERSISTENCE_EXECUTOR_BEAN_NAME;
import static com.deepway.adc.datamini.service.support.TagResultConcurrencyConstants.PERSISTENCE_THREADS;
import static com.deepway.adc.datamini.service.support.TagResultConcurrencyConstants.PREPARE_CHUNK_SIZE;
import static com.deepway.adc.datamini.service.support.TagResultConcurrencyConstants.PREPARE_EXECUTOR_BEAN_NAME;

/**
 * 实体标签结果 Service 实现。
 *
 * <p>标签结果引用当前发布表中的定义，并记录创建时的标签树版本号，避免草稿标签被提前使用。</p>
 */
@Service
@Validated
@Slf4j
public class TagResultServiceImpl implements TagResultService {

    @Resource
    private TagResultRepository tagResultRepository;
    @Resource
    private TagDefinitionRepository tagDefinitionRepository;
    @Resource
    private TagCategoryRepository tagCategoryRepository;
    @Resource
    private TagTreeVersionRepository tagTreeVersionRepository;
    @Resource
    private TagDraftManager tagDraftManager;
    @Resource
    private TagResultPersistenceWorker tagResultPersistenceWorker;
    @Resource(name = PREPARE_EXECUTOR_BEAN_NAME)
    private Executor tagResultPrepareExecutor;
    @Resource(name = PERSISTENCE_EXECUTOR_BEAN_NAME)
    private Executor tagResultPersistenceExecutor;

    /**
     * 批量创建标签结果；每条结果都按当前发布标签定义独立校验。
     */
    @Override
    public void createResults(List<TagResultSaveReqVO> tagResultSaveReqVOList) {
        long requestStartNanos = System.nanoTime();
        // 临时过滤：CLIP 实体上 targetId 为空的 AUTOLABEL 结果直接丢弃，不入库。
        List<TagResultSaveReqVO> filteredTagResultList = tagResultSaveReqVOList.stream()
                .filter(tagResultSaveReqVO -> !isSkippedClipAutolabel(tagResultSaveReqVO))
                .toList();
        if (filteredTagResultList.size() < tagResultSaveReqVOList.size()) {
            log.info("标签结果临时过滤生效：requestCount={}, skippedCount={}, 规则=resultSource=AUTOLABEL、entityType=CLIP 且 targetId 为空",
                    tagResultSaveReqVOList.size(), tagResultSaveReqVOList.size() - filteredTagResultList.size());
        }
        if (filteredTagResultList.isEmpty()) {
            log.info("标签结果创建跳过：全部结果命中临时过滤，elapsedMs={}", elapsedMillis(requestStartNanos));
            return;
        }
        int requestSize = filteredTagResultList.size();
        log.info("标签结果创建开始：batchSize={}, parallelPreparation={}, parallelPersistence={}",
                requestSize, requestSize >= PARALLEL_THRESHOLD, requestSize >= PARALLEL_THRESHOLD);
        try {
            createResultsInternal(filteredTagResultList, requestStartNanos);
            log.info("标签结果创建完成：batchSize={}, elapsedMs={}", requestSize,
                    elapsedMillis(requestStartNanos));
        } catch (RuntimeException createException) {
            log.error("标签结果创建失败：batchSize={}, elapsedMs={}, reason={}", requestSize,
                    elapsedMillis(requestStartNanos), createException.getMessage(), createException);
            throw createException;
        }
    }

    /** 临时过滤条件：resultSource=AUTOLABEL、entityType=CLIP 且 targetId 为空。 */
    private static boolean isSkippedClipAutolabel(TagResultSaveReqVO tagResultSaveReqVO) {
        return TagResultSourceEnum.AUTOLABEL.getCode().equals(tagResultSaveReqVO.getResultSource())
                && "CLIP".equals(tagResultSaveReqVO.getEntityType())
                && tagResultSaveReqVO.getTargetId() == null;
    }


    /**
     * 按实体身份删除指定来源的标签结果。CLIP 重匹配「先删旧结果再写」用，
     * 以 entity_type + entity_id + source 限定责任边界，不影响其他来源结果。
     */
    @Override
    public int deleteByEntity(String entityType, String entityId, String source) {
        long requestStartNanos = System.nanoTime();
        log.info("标签结果按实体删除开始：entityType={}, entityId={}, source={}", entityType, entityId, source);
        int deletedCount = tagResultRepository.deleteByEntity(entityType, entityId, source);
        log.info("标签结果按实体删除完成：entityType={}, entityId={}, source={}, deletedCount={}, elapsedMs={}",
                entityType, entityId, source, deletedCount, elapsedMillis(requestStartNanos));
        return deletedCount;
    }

    @Override
    public List<TagResultRespVO> listByEntity(String entityType, String entityId, String source,
                                              List<String> resultSources,
                                              LocalDateTime createTimeStart, LocalDateTime createTimeEnd) {
        validatePartitionTimeRange(createTimeStart, createTimeEnd);
        long requestStartNanos = System.nanoTime();
        List<TagResultDO> tagResultList = tagResultRepository.selectListByEntity(
                entityType, entityId, source, resultSources, createTimeStart, createTimeEnd);
        if (tagResultList.isEmpty()) {
            log.info("标签结果按实体查询完成：entityType={}, entityId={}, source={}, resultSources={}, resultCount=0, elapsedMs={}",
                    entityType, entityId, source, resultSources, elapsedMillis(requestStartNanos));
            return List.of();
        }
        Map<String, Map<String, String>> historicalTagValueUnitByTagTreeVersionCodeMap =
                buildHistoricalTagValueUnitByTagTreeVersionCodeMap(tagResultList);
        Set<String> fallbackTagDefinitionCodeSet = resolveFallbackTagDefinitionCodeSet(
                tagResultList, historicalTagValueUnitByTagTreeVersionCodeMap);
        Map<String, String> currentTagValueUnitByTagDefinitionCodeMap =
                buildCurrentTagValueUnitByTagDefinitionCodeMap(fallbackTagDefinitionCodeSet);
        log.info("标签结果按实体查询完成：entityType={}, entityId={}, source={}, resultSources={}, resultCount={}, elapsedMs={}",
                entityType, entityId, source, resultSources, tagResultList.size(), elapsedMillis(requestStartNanos));
        return tagResultList.stream()
                .map(tagResult -> convertToTagResultRespVO(tagResult,
                        resolveTagValueUnit(tagResult, historicalTagValueUnitByTagTreeVersionCodeMap,
                                currentTagValueUnitByTagDefinitionCodeMap)))
                .toList();
    }

    private void createResultsInternal(List<TagResultSaveReqVO> tagResultSaveReqVOList,
                                       long requestStartNanos) {
        // 公共元数据只读取一次，并以只读 Map 形式供准备线程并发访问。
        Map<String, TagDefinitionDO> tagDefinitionByCodeMap = tagDefinitionRepository
                .selectByTagDefinitionCodes(tagResultSaveReqVOList.stream()
                        .map(TagResultSaveReqVO::getTagCode)
                        .collect(java.util.stream.Collectors.toSet()))
                .stream().collect(java.util.stream.Collectors.toMap(
                        TagDefinitionDO::getTagCode, tagDefinition -> tagDefinition));
        Map<String, TagCategoryDO> tagCategoryByCodeMap = tagCategoryRepository.selectAll().stream()
                .collect(java.util.stream.Collectors.toMap(
                        TagCategoryDO::getCategoryCode, tagCategory -> tagCategory));
        TagTreeVersionDO activeTagTreeVersion = tagDraftManager.getActiveVersionMetadata();
        String activeTagTreeVersionCode = activeTagTreeVersion == null ? "" : activeTagTreeVersion.getVersionCode();
        log.info("标签结果公共数据加载完成：batchSize={}, tagDefinitionCount={}, tagCategoryCount={}, "
                        + "activeTagTreeVersion={}, elapsedMs={}",
                tagResultSaveReqVOList.size(), tagDefinitionByCodeMap.size(), tagCategoryByCodeMap.size(),
                activeTagTreeVersionCode, elapsedMillis(requestStartNanos));

        // 先完成全部校验和对象转换，任何失败都不会触发数据库写入。
        List<TagResultDO> preparedTagResultList = prepareTagResults(tagResultSaveReqVOList,
                tagDefinitionByCodeMap, tagCategoryByCodeMap, activeTagTreeVersionCode);
        List<TagResultDO> tagResultList = distinctTagResults(preparedTagResultList);
        log.info("标签结果数据准备完成：requestCount={}, preparedCount={}, distinctCount={}, elapsedMs={}",
                tagResultSaveReqVOList.size(), preparedTagResultList.size(), tagResultList.size(),
                elapsedMillis(requestStartNanos));
        // 去重后再按身份键分组持久化，避免并发线程互相删除对方刚写入的数据。
        persistTagResults(tagResultList);
    }

    /** 根据请求规模选择单线程或分片并行准备。 */
    private List<TagResultDO> prepareTagResults(
            List<TagResultSaveReqVO> tagResultSaveReqVOList,
            Map<String, TagDefinitionDO> tagDefinitionByCodeMap,
            Map<String, TagCategoryDO> tagCategoryByCodeMap,
            String activeTagTreeVersionCode) {
        if (tagResultSaveReqVOList.size() < PARALLEL_THRESHOLD) {
            log.debug("标签结果准备使用单线程：startIndex=1, endIndex={}, chunkSize={}",
                    tagResultSaveReqVOList.size(), tagResultSaveReqVOList.size());
            return prepareTagResultChunk(tagResultSaveReqVOList, 0, tagResultSaveReqVOList.size(),
                    tagDefinitionByCodeMap, tagCategoryByCodeMap, activeTagTreeVersionCode);
        }
        List<CompletableFuture<List<TagResultDO>>> prepareFutureList = new ArrayList<>();
        for (int startIndex = 0; startIndex < tagResultSaveReqVOList.size(); startIndex += PREPARE_CHUNK_SIZE) {
            int chunkStartIndex = startIndex;
            int chunkEndIndex = Math.min(startIndex + PREPARE_CHUNK_SIZE, tagResultSaveReqVOList.size());
            prepareFutureList.add(CompletableFuture.supplyAsync(
                    () -> prepareTagResultChunk(tagResultSaveReqVOList, chunkStartIndex, chunkEndIndex,
                            tagDefinitionByCodeMap, tagCategoryByCodeMap, activeTagTreeVersionCode),
                    tagResultPrepareExecutor));
            log.debug("标签结果准备分片已提交：startIndex={}, endIndex={}, chunkSize={}",
                    chunkStartIndex + 1, chunkEndIndex, chunkEndIndex - chunkStartIndex);
        }
        awaitCompletion(prepareFutureList);
        List<TagResultDO> preparedTagResultList = new ArrayList<>(tagResultSaveReqVOList.size());
        for (CompletableFuture<List<TagResultDO>> prepareFuture : prepareFutureList) {
            preparedTagResultList.addAll(prepareFuture.join());
        }
        log.info("标签结果并行准备完成：requestCount={}, chunkCount={}, preparedCount={}",
                tagResultSaveReqVOList.size(), prepareFutureList.size(), preparedTagResultList.size());
        return preparedTagResultList;
    }

    /** 校验并转换一个连续请求区间；方法只读共享 Map，不修改共享集合。 */
    private List<TagResultDO> prepareTagResultChunk(
            List<TagResultSaveReqVO> tagResultSaveReqVOList,
            int startIndex,
            int endIndex,
            Map<String, TagDefinitionDO> tagDefinitionByCodeMap,
            Map<String, TagCategoryDO> tagCategoryByCodeMap,
            String activeTagTreeVersionCode) {
        long chunkStartNanos = System.nanoTime();
        log.debug("标签结果准备分片开始：startIndex={}, endIndex={}, chunkSize={}, thread={}",
                startIndex + 1, endIndex, endIndex - startIndex, Thread.currentThread().getName());
        List<TagResultDO> tagResultList = new ArrayList<>(endIndex - startIndex);
        for (int tagResultIndex = startIndex; tagResultIndex < endIndex; tagResultIndex++) {
            TagResultSaveReqVO tagResultSaveReqVO = tagResultSaveReqVOList.get(tagResultIndex);
            try {
                TagResultDO tagResult = buildAndValidateTagResult(tagResultSaveReqVO,
                        tagDefinitionByCodeMap, tagCategoryByCodeMap, activeTagTreeVersionCode);
                tagResultList.add(tagResult);
            } catch (RuntimeException tagResultCreateException) {
                // 数据准备全部成功后才进入持久化阶段，校验失败不会产生数据库写入。
                logTagResultFailure("CREATE", tagResultSaveReqVOList.size(), tagResultIndex + 1,
                        tagResultSaveReqVO, tagResultCreateException);
                throw tagResultCreateException;
            }
        }
        log.debug("标签结果准备分片完成：startIndex={}, endIndex={}, preparedCount={}, elapsedMs={}, thread={}",
                startIndex + 1, endIndex, tagResultList.size(), elapsedMillis(chunkStartNanos),
                Thread.currentThread().getName());
        return tagResultList;
    }

    /** 按物理删除使用的身份去重，并保留最后一次请求值。 */
    private List<TagResultDO> distinctTagResults(List<TagResultDO> preparedTagResultList) {
        Map<TagResultIdentityKey, TagResultDO> tagResultByIdentityMap = new LinkedHashMap<>();
        for (TagResultDO tagResult : preparedTagResultList) {
            TagResultIdentityKey tagResultIdentityKey = TagResultIdentityKey.from(tagResult);
            tagResultByIdentityMap.remove(tagResultIdentityKey);
            tagResultByIdentityMap.put(tagResultIdentityKey, tagResult);
        }
        log.debug("标签结果去重完成：preparedCount={}, distinctCount={}, duplicateCount={}",
                preparedTagResultList.size(), tagResultByIdentityMap.size(),
                preparedTagResultList.size() - tagResultByIdentityMap.size());
        return new ArrayList<>(tagResultByIdentityMap.values());
    }

    /** 持久化阶段最多提交两个独立事务，数据库连接数由专用线程池控制。 */
    private void persistTagResults(List<TagResultDO> tagResultList) {
        if (tagResultList.size() < PARALLEL_THRESHOLD) {
            long persistenceStartNanos = System.nanoTime();
            log.info("标签结果单组持久化开始：groupIndex=0, groupSize={}, thread={}",
                    tagResultList.size(), Thread.currentThread().getName());
            try {
                tagResultPersistenceWorker.persist(tagResultList);
                log.info("标签结果单组持久化完成：groupIndex=0, groupSize={}, elapsedMs={}",
                        tagResultList.size(), elapsedMillis(persistenceStartNanos));
            } catch (RuntimeException persistenceException) {
                log.error("标签结果单组持久化失败：groupIndex=0, groupSize={}, elapsedMs={}, reason={}",
                        tagResultList.size(), elapsedMillis(persistenceStartNanos),
                        persistenceException.getMessage(), persistenceException);
                throw persistenceException;
            }
            return;
        }
        // 大批量请求按身份键固定分组；每组独立提交，避免跨线程共享 JDBC 事务和连接。
        List<List<TagResultDO>> persistenceGroupList = createPersistenceGroups(tagResultList);
        log.info("标签结果持久化分组完成：totalCount={}, group0Size={}, group1Size={}, threadCount={}",
                tagResultList.size(), persistenceGroupList.get(0).size(),
                persistenceGroupList.get(1).size(), PERSISTENCE_THREADS);
        List<CompletableFuture<Void>> persistenceFutureList = new ArrayList<>(PERSISTENCE_THREADS);
        for (int groupIndex = 0; groupIndex < persistenceGroupList.size(); groupIndex++) {
            List<TagResultDO> persistenceGroup = persistenceGroupList.get(groupIndex);
            if (persistenceGroup.isEmpty()) {
                continue;
            }
            int currentGroupIndex = groupIndex;
            persistenceFutureList.add(CompletableFuture.runAsync(() -> {
                long persistenceStartNanos = System.nanoTime();
                log.info("标签结果分组持久化开始：groupIndex={}, groupSize={}, thread={}",
                        currentGroupIndex, persistenceGroup.size(), Thread.currentThread().getName());
                try {
                    tagResultPersistenceWorker.persist(persistenceGroup);
                    log.info("标签结果分组持久化完成：groupIndex={}, groupSize={}, elapsedMs={}",
                            currentGroupIndex, persistenceGroup.size(), elapsedMillis(persistenceStartNanos));
                } catch (RuntimeException persistenceException) {
                    log.error("标签结果分组持久化失败：groupIndex={}, groupSize={}, elapsedMs={}, reason={}",
                            currentGroupIndex, persistenceGroup.size(), elapsedMillis(persistenceStartNanos),
                            persistenceException.getMessage(), persistenceException);
                    throw persistenceException;
                }
            }, tagResultPersistenceExecutor));
        }
        awaitCompletion(persistenceFutureList);
    }

    /** 按业务身份哈希分组，保证相同身份只由同一个事务处理。 */
    private List<List<TagResultDO>> createPersistenceGroups(List<TagResultDO> tagResultList) {
        List<List<TagResultDO>> persistenceGroupList = new ArrayList<>(PERSISTENCE_THREADS);
        for (int groupIndex = 0; groupIndex < PERSISTENCE_THREADS; groupIndex++) {
            persistenceGroupList.add(new ArrayList<>());
        }
        for (TagResultDO tagResult : tagResultList) {
            int groupIndex = Math.floorMod(TagResultIdentityKey.from(tagResult).hashCode(),
                    PERSISTENCE_THREADS);
            persistenceGroupList.get(groupIndex).add(tagResult);
        }
        return persistenceGroupList;
    }

    /** 等待并发任务结束，并还原任务内部的原始运行时异常。 */
    private void awaitCompletion(List<? extends CompletableFuture<?>> futureList) {
        try {
            CompletableFuture.allOf(futureList.toArray(CompletableFuture[]::new)).join();
        } catch (CompletionException completionException) {
            Throwable taskException = completionException.getCause();
            log.error("标签结果并发任务执行失败：taskCount={}, reason={}", futureList.size(),
                    taskException == null ? completionException.getMessage() : taskException.getMessage(),
                    completionException);
            if (taskException instanceof RuntimeException runtimeException) {
                throw runtimeException;
            }
            if (taskException instanceof Error error) {
                throw error;
            }
            throw new IllegalStateException("标签结果并发任务执行失败", taskException);
        }
    }

    private long elapsedMillis(long startNanos) {
        return (System.nanoTime() - startNanos) / 1_000_000;
    }

    /**
     * 标签结果使用数据库分页，Service 将 Repository 查询结果转换为响应 VO。
     */
    @Override
    public TagResultPageRespVO getResultPage(TagResultPageReqVO tagResultPageReqVO) {
        validateTagResultQueryCreateTimeRange(tagResultPageReqVO);
        TagResultQuery tagResultQuery = new TagResultQuery();
        tagResultQuery.setPageSize(tagResultPageReqVO.getPageSize());
        tagResultQuery.setDirection(TagResultPageDirectionEnum.valueOfDirection(tagResultPageReqVO.getDirection()));
        // 游标解码失败或为空时按首页处理，cursorCreateTime/cursorId 保持 null。
        TagResultCursor.CursorPosition cursorPosition = TagResultCursor.decode(tagResultPageReqVO.getCursor());
        if (cursorPosition != null) {
            tagResultQuery.setCursorCreateTime(cursorPosition.createTime());
            tagResultQuery.setCursorId(cursorPosition.id());
        }
        tagResultQuery.setEntityType(tagResultPageReqVO.getEntityType());
        tagResultQuery.setEntityId(tagResultPageReqVO.getEntityId());
        tagResultQuery.setResultSource(tagResultPageReqVO.getResultSource());
        tagResultQuery.setCreateTimeStart(tagResultPageReqVO.getCreateTimeStart());
        tagResultQuery.setCreateTimeEnd(tagResultPageReqVO.getCreateTimeEnd());
        TagResultPageSlice tagResultPageSlice = tagResultRepository.selectPage(tagResultQuery);
        List<TagResultDO> tagResultList = tagResultPageSlice.records();
        if (tagResultList.isEmpty()) {
            return new TagResultPageRespVO(List.of(), tagResultPageSlice.hasNext(), null, null);
        }
        long enrichmentStartNanos = System.nanoTime();
        Map<String, Map<String, String>> historicalTagValueUnitByTagTreeVersionCodeMap =
                buildHistoricalTagValueUnitByTagTreeVersionCodeMap(tagResultList);
        Set<String> fallbackTagDefinitionCodeSet = resolveFallbackTagDefinitionCodeSet(
                tagResultList, historicalTagValueUnitByTagTreeVersionCodeMap);
        Map<String, String> currentTagValueUnitByTagDefinitionCodeMap =
                buildCurrentTagValueUnitByTagDefinitionCodeMap(fallbackTagDefinitionCodeSet);
        log.debug("标签结果分页单位补全完成：resultCount={}, historicalVersionCount={}, "
                        + "fallbackTagCount={}, elapsedMs={}",
                tagResultList.size(), historicalTagValueUnitByTagTreeVersionCodeMap.size(),
                fallbackTagDefinitionCodeSet.size(), elapsedMillis(enrichmentStartNanos));
        List<TagResultRespVO> tagResultRespVOList = tagResultList.stream()
                .map(tagResult -> convertToTagResultRespVO(tagResult,
                        resolveTagValueUnit(tagResult, historicalTagValueUnitByTagTreeVersionCodeMap,
                                currentTagValueUnitByTagDefinitionCodeMap)))
                .toList();
        // 游标取自数据库行的全精度 (create_time, id)：下一页接末行往更旧翻，上一页接首行往更新翻。
        TagResultDO firstTagResult = tagResultList.get(0);
        TagResultDO lastTagResult = tagResultList.get(tagResultList.size() - 1);
        String nextCursor = tagResultPageSlice.hasNext()
                ? TagResultCursor.encode(lastTagResult.getCreateTime(), lastTagResult.getId()) : null;
        String prevCursor = tagResultPageSlice.hasPrev()
                ? TagResultCursor.encode(firstTagResult.getCreateTime(), firstTagResult.getId()) : null;
        return new TagResultPageRespVO(tagResultRespVOList, tagResultPageSlice.hasNext(), nextCursor, prevCursor);
    }

    /**
     * 分页查询必须限制创建时间，确保 PostgreSQL 能按分区键裁剪季度分区。
     */
    private void validateTagResultQueryCreateTimeRange(TagResultPageReqVO tagResultPageReqVO) {
        validatePartitionTimeRange(tagResultPageReqVO.getCreateTimeStart(), tagResultPageReqVO.getCreateTimeEnd());
    }

    /** 标签结果表按 create_time 季度分区，所有查询入口必须传入有限时间范围触发分区裁剪。 */
    private void validatePartitionTimeRange(LocalDateTime createTimeStart, LocalDateTime createTimeEnd) {
        if (createTimeStart == null || createTimeEnd == null) {
            throw exception(TAG_RESULT_QUERY_TIME_REQUIRED);
        }
        if (createTimeEnd.isBefore(createTimeStart)) {
            throw exception(TAG_RESULT_QUERY_TIME_RANGE_INVALID);
        }
        if (createTimeEnd.isAfter(createTimeStart.plusYears(1))) {
            throw exception(TAG_RESULT_QUERY_TIME_RANGE_TOO_LARGE);
        }
    }

    /**
     * 批量读取当前发布定义作为兼容回退，处理旧数据未记录有效标签树版本的情况。
     */
    private Map<String, String> buildCurrentTagValueUnitByTagDefinitionCodeMap(
            Set<String> tagDefinitionCodeSet) {
        if (tagDefinitionCodeSet.isEmpty()) {
            return Map.of();
        }
        Map<String, String> tagValueUnitByTagDefinitionCodeMap = new HashMap<>();
        for (TagDefinitionDO tagDefinition : tagDefinitionRepository
                .selectByTagDefinitionCodes(tagDefinitionCodeSet)) {
            tagValueUnitByTagDefinitionCodeMap.put(tagDefinition.getTagCode(), tagDefinition.getValueUnit());
        }
        return tagValueUnitByTagDefinitionCodeMap;
    }

    /**
     * 单页结果可能来自多个历史版本，按版本批量加载缓存定位字段并复用快照索引，
     * 避免 N+1 查询和全树复制。
     */
    private Map<String, Map<String, String>> buildHistoricalTagValueUnitByTagTreeVersionCodeMap(
            List<TagResultDO> tagResultList) {
        Map<String, Set<String>> tagDefinitionCodeSetByTagTreeVersionCodeMap = new HashMap<>();
        for (TagResultDO tagResult : tagResultList) {
            if (tagResult.getTagTreeVersion() != null && !tagResult.getTagTreeVersion().isBlank()) {
                tagDefinitionCodeSetByTagTreeVersionCodeMap
                        .computeIfAbsent(tagResult.getTagTreeVersion(), unusedTagTreeVersionCode -> new HashSet<>())
                        .add(tagResult.getTagCode());
            }
        }
        Map<String, Map<String, String>> historicalTagValueUnitByTagTreeVersionCodeMap = new HashMap<>();
        for (TagTreeVersionDO tagTreeVersion : tagTreeVersionRepository
                .selectMetadataByTagTreeVersionCodes(
                        tagDefinitionCodeSetByTagTreeVersionCodeMap.keySet())) {
            TagTreeSnapshotIndex tagTreeSnapshotIndex = tagDraftManager.getSnapshotIndex(tagTreeVersion);
            Map<String, String> tagValueUnitByTagDefinitionCodeMap = new HashMap<>();
            for (String tagDefinitionCode : tagDefinitionCodeSetByTagTreeVersionCodeMap
                    .getOrDefault(tagTreeVersion.getVersionCode(), Set.of())) {
                if (tagTreeSnapshotIndex.containsTagDefinition(tagDefinitionCode)) {
                    tagValueUnitByTagDefinitionCodeMap.put(tagDefinitionCode,
                            tagTreeSnapshotIndex.getTagValueUnit(tagDefinitionCode));
                }
            }
            historicalTagValueUnitByTagTreeVersionCodeMap.put(
                    tagTreeVersion.getVersionCode(), tagValueUnitByTagDefinitionCodeMap);
        }
        return historicalTagValueUnitByTagTreeVersionCodeMap;
    }

    /**
     * 当前定义只回退历史版本不存在或快照中缺失的标签，
     * 避免每页固定多查一次完整标签集合。
     */
    private Set<String> resolveFallbackTagDefinitionCodeSet(
            List<TagResultDO> tagResultList,
            Map<String, Map<String, String>> historicalTagValueUnitByTagTreeVersionCodeMap) {
        Set<String> fallbackTagDefinitionCodeSet = new HashSet<>();
        for (TagResultDO tagResult : tagResultList) {
            Map<String, String> historicalTagValueUnitByTagDefinitionCodeMap =
                    historicalTagValueUnitByTagTreeVersionCodeMap.get(tagResult.getTagTreeVersion());
            if (historicalTagValueUnitByTagDefinitionCodeMap == null
                    || !historicalTagValueUnitByTagDefinitionCodeMap.containsKey(tagResult.getTagCode())) {
                fallbackTagDefinitionCodeSet.add(tagResult.getTagCode());
            }
        }
        return fallbackTagDefinitionCodeSet;
    }

    /** 历史快照中的单位优先，当前发布定义只处理缺少版本信息的兼容数据。 */
    private String resolveTagValueUnit(TagResultDO tagResult,
                                       Map<String, Map<String, String>>
                                               historicalTagValueUnitByTagTreeVersionCodeMap,
                                       Map<String, String> currentTagValueUnitByTagDefinitionCodeMap) {
        Map<String, String> historicalTagValueUnitByTagDefinitionCodeMap =
                historicalTagValueUnitByTagTreeVersionCodeMap
                        .get(tagResult.getTagTreeVersion());
        if (historicalTagValueUnitByTagDefinitionCodeMap != null
                && historicalTagValueUnitByTagDefinitionCodeMap.containsKey(tagResult.getTagCode())) {
            return historicalTagValueUnitByTagDefinitionCodeMap.get(tagResult.getTagCode());
        }
        return currentTagValueUnitByTagDefinitionCodeMap.get(tagResult.getTagCode());
    }

    /**
     * 组合结果对象并校验时间、置信度、结果来源、当前发布定义、目录状态和值格式。
     */
    private TagResultDO buildAndValidateTagResult(TagResultSaveReqVO tagResultSaveReqVO,
                                                  Map<String, TagDefinitionDO> tagDefinitionByCodeMap,
                                                  Map<String, TagCategoryDO> tagCategoryByCodeMap,
                                                  String activeTagTreeVersionCode) {
        // 先校验结果自身约束，再读取当前发布标签定义校验业务值。
        if (tagResultSaveReqVO.getStartTime() != null && tagResultSaveReqVO.getEndTime() != null
                && tagResultSaveReqVO.getEndTime() < tagResultSaveReqVO.getStartTime()) {
            throw exception(TAG_RESULT_TIME_RANGE_INVALID);
        }
        double tagResultConfidence = tagResultSaveReqVO.getConfidence() == null ? 1D : tagResultSaveReqVO.getConfidence();
        if (tagResultConfidence < 0D || tagResultConfidence > 1D) {
            throw exception(TAG_RESULT_CONFIDENCE_INVALID);
        }
        String resultSource = validateResultSource(tagResultSaveReqVO.getResultSource());
        String taggerKey = validateTaggerKey(tagResultSaveReqVO.getTaggerKey());
        TagDefinitionDO tagDefinition = tagDefinitionByCodeMap.get(tagResultSaveReqVO.getTagCode());
        if (tagDefinition == null || !TagEnableStatusEnum.ENABLED.getCode().equals(tagDefinition.getStatus())) {
            throw exception(TAG_RESULT_DEFINITION_OFFLINE);
        }
        validateTagCategoryEnabled(tagDefinition.getCategoryCode(), tagCategoryByCodeMap);
        Double tagNumericValue = validateTagValue(tagDefinition, tagResultSaveReqVO.getTagValue());
        TagResultDO tagResult = new TagResultDO();
        tagResult.setEntityType(tagResultSaveReqVO.getEntityType());
        tagResult.setEntityId(tagResultSaveReqVO.getEntityId());
        tagResult.setEntityVin(tagResultSaveReqVO.getEntityVin());
        tagResult.setTargetId(tagResultSaveReqVO.getTargetId());
        tagResult.setTagCode(tagDefinition.getTagCode());
        tagResult.setTagName(tagDefinition.getTagName());
        tagResult.setValueType(tagDefinition.getValueType());
        tagResult.setTagValue(tagResultSaveReqVO.getTagValue());
        tagResult.setTagValueNum(tagNumericValue);
        tagResult.setConfidence(tagResultConfidence);
        tagResult.setStartTime(tagResultSaveReqVO.getStartTime());
        tagResult.setEndTime(tagResultSaveReqVO.getEndTime());
        tagResult.setSource(tagResultSaveReqVO.getSource() == null ? "" : tagResultSaveReqVO.getSource());
        tagResult.setSourceId(tagResultSaveReqVO.getSourceId() == null ? "" : tagResultSaveReqVO.getSourceId());
        tagResult.setSourceExt(tagResultSaveReqVO.getSourceExt() == null ? "" : tagResultSaveReqVO.getSourceExt());
        tagResult.setResultSource(resultSource);
        // tagger_key 必填：自动打标链路回带 tagger.tagger_code，无人工/数采等无打标器的来源由调用方填 result_source 同值；
        // 空白值在 validateTaggerKey 直接拒绝，不参与判重身份。
        tagResult.setTaggerKey(taggerKey);
        // tag_tree_version 优先用调用方传入的版本快照（如 CLIP 人工打标按命中记录所属计划回填），
        // 未传时回退当前上线版本，保持既有调用方行为不变。
        String callerTagTreeVersion = tagResultSaveReqVO.getTagTreeVersion();
        tagResult.setTagTreeVersion(callerTagTreeVersion == null || callerTagTreeVersion.isBlank()
                ? activeTagTreeVersionCode : callerTagTreeVersion);
        tagResult.setStatus(TagResultStatusEnum.VALID.getCode());
        // 显式写入非空值，阻止通用自动填充器把登录用户 ID 写入名称字段。
        tagResult.setCreator(tagResultSaveReqVO.getCreator() == null ? "" : tagResultSaveReqVO.getCreator());
        tagResult.setUpdater(tagResultSaveReqVO.getUpdater() == null ? "" : tagResultSaveReqVO.getUpdater());
        return tagResult;
    }

    /**
     * 结果来源必填，且必须落在 {@link TagResultSourceEnum} 内，避免写入无法归类、后续统计不认的来源值。
     */
    private String validateResultSource(String resultSource) {
        if (resultSource == null || resultSource.isBlank() || TagResultSourceEnum.of(resultSource) == null) {
            log.warn("标签结果来源非法，拒绝写入：resultSource={}", resultSource);
            throw exception(TAG_RESULT_SOURCE_INVALID);
        }
        return resultSource;
    }

    /**
     * 打标器标识必填：null、空串和纯空白一律拒绝写入，避免结果行归属不明、后续按打标器统计时出现无法归类的脏行。
     *
     * <p>自动打标链路填 {@code tagger.tagger_code}；人工与数采链路没有登记的打标器，
     * 由调用方填与 {@code result_source} 同值的来源编码（如 DC_MANUAL）。</p>
     */
    private String validateTaggerKey(String taggerKey) {
        if (taggerKey == null || taggerKey.isBlank()) {
            log.warn("标签结果缺少打标器标识，拒绝写入：taggerKey={}", taggerKey);
            throw exception(TAG_RESULT_TAGGER_KEY_INVALID);
        }
        return taggerKey;
    }

    /**
     * 标签所在目录及全部祖先目录均启用时，标签才允许产生新的结果。
     */
    private void validateTagCategoryEnabled(String tagCategoryCode,
                                            Map<String, TagCategoryDO> tagCategoryByCodeMap) {
        // 标签所在目录及其全部祖先目录都启用时，标签才允许用于打标。
        TagCategoryDO tagCategory = tagCategoryByCodeMap.get(tagCategoryCode);
        while (tagCategory != null) {
            if (!TagEnableStatusEnum.ENABLED.getCode().equals(tagCategory.getStatus())) {
                throw exception(TAG_RESULT_DEFINITION_OFFLINE);
            }
            if (TagCategoryDO.ROOT_PARENT_CATEGORY_CODE.equals(tagCategory.getParentCategoryCode())) {
                return;
            }
            tagCategory = tagCategoryByCodeMap.get(tagCategory.getParentCategoryCode());
        }
        throw exception(TAG_RESULT_DEFINITION_OFFLINE);
    }

    /**
     * 打标结果的业务身份，与 {@code deleteByIdentity} / {@code deleteByIdentityBatch} 的等值条件逐字段对应。
     *
     * <p>{@code targetId} 只在非空时参与身份判断：一帧里同一标签同一取值可能命中多个目标物
     * （自动打标的车型、姿态、位置就是这种形态），少了这一维度它们会被判成同一条结果、
     * 只剩最后一条入库；而实体级结果本来就没有目标物，此时身份退回原来的八字段，
     * 与既有调用方的判重口径完全一致。空串与 {@code null} 都归一成 {@code null}，
     * 避免同一批里两种「无目标物」写法被判成两个身份。</p>
     */
    private record TagResultIdentityKey(String entityType, String entityId, String tagCode,
                                        String source, String sourceId, String targetId,
                                        String tagValue, Long startTime, Long endTime) {

        private static TagResultIdentityKey from(TagResultDO tagResult) {
            return new TagResultIdentityKey(tagResult.getEntityType(), tagResult.getEntityId(),
                    tagResult.getTagCode(), tagResult.getSource(), tagResult.getSourceId(),
                    normalizeTargetId(tagResult.getTargetId()), tagResult.getTagValue(),
                    tagResult.getStartTime(), tagResult.getEndTime());
        }

        /** 目标物 ID 为空白时视为「无目标物」，不作为身份维度。 */
        private static String normalizeTargetId(String targetId) {
            return targetId == null || targetId.isBlank() ? null : targetId;
        }
    }

    /**
     * 根据标签值类型执行布尔、枚举、数值和 JSON 的专用校验。
     */
    private Double validateTagValue(TagDefinitionDO tagDefinition, String tagValue) {
        // NUMBER 额外写入数值列，其他类型保留原始字符串表示。
        if (TagValueTypeEnum.NUMBER.getCode().equals(tagDefinition.getValueType())) {
            return validateTagNumericValue(tagDefinition.getValueConfig(), tagValue);
        }
        if (TagValueTypeEnum.BOOL.getCode().equals(tagDefinition.getValueType())) {
            if (!"true".equalsIgnoreCase(tagValue) && !"false".equalsIgnoreCase(tagValue)) {
                throw exception(TAG_RESULT_VALUE_INVALID);
            }
        } else if (TagValueTypeEnum.ENUM.getCode().equals(tagDefinition.getValueType())) {
            // 枚举结果直接保存名称，名称必须存在于当前发布标签的可选值中。
            Object tagValueConfig = parseTagValueConfig(tagDefinition.getValueConfig());
            if (!(tagValueConfig instanceof Collection<?> tagEnumValueCollection)
                    || !tagEnumValueCollection.contains(tagValue)) {
                throw exception(TAG_RESULT_VALUE_INVALID);
            }
        } else if (TagValueTypeEnum.JSON.getCode().equals(tagDefinition.getValueType())
                && !JsonUtils.isJson(tagValue)) {
            throw exception(TAG_RESULT_VALUE_INVALID);
        }
        return null;
    }

    /**
     * 数值类型同时解析数值列，并应用 value_config 中可选的 min/max 边界。
     */
    @SuppressWarnings("unchecked")
    private Double validateTagNumericValue(String tagValueConfigJson, String tagValue) {
        final double tagNumericValue;
        try {
            tagNumericValue = Double.parseDouble(tagValue);
        } catch (NumberFormatException numberFormatException) {
            throw exception(TAG_RESULT_VALUE_INVALID);
        }
        Object tagValueConfig = parseTagValueConfig(tagValueConfigJson);
        if (tagValueConfig instanceof Map<?, ?> tagValueConfigMap) {
            Object minimumTagValue = tagValueConfigMap.get("min");
            Object maximumTagValue = tagValueConfigMap.get("max");
            if (minimumTagValue instanceof Number
                    && tagNumericValue < ((Number) minimumTagValue).doubleValue()
                    || maximumTagValue instanceof Number
                    && tagNumericValue > ((Number) maximumTagValue).doubleValue()) {
                throw exception(TAG_RESULT_VALUE_INVALID);
            }
        }
        return tagNumericValue;
    }

    private Object parseTagValueConfig(String tagValueConfig) {
        return tagValueConfig == null || tagValueConfig.isBlank()
                ? null : JsonUtils.parseObject(tagValueConfig, Object.class);
    }

    /**
     * 记录失败结果的定位信息，不输出 VIN、标签值和来源扩展等敏感或大字段。
     */
    private void logTagResultFailure(String tagResultOperation, int tagResultBatchSize,
                                     int failedTagResultSequence,
                                     TagResultSaveReqVO tagResultSaveReqVO,
                                     RuntimeException tagResultOperationException) {
        log.error("标签结果操作失败：operation={}, batchSize={}, failedSequence={}, entityType={}, "
                        + "entityId={}, targetId={}, tagCode={}, source={}, sourceId={}, taggerKey={}, reason={}",
                tagResultOperation, tagResultBatchSize, failedTagResultSequence,
                tagResultSaveReqVO == null ? null : tagResultSaveReqVO.getEntityType(),
                tagResultSaveReqVO == null ? null : tagResultSaveReqVO.getEntityId(),
                tagResultSaveReqVO == null ? null : tagResultSaveReqVO.getTargetId(),
                tagResultSaveReqVO == null ? null : tagResultSaveReqVO.getTagCode(),
                tagResultSaveReqVO == null ? null : tagResultSaveReqVO.getSource(),
                tagResultSaveReqVO == null ? null : tagResultSaveReqVO.getSourceId(),
                tagResultSaveReqVO == null ? null : tagResultSaveReqVO.getTaggerKey(),
                tagResultOperationException.getMessage(), tagResultOperationException);
    }

    private TagResultRespVO convertToTagResultRespVO(TagResultDO tagResult, String tagValueUnit) {
        TagResultRespVO tagResultRespVO = new TagResultRespVO();
        tagResultRespVO.setId(tagResult.getId());
        tagResultRespVO.setEntityType(tagResult.getEntityType());
        tagResultRespVO.setEntityId(tagResult.getEntityId());
        tagResultRespVO.setEntityVin(tagResult.getEntityVin());
        tagResultRespVO.setTargetId(tagResult.getTargetId());
        tagResultRespVO.setTagCode(tagResult.getTagCode());
        tagResultRespVO.setTagName(tagResult.getTagName());
        tagResultRespVO.setValueType(tagResult.getValueType());
        tagResultRespVO.setValueUnit(tagValueUnit);
        tagResultRespVO.setTagValue(tagResult.getTagValue());
        tagResultRespVO.setTagValueNum(tagResult.getTagValueNum());
        tagResultRespVO.setConfidence(tagResult.getConfidence());
        tagResultRespVO.setStartTime(tagResult.getStartTime());
        tagResultRespVO.setEndTime(tagResult.getEndTime());
        tagResultRespVO.setSource(tagResult.getSource());
        tagResultRespVO.setSourceId(tagResult.getSourceId());
        tagResultRespVO.setSourceExt(tagResult.getSourceExt());
        tagResultRespVO.setResultSource(tagResult.getResultSource());
        tagResultRespVO.setTaggerKey(tagResult.getTaggerKey());
        tagResultRespVO.setTagTreeVersion(tagResult.getTagTreeVersion());
        tagResultRespVO.setStatus(tagResult.getStatus());
        tagResultRespVO.setCreator(tagResult.getCreator());
        tagResultRespVO.setCreateTime(tagResult.getCreateTime());
        tagResultRespVO.setUpdater(tagResult.getUpdater());
        tagResultRespVO.setUpdateTime(tagResult.getUpdateTime());
        return tagResultRespVO;
    }

    /**
     * 列出全部合法的标签结果来源。来源集合由 {@link TagResultSourceEnum} 单点定义，新增来源只改枚举，前端下拉自动跟随。
     */
    @Override
    public List<TagResultSourceSimpleRespVO> listResultSources() {
        return Arrays.stream(TagResultSourceEnum.values()).map(resultSource -> new TagResultSourceSimpleRespVO(resultSource.getCode(), resultSource.getName())).toList();
    }
}

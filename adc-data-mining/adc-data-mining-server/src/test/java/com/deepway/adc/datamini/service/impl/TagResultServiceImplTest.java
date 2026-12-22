package com.deepway.adc.datamini.service.impl;

import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import com.deepway.adc.framework.common.exception.ServiceException;
import com.deepway.adc.datamini.controller.vo.tag.TagResultPageReqVO;
import com.deepway.adc.datamini.controller.vo.tag.TagResultPageRespVO;
import com.deepway.adc.datamini.controller.vo.tag.TagResultRespVO;
import com.deepway.adc.datamini.controller.vo.tag.TagResultSaveReqVO;
import com.deepway.adc.datamini.controller.vo.tag.TagResultSourceSimpleRespVO;
import com.deepway.adc.datamini.dal.dataobject.tag.TagDefinitionDO;
import com.deepway.adc.datamini.dal.dataobject.tag.TagCategoryDO;
import com.deepway.adc.datamini.dal.dataobject.tag.TagResultDO;
import com.deepway.adc.datamini.dal.dataobject.tag.TagTreeVersionDO;
import com.deepway.adc.datamini.repository.tag.TagCategoryRepository;
import com.deepway.adc.datamini.repository.tag.TagDefinitionRepository;
import com.deepway.adc.datamini.repository.tag.TagResultPageSlice;
import com.deepway.adc.datamini.repository.tag.TagResultRepository;
import com.deepway.adc.datamini.repository.tag.TagTreeVersionRepository;
import com.deepway.adc.datamini.repository.query.tag.TagResultQuery;
import com.deepway.adc.datamini.service.support.TagDraftManager;
import com.deepway.adc.datamini.service.support.TagResultPersistenceWorker;
import com.deepway.adc.datamini.service.support.TagUsageRegistryWorker;
import com.deepway.adc.datamini.service.support.TagTreeSnapshotIndex;
import com.deepway.adc.datamini.service.dto.tag.TagCategoryDTO;
import com.deepway.adc.datamini.service.dto.tag.TagDefinitionDTO;
import com.deepway.adc.datamini.service.dto.tag.TagTreeDTO;
import com.deepway.adc.datamini.enums.TagResultSourceEnum;
import com.deepway.adc.datamini.enums.tag.TagEnableStatusEnum;
import org.junit.jupiter.api.Test;
import org.slf4j.LoggerFactory;

import java.lang.reflect.Field;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Collection;
import java.util.List;
import java.util.concurrent.Executor;

import static com.deepway.adc.datamini.enums.ErrorCodeConstants.TAG_RESULT_QUERY_TIME_RANGE_INVALID;
import static com.deepway.adc.datamini.enums.ErrorCodeConstants.TAG_RESULT_QUERY_TIME_RANGE_TOO_LARGE;
import static com.deepway.adc.datamini.enums.ErrorCodeConstants.TAG_RESULT_QUERY_TIME_REQUIRED;
import static com.deepway.adc.datamini.enums.ErrorCodeConstants.TAG_RESULT_SOURCE_INVALID;
import static com.deepway.adc.datamini.enums.ErrorCodeConstants.TAG_RESULT_TAGGER_KEY_INVALID;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/** 打标结果响应补充字段回归测试。 */
class TagResultServiceImplTest {

    @Test
    void shouldUseHistoricalVersionUnitAndReturnCreator() throws Exception {
        TagResultServiceImpl tagResultService = new TagResultServiceImpl();
        StubTagResultRepository tagResultRepository = new StubTagResultRepository();
        StubTagDefinitionRepository tagDefinitionRepository = new StubTagDefinitionRepository();
        setField(tagResultService, "tagResultRepository", tagResultRepository);
        setField(tagResultService, "tagDefinitionRepository", tagDefinitionRepository);
        setField(tagResultService, "tagCategoryRepository", new TagCategoryRepository());
        setField(tagResultService, "tagTreeVersionRepository", new StubTagTreeVersionRepository());
        setField(tagResultService, "tagDraftManager", new StubTagDraftManager());

        LocalDateTime createTimeStart = LocalDateTime.of(2026, 7, 1, 0, 0);
        LocalDateTime createTimeEnd = LocalDateTime.of(2026, 9, 30, 23, 59);
        TagResultPageReqVO tagResultPageReqVO = new TagResultPageReqVO();
        tagResultPageReqVO.setPageSize(10);
        tagResultPageReqVO.setCreateTimeStart(createTimeStart);
        tagResultPageReqVO.setCreateTimeEnd(createTimeEnd);
        TagResultRespVO tagResult = tagResultService.getResultPage(tagResultPageReqVO).getList().get(0);

        assertEquals(createTimeStart, tagResultRepository.receivedTagResultQuery.getCreateTimeStart());
        assertEquals(createTimeEnd, tagResultRepository.receivedTagResultQuery.getCreateTimeEnd());
        assertEquals("m", tagResult.getValueUnit());
        assertEquals("system", tagResult.getCreator());
        assertEquals("LDC12345678900001", tagResult.getEntityVin());
        assertEquals("target-001", tagResult.getTargetId());
        assertEquals("NUMBER", tagResult.getValueType());
        assertEquals("EgoFrameTagger", tagResult.getTaggerKey());
        assertEquals(0, tagDefinitionRepository.batchQueryCount);
    }

    @Test
    void shouldSkipUnitEnrichmentForEmptyPage() throws Exception {
        TagResultServiceImpl tagResultService = new TagResultServiceImpl();
        StubTagResultRepository tagResultRepository = new StubTagResultRepository();
        tagResultRepository.returnEmptyPage = true;
        StubTagDefinitionRepository tagDefinitionRepository = new StubTagDefinitionRepository();
        StubTagTreeVersionRepository tagTreeVersionRepository = new StubTagTreeVersionRepository();
        StubTagDraftManager tagDraftManager = new StubTagDraftManager();
        setField(tagResultService, "tagResultRepository", tagResultRepository);
        setField(tagResultService, "tagDefinitionRepository", tagDefinitionRepository);
        setField(tagResultService, "tagCategoryRepository", new TagCategoryRepository());
        setField(tagResultService, "tagTreeVersionRepository", tagTreeVersionRepository);
        setField(tagResultService, "tagDraftManager", tagDraftManager);

        TagResultPageReqVO tagResultPageReqVO = new TagResultPageReqVO();
        tagResultPageReqVO.setCreateTimeStart(LocalDateTime.of(2026, 7, 1, 0, 0));
        tagResultPageReqVO.setCreateTimeEnd(LocalDateTime.of(2026, 7, 31, 23, 59));

        TagResultPageRespVO tagResultPage = tagResultService.getResultPage(tagResultPageReqVO);

        assertTrue(tagResultPage.getList().isEmpty());
        assertEquals(0, tagDefinitionRepository.batchQueryCount);
        assertEquals(0, tagTreeVersionRepository.metadataQueryCount);
        assertEquals(0, tagDraftManager.snapshotIndexQueryCount);
    }

    @Test
    void shouldListByEntityWithCreateTimeRangeForPartitionPruning() throws Exception {
        TagResultServiceImpl tagResultService = new TagResultServiceImpl();
        StubTagResultRepository tagResultRepository = new StubTagResultRepository();
        StubTagDefinitionRepository tagDefinitionRepository = new StubTagDefinitionRepository();
        setField(tagResultService, "tagResultRepository", tagResultRepository);
        setField(tagResultService, "tagDefinitionRepository", tagDefinitionRepository);
        setField(tagResultService, "tagTreeVersionRepository", new StubTagTreeVersionRepository());
        setField(tagResultService, "tagDraftManager", new StubTagDraftManager());

        LocalDateTime createTimeStart = LocalDateTime.of(2026, 7, 1, 0, 0);
        LocalDateTime createTimeEnd = LocalDateTime.of(2026, 9, 30, 23, 59);
        List<TagResultRespVO> results = tagResultService.listByEntity(
                "CLIP", "clip-001", "DC_MANUAL", List.of("DC_MANUAL", "DC_HISTORY_MANUAL"), createTimeStart, createTimeEnd);

        assertEquals(1, results.size());
        assertEquals("m", results.get(0).getValueUnit());
        assertEquals("CLIP", tagResultRepository.receivedEntityType);
        assertEquals("clip-001", tagResultRepository.receivedEntityId);
        assertEquals("DC_MANUAL", tagResultRepository.receivedSource);
        assertEquals(List.of("DC_MANUAL", "DC_HISTORY_MANUAL"), tagResultRepository.receivedResultSources);
        assertEquals(createTimeStart, tagResultRepository.receivedCreateTimeStart);
        assertEquals(createTimeEnd, tagResultRepository.receivedCreateTimeEnd);
        assertEquals(0, tagDefinitionRepository.batchQueryCount);
    }

    @Test
    void shouldLogContextAndSkipInsertWhenCreateFails() throws Exception {
        TagResultServiceImpl tagResultService = new TagResultServiceImpl();
        StubTagResultRepository tagResultRepository = new StubTagResultRepository();
        setField(tagResultService, "tagResultRepository", tagResultRepository);
        setField(tagResultService, "tagDefinitionRepository", new StubTagDefinitionRepository());
        setField(tagResultService, "tagCategoryRepository", new StubTagCategoryRepository());
        setField(tagResultService, "tagDraftManager", new StubTagDraftManager());
        TagResultSaveReqVO tagResultSaveReqVO = new TagResultSaveReqVO();
        tagResultSaveReqVO.setEntityType("TRIP");
        tagResultSaveReqVO.setEntityId("trip-001");
        tagResultSaveReqVO.setTagCode("tag_missing");
        tagResultSaveReqVO.setTagValue("true");
        tagResultSaveReqVO.setResultSource("AI");
        tagResultSaveReqVO.setTaggerKey("EgoFrameTagger");

        Logger tagResultServiceLogger = (Logger) LoggerFactory.getLogger(TagResultServiceImpl.class);
        ListAppender<ILoggingEvent> tagResultLogAppender = new ListAppender<>();
        tagResultLogAppender.start();
        tagResultServiceLogger.addAppender(tagResultLogAppender);
        try {
            assertThrows(RuntimeException.class,
                    () -> tagResultService.createResults(List.of(tagResultSaveReqVO)));
        } finally {
            tagResultServiceLogger.detachAppender(tagResultLogAppender);
            tagResultLogAppender.stop();
        }

        assertTrue(tagResultLogAppender.list.stream().anyMatch(tagResultLogEvent ->
                tagResultLogEvent.getFormattedMessage().contains("operation=CREATE")
                        && tagResultLogEvent.getFormattedMessage().contains("tagCode=tag_missing")));
        assertTrue(tagResultRepository.insertedTagResultList.isEmpty());
    }

    @Test
    void shouldPhysicallyDeleteDuplicateByIdentityAndTimeBeforeInsert() throws Exception {
        TagResultServiceImpl tagResultService = new TagResultServiceImpl();
        StubTagResultRepository tagResultRepository = new StubTagResultRepository();
        setField(tagResultService, "tagResultRepository", tagResultRepository);
        setField(tagResultService, "tagDefinitionRepository", new StubTagDefinitionRepository());
        setField(tagResultService, "tagCategoryRepository", new StubTagCategoryRepository());
        setField(tagResultService, "tagTreeVersionRepository", new StubTagTreeVersionRepository());
        setField(tagResultService, "tagDraftManager", new StubTagDraftManager());
        setField(tagResultService, "tagResultPersistenceWorker",
                new StubTagResultPersistenceWorker(tagResultRepository));

        TagResultSaveReqVO tagResultSaveReqVO = new TagResultSaveReqVO();
        tagResultSaveReqVO.setEntityType("CLIP");
        tagResultSaveReqVO.setEntityId("clip-001");
        tagResultSaveReqVO.setEntityVin("vin-001");
        tagResultSaveReqVO.setTagCode("tag_weather");
        tagResultSaveReqVO.setTagValue("晴天");
        tagResultSaveReqVO.setSource("AI");
        tagResultSaveReqVO.setResultSource("AI");
        tagResultSaveReqVO.setTaggerKey("EgoFrameTagger");
        tagResultSaveReqVO.setSourceId("task-001");
        tagResultSaveReqVO.setStartTime(100L);
        tagResultSaveReqVO.setEndTime(200L);

        tagResultService.createResults(List.of(tagResultSaveReqVO));

        assertEquals(1, tagResultRepository.batchDeletedResults.size());
        assertEquals("CLIP", tagResultRepository.batchDeletedResults.get(0).getEntityType());
        assertEquals("clip-001", tagResultRepository.batchDeletedResults.get(0).getEntityId());
        assertEquals("tag_weather", tagResultRepository.batchDeletedResults.get(0).getTagCode());
        assertEquals("AI", tagResultRepository.batchDeletedResults.get(0).getSource());
        assertEquals("task-001", tagResultRepository.batchDeletedResults.get(0).getSourceId());
        assertEquals("晴天", tagResultRepository.batchDeletedResults.get(0).getTagValue());
        assertEquals(100L, tagResultRepository.batchDeletedResults.get(0).getStartTime());
        assertEquals(200L, tagResultRepository.batchDeletedResults.get(0).getEndTime());
        // 打标器标识只透传落库，不参与判重身份，因此删除条件里不应出现它。
        assertEquals("EgoFrameTagger", tagResultRepository.insertedTagResultList.get(0).getTaggerKey());
        assertEquals(1, tagResultRepository.insertedTagResultList.size());
    }

    @Test
    void shouldKeepResultsWithSameIdentityAndDifferentEffectiveTimes() throws Exception {
        TagResultServiceImpl tagResultService = new TagResultServiceImpl();
        StubTagResultRepository tagResultRepository = new StubTagResultRepository();
        setField(tagResultService, "tagResultRepository", tagResultRepository);
        setField(tagResultService, "tagDefinitionRepository", new StubTagDefinitionRepository());
        setField(tagResultService, "tagCategoryRepository", new StubTagCategoryRepository());
        setField(tagResultService, "tagDraftManager", new StubTagDraftManager());
        setField(tagResultService, "tagResultPersistenceWorker",
                new StubTagResultPersistenceWorker(tagResultRepository));

        TagResultSaveReqVO firstResult = createWeatherResult("晴天", "task-001");
        firstResult.setStartTime(100L);
        firstResult.setEndTime(200L);
        TagResultSaveReqVO lastResult = createWeatherResult("晴天", "task-001");
        lastResult.setStartTime(300L);
        lastResult.setEndTime(400L);

        tagResultService.createResults(List.of(firstResult, lastResult));

        assertEquals(2, tagResultRepository.batchDeletedResults.size());
        assertEquals(100L, tagResultRepository.batchDeletedResults.get(0).getStartTime());
        assertEquals(300L, tagResultRepository.batchDeletedResults.get(1).getStartTime());
        assertEquals(2, tagResultRepository.insertedTagResultList.size());
        assertNull(tagResultRepository.insertedTagResultList.get(1).getDeleted());
        assertNull(tagResultRepository.insertedTagResultList.get(0).getDeleted());
    }

    @Test
    void shouldKeepResultsWithSameIdentityAndDifferentTargetIds() throws Exception {
        TagResultServiceImpl tagResultService = new TagResultServiceImpl();
        StubTagResultRepository tagResultRepository = new StubTagResultRepository();
        setField(tagResultService, "tagResultRepository", tagResultRepository);
        setField(tagResultService, "tagDefinitionRepository", new StubTagDefinitionRepository());
        setField(tagResultService, "tagCategoryRepository", new StubTagCategoryRepository());
        setField(tagResultService, "tagDraftManager", new StubTagDraftManager());
        setField(tagResultService, "tagResultPersistenceWorker",
                new StubTagResultPersistenceWorker(tagResultRepository));

        // 同一帧里两个目标物判成同一个枚举值：除 targetId 外八个字段完全相同，两条都必须留下。
        TagResultSaveReqVO firstTargetResult = createWeatherResult("晴天", "task-001");
        firstTargetResult.setTargetId("1789439644699999000_0");
        firstTargetResult.setStartTime(100L);
        firstTargetResult.setEndTime(100L);
        TagResultSaveReqVO lastTargetResult = createWeatherResult("晴天", "task-001");
        lastTargetResult.setTargetId("1789439644699999000_1");
        lastTargetResult.setStartTime(100L);
        lastTargetResult.setEndTime(100L);

        tagResultService.createResults(List.of(firstTargetResult, lastTargetResult));

        assertEquals(2, tagResultRepository.batchDeletedResults.size());
        assertEquals("1789439644699999000_0", tagResultRepository.batchDeletedResults.get(0).getTargetId());
        assertEquals("1789439644699999000_1", tagResultRepository.batchDeletedResults.get(1).getTargetId());
        assertEquals(2, tagResultRepository.insertedTagResultList.size());
    }

    @Test
    void shouldTreatBlankTargetIdAsNoTargetAndDeduplicate() throws Exception {
        TagResultServiceImpl tagResultService = new TagResultServiceImpl();
        StubTagResultRepository tagResultRepository = new StubTagResultRepository();
        setField(tagResultService, "tagResultRepository", tagResultRepository);
        setField(tagResultService, "tagDefinitionRepository", new StubTagDefinitionRepository());
        setField(tagResultService, "tagCategoryRepository", new StubTagCategoryRepository());
        setField(tagResultService, "tagDraftManager", new StubTagDraftManager());
        setField(tagResultService, "tagResultPersistenceWorker",
                new StubTagResultPersistenceWorker(tagResultRepository));

        // 实体级结果没有目标物：null 与空白串都算「无目标物」，判重口径与改动前一致，只留最后一条。
        TagResultSaveReqVO nullTargetResult = createWeatherResult("晴天", "task-001");
        nullTargetResult.setTargetId(null);
        TagResultSaveReqVO blankTargetResult = createWeatherResult("晴天", "task-001");
        blankTargetResult.setTargetId("  ");

        tagResultService.createResults(List.of(nullTargetResult, blankTargetResult));

        assertEquals(1, tagResultRepository.batchDeletedResults.size());
        assertEquals(1, tagResultRepository.insertedTagResultList.size());
        assertEquals("  ", tagResultRepository.insertedTagResultList.get(0).getTargetId());
    }

    @Test
    void shouldPrepareAndPersistLargeRequestInParallelGroups() throws Exception {
        TagResultServiceImpl tagResultService = new TagResultServiceImpl();
        StubTagResultRepository tagResultRepository = new StubTagResultRepository();
        StubTagResultPersistenceWorker persistenceWorker =
                new StubTagResultPersistenceWorker(tagResultRepository);
        CountingExecutor prepareExecutor = new CountingExecutor();
        CountingExecutor persistenceExecutor = new CountingExecutor();
        setField(tagResultService, "tagResultRepository", tagResultRepository);
        setField(tagResultService, "tagDefinitionRepository", new StubTagDefinitionRepository());
        setField(tagResultService, "tagCategoryRepository", new StubTagCategoryRepository());
        setField(tagResultService, "tagDraftManager", new StubTagDraftManager());
        setField(tagResultService, "tagResultPersistenceWorker", persistenceWorker);
        setField(tagResultService, "tagResultPrepareExecutor", prepareExecutor);
        setField(tagResultService, "tagResultPersistenceExecutor", persistenceExecutor);

        List<TagResultSaveReqVO> tagResultSaveReqVOList = new ArrayList<>();
        for (int index = 0; index < 2000; index++) {
            tagResultSaveReqVOList.add(createWeatherResult("晴天", "task-" + index));
        }

        tagResultService.createResults(tagResultSaveReqVOList);

        assertEquals(2, prepareExecutor.executionCount);
        assertEquals(2, persistenceExecutor.executionCount);
        assertEquals(2, persistenceWorker.persistedGroupList.size());
        assertEquals(2000, persistenceWorker.persistedGroupList.stream().mapToInt(List::size).sum());
        assertEquals(2000, tagResultRepository.batchDeletedResults.size());
        assertEquals(2000, tagResultRepository.insertedTagResultList.size());
    }

    @Test
    void shouldNotPersistWhenParallelPreparationFails() throws Exception {
        TagResultServiceImpl tagResultService = new TagResultServiceImpl();
        StubTagResultRepository tagResultRepository = new StubTagResultRepository();
        CountingExecutor prepareExecutor = new CountingExecutor();
        CountingExecutor persistenceExecutor = new CountingExecutor();
        setField(tagResultService, "tagResultRepository", tagResultRepository);
        setField(tagResultService, "tagDefinitionRepository", new StubTagDefinitionRepository());
        setField(tagResultService, "tagCategoryRepository", new StubTagCategoryRepository());
        setField(tagResultService, "tagDraftManager", new StubTagDraftManager());
        setField(tagResultService, "tagResultPrepareExecutor", prepareExecutor);
        setField(tagResultService, "tagResultPersistenceExecutor", persistenceExecutor);

        List<TagResultSaveReqVO> tagResultSaveReqVOList = new ArrayList<>();
        for (int index = 0; index < 2000; index++) {
            tagResultSaveReqVOList.add(createWeatherResult("晴天", "task-" + index));
        }
        tagResultSaveReqVOList.get(1500).setTagCode("tag_missing");

        assertThrows(RuntimeException.class,
                () -> tagResultService.createResults(tagResultSaveReqVOList));

        assertEquals(2, prepareExecutor.executionCount);
        assertEquals(0, persistenceExecutor.executionCount);
        assertTrue(tagResultRepository.batchDeletedResults.isEmpty());
        assertTrue(tagResultRepository.insertedTagResultList.isEmpty());
    }

    @Test
    void shouldDeleteBeforeInsertWithinPersistenceTransaction() throws Exception {
        TagResultPersistenceWorker persistenceWorker = new TagResultPersistenceWorker();
        StubTagResultRepository tagResultRepository = new StubTagResultRepository();
        StubTagUsageRegistryWorker tagUsageRegistryWorker = new StubTagUsageRegistryWorker();
        setField(persistenceWorker, "tagResultRepository", tagResultRepository);
        setField(persistenceWorker, "tagUsageRegistryWorker", tagUsageRegistryWorker);
        TagResultDO tagResult = new TagResultDO();
        tagResult.setTagCode("tag_weather");

        persistenceWorker.persist(List.of(tagResult));

        assertEquals(List.of("DELETE", "INSERT"), tagResultRepository.persistenceOperationList);
        // 登记挂在结果写库之后，保证「先有结果、再进小表」的顺序。
        assertEquals(List.of(List.of(tagResult)), tagUsageRegistryWorker.submittedBatchList);
    }

    private TagResultSaveReqVO createWeatherResult(String tagValue, String sourceId) {
        TagResultSaveReqVO tagResultSaveReqVO = new TagResultSaveReqVO();
        tagResultSaveReqVO.setEntityType("CLIP");
        tagResultSaveReqVO.setEntityId("clip-001");
        tagResultSaveReqVO.setEntityVin("vin-001");
        tagResultSaveReqVO.setTagCode("tag_weather");
        tagResultSaveReqVO.setTagValue(tagValue);
        tagResultSaveReqVO.setSource("AI");
        tagResultSaveReqVO.setResultSource("AI");
        tagResultSaveReqVO.setTaggerKey("EgoFrameTagger");
        tagResultSaveReqVO.setSourceId(sourceId);
        return tagResultSaveReqVO;
    }

    @Test
    void shouldRejectResultWhenResultSourceIsNotInEnum() throws Exception {
        TagResultServiceImpl tagResultService = new TagResultServiceImpl();
        StubTagResultRepository tagResultRepository = new StubTagResultRepository();
        setField(tagResultService, "tagResultRepository", tagResultRepository);
        setField(tagResultService, "tagDefinitionRepository", new StubTagDefinitionRepository());
        setField(tagResultService, "tagCategoryRepository", new StubTagCategoryRepository());
        setField(tagResultService, "tagTreeVersionRepository", new StubTagTreeVersionRepository());
        setField(tagResultService, "tagDraftManager", new StubTagDraftManager());
        setField(tagResultService, "tagResultPersistenceWorker",
                new StubTagResultPersistenceWorker(tagResultRepository));

        TagResultSaveReqVO unknownSourceResult = createWeatherResult("晴天", "task-001");
        unknownSourceResult.setResultSource("NOT_IN_ENUM");
        ServiceException unknownSourceException = assertThrows(ServiceException.class,
                () -> tagResultService.createResults(List.of(unknownSourceResult)));
        assertEquals(TAG_RESULT_SOURCE_INVALID.getCode(), unknownSourceException.getCode());

        TagResultSaveReqVO blankSourceResult = createWeatherResult("晴天", "task-001");
        blankSourceResult.setResultSource("  ");
        ServiceException blankSourceException = assertThrows(ServiceException.class,
                () -> tagResultService.createResults(List.of(blankSourceResult)));
        assertEquals(TAG_RESULT_SOURCE_INVALID.getCode(), blankSourceException.getCode());

        TagResultSaveReqVO nullSourceResult = createWeatherResult("晴天", "task-001");
        nullSourceResult.setResultSource(null);
        ServiceException nullSourceException = assertThrows(ServiceException.class,
                () -> tagResultService.createResults(List.of(nullSourceResult)));
        assertEquals(TAG_RESULT_SOURCE_INVALID.getCode(), nullSourceException.getCode());

        assertTrue(tagResultRepository.insertedTagResultList.isEmpty());
    }

    @Test
    void shouldRejectResultWhenTaggerKeyIsBlank() throws Exception {
        TagResultServiceImpl tagResultService = new TagResultServiceImpl();
        StubTagResultRepository tagResultRepository = new StubTagResultRepository();
        setField(tagResultService, "tagResultRepository", tagResultRepository);
        setField(tagResultService, "tagDefinitionRepository", new StubTagDefinitionRepository());
        setField(tagResultService, "tagCategoryRepository", new StubTagCategoryRepository());
        setField(tagResultService, "tagTreeVersionRepository", new StubTagTreeVersionRepository());
        setField(tagResultService, "tagDraftManager", new StubTagDraftManager());
        setField(tagResultService, "tagResultPersistenceWorker",
                new StubTagResultPersistenceWorker(tagResultRepository));

        TagResultSaveReqVO nullTaggerResult = createWeatherResult("晴天", "task-001");
        nullTaggerResult.setTaggerKey(null);
        ServiceException nullTaggerException = assertThrows(ServiceException.class,
                () -> tagResultService.createResults(List.of(nullTaggerResult)));
        assertEquals(TAG_RESULT_TAGGER_KEY_INVALID.getCode(), nullTaggerException.getCode());

        TagResultSaveReqVO blankTaggerResult = createWeatherResult("晴天", "task-001");
        blankTaggerResult.setTaggerKey("");
        ServiceException blankTaggerException = assertThrows(ServiceException.class,
                () -> tagResultService.createResults(List.of(blankTaggerResult)));
        assertEquals(TAG_RESULT_TAGGER_KEY_INVALID.getCode(), blankTaggerException.getCode());

        TagResultSaveReqVO whitespaceTaggerResult = createWeatherResult("晴天", "task-001");
        whitespaceTaggerResult.setTaggerKey("  ");
        ServiceException whitespaceTaggerException = assertThrows(ServiceException.class,
                () -> tagResultService.createResults(List.of(whitespaceTaggerResult)));
        assertEquals(TAG_RESULT_TAGGER_KEY_INVALID.getCode(), whitespaceTaggerException.getCode());

        // 校验发生在写库之前：整批拒绝，既不删除也不插入判重身份相同的旧行。
        assertTrue(tagResultRepository.insertedTagResultList.isEmpty());
        assertTrue(tagResultRepository.batchDeletedResults.isEmpty());
    }

    @Test
    void shouldListAllResultSourceEnumValues() throws Exception {
        TagResultServiceImpl tagResultService = new TagResultServiceImpl();
        List<TagResultSourceSimpleRespVO> resultSourceList = tagResultService.listResultSources();
        assertEquals(TagResultSourceEnum.values().length, resultSourceList.size());
        assertTrue(resultSourceList.stream().anyMatch(resultSource -> TagResultSourceEnum.DC_MANUAL.getCode().equals(resultSource.getCode())
                && TagResultSourceEnum.DC_MANUAL.getName().equals(resultSource.getName())));
    }

    @Test
    void shouldRequireCreateTimeRangeForPartitionPruning() {
        assertQueryTimeValidationError(null, null, TAG_RESULT_QUERY_TIME_REQUIRED.getCode());
    }

    @Test
    void shouldRejectReversedCreateTimeRange() {
        LocalDateTime createTimeStart = LocalDateTime.of(2026, 10, 1, 0, 0);
        LocalDateTime createTimeEnd = LocalDateTime.of(2026, 9, 30, 23, 59);

        assertQueryTimeValidationError(createTimeStart, createTimeEnd,
                TAG_RESULT_QUERY_TIME_RANGE_INVALID.getCode());
    }

    @Test
    void shouldRejectCreateTimeRangeLongerThanOneYear() {
        LocalDateTime createTimeStart = LocalDateTime.of(2026, 1, 1, 0, 0);
        LocalDateTime createTimeEnd = LocalDateTime.of(2027, 1, 1, 0, 1);

        assertQueryTimeValidationError(createTimeStart, createTimeEnd,
                TAG_RESULT_QUERY_TIME_RANGE_TOO_LARGE.getCode());
    }

    private void assertQueryTimeValidationError(LocalDateTime createTimeStart,
                                                LocalDateTime createTimeEnd,
                                                Integer expectedErrorCode) {
        TagResultPageReqVO tagResultPageReqVO = new TagResultPageReqVO();
        tagResultPageReqVO.setCreateTimeStart(createTimeStart);
        tagResultPageReqVO.setCreateTimeEnd(createTimeEnd);

        ServiceException tagResultQueryException = assertThrows(ServiceException.class,
                () -> new TagResultServiceImpl().getResultPage(tagResultPageReqVO));
        assertEquals(expectedErrorCode, tagResultQueryException.getCode());
    }

    private void setField(Object targetObject, String fieldName, Object fieldValue) throws Exception {
        Field field = targetObject.getClass().getDeclaredField(fieldName);
        field.setAccessible(true);
        field.set(targetObject, fieldValue);
    }

    private static final class StubTagResultRepository extends TagResultRepository {

        private TagResultQuery receivedTagResultQuery;
        private String receivedEntityType;
        private String receivedEntityId;
        private String receivedSource;
        private List<String> receivedResultSources;
        private LocalDateTime receivedCreateTimeStart;
        private LocalDateTime receivedCreateTimeEnd;
        private final List<TagResultDO> insertedTagResultList = new ArrayList<>();
        private final List<TagResultDO> batchDeletedResults = new ArrayList<>();
        private final List<String> persistenceOperationList = new ArrayList<>();
        private boolean returnEmptyPage;

        @Override
        public int deleteByIdentityBatch(List<TagResultDO> tagResultList) {
            persistenceOperationList.add("DELETE");
            batchDeletedResults.addAll(tagResultList);
            return tagResultList.size();
        }

        @Override
        public void insert(TagResultDO tagResult) {
            insertedTagResultList.add(tagResult);
        }

        @Override
        public void insertBatch(List<TagResultDO> tagResultList) {
            persistenceOperationList.add("INSERT");
            for (int index = 0; index < tagResultList.size(); index++) {
                TagResultDO tagResult = tagResultList.get(index);
                tagResult.setId((long) index + 1);
                insertedTagResultList.add(tagResult);
            }
        }

        @Override
        public TagResultPageSlice selectPage(TagResultQuery tagResultQuery) {
            receivedTagResultQuery = tagResultQuery;
            if (returnEmptyPage) {
                return TagResultPageSlice.empty();
            }
            return new TagResultPageSlice(List.of(tagResult()), false, false);
        }

        @Override
        public List<TagResultDO> selectListByEntity(String entityType, String entityId, String source,
                                                    List<String> resultSources,
                                                    LocalDateTime createTimeStart, LocalDateTime createTimeEnd) {
            receivedEntityType = entityType;
            receivedEntityId = entityId;
            receivedSource = source;
            receivedResultSources = resultSources;
            receivedCreateTimeStart = createTimeStart;
            receivedCreateTimeEnd = createTimeEnd;
            return List.of(tagResult());
        }

        private TagResultDO tagResult() {
            TagResultDO tagResult = new TagResultDO();
            tagResult.setId(1L);
            tagResult.setEntityType("CLIP");
            tagResult.setEntityId("clip-001");
            tagResult.setEntityVin("LDC12345678900001");
            tagResult.setTargetId("target-001");
            tagResult.setTagCode("tag_distance");
            tagResult.setTagName("距离");
            tagResult.setValueType("NUMBER");
            tagResult.setTagValue("23.5");
            tagResult.setResultSource("AI");
            tagResult.setTaggerKey("EgoFrameTagger");
            tagResult.setTagTreeVersion("v1.0");
            tagResult.setCreator("system");
            tagResult.setUpdater("importer");
            tagResult.setCreateTime(LocalDateTime.of(2026, 9, 1, 0, 0));
            return tagResult;
        }
    }

    private static final class StubTagResultPersistenceWorker extends TagResultPersistenceWorker {

        private final TagResultRepository tagResultRepository;
        private final List<List<TagResultDO>> persistedGroupList = new ArrayList<>();

        private StubTagResultPersistenceWorker(TagResultRepository tagResultRepository) {
            this.tagResultRepository = tagResultRepository;
        }

        @Override
        public void persist(List<TagResultDO> tagResultList) {
            persistedGroupList.add(new ArrayList<>(tagResultList));
            tagResultRepository.deleteByIdentityBatch(tagResultList);
            tagResultRepository.insertBatch(tagResultList);
        }
    }

    private static final class CountingExecutor implements Executor {

        private int executionCount;

        @Override
        public void execute(Runnable command) {
            executionCount++;
            command.run();
        }
    }

    /** 只记录被提交的批次，不触发事务同步器和登记线程池。 */
    private static final class StubTagUsageRegistryWorker extends TagUsageRegistryWorker {

        private final List<List<TagResultDO>> submittedBatchList = new ArrayList<>();

        @Override
        public void submitAfterCommit(List<TagResultDO> tagResultList) {
            submittedBatchList.add(new ArrayList<>(tagResultList));
        }
    }

    private static final class StubTagDefinitionRepository extends TagDefinitionRepository {

        private int batchQueryCount;

        @Override
        public TagDefinitionDO selectByCode(String tagDefinitionCode) {
            if (!"tag_weather".equals(tagDefinitionCode)) {
                return null;
            }
            TagDefinitionDO tagDefinition = new TagDefinitionDO();
            tagDefinition.setTagCode(tagDefinitionCode);
            tagDefinition.setTagName("天气");
            tagDefinition.setCategoryCode("cate_weather");
            tagDefinition.setValueType("ENUM");
            tagDefinition.setValueConfig("[\"晴天\",\"多云\"]");
            tagDefinition.setStatus(TagEnableStatusEnum.ENABLED.getCode());
            return tagDefinition;
        }

        @Override
        public List<TagDefinitionDO> selectByTagDefinitionCodes(
                Collection<String> tagDefinitionCodeCollection) {
            batchQueryCount++;
            List<TagDefinitionDO> tagDefinitionList = new ArrayList<>();
            if (tagDefinitionCodeCollection.contains("tag_weather")) {
                tagDefinitionList.add(selectByCode("tag_weather"));
            }
            if (tagDefinitionCodeCollection.contains("tag_distance")) {
                TagDefinitionDO tagDefinition = new TagDefinitionDO();
                tagDefinition.setTagCode("tag_distance");
                tagDefinition.setValueUnit("km");
                tagDefinitionList.add(tagDefinition);
            }
            return tagDefinitionList;
        }
    }

    private static final class StubTagCategoryRepository extends TagCategoryRepository {

        @Override
        public List<TagCategoryDO> selectAll() {
            TagCategoryDO tagCategory = new TagCategoryDO();
            tagCategory.setCategoryCode("cate_weather");
            tagCategory.setParentCategoryCode(TagCategoryDO.ROOT_PARENT_CATEGORY_CODE);
            tagCategory.setStatus(TagEnableStatusEnum.ENABLED.getCode());
            return List.of(tagCategory);
        }

        @Override
        public TagCategoryDO selectByCode(String tagCategoryCode) {
            TagCategoryDO tagCategory = new TagCategoryDO();
            tagCategory.setCategoryCode(tagCategoryCode);
            tagCategory.setParentCategoryCode(TagCategoryDO.ROOT_PARENT_CATEGORY_CODE);
            tagCategory.setStatus(TagEnableStatusEnum.ENABLED.getCode());
            return tagCategory;
        }
    }

    private static final class StubTagTreeVersionRepository extends TagTreeVersionRepository {

        private int metadataQueryCount;

        @Override
        public List<TagTreeVersionDO> selectMetadataByTagTreeVersionCodes(
                Collection<String> tagTreeVersionCodeCollection) {
            metadataQueryCount++;
            TagTreeVersionDO tagTreeVersion = new TagTreeVersionDO();
            tagTreeVersion.setId(1L);
            tagTreeVersion.setVersionCode("v1.0");
            return List.of(tagTreeVersion);
        }
    }

    private static final class StubTagDraftManager extends TagDraftManager {

        private int snapshotIndexQueryCount;

        @Override
        public TagTreeVersionDO getActiveVersionMetadata() {
            return null;
        }

        @Override
        public TagTreeVersionDO getActiveVersion() {
            return null;
        }

        @Override
        public TagTreeDTO parseSnapshot(TagTreeVersionDO tagTreeVersion) {
            return buildSnapshot();
        }

        @Override
        public TagTreeSnapshotIndex getSnapshotIndex(TagTreeVersionDO tagTreeVersion) {
            snapshotIndexQueryCount++;
            return new TagTreeSnapshotIndex(buildSnapshot());
        }

        private TagTreeDTO buildSnapshot() {
            TagDefinitionDTO tagTreeTag = new TagDefinitionDTO();
            tagTreeTag.setTagCode("tag_distance");
            tagTreeTag.setCategoryCode("cate_attribute");
            tagTreeTag.setValueUnit("m");
            TagCategoryDTO tagTreeNode = new TagCategoryDTO();
            tagTreeNode.setParentCategoryCode("");
            tagTreeNode.setCategoryCode("cate_attribute");
            tagTreeNode.setChildren(new ArrayList<>());
            tagTreeNode.setTags(new ArrayList<>(List.of(tagTreeTag)));
            TagTreeDTO tagTree = new TagTreeDTO();
            tagTree.setTree(new ArrayList<>(List.of(tagTreeNode)));
            return tagTree;
        }
    }
}

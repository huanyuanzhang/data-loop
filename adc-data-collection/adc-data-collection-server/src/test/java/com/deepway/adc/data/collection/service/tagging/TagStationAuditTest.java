package com.deepway.adc.data.collection.service.tagging;

import com.deepway.adc.data.collection.api.tagging.dto.TagStationLoginReqDTO;
import com.deepway.adc.data.collection.api.tagging.dto.TagStationLoginRespDTO;
import com.deepway.adc.data.collection.api.tagging.dto.TagStationManualRecordReqDTO;
import com.deepway.adc.data.collection.api.tagging.dto.TagStationOpenTaskReqDTO;
import com.deepway.adc.data.collection.api.tagging.dto.TagStationOpenTaskRespDTO;
import com.deepway.adc.data.collection.api.tagging.dto.TagStationRecordRespDTO;
import com.deepway.adc.data.collection.api.tagging.dto.TagStationStopReqDTO;
import com.deepway.adc.data.collection.api.tagging.dto.TagStationSubmitReqDTO;
import com.deepway.adc.data.collection.api.tagging.dto.TagStationSubmitRespDTO;
import com.deepway.adc.data.collection.dal.dataobject.tagging.TagAccessCodeDO;
import com.deepway.adc.data.collection.dal.dataobject.tagging.TagPlanDO;
import com.deepway.adc.data.collection.dal.dataobject.tagging.TagPlanItemDO;
import com.deepway.adc.data.collection.dal.dataobject.tagging.TagRecordDO;
import com.deepway.adc.data.collection.dal.dataobject.tagging.TagTaskDO;
import com.deepway.adc.data.collection.dal.redis.tagging.TagIdempotencyRedisDAO;
import com.deepway.adc.data.collection.dal.redis.tagging.TagLoginLockRedisDAO;
import com.deepway.adc.data.collection.dal.redis.tagging.TagRunningRedisDAO;
import com.deepway.adc.data.collection.dal.redis.tagging.TagStationSessionRedisDAO;
import com.deepway.adc.data.collection.enums.tagging.TagAccessCodeStatusEnum;
import com.deepway.adc.data.collection.enums.tagging.TagInputModeEnum;
import com.deepway.adc.data.collection.enums.tagging.TagPlanStatusEnum;
import com.deepway.adc.data.collection.enums.tagging.TagRecordStatusEnum;
import com.deepway.adc.data.collection.enums.tagging.TagTaskStatusEnum;
import com.deepway.adc.data.collection.framework.mybatis.handler.DataCollectionDBFieldHandler;
import com.deepway.adc.data.collection.repository.tagging.TagAccessCodeRepository;
import com.deepway.adc.data.collection.repository.tagging.TagPlanItemRepository;
import com.deepway.adc.data.collection.repository.tagging.TagPlanRepository;
import com.deepway.adc.data.collection.repository.tagging.TagRecordRepository;
import com.deepway.adc.data.collection.repository.tagging.TagTaskRepository;
import com.deepway.adc.data.collection.service.dto.tagging.TagStationSessionDTO;
import com.deepway.adc.framework.common.exception.ServiceException;
import com.deepway.adc.framework.mybatis.core.dataobject.BaseDO;
import org.apache.ibatis.reflection.SystemMetaObject;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.api.function.Executable;
import org.mockito.ArgumentCaptor;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.test.util.ReflectionTestUtils;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.List;
import java.util.Map;

import static com.deepway.adc.data.collection.enums.tagging.TagErrorCodeConstants.TAG_STATION_TOKEN_INVALID;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNotSame;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.verifyNoMoreInteractions;
import static org.mockito.Mockito.when;

/**
 * 打标台无平台登录态的审计回归：真实 Service / 字段填充器，Repository 与 Redis 全部 mock。
 * 不启动 Spring、不连接数据库；openTask 串联真实 TagTaskServiceImpl，避免 mock 掉审计赋值。
 */
@ExtendWith(MockitoExtension.class)
class TagStationAuditTest {

    private static final String TAGGER = "station-tagger";
    private static final String ORIGINAL_CREATOR = "original-creator";
    private static final String TOKEN = "station-token";
    private static final String VEHICLE = "E2521_2286";
    private static final String PLAN_NO = "audit-plan";
    private static final Long PLAN_ID = 11L;
    private static final Long CODE_ID = 22L;
    private static final Long TASK_ID = 33L;
    private static final Long ITEM_ID = 44L;
    private static final Long RECORD_ID = 55L;
    private static final long START_TIME = 1785917754978L;
    private static final long END_TIME = START_TIME + 30000L;
    private static final ZoneId SHANGHAI = ZoneId.of("Asia/Shanghai");

    @Mock
    private TagAccessCodeRepository tagAccessCodeRepository;
    @Mock
    private TagPlanRepository tagPlanRepository;
    @Mock
    private TagPlanItemRepository tagPlanItemRepository;
    @Mock
    private TagTaskRepository tagTaskRepository;
    @Mock
    private TagRecordRepository tagRecordRepository;
    @Mock
    private TagStationSessionRedisDAO tagStationSessionRedisDAO;
    @Mock
    private TagRunningRedisDAO tagRunningRedisDAO;
    @Mock
    private TagLoginLockRedisDAO tagLoginLockRedisDAO;
    @Mock
    private TagIdempotencyRedisDAO tagIdempotencyRedisDAO;
    @InjectMocks
    private TagStationServiceImpl stationService;

    private final DataCollectionDBFieldHandler fieldHandler = new DataCollectionDBFieldHandler();

    @BeforeEach
    void setUp() {
        SecurityContextHolder.clearContext();
        assertAnonymous();
        TagTaskServiceImpl taskService = new TagTaskServiceImpl();
        ReflectionTestUtils.setField(taskService, "tagTaskRepository", tagTaskRepository);
        ReflectionTestUtils.setField(stationService, "tagTaskService", taskService);
    }

    @AfterEach
    void tearDown() {
        try {
            assertAnonymous();
        } finally {
            SecurityContextHolder.clearContext();
        }
    }

    @Test
    void login_updatesAccessCodeWithBoundTaggerWithoutCarryingCreator() {
        TagAccessCodeDO code = new TagAccessCodeDO();
        code.setId(CODE_ID);
        code.setAccessCode("ABCD1234");
        code.setTagger(TAGGER);
        code.setCodeStatus(TagAccessCodeStatusEnum.EFFECTIVE.getCode());
        code.setExpireTime(LocalDateTime.now().plusDays(1));
        code.setCreator(ORIGINAL_CREATOR);
        code.setUpdater("previous-updater");
        when(tagAccessCodeRepository.selectByAccessCode("ABCD1234")).thenReturn(code);
        when(tagPlanRepository.selectByPlanNo(PLAN_NO)).thenReturn(plan());
        TagStationLoginReqDTO request = new TagStationLoginReqDTO();
        request.setAccessCode(" abcd1234 ");
        request.setPlanNo(PLAN_NO);

        TagStationLoginRespDTO response = stationService.login(request);

        ArgumentCaptor<TagAccessCodeDO> captor = ArgumentCaptor.forClass(TagAccessCodeDO.class);
        verify(tagAccessCodeRepository).update(captor.capture());
        TagAccessCodeDO update = captor.getValue();
        assertNotSame(code, update);
        assertEquals(CODE_ID, update.getId());
        assertNotNull(update.getLastUsedTime());
        assertUpdateAudit(update);
        assertEquals(ORIGINAL_CREATOR, code.getCreator());
        assertEquals("previous-updater", code.getUpdater());
        ArgumentCaptor<TagStationSessionDTO> sessionCaptor = ArgumentCaptor.forClass(TagStationSessionDTO.class);
        verify(tagStationSessionRedisDAO).save(sessionCaptor.capture());
        assertEquals(TAGGER, sessionCaptor.getValue().getTagger());
        assertEquals(CODE_ID, sessionCaptor.getValue().getAccessCodeId());
        assertEquals(PLAN_ID, sessionCaptor.getValue().getPlanId());
        assertNotNull(response.getStationToken());
        assertFalse(response.getStationToken().isBlank());
        assertEquals(response.getStationToken(), sessionCaptor.getValue().getStationToken());
        assertEquals(TAGGER, response.getTagger());
        verifyNoInteractions(tagTaskRepository, tagRecordRepository);
    }

    @Test
    void openTask_insertsThroughRealTaskServiceWithSessionTaggerAudit() {
        TagStationSessionDTO session = stubOpenSession();
        doAnswer(invocation -> {
            TagTaskDO task = invocation.getArgument(0);
            task.setId(TASK_ID);
            return null;
        }).when(tagTaskRepository).insert(any(TagTaskDO.class));

        TagStationOpenTaskRespDTO response = stationService.openTask(openRequest());

        ArgumentCaptor<TagTaskDO> captor = ArgumentCaptor.forClass(TagTaskDO.class);
        verify(tagTaskRepository).insert(captor.capture());
        TagTaskDO inserted = captor.getValue();
        assertEquals(TASK_ID, response.getTaskId());
        assertEquals(PLAN_ID, inserted.getPlanId());
        assertEquals(CODE_ID, inserted.getAccessCodeId());
        assertEquals(VEHICLE, inserted.getVehicleNo());
        assertEquals(TAGGER, inserted.getTagger());
        assertEquals(TagTaskStatusEnum.RUNNING.getCode(), inserted.getTaskStatus());
        assertEquals(Integer.valueOf(0), inserted.getRecordCount());
        assertNotNull(inserted.getBizDate());
        assertEquals(response.getBizDate(), inserted.getBizDate());
        assertInsertAudit(inserted);
        verify(tagTaskRepository).selectRunningByPlanVehicleDate(PLAN_ID, VEHICLE, inserted.getBizDate());
        verify(tagTaskRepository, never()).update(any());
        verify(tagStationSessionRedisDAO).save(session);
        assertEquals(TASK_ID, session.getTaskId());
        assertEquals(TAGGER, session.getTagger());
        verifyNoInteractions(tagRecordRepository);
    }

    @Test
    void openTask_reusesSameAccessCodeTaskWithoutInsertingOrChangingAudit() {
        TagStationSessionDTO session = stubOpenSession();
        TagTaskDO existing = runningTask();
        when(tagTaskRepository.selectRunningByPlanVehicleDate(eq(PLAN_ID), eq(VEHICLE), any(LocalDate.class))).thenReturn(existing);
        when(tagTaskRepository.selectById(TASK_ID)).thenReturn(existing);

        TagStationOpenTaskRespDTO response = stationService.openTask(openRequest());

        assertEquals(TASK_ID, response.getTaskId());
        assertEquals(TASK_ID, session.getTaskId());
        assertEquals(ORIGINAL_CREATOR, existing.getCreator());
        assertEquals("previous-updater", existing.getUpdater());
        verify(tagTaskRepository).selectRunningByPlanVehicleDate(PLAN_ID, VEHICLE, response.getBizDate());
        verify(tagTaskRepository).selectById(TASK_ID);
        verifyNoMoreInteractions(tagTaskRepository);
        verifyNoInteractions(tagRecordRepository);
        verify(tagStationSessionRedisDAO).save(session);
    }

    @Test
    void stop_insertsRealtimeRecordAndPassesSessionTaggerToBothAggregates() {
        stubRecordSession();
        long start = System.currentTimeMillis() - 1000L;
        when(tagRunningRedisDAO.stop(TASK_ID, ITEM_ID)).thenReturn(start);
        when(tagIdempotencyRedisDAO.tryAcquire("stop-request")).thenReturn(true);

        TagStationRecordRespDTO response = stationService.stop(stopRequest());

        TagRecordDO record = assertRecordInsert(TagInputModeEnum.REALTIME);
        assertEquals(Long.valueOf(start), record.getStartTime());
        assertTrue(record.getEndTime() > start);
        assertEquals(record.getEndTime() - start, record.getDurationMs().longValue());
        assertEquals(RECORD_ID, response.getRecordId());
        assertEquals(record.getEndTime(), response.getEndTime());
        assertEquals(Boolean.FALSE, response.getDuplicate());
        verify(tagRunningRedisDAO).stop(TASK_ID, ITEM_ID);
    }

    @Test
    void addManualRecord_insertsManualRecordAndPassesSessionTaggerToBothAggregates() {
        stubRecordSession();
        when(tagIdempotencyRedisDAO.tryAcquire("manual-request")).thenReturn(true);

        TagStationRecordRespDTO response = stationService.addManualRecord(manualRequest());

        TagRecordDO record = assertRecordInsert(TagInputModeEnum.MANUAL);
        assertEquals(Long.valueOf(START_TIME), record.getStartTime());
        assertEquals(Long.valueOf(END_TIME), record.getEndTime());
        assertEquals(Long.valueOf(END_TIME - START_TIME), record.getDurationMs());
        assertEquals(RECORD_ID, response.getRecordId());
        assertEquals(Boolean.FALSE, response.getDuplicate());
        verify(tagRecordRepository).existsIdenticalActive(TASK_ID, "weather", "rain", START_TIME, END_TIME);
        verifyNoInteractions(tagRunningRedisDAO);
    }

    @Test
    void submit_updatesTaskWithSessionTaggerWithoutCarryingExistingCreator() {
        stubSession();
        TagTaskDO existing = runningTask();
        when(tagTaskRepository.selectById(TASK_ID)).thenReturn(existing);
        when(tagRunningRedisDAO.entries(TASK_ID)).thenReturn(Map.of(ITEM_ID.toString(), Long.toString(START_TIME)));
        List<Integer> activeStatuses = List.of(TagRecordStatusEnum.PENDING.getCode(), TagRecordStatusEnum.CONFIRMED.getCode());
        when(tagRecordRepository.countByTaskIdAndStatuses(TASK_ID, activeStatuses)).thenReturn(2L);

        TagStationSubmitRespDTO response = stationService.submit(submitRequest());

        ArgumentCaptor<TagTaskDO> captor = ArgumentCaptor.forClass(TagTaskDO.class);
        verify(tagTaskRepository).update(captor.capture());
        TagTaskDO update = captor.getValue();
        assertNotSame(existing, update);
        assertEquals(TASK_ID, update.getId());
        assertEquals(TagTaskStatusEnum.SUBMITTED.getCode(), update.getTaskStatus());
        assertEquals("finished", update.getRemark());
        assertNotNull(update.getSubmitTime());
        assertUpdateAudit(update);
        assertEquals(ORIGINAL_CREATOR, existing.getCreator());
        assertEquals("previous-updater", existing.getUpdater());
        verify(tagRunningRedisDAO).clear(TASK_ID);
        assertEquals(TASK_ID, response.getTaskId());
        assertEquals(TagTaskStatusEnum.SUBMITTED.getCode(), response.getTaskStatus());
        assertEquals(Integer.valueOf(2), response.getRecordCount());
        assertEquals(List.of(ITEM_ID), response.getDiscardedPlanItemIds());
        verify(tagTaskRepository).selectById(TASK_ID);
        verifyNoMoreInteractions(tagTaskRepository);
        verify(tagRecordRepository).countByTaskIdAndStatuses(TASK_ID, activeStatuses);
        verifyNoMoreInteractions(tagRecordRepository);
    }

    @Test
    void openTask_invalidTokenRejectsBeforeDatabaseAccess() {
        assertInvalidToken(() -> stationService.openTask(openRequest()));
    }

    @Test
    void stop_invalidTokenRejectsBeforeDatabaseAccess() {
        assertInvalidToken(() -> stationService.stop(stopRequest()));
    }

    @Test
    void addManualRecord_invalidTokenRejectsBeforeDatabaseAccess() {
        assertInvalidToken(() -> stationService.addManualRecord(manualRequest()));
    }

    @Test
    void submit_invalidTokenRejectsBeforeDatabaseAccess() {
        assertInvalidToken(() -> stationService.submit(submitRequest()));
    }

    private void assertInvalidToken(Executable action) {
        // 未 stub 的 Redis get 返回 null，模拟令牌过期；所有请求的其余字段均有效。
        ServiceException error = assertThrows(ServiceException.class, action);
        assertEquals(TAG_STATION_TOKEN_INVALID.getCode(), error.getCode());
        verify(tagStationSessionRedisDAO).get(TOKEN);
        verifyNoMoreInteractions(tagStationSessionRedisDAO);
        verifyNoInteractions(tagAccessCodeRepository, tagPlanRepository, tagPlanItemRepository, tagTaskRepository, tagRecordRepository, tagRunningRedisDAO, tagIdempotencyRedisDAO, tagLoginLockRedisDAO);
    }

    private TagRecordDO assertRecordInsert(TagInputModeEnum mode) {
        ArgumentCaptor<TagRecordDO> captor = ArgumentCaptor.forClass(TagRecordDO.class);
        verify(tagRecordRepository).insert(captor.capture());
        TagRecordDO record = captor.getValue();
        assertEquals(TASK_ID, record.getTaskId());
        assertEquals(PLAN_ID, record.getPlanId());
        assertEquals(ITEM_ID, record.getPlanItemId());
        assertEquals(VEHICLE, record.getVehicleNo());
        assertEquals(TAGGER, record.getTagger());
        assertEquals("weather", record.getTagCode());
        assertEquals("rain", record.getTagValue());
        assertEquals("ENUM", record.getValueType());
        assertEquals(mode.getCode(), record.getInputMode());
        assertEquals(TagRecordStatusEnum.PENDING.getCode(), record.getRecordStatus());
        assertInsertAudit(record);
        verify(tagTaskRepository).updateRecordCount(TASK_ID, 1, TAGGER);
        verify(tagTaskRepository).expandRecordTimeBounds(TASK_ID, record.getStartTime(), record.getEndTime(), TAGGER);
        verify(tagTaskRepository).selectById(TASK_ID);
        verifyNoMoreInteractions(tagTaskRepository);
        return record;
    }

    private void assertInsertAudit(BaseDO entity) {
        assertAnonymous();
        assertEquals(TAGGER, entity.getCreator());
        assertEquals(TAGGER, entity.getUpdater());
        fieldHandler.insertFill(SystemMetaObject.forObject(entity));
        assertEquals(TAGGER, entity.getCreator());
        assertEquals(TAGGER, entity.getUpdater());
        assertNotNull(entity.getCreateTime());
        assertNotNull(entity.getUpdateTime());
        LocalDateTime createTime = entity.getCreateTime();
        fieldHandler.updateFill(SystemMetaObject.forObject(entity));
        assertEquals(TAGGER, entity.getCreator());
        assertEquals(TAGGER, entity.getUpdater());
        assertEquals(createTime, entity.getCreateTime());
        assertNotNull(entity.getUpdateTime());
        assertAnonymous();
    }

    private void assertUpdateAudit(BaseDO update) {
        assertAnonymous();
        // 更新必须是补丁实体，不得把原 creator 或当前打标人带入 creator 列。
        assertNull(update.getCreator());
        assertNull(update.getCreateTime());
        assertEquals(TAGGER, update.getUpdater());
        fieldHandler.updateFill(SystemMetaObject.forObject(update));
        assertNull(update.getCreator());
        assertNull(update.getCreateTime());
        assertEquals(TAGGER, update.getUpdater());
        assertNotNull(update.getUpdateTime());
        assertAnonymous();
    }

    private void assertAnonymous() {
        assertNull(SecurityContextHolder.getContext().getAuthentication(), "打标台审计不得依赖平台登录态");
    }

    private TagStationSessionDTO stubSession() {
        TagStationSessionDTO session = new TagStationSessionDTO();
        session.setStationToken(TOKEN);
        session.setPlanId(PLAN_ID);
        session.setPlanNo(PLAN_NO);
        session.setAccessCodeId(CODE_ID);
        session.setTagger(TAGGER);
        session.setTaskId(TASK_ID);
        session.setVehicleNo(VEHICLE);
        session.setBizDate(LocalDate.now(SHANGHAI));
        when(tagStationSessionRedisDAO.get(TOKEN)).thenReturn(session);
        return session;
    }

    private TagStationSessionDTO stubOpenSession() {
        TagStationSessionDTO session = stubSession();
        session.setTaskId(null);
        session.setVehicleNo(null);
        session.setBizDate(null);
        when(tagPlanRepository.selectById(PLAN_ID)).thenReturn(plan());
        when(tagRunningRedisDAO.entries(TASK_ID)).thenReturn(Map.of());
        return session;
    }

    private void stubRecordSession() {
        stubSession();
        when(tagTaskRepository.selectById(TASK_ID)).thenReturn(runningTask());
        TagPlanItemDO item = new TagPlanItemDO();
        item.setId(ITEM_ID);
        item.setPlanId(PLAN_ID);
        item.setTagCode("weather");
        item.setTagName("天气");
        item.setValueType("ENUM");
        item.setTagValue("rain");
        when(tagPlanItemRepository.selectById(ITEM_ID)).thenReturn(item);
        doAnswer(invocation -> {
            TagRecordDO record = invocation.getArgument(0);
            record.setId(RECORD_ID);
            return null;
        }).when(tagRecordRepository).insert(any(TagRecordDO.class));
    }

    private TagPlanDO plan() {
        TagPlanDO plan = new TagPlanDO();
        plan.setId(PLAN_ID);
        plan.setPlanNo(PLAN_NO);
        plan.setPlanName("审计回归计划");
        plan.setPlanStatus(TagPlanStatusEnum.RUNNING.getCode());
        plan.setVehicleScope(List.of(VEHICLE));
        LocalDate today = LocalDate.now(SHANGHAI);
        plan.setDateFrom(today.minusDays(1));
        plan.setDateTo(today.plusDays(1));
        return plan;
    }

    private TagTaskDO runningTask() {
        TagTaskDO task = new TagTaskDO();
        task.setId(TASK_ID);
        task.setPlanId(PLAN_ID);
        task.setAccessCodeId(CODE_ID);
        task.setVehicleNo(VEHICLE);
        task.setBizDate(LocalDate.now(SHANGHAI));
        task.setTagger(TAGGER);
        task.setTaskStatus(TagTaskStatusEnum.RUNNING.getCode());
        task.setRecordCount(2);
        task.setCreator(ORIGINAL_CREATOR);
        task.setUpdater("previous-updater");
        return task;
    }

    private TagStationOpenTaskReqDTO openRequest() {
        TagStationOpenTaskReqDTO request = new TagStationOpenTaskReqDTO();
        request.setStationToken(TOKEN);
        request.setVehicleNo(VEHICLE);
        return request;
    }

    private TagStationStopReqDTO stopRequest() {
        TagStationStopReqDTO request = new TagStationStopReqDTO();
        request.setStationToken(TOKEN);
        request.setPlanItemId(ITEM_ID);
        request.setClientRequestId("stop-request");
        request.setClientEndMillis(END_TIME);
        request.setClockOffsetMillis(0L);
        return request;
    }

    private TagStationManualRecordReqDTO manualRequest() {
        TagStationManualRecordReqDTO request = new TagStationManualRecordReqDTO();
        request.setStationToken(TOKEN);
        request.setPlanItemId(ITEM_ID);
        request.setStartTime(START_TIME);
        request.setEndTime(END_TIME);
        request.setClientRequestId("manual-request");
        return request;
    }

    private TagStationSubmitReqDTO submitRequest() {
        TagStationSubmitReqDTO request = new TagStationSubmitReqDTO();
        request.setStationToken(TOKEN);
        request.setRemark("finished");
        return request;
    }
}

package com.deepway.adc.datamini.service.impl;

import com.deepway.adc.datamini.controller.vo.clip.TimeRangeReqVO;
import com.deepway.adc.datamini.controller.vo.mining.MiningTaskConditionSnapshotReqVO;
import com.deepway.adc.datamini.controller.vo.quickcondition.QuickConditionRespVO;
import com.deepway.adc.datamini.controller.vo.quickcondition.QuickConditionSaveReqVO;
import com.deepway.adc.datamini.dal.dataobject.QuickConditionDO;
import com.deepway.adc.datamini.enums.QuickConditionVisibilityEnum;
import com.deepway.adc.datamini.repository.QuickConditionRepository;
import com.deepway.adc.framework.common.exception.ServiceException;
import com.deepway.adc.framework.common.exception.enums.GlobalErrorCodeConstants;
import com.deepway.adc.framework.security.core.LoginUser;
import com.deepway.adc.framework.security.core.util.SecurityFrameworkUtils;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.security.core.context.SecurityContextHolder;

import java.lang.reflect.Field;
import java.util.List;

import static com.deepway.adc.datamini.enums.ErrorCodeConstants.INVALID_COLLECT_TIME;
import static com.deepway.adc.datamini.enums.ErrorCodeConstants.QUICK_CONDITION_DELETE_FORBIDDEN;
import static com.deepway.adc.datamini.enums.ErrorCodeConstants.QUICK_CONDITION_NOT_FOUND;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/**
 * 快捷查询条件落库 Service 回归测试。
 * <p>
 * 登录态通过框架 {@link SecurityFrameworkUtils#setLoginUser} 注入 SecurityContextHolder，
 * 不做静态 mock；每个用例后清空上下文。
 */
class QuickConditionServiceImplTest {

    private QuickConditionRepository quickConditionRepository;
    private QuickConditionServiceImpl quickConditionService;

    @BeforeEach
    void setUp() throws Exception {
        quickConditionRepository = mock(QuickConditionRepository.class);
        quickConditionService = new QuickConditionServiceImpl();
        setField(quickConditionService, "quickConditionRepository", quickConditionRepository);
        setField(quickConditionService, "objectMapper", new ObjectMapper());
    }

    @AfterEach
    void tearDown() {
        SecurityContextHolder.clearContext();
    }

    @Test
    void shouldCreateWithLoginUserIdAndReturnGeneratedId() throws Exception {
        loginAs(1024L);
        doAnswer(invocation -> {
            QuickConditionDO row = invocation.getArgument(0);
            row.setId(12L);
            return 1;
        }).when(quickConditionRepository).insert(any(QuickConditionDO.class));

        Long id = quickConditionService.createQuickCondition(saveRequest("夜间场景", QuickConditionVisibilityEnum.SHARED));

        assertEquals(12L, id);
        ArgumentCaptor<QuickConditionDO> captor = ArgumentCaptor.forClass(QuickConditionDO.class);
        verify(quickConditionRepository).insert(captor.capture());
        QuickConditionDO saved = captor.getValue();
        assertEquals("夜间场景", saved.getName());
        assertEquals("SHARED", saved.getVisibility());
        assertEquals(1024L, saved.getUserId(), "创建人必须取自登录态");
        assertEquals(1024L, saved.getUpdaterUserId(), "创建时更新操作人=创建人");
        assertEquals(0, saved.getDeleted());
        JsonNode snapshot = new ObjectMapper().readTree(saved.getConditionSnapshot());
        assertEquals("2025-01-01T00:00:00Z", snapshot.get("collectTime").get("start").asText());
    }

    @Test
    void shouldRejectCollectTimeWithBothFixedAndRelative() {
        loginAs(1024L);
        QuickConditionSaveReqVO reqVO = saveRequest("夜间场景", QuickConditionVisibilityEnum.USER);
        reqVO.getConditionSnapshot().setCollectTime(new TimeRangeReqVO("2025-01-01T00:00:00Z", "2025-01-31T23:59:59Z", 7));

        ServiceException ex = assertThrows(ServiceException.class, () -> quickConditionService.createQuickCondition(reqVO));
        assertEquals(INVALID_COLLECT_TIME.getCode(), ex.getCode());
        verify(quickConditionRepository, never()).insert(any(QuickConditionDO.class));
    }

    @Test
    void shouldListOwnAndSharedWithSnapshotEcho() {
        loginAs(1024L);
        QuickConditionDO shared = row(2L, 2048L, "SHARED", "{\"collectTime\":{\"start\":\"2025-01-01T00:00:00Z\"}}");
        QuickConditionDO own = row(1L, 1024L, "USER", "{\"collectTime\":{\"days\":7}}");
        when(quickConditionRepository.selectVisible(1024L)).thenReturn(List.of(shared, own));

        List<QuickConditionRespVO> result = quickConditionService.listQuickConditions();

        assertEquals(2, result.size());
        QuickConditionRespVO first = result.get(0);
        assertEquals(2L, first.getId());
        assertEquals("条件2", first.getName());
        assertEquals("SHARED", first.getVisibility());
        assertEquals(2048L, first.getUserId());
        assertEquals(2048L, first.getUpdaterUserId());
        assertEquals("2025-01-01T00:00:00Z", first.getConditionSnapshot().get("collectTime").get("start").asText());
        assertEquals(7, result.get(1).getConditionSnapshot().get("collectTime").get("days").asInt(), "快照必须回显为嵌套 JSON 对象");
    }

    @Test
    void shouldThrowNotFoundWhenDeleteMissing() {
        loginAs(1024L);
        when(quickConditionRepository.selectById(99L)).thenReturn(null);

        ServiceException ex = assertThrows(ServiceException.class, () -> quickConditionService.deleteQuickCondition(99L));
        assertEquals(QUICK_CONDITION_NOT_FOUND.getCode(), ex.getCode());
        verify(quickConditionRepository, never()).logicalDeleteById(anyLong(), anyLong());
    }

    @Test
    void shouldForbiddenWhenDeleteOthers() {
        loginAs(1024L);
        when(quickConditionRepository.selectById(2L)).thenReturn(row(2L, 2048L, "SHARED", "{}"));

        ServiceException ex = assertThrows(ServiceException.class, () -> quickConditionService.deleteQuickCondition(2L));
        assertEquals(QUICK_CONDITION_DELETE_FORBIDDEN.getCode(), ex.getCode());
        verify(quickConditionRepository, never()).logicalDeleteById(anyLong(), anyLong());
    }

    @Test
    void shouldSoftDeleteOwnWithOperatorRecorded() {
        loginAs(1024L);
        when(quickConditionRepository.selectById(1L)).thenReturn(row(1L, 1024L, "USER", "{}"));
        when(quickConditionRepository.logicalDeleteById(1L, 1024L)).thenReturn(1);

        quickConditionService.deleteQuickCondition(1L);

        verify(quickConditionRepository).logicalDeleteById(1L, 1024L);
    }

    @Test
    void shouldThrowNotFoundWhenConcurrentDelete() {
        loginAs(1024L);
        when(quickConditionRepository.selectById(1L)).thenReturn(row(1L, 1024L, "USER", "{}"));
        when(quickConditionRepository.logicalDeleteById(1L, 1024L)).thenReturn(0);

        ServiceException ex = assertThrows(ServiceException.class, () -> quickConditionService.deleteQuickCondition(1L));
        assertEquals(QUICK_CONDITION_NOT_FOUND.getCode(), ex.getCode());
    }

    @Test
    void shouldRejectAllEntrancesWhenNotLogin() {
        SecurityContextHolder.clearContext();

        assertEquals(GlobalErrorCodeConstants.UNAUTHORIZED.getCode(),
                assertThrows(ServiceException.class, () -> quickConditionService.listQuickConditions()).getCode());
        assertEquals(GlobalErrorCodeConstants.UNAUTHORIZED.getCode(),
                assertThrows(ServiceException.class,
                        () -> quickConditionService.createQuickCondition(saveRequest("夜间场景", QuickConditionVisibilityEnum.USER))).getCode());
        assertEquals(GlobalErrorCodeConstants.UNAUTHORIZED.getCode(),
                assertThrows(ServiceException.class, () -> quickConditionService.deleteQuickCondition(1L)).getCode());
        verifyNoInteractions(quickConditionRepository);
    }

    private void loginAs(Long userId) {
        SecurityFrameworkUtils.setLoginUser(new LoginUser().setId(userId), new MockHttpServletRequest());
    }

    private QuickConditionSaveReqVO saveRequest(String name, QuickConditionVisibilityEnum visibility) {
        QuickConditionSaveReqVO reqVO = new QuickConditionSaveReqVO();
        reqVO.setName(name);
        reqVO.setVisibility(visibility);
        MiningTaskConditionSnapshotReqVO snapshot = new MiningTaskConditionSnapshotReqVO();
        snapshot.setCollectTime(new TimeRangeReqVO("2025-01-01T00:00:00Z", "2025-01-31T23:59:59Z", null));
        reqVO.setConditionSnapshot(snapshot);
        return reqVO;
    }

    private QuickConditionDO row(Long id, Long userId, String visibility, String snapshotJson) {
        QuickConditionDO row = new QuickConditionDO();
        row.setId(id);
        row.setName("条件" + id);
        row.setUserId(userId);
        row.setUpdaterUserId(userId);
        row.setVisibility(visibility);
        row.setConditionSnapshot(snapshotJson);
        row.setDeleted(0);
        return row;
    }

    private static void setField(Object target, String fieldName, Object value) throws Exception {
        Field field = target.getClass().getDeclaredField(fieldName);
        field.setAccessible(true);
        field.set(target, value);
    }
}
package com.deepway.adc.datamini.controller;

import com.deepway.adc.datamini.controller.admin.QuickConditionController;
import com.deepway.adc.datamini.controller.vo.clip.ConditionGroupReqVO;
import com.deepway.adc.datamini.controller.vo.clip.TimeRangeReqVO;
import com.deepway.adc.datamini.controller.vo.mining.MiningTaskConditionSnapshotReqVO;
import com.deepway.adc.datamini.controller.vo.quickcondition.QuickConditionRespVO;
import com.deepway.adc.datamini.controller.vo.quickcondition.QuickConditionSaveReqVO;
import com.deepway.adc.datamini.enums.ConditionLogicEnum;
import com.deepway.adc.datamini.enums.QuickConditionVisibilityEnum;
import com.deepway.adc.datamini.enums.StandardizationStatusEnum;
import com.deepway.adc.datamini.service.QuickConditionService;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import jakarta.validation.Validation;
import jakarta.validation.Validator;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import java.lang.reflect.Field;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * 快捷查询条件的 HTTP 往返契约：钉住三条 URL / 请求体绑定 / 成功响应字段名，
 * 以及强类型快照校验（缺 collectTime、非法 visibility、name 空白、嵌套超 5 层均拒绝）。
 * <p>
 * LocalDateTime 字段（createTime / updateTime）在桩数据里留 null：线上 adc-common 的
 * ldtEpochMillisCustomizer 会把它序列化成 epoch 毫秒，standaloneSetup 拿不到那个 customizer，
 * 断言它的形态等于把测试环境独有的格式钉成契约（口径同 MiningTaskApiContractTest）。
 */
class QuickConditionApiContractTest {

    private static final String QUICK_URL = "/quick/conditions";

    private final ObjectMapper objectMapper = new ObjectMapper();

    @Test
    void shouldKeepCreateRoundTripContract() throws Exception {
        QuickConditionService quickConditionService = mock(QuickConditionService.class);
        when(quickConditionService.createQuickCondition(any(QuickConditionSaveReqVO.class))).thenReturn(12L);
        MockMvc mockMvc = MockMvcBuilders.standaloneSetup(createController(quickConditionService)).build();

        mockMvc.perform(post(QUICK_URL + "/save").contentType(MediaType.APPLICATION_JSON).content("""
                {
                  "name": "夜间场景",
                  "visibility": "SHARED",
                  "conditionSnapshot": {
                    "collectTime": {"start": "2025-01-01T00:00:00Z", "end": "2025-01-31T23:59:59Z"},
                    "metadataFilter": {"standardizationStatus": "STANDARDIZED"},
                    "tagFilter": [{"logic": "AND", "conditions": [], "children": []}]
                  },
                  "page": {"pageNo": 1, "pageSize": 20}
                }
                """)).andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(0))
                .andExpect(jsonPath("$.data").value(12));

        ArgumentCaptor<QuickConditionSaveReqVO> captor = ArgumentCaptor.forClass(QuickConditionSaveReqVO.class);
        verify(quickConditionService).createQuickCondition(captor.capture());
        QuickConditionSaveReqVO bound = captor.getValue();
        assertEquals("夜间场景", bound.getName());
        assertEquals(QuickConditionVisibilityEnum.SHARED, bound.getVisibility());
        assertEquals("2025-01-01T00:00:00Z", bound.getConditionSnapshot().getCollectTime().getStart());
        assertEquals(StandardizationStatusEnum.STANDARDIZED, bound.getConditionSnapshot().getMetadataFilter().getStandardizationStatus());
        assertEquals(ConditionLogicEnum.AND, bound.getConditionSnapshot().getTagFilter().get(0).getLogic());
    }

    @Test
    void shouldKeepListRoundTripContract() throws Exception {
        QuickConditionService quickConditionService = mock(QuickConditionService.class);
        when(quickConditionService.listQuickConditions()).thenReturn(List.of(listItem()));
        MockMvc mockMvc = MockMvcBuilders.standaloneSetup(createController(quickConditionService)).build();

        mockMvc.perform(get(QUICK_URL + "/getList")).andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(0))
                .andExpect(jsonPath("$.data[0].id").value(12))
                .andExpect(jsonPath("$.data[0].name").value("夜间场景"))
                .andExpect(jsonPath("$.data[0].visibility").value("SHARED"))
                .andExpect(jsonPath("$.data[0].userId").value(1024))
                .andExpect(jsonPath("$.data[0].updaterUserId").value(1024))
                .andExpect(jsonPath("$.data[0].conditionSnapshot.collectTime.days").value(7));
    }

    @Test
    void shouldKeepDeleteRoundTripContract() throws Exception {
        QuickConditionService quickConditionService = mock(QuickConditionService.class);
        MockMvc mockMvc = MockMvcBuilders.standaloneSetup(createController(quickConditionService)).build();

        mockMvc.perform(delete(QUICK_URL + "/delete/12")).andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(0))
                .andExpect(jsonPath("$.data").value(true));

        verify(quickConditionService).deleteQuickCondition(12L);
    }

    /** name 是 @NotBlank：空串就不该打到 Service（不断言具体状态码，理由同 MiningTaskApiContractTest，但挡住 404）。 */
    @Test
    void shouldNotReachServiceWhenNameIsBlank() throws Exception {
        QuickConditionService quickConditionService = mock(QuickConditionService.class);
        MockMvc mockMvc = MockMvcBuilders.standaloneSetup(createController(quickConditionService)).build();

        mockMvc.perform(post(QUICK_URL + "/save").contentType(MediaType.APPLICATION_JSON).content("""
                {
                  "name": "",
                  "visibility": "USER",
                  "conditionSnapshot": {"collectTime": {"days": 7}}
                }
                """)).andExpect(result -> assertNotEquals(404, result.getResponse().getStatus(),
                "404 说明 URL 契约已经漂移，本用例要验的是校验拦截而不是路径"));

        verify(quickConditionService, never()).createQuickCondition(any(QuickConditionSaveReqVO.class));
    }

    /** 快照强类型：缺 collectTime 必须被 Bean Validation 拦在 Service 之外。 */
    @Test
    void shouldNotReachServiceWhenCollectTimeMissing() throws Exception {
        QuickConditionService quickConditionService = mock(QuickConditionService.class);
        MockMvc mockMvc = MockMvcBuilders.standaloneSetup(createController(quickConditionService)).build();

        mockMvc.perform(post(QUICK_URL + "/save").contentType(MediaType.APPLICATION_JSON).content("""
                {
                  "name": "夜间场景",
                  "visibility": "USER",
                  "conditionSnapshot": {"metadataFilter": {"standardizationStatus": "STANDARDIZED"}}
                }
                """)).andExpect(result -> assertNotEquals(404, result.getResponse().getStatus()));

        verify(quickConditionService, never()).createQuickCondition(any(QuickConditionSaveReqVO.class));
    }

    /** visibility 非法串走 Jackson 反序列化失败（400），不该打到 Service。 */
    @Test
    void shouldNotReachServiceWhenVisibilityIllegal() throws Exception {
        QuickConditionService quickConditionService = mock(QuickConditionService.class);
        MockMvc mockMvc = MockMvcBuilders.standaloneSetup(createController(quickConditionService)).build();

        mockMvc.perform(post(QUICK_URL + "/save").contentType(MediaType.APPLICATION_JSON).content("""
                {
                  "name": "夜间场景",
                  "visibility": "PRIVATE",
                  "conditionSnapshot": {"collectTime": {"days": 7}}
                }
                """)).andExpect(result -> assertNotEquals(404, result.getResponse().getStatus()));

        verify(quickConditionService, never()).createQuickCondition(any(QuickConditionSaveReqVO.class));
    }

    /** VO 约束直验：name 超 128、visibility 缺失、快照缺失、tagFilter 嵌套 6 层（上限 5）均须报错。 */
    @Test
    void shouldRejectSaveReqVOViolations() {
        Validator validator = Validation.buildDefaultValidatorFactory().getValidator();

        QuickConditionSaveReqVO valid = saveRequest();
        assertTrue(validator.validate(valid).isEmpty(), "合法请求不应有校验违规");

        QuickConditionSaveReqVO longName = saveRequest();
        longName.setName("名".repeat(129));
        assertFalse(validator.validate(longName).isEmpty(), "name 超 128 字符必须拒绝");

        QuickConditionSaveReqVO nullVisibility = saveRequest();
        nullVisibility.setVisibility(null);
        assertFalse(validator.validate(nullVisibility).isEmpty(), "visibility 缺失必须拒绝");

        QuickConditionSaveReqVO nullSnapshot = saveRequest();
        nullSnapshot.setConditionSnapshot(null);
        assertFalse(validator.validate(nullSnapshot).isEmpty(), "条件快照缺失必须拒绝");

        QuickConditionSaveReqVO deepTagFilter = saveRequest();
        ConditionGroupReqVO group = ConditionGroupReqVO.of(ConditionLogicEnum.AND, List.of(), List.of());
        for (int i = 0; i < 5; i++) {
            group = ConditionGroupReqVO.of(ConditionLogicEnum.AND, List.of(), List.of(group));
        }
        deepTagFilter.getConditionSnapshot().setTagFilter(List.of(group));
        assertFalse(validator.validate(deepTagFilter).isEmpty(), "tagFilter 嵌套 6 层（上限 5）必须拒绝");
    }

    private QuickConditionSaveReqVO saveRequest() {
        QuickConditionSaveReqVO reqVO = new QuickConditionSaveReqVO();
        reqVO.setName("夜间场景");
        reqVO.setVisibility(QuickConditionVisibilityEnum.USER);
        MiningTaskConditionSnapshotReqVO snapshot = new MiningTaskConditionSnapshotReqVO();
        snapshot.setCollectTime(new TimeRangeReqVO("2025-01-01T00:00:00Z", "2025-01-31T23:59:59Z", null));
        reqVO.setConditionSnapshot(snapshot);
        return reqVO;
    }

    private QuickConditionRespVO listItem() {
        QuickConditionRespVO respVO = new QuickConditionRespVO();
        respVO.setId(12L);
        respVO.setName("夜间场景");
        respVO.setVisibility("SHARED");
        respVO.setUserId(1024L);
        respVO.setUpdaterUserId(1024L);
        ObjectNode snapshot = objectMapper.createObjectNode();
        snapshot.putObject("collectTime").put("days", 7);
        respVO.setConditionSnapshot(snapshot);
        return respVO;
    }

    private QuickConditionController createController(QuickConditionService quickConditionService) throws Exception {
        QuickConditionController controller = new QuickConditionController();
        Field serviceField = QuickConditionController.class.getDeclaredField("quickConditionService");
        serviceField.setAccessible(true);
        serviceField.set(controller, quickConditionService);
        return controller;
    }
}
package com.deepway.adc.datamini.controller;

import com.deepway.adc.datamini.controller.admin.MiningTaskController;
import com.deepway.adc.datamini.controller.vo.mining.MiningTaskClipPageRespVO;
import com.deepway.adc.datamini.controller.vo.mining.MiningTaskCreateReqVO;
import com.deepway.adc.datamini.controller.vo.mining.MiningTaskDetailRespVO;
import com.deepway.adc.datamini.service.MiningTaskService;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import java.lang.reflect.Field;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * 挖掘任务创建的 HTTP 往返契约（迁移方案步骤②）
 * <p>
 * 除 URL / 请求体绑定 / 成功响应字段名之外，还钉住 MiningTaskCreateReqVO javadoc 里写明的两条口径：
 * 入参可以携带 {@code sort} 与 {@code creator}，Jackson 一律忽略（快照不含分页排序，creator 服务端写死），
 * 前端多传不会 400。
 * <p>
 * LocalDateTime 字段（createTime / updateTime）在桩数据里留 null：线上 adc-common 的
 * ldtEpochMillisCustomizer 会把它序列化成 epoch 毫秒，standaloneSetup 拿不到那个 customizer，
 * 断言它的形态等于把测试环境独有的格式钉成契约。
 */
class MiningTaskApiContractTest {

    private static final String CREATE_URL = "/miningTask/create";

    private static final String CLIP_PAGE_URL = "/miningTask/get/clips";

    private final ObjectMapper objectMapper = new ObjectMapper();

    @Test
    void shouldKeepMiningTaskCreateRoundTripContract() throws Exception {
        MiningTaskService miningTaskService = mock(MiningTaskService.class);
        when(miningTaskService.createTask(any(MiningTaskCreateReqVO.class))).thenReturn(createTaskDetail());
        MockMvc mockMvc = MockMvcBuilders.standaloneSetup(createMiningTaskController(miningTaskService)).build();

        mockMvc.perform(post(CREATE_URL).contentType(MediaType.APPLICATION_JSON).content("""
                {
                  "name": "高速场景挖掘任务",
                  "remark": "用于挖掘高速场景数据",
                  "condition": {
                    "collectTime": {
                      "days": 7
                    }
                  },
                  "sort": [
                    {
                      "field": "start_time",
                      "order": "DESC"
                    }
                  ],
                  "creator": "someone-else"
                }
                """)).andExpect(status().isOk()).andExpect(jsonPath("$.code").value(0)).andExpect(jsonPath("$.data.id").value(9)).andExpect(jsonPath("$.data.taskNo").value("MT20250115001")).andExpect(jsonPath("$.data.taskName").value("高速场景挖掘任务")).andExpect(jsonPath("$.data.status").value("PENDING")).andExpect(jsonPath("$.data.totalRounds").value(1)).andExpect(jsonPath("$.data.conditionSnapshot.collectTime.days").value(7)).andExpect(jsonPath("$.data.rounds").isArray());

        ArgumentCaptor<MiningTaskCreateReqVO> requestCaptor = ArgumentCaptor.forClass(MiningTaskCreateReqVO.class);
        verify(miningTaskService).createTask(requestCaptor.capture());
        MiningTaskCreateReqVO boundRequest = requestCaptor.getValue();
        assertEquals("高速场景挖掘任务", boundRequest.getName());
        assertEquals("用于挖掘高速场景数据", boundRequest.getRemark());
        assertEquals(7, boundRequest.getCondition().getCollectTime().getDays(), "相对时间 days 必须原样绑进条件快照");
        assertNull(boundRequest.getCondition().getMetadataFilter());
        assertNull(boundRequest.getCondition().getTagFilter());
    }

    /**
     * name 是 @NotBlank：空串就不该打到 Service。
     * <p>
     * 不断言具体状态码（线上是 HTTP 200 + CommonResult.error，standaloneSetup 是 Spring 默认 400，
     * 理由同 ClipQueryApiContractTest），但挡住 404：URL 漂移时 handler 不会被调用，never() 会假通过。
     */
    @Test
    void shouldNotReachServiceWhenTaskNameIsBlank() throws Exception {
        MiningTaskService miningTaskService = mock(MiningTaskService.class);
        MockMvc mockMvc = MockMvcBuilders.standaloneSetup(createMiningTaskController(miningTaskService)).build();

        mockMvc.perform(post(CREATE_URL).contentType(MediaType.APPLICATION_JSON).content("""
                {
                  "name": "",
                  "condition": {
                    "collectTime": {
                      "days": 7
                    }
                  }
                }
                """)).andExpect(result -> assertNotEquals(404, result.getResponse().getStatus(), "404 说明 URL 契约已经漂移，本用例要验的是校验拦截而不是路径"));

        verify(miningTaskService, never()).createTask(any(MiningTaskCreateReqVO.class));
    }

    /**
     * 6.6 结果分页：roundNo 必须原样绑进 Service（传了即「截止该轮次的累计去重全量」，没有第二种口径），
     * 响应必须回带 roundNo / roundStatus，否则数据管理平台无法识别未派发 / 执行中 / 失败轮次。
     */
    @Test
    void shouldBindRoundNoAndEchoRoundStatusOnClipPage() throws Exception {
        MiningTaskService miningTaskService = mock(MiningTaskService.class);
        when(miningTaskService.pageClips(any(), any(), anyInt(), anyInt())).thenReturn(clipPage());
        MockMvc mockMvc = MockMvcBuilders.standaloneSetup(createMiningTaskController(miningTaskService)).build();

        mockMvc.perform(get(CLIP_PAGE_URL).param("id", "7").param("roundNo", "2"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(0))
                .andExpect(jsonPath("$.data.clipNos[0]").value("clip-1"))
                .andExpect(jsonPath("$.data.total").value(3))
                .andExpect(jsonPath("$.data.roundNo").value(2))
                .andExpect(jsonPath("$.data.roundStatus").value("SUCCESS"));

        verify(miningTaskService).pageClips(7L, 2, 1, 20);
    }

    /** 不传 roundNo：Service 收到 null，走任务全量去重并集。 */
    @Test
    void shouldPassNullRoundNoWhenOmittedOnClipPage() throws Exception {
        MiningTaskService miningTaskService = mock(MiningTaskService.class);
        when(miningTaskService.pageClips(any(), any(), anyInt(), anyInt())).thenReturn(clipPage());
        MockMvc mockMvc = MockMvcBuilders.standaloneSetup(createMiningTaskController(miningTaskService)).build();

        mockMvc.perform(get(CLIP_PAGE_URL).param("id", "7")).andExpect(status().isOk());

        verify(miningTaskService).pageClips(7L, null, 1, 20);
    }

    private MiningTaskClipPageRespVO clipPage() {
        MiningTaskClipPageRespVO clipPage = new MiningTaskClipPageRespVO();
        clipPage.setClipNos(List.of("clip-1", "clip-2", "clip-3"));
        clipPage.setPageNum(1);
        clipPage.setPageSize(20);
        clipPage.setTotal(3L);
        clipPage.setTotalPages(1L);
        return clipPage;
    }

    private MiningTaskDetailRespVO createTaskDetail() {
        MiningTaskDetailRespVO miningTaskDetailRespVO = new MiningTaskDetailRespVO();
        miningTaskDetailRespVO.setId(9L);
        miningTaskDetailRespVO.setTaskNo("MT20250115001");
        miningTaskDetailRespVO.setTaskName("高速场景挖掘任务");
        miningTaskDetailRespVO.setRemark("用于挖掘高速场景数据");
        miningTaskDetailRespVO.setStatus("PENDING");
        miningTaskDetailRespVO.setTotalRounds(1);
        miningTaskDetailRespVO.setRounds(List.of());
        ObjectNode conditionSnapshot = objectMapper.createObjectNode();
        conditionSnapshot.putObject("collectTime").put("days", 7);
        miningTaskDetailRespVO.setConditionSnapshot(conditionSnapshot);
        return miningTaskDetailRespVO;
    }

    private MiningTaskController createMiningTaskController(MiningTaskService miningTaskService) throws Exception {
        MiningTaskController miningTaskController = new MiningTaskController();
        Field serviceField = MiningTaskController.class.getDeclaredField("miningTaskService");
        serviceField.setAccessible(true);
        serviceField.set(miningTaskController, miningTaskService);
        return miningTaskController;
    }
}

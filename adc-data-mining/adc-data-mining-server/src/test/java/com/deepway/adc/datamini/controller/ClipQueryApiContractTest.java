package com.deepway.adc.datamini.controller;

import com.deepway.adc.datamini.controller.admin.ClipQueryController;
import com.deepway.adc.datamini.controller.vo.clip.ClipNoListRespVO;
import com.deepway.adc.datamini.controller.vo.clip.ClipQueryConditionReqVO;
import com.deepway.adc.datamini.controller.vo.clip.ClipQueryReqVO;
import com.deepway.adc.datamini.controller.vo.clip.ClipQueryRespVO;
import com.deepway.adc.datamini.controller.vo.clip.ClipStatisticsRespVO;
import com.deepway.adc.datamini.controller.vo.clip.PageInfoRespVO;
import com.deepway.adc.datamini.controller.vo.clip.SourceExecutionDetailRespVO;
import com.deepway.adc.datamini.controller.vo.clip.TagFrameRangeReqVO;
import com.deepway.adc.datamini.controller.vo.clip.TagFrameRangeRespVO;
import com.deepway.adc.datamini.enums.ClipQuerySourceEnum;
import com.deepway.adc.datamini.enums.DirectionEnum;
import com.deepway.adc.datamini.service.ClipQueryService;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import java.lang.reflect.Field;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * clip 检索的 HTTP 往返契约（迁移方案步骤②）
 * <p>
 * standaloneSetup + 打桩 Service：不连库、不连 Redis、不起容器，但请求体反序列化、@Valid 校验、
 * CommonResult 封装、Jackson 字段名走的都是线上同一套代码，所以能真正证明「前端已经在调的形状」没变。
 * <p>
 * 两处刻意的留白：
 * <ol>
 *   <li>不断言 {@code /admin-api/mining} 前缀 —— 那是框架按包名织入的，由
 *       {@link AdminApiContractTest} 用框架真实的 pathPrefixes 谓词覆盖，这里只断言 Controller 自己声明的路径；</li>
 *   <li>不断言 LocalDateTime 字段的序列化形态 —— 线上 adc-common 的 ldtEpochMillisCustomizer 会把它写成
 *       epoch 毫秒，standaloneSetup 拿不到那个 customizer，桩数据里一律留 null，避免把测试环境独有的格式钉成契约。</li>
 * </ol>
 */
class ClipQueryApiContractTest {

    private static final String QUERY_URL = "/clips/query";

    private static final String STATISTICS_URL = "/clips/statistics";

    private static final String CLIP_NO_LIST_URL = "/clips/clipNoList";

    private static final String TAG_FRAME_RANGE_URL = "/clips/tagHitFrameRange";

    private final ObjectMapper objectMapper = new ObjectMapper();

    @Test
    void shouldKeepClipQueryRoundTripContract() throws Exception {
        ClipQueryService clipQueryService = mock(ClipQueryService.class);
        ClipQueryRespVO response = new ClipQueryRespVO("query-1", List.of(), new PageInfoRespVO(1, 20, 0L, 0, false, null, null, false), List.of(), List.of(), List.of());
        response.setTagFrameRangeAvailable(true);
        when(clipQueryService.query(any(ClipQueryReqVO.class))).thenReturn(response);
        MockMvc mockMvc = MockMvcBuilders.standaloneSetup(createClipQueryController(clipQueryService)).build();

        mockMvc.perform(post(QUERY_URL).contentType(MediaType.APPLICATION_JSON).content("""
                {
                  "collectTime": {
                    "start": "2025-01-01T00:00:00Z",
                    "end": "2025-01-31T23:59:59Z"
                  },
                  "page": {}
                }
                """)).andExpect(status().isOk()).andExpect(jsonPath("$.code").value(0)).andExpect(jsonPath("$.data.queryId").value("query-1")).andExpect(jsonPath("$.data.clips").isArray()).andExpect(jsonPath("$.data.pageInfo.pageNum").value(1)).andExpect(jsonPath("$.data.pageInfo.pageSize").value(20)).andExpect(jsonPath("$.data.pageInfo.hasMore").value(false)).andExpect(jsonPath("$.data.pageInfo.hasPrev").value(false)).andExpect(jsonPath("$.data.sourceExecutions").isArray()).andExpect(jsonPath("$.data.errors").isArray()).andExpect(jsonPath("$.data.warnings").isArray()).andExpect(jsonPath("$.data.tagFrameRangeAvailable").value(true));

        ArgumentCaptor<ClipQueryReqVO> requestCaptor = ArgumentCaptor.forClass(ClipQueryReqVO.class);
        verify(clipQueryService).query(requestCaptor.capture());
        ClipQueryReqVO boundRequest = requestCaptor.getValue();
        assertEquals("2025-01-01T00:00:00Z", boundRequest.getCollectTime().getStart());
        assertEquals("2025-01-31T23:59:59Z", boundRequest.getCollectTime().getEnd());
        assertEquals(1, boundRequest.getPage().getPageNum(), "请求体里 page 为空对象时页码兜底为 1");
        assertEquals(20, boundRequest.getPage().getPageSize(), "请求体里 page 为空对象时每页兜底为 20 条");
        assertEquals(DirectionEnum.NEXT, boundRequest.getPage().getDirection(), "不传方向时兜底为 NEXT");
    }

    /**
     * resultSources 打标来源多选过滤的绑定契约：请求体数组原样绑定到 ClipQueryReqVO。
     */
    @Test
    void shouldBindResultSourcesOnClipQuery() throws Exception {
        ClipQueryService clipQueryService = mock(ClipQueryService.class);
        when(clipQueryService.query(any(ClipQueryReqVO.class))).thenReturn(new ClipQueryRespVO("query-1", List.of(),
                new PageInfoRespVO(1, 20, 0L, 0, false, null, null, false), List.of(), List.of(), List.of()));
        MockMvc mockMvc = MockMvcBuilders.standaloneSetup(createClipQueryController(clipQueryService)).build();

        mockMvc.perform(post(QUERY_URL).contentType(MediaType.APPLICATION_JSON).content("""
                {
                  "collectTime": {"start": "2025-01-01T00:00:00Z", "end": "2025-01-31T23:59:59Z"},
                  "resultSources": ["AI", "MANUAL"],
                  "page": {}
                }
                """)).andExpect(status().isOk()).andExpect(jsonPath("$.code").value(0));

        ArgumentCaptor<ClipQueryReqVO> requestCaptor = ArgumentCaptor.forClass(ClipQueryReqVO.class);
        verify(clipQueryService).query(requestCaptor.capture());
        assertEquals(List.of("AI", "MANUAL"), requestCaptor.getValue().getResultSources());
    }

    /**
     * clipNoList 接口：入参为通用条件（不含 page），响应仅含 clipNoList。
     */
    @Test
    void shouldReturnClipNoListOverHttp() throws Exception {
        ClipQueryService clipQueryService = mock(ClipQueryService.class);
        when(clipQueryService.clipNoList(any(ClipQueryConditionReqVO.class)))
                .thenReturn(new ClipNoListRespVO(List.of("CLIP_0001", "CLIP_0002")));
        MockMvc mockMvc = MockMvcBuilders.standaloneSetup(createClipQueryController(clipQueryService)).build();

        mockMvc.perform(post(CLIP_NO_LIST_URL).contentType(MediaType.APPLICATION_JSON).content("""
                {
                  "collectTime": {"start": "2025-01-01T00:00:00Z", "end": "2025-01-31T23:59:59Z"}
                }
                """)).andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(0))
                .andExpect(jsonPath("$.data.clipNoList").isArray())
                .andExpect(jsonPath("$.data.clipNoList[0]").value("CLIP_0001"))
                .andExpect(jsonPath("$.data.clipNoList[1]").value("CLIP_0002"));

        ArgumentCaptor<ClipQueryConditionReqVO> requestCaptor = ArgumentCaptor.forClass(ClipQueryConditionReqVO.class);
        verify(clipQueryService).clipNoList(requestCaptor.capture());
        assertEquals("2025-01-01T00:00:00Z", requestCaptor.getValue().getCollectTime().getStart());
    }

    /**
     * statistics 也使用通用条件入参：只传条件（不传 page）即可。
     */
    @Test
    void shouldAcceptConditionOnlyBodyOnStatistics() throws Exception {
        ClipQueryService clipQueryService = mock(ClipQueryService.class);
        when(clipQueryService.statistics(any(ClipQueryConditionReqVO.class)))
                .thenReturn(new ClipStatisticsRespVO(3L, List.of()));
        MockMvc mockMvc = MockMvcBuilders.standaloneSetup(createClipQueryController(clipQueryService)).build();

        mockMvc.perform(post(STATISTICS_URL).contentType(MediaType.APPLICATION_JSON).content("""
                {
                  "collectTime": {"start": "2025-01-01T00:00:00Z", "end": "2025-01-31T23:59:59Z"},
                  "resultSources": ["AI"]
                }
                """)).andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(0))
                .andExpect(jsonPath("$.data.clipCount").value(3));

        ArgumentCaptor<ClipQueryConditionReqVO> requestCaptor = ArgumentCaptor.forClass(ClipQueryConditionReqVO.class);
        verify(clipQueryService).statistics(requestCaptor.capture());
        assertEquals("2025-01-01T00:00:00Z", requestCaptor.getValue().getCollectTime().getStart());
        assertEquals(List.of("AI"), requestCaptor.getValue().getResultSources());
    }

    /**
     * clipNoList 响应结构钉住：只暴露 clipNoList 一个字段。
     */
    @Test
    void shouldPinClipNoListJsonFieldNames() throws Exception {
        assertEquals(List.of("clipNoList"),
                jsonFieldNames(objectMapper.writeValueAsString(new ClipNoListRespVO(List.of("a")))),
                "clipNoList 是前端直接消费的响应结构，字段名不能动");
    }

    /**
     * collectTime 是 @NotNull：缺了就不该打到 Service。
     * <p>
     * 不断言具体状态码 —— 线上框架的 GlobalExceptionHandler 会把校验失败转成 HTTP 200 +
     * CommonResult.error，而 standaloneSetup 没注册它、会走 Spring 默认的 400，断言状态码等于把
     * 测试环境的偶然行为钉成契约。但要挡住 404：URL 一旦漂移，handler 根本不会被调用，
     * 「Service 没被调用」会假通过，所以补一条与处理器无关的 not-404 断言。
     */
    @Test
    void shouldNotReachServiceWhenCollectTimeIsMissing() throws Exception {
        ClipQueryService clipQueryService = mock(ClipQueryService.class);
        MockMvc mockMvc = MockMvcBuilders.standaloneSetup(createClipQueryController(clipQueryService)).build();

        mockMvc.perform(post(QUERY_URL).contentType(MediaType.APPLICATION_JSON).content("""
                {
                  "page": {
                    "pageNum": 1,
                    "pageSize": 20
                  }
                }
                """)).andExpect(result -> assertNotEquals(404, result.getResponse().getStatus(), "404 说明 URL 契约已经漂移，本用例要验的是校验拦截而不是路径"));

        verifyNoInteractions(clipQueryService);
    }

    private ClipQueryController createClipQueryController(ClipQueryService clipQueryService) throws Exception {
        ClipQueryController clipQueryController = new ClipQueryController();
        Field serviceField = ClipQueryController.class.getDeclaredField("clipQueryService");
        serviceField.setAccessible(true);
        serviceField.set(clipQueryController, clipQueryService);
        return clipQueryController;
    }

    /**
     * 仅版本增量字段随 dataset 正常绑定到 Service。
     */
    @Test
    void shouldBindVersionIncrementFieldsInDataset() throws Exception {
        ClipQueryService clipQueryService = mock(ClipQueryService.class);
        when(clipQueryService.query(any(ClipQueryReqVO.class))).thenReturn(new ClipQueryRespVO("query-1",
                List.of(), new PageInfoRespVO(1, 20, 0L, 0, false, null, null, false), List.of(), List.of(), List.of()));
        MockMvc mockMvc = MockMvcBuilders.standaloneSetup(createClipQueryController(clipQueryService)).build();

        mockMvc.perform(post(QUERY_URL).contentType(MediaType.APPLICATION_JSON).content("""
                {
                  "collectTime": {"start": "2025-01-01T00:00:00Z", "end": "2025-01-31T23:59:59Z"},
                  "dataset": {
                    "datasetId": 1,
                    "versionId": 2,
                    "onlyVersionIncrement": true,
                    "versionReleaseTime": "2026-11-08 10:00:00"
                  },
                  "page": {}
                }
                """)).andExpect(status().isOk());

        ArgumentCaptor<ClipQueryReqVO> requestCaptor = ArgumentCaptor.forClass(ClipQueryReqVO.class);
        verify(clipQueryService).query(requestCaptor.capture());
        assertEquals(Boolean.TRUE, requestCaptor.getValue().getDataset().getOnlyVersionIncrement());
        assertEquals("2026-11-08 10:00:00", requestCaptor.getValue().getDataset().getVersionReleaseTime());
    }

    /**
     * 查询来源随请求体正常绑定到 Service（数据集/检索导出据此跳过标签查询）。
     */
    @Test
    void shouldBindQuerySource() throws Exception {
        ClipQueryService clipQueryService = mock(ClipQueryService.class);
        when(clipQueryService.query(any(ClipQueryReqVO.class))).thenReturn(new ClipQueryRespVO("query-1",
                List.of(), new PageInfoRespVO(1, 20, 0L, 0, false, null, null, false), List.of(), List.of(), List.of()));
        MockMvc mockMvc = MockMvcBuilders.standaloneSetup(createClipQueryController(clipQueryService)).build();

        mockMvc.perform(post(QUERY_URL).contentType(MediaType.APPLICATION_JSON).content("""
                {
                  "collectTime": {"start": "2025-01-01T00:00:00Z", "end": "2025-01-31T23:59:59Z"},
                  "querySource": "DATASET",
                  "page": {}
                }
                """)).andExpect(status().isOk());

        ArgumentCaptor<ClipQueryReqVO> requestCaptor = ArgumentCaptor.forClass(ClipQueryReqVO.class);
        verify(clipQueryService).query(requestCaptor.capture());
        assertEquals(ClipQuerySourceEnum.DATASET, requestCaptor.getValue().getQuerySource());
    }

    /**
     * 仅版本增量缺少版本发布时间：{@link jakarta.validation.constraints.AssertTrue} 拦截，不得打到 Service
     * （断言方式同 {@link #shouldNotReachServiceWhenCollectTimeIsMissing}）。
     */
    @Test
    void shouldNotReachServiceWhenIncrementOnlyWithoutReleaseTime() throws Exception {
        ClipQueryService clipQueryService = mock(ClipQueryService.class);
        MockMvc mockMvc = MockMvcBuilders.standaloneSetup(createClipQueryController(clipQueryService)).build();

        mockMvc.perform(post(QUERY_URL).contentType(MediaType.APPLICATION_JSON).content("""
                {
                  "collectTime": {"start": "2025-01-01T00:00:00Z", "end": "2025-01-31T23:59:59Z"},
                  "dataset": {"datasetId": 1, "versionId": 2, "onlyVersionIncrement": true},
                  "page": {}
                }
                """)).andExpect(result -> assertNotEquals(404, result.getResponse().getStatus(),
                "404 说明 URL 契约已经漂移，本用例要验的是校验拦截而不是路径"));

        verifyNoInteractions(clipQueryService);
    }

    /**
     * sourceExecutions 是嵌在 {@code ClipQueryRespVO} 里的数据源明细，golden 快照只记录顶层类型，
     * 看不到这一层的字段名，所以单独钉住。
     * <p>
     * 关键在 boolean 字段：Lombok 生成的 getter 是 {@code isTimeout()}，Jackson 按 is 前缀剥出来的
     * 属性名是 {@code timeout}，前端拿到的从来就不是 {@code isTimeout}。
     * <p>
     * 字段去掉 is 前缀前后，五个属性名完全一致，只有键顺序变了一处：改名前私有字段 {@code isTimeout}
     * 和属性 {@code timeout} 对不上号，Jackson 无法归并，把它当纯 getter 属性追加到末尾；改名后字段与
     * getter 归并为同一个属性，按声明序落在第 4 位。JSON 对象键序不承载语义，前端按名取值不受影响。
     */
    @Test
    void shouldPinSourceExecutionDetailJsonFieldNames() throws Exception {
        assertEquals(List.of("sourceName", "hitCount", "costMs", "timeout", "errorMsg"), jsonFieldNames(objectMapper.writeValueAsString(new SourceExecutionDetailRespVO("metadata", 10L, 200L, true, null))), "sourceExecutions 明细是前端冻结的响应结构，字段名与顺序都不能动");
    }

    /**
     * tagHitFrameRange 是独立单查接口（POST /clips/tagHitFrameRange）的响应结构，按
     * {@link #shouldPinSourceExecutionDetailJsonFieldNames} 同样的方式单独钉住字段名与顺序。
     */
    @Test
    void shouldPinTagFrameRangeJsonFieldNames() throws Exception {
        TagFrameRangeRespVO range = new TagFrameRangeRespVO(1, "EGO", null, "AI",
                List.of(new TagFrameRangeRespVO.TagItem("tag_ego_weather", "天气", "晴天")),
                "1788921481945635000", "1788921489945635000");
        assertEquals(List.of("unitNo", "scope", "targetId", "resultSource", "tags", "firstFrameTs", "lastFrameTs"),
                jsonFieldNames(objectMapper.writeValueAsString(range)), "tagHitFrameRange 是前端直接消费的响应结构，字段名与顺序都不能动");
        assertEquals(List.of("tagCode", "tagName", "value"),
                jsonFieldNames(objectMapper.writeValueAsString(range.getTags().get(0))), "标签组项的字段名钉住");
    }

    /**
     * 帧范围经 HTTP 往返的形态契约：独立接口返回 List、frame_ts 序列化为 JSON 字符串，
     * 请求里的 clipNo / collectTime 原样绑进 Service。
     * <p>
     * frame_ts（纳秒级，约 1.8e18）超出 JS Number.MAX_SAFE_INTEGER，VO 里定为 String，
     * standaloneSetup 用裸 ObjectMapper 序列化 —— 恰与线上对 String 字段的行为一致，能钉住这一点。
     */
    @Test
    void shouldReturnTagFrameRangesAsStringOverHttp() throws Exception {
        ClipQueryService clipQueryService = mock(ClipQueryService.class);
        TagFrameRangeRespVO range = new TagFrameRangeRespVO(2, "TARGET", "8264", "AI",
                List.of(new TagFrameRangeRespVO.TagItem("tag_participant_type_vehicle", "车辆类型", "小型车")),
                "1788921482945635000", "1788921486945635000");
        when(clipQueryService.tagHitFrameRange(any(TagFrameRangeReqVO.class))).thenReturn(List.of(range));
        MockMvc mockMvc = MockMvcBuilders.standaloneSetup(createClipQueryController(clipQueryService)).build();

        String content = mockMvc.perform(post(TAG_FRAME_RANGE_URL).contentType(MediaType.APPLICATION_JSON).content("""
                {
                  "clipNo": "E2520_0038",
                  "collectTime": {
                    "start": "2025-01-01T00:00:00Z",
                    "end": "2025-01-31T23:59:59Z"
                  }
                }
                """)).andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(0))
                .andExpect(jsonPath("$.data[0].unitNo").value(2))
                .andExpect(jsonPath("$.data[0].scope").value("TARGET"))
                .andExpect(jsonPath("$.data[0].targetId").value("8264"))
                .andExpect(jsonPath("$.data[0].resultSource").value("AI"))
                .andExpect(jsonPath("$.data[0].tags[0].tagCode").value("tag_participant_type_vehicle"))
                .andExpect(jsonPath("$.data[0].tags[0].tagName").value("车辆类型"))
                .andExpect(jsonPath("$.data[0].tags[0].value").value("小型车"))
                .andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8);

        JsonNode frameRange = objectMapper.readTree(content).path("data").path(0);
        assertTrue(frameRange.path("firstFrameTs").isTextual(), "frame_ts 超出 JS 安全整数，必须是 JSON 字符串而非数字");
        assertTrue(frameRange.path("lastFrameTs").isTextual(), "frame_ts 超出 JS 安全整数，必须是 JSON 字符串而非数字");
        assertEquals("1788921482945635000", frameRange.path("firstFrameTs").asText());

        ArgumentCaptor<TagFrameRangeReqVO> requestCaptor = ArgumentCaptor.forClass(TagFrameRangeReqVO.class);
        verify(clipQueryService).tagHitFrameRange(requestCaptor.capture());
        TagFrameRangeReqVO boundRequest = requestCaptor.getValue();
        assertEquals("E2520_0038", boundRequest.getClipNo());
        assertEquals("2025-01-01T00:00:00Z", boundRequest.getCollectTime().getStart());
        assertEquals("2025-01-31T23:59:59Z", boundRequest.getCollectTime().getEnd());
    }

    /**
     * clipNo 是 @NotBlank：缺了就不该打到 Service（断言方式同 {@link #shouldNotReachServiceWhenCollectTimeIsMissing}）。
     */
    @Test
    void shouldNotReachServiceWhenClipNoIsMissing() throws Exception {
        ClipQueryService clipQueryService = mock(ClipQueryService.class);
        MockMvc mockMvc = MockMvcBuilders.standaloneSetup(createClipQueryController(clipQueryService)).build();

        mockMvc.perform(post(TAG_FRAME_RANGE_URL).contentType(MediaType.APPLICATION_JSON).content("""
                {
                  "collectTime": {
                    "start": "2025-01-01T00:00:00Z",
                    "end": "2025-01-31T23:59:59Z"
                  }
                }
                """)).andExpect(result -> assertNotEquals(404, result.getResponse().getStatus(), "404 说明 URL 契约已经漂移，本用例要验的是校验拦截而不是路径"));

        verifyNoInteractions(clipQueryService);
    }

    private List<String> jsonFieldNames(String json) throws Exception {
        List<String> fieldNames = new ArrayList<>();
        objectMapper.readTree(json).fieldNames().forEachRemaining(fieldNames::add);
        return fieldNames;
    }
}

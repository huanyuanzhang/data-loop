package com.deepway.adc.datamini.controller;

import com.deepway.adc.datamini.controller.admin.ClipDetailController;
import com.deepway.adc.datamini.controller.vo.clip.ClipTagSummaryRespVO;
import com.deepway.adc.datamini.controller.vo.clip.ClipTagSummaryRespVO.TagGroupVO;
import com.deepway.adc.datamini.controller.vo.clip.ClipTagSummaryRespVO.TagSegmentVO;
import com.deepway.adc.datamini.controller.vo.clip.ClipTargetFramesRespVO;
import com.deepway.adc.datamini.controller.vo.clip.ClipTargetListRespVO;
import com.deepway.adc.datamini.service.ClipDetailService;
import com.deepway.adc.datamini.service.ClipTagSummaryService;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import java.lang.reflect.Field;
import java.util.ArrayList;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Clip 标签汇总接口的 HTTP 往返契约（GET /clips/tagSummary/byNo）
 * <p>
 * standaloneSetup + 打桩 Service：不连库、不连 Redis、不起容器，但 URL 绑定、CommonResult 封装、
 * Jackson 字段名走的都是线上同一套代码。
 * <p>
 * 两处刻意的留白（对齐 {@link ClipQueryApiContractTest}）：不断言 {@code /admin-api/mining} 前缀
 * （由 {@link AdminApiContractTest} 用框架真实的 pathPrefixes 谓词覆盖）；不断言参数缺失时的具体状态码
 * （线上 GlobalExceptionHandler 转 HTTP 200 + CommonResult.error，standaloneSetup 拿不到它）。
 * <p>
 * 重点钉住：纳秒 ts 必须是 JSON **字符串**——19 位数字超过 JS Number.MAX_SAFE_INTEGER，前端会精度丢失。
 */
class ClipTagSummaryApiContractTest {

    private static final String SUMMARY_URL = "/clips/tagSummary/byNo";
    private static final String QUALITY_SUMMARY_URL = "/clips/tagSummary/quality/byNo";
    private static final String SUMMARY_BATCH_URL = "/clips/tagSummary/batchByNo";
    private static final String TARGETS_URL = "/clips/tagSummary/targets";
    private static final String TARGET_FRAMES_URL = "/clips/tagSummary/targetFrames";
    private static final String CLIP_NO = "E2520_0038";
    private static final String TARGET_ID = "obj_3";
    /** 纳秒 ts：19 位，远超 JS Number.MAX_SAFE_INTEGER（约 9.007e15） */
    private static final String FIRST_FRAME_TS = "1789450034487306000";
    private static final String LAST_FRAME_TS = "1789450094187306000";

    private final ObjectMapper objectMapper = new ObjectMapper();

    @Test
    void shouldKeepTagSummaryRoundTripContract() throws Exception {
        ClipTagSummaryService clipTagSummaryService = mock(ClipTagSummaryService.class);
        when(clipTagSummaryService.getTagSummary(CLIP_NO)).thenReturn(summary());
        MockMvc mockMvc = MockMvcBuilders.standaloneSetup(controller(clipTagSummaryService)).build();

        String content = mockMvc.perform(get(SUMMARY_URL).param("clipNo", CLIP_NO))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(0))
                .andExpect(jsonPath("$.data.clipNo").value(CLIP_NO))
                .andExpect(jsonPath("$.data.frameCount").value(6013))
                .andExpect(jsonPath("$.data.truncated").value(false))
                .andExpect(jsonPath("$.data.groups[0].tagCode").value("tag_ego_speed"))
                .andExpect(jsonPath("$.data.groups[0].tagName").value("自车速度"))
                .andExpect(jsonPath("$.data.groups[0].tagPath").value("cate_ego.cate_ego_basic_status.tag_ego_speed"))
                .andExpect(jsonPath("$.data.groups[0].categoryNamePath").value("自车.自车状态"))
                .andExpect(jsonPath("$.data.groups[0].valueType").value("NUMBER"))
                .andExpect(jsonPath("$.data.groups[0].resultSource").value("RULE"))
                .andExpect(jsonPath("$.data.groups[0].level").value("FRAME"))
                .andExpect(jsonPath("$.data.groups[0].segments[0].firstFrameNo").value(12))
                .andExpect(jsonPath("$.data.groups[0].segments[0].lastFrameNo").value(611))
                .andReturn().getResponse().getContentAsString();

        verify(clipTagSummaryService).getTagSummary(CLIP_NO);

        JsonNode data = objectMapper.readTree(content).get("data");
        assertEquals(List.of("clipNo", "frameCount", "truncated", "groups"), fieldNames(data),
                "响应顶层字段名与顺序是对外契约");
        assertEquals(List.of("tagCode", "tagName", "tagPath", "categoryNamePath",
                        "valueType", "tagValue", "resultSource", "level", "segments"),
                fieldNames(data.get("groups").get(0)), "分组字段名与顺序是对外契约");
        assertEquals(List.of("firstFrameTs", "lastFrameTs", "firstFrameNo", "lastFrameNo"),
                fieldNames(data.get("groups").get(0).get("segments").get(0)), "段字段名与顺序是对外契约");

        JsonNode segment = data.get("groups").get(0).get("segments").get(0);
        assertTrue(segment.get("firstFrameTs").isTextual(), "纳秒 ts 必须是字符串，数字形态会让前端 JS 精度丢失");
        assertTrue(segment.get("lastFrameTs").isTextual(), "纳秒 ts 必须是字符串");
        assertEquals(FIRST_FRAME_TS, segment.get("firstFrameTs").asText());
        assertEquals(LAST_FRAME_TS, segment.get("lastFrameTs").asText());
        assertEquals("FRAME", data.get("groups").get(0).get("level").asText(), "level 是字符串：CLIP / FRAME / null");
    }

    /**
     * clipNo 是必传 @RequestParam：缺了就不该打到 Service。
     * <p>
     * 不断言具体状态码（见类注释），但要挡住 404：URL 一旦漂移，handler 根本不会被调用，
     * 「Service 没被调用」会假通过，所以补一条与处理器无关的 not-404 断言。
     */
    @Test
    void shouldNotReachServiceWhenClipNoIsMissing() throws Exception {
        ClipTagSummaryService clipTagSummaryService = mock(ClipTagSummaryService.class);
        MockMvc mockMvc = MockMvcBuilders.standaloneSetup(controller(clipTagSummaryService)).build();

        int status = mockMvc.perform(get(SUMMARY_URL)).andReturn().getResponse().getStatus();
        assertNotEquals(404, status, "URL 漂移会让 handler 不被调用，本用例会假通过");
        verifyNoInteractions(clipTagSummaryService);
    }

    // ==================== 质量标签汇总（GET /clips/tagSummary/quality/byNo） ====================

    @Test
    void shouldKeepQualityTagSummaryRoundTripContract() throws Exception {
        ClipTagSummaryService clipTagSummaryService = mock(ClipTagSummaryService.class);
        when(clipTagSummaryService.getQualityTagSummary(CLIP_NO)).thenReturn(qualitySummary());
        MockMvc mockMvc = MockMvcBuilders.standaloneSetup(controller(clipTagSummaryService)).build();

        mockMvc.perform(get(QUALITY_SUMMARY_URL).param("clipNo", CLIP_NO))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(0))
                .andExpect(jsonPath("$.data.clipNo").value(CLIP_NO))
                .andExpect(jsonPath("$.data.frameCount").value(6013))
                .andExpect(jsonPath("$.data.groups[0].tagCode").value("tag_clip_metric_score"))
                .andExpect(jsonPath("$.data.groups[0].valueType").value("NUMBER"))
                .andExpect(jsonPath("$.data.groups[0].tagValue").value("90"))
                .andExpect(jsonPath("$.data.groups[0].segments[0].firstFrameTs").value(FIRST_FRAME_TS));

        verify(clipTagSummaryService).getQualityTagSummary(CLIP_NO);
    }

    // ==================== 批量标签汇总（GET /clips/tagSummary/batchByNo） ====================

    @Test
    void shouldKeepTagSummaryBatchRoundTripContract() throws Exception {
        ClipTagSummaryService clipTagSummaryService = mock(ClipTagSummaryService.class);
        String clipB = "E2520_0039";
        when(clipTagSummaryService.getTagSummaryBatch(List.of(CLIP_NO, clipB)))
                .thenReturn(List.of(summary(), emptySummary(clipB)));
        MockMvc mockMvc = MockMvcBuilders.standaloneSetup(controller(clipTagSummaryService)).build();

        String content = mockMvc.perform(get(SUMMARY_BATCH_URL).param("clipNos", CLIP_NO + "," + clipB))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(0))
                .andExpect(jsonPath("$.data.length()").value(2))
                .andExpect(jsonPath("$.data[0].clipNo").value(CLIP_NO))
                .andExpect(jsonPath("$.data[0].frameCount").value(6013))
                .andExpect(jsonPath("$.data[0].groups[0].tagCode").value("tag_ego_speed"))
                .andExpect(jsonPath("$.data[1].clipNo").value(clipB))
                .andExpect(jsonPath("$.data[1].frameCount").value(0))
                .andExpect(jsonPath("$.data[1].groups.length()").value(0))
                .andReturn().getResponse().getContentAsString();

        verify(clipTagSummaryService).getTagSummaryBatch(List.of(CLIP_NO, clipB));

        JsonNode data = objectMapper.readTree(content).get("data");
        assertEquals(2, data.size(), "data 为 ClipTagSummaryRespVO 数组，元素结构与单接口完全一致");
        JsonNode first = data.get(0);
        assertEquals(List.of("clipNo", "frameCount", "truncated", "groups"), fieldNames(first),
                "批量条目顶层字段名与顺序同单接口，是对外契约");
        assertTrue(first.get("groups").get(0).get("segments").get(0).get("firstFrameTs").isTextual(),
                "纳秒 ts 必须是字符串，数字形态会让前端 JS 精度丢失");
    }

    @Test
    void shouldNotReachServiceWhenBatchClipNosIsMissing() throws Exception {
        ClipTagSummaryService clipTagSummaryService = mock(ClipTagSummaryService.class);
        MockMvc mockMvc = MockMvcBuilders.standaloneSetup(controller(clipTagSummaryService)).build();

        int status = mockMvc.perform(get(SUMMARY_BATCH_URL)).andReturn().getResponse().getStatus();
        assertNotEquals(404, status, "URL 漂移会让 handler 不被调用，本用例会假通过");
        verifyNoInteractions(clipTagSummaryService);
    }

    // ==================== 目标物列表（GET /clips/tagSummary/targets） ====================

    @Test
    void shouldKeepTargetListRoundTripContract() throws Exception {
        ClipTagSummaryService clipTagSummaryService = mock(ClipTagSummaryService.class);
        when(clipTagSummaryService.getTargetList(CLIP_NO)).thenReturn(targetList());
        MockMvc mockMvc = MockMvcBuilders.standaloneSetup(controller(clipTagSummaryService)).build();

        String content = mockMvc.perform(get(TARGETS_URL).param("clipNo", CLIP_NO))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(0))
                .andExpect(jsonPath("$.data.clipNo").value(CLIP_NO))
                .andExpect(jsonPath("$.data.targets[0].targetId").value("obj_3"))
                .andExpect(jsonPath("$.data.targets[0].resultSource").value("AUTOLABEL"))
                .andExpect(jsonPath("$.data.targets[0].targetName").value("车辆-小型车"))
                .andExpect(jsonPath("$.data.targets[0].firstFrameNo").value(12))
                .andExpect(jsonPath("$.data.targets[0].lastFrameNo").value(611))
                .andExpect(jsonPath("$.data.targets[0].tags[0].tagCode").value("tag_participant_type_vehicle"))
                .andExpect(jsonPath("$.data.targets[0].tags[0].tagPath")
                        .value("cate_participant.cate_participant_type.tag_participant_type_vehicle"))
                .andExpect(jsonPath("$.data.targets[0].tags[0].categoryNamePath").value("交通参与者.目标物类型"))
                .andExpect(jsonPath("$.data.targets[0].tags[0].valueType").value("ENUM"))
                .andExpect(jsonPath("$.data.targets[0].tags[0].tagValue").value("小型车"))
                .andExpect(jsonPath("$.data.targets[0].tags[0].resultSource").value("AUTOLABEL"))
                .andExpect(jsonPath("$.data.targets[0].tags[0].level").value("CLIP"))
                .andExpect(jsonPath("$.data.targets[0].tags[1].tagValue").doesNotExist())
                .andReturn().getResponse().getContentAsString();

        verify(clipTagSummaryService).getTargetList(CLIP_NO);

        JsonNode data = objectMapper.readTree(content).get("data");
        assertEquals(List.of("clipNo", "targets"), fieldNames(data),
                "响应顶层字段名与顺序是对外契约，且无 frameCount");
        assertEquals(List.of("targetId", "resultSource", "targetName", "firstFrameTs", "lastFrameTs",
                        "firstFrameNo", "lastFrameNo", "tags"),
                fieldNames(data.get("targets").get(0)), "目标物字段名与顺序是对外契约");
        assertEquals(List.of("tagCode", "tagName", "tagPath", "categoryNamePath",
                        "valueType", "tagValue", "resultSource", "level"),
                fieldNames(data.get("targets").get(0).get("tags").get(0)), "标签字段名与顺序是对外契约");

        JsonNode target = data.get("targets").get(0);
        assertFalse(target.has("frameCount"), "目标物列表无 frameCount 字段");
        assertTrue(target.get("firstFrameTs").isTextual(), "纳秒 ts 必须是字符串，数字形态会让前端 JS 精度丢失");
        assertTrue(target.get("lastFrameTs").isTextual(), "纳秒 ts 必须是字符串");
        assertEquals(FIRST_FRAME_TS, target.get("firstFrameTs").asText());
        assertEquals(LAST_FRAME_TS, target.get("lastFrameTs").asText());
    }

    @Test
    void shouldNotReachServiceWhenTargetListClipNoIsMissing() throws Exception {
        ClipTagSummaryService clipTagSummaryService = mock(ClipTagSummaryService.class);
        MockMvc mockMvc = MockMvcBuilders.standaloneSetup(controller(clipTagSummaryService)).build();

        int status = mockMvc.perform(get(TARGETS_URL)).andReturn().getResponse().getStatus();
        assertNotEquals(404, status, "URL 漂移会让 handler 不被调用，本用例会假通过");
        verifyNoInteractions(clipTagSummaryService);
    }

    // ==================== 目标物按帧标签（GET /clips/tagSummary/targetFrames） ====================

    @Test
    void shouldKeepTargetFramesRoundTripContract() throws Exception {
        ClipTagSummaryService clipTagSummaryService = mock(ClipTagSummaryService.class);
        when(clipTagSummaryService.getTargetFrames(CLIP_NO, TARGET_ID)).thenReturn(targetFrames());
        MockMvc mockMvc = MockMvcBuilders.standaloneSetup(controller(clipTagSummaryService)).build();

        String content = mockMvc.perform(get(TARGET_FRAMES_URL)
                        .param("clipNo", CLIP_NO).param("targetId", TARGET_ID))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(0))
                .andExpect(jsonPath("$.data.clipNo").value(CLIP_NO))
                .andExpect(jsonPath("$.data.targetId").value(TARGET_ID))
                .andExpect(jsonPath("$.data.segmentCount").value(2))
                .andExpect(jsonPath("$.data.segments[0].firstFrameNo").value(4))
                .andExpect(jsonPath("$.data.segments[0].lastFrameNo").value(8))
                .andExpect(jsonPath("$.data.segments[0].tags[0].tagName").value("车辆"))
                .andExpect(jsonPath("$.data.segments[0].tags[0].tagValue").value("小型车"))
                .andExpect(jsonPath("$.data.segments[0].tags[0].level").value("CLIP"))
                .andExpect(jsonPath("$.data.segments[1].tags[0].tagName").value("距离"))
                .andExpect(jsonPath("$.data.segments[1].tags[0].tagValue").value("120.5"))
                .andExpect(jsonPath("$.data.segments[1].firstFrameNo").value(12))
                .andExpect(jsonPath("$.data.segments[1].lastFrameNo").value(12))
                .andReturn().getResponse().getContentAsString();

        verify(clipTagSummaryService).getTargetFrames(CLIP_NO, TARGET_ID);

        JsonNode data = objectMapper.readTree(content).get("data");
        assertEquals(List.of("clipNo", "targetId", "segmentCount", "segments"), fieldNames(data),
                "响应顶层字段名与顺序是对外契约");
        assertEquals(List.of("firstFrameTs", "lastFrameTs", "firstFrameNo", "lastFrameNo", "tags"),
                fieldNames(data.get("segments").get(0)), "段字段名与顺序是对外契约");
        assertEquals(List.of("tagName", "valueType", "tagValue", "level"),
                fieldNames(data.get("segments").get(0).get("tags").get(0)),
                "段内标签为精简四字段（tagCode/tagPath/categoryNamePath/resultSource 不返回）");

        JsonNode segment = data.get("segments").get(0);
        assertTrue(segment.get("firstFrameTs").isTextual(), "纳秒 ts 必须是字符串，数字形态会让前端 JS 精度丢失");
        assertTrue(segment.get("lastFrameTs").isTextual(), "纳秒 ts 必须是字符串");
        assertEquals(FIRST_FRAME_TS, segment.get("firstFrameTs").asText());
    }

    @Test
    void shouldNotReachServiceWhenTargetFramesParamIsMissing() throws Exception {
        ClipTagSummaryService clipTagSummaryService = mock(ClipTagSummaryService.class);
        MockMvc mockMvc = MockMvcBuilders.standaloneSetup(controller(clipTagSummaryService)).build();

        int status = mockMvc.perform(get(TARGET_FRAMES_URL).param("clipNo", CLIP_NO))
                .andReturn().getResponse().getStatus();
        assertNotEquals(404, status, "URL 漂移会让 handler 不被调用，本用例会假通过");
        verifyNoInteractions(clipTagSummaryService);
    }

    // ==================== 脚手架 ====================

    private static ClipTargetFramesRespVO targetFrames() {
        ClipTargetFramesRespVO.TagVO vehicleTag = ClipTargetFramesRespVO.TagVO.builder()
                .tagName("车辆")
                .valueType("ENUM")
                .tagValue("小型车")
                .level("CLIP")
                .build();
        ClipTargetFramesRespVO.TagVO distanceTag = ClipTargetFramesRespVO.TagVO.builder()
                .tagName("距离")
                .valueType("NUMBER")
                .tagValue("120.5")
                .level("FRAME")
                .build();
        ClipTargetFramesRespVO.SegmentVO clipSegment = ClipTargetFramesRespVO.SegmentVO.builder()
                .firstFrameTs(FIRST_FRAME_TS)
                .lastFrameTs(LAST_FRAME_TS)
                .firstFrameNo(4)
                .lastFrameNo(8)
                .tags(List.of(vehicleTag))
                .build();
        ClipTargetFramesRespVO.SegmentVO frameSegment = ClipTargetFramesRespVO.SegmentVO.builder()
                .firstFrameTs(FIRST_FRAME_TS)
                .lastFrameTs(FIRST_FRAME_TS)
                .firstFrameNo(12)
                .lastFrameNo(12)
                .tags(List.of(distanceTag))
                .build();
        return ClipTargetFramesRespVO.builder()
                .clipNo(CLIP_NO)
                .targetId(TARGET_ID)
                .segmentCount(2)
                .segments(List.of(clipSegment, frameSegment))
                .build();
    }

    private static ClipTargetListRespVO targetList() {
        ClipTargetListRespVO.TagVO enumTag = ClipTargetListRespVO.TagVO.builder()
                .tagCode("tag_participant_type_vehicle")
                .tagName("车辆")
                .tagPath("cate_participant.cate_participant_type.tag_participant_type_vehicle")
                .categoryNamePath("交通参与者.目标物类型")
                .valueType("ENUM")
                .tagValue("小型车")
                .resultSource("AUTOLABEL")
                .level("CLIP")
                .build();
        ClipTargetListRespVO.TagVO numericTag = ClipTargetListRespVO.TagVO.builder()
                .tagCode("tag_participant_attr_speed")
                .tagName("速度")
                .tagPath("cate_participant.cate_participant_attr.tag_participant_attr_speed")
                .categoryNamePath("交通参与者.目标物属性")
                .valueType("NUMBER")
                .tagValue(null)
                .resultSource("AUTOLABEL")
                .level("FRAME")
                .build();
        ClipTargetListRespVO.TargetVO target = ClipTargetListRespVO.TargetVO.builder()
                .targetId("obj_3")
                .resultSource("AUTOLABEL")
                .targetName("车辆-小型车")
                .firstFrameTs(FIRST_FRAME_TS)
                .lastFrameTs(LAST_FRAME_TS)
                .firstFrameNo(12)
                .lastFrameNo(611)
                .tags(List.of(enumTag, numericTag))
                .build();
        return ClipTargetListRespVO.builder()
                .clipNo(CLIP_NO)
                .targets(List.of(target))
                .build();
    }

    // ==================== 脚手架 ====================

    private static ClipTagSummaryRespVO summary() {
        TagSegmentVO segment = TagSegmentVO.builder()
                .firstFrameTs(FIRST_FRAME_TS)
                .lastFrameTs(LAST_FRAME_TS)
                .firstFrameNo(12)
                .lastFrameNo(611)
                .build();
        TagGroupVO group = TagGroupVO.builder()
                .tagCode("tag_ego_speed")
                .tagName("自车速度")
                .tagPath("cate_ego.cate_ego_basic_status.tag_ego_speed")
                .categoryNamePath("自车.自车状态")
                .valueType("NUMBER")
                .tagValue(null)
                .resultSource("RULE")
                .level("FRAME")
                .segments(List.of(segment))
                .build();
        return ClipTagSummaryRespVO.builder()
                .clipNo(CLIP_NO)
                .frameCount(6013)
                .truncated(false)
                .groups(List.of(group))
                .build();
    }

    /** 质量汇总独立 fixture：质量标签 clip 级且值唯一，NUMBER 值原样返回（区别于通用接口的抹值口径） */
    private static ClipTagSummaryRespVO qualitySummary() {
        TagSegmentVO segment = TagSegmentVO.builder()
                .firstFrameTs(FIRST_FRAME_TS)
                .lastFrameTs(LAST_FRAME_TS)
                .firstFrameNo(1)
                .lastFrameNo(6013)
                .build();
        TagGroupVO group = TagGroupVO.builder()
                .tagCode("tag_clip_metric_score")
                .tagName("质量分")
                .tagPath("cate_clip_metric.tag_clip_metric_score")
                .categoryNamePath("Clip指标")
                .valueType("NUMBER")
                .tagValue("90")
                .resultSource("RULE")
                .level("CLIP")
                .segments(List.of(segment))
                .build();
        return ClipTagSummaryRespVO.builder()
                .clipNo(CLIP_NO)
                .frameCount(6013)
                .truncated(false)
                .groups(List.of(group))
                .build();
    }

    private static ClipTagSummaryRespVO emptySummary(String clipNo) {
        return ClipTagSummaryRespVO.builder()
                .clipNo(clipNo)
                .frameCount(0)
                .truncated(false)
                .groups(List.of())
                .build();
    }

    private static List<String> fieldNames(JsonNode node) {
        List<String> names = new ArrayList<>();
        node.fieldNames().forEachRemaining(names::add);
        return names;
    }

    /** ClipDetailController 用 @Resource 私有字段注入，测试按字段名反射装配（不起 Spring 容器） */
    private static ClipDetailController controller(ClipTagSummaryService clipTagSummaryService) {
        ClipDetailController controller = new ClipDetailController();
        setField(controller, "clipTagSummaryService", clipTagSummaryService);
        setField(controller, "clipDetailService", mock(ClipDetailService.class));
        return controller;
    }

    private static void setField(Object target, String fieldName, Object value) {
        try {
            Field field = target.getClass().getDeclaredField(fieldName);
            field.setAccessible(true);
            field.set(target, value);
        } catch (ReflectiveOperationException e) {
            throw new IllegalStateException(e);
        }
    }
}

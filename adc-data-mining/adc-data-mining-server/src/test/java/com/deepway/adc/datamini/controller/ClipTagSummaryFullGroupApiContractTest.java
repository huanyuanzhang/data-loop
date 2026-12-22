package com.deepway.adc.datamini.controller;

import com.deepway.adc.datamini.controller.admin.ClipDetailController;
import com.deepway.adc.datamini.controller.vo.clip.ClipTagSummaryFullGroupRespVO;
import com.deepway.adc.datamini.controller.vo.clip.ClipTagSummaryFullGroupRespVO.TagGroupVO;
import com.deepway.adc.datamini.controller.vo.clip.ClipTagSummaryFullGroupRespVO.TagSegmentVO;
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
 * Clip 标签汇总（完整分组键）接口的 HTTP 往返契约（GET /clips/tagSummary/byFullGroupKey）
 * <p>
 * standaloneSetup + 打桩 Service：不连库、不起容器，但 URL 绑定、CommonResult 封装、Jackson 字段名
 * 走的都是线上同一套代码。
 * <p>
 * 重点钉住：完整分组键在 groups 上多出的 {@code targetId} 字段，以及纳秒 ts 必须是 JSON 字符串。
 */
class ClipTagSummaryFullGroupApiContractTest {

    private static final String URL = "/clips/tagSummary/byFullGroupKey";
    private static final String CLIP_NO = "E2520_0038";
    private static final String TARGET_ID = "obj_3";
    /** 纳秒 ts：19 位，远超 JS Number.MAX_SAFE_INTEGER（约 9.007e15） */
    private static final String FIRST_FRAME_TS = "1789450034487306000";
    private static final String LAST_FRAME_TS = "1789450094187306000";

    private final ObjectMapper objectMapper = new ObjectMapper();

    @Test
    void shouldKeepFullGroupSummaryRoundTripContract() throws Exception {
        ClipTagSummaryService clipTagSummaryService = mock(ClipTagSummaryService.class);
        when(clipTagSummaryService.getTagSummaryByFullGroupKey(CLIP_NO)).thenReturn(summary());
        MockMvc mockMvc = MockMvcBuilders.standaloneSetup(controller(clipTagSummaryService)).build();

        String content = mockMvc.perform(get(URL).param("clipNo", CLIP_NO))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(0))
                .andExpect(jsonPath("$.data.clipNo").value(CLIP_NO))
                .andExpect(jsonPath("$.data.frameCount").value(6013))
                .andExpect(jsonPath("$.data.truncated").value(false))
                .andExpect(jsonPath("$.data.groups[0].tagCode").value("tag_ego_speed"))
                .andExpect(jsonPath("$.data.groups[0].tagName").value("自车速度"))
                .andExpect(jsonPath("$.data.groups[0].tagPath").value("cate_ego.cate_ego_basic_status.tag_ego_speed"))
                .andExpect(jsonPath("$.data.groups[0].categoryNamePath").value("自车.自车状态"))
                .andExpect(jsonPath("$.data.groups[0].valueType").value("ENUM"))
                .andExpect(jsonPath("$.data.groups[0].tagValue").value("high"))
                .andExpect(jsonPath("$.data.groups[0].resultSource").value("RULE"))
                .andExpect(jsonPath("$.data.groups[0].level").value("FRAME"))
                .andExpect(jsonPath("$.data.groups[0].targetId").value(TARGET_ID))
                .andExpect(jsonPath("$.data.groups[0].segments[0].firstFrameNo").value(12))
                .andExpect(jsonPath("$.data.groups[0].segments[0].lastFrameNo").value(611))
                .andReturn().getResponse().getContentAsString();

        verify(clipTagSummaryService).getTagSummaryByFullGroupKey(CLIP_NO);

        JsonNode data = objectMapper.readTree(content).get("data");
        assertEquals(List.of("clipNo", "frameCount", "truncated", "groups"), fieldNames(data),
                "响应顶层字段名与顺序是对外契约");
        assertEquals(List.of("tagCode", "tagName", "tagPath", "categoryNamePath",
                        "valueType", "tagValue", "resultSource", "level", "targetId", "segments"),
                fieldNames(data.get("groups").get(0)), "完整分组键在分组上多出 targetId，其余字段与既有汇总对齐");
        assertEquals(List.of("firstFrameTs", "lastFrameTs", "firstFrameNo", "lastFrameNo"),
                fieldNames(data.get("groups").get(0).get("segments").get(0)), "段字段名与顺序是对外契约");

        JsonNode segment = data.get("groups").get(0).get("segments").get(0);
        assertTrue(segment.get("firstFrameTs").isTextual(), "纳秒 ts 必须是字符串，数字形态会让前端 JS 精度丢失");
        assertTrue(segment.get("lastFrameTs").isTextual(), "纳秒 ts 必须是字符串");
        assertEquals(FIRST_FRAME_TS, segment.get("firstFrameTs").asText());
        assertEquals(LAST_FRAME_TS, segment.get("lastFrameTs").asText());
    }

    /**
     * clipNo 是必传 @RequestParam：缺了就不该打到 Service。
     * <p>
     * 不断言具体状态码（线上 GlobalExceptionHandler 转 HTTP 200 + CommonResult.error），但要挡住 404：
     * URL 一旦漂移，handler 根本不会被调用，「Service 没被调用」会假通过，所以补一条 not-404 断言。
     */
    @Test
    void shouldNotReachServiceWhenClipNoIsMissing() throws Exception {
        ClipTagSummaryService clipTagSummaryService = mock(ClipTagSummaryService.class);
        MockMvc mockMvc = MockMvcBuilders.standaloneSetup(controller(clipTagSummaryService)).build();

        int status = mockMvc.perform(get(URL)).andReturn().getResponse().getStatus();
        assertNotEquals(404, status, "URL 漂移会让 handler 不被调用，本用例会假通过");
        verifyNoInteractions(clipTagSummaryService);
    }

    private static ClipTagSummaryFullGroupRespVO summary() {
        return ClipTagSummaryFullGroupRespVO.builder()
                .clipNo(CLIP_NO)
                .frameCount(6013)
                .truncated(false)
                .groups(List.of(TagGroupVO.builder()
                        .tagCode("tag_ego_speed")
                        .tagName("自车速度")
                        .tagPath("cate_ego.cate_ego_basic_status.tag_ego_speed")
                        .categoryNamePath("自车.自车状态")
                        .valueType("ENUM")
                        .tagValue("high")
                        .resultSource("RULE")
                        .level("FRAME")
                        .targetId(TARGET_ID)
                        .segments(List.of(TagSegmentVO.builder()
                                .firstFrameTs(FIRST_FRAME_TS)
                                .lastFrameTs(LAST_FRAME_TS)
                                .firstFrameNo(12)
                                .lastFrameNo(611)
                                .build()))
                        .build()))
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

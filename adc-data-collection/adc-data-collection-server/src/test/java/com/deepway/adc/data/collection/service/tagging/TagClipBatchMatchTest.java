package com.deepway.adc.data.collection.service.tagging;

import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.deepway.adc.data.collection.dal.mapper.tagging.TagClipMapper;
import com.deepway.adc.framework.mybatis.core.query.LambdaQueryWrapperX;
import org.springframework.test.util.ReflectionTestUtils;
import com.baomidou.mybatisplus.core.metadata.TableInfoHelper;
import com.deepway.adc.data.collection.controller.admin.tagging.TagClipController;
import com.deepway.adc.framework.security.config.AdcWebSecurityConfigurerAdapter;
import com.deepway.adc.framework.tenant.config.AdcTenantAutoConfiguration;
import com.deepway.adc.framework.tenant.config.TenantProperties;
import com.deepway.adc.framework.tenant.core.context.TenantContextHolder;
import com.deepway.adc.framework.tenant.core.security.TenantSecurityWebFilter;
import com.deepway.adc.framework.tenant.core.service.TenantFrameworkService;
import com.deepway.adc.framework.web.config.WebProperties;
import com.deepway.adc.framework.web.core.handler.GlobalExceptionHandler;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import java.util.concurrent.atomic.AtomicBoolean;
import com.google.common.collect.Multimap;
import org.springframework.http.HttpMethod;
import java.util.Set;
import com.deepway.adc.data.collection.service.dto.tagging.TagClipBatchMatchReqDTO;
import com.deepway.adc.data.collection.service.dto.tagging.TagClipBatchMatchRespDTO;
import com.deepway.adc.data.collection.controller.admin.tagging.vo.TagClipDetailRespVO;
import com.deepway.adc.data.collection.controller.admin.tagging.vo.TagClipRematchRespVO;
import com.deepway.adc.data.collection.dal.dataobject.tagging.TagClipDO;
import com.deepway.adc.data.collection.enums.tagging.TagErrorCodeConstants;
import com.deepway.adc.data.collection.enums.tagging.TagClipMatchStatusEnum;
import com.deepway.adc.data.collection.enums.tagging.TagMatchTriggerEnum;
import com.deepway.adc.data.collection.repository.query.tagging.TagClipBatchMatchQuery;
import com.deepway.adc.data.collection.repository.tagging.TagClipRepository;
import com.deepway.adc.data.collection.service.dto.tagging.ClipMatchResultDTO;
import com.deepway.adc.data.collection.service.tagging.support.ClipMatchEngine;
import com.deepway.adc.data.collection.service.tagging.support.TagClipBatchTaskManager;
import com.deepway.adc.data.collection.service.tagging.support.TagClipMatchLockManager;
import com.deepway.adc.data.collection.service.tagging.support.TagResultRpcManager;
import com.deepway.adc.framework.common.exception.ServiceException;
import com.deepway.adc.datamini.api.tag.dto.TagResultRespDTO;
import jakarta.validation.Validation;
import org.apache.ibatis.builder.MapperBuilderAssistant;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.method.HandlerMethod;
import org.springframework.web.servlet.mvc.method.annotation.RequestMappingHandlerMapping;
import org.springframework.mock.web.MockServletContext;
import org.springframework.web.context.support.StaticWebApplicationContext;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.function.Consumer;
import java.util.function.Supplier;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import static com.deepway.adc.framework.common.exception.util.ServiceExceptionUtil.exception;

@ExtendWith(MockitoExtension.class)
class TagClipBatchMatchTest {

    @Mock private TagClipRepository tagClipRepository;
    @Mock private ClipMatchEngine clipMatchEngine;
    @Mock private TagResultRpcManager tagResultRpcManager;
    @Mock private TagClipMatchLockManager tagClipMatchLockManager;
    @Mock private TagClipBatchTaskManager tagClipBatchTaskManager;
    @InjectMocks private TagClipServiceImpl service;

    private final TagClipBatchMatchRespDTO task = new TagClipBatchMatchRespDTO();

    @BeforeEach
    void setUp() {
        task.setLastId(0L);
        lenient().when(tagClipBatchTaskManager.submit(any())).thenAnswer(invocation -> {
            invocation.<Consumer<TagClipBatchMatchRespDTO>>getArgument(0).accept(task);
            return task;
        });
        lenient().when(tagClipBatchTaskManager.matchAsync(any())).thenAnswer(invocation -> CompletableFuture.completedFuture(invocation.<Supplier<?>>getArgument(0).get()));
        lenient().when(tagClipMatchLockManager.execute(anyString(), any())).thenAnswer(invocation -> invocation.<Supplier<?>>getArgument(1).get());
    }

    @Test
    void rejectAllEmptyConditionsBeforeSubmitting() {
        assertThrows(ServiceException.class, () -> service.submitBatchMatch(new TagClipBatchMatchReqDTO()));
        verifyNoInteractions(tagClipBatchTaskManager, tagClipRepository);
    }

    @Test
    void eachConditionAloneAndCombinedUsesExactAndPredicates() {
        TableInfoHelper.initTableInfo(new MapperBuilderAssistant(new MybatisConfiguration(), "batch-query-test"), TagClipDO.class);
        List<Consumer<TagClipBatchMatchQuery>> setters = List.of(q -> q.setClipId("clip-1"), q -> q.setVehicleNo("E1"), q -> q.setBizDate(LocalDate.of(2026, 9, 23)), q -> q.setClipSource("source"), q -> q.setMsgId("msg-1"), q -> q.setMatchStatus(4), q -> q.setCreator("creator"), q -> q.setUpdater("updater"));
        List<String> fields = List.of("clip_id", "vehicle_no", "biz_date", "clip_source", "msg_id", "match_status", "creator", "updater");
        TagClipBatchMatchQuery combined = new TagClipBatchMatchQuery();
        for (int i = 0; i < setters.size(); i++) {
            TagClipBatchMatchQuery query = new TagClipBatchMatchQuery();
            setters.get(i).accept(query);
            setters.get(i).accept(combined);
            String sql = query.toWrapper().getSqlSegment();
            assertTrue(sql.contains(fields.get(i) + " ="), sql);
            assertFalse(sql.contains(" LIKE "), sql);
        }
        String sql = combined.toWrapper().getSqlSegment();
        for (String field : fields) {
            assertTrue(sql.contains(field + " ="), sql);
        }
        assertEquals(7, sql.split(" AND ", -1).length - 1);
    }

    @Test
    void repositoryUsesIdBoundsAndLightProjectionWithoutCount() {
        TableInfoHelper.initTableInfo(new MapperBuilderAssistant(new MybatisConfiguration(), "batch-projection-test"), TagClipDO.class);
        TagClipMapper mapper = mock(TagClipMapper.class);
        TagClipRepository repository = new TagClipRepository();
        ReflectionTestUtils.setField(repository, "tagClipMapper", mapper);
        when(mapper.selectPage(any(Page.class), any())).thenAnswer(invocation -> invocation.getArgument(0));
        TagClipBatchMatchQuery query = new TagClipBatchMatchQuery();
        query.setMsgId("message-1");
        repository.selectMatchBatch(query, 10L, 10000L, 500);
        ArgumentCaptor<Page<TagClipDO>> pages = ArgumentCaptor.forClass(Page.class);
        ArgumentCaptor<LambdaQueryWrapperX<TagClipDO>> wrappers = ArgumentCaptor.forClass(LambdaQueryWrapperX.class);
        verify(mapper).selectPage(pages.capture(), wrappers.capture());
        assertFalse(pages.getValue().searchCount());
        assertEquals(1L, pages.getValue().getCurrent());
        assertEquals(500L, pages.getValue().getSize());
        LambdaQueryWrapperX<TagClipDO> wrapper = wrappers.getValue();
        assertTrue(wrapper.getSqlSegment().contains("id >"));
        assertTrue(wrapper.getSqlSegment().contains("id <="));
        assertTrue(wrapper.getSqlSegment().contains("ORDER BY id ASC"));
        assertTrue(wrapper.getParamNameValuePairs().containsValue(10L));
        assertTrue(wrapper.getParamNameValuePairs().containsValue(10000L));
        assertFalse(wrapper.getSqlSelect().contains("msg_body"));
        assertTrue(wrapper.getSqlSelect().contains("duration_ms"));
    }

    @Test
    void validatesEveryStandaloneConditionAndStatusRange() {
        try (var factory = Validation.buildDefaultValidatorFactory()) {
            var validator = factory.getValidator();
            assertFalse(validator.validate(new TagClipBatchMatchReqDTO()).isEmpty());
            List<Consumer<TagClipBatchMatchReqDTO>> setters = List.of(q -> q.setClipId("a"), q -> q.setVehicleNo("v"), q -> q.setBizDate(LocalDate.now()), q -> q.setClipSource(""), q -> q.setMsgId("m"), q -> q.setMatchStatus(1), q -> q.setCreator("c"), q -> q.setUpdater("u"));
            for (Consumer<TagClipBatchMatchReqDTO> setter : setters) {
                TagClipBatchMatchReqDTO request = new TagClipBatchMatchReqDTO();
                setter.accept(request);
                assertTrue(validator.validate(request).isEmpty());
            }
            TagClipBatchMatchReqDTO invalid = new TagClipBatchMatchReqDTO();
            invalid.setMatchStatus(5);
            assertFalse(validator.validate(invalid).isEmpty());
        }
    }

    @Test
    void cursorMovesAcrossBatchesAndFailureDoesNotStopOtherClips() {
        TagClipDO first = clip(10L);
        TagClipDO second = clip(20L);
        TagClipDO third = clip(30L);
        when(tagClipRepository.selectMaxId()).thenReturn(40L);
        when(tagClipRepository.selectMatchBatch(any(), eq(0L), eq(40L), eq(500))).thenReturn(List.of(first, second));
        when(tagClipRepository.selectMatchBatch(any(), eq(20L), eq(40L), eq(500))).thenReturn(List.of(third));
        when(tagClipRepository.selectMatchBatch(any(), eq(30L), eq(40L), eq(500))).thenReturn(List.of());
        ClipMatchResultDTO matched = ClipMatchResultDTO.noHit();
        matched.setMatchStatus(TagClipMatchStatusEnum.MATCHED.getCode());
        when(clipMatchEngine.match(eq(first), eq(TagMatchTriggerEnum.MANUAL_REMATCH), anyMap())).thenReturn(matched);
        when(clipMatchEngine.match(eq(second), eq(TagMatchTriggerEnum.MANUAL_REMATCH), anyMap())).thenThrow(new IllegalStateException("test failure"));
        when(clipMatchEngine.match(eq(third), eq(TagMatchTriggerEnum.MANUAL_REMATCH), anyMap())).thenReturn(ClipMatchResultDTO.noHit());
        TagClipBatchMatchReqDTO request = new TagClipBatchMatchReqDTO();
        request.setUpdater("operator");
        TagClipBatchMatchRespDTO response = service.submitBatchMatch(request);
        assertEquals(3L, response.getProcessedCount());
        assertEquals(1L, response.getMatchedCount());
        assertEquals(1L, response.getNoHitCount());
        assertEquals(1L, response.getFailedCount());
        assertEquals(30L, response.getLastId());
        verify(tagClipRepository, never()).selectById(anyLong());
        verify(tagResultRpcManager).deleteByClip(first.getClipId());
        verify(tagResultRpcManager).deleteByClip(third.getClipId());
        verify(tagResultRpcManager, times(2)).writeResults(anyList());
        ArgumentCaptor<TagClipDO> updates = ArgumentCaptor.forClass(TagClipDO.class);
        verify(tagClipRepository, times(3)).update(updates.capture());
        assertEquals(List.of(2, 4, 3), updates.getAllValues().stream().map(TagClipDO::getMatchStatus).toList());
        ArgumentCaptor<Map<Long, String>> caches = ArgumentCaptor.forClass(Map.class);
        verify(clipMatchEngine, times(3)).match(any(), eq(TagMatchTriggerEnum.MANUAL_REMATCH), caches.capture());
        assertSame(caches.getAllValues().get(0), caches.getAllValues().get(1));
        assertNotSame(caches.getAllValues().get(0), caches.getAllValues().get(2));
        verify(tagClipBatchTaskManager, times(2)).awaitBatch(anyList());
    }

    @Test
    void emptyTableDoesNotSubmitWorkers() {
        when(tagClipRepository.selectMaxId()).thenReturn(null);
        TagClipBatchMatchReqDTO request = new TagClipBatchMatchReqDTO();
        request.setMsgId("missing");
        assertEquals(0L, service.submitBatchMatch(request).getProcessedCount());
        verify(tagClipBatchTaskManager, never()).matchAsync(any());
    }

    @Test
    void detailQueriesOnlyMatchTimeQuarter() {
        TagClipDO clip = clip(10L);
        clip.setMatchTime(LocalDateTime.of(2026, 8, 19, 12, 0)
                .atZone(ZoneId.of("Asia/Shanghai")).toInstant().toEpochMilli());
        TagResultRespDTO result = new TagResultRespDTO();
        result.setId(90001L);
        result.setEntityId(clip.getClipId());
        when(tagClipRepository.selectById(10L)).thenReturn(clip);
        when(tagResultRpcManager.listByClip(eq(clip.getClipId()), any(), any())).thenReturn(List.of(result));

        TagClipDetailRespVO detail = service.getClipDetail(10L);

        assertEquals(1, detail.getResults().size());
        assertEquals(90001L, detail.getResults().get(0).getId());
        ArgumentCaptor<LocalDateTime> starts = ArgumentCaptor.forClass(LocalDateTime.class);
        ArgumentCaptor<LocalDateTime> ends = ArgumentCaptor.forClass(LocalDateTime.class);
        verify(tagResultRpcManager).listByClip(eq(clip.getClipId()), starts.capture(), ends.capture());
        assertEquals(LocalDateTime.of(2026, 7, 1, 0, 0), starts.getValue());
        assertEquals(LocalDateTime.of(2026, 10, 1, 0, 0), ends.getValue());
    }

    @Test
    void rematchDeduplicatesAndReturnsSummaryWithReason() {
        TagClipDO successClip = clip(10L);
        TagClipDO busyClip = clip(20L);
        when(tagClipRepository.selectById(10L)).thenReturn(successClip);
        when(tagClipRepository.selectById(20L)).thenReturn(busyClip);
        when(tagClipRepository.selectById(30L)).thenReturn(null);
        when(clipMatchEngine.match(eq(successClip), eq(TagMatchTriggerEnum.MANUAL_REMATCH),
                anyMap(), eq("标签定义修复"))).thenReturn(ClipMatchResultDTO.noHit());
        when(tagClipMatchLockManager.execute(eq(busyClip.getClipId()), any()))
                .thenThrow(exception(TagErrorCodeConstants.TAG_CLIP_MATCH_BUSY));

        TagClipRematchRespVO response = service.rematch(List.of(10L, 20L, 30L, 10L), "标签定义修复");

        assertEquals(1, response.getSuccessCount());
        assertEquals(1, response.getConflictCount());
        assertEquals(1, response.getFailedCount());
        verify(tagClipRepository, times(1)).selectById(10L);
        verify(clipMatchEngine).match(eq(successClip), eq(TagMatchTriggerEnum.MANUAL_REMATCH),
                anyMap(), eq("标签定义修复"));
    }

    @Test
    void springRegistersAdminControllerAndOnlyBatchEndpointsAreExempt() throws Exception {
        assertEquals(0, TagClipController.class.getInterfaces().length);
        assertNotNull(TagClipController.class.getMethod("submitBatchMatch", TagClipBatchMatchReqDTO.class).getAnnotation(PostMapping.class));
        assertNotNull(TagClipController.class.getMethod("getBatchMatchTask", String.class).getAnnotation(GetMapping.class));
        try (StaticWebApplicationContext context = new StaticWebApplicationContext()) {
            context.setServletContext(new MockServletContext());
            context.registerSingleton("tagClipBatchMatchController", TagClipController.class);
            context.refresh();
            RequestMappingHandlerMapping mappings = new RequestMappingHandlerMapping();
            mappings.setPathPrefixes(Map.of("/admin-api", type -> type.getPackageName().contains(".controller.admin")));
            mappings.setApplicationContext(context);
            mappings.afterPropertiesSet();
            List<String> paths = new ArrayList<>();
            mappings.getHandlerMethods().forEach((info, method) -> paths.addAll(info.getPatternValues()));
            assertEquals(Set.of("/admin-api/collection/tagging/clip/page", "/admin-api/collection/tagging/clip/status-count", "/admin-api/collection/tagging/clip/detail/{id}", "/admin-api/collection/tagging/clip/rematch", "/admin-api/collection/tagging/clip/batch-match", "/admin-api/collection/tagging/clip/batch-match-task"), Set.copyOf(paths));
            context.getBeanFactory().registerSingleton("requestMappingHandlerMapping", mappings);
            AdcWebSecurityConfigurerAdapter security = mock(AdcWebSecurityConfigurerAdapter.class, CALLS_REAL_METHODS);
            ReflectionTestUtils.setField(security, "applicationContext", context);
            Multimap<HttpMethod, String> permitUrls = ReflectionTestUtils.invokeMethod(security, "getPermitAllUrlsFromAnnotations");
            assertNotNull(permitUrls);
            assertEquals(Set.of("/admin-api/collection/tagging/clip/batch-match"), Set.copyOf(permitUrls.get(HttpMethod.POST)));
            assertEquals(Set.of("/admin-api/collection/tagging/clip/batch-match-task"), Set.copyOf(permitUrls.get(HttpMethod.GET)));
            assertEquals(2, permitUrls.size());
            AdcTenantAutoConfiguration tenant = new AdcTenantAutoConfiguration();
            ReflectionTestUtils.setField(tenant, "applicationContext", context);
            Set<String> tenantIgnoreUrls = ReflectionTestUtils.invokeMethod(tenant, "getTenantIgnoreUrls");
            assertEquals(Set.of("/admin-api/collection/tagging/clip/batch-match", "/admin-api/collection/tagging/clip/batch-match-task"), tenantIgnoreUrls);
            TenantSecurityWebFilter filter = new TenantSecurityWebFilter(new WebProperties(), new TenantProperties(), tenantIgnoreUrls, mock(GlobalExceptionHandler.class), mock(TenantFrameworkService.class));
            for (String path : paths) {
                TenantContextHolder.clear();
                try {
                    MockHttpServletRequest request = new MockHttpServletRequest(path.endsWith("batch-match") || path.endsWith("rematch") ? "POST" : "GET", path);
                    MockHttpServletResponse response = new MockHttpServletResponse();
                    AtomicBoolean passed = new AtomicBoolean();
                    filter.doFilter(request, response, (req, resp) -> passed.set(true));
                    assertEquals(tenantIgnoreUrls.contains(path), passed.get(), path);
                    if (tenantIgnoreUrls.contains(path)) {
                        assertTrue(TenantContextHolder.isIgnore());
                    } else {
                        assertTrue(response.getContentAsString().contains("400"));
                    }
                } finally {
                    TenantContextHolder.clear();
                }
            }
        }
    }

    @Test
    void standaloneControllerBindsHttpRequestsAndRejectsMissingConditions() throws Exception {
        TagClipService mockService = mock(TagClipService.class);
        TagClipController controller = new TagClipController();
        ReflectionTestUtils.setField(controller, "tagClipService", mockService);
        var mvc = org.springframework.test.web.servlet.setup.MockMvcBuilders.standaloneSetup(controller).setCustomHandlerMapping(() -> {
            RequestMappingHandlerMapping mapping = new RequestMappingHandlerMapping();
            mapping.setPathPrefixes(Map.of("/admin-api", type -> type.getPackageName().contains(".controller.admin")));
            return mapping;
        }).build();
        TagClipBatchMatchRespDTO response = new TagClipBatchMatchRespDTO();
        response.setTaskId("test-task");
        when(mockService.submitBatchMatch(any())).thenReturn(response);
        when(mockService.getBatchMatchTask("test-task")).thenReturn(response);
        mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post("/admin-api/collection/tagging/clip/batch-match").contentType("application/json").content("{\"vehicleNo\":\"E1\"}")).andExpect(org.springframework.test.web.servlet.result.MockMvcResultMatchers.status().isOk()).andExpect(org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath("$.data.taskId").value("test-task"));
        ArgumentCaptor<TagClipBatchMatchReqDTO> request = ArgumentCaptor.forClass(TagClipBatchMatchReqDTO.class);
        verify(mockService).submitBatchMatch(request.capture());
        assertEquals("E1", request.getValue().getVehicleNo());
        mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get("/admin-api/collection/tagging/clip/batch-match-task").param("taskId", "test-task")).andExpect(org.springframework.test.web.servlet.result.MockMvcResultMatchers.status().isOk()).andExpect(org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath("$.data.taskId").value("test-task"));
        verify(mockService).getBatchMatchTask("test-task");
        mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post("/admin-api/collection/tagging/clip/batch-match").contentType("application/json").content("{}")).andExpect(org.springframework.test.web.servlet.result.MockMvcResultMatchers.status().isBadRequest());
        mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get("/admin-api/collection/tagging/clip/batch-match-task")).andExpect(org.springframework.test.web.servlet.result.MockMvcResultMatchers.status().isBadRequest());
        verifyNoMoreInteractions(mockService);
    }

    private TagClipDO clip(long id) {
        TagClipDO clip = new TagClipDO();
        clip.setId(id);
        clip.setClipId("clip-" + id);
        return clip;
    }
}

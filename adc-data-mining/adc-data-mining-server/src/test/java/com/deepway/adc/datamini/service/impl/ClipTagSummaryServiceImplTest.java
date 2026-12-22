package com.deepway.adc.datamini.service.impl;

import com.deepway.adc.datamini.config.TagScopeProperties;
import com.deepway.adc.datamini.controller.vo.clip.ClipTagFramesRespVO;
import com.deepway.adc.datamini.controller.vo.clip.ClipTagFramesRespVO.TagFrameVO;
import com.deepway.adc.datamini.controller.vo.clip.ClipTagResultRespVO;
import com.deepway.adc.datamini.controller.vo.clip.ClipTagResultsRespVO;
import com.deepway.adc.datamini.controller.vo.clip.ClipTagSummaryFullGroupRespVO;
import com.deepway.adc.datamini.controller.vo.clip.ClipTagSummaryRespVO;
import com.deepway.adc.datamini.controller.vo.clip.ClipTagSummaryRespVO.TagGroupVO;
import com.deepway.adc.datamini.controller.vo.clip.ClipTagSummaryRespVO.TagSegmentVO;
import com.deepway.adc.datamini.controller.vo.clip.ClipTargetFramesRespVO;
import com.deepway.adc.datamini.controller.vo.clip.ClipTargetFramesRespVO.SegmentVO;
import com.deepway.adc.datamini.controller.vo.clip.ClipTargetListRespVO;
import com.deepway.adc.datamini.dal.dataobject.ClipDO;
import com.deepway.adc.datamini.dal.dataobject.ClipFrameDO;
import com.deepway.adc.datamini.dal.mapper.selectdb.dto.ClipTagDateDO;
import com.deepway.adc.datamini.dal.mapper.selectdb.dto.TagGroupRow;
import com.deepway.adc.datamini.dal.mapper.tag.dto.CreateTimeWindow;
import com.deepway.adc.datamini.dal.mapper.tag.dto.TagCodeValue;
import com.deepway.adc.datamini.dal.mapper.tag.dto.TagSegmentFullGroupRow;
import com.deepway.adc.datamini.dal.mapper.tag.dto.TagSegmentRow;
import com.deepway.adc.datamini.dal.mapper.tag.dto.TargetRow;
import com.deepway.adc.datamini.repository.ClipFrameRepository;
import com.deepway.adc.datamini.repository.ClipRepository;
import com.deepway.adc.datamini.repository.selectdb.ClipTagDateRepository;
import com.deepway.adc.datamini.repository.selectdb.TagStatRepository;
import com.deepway.adc.datamini.repository.tag.TagSegmentRepository;
import com.deepway.adc.datamini.service.dto.query.GuardedResult;
import com.deepway.adc.datamini.service.support.QueryExecutor;
import com.deepway.adc.datamini.service.support.TagCategoryPathResolver;
import com.deepway.adc.datamini.service.support.TagStatCategoryTagRegistry;
import com.deepway.adc.framework.common.exception.ServiceException;
import com.deepway.adc.framework.common.util.json.JsonUtils;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.time.LocalDateTime;
import java.time.YearMonth;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.Supplier;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.doReturn;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/**
 * Clip 标签汇总：§5 核心算法（空洞切段 / 帧号向外取 / 跨层合并 / valueless 折叠 / 截断 / 哨兵）
 * 与编排约束（统计表为权威、熔断失败不降级、无对齐帧不查数仓、valueless 清单下推）。
 * <p>
 * 算法用例直接驱动包级可见的 {@code assemble(...)}，不依赖 DB 与 Spring 容器；
 * 帧号从 1 开始，测试用 {@code ts = 1.79e18 + 帧号 * 1e6} 构造纳秒量级的对齐帧列表
 * （低于 {@code ClipTagSummaryServiceImpl#NANOS_EPOCH_FLOOR} 的值会被当毫秒放大，必须避开）。
 */
class ClipTagSummaryServiceImplTest {

    private static final String CLIP_NO = "E2520_0038";
    private static final String SOURCE = "clip-tag-summary";

    /** 对齐帧基线：约 2026 年的纳秒纪元值，保证测试 ts 不会被毫秒归一化误伤 */
    private static final long BASE_TS = 1_790_000_000_000_000_000L;

    private ClipRepository clipRepository;
    private ClipFrameRepository clipFrameRepository;
    private TagStatRepository tagStatRepository;
    private ClipTagDateRepository clipTagDateRepository;
    private TagSegmentRepository tagSegmentRepository;
    private TagCategoryPathResolver tagCategoryPathResolver;
    private TagStatCategoryTagRegistry tagStatCategoryTagRegistry;
    private QueryExecutor queryExecutor;
    private ClipTagSummaryServiceImpl service;

    @BeforeAll
    static void initJson() {
        // JsonUtils 的 ObjectMapper 由框架在 Spring 容器里注入，纯单测需自行初始化
        JsonUtils.init(new ObjectMapper());
    }

    @BeforeEach
    void setUp() {
        clipRepository = mock(ClipRepository.class);
        clipFrameRepository = mock(ClipFrameRepository.class);
        tagStatRepository = mock(TagStatRepository.class);
        clipTagDateRepository = mock(ClipTagDateRepository.class);
        tagSegmentRepository = mock(TagSegmentRepository.class);
        tagCategoryPathResolver = mock(TagCategoryPathResolver.class);
        tagStatCategoryTagRegistry = mock(TagStatCategoryTagRegistry.class);
        queryExecutor = mock(QueryExecutor.class);
        service = new ClipTagSummaryServiceImpl();
        inject("clipRepository", clipRepository);
        inject("clipFrameRepository", clipFrameRepository);
        inject("tagStatRepository", tagStatRepository);
        inject("clipTagDateRepository", clipTagDateRepository);
        inject("tagSegmentRepository", tagSegmentRepository);
        inject("tagCategoryPathResolver", tagCategoryPathResolver);
        inject("tagStatCategoryTagRegistry", tagStatCategoryTagRegistry);
        inject("queryExecutor", queryExecutor);
        when(tagStatCategoryTagRegistry.excludedTagCodes()).thenReturn(List.of());
        // 与 application.yml 的 identity-tag-codes 同清单（targetName 取值口径）
        TagScopeProperties tagScopeProperties = new TagScopeProperties();
        tagScopeProperties.setIdentityTagCodes(List.of(
                "tag_participant_type_vehicle",
                "tag_participant_type_cycling",
                "tag_participant_type_pedestrian_vru",
                "tag_participant_type_static_object",
                "tag_participant_type_animal"));
        inject("tagScopeProperties", tagScopeProperties);
        when(tagCategoryPathResolver.resolve(any())).thenReturn(Map.of());
        // 成功路径默认让守卫真的执行任务，repository mock 才会被调用（可验证下推参数与调用次数）；
        // 熔断/超时用例在各自方法里用 doAnswer/doReturn 覆盖这个 stub
        doAnswer(invocation -> GuardedResult.ok(((Supplier<?>) invocation.getArgument(1)).get()))
                .when(queryExecutor).executeGuarded(anyString(), any());
    }

    // ==================== §5.1 帧级：空洞切段 ====================

    @Test
    void shouldEmitSingleSegmentWhenNoHoleInside() {
        ClipTagSummaryRespVO resp = service.assemble(CLIP_NO, aligned(5),
                groups(group("tag_a", "标签A", "STRING", "v1", "RULE")),
                segments(frame("tag_a", "v1", "RULE", ts(1), ts(5), 5), universe(1, 2, 3, 4, 5)));

        assertEquals(5, resp.getFrameCount());
        assertFalse(resp.getTruncated());
        assertEquals(1, resp.getGroups().size());
        assertSegment(resp.getGroups().get(0).getSegments().get(0), 1, 5);
    }

    @Test
    void shouldSplitSegmentAtHolesInsideRange() {
        // A = 1..5，U 缺帧 4 → 空洞 {4}；U-段 [1,5] 内含空洞 → 切成 [1,3] 与 [5,5]
        ClipTagSummaryRespVO resp = service.assemble(CLIP_NO, aligned(5),
                groups(group("tag_a", "标签A", "STRING", "v1", "RULE")),
                segments(frame("tag_a", "v1", "RULE", ts(1), ts(5), 4), universe(1, 2, 3, 5)));

        List<TagSegmentVO> segmentList = resp.getGroups().get(0).getSegments();
        assertEquals(2, segmentList.size());
        assertSegment(segmentList.get(0), 1, 3);
        assertSegment(segmentList.get(1), 5, 5);
    }

    @Test
    void shouldNotSplitWhenHoleOutsideRange() {
        // 空洞是帧 1，落在段 [2,5] 之外 → 不切
        ClipTagSummaryRespVO resp = service.assemble(CLIP_NO, aligned(5),
                groups(group("tag_a", "标签A", "STRING", "v1", "RULE")),
                segments(frame("tag_a", "v1", "RULE", ts(2), ts(5), 4), universe(2, 3, 4, 5)));

        List<TagSegmentVO> segmentList = resp.getGroups().get(0).getSegments();
        assertEquals(1, segmentList.size());
        assertSegment(segmentList.get(0), 2, 5);
    }

    @Test
    void shouldFollowDocWorkedExampleWithOtherTagFramesInBetween() {
        // 文档 §5.1 示例：A=1..9，U={1,2,3,5,6,8,9}（空洞 4、7），g={1,2,3,5,8,9}
        // SQL 侧 U-排名已切成 [1,5] 与 [8,9]；Java 再把 [1,5] 按空洞 4 切成 [1,3] 与 [5,5]
        ClipTagSummaryRespVO resp = service.assemble(CLIP_NO, aligned(9),
                groups(group("tag_g", "标签G", "STRING", "v1", "RULE")),
                segments(frame("tag_g", "v1", "RULE", ts(1), ts(5), 4),
                        frame("tag_g", "v1", "RULE", ts(8), ts(9), 2),
                        universe(1, 2, 3, 5, 6, 8, 9)));

        List<TagSegmentVO> segmentList = resp.getGroups().get(0).getSegments();
        assertEquals(3, segmentList.size(), "帧 6 属于 U 不属于 g，SQL 已切开，Java 不得再合并");
        assertSegment(segmentList.get(0), 1, 3);
        assertSegment(segmentList.get(1), 5, 5);
        assertSegment(segmentList.get(2), 8, 9);
    }

    @Test
    void shouldCollapseDuplicatedFrameRowsFromMultipleTargets() {
        // 多 target 重复帧：SQL 侧 DISTINCT 去重；即便重复行漏出，Java 合并后帧号也不偏移
        ClipTagSummaryRespVO resp = service.assemble(CLIP_NO, aligned(5),
                groups(group("tag_a", "标签A", "STRING", "v1", "RULE")),
                segments(frame("tag_a", "v1", "RULE", ts(1), ts(5), 5),
                        frame("tag_a", "v1", "RULE", ts(1), ts(5), 5),
                        universe(1, 2, 3, 4, 5)));

        List<TagSegmentVO> segmentList = resp.getGroups().get(0).getSegments();
        assertEquals(1, segmentList.size());
        assertSegment(segmentList.get(0), 1, 5);
    }

    @Test
    void shouldDropFrameSegmentWhoseBoundaryTsNotInAlignedFrames() {
        ClipTagSummaryRespVO resp = service.assemble(CLIP_NO, aligned(5),
                groups(group("tag_a", "标签A", "STRING", "v1", "RULE")),
                segments(frame("tag_a", "v1", "RULE", ts(1), ts(3) + 12345L, 3), universe(1, 2, 3, 4, 5)));

        assertTrue(resp.getGroups().get(0).getSegments().isEmpty(), "边界 ts 不在 A 中应丢段");
    }

    @Test
    void shouldStillEmitSegmentWhenSentinelMismatch() {
        // 哨兵不一致（hitFrames 与帧号跨度对不上）只打 WARN，不影响响应
        ClipTagSummaryRespVO resp = service.assemble(CLIP_NO, aligned(5),
                groups(group("tag_a", "标签A", "STRING", "v1", "RULE")),
                segments(frame("tag_a", "v1", "RULE", ts(1), ts(5), 99), universe(1, 2, 3, 4, 5)));

        assertEquals(1, resp.getGroups().get(0).getSegments().size());
        assertSegment(resp.getGroups().get(0).getSegments().get(0), 1, 5);
    }

    // ==================== §5.2 clip 级：帧号向外取 ====================

    @Test
    void shouldTakeOutwardFrameNosForClipLevelRange() {
        // start_time=帧2后0.5ms → 首帧向外取帧2；end_time=帧3后0.5ms → 尾帧向外取帧4
        ClipTagSummaryRespVO resp = service.assemble(CLIP_NO, aligned(5),
                groups(group("tag_a", "标签A", "STRING", "v1", "RULE")),
                segments(clip("tag_a", "v1", "RULE", ts(2) + 500_000L, ts(3) + 500_000L)));

        TagSegmentVO segment = resp.getGroups().get(0).getSegments().get(0);
        assertSegment(segment, 2, 4);
        // 首尾帧时间统一返回对齐帧的 ts，而不是原始 start_time / end_time
        assertEquals(String.valueOf(ts(2)), segment.getFirstFrameTs());
        assertEquals(String.valueOf(ts(4)), segment.getLastFrameTs());
    }

    @Test
    void shouldDegradeToWholeClipWhenClipLevelBoundsNull() {
        ClipTagSummaryRespVO resp = service.assemble(CLIP_NO, aligned(7),
                groups(group("tag_a", "标签A", "STRING", "v1", "RULE")),
                segments(clip("tag_a", "v1", "RULE", null, null)));

        assertSegment(resp.getGroups().get(0).getSegments().get(0), 1, 7);
    }

    @Test
    void shouldClampOutwardFrameNosWhenBoundsBeyondAlignedFrames() {
        ClipTagSummaryRespVO resp = service.assemble(CLIP_NO, aligned(5),
                groups(group("tag_a", "标签A", "STRING", "v1", "RULE")),
                segments(clip("tag_a", "v1", "RULE", ts(1) - 1, ts(5) + 1)));

        assertSegment(resp.getGroups().get(0).getSegments().get(0), 1, 5);
    }

    // ==================== §5.3 层级拆分（取消跨层合并） ====================

    @Test
    void shouldSplitOverlappingClipAndFrameLevels() {
        ClipTagSummaryRespVO resp = service.assemble(CLIP_NO, aligned(5),
                groups(group("tag_a", "标签A", "STRING", "v1", "RULE")),
                segments(frame("tag_a", "v1", "RULE", ts(1), ts(3), 3),
                        clip("tag_a", "v1", "RULE", ts(2), ts(4)),
                        universe(1, 2, 3, 4, 5)));

        // 同一分组两层数据拆成两个 group：CLIP 在前、FRAME 在后，各自保留自己的段（不再合并）
        List<TagGroupVO> groupList = resp.getGroups();
        assertEquals(2, groupList.size());
        assertEquals("CLIP", groupList.get(0).getLevel());
        assertSegment(groupList.get(0).getSegments().get(0), 2, 4);
        assertEquals("FRAME", groupList.get(1).getLevel());
        assertSegment(groupList.get(1).getSegments().get(0), 1, 3);
    }

    @Test
    void shouldNotMergeFrameAdjacentLevels() {
        ClipTagSummaryRespVO resp = service.assemble(CLIP_NO, aligned(5),
                groups(group("tag_a", "标签A", "STRING", "v1", "RULE")),
                segments(frame("tag_a", "v1", "RULE", ts(1), ts(2), 2),
                        clip("tag_a", "v1", "RULE", ts(3), ts(4)),
                        universe(1, 2, 3, 4, 5)));

        List<TagGroupVO> groupList = resp.getGroups();
        assertEquals(2, groupList.size(), "跨层帧相邻也不再合并，拆成两个 group");
        assertEquals("CLIP", groupList.get(0).getLevel());
        assertSegment(groupList.get(0).getSegments().get(0), 3, 4);
        assertEquals("FRAME", groupList.get(1).getLevel());
        assertSegment(groupList.get(1).getSegments().get(0), 1, 2);
    }

    @Test
    void shouldSplitLevelsSeparatedByOneFrame() {
        ClipTagSummaryRespVO resp = service.assemble(CLIP_NO, aligned(5),
                groups(group("tag_a", "标签A", "STRING", "v1", "RULE")),
                segments(frame("tag_a", "v1", "RULE", ts(1), ts(2), 2),
                        clip("tag_a", "v1", "RULE", ts(4), ts(5)),
                        universe(1, 2, 3, 4, 5)));

        List<TagGroupVO> groupList = resp.getGroups();
        assertEquals(2, groupList.size());
        assertEquals("CLIP", groupList.get(0).getLevel());
        assertSegment(groupList.get(0).getSegments().get(0), 4, 5);
        assertEquals("FRAME", groupList.get(1).getLevel());
        assertSegment(groupList.get(1).getSegments().get(0), 1, 2);
    }

    // ==================== ③ 行 ts 单位归一化（毫秒写入方兼容） ====================

    @Test
    void shouldNormalizeMillisecondClipLevelRangeToNanos() {
        // 回归：数采人工链路往 infra_tag_result 写毫秒 start_time/end_time，不归一化时毫秒值
        // 在纳秒对齐帧里二分永远落在头部，CLIP 段首尾帧号全部塌缩成帧 1（线上 clip_E2507_2808 现象）
        ClipTagSummaryRespVO resp = service.assemble(CLIP_NO, aligned(5),
                groups(group("tag_a", "标签A", "STRING", "v1", "RULE")),
                segments(clip("tag_a", "v1", "RULE", ms(ts(1)), ms(ts(5))),
                        universe(1, 2, 3, 4, 5)));

        assertSegment(resp.getGroups().get(0).getSegments().get(0), 1, 5);
    }

    @Test
    void shouldNormalizeMillisecondFrameLevelBoundariesAndUniverse() {
        // 帧级段与 UNIVERSE 行的 frame_ts 同为毫秒写入时同样要归一化：否则精确匹配失败丢段、
        // 空洞计算把所有帧误判为空洞
        ClipTagSummaryRespVO resp = service.assemble(CLIP_NO, aligned(5),
                groups(group("tag_a", "标签A", "STRING", "v1", "RULE")),
                segments(frame("tag_a", "v1", "RULE", ms(ts(1)), ms(ts(5)), 5),
                        universeTs(ms(ts(1)), ms(ts(2)), ms(ts(3)), ms(ts(4)), ms(ts(5)))));

        assertEquals(1, resp.getGroups().get(0).getSegments().size());
        assertSegment(resp.getGroups().get(0).getSegments().get(0), 1, 5);
    }

    // ==================== 需求 2：数值型折叠为一组 ====================

    @Test
    void shouldCollapseValuelessGroupsAndNullTagValue() {
        ClipTagSummaryRespVO resp = service.assemble(CLIP_NO, aligned(5),
                groups(group("tag_num", "数值标签", "NUMBER", "1.0", "RULE"),
                        group("tag_num", "数值标签", "NUMBER", "2.0", "RULE"),
                        group("tag_bool", "布尔标签", "BOOL", "true", "RULE"),
                        group("tag_json", "JSON标签", "JSON", "{\"a\":1}", "RULE"),
                        group("tag_str", "字符串标签", "STRING", "v1", "RULE")),
                segments(frame("tag_num", null, "RULE", ts(1), ts(2), 2),
                        frame("tag_bool", null, "RULE", ts(3), ts(3), 1),
                        frame("tag_json", null, "RULE", ts(4), ts(4), 1),
                        frame("tag_str", "v1", "RULE", ts(5), ts(5), 1),
                        universe(1, 2, 3, 4, 5)));

        List<TagGroupVO> groupList = resp.getGroups();
        assertEquals(4, groupList.size(), "NUMBER 的两个值行必须折叠为一组");
        TagGroupVO numeric = byCode(groupList, "tag_num");
        assertNull(numeric.getTagValue(), "数值型不展示值");
        assertEquals("数值标签", numeric.getTagName());
        assertEquals("NUMBER", numeric.getValueType());
        assertEquals(1, numeric.getSegments().size());
        assertNull(byCode(groupList, "tag_bool").getTagValue());
        assertNull(byCode(groupList, "tag_json").getTagValue());
        assertEquals("v1", byCode(groupList, "tag_str").getTagValue());
    }

    // ==================== §4.1 统计表为权威 ====================

    @Test
    void shouldKeepGroupWithEmptySegmentsWhenStatTableHasNoDetail() {
        ClipTagSummaryRespVO resp = service.assemble(CLIP_NO, aligned(5),
                groups(group("tag_a", "标签A", "STRING", "v1", "RULE")),
                segments(universe(1, 2, 3, 4, 5)));

        assertEquals(1, resp.getGroups().size());
        assertTrue(resp.getGroups().get(0).getSegments().isEmpty(), "统计表有、明细无段：分组仍展示，segments 为空数组");
        assertNull(resp.getGroups().get(0).getLevel(), "统计表有、明细无段：层级未知置 null");
    }

    @Test
    void shouldDropSegmentWhenStatTableHasNoMatchingGroup() {
        ClipTagSummaryRespVO resp = service.assemble(CLIP_NO, aligned(5),
                groups(group("tag_a", "标签A", "STRING", "v1", "RULE")),
                segments(frame("tag_a", "v1", "RULE", ts(1), ts(2), 2),
                        frame("tag_unknown", "v9", "RULE", ts(3), ts(4), 2),
                        clip("tag_unknown", "v9", "MANUAL", ts(1), ts(5)),
                        universe(1, 2, 3, 4, 5)));

        assertEquals(1, resp.getGroups().size(), "明细有、统计表无 → 丢弃，不进响应");
        assertEquals("tag_a", resp.getGroups().get(0).getTagCode());
        assertEquals(1, resp.getGroups().get(0).getSegments().size());
    }

    @Test
    void shouldKeepGroupOrderFromStatTable() {
        ClipTagSummaryRespVO resp = service.assemble(CLIP_NO, aligned(5),
                groups(group("tag_b", "B", "STRING", "v1", "RULE"),
                        group("tag_a", "A", "STRING", "v2", "RULE"),
                        group("tag_a", "A", "STRING", "v1", "MANUAL")),
                segments(universe(1, 2, 3, 4, 5)));

        // 行序沿用②的 ORDER BY（tag_code、tag_value、result_source），不由 Java 重排
        assertEquals(List.of("tag_b", "tag_a", "tag_a"),
                resp.getGroups().stream().map(TagGroupVO::getTagCode).toList());
        assertEquals(List.of("v2", "v1"),
                resp.getGroups().subList(1, 3).stream().map(TagGroupVO::getTagValue).toList());
    }

    // ==================== §7 截断 ====================

    @Test
    void shouldTruncateWhenGroupSegmentsExceedPerGroupLimit() {
        int segmentCount = 301;
        List<TagSegmentRow> segmentRows = new ArrayList<>(oddUniverse(segmentCount));
        segmentRows.addAll(isolatedFrameSegments("tag_a", "v1", "RULE", segmentCount));

        ClipTagSummaryRespVO resp = service.assemble(CLIP_NO, aligned(700),
                groups(group("tag_a", "标签A", "STRING", "v1", "RULE")), segmentRows);

        TagGroupVO group = resp.getGroups().get(0);
        assertEquals(300, group.getSegments().size(), "每分组 300 段上限");
        assertTrue(resp.getTruncated());
        assertEquals(1, group.getSegments().get(0).getFirstFrameNo(), "按 firstFrameNo 升序保留前 N");
    }

    @Test
    void shouldTruncateWhenTotalSegmentsExceedClipLimit() {
        int groupCount = 20;
        int segmentCount = 301;
        List<TagGroupRow> groupRows = new ArrayList<>();
        List<TagSegmentRow> segmentRows = new ArrayList<>(oddUniverse(segmentCount));
        for (int i = 0; i < groupCount; i++) {
            String tagCode = "tag_" + i;
            groupRows.add(group(tagCode, "标签" + i, "STRING", "v1", "RULE"));
            segmentRows.addAll(isolatedFrameSegments(tagCode, "v1", "RULE", segmentCount));
        }

        ClipTagSummaryRespVO resp = service.assemble(CLIP_NO, aligned(700), groupRows, segmentRows);

        int total = resp.getGroups().stream().mapToInt(g -> g.getSegments().size()).sum();
        assertEquals(5000, total, "单 clip 总计 5000 段上限");
        assertTrue(resp.getTruncated());
        assertEquals(groupCount, resp.getGroups().size(), "超预算的分组仍展示，segments 为空");
    }

    @Test
    void shouldNotTruncateWhenWithinLimits() {
        ClipTagSummaryRespVO resp = service.assemble(CLIP_NO, aligned(5),
                groups(group("tag_a", "标签A", "STRING", "v1", "RULE")),
                segments(frame("tag_a", "v1", "RULE", ts(1), ts(5), 5), universe(1, 2, 3, 4, 5)));

        assertFalse(resp.getTruncated());
    }

    // ==================== 目录路径 ====================

    @Test
    void shouldFillTagPathAndCategoryNamePathFromResolver() {
        when(tagCategoryPathResolver.resolve(any())).thenReturn(Map.of("tag_a",
                new TagCategoryPathResolver.TagPath("cate_ego.cate_ego_basic_status.tag_a", "自车.自车状态")));

        ClipTagSummaryRespVO resp = service.assemble(CLIP_NO, aligned(5),
                groups(group("tag_a", "标签A", "STRING", "v1", "RULE")),
                segments(universe(1, 2, 3, 4, 5)));

        TagGroupVO group = resp.getGroups().get(0);
        assertEquals("cate_ego.cate_ego_basic_status.tag_a", group.getTagPath());
        assertEquals("自车.自车状态", group.getCategoryNamePath());
    }

    // ==================== 标签命中帧明细：CLIP 级切段 / FRAME 级命中帧 ====================

    @Test
    void shouldSliceContinuousAlignedFramesForClipLevel() {
        stubClipExists();
        when(clipFrameRepository.selectByClipNo(CLIP_NO)).thenReturn(clipFrame(frameIdsJson(1, 2, 3, 4, 5)));
        when(tagSegmentRepository.selectTagClipIntervals(eq(CLIP_NO), eq("tag_a"), eq("v1"), eq("RULE"), anyList()))
                .thenReturn(List.of(clip("tag_a", "v1", "RULE", ts(1), ts(5))));

        ClipTagFramesRespVO resp = service.getTagFrames(CLIP_NO, "CLIP", "tag_a", "v1", "RULE", 2, 4);

        assertEquals(CLIP_NO, resp.getClipNo());
        assertEquals("CLIP", resp.getLevel());
        assertEquals(2, resp.getFirstFrameNo());
        assertEquals(4, resp.getLastFrameNo());
        assertEquals(3, resp.getFrameCount());
        assertEquals(List.of(2, 3, 4), resp.getFrames().stream().map(TagFrameVO::getFrameNo).toList());
        assertEquals(String.valueOf(ts(2)), resp.getFrames().get(0).getFrameTs(), "ts 恒取对齐帧的纳秒原值");
        verify(tagSegmentRepository).selectTagClipIntervals(eq(CLIP_NO), eq("tag_a"), eq("v1"), eq("RULE"), anyList());
    }

    @Test
    void shouldIntersectRequestedRangeWithActualClipInterval() {
        stubClipExists();
        when(clipFrameRepository.selectByClipNo(CLIP_NO)).thenReturn(clipFrame(frameIdsJson(1, 2, 3, 4, 5)));
        // 标签实际只覆盖帧 3..5：请求 2..4 只能拿到 3、4
        when(tagSegmentRepository.selectTagClipIntervals(eq(CLIP_NO), eq("tag_a"), eq("v1"), eq("RULE"), anyList()))
                .thenReturn(List.of(clip("tag_a", "v1", "RULE", ts(3), ts(5))));

        ClipTagFramesRespVO partial = service.getTagFrames(CLIP_NO, "CLIP", "tag_a", "v1", "RULE", 2, 4);
        assertEquals(List.of(3, 4), partial.getFrames().stream().map(TagFrameVO::getFrameNo).toList(),
                "请求段部分越界时只返回与标签实际区间的交集");

        ClipTagFramesRespVO noOverlap = service.getTagFrames(CLIP_NO, "CLIP", "tag_a", "v1", "RULE", 1, 2);
        assertEquals(0, noOverlap.getFrameCount(), "请求段与标签实际区间无交集时返回空，不返回对齐帧切片");
        assertTrue(noOverlap.getFrames().isEmpty());
    }

    @Test
    void shouldExcludeGapFramesBetweenClipIntervals() {
        stubClipExists();
        when(clipFrameRepository.selectByClipNo(CLIP_NO)).thenReturn(clipFrame(frameIdsJson(1, 2, 3, 4, 5, 6, 7)));
        // 两个不相邻区间 [2,3] 与 [5,6]：帧 4 是标签未覆盖的空洞，不得返回
        when(tagSegmentRepository.selectTagClipIntervals(eq(CLIP_NO), eq("tag_a"), eq("v1"), eq("RULE"), anyList()))
                .thenReturn(List.of(clip("tag_a", "v1", "RULE", ts(2), ts(3)),
                        clip("tag_a", "v1", "RULE", ts(5), ts(6))));

        ClipTagFramesRespVO resp = service.getTagFrames(CLIP_NO, "CLIP", "tag_a", "v1", "RULE", 1, 7);

        assertEquals(List.of(2, 3, 5, 6), resp.getFrames().stream().map(TagFrameVO::getFrameNo).toList());
    }

    @Test
    void shouldNormalizeMillisecondClipIntervalBounds() {
        stubClipExists();
        when(clipFrameRepository.selectByClipNo(CLIP_NO)).thenReturn(clipFrame(frameIdsJson(1, 2, 3, 4, 5)));
        // 数采人工链路写毫秒：不归一化会把区间塌缩到帧 1，求交后误返回空
        when(tagSegmentRepository.selectTagClipIntervals(eq(CLIP_NO), eq("tag_a"), eq("v1"), eq("RULE"), anyList()))
                .thenReturn(List.of(clip("tag_a", "v1", "RULE", ms(ts(2)), ms(ts(4)))));

        ClipTagFramesRespVO resp = service.getTagFrames(CLIP_NO, "CLIP", "tag_a", "v1", "RULE", 1, 5);

        assertEquals(List.of(2, 3, 4), resp.getFrames().stream().map(TagFrameVO::getFrameNo).toList());
    }

    @Test
    void shouldTreatNullClipIntervalBoundsAsWholeClip() {
        stubClipExists();
        when(clipFrameRepository.selectByClipNo(CLIP_NO)).thenReturn(clipFrame(frameIdsJson(1, 2, 3, 4)));
        when(tagSegmentRepository.selectTagClipIntervals(eq(CLIP_NO), eq("tag_a"), eq("v1"), eq("RULE"), anyList()))
                .thenReturn(List.of(clip("tag_a", "v1", "RULE", null, null)));

        ClipTagFramesRespVO resp = service.getTagFrames(CLIP_NO, "CLIP", "tag_a", "v1", "RULE", 2, 3);

        assertEquals(List.of(2, 3), resp.getFrames().stream().map(TagFrameVO::getFrameNo).toList(),
                "区间边界为 null 视为覆盖整个 clip，与汇总接口口径一致");
    }

    @Test
    void shouldReturnEmptyFramesWhenClipTagHasNoClipIntervals() {
        stubClipExists();
        when(clipFrameRepository.selectByClipNo(CLIP_NO)).thenReturn(clipFrame(frameIdsJson(1, 2, 3)));
        // 不存在的 tagCode / 统计表有分组但明细无区间：返回空，不返回对齐帧切片
        when(tagSegmentRepository.selectTagClipIntervals(eq(CLIP_NO), eq("tag_missing"), isNull(), eq("RULE"), anyList()))
                .thenReturn(List.of());

        ClipTagFramesRespVO resp = service.getTagFrames(CLIP_NO, "CLIP", "tag_missing", null, "RULE", 1, 3);

        assertEquals(0, resp.getFrameCount());
        assertTrue(resp.getFrames().isEmpty());
    }

    @Test
    void shouldNormalizeFilterAndDeduplicateFrameLevelHits() {
        stubClipExists();
        when(clipFrameRepository.selectByClipNo(CLIP_NO)).thenReturn(clipFrame(frameIdsJson(1, 2, 3, 4, 5)));
        // 毫秒写入 2/3（需归一化）、重复的 2（去重）、纳秒 5 与 1（越段过滤）、ts(9) 不在 A（漂移丢弃）
        when(tagSegmentRepository.selectTagFrames(eq(CLIP_NO), eq("tag_a"), eq("v1"), eq("RULE"), anyList()))
                .thenReturn(List.of(ms(ts(2)), ms(ts(3)), ms(ts(2)), ts(5), ts(1), ts(9)));

        ClipTagFramesRespVO resp = service.getTagFrames(CLIP_NO, "FRAME", "tag_a", "v1", "RULE", 2, 4);

        assertEquals(2, resp.getFrameCount());
        assertEquals(List.of(2, 3), resp.getFrames().stream().map(TagFrameVO::getFrameNo).toList());
        assertEquals(String.valueOf(ts(2)), resp.getFrames().get(0).getFrameTs(), "毫秒值归一化后应命中对齐帧 ts");
        verify(tagSegmentRepository, never()).selectTagClipIntervals(eq(CLIP_NO), eq("tag_a"), eq("v1"), eq("RULE"), anyList());
    }

    @Test
    void shouldClampLastFrameNoWhenBeyondAlignedFrames() {
        stubClipExists();
        when(clipFrameRepository.selectByClipNo(CLIP_NO)).thenReturn(clipFrame(frameIdsJson(1, 2, 3)));
        when(tagSegmentRepository.selectTagClipIntervals(eq(CLIP_NO), eq("tag_a"), eq("v1"), eq("RULE"), anyList()))
                .thenReturn(List.of(clip("tag_a", "v1", "RULE", ts(1), ts(3))));

        ClipTagFramesRespVO resp = service.getTagFrames(CLIP_NO, "CLIP", "tag_a", "v1", "RULE", 2, 10);

        assertEquals(10, resp.getLastFrameNo(), "回显入参");
        assertEquals(2, resp.getFrameCount(), "尾帧号夹紧到 N");
        assertEquals(List.of(2, 3), resp.getFrames().stream().map(TagFrameVO::getFrameNo).toList());
    }

    @Test
    void shouldReturnEmptyFramesWhenNoAlignedFrames() {
        stubClipExists();
        when(clipFrameRepository.selectByClipNo(CLIP_NO)).thenReturn(null);

        ClipTagFramesRespVO resp = service.getTagFrames(CLIP_NO, "FRAME", "tag_a", "v1", "RULE", 1, 2);

        assertEquals(0, resp.getFrameCount());
        assertTrue(resp.getFrames().isEmpty());
        verifyNoInteractions(tagSegmentRepository);
    }

    @Test
    void shouldReturnEmptyFramesWhenRangeStartsBeyondAlignedFrames() {
        stubClipExists();
        when(clipFrameRepository.selectByClipNo(CLIP_NO)).thenReturn(clipFrame(frameIdsJson(1, 2)));

        ClipTagFramesRespVO resp = service.getTagFrames(CLIP_NO, "CLIP", "tag_a", null, "RULE", 5, 9);

        assertEquals(0, resp.getFrameCount());
        assertTrue(resp.getFrames().isEmpty());
        assertEquals(5, resp.getFirstFrameNo());
        assertEquals(9, resp.getLastFrameNo());
    }

    @Test
    void shouldRejectInvalidFrameQueryParams() {
        stubClipExists();

        assertEquals(30009, assertThrows(ServiceException.class,
                () -> service.getTagFrames(CLIP_NO, "UNKNOWN", "tag_a", "v1", "RULE", 1, 2)).getCode());
        assertEquals(30009, assertThrows(ServiceException.class,
                () -> service.getTagFrames(CLIP_NO, "FRAME", "tag_a", "v1", "RULE", 0, 2)).getCode());
        assertEquals(30009, assertThrows(ServiceException.class,
                () -> service.getTagFrames(CLIP_NO, "FRAME", "tag_a", "v1", "RULE", 3, 2)).getCode());
        verifyNoInteractions(clipFrameRepository, tagSegmentRepository);
    }

    // ==================== 编排约束 ====================

    @Test
    void shouldThrowClipNotFoundWhenClipMissing() {
        when(clipRepository.selectClipByClipNo(CLIP_NO)).thenReturn(null);

        ServiceException ex = assertThrows(ServiceException.class, () -> service.getTagSummary(CLIP_NO));
        assertEquals(404, ex.getCode());
        verifyNoInteractions(clipFrameRepository, queryExecutor, tagStatRepository, tagSegmentRepository);
    }

    @Test
    void shouldReturnEmptySummaryWithoutQueryingWarehouseWhenNoAlignedFrames() {
        stubClipExists();
        when(clipFrameRepository.selectByClipNo(CLIP_NO)).thenReturn(null);

        ClipTagSummaryRespVO resp = service.getTagSummary(CLIP_NO);

        assertEquals(CLIP_NO, resp.getClipNo());
        assertEquals(0, resp.getFrameCount());
        assertTrue(resp.getGroups().isEmpty());
        assertFalse(resp.getTruncated());
        // dm_clip_frame 缺行不抛错，也不该白跑两次数仓查询（守卫都不必进入）
        verifyNoInteractions(queryExecutor, tagStatRepository, tagSegmentRepository);
    }

    @Test
    void shouldReturnEmptySummaryWhenFrameIdsBlankOrUnparsable() {
        stubClipExists();
        when(clipFrameRepository.selectByClipNo(CLIP_NO)).thenReturn(clipFrame("[]"));
        assertEquals(0, service.getTagSummary(CLIP_NO).getFrameCount());

        when(clipFrameRepository.selectByClipNo(CLIP_NO)).thenReturn(clipFrame("not-a-json"));
        assertEquals(0, service.getTagSummary(CLIP_NO).getFrameCount());
        verifyNoInteractions(queryExecutor, tagStatRepository, tagSegmentRepository);
    }

    @Test
    void shouldParseSortAndDistinctFrameIds() {
        stubClipExists();
        // 乱序 + 重复 + 非数值元素 + 空串：排序去重后 N=3，帧号从 1 开始
        when(clipFrameRepository.selectByClipNo(CLIP_NO))
                .thenReturn(clipFrame("[\"" + ts(3) + "\",\"" + ts(1) + "\",\"" + ts(3) + "\",\"" + ts(2) + "\",\"oops\",\"\"]"));
        when(tagStatRepository.selectTagGroupsByClipNo(CLIP_NO, List.of(), List.of()))
                .thenReturn(groups(group("tag_a", "标签A", "STRING", "v1", "RULE")));
        when(tagSegmentRepository.selectTagSegments(eq(CLIP_NO), any(), any(), anyList()))
                .thenReturn(segments(frame("tag_a", "v1", "RULE", ts(1), ts(3), 3),
                        universeTs(ts(1), ts(2), ts(3))));

        ClipTagSummaryRespVO resp = service.getTagSummary(CLIP_NO);

        assertEquals(3, resp.getFrameCount(), "重复 ts 必须去重，非数值/空元素必须跳过（不得留下值为 0 的幽灵帧）");
        assertSegment(resp.getGroups().get(0).getSegments().get(0), 1, 3);
    }

    @Test
    void shouldPushDownValuelessTagCodesToSegmentQuery() {
        stubClipExists();
        when(clipFrameRepository.selectByClipNo(CLIP_NO)).thenReturn(clipFrame("[\"1000\",\"2000\"]"));
        when(tagStatRepository.selectTagGroupsByClipNo(CLIP_NO, List.of(), List.of())).thenReturn(groups(
                group("tag_num", "数值", "NUMBER", "1.0", "RULE"),
                group("tag_num", "数值", "NUMBER", "2.0", "RULE"),
                group("tag_str", "字符串", "STRING", "v1", "RULE")));
        when(tagSegmentRepository.selectTagSegments(eq(CLIP_NO), any(), any(), anyList())).thenReturn(segments());

        service.getTagSummary(CLIP_NO);

        @SuppressWarnings("unchecked")
        ArgumentCaptor<Collection<String>> captor = ArgumentCaptor.forClass(Collection.class);
        verify(tagSegmentRepository).selectTagSegments(eq(CLIP_NO), captor.capture(), eq(List.of()), anyList());
        assertEquals(List.of("tag_num"), List.copyOf(captor.getValue()),
                "②的 value_type 派生的 valueless 清单必须下推给③，两端才同口径");
    }

    @Test
    void shouldThrowSourceErrorCodeAndNeverDegradeOnGuardedFailure() {
        stubClipExists();
        when(clipFrameRepository.selectByClipNo(CLIP_NO)).thenReturn(clipFrame("[\"1000\",\"2000\"]"));
        when(tagStatRepository.selectTagGroupsByClipNo(CLIP_NO, List.of(), List.of())).thenReturn(groups());

        // ② 熔断打开 → 10006，且不得发起任何数仓查询（不做查库降级、不返回半成品数据）
        doReturn(GuardedResult.circuitOpen(SOURCE)).when(queryExecutor).executeGuarded(anyString(), any());
        assertEquals(10006, assertThrows(ServiceException.class, () -> service.getTagSummary(CLIP_NO)).getCode());
        verifyNoInteractions(tagStatRepository, tagSegmentRepository);

        // ② 成功、③ 超时 → 10003（守卫失败即终止，③的 supplier 不执行；首个 ok 步为日期窗口查询）
        doAnswer(invocation -> GuardedResult.ok(((Supplier<?>) invocation.getArgument(1)).get()))
                .doAnswer(invocation -> GuardedResult.ok(((Supplier<?>) invocation.getArgument(1)).get()))
                .doReturn(GuardedResult.timeout(SOURCE))
                .when(queryExecutor).executeGuarded(anyString(), any());
        assertEquals(10003, assertThrows(ServiceException.class, () -> service.getTagSummary(CLIP_NO)).getCode());
        verifyNoInteractions(tagSegmentRepository);

        // ③ 查询异常 → 10005（前两个 ok 步为日期窗口与②分组查询）
        doAnswer(invocation -> GuardedResult.ok(((Supplier<?>) invocation.getArgument(1)).get()))
                .doAnswer(invocation -> GuardedResult.ok(((Supplier<?>) invocation.getArgument(1)).get()))
                .doReturn(GuardedResult.error(SOURCE))
                .when(queryExecutor).executeGuarded(anyString(), any());
        assertEquals(10005, assertThrows(ServiceException.class, () -> service.getTagSummary(CLIP_NO)).getCode());
        verifyNoInteractions(tagSegmentRepository);
    }

    @Test
    void shouldQueryWarehouseTwiceAndAssembleThroughPublicEntry() {
        stubClipExists();
        when(clipFrameRepository.selectByClipNo(CLIP_NO))
                .thenReturn(clipFrame("[\"" + ts(1) + "\",\"" + ts(2) + "\",\"" + ts(3) + "\"]"));
        when(tagStatRepository.selectTagGroupsByClipNo(CLIP_NO, List.of(), List.of()))
                .thenReturn(groups(group("tag_a", "标签A", "STRING", "v1", "RULE")));
        when(tagSegmentRepository.selectTagSegments(eq(CLIP_NO), any(), any(), anyList()))
                .thenReturn(segments(frame("tag_a", "v1", "RULE", ts(1), ts(3), 2),
                        universeTs(ts(1), ts(3))));

        ClipTagSummaryRespVO resp = service.getTagSummary(CLIP_NO);

        assertEquals(CLIP_NO, resp.getClipNo());
        assertEquals(3, resp.getFrameCount());
        // 空洞帧 2 把 U-段 [1,3] 切成 [1,1] 与 [3,3]
        List<TagSegmentVO> segmentList = resp.getGroups().get(0).getSegments();
        assertEquals(2, segmentList.size());
        assertSegment(segmentList.get(0), 1, 1);
        assertSegment(segmentList.get(1), 3, 3);
        verify(tagStatRepository).selectTagGroupsByClipNo(CLIP_NO, List.of(), List.of());
        verify(tagSegmentRepository).selectTagSegments(eq(CLIP_NO), any(), any(), anyList());
    }

    @Test
    void shouldPushDownExcludedTagCodesAndDropTheirSegments() {
        stubClipExists();
        when(clipFrameRepository.selectByClipNo(CLIP_NO))
                .thenReturn(clipFrame("[\"" + ts(1) + "\",\"" + ts(2) + "\"]"));
        List<String> excluded = List.of("tag_clip_metric_score");
        when(tagStatCategoryTagRegistry.excludedTagCodes()).thenReturn(excluded);
        when(tagStatRepository.selectTagGroupsByClipNo(CLIP_NO, List.of(), excluded))
                .thenReturn(groups(group("tag_a", "标签A", "STRING", "v1", "RULE")));
        when(tagSegmentRepository.selectTagSegments(eq(CLIP_NO), any(), any(), anyList())).thenReturn(segments(
                frame("tag_a", "v1", "RULE", ts(1), ts(2), 2),
                frame("tag_clip_metric_score", "90", "RULE", ts(1), ts(1), 1),
                universeTs(ts(1), ts(2))));

        ClipTagSummaryRespVO resp = service.getTagSummary(CLIP_NO);

        verify(tagStatRepository).selectTagGroupsByClipNo(CLIP_NO, List.of(), excluded);
        assertEquals(List.of("tag_a"), resp.getGroups().stream().map(TagGroupVO::getTagCode).toList(),
                "排除目录下的标签不参与汇总统计");
        assertSegment(resp.getGroups().get(0).getSegments().get(0), 1, 2);
    }

    // ==================== 质量标签汇总（GET /clips/tagSummary/quality/byNo） ====================

    @Test
    void shouldAssembleQualitySummaryWithOnlyQualityTagSegments() {
        stubClipExists();
        when(clipFrameRepository.selectByClipNo(CLIP_NO))
                .thenReturn(clipFrame("[\"" + ts(1) + "\",\"" + ts(2) + "\"]"));
        List<String> qualityTagCodes = List.of("tag_clip_metric_score");
        when(tagStatCategoryTagRegistry.qualityTagCodes()).thenReturn(qualityTagCodes);
        // ②数仓统计表对 NUMBER 不落 tag_value（恒 null），分组值靠③明细段回填
        when(tagStatRepository.selectTagGroupsByClipNo(CLIP_NO, qualityTagCodes, List.of()))
                .thenReturn(groups(group("tag_clip_metric_score", "质量分", "NUMBER", null, "RULE")));
        when(tagSegmentRepository.selectTagSegments(eq(CLIP_NO), any(), any(), anyList())).thenReturn(segments(
                frame("tag_clip_metric_score", "90", "RULE", ts(1), ts(2), 2),
                universeTs(ts(1), ts(2))));

        ClipTagSummaryRespVO resp = service.getQualityTagSummary(CLIP_NO);

        verify(tagStatRepository).selectTagGroupsByClipNo(CLIP_NO, qualityTagCodes, List.of());
        assertEquals(List.of("tag_clip_metric_score"),
                resp.getGroups().stream().map(TagGroupVO::getTagCode).toList(),
                "质量标签汇总只展示质量目录下的标签");
        assertEquals("90", resp.getGroups().get(0).getTagValue(), "②统计表 NUMBER 值为 null，必须从③明细段回填");
        assertSegment(resp.getGroups().get(0).getSegments().get(0), 1, 2);
        @SuppressWarnings("unchecked")
        ArgumentCaptor<Collection<String>> valuelessCaptor = ArgumentCaptor.forClass(Collection.class);
        @SuppressWarnings("unchecked")
        ArgumentCaptor<Collection<String>> includedCaptor = ArgumentCaptor.forClass(Collection.class);
        verify(tagSegmentRepository).selectTagSegments(eq(CLIP_NO), valuelessCaptor.capture(), includedCaptor.capture(), anyList());
        assertTrue(valuelessCaptor.getValue().isEmpty(), "质量链路不抹值，valueless 清单必须以空集下推（SQL 退化为原样 tag_value）");
        assertEquals(qualityTagCodes, List.copyOf(includedCaptor.getValue()),
                "质量标签清单必须下推给③，只返回质量标签的段（UNIVERSE 全集除外）");
    }

    @Test
    void shouldKeepValuelessValuesUnfoldedWhenFoldDisabled() {
        ClipTagSummaryRespVO resp = service.assemble(CLIP_NO, aligned(5),
                groups(group("tag_num", "数值标签", "NUMBER", "1.0", "RULE"),
                        group("tag_num", "数值标签", "NUMBER", "2.0", "RULE"),
                        group("tag_bool", "布尔标签", "BOOL", "true", "RULE"),
                        group("tag_json", "JSON标签", "JSON", "{\"a\":1}", "RULE")),
                segments(frame("tag_num", "1.0", "RULE", ts(1), ts(2), 2),
                        frame("tag_num", "2.0", "RULE", ts(3), ts(3), 1),
                        frame("tag_bool", "true", "RULE", ts(4), ts(4), 1),
                        frame("tag_json", "{\"a\":1}", "RULE", ts(5), ts(5), 1),
                        universe(1, 2, 3, 4, 5)),
                false);

        List<TagGroupVO> groupList = resp.getGroups();
        assertEquals(4, groupList.size(), "不折叠时 NUMBER 同 code 不同值各自成组");
        assertEquals(List.of("1.0", "2.0"), groupList.stream()
                        .filter(g -> "tag_num".equals(g.getTagCode())).map(TagGroupVO::getTagValue).toList(),
                "NUMBER 值原样保留且按值序成组");
        assertEquals("true", byCode(groupList, "tag_bool").getTagValue());
        assertEquals("{\"a\":1}", byCode(groupList, "tag_json").getTagValue());
        assertSegment(groupList.get(0).getSegments().get(0), 1, 2);
        assertSegment(groupList.get(1).getSegments().get(0), 3, 3);
        assertSegment(byCode(groupList, "tag_bool").getSegments().get(0), 4, 4);
        assertSegment(byCode(groupList, "tag_json").getSegments().get(0), 5, 5);
    }

    @Test
    void shouldKeepBoolAndJsonValuesInQualitySummary() {
        stubClipExists();
        when(clipFrameRepository.selectByClipNo(CLIP_NO))
                .thenReturn(clipFrame("[\"" + ts(1) + "\",\"" + ts(2) + "\"]"));
        List<String> qualityTagCodes = List.of("tag_clip_bool", "tag_clip_json");
        when(tagStatCategoryTagRegistry.qualityTagCodes()).thenReturn(qualityTagCodes);
        // ②数仓统计表对 BOOL/JSON 同样不落 tag_value（恒 null）
        when(tagStatRepository.selectTagGroupsByClipNo(CLIP_NO, qualityTagCodes, List.of()))
                .thenReturn(groups(group("tag_clip_bool", "布尔质量标签", "BOOL", null, "RULE"),
                        group("tag_clip_json", "JSON质量标签", "JSON", null, "RULE")));
        when(tagSegmentRepository.selectTagSegments(eq(CLIP_NO), any(), any(), anyList())).thenReturn(segments(
                clip("tag_clip_bool", "true", "RULE", ts(1), ts(2)),
                clip("tag_clip_json", "{\"a\":1}", "RULE", ts(1), ts(2)),
                universeTs(ts(1), ts(2))));

        ClipTagSummaryRespVO resp = service.getQualityTagSummary(CLIP_NO);

        assertEquals(2, resp.getGroups().size());
        assertEquals("true", byCode(resp.getGroups(), "tag_clip_bool").getTagValue(), "BOOL 值从③明细回填展示");
        assertEquals("{\"a\":1}", byCode(resp.getGroups(), "tag_clip_json").getTagValue(), "JSON 值从③明细回填展示");
        @SuppressWarnings("unchecked")
        ArgumentCaptor<Collection<String>> valuelessCaptor = ArgumentCaptor.forClass(Collection.class);
        @SuppressWarnings("unchecked")
        ArgumentCaptor<Collection<String>> includedCaptor = ArgumentCaptor.forClass(Collection.class);
        verify(tagSegmentRepository).selectTagSegments(eq(CLIP_NO), valuelessCaptor.capture(), includedCaptor.capture(), anyList());
        assertTrue(valuelessCaptor.getValue().isEmpty(), "BOOL/JSON 也不抹值，下推清单必须为空");
        assertEquals(qualityTagCodes, List.copyOf(includedCaptor.getValue()), "质量标签清单必须下推给③");
    }

    @Test
    void shouldBackfillQualityGroupValuesPerResultSource() {
        stubClipExists();
        when(clipFrameRepository.selectByClipNo(CLIP_NO))
                .thenReturn(clipFrame("[\"" + ts(1) + "\",\"" + ts(2) + "\"]"));
        List<String> qualityTagCodes = List.of("tag_clip_metric_score");
        when(tagStatCategoryTagRegistry.qualityTagCodes()).thenReturn(qualityTagCodes);
        when(tagStatRepository.selectTagGroupsByClipNo(CLIP_NO, qualityTagCodes, List.of()))
                .thenReturn(groups(group("tag_clip_metric_score", "质量分", "NUMBER", null, "MANUAL"),
                        group("tag_clip_metric_score", "质量分", "NUMBER", null, "RULE")));
        when(tagSegmentRepository.selectTagSegments(eq(CLIP_NO), any(), any(), anyList())).thenReturn(segments(
                clip("tag_clip_metric_score", "80", "MANUAL", ts(1), ts(2)),
                clip("tag_clip_metric_score", "90", "RULE", ts(1), ts(2)),
                universeTs(ts(1), ts(2))));

        ClipTagSummaryRespVO resp = service.getQualityTagSummary(CLIP_NO);

        assertEquals(2, resp.getGroups().size());
        assertEquals("80", resp.getGroups().get(0).getTagValue(), "同 code 不同来源必须按 (tagCode, resultSource) 各自回填");
        assertEquals("90", resp.getGroups().get(1).getTagValue());
    }

    @Test
    void shouldLeaveQualityTagValueNullWhenNoDetailSegments() {
        stubClipExists();
        when(clipFrameRepository.selectByClipNo(CLIP_NO))
                .thenReturn(clipFrame("[\"" + ts(1) + "\",\"" + ts(2) + "\"]"));
        List<String> qualityTagCodes = List.of("tag_clip_metric_score");
        when(tagStatCategoryTagRegistry.qualityTagCodes()).thenReturn(qualityTagCodes);
        when(tagStatRepository.selectTagGroupsByClipNo(CLIP_NO, qualityTagCodes, List.of()))
                .thenReturn(groups(group("tag_clip_metric_score", "质量分", "NUMBER", null, "RULE")));
        when(tagSegmentRepository.selectTagSegments(eq(CLIP_NO), any(), any(), anyList()))
                .thenReturn(segments(universeTs(ts(1), ts(2))));

        ClipTagSummaryRespVO resp = service.getQualityTagSummary(CLIP_NO);

        assertEquals(1, resp.getGroups().size());
        assertNull(resp.getGroups().get(0).getTagValue(), "明细无段（T+1 延迟）时无值可回填，保持 null");
        assertTrue(resp.getGroups().get(0).getSegments().isEmpty(), "统计表有、明细无段：分组仍展示，segments 为空");
    }

    @Test
    void shouldReturnEmptyQualitySummaryWithoutQueryingWarehouseWhenQualityTagsUnresolved() {
        stubClipExists();
        when(clipFrameRepository.selectByClipNo(CLIP_NO)).thenReturn(clipFrame("[\"" + ts(1) + "\"]"));
        when(tagStatCategoryTagRegistry.qualityTagCodes()).thenReturn(List.of());

        ClipTagSummaryRespVO resp = service.getQualityTagSummary(CLIP_NO);

        assertEquals(1, resp.getFrameCount(), "对齐帧仍回显，只是没有任何质量标签分组");
        assertTrue(resp.getGroups().isEmpty());
        verifyNoInteractions(queryExecutor, tagStatRepository, tagSegmentRepository);
    }

    @Test
    void shouldRejectQualitySummaryForMissingClip() {
        when(clipRepository.selectClipByClipNo(CLIP_NO)).thenReturn(null);

        assertEquals(404, assertThrows(ServiceException.class,
                () -> service.getQualityTagSummary(CLIP_NO)).getCode());
        verifyNoInteractions(clipFrameRepository, queryExecutor, tagStatRepository, tagSegmentRepository);
    }

    // ==================== 批量编排（GET /clips/tagSummary/batchByNo） ====================

    @Test
    void shouldBatchAssembleEachClipIndependently() {
        String clipB = "E2520_0039";
        stubBatchClipsExist(CLIP_NO, clipB);
        when(clipFrameRepository.selectByClipNos(List.of(CLIP_NO, clipB))).thenReturn(List.of(
                clipFrame(CLIP_NO, frameIdsJson(1, 2, 3)),
                clipFrame(clipB, frameIdsJson(1, 2))));
        when(tagStatRepository.selectTagGroupsByClipNos(List.of(CLIP_NO, clipB), List.of(), List.of())).thenReturn(List.of(
                batchGroup(CLIP_NO, "tag_a", "标签A", "STRING", "v1", "RULE"),
                batchGroup(clipB, "tag_b", "标签B", "STRING", "v2", "MANUAL")));
        when(tagSegmentRepository.selectTagSegmentsByClipNos(eq(List.of(CLIP_NO, clipB)), any(), anyList())).thenReturn(List.of(
                batchRow(frame("tag_a", "v1", "RULE", ts(1), ts(3), 3), CLIP_NO),
                batchRow(universeRow(ts(1)), CLIP_NO),
                batchRow(universeRow(ts(2)), CLIP_NO),
                batchRow(universeRow(ts(3)), CLIP_NO),
                batchRow(frame("tag_b", "v2", "MANUAL", ts(2), ts(2), 1), clipB),
                batchRow(universeRow(ts(2)), clipB)));

        List<ClipTagSummaryRespVO> respList = service.getTagSummaryBatch(List.of(CLIP_NO, clipB));

        assertEquals(List.of(CLIP_NO, clipB), respList.stream().map(ClipTagSummaryRespVO::getClipNo).toList(),
                "结果顺序与入参首次出现顺序一致");
        ClipTagSummaryRespVO respA = respList.get(0);
        assertEquals(3, respA.getFrameCount());
        assertEquals(1, respA.getGroups().size());
        assertSegment(respA.getGroups().get(0).getSegments().get(0), 1, 3);
        ClipTagSummaryRespVO respB = respList.get(1);
        assertEquals(2, respB.getFrameCount());
        assertEquals(List.of("tag_b"), respB.getGroups().stream().map(TagGroupVO::getTagCode).toList(),
                "各 clip 只组装自己的分组与段，不跨 clip 串");
    }

    @Test
    void shouldSkipMissingClipsInBatch() {
        String missing = "E2520_9999";
        stubBatchClipsExist(CLIP_NO);
        when(clipFrameRepository.selectByClipNos(List.of(CLIP_NO))).thenReturn(List.of(clipFrame(CLIP_NO, frameIdsJson(1))));
        when(tagStatRepository.selectTagGroupsByClipNos(List.of(CLIP_NO), List.of(), List.of())).thenReturn(groups());
        when(tagSegmentRepository.selectTagSegmentsByClipNos(eq(List.of(CLIP_NO)), any(), anyList())).thenReturn(segments());

        List<ClipTagSummaryRespVO> respList = service.getTagSummaryBatch(List.of(CLIP_NO, missing));

        assertEquals(List.of(CLIP_NO), respList.stream().map(ClipTagSummaryRespVO::getClipNo).toList(),
                "不存在的 clipNo 跳过，不阻断整批");
        // ②③ 只对存在的 clip 发起查询
        verify(tagStatRepository).selectTagGroupsByClipNos(List.of(CLIP_NO), List.of(), List.of());
        verify(tagSegmentRepository).selectTagSegmentsByClipNos(eq(List.of(CLIP_NO)), any(), anyList());
    }

    @Test
    void shouldDedupeAndCapBatchClipNos() {
        String clipB = "E2520_0039";
        stubBatchClipsExist(CLIP_NO, clipB);
        when(clipFrameRepository.selectByClipNos(List.of(CLIP_NO, clipB))).thenReturn(List.of(
                clipFrame(CLIP_NO, frameIdsJson(1)),
                clipFrame(clipB, frameIdsJson(1))));
        when(tagStatRepository.selectTagGroupsByClipNos(List.of(CLIP_NO, clipB), List.of(), List.of())).thenReturn(groups());
        when(tagSegmentRepository.selectTagSegmentsByClipNos(eq(List.of(CLIP_NO, clipB)), any(), anyList())).thenReturn(segments());

        // 重复项与空白项剔除，顺序保持首次出现
        List<ClipTagSummaryRespVO> respList = service.getTagSummaryBatch(Arrays.asList(CLIP_NO, clipB, CLIP_NO, " "));
        assertEquals(List.of(CLIP_NO, clipB), respList.stream().map(ClipTagSummaryRespVO::getClipNo).toList());
        verify(tagStatRepository).selectTagGroupsByClipNos(List.of(CLIP_NO, clipB), List.of(), List.of());

        // 超上限 / 全空白 → 30010，且不得再触达任何数据源（前述成功路径各只调过一次②③）
        List<String> tooMany = new ArrayList<>();
        for (int i = 0; i < 51; i++) {
            tooMany.add("C" + i);
        }
        assertEquals(30010, assertThrows(ServiceException.class, () -> service.getTagSummaryBatch(tooMany)).getCode());
        assertEquals(30010, assertThrows(ServiceException.class, () -> service.getTagSummaryBatch(List.of(" ", ""))).getCode());
        verify(tagStatRepository, times(1)).selectTagGroupsByClipNos(any(), any(), any());
        verify(tagSegmentRepository, times(1)).selectTagSegmentsByClipNos(any(), any(), anyList());
    }

    @Test
    void shouldReturnEmptySummariesWithoutQueryingWarehouseWhenNoClipHasAlignedFrames() {
        stubBatchClipsExist(CLIP_NO, "E2520_0039");
        when(clipFrameRepository.selectByClipNos(any())).thenReturn(List.of(clipFrame(CLIP_NO, "[]")));

        List<ClipTagSummaryRespVO> respList = service.getTagSummaryBatch(List.of(CLIP_NO, "E2520_0039"));

        assertEquals(List.of(CLIP_NO, "E2520_0039"), respList.stream().map(ClipTagSummaryRespVO::getClipNo).toList());
        assertTrue(respList.stream().allMatch(resp -> resp.getFrameCount() == 0 && resp.getGroups().isEmpty()),
                "无对齐帧的 clip 返回空汇总，不抛错");
        verifyNoInteractions(queryExecutor, tagStatRepository, tagSegmentRepository);
    }

    @Test
    void shouldNotQueryWarehouseForFramelessClipsButKeepQueryableOnesInBatch() {
        String frameless = "E2520_0040";
        stubBatchClipsExist(CLIP_NO, frameless);
        when(clipFrameRepository.selectByClipNos(List.of(CLIP_NO, frameless))).thenReturn(List.of(
                clipFrame(CLIP_NO, frameIdsJson(1)),
                clipFrame(frameless, "not-a-json")));
        when(tagStatRepository.selectTagGroupsByClipNos(List.of(CLIP_NO), List.of(), List.of())).thenReturn(groups());
        when(tagSegmentRepository.selectTagSegmentsByClipNos(eq(List.of(CLIP_NO)), any(), anyList())).thenReturn(segments());

        List<ClipTagSummaryRespVO> respList = service.getTagSummaryBatch(List.of(CLIP_NO, frameless));

        assertEquals(2, respList.size());
        assertEquals(1, respList.get(0).getFrameCount(), "有对齐帧的条目正常组装");
        assertEquals(0, respList.get(1).getFrameCount(), "无对齐帧的条目为空汇总");
        verify(tagStatRepository).selectTagGroupsByClipNos(List.of(CLIP_NO), List.of(), List.of());
        verify(tagSegmentRepository).selectTagSegmentsByClipNos(eq(List.of(CLIP_NO)), any(), anyList());
    }

    // ==================== 目标物列表：§5.2/§5.3 组装算法 ====================

    @Test
    void shouldAssembleSingleTargetWithMixedClipAndFrameTags() {
        ClipTargetListRespVO resp = service.assembleTargetList(CLIP_NO, aligned(5),
                targetRows(targetRow("FRAME", "obj_1", "tag_a", "标签A", "ENUM", "v1", "RULE", ts(2), ts(2)),
                        targetRow("CLIP", "obj_1", "tag_b", "标签B", "ENUM", "v2", "MANUAL",
                                ts(2) + 500_000L, ts(4) + 500_000L)));

        assertEquals(CLIP_NO, resp.getClipNo());
        assertEquals(1, resp.getTargets().size());
        ClipTargetListRespVO.TargetVO target = resp.getTargets().get(0);
        assertEquals("obj_1", target.getTargetId());
        assertEquals("RULE", target.getResultSource(), "目标物 resultSource 取组内排序后第一条标签的来源");
        // FRAME 行精确命中帧 2；CLIP 行向外取 [2,5]；min/max 后 [2,5]
        assertEquals(2, target.getFirstFrameNo());
        assertEquals(5, target.getLastFrameNo());
        assertEquals(String.valueOf(ts(2)), target.getFirstFrameTs(), "(ts, no) 必须成对一致");
        assertEquals(String.valueOf(ts(5)), target.getLastFrameTs(), "(ts, no) 必须成对一致");
        assertEquals(List.of("tag_a", "tag_b"),
                target.getTags().stream().map(ClipTargetListRespVO.TagVO::getTagCode).toList(), "组内按去重键字典序");
        assertEquals("FRAME", target.getTags().get(0).getLevel());
        assertEquals("CLIP", target.getTags().get(1).getLevel());
    }

    @Test
    void shouldGroupRowsByTargetIdWithoutCrossTargetMixing() {
        ClipTargetListRespVO resp = service.assembleTargetList(CLIP_NO, aligned(5),
                targetRows(targetRow("FRAME", "obj_1", "tag_a", "A", "ENUM", "v1", "RULE", ts(1), ts(1)),
                        targetRow("FRAME", "obj_2", "tag_b", "B", "ENUM", "v1", "RULE", ts(5), ts(5))));

        assertEquals(2, resp.getTargets().size(), "按 targetId 分成多组，组间互不串");
        assertEquals(List.of("obj_1", "obj_2"),
                resp.getTargets().stream().map(ClipTargetListRespVO.TargetVO::getTargetId).toList(),
                "组序沿用 SQL 的 ORDER BY target_id");
        assertEquals(List.of("tag_a"), resp.getTargets().get(0).getTags().stream()
                .map(ClipTargetListRespVO.TagVO::getTagCode).toList());
        assertEquals(List.of("tag_b"), resp.getTargets().get(1).getTags().stream()
                .map(ClipTargetListRespVO.TagVO::getTagCode).toList());
        assertEquals(1, resp.getTargets().get(0).getFirstFrameNo());
        assertEquals(5, resp.getTargets().get(1).getLastFrameNo());
    }

    @Test
    void shouldCollapseValuelessTagValuesToNullAndMerge() {
        ClipTargetListRespVO resp = service.assembleTargetList(CLIP_NO, aligned(5),
                targetRows(targetRow("FRAME", "obj_1", "tag_num", "数值", "NUMBER", "1.0", "RULE", ts(1), ts(1)),
                        targetRow("FRAME", "obj_1", "tag_num", "数值", "NUMBER", "2.0", "RULE", ts(2), ts(2)),
                        targetRow("FRAME", "obj_1", "tag_num", "数值", "NUMBER", "3.0", "MANUAL", ts(3), ts(3))));

        List<ClipTargetListRespVO.TagVO> tags = resp.getTargets().get(0).getTags();
        assertEquals(2, tags.size(), "NUMBER 同 code 不同值折叠为一条，不同 resultSource 分开");
        ClipTargetListRespVO.TagVO first = tags.get(0);
        assertNull(first.getTagValue(), "数值型不展示值");
        assertEquals("数值", first.getTagName());
        assertEquals("NUMBER", first.getValueType());
        assertEquals("MANUAL", first.getResultSource(), "组内按 (tagCode, tagValue, resultSource) 字典序，MANUAL 在 RULE 前");
        assertEquals("RULE", tags.get(1).getResultSource());
    }

    @Test
    void shouldKeepDistinctEntriesForEnumDifferentValues() {
        ClipTargetListRespVO resp = service.assembleTargetList(CLIP_NO, aligned(5),
                targetRows(targetRow("FRAME", "obj_1", "tag_a", "A", "ENUM", "v1", "RULE", ts(1), ts(1)),
                        targetRow("FRAME", "obj_1", "tag_a", "A", "ENUM", "v2", "RULE", ts(2), ts(2))));

        List<ClipTargetListRespVO.TagVO> tags = resp.getTargets().get(0).getTags();
        assertEquals(2, tags.size(), "ENUM 同 code 不同值分别成条");
        assertEquals(List.of("v1", "v2"), tags.stream().map(ClipTargetListRespVO.TagVO::getTagValue).toList());
    }

    @Test
    void shouldTakeFrameLevelPrecedenceWhenBothLevelsHit() {
        ClipTargetListRespVO resp = service.assembleTargetList(CLIP_NO, aligned(5),
                targetRows(targetRow("CLIP", "obj_1", "tag_a", "A", "ENUM", "v1", "RULE", ts(1), ts(5)),
                        targetRow("FRAME", "obj_1", "tag_a", "A", "ENUM", "v1", "RULE", ts(3), ts(3))));

        assertEquals("FRAME", resp.getTargets().get(0).getTags().get(0).getLevel(),
                "同一去重键两层都命中时 level 取 FRAME（帧级信息量更大）");
    }

    @Test
    void shouldTakeMinMaxFrameNosAcrossFrameRows() {
        ClipTargetListRespVO resp = service.assembleTargetList(CLIP_NO, aligned(5),
                targetRows(targetRow("FRAME", "obj_1", "tag_a", "A", "ENUM", "v1", "RULE", ts(5), ts(5)),
                        targetRow("FRAME", "obj_1", "tag_b", "B", "ENUM", "v1", "RULE", ts(1), ts(1))));

        ClipTargetListRespVO.TargetVO target = resp.getTargets().get(0);
        assertEquals(1, target.getFirstFrameNo(), "首帧号取组内所有行的最小值");
        assertEquals(5, target.getLastFrameNo(), "尾帧号取组内所有行的最大值");
    }

    @Test
    void shouldTakeOutwardFrameNosForClipOnlyTarget() {
        ClipTargetListRespVO resp = service.assembleTargetList(CLIP_NO, aligned(5),
                targetRows(targetRow("CLIP", "obj_1", "tag_a", "A", "ENUM", "v1", "RULE",
                        ts(2) + 500_000L, ts(3) + 500_000L)));

        ClipTargetListRespVO.TargetVO target = resp.getTargets().get(0);
        assertEquals(2, target.getFirstFrameNo(), "CLIP 行首帧向外取（最后一个 ts <= start_time）");
        assertEquals(4, target.getLastFrameNo(), "CLIP 行尾帧向外取（第一个 ts >= end_time）");
        assertEquals(String.valueOf(ts(2)), target.getFirstFrameTs(), "首尾帧 ts 恒返回对齐帧的 ts");
        assertEquals(String.valueOf(ts(4)), target.getLastFrameTs());
    }

    @Test
    void shouldDegradeToWholeClipWhenClipBoundsNull() {
        ClipTargetListRespVO resp = service.assembleTargetList(CLIP_NO, aligned(7),
                targetRows(targetRow("CLIP", "obj_1", "tag_a", "A", "ENUM", "v1", "RULE", null, null)));

        ClipTargetListRespVO.TargetVO target = resp.getTargets().get(0);
        assertEquals(1, target.getFirstFrameNo());
        assertEquals(7, target.getLastFrameNo());
        assertEquals(String.valueOf(ts(1)), target.getFirstFrameTs());
        assertEquals(String.valueOf(ts(7)), target.getLastFrameTs());
    }

    @Test
    void shouldNormalizeMillisecondTimestampsForTargetRows() {
        // 数采人工链路写毫秒：不归一化会在纳秒对齐帧里二分永远落在头部
        ClipTargetListRespVO resp = service.assembleTargetList(CLIP_NO, aligned(5),
                targetRows(targetRow("CLIP", "obj_1", "tag_a", "A", "ENUM", "v1", "RULE", ms(ts(1)), ms(ts(5))),
                        targetRow("FRAME", "obj_1", "tag_b", "B", "ENUM", "v1", "RULE", ms(ts(3)), ms(ts(3)))));

        ClipTargetListRespVO.TargetVO target = resp.getTargets().get(0);
        assertEquals(1, target.getFirstFrameNo());
        assertEquals(5, target.getLastFrameNo());
    }

    @Test
    void shouldDropFrameRowWhoseTsNotInAlignedFrames() {
        ClipTargetListRespVO resp = service.assembleTargetList(CLIP_NO, aligned(5),
                targetRows(targetRow("FRAME", "obj_1", "tag_a", "A", "ENUM", "v1", "RULE", ts(3) + 12345L, ts(3) + 12345L),
                        targetRow("FRAME", "obj_1", "tag_b", "B", "ENUM", "v1", "RULE", ts(2), ts(2))));

        ClipTargetListRespVO.TargetVO target = resp.getTargets().get(0);
        assertEquals(List.of("tag_b"), target.getTags().stream()
                        .map(ClipTargetListRespVO.TagVO::getTagCode).toList(),
                "漂移行整行丢弃，不参与帧号与标签");
        assertEquals(2, target.getFirstFrameNo());
        assertEquals(2, target.getLastFrameNo(), "漂移行不影响其他行的帧号");
    }

    @Test
    void shouldExcludeTargetWhenAllRowsDrifted() {
        ClipTargetListRespVO resp = service.assembleTargetList(CLIP_NO, aligned(5),
                targetRows(targetRow("FRAME", "obj_1", "tag_a", "A", "ENUM", "v1", "RULE", ts(3) + 12345L, ts(3) + 12345L),
                        targetRow("FRAME", "obj_2", "tag_b", "B", "ENUM", "v1", "RULE", ts(2), ts(2))));

        assertEquals(List.of("obj_2"), resp.getTargets().stream()
                        .map(ClipTargetListRespVO.TargetVO::getTargetId).toList(),
                "全部行被丢弃的目标物不进响应");
    }

    @Test
    void shouldReturnEmptyTargetsWhenNoTargetRows() {
        assertTrue(service.assembleTargetList(CLIP_NO, aligned(5), targetRows()).getTargets().isEmpty());
        assertTrue(service.assembleTargetList(CLIP_NO, aligned(5), null).getTargets().isEmpty());
    }

    @Test
    void shouldFillTagPathAndCategoryNamePathForTargetTags() {
        when(tagCategoryPathResolver.resolve(any())).thenReturn(Map.of("tag_a",
                new TagCategoryPathResolver.TagPath("cate_participant.cate_participant_type.tag_a", "交通参与者.目标物类型")));

        ClipTargetListRespVO resp = service.assembleTargetList(CLIP_NO, aligned(5),
                targetRows(targetRow("FRAME", "obj_1", "tag_a", "A", "ENUM", "v1", "RULE", ts(1), ts(1))));

        ClipTargetListRespVO.TagVO tag = resp.getTargets().get(0).getTags().get(0);
        assertEquals("cate_participant.cate_participant_type.tag_a", tag.getTagPath());
        assertEquals("交通参与者.目标物类型", tag.getCategoryNamePath());
    }

    @Test
    void shouldFillTargetNameFromIdentityTagValue() {
        ClipTargetListRespVO resp = service.assembleTargetList(CLIP_NO, aligned(5),
                targetRows(targetRow("FRAME", "obj_1", "tag_participant_type_vehicle", "车辆", "ENUM", "小型车", "AUTOLABEL", ts(1), ts(1)),
                        targetRow("CLIP", "obj_1", "tag_participant_attr_speed", "速度", "NUMBER", "1.0", "RULE", ts(2), ts(4)),
                        targetRow("FRAME", "obj_2", "tag_participant_type_cycling", null, "ENUM", "两轮车", "AUTOLABEL", ts(1), ts(1))));

        assertEquals("车辆-小型车", resp.getTargets().get(0).getTargetName(),
                "targetName = 身份标签 tagName 与 tagValue 以「-」拼接");
        assertEquals("两轮车", resp.getTargets().get(1).getTargetName(), "tagName 为空时仅取 tagValue");
    }

    @Test
    void shouldTakeFirstIdentityTagInDedupOrderWhenMultipleHit() {
        ClipTargetListRespVO resp = service.assembleTargetList(CLIP_NO, aligned(5),
                targetRows(targetRow("CLIP", "obj_1", "tag_participant_type_vehicle", "车辆", "ENUM", "小型车", "RULE", ts(1), ts(3)),
                        targetRow("CLIP", "obj_1", "tag_participant_type_animal", "动物", "ENUM", "小型动物", "RULE", ts(1), ts(3))));

        assertEquals("动物-小型动物", resp.getTargets().get(0).getTargetName(),
                "多个身份标签时取去重标签序（tagCode 字典序）第一个");
    }

    @Test
    void shouldLeaveTargetNameNullWithoutIdentityTagOrFoldedValue() {
        // 无身份标签 → null
        ClipTargetListRespVO noIdentity = service.assembleTargetList(CLIP_NO, aligned(5),
                targetRows(targetRow("FRAME", "obj_1", "tag_a", "A", "ENUM", "v1", "RULE", ts(1), ts(1))));
        assertNull(noIdentity.getTargets().get(0).getTargetName());

        // 身份标签存在但值类型 valueless（tagValue 折叠为 null）→ null
        ClipTargetListRespVO folded = service.assembleTargetList(CLIP_NO, aligned(5),
                targetRows(targetRow("FRAME", "obj_1", "tag_participant_type_vehicle", "车辆", "NUMBER", "1.0", "RULE", ts(1), ts(1))));
        assertNull(folded.getTargets().get(0).getTargetName());
    }

    // ==================== 目标物列表：编排约束 ====================

    @Test
    void shouldThrowClipNotFoundWhenGettingTargetListForMissingClip() {
        when(clipRepository.selectClipByClipNo(CLIP_NO)).thenReturn(null);

        ServiceException ex = assertThrows(ServiceException.class, () -> service.getTargetList(CLIP_NO));
        assertEquals(404, ex.getCode());
        verifyNoInteractions(clipFrameRepository, queryExecutor, tagSegmentRepository);
    }

    @Test
    void shouldReturnEmptyTargetListWithoutQueryingWarehouseWhenNoAlignedFrames() {
        stubClipExists();
        when(clipFrameRepository.selectByClipNo(CLIP_NO)).thenReturn(null);

        ClipTargetListRespVO resp = service.getTargetList(CLIP_NO);

        assertEquals(CLIP_NO, resp.getClipNo());
        assertTrue(resp.getTargets().isEmpty());
        verifyNoInteractions(queryExecutor, tagSegmentRepository);
    }

    @Test
    void shouldThrowSourceErrorCodeAndNeverDegradeOnTargetListGuardedFailure() {
        stubClipExists();
        when(clipFrameRepository.selectByClipNo(CLIP_NO)).thenReturn(clipFrame(frameIdsJson(1, 2, 3)));

        doReturn(GuardedResult.circuitOpen(SOURCE)).when(queryExecutor).executeGuarded(anyString(), any());
        assertEquals(10006, assertThrows(ServiceException.class, () -> service.getTargetList(CLIP_NO)).getCode());
        verifyNoInteractions(tagSegmentRepository);
    }

    @Test
    void shouldAssembleTargetListThroughPublicEntry() {
        stubClipExists();
        when(clipFrameRepository.selectByClipNo(CLIP_NO))
                .thenReturn(clipFrame("[\"" + ts(1) + "\",\"" + ts(2) + "\",\"" + ts(3) + "\"]"));
        when(tagSegmentRepository.selectTargetRows(eq(CLIP_NO), anyList()))
                .thenReturn(targetRows(targetRow("FRAME", "obj_1", "tag_a", "标签A", "ENUM", "v1", "RULE", ts(1), ts(1)),
                        targetRow("CLIP", "obj_1", "tag_b", "标签B", "ENUM", "v2", "RULE", ts(2), ts(3))));

        ClipTargetListRespVO resp = service.getTargetList(CLIP_NO);

        assertEquals(CLIP_NO, resp.getClipNo());
        assertEquals(1, resp.getTargets().size());
        ClipTargetListRespVO.TargetVO target = resp.getTargets().get(0);
        assertEquals(1, target.getFirstFrameNo());
        assertEquals(3, target.getLastFrameNo());
        verify(tagSegmentRepository).selectTargetRows(eq(CLIP_NO), anyList());
    }

    // ==================== 目标物按帧标签：断点分段组装算法 ====================

    @Test
    void shouldGroupIdenticalRangesIntoSingleSegment() {
        // 全部 CLIP 标签范围一致（4-8）：聚为一行『小型车、位姿』，首尾帧 4/8
        ClipTargetFramesRespVO resp = service.assembleTargetFrames(CLIP_NO, "obj_1", aligned(9),
                targetRows(targetRow("CLIP", "obj_1", "tag_a", "小型车", "ENUM", "小型车", "AUTOLABEL", ts(4), ts(8)),
                        targetRow("CLIP", "obj_1", "tag_b", "位姿", "STRING", "pose_v1", "AUTOLABEL", ts(4), ts(8))));

        assertEquals(CLIP_NO, resp.getClipNo());
        assertEquals("obj_1", resp.getTargetId());
        assertEquals(1, resp.getSegmentCount());
        SegmentVO segment = resp.getSegments().get(0);
        assertEquals(4, segment.getFirstFrameNo());
        assertEquals(8, segment.getLastFrameNo());
        assertEquals(String.valueOf(ts(4)), segment.getFirstFrameTs(), "(ts, no) 必须成对一致");
        assertEquals(String.valueOf(ts(8)), segment.getLastFrameTs(), "(ts, no) 必须成对一致");
        assertEquals(List.of("小型车", "位姿"), segment.getTags().stream()
                        .map(ClipTargetFramesRespVO.TagVO::getTagName).toList(),
                "段内标签按去重键字典序");
        assertEquals("CLIP", segment.getTags().get(0).getLevel());
    }

    @Test
    void shouldSplitAtBreakpointsWhenRangesDiffer() {
        // 需求示例：a、b 4-8，c 5-10 → 三段：4-4『a、b』；5-8『a、b、c』；9-10『c』
        ClipTargetFramesRespVO resp = service.assembleTargetFrames(CLIP_NO, "obj_1", aligned(10),
                targetRows(targetRow("CLIP", "obj_1", "tag_a", "A", "ENUM", "v1", "RULE", ts(4), ts(8)),
                        targetRow("CLIP", "obj_1", "tag_b", "B", "ENUM", "v1", "RULE", ts(4), ts(8)),
                        targetRow("CLIP", "obj_1", "tag_c", "C", "ENUM", "v1", "RULE", ts(5), ts(10))));

        assertEquals(3, resp.getSegmentCount());
        assertSegment(resp.getSegments().get(0), 4, 4, List.of("A", "B"));
        assertSegment(resp.getSegments().get(1), 5, 8, List.of("A", "B", "C"));
        assertSegment(resp.getSegments().get(2), 9, 10, List.of("C"));
    }

    @Test
    void shouldEmitSingleFrameSegmentForFrameLevelTag() {
        // FRAME 行每个命中帧单独成段，首尾帧号与帧值相同（字段统一）
        ClipTargetFramesRespVO resp = service.assembleTargetFrames(CLIP_NO, "obj_1", aligned(5),
                targetRows(targetRow("FRAME", "obj_1", "tag_speed", "速度", "STRING", "10.5", "AUTOLABEL", ts(2), ts(2))));

        assertEquals(1, resp.getSegmentCount());
        SegmentVO segment = resp.getSegments().get(0);
        assertEquals(2, segment.getFirstFrameNo());
        assertEquals(2, segment.getLastFrameNo(), "FRAME 级首尾帧号相同");
        assertEquals(segment.getFirstFrameTs(), segment.getLastFrameTs(), "FRAME 级首尾帧值相同");
        assertEquals("FRAME", segment.getTags().get(0).getLevel());
        assertEquals("10.5", segment.getTags().get(0).getTagValue());
    }

    @Test
    void shouldMergeClipTagsIntoFrameSegmentAndSplitClipRange() {
        // CLIP 区间 [2,5] 被 FRAME 命中帧 2 断开：帧 2 段合并展示 CLIP+FRAME 标签（CLIP 在前），
        // CLIP 剩余部分 3-5 单独成段只带 CLIP 标签
        ClipTargetFramesRespVO resp = service.assembleTargetFrames(CLIP_NO, "obj_1", aligned(5),
                targetRows(targetRow("FRAME", "obj_1", "tag_speed", "速度", "STRING", "10.5", "AUTOLABEL", ts(2), ts(2)),
                        targetRow("CLIP", "obj_1", "tag_type", "类型", "ENUM", "小型车", "MANUAL",
                                ts(2) + 500_000L, ts(4) + 500_000L)));

        assertEquals(2, resp.getSegmentCount());
        assertSegment(resp.getSegments().get(0), 2, 2, List.of("类型", "速度"));
        assertEquals("CLIP", resp.getSegments().get(0).getTags().get(0).getLevel());
        assertEquals("FRAME", resp.getSegments().get(0).getTags().get(1).getLevel());
        assertSegment(resp.getSegments().get(1), 3, 5, List.of("类型"));
        assertEquals("CLIP", resp.getSegments().get(1).getTags().get(0).getLevel());
    }

    @Test
    void shouldSplitClipRangeAroundFrameHitsLikeReportedCase() {
        // 反馈场景：CLIP 标签覆盖 1-8，FRAME 标签命中帧 4、5 → 1-3 只带 CLIP 标签，
        // 帧 4、5 合并展示 CLIP+FRAME，6-8 只带 CLIP 标签
        ClipTargetFramesRespVO resp = service.assembleTargetFrames(CLIP_NO, "obj_1", aligned(10),
                targetRows(targetRow("CLIP", "obj_1", "tag_pos", "位置", "ENUM", "后方", "MANUAL", ts(1), ts(8)),
                        targetRow("CLIP", "obj_1", "tag_vehicle", "车辆", "ENUM", "小型车", "MANUAL", ts(1), ts(8)),
                        targetRow("FRAME", "obj_1", "tag_azimuth", "方位角", "NUMBER", "10.6476", "AUTOLABEL", ts(4), ts(4)),
                        targetRow("FRAME", "obj_1", "tag_speed", "速度", "NUMBER", "1.6969", "AUTOLABEL", ts(4), ts(4)),
                        targetRow("FRAME", "obj_1", "tag_azimuth", "方位角", "NUMBER", "11.6476", "AUTOLABEL", ts(5), ts(5)),
                        targetRow("FRAME", "obj_1", "tag_speed", "速度", "NUMBER", "2.6969", "AUTOLABEL", ts(5), ts(5))));

        assertEquals(4, resp.getSegmentCount());
        assertSegment(resp.getSegments().get(0), 1, 3, List.of("位置", "车辆"));
        assertSegment(resp.getSegments().get(1), 4, 4, List.of("位置", "车辆", "方位角", "速度"));
        assertSegment(resp.getSegments().get(2), 5, 5, List.of("位置", "车辆", "方位角", "速度"));
        assertEquals("10.6476", resp.getSegments().get(1).getTags().get(2).getTagValue());
        assertEquals("11.6476", resp.getSegments().get(2).getTags().get(2).getTagValue());
        assertSegment(resp.getSegments().get(3), 6, 8, List.of("位置", "车辆"));
    }

    @Test
    void shouldMergeSameTagKeyAcrossLevelsOnFrameSegment() {
        // 同一标签键 CLIP 1-5 + FRAME 命中帧 3：命中帧把区间断开，帧 3 段同键两层合并为一条、level 以 FRAME 优先
        ClipTargetFramesRespVO resp = service.assembleTargetFrames(CLIP_NO, "obj_1", aligned(5),
                targetRows(targetRow("CLIP", "obj_1", "tag_a", "A", "ENUM", "v1", "RULE", ts(1), ts(5)),
                        targetRow("FRAME", "obj_1", "tag_a", "A", "ENUM", "v1", "RULE", ts(3), ts(3))));

        assertEquals(3, resp.getSegmentCount());
        assertSegment(resp.getSegments().get(0), 1, 2, List.of("A"));
        assertEquals("CLIP", resp.getSegments().get(0).getTags().get(0).getLevel());
        assertSegment(resp.getSegments().get(1), 3, 3, List.of("A"));
        assertEquals(1, resp.getSegments().get(1).getTags().size(), "同键两层合并为一条");
        assertEquals("FRAME", resp.getSegments().get(1).getTags().get(0).getLevel());
        assertSegment(resp.getSegments().get(2), 4, 5, List.of("A"));
        assertEquals("CLIP", resp.getSegments().get(2).getTags().get(0).getLevel());
    }

    @Test
    void shouldKeepNumericTagValuesPerFrame() {
        // NUMBER 不折叠、tagValue 原样返回：同 code 不同值各自成条（逐帧速度值）
        ClipTargetFramesRespVO resp = service.assembleTargetFrames(CLIP_NO, "obj_1", aligned(5),
                targetRows(targetRow("FRAME", "obj_1", "tag_num", "数值", "NUMBER", "1.0", "RULE", ts(1), ts(1)),
                        targetRow("FRAME", "obj_1", "tag_num", "数值", "NUMBER", "2.0", "RULE", ts(1), ts(1)),
                        targetRow("FRAME", "obj_1", "tag_num", "数值", "NUMBER", "3.0", "MANUAL", ts(1), ts(1))));

        List<ClipTargetFramesRespVO.TagVO> tags = resp.getSegments().get(0).getTags();
        assertEquals(3, tags.size(), "NUMBER 同 code 不同值各自成条，值不折叠");
        assertEquals(List.of("1.0", "2.0", "3.0"), tags.stream().map(ClipTargetFramesRespVO.TagVO::getTagValue).toList());
        assertEquals("数值", tags.get(0).getTagName());
        assertEquals("NUMBER", tags.get(0).getValueType());
        assertEquals("FRAME", tags.get(0).getLevel());
    }

    @Test
    void shouldDedupSameTagAcrossResultSources() {
        // resultSource 不对外返回：同 (tag_code, tag_value) 不同来源合并为一条
        ClipTargetFramesRespVO resp = service.assembleTargetFrames(CLIP_NO, "obj_1", aligned(5),
                targetRows(targetRow("FRAME", "obj_1", "tag_a", "A", "ENUM", "v1", "RULE", ts(1), ts(1)),
                        targetRow("FRAME", "obj_1", "tag_a", "A", "ENUM", "v1", "MANUAL", ts(1), ts(1))));

        List<ClipTargetFramesRespVO.TagVO> tags = resp.getSegments().get(0).getTags();
        assertEquals(1, tags.size(), "同键不同 resultSource 合并");
        assertEquals("A", tags.get(0).getTagName());
        assertFalse(tags.get(0).toString().contains("resultSource"), "响应不含 resultSource 字段");
    }

    @Test
    void shouldKeepNumericTagValuesInClipSegment() {
        // CLIP 段内同样不折叠：NUMBER 两个值行 + STRING 一行 → 三条，tagValue 原样
        ClipTargetFramesRespVO resp = service.assembleTargetFrames(CLIP_NO, "obj_1", aligned(9),
                targetRows(targetRow("CLIP", "obj_1", "tag_num", "数值", "NUMBER", "1.0", "RULE", ts(4), ts(8)),
                        targetRow("CLIP", "obj_1", "tag_num", "数值", "NUMBER", "2.0", "RULE", ts(4), ts(8)),
                        targetRow("CLIP", "obj_1", "tag_str", "字符串", "STRING", "v1", "RULE", ts(4), ts(8))));

        assertEquals(1, resp.getSegmentCount());
        List<ClipTargetFramesRespVO.TagVO> tags = resp.getSegments().get(0).getTags();
        assertEquals(3, tags.size());
        assertEquals(List.of("1.0", "2.0", "v1"), tags.stream().map(ClipTargetFramesRespVO.TagVO::getTagValue).toList());
        assertEquals("CLIP", tags.get(0).getLevel());
    }

    @Test
    void shouldDropDriftedFrameRowAndKeepOthers() {
        ClipTargetFramesRespVO resp = service.assembleTargetFrames(CLIP_NO, "obj_1", aligned(5),
                targetRows(targetRow("FRAME", "obj_1", "tag_a", "A", "ENUM", "v1", "RULE", ts(3) + 12345L, ts(3) + 12345L),
                        targetRow("FRAME", "obj_1", "tag_b", "B", "ENUM", "v1", "RULE", ts(2), ts(2))));

        assertEquals(1, resp.getSegmentCount());
        assertSegment(resp.getSegments().get(0), 2, 2, List.of("B"), "漂移行整行丢弃，不产生任何段");
    }

    @Test
    void shouldNormalizeMillisecondTimestampsForTargetFrames() {
        // 数采人工链路写毫秒：不归一化会在纳秒对齐帧里二分永远落在头部
        ClipTargetFramesRespVO resp = service.assembleTargetFrames(CLIP_NO, "obj_1", aligned(5),
                targetRows(targetRow("FRAME", "obj_1", "tag_a", "A", "ENUM", "v1", "RULE", ms(ts(3)), ms(ts(3))),
                        targetRow("CLIP", "obj_1", "tag_b", "B", "ENUM", "v1", "RULE", ms(ts(1)), ms(ts(2)))));

        assertEquals(2, resp.getSegmentCount());
        assertSegment(resp.getSegments().get(0), 1, 2, List.of("B"));
        assertSegment(resp.getSegments().get(1), 3, 3, List.of("A"));
    }

    @Test
    void shouldConvergeInvertedClipIntervalToSingleFrame() {
        ClipTargetFramesRespVO resp = service.assembleTargetFrames(CLIP_NO, "obj_1", aligned(5),
                targetRows(targetRow("CLIP", "obj_1", "tag_a", "A", "ENUM", "v1", "RULE", ts(4), ts(2))));

        assertEquals(1, resp.getSegmentCount());
        assertSegment(resp.getSegments().get(0), 2, 2, List.of("A"),
                "start_time > end_time 收敛为单帧（尾帧号，与既有 clip 级收敛口径一致）");
    }

    @Test
    void shouldNotEmitEmptySegmentBetweenDisjointClipIntervals() {
        // 两个不相邻区间 [1,2] 与 [4,5]：帧 3 无标签覆盖，不得产出空段
        ClipTargetFramesRespVO resp = service.assembleTargetFrames(CLIP_NO, "obj_1", aligned(5),
                targetRows(targetRow("CLIP", "obj_1", "tag_a", "A", "ENUM", "v1", "RULE", ts(1), ts(2)),
                        targetRow("CLIP", "obj_1", "tag_b", "B", "ENUM", "v1", "RULE", ts(4), ts(5))));

        assertEquals(2, resp.getSegmentCount());
        assertSegment(resp.getSegments().get(0), 1, 2, List.of("A"));
        assertSegment(resp.getSegments().get(1), 4, 5, List.of("B"));
    }

    @Test
    void shouldReturnEmptySegmentsWhenTargetRowsEmptyOrNull() {
        assertTrue(service.assembleTargetFrames(CLIP_NO, "obj_1", aligned(5), targetRows()).getSegments().isEmpty());
        ClipTargetFramesRespVO empty = service.assembleTargetFrames(CLIP_NO, "obj_1", aligned(5), null);
        assertEquals(0, empty.getSegmentCount());
        assertEquals(CLIP_NO, empty.getClipNo());
        assertEquals("obj_1", empty.getTargetId());
    }

    @Test
    void shouldNotResolveTagPathsForSlimFrameTags() {
        // 段内标签为精简四字段（无 tagPath/categoryNamePath），不应触发目录路径解析
        ClipTargetFramesRespVO resp = service.assembleTargetFrames(CLIP_NO, "obj_1", aligned(5),
                targetRows(targetRow("FRAME", "obj_1", "tag_a", "A", "ENUM", "v1", "RULE", ts(1), ts(1))));

        ClipTargetFramesRespVO.TagVO tag = resp.getSegments().get(0).getTags().get(0);
        assertEquals("A", tag.getTagName());
        assertEquals("v1", tag.getTagValue());
        assertFalse(tag.toString().contains("tagPath"), "精简 TagVO 不含 tagPath 字段");
        verifyNoInteractions(tagCategoryPathResolver);
    }

    // ==================== 目标物按帧标签：编排约束 ====================

    @Test
    void shouldThrowClipNotFoundWhenGettingTargetFramesForMissingClip() {
        when(clipRepository.selectClipByClipNo(CLIP_NO)).thenReturn(null);

        ServiceException ex = assertThrows(ServiceException.class, () -> service.getTargetFrames(CLIP_NO, "obj_1"));
        assertEquals(404, ex.getCode());
        verifyNoInteractions(clipFrameRepository, queryExecutor, tagSegmentRepository);
    }

    @Test
    void shouldReturnEmptyTargetFramesWithoutQueryingWarehouseWhenNoAlignedFrames() {
        stubClipExists();
        when(clipFrameRepository.selectByClipNo(CLIP_NO)).thenReturn(null);

        ClipTargetFramesRespVO resp = service.getTargetFrames(CLIP_NO, "obj_1");

        assertEquals(CLIP_NO, resp.getClipNo());
        assertEquals("obj_1", resp.getTargetId());
        assertTrue(resp.getSegments().isEmpty());
        verifyNoInteractions(queryExecutor, tagSegmentRepository);
    }

    @Test
    void shouldThrowSourceErrorCodeAndNeverDegradeOnTargetFramesGuardedFailure() {
        stubClipExists();
        when(clipFrameRepository.selectByClipNo(CLIP_NO)).thenReturn(clipFrame(frameIdsJson(1, 2, 3)));

        doReturn(GuardedResult.circuitOpen(SOURCE)).when(queryExecutor).executeGuarded(anyString(), any());
        assertEquals(10006, assertThrows(ServiceException.class,
                () -> service.getTargetFrames(CLIP_NO, "obj_1")).getCode());
        verifyNoInteractions(tagSegmentRepository);
    }

    @Test
    void shouldAssembleTargetFramesThroughPublicEntry() {
        stubClipExists();
        when(clipFrameRepository.selectByClipNo(CLIP_NO))
                .thenReturn(clipFrame("[\"" + ts(1) + "\",\"" + ts(2) + "\",\"" + ts(3) + "\"]"));
        when(tagSegmentRepository.selectTargetRowsByTargetId(eq(CLIP_NO), eq("obj_1"), anyList()))
                .thenReturn(targetRows(targetRow("FRAME", "obj_1", "tag_a", "A", "ENUM", "v1", "RULE", ts(1), ts(1)),
                        targetRow("CLIP", "obj_1", "tag_b", "B", "ENUM", "v2", "RULE", ts(2), ts(3))));

        ClipTargetFramesRespVO resp = service.getTargetFrames(CLIP_NO, "obj_1");

        assertEquals(CLIP_NO, resp.getClipNo());
        assertEquals("obj_1", resp.getTargetId());
        assertEquals(2, resp.getSegmentCount());
        assertSegment(resp.getSegments().get(0), 1, 1, List.of("A"));
        assertSegment(resp.getSegments().get(1), 2, 3, List.of("B"));
        verify(tagSegmentRepository).selectTargetRowsByTargetId(eq(CLIP_NO), eq("obj_1"), anyList());
    }

    // ==================== 标签结果明细：批量编排约束与行映射 ====================

    @Test
    void shouldSkipMissingClipsWhenGettingTagResults() {
        stubBatchClipsExist(CLIP_NO);
        when(clipFrameRepository.selectByClipNos(List.of(CLIP_NO)))
                .thenReturn(List.of(clipFrame(CLIP_NO, frameIdsJson(1))));
        when(tagSegmentRepository.selectTagResultRowsByClipNos(eq(List.of(CLIP_NO)), eq(List.of(pair("tag_a", null))), anyList())).thenReturn(List.of());

        List<ClipTagResultsRespVO> respList = service.getTagResultsByClipNosAndTagCode(List.of(CLIP_NO, "E2520_9999"), "tag_a", null, null);

        assertEquals(List.of(CLIP_NO), respList.stream().map(ClipTagResultsRespVO::getClipNo).toList(),
                "不存在的 clipNo 跳过，不阻断整批");
        verify(tagSegmentRepository).selectTagResultRowsByClipNos(eq(List.of(CLIP_NO)), eq(List.of(pair("tag_a", null))), anyList());
    }

    @Test
    void shouldReturnEmptyListWhenAllTagResultClipsMissing() {
        when(clipRepository.selectByClipNos(anyList())).thenReturn(List.of());

        assertTrue(service.getTagResultsByClipNosAndTagCode(List.of("E2520_9999"), "tag_a", null, null).isEmpty());
        verifyNoInteractions(clipFrameRepository, queryExecutor, tagSegmentRepository);
    }

    @Test
    void shouldNormalizeUnitsOnlyWhenNoAlignedFrames() {
        stubBatchClipsExist(CLIP_NO);
        when(clipFrameRepository.selectByClipNos(List.of(CLIP_NO))).thenReturn(List.of());
        long startMs = ms(ts(2));
        when(tagSegmentRepository.selectTagResultRowsByClipNos(eq(List.of(CLIP_NO)), eq(List.of(pair("tag_a", null))), anyList()))
                .thenReturn(targetRows(
                        targetRow(CLIP_NO, "FRAME", "obj_1", "tag_a", "标签A", "NUMBER", "80.5", "RULE", startMs, startMs),
                        targetRow(CLIP_NO, "CLIP", null, "tag_a", "标签A", "NUMBER", "80.5", "RULE", startMs, null)));

        List<ClipTagResultRespVO> rows = service.getTagResultsByClipNosAndTagCode(List.of(CLIP_NO), "tag_a", null, null).get(0).getResults();

        assertEquals(2, rows.size());
        // 无对齐帧：仅毫秒→纳秒归一化，不做帧对齐
        assertEquals(String.valueOf(ts(2)), rows.get(0).getStartTime());
        assertEquals(String.valueOf(ts(2)), rows.get(0).getEndTime());
        assertEquals("FRAME", rows.get(0).getLevel());
        assertEquals(String.valueOf(ts(2)), rows.get(1).getStartTime());
        assertNull(rows.get(1).getEndTime(), "无对齐帧时 CLIP 行 null end 不向外取");
        assertNull(rows.get(1).getTargetId(), "自车行 target_id 为空原样保留");
        assertEquals("CLIP", rows.get(1).getLevel());
        verifyNoInteractions(tagStatRepository);
    }

    @Test
    void shouldAlignFrameRowToExactHitFrame() {
        stubBatchClipsExist(CLIP_NO);
        when(clipFrameRepository.selectByClipNos(List.of(CLIP_NO)))
                .thenReturn(List.of(clipFrame(CLIP_NO, frameIdsJson(1, 2, 3, 4, 5))));
        // 毫秒写入的命中帧 ts(3)：归一化后精确落帧
        when(tagSegmentRepository.selectTagResultRowsByClipNos(eq(List.of(CLIP_NO)), eq(List.of(pair("tag_a", null))), anyList()))
                .thenReturn(targetRows(
                        targetRow(CLIP_NO, "FRAME", "obj_1", "tag_a", "标签A", "NUMBER", "80.5", "RULE", ms(ts(3)), ms(ts(3)))));

        List<ClipTagResultRespVO> rows = service.getTagResultsByClipNosAndTagCode(List.of(CLIP_NO), "tag_a", null, null).get(0).getResults();

        assertEquals(1, rows.size());
        ClipTagResultRespVO row = rows.get(0);
        assertEquals("tag_a", row.getTagCode());
        assertEquals("标签A", row.getTagName());
        assertEquals("obj_1", row.getTargetId());
        assertEquals("NUMBER", row.getValueType());
        assertEquals("80.5", row.getTagValue());
        assertEquals("RULE", row.getResultSource());
        assertEquals("FRAME", row.getLevel());
        assertEquals(String.valueOf(ts(3)), row.getStartTime());
        assertEquals(String.valueOf(ts(3)), row.getEndTime());
        verify(tagSegmentRepository).selectTagResultRowsByClipNos(eq(List.of(CLIP_NO)), eq(List.of(pair("tag_a", null))), anyList());
    }

    @Test
    void shouldSnapDriftedFrameRowToNearestFrame() {
        stubBatchClipsExist(CLIP_NO);
        when(clipFrameRepository.selectByClipNos(List.of(CLIP_NO)))
                .thenReturn(List.of(clipFrame(CLIP_NO, frameIdsJson(1, 2, 3, 4, 5))));
        // ts(3)+0.6e6 距帧4(0.4e6)比帧3(0.6e6)近 → 帧4；早于首帧 → 帧1；晚于尾帧 → 帧5；等距 → 较早帧3
        when(tagSegmentRepository.selectTagResultRowsByClipNos(eq(List.of(CLIP_NO)), eq(List.of(pair("tag_a", null))), anyList()))
                .thenReturn(targetRows(
                        targetRow(CLIP_NO, "FRAME", "obj_1", "tag_a", "A", "NUMBER", "1", "RULE", ts(3) + 600_000L, ts(3) + 600_000L),
                        targetRow(CLIP_NO, "FRAME", "obj_1", "tag_a", "A", "NUMBER", "1", "RULE", ts(1) - 5_000_000L, null),
                        targetRow(CLIP_NO, "FRAME", "obj_1", "tag_a", "A", "NUMBER", "1", "RULE", ts(5) + 5_000_000L, null),
                        targetRow(CLIP_NO, "FRAME", "obj_1", "tag_a", "A", "NUMBER", "1", "RULE", ts(3) + 500_000L, null)));

        List<ClipTagResultRespVO> rows = service.getTagResultsByClipNosAndTagCode(List.of(CLIP_NO), "tag_a", null, null).get(0).getResults();

        assertEquals(String.valueOf(ts(4)), rows.get(0).getStartTime());
        assertEquals(String.valueOf(ts(4)), rows.get(0).getEndTime());
        assertEquals(String.valueOf(ts(1)), rows.get(1).getStartTime());
        assertNull(rows.get(1).getEndTime());
        assertEquals(String.valueOf(ts(5)), rows.get(2).getStartTime());
        assertEquals(String.valueOf(ts(3)), rows.get(3).getStartTime(), "等距取较早帧");
    }

    @Test
    void shouldAlignClipRowOutwardToFrameBoundaries() {
        stubBatchClipsExist(CLIP_NO);
        when(clipFrameRepository.selectByClipNos(List.of(CLIP_NO)))
                .thenReturn(List.of(clipFrame(CLIP_NO, frameIdsJson(1, 2, 3, 4, 5))));
        // start 落帧2/3之间 → 向外取帧2；end 落帧4/5之间 → 向外取帧5；未知 entity_type 防御同 CLIP
        when(tagSegmentRepository.selectTagResultRowsByClipNos(eq(List.of(CLIP_NO)), eq(List.of(pair("tag_a", null))), anyList()))
                .thenReturn(targetRows(
                        targetRow(CLIP_NO, "CLIP", null, "tag_a", "A", "NUMBER", "1", "RULE", ts(2) + 300_000L, ts(4) + 300_000L),
                        targetRow(CLIP_NO, "OTHER", "obj_2", "tag_a", "A", "NUMBER", "1", "RULE", ts(2) + 300_000L, ts(4) + 300_000L)));

        List<ClipTagResultRespVO> rows = service.getTagResultsByClipNosAndTagCode(List.of(CLIP_NO), "tag_a", null, null).get(0).getResults();

        assertEquals(String.valueOf(ts(2)), rows.get(0).getStartTime());
        assertEquals(String.valueOf(ts(5)), rows.get(0).getEndTime());
        assertEquals("CLIP", rows.get(0).getLevel());
        assertEquals(String.valueOf(ts(2)), rows.get(1).getStartTime());
        assertEquals(String.valueOf(ts(5)), rows.get(1).getEndTime());
        assertNull(rows.get(1).getLevel(), "未知 entity_type 派生 level 为 null");
    }

    @Test
    void shouldAlignNullClipBoundariesToClipEnds() {
        stubBatchClipsExist(CLIP_NO);
        when(clipFrameRepository.selectByClipNos(List.of(CLIP_NO)))
                .thenReturn(List.of(clipFrame(CLIP_NO, frameIdsJson(1, 2, 3, 4, 5))));
        when(tagSegmentRepository.selectTagResultRowsByClipNos(eq(List.of(CLIP_NO)), eq(List.of(pair("tag_a", null))), anyList()))
                .thenReturn(targetRows(targetRow(CLIP_NO, "CLIP", null, "tag_a", "A", "NUMBER", "1", "RULE", null, null)));

        List<ClipTagResultRespVO> rows = service.getTagResultsByClipNosAndTagCode(List.of(CLIP_NO), "tag_a", null, null).get(0).getResults();

        assertEquals(String.valueOf(ts(1)), rows.get(0).getStartTime(), "null start 退化为帧1");
        assertEquals(String.valueOf(ts(5)), rows.get(0).getEndTime(), "null end 退化为帧N");
    }

    @Test
    void shouldTreatBlankTagValueAsNoValueFilter() {
        stubBatchClipsExist(CLIP_NO);
        when(tagSegmentRepository.selectTagResultRowsByClipNos(eq(List.of(CLIP_NO)), eq(List.of(pair("tag_a", null))), anyList())).thenReturn(List.of());

        assertTrue(service.getTagResultsByClipNosAndTagCode(List.of(CLIP_NO), "tag_a", "", null).get(0).getResults().isEmpty());
        assertTrue(service.getTagResultsByClipNosAndTagCode(List.of(CLIP_NO), "tag_a", "   ", null).get(0).getResults().isEmpty());
        verify(tagSegmentRepository, times(2)).selectTagResultRowsByClipNos(eq(List.of(CLIP_NO)), eq(List.of(pair("tag_a", null))), anyList());
    }

    @Test
    void shouldTrimTagValueBeforePushDown() {
        stubBatchClipsExist(CLIP_NO);
        when(tagSegmentRepository.selectTagResultRowsByClipNos(eq(List.of(CLIP_NO)), eq(List.of(pair("tag_a", "v1"))), anyList())).thenReturn(List.of());

        service.getTagResultsByClipNosAndTagCode(List.of(CLIP_NO), "tag_a", " v1 ", null);

        verify(tagSegmentRepository).selectTagResultRowsByClipNos(eq(List.of(CLIP_NO)), eq(List.of(pair("tag_a", "v1"))), anyList());
    }

    @Test
    void shouldThrowSourceErrorCodeAndNeverDegradeOnTagResultsGuardedFailure() {
        stubBatchClipsExist(CLIP_NO);

        doReturn(GuardedResult.circuitOpen(SOURCE)).when(queryExecutor).executeGuarded(anyString(), any());
        assertEquals(10006, assertThrows(ServiceException.class,
                () -> service.getTagResultsByClipNosAndTagCode(List.of(CLIP_NO), "tag_a", null, null)).getCode());
        verifyNoInteractions(tagSegmentRepository);
    }

    @Test
    void shouldGroupTagResultsByClipNoInInputOrder() {
        String clipB = "E2520_0039";
        stubBatchClipsExist(CLIP_NO, clipB);
        when(clipFrameRepository.selectByClipNos(List.of(CLIP_NO, clipB))).thenReturn(List.of(
                clipFrame(CLIP_NO, frameIdsJson(1, 2, 3)),
                clipFrame(clipB, frameIdsJson(1, 2))));
        // 行交错返回，且两 clip 对齐帧不同：同一原始 ts(3) 在 A 落帧3、在 B 就近吸附到帧2
        when(tagSegmentRepository.selectTagResultRowsByClipNos(eq(List.of(CLIP_NO, clipB)), eq(List.of(pair("tag_a", null))), anyList()))
                .thenReturn(targetRows(
                        targetRow(clipB, "FRAME", "obj_1", "tag_a", "A", "NUMBER", "1", "RULE", ts(3), ts(3)),
                        targetRow(CLIP_NO, "FRAME", "obj_1", "tag_a", "A", "NUMBER", "1", "RULE", ts(3), ts(3)),
                        targetRow(clipB, "CLIP", null, "tag_a", "A", "NUMBER", "1", "RULE", ts(1), ts(2))));

        List<ClipTagResultsRespVO> respList = service.getTagResultsByClipNosAndTagCode(List.of(CLIP_NO, clipB), "tag_a", null, null);

        assertEquals(List.of(CLIP_NO, clipB), respList.stream().map(ClipTagResultsRespVO::getClipNo).toList(),
                "结果顺序与入参首次出现顺序一致");
        List<ClipTagResultRespVO> rowsA = respList.get(0).getResults();
        assertEquals(1, rowsA.size(), "各 clip 只组装自己的行，不跨 clip 串");
        assertEquals(String.valueOf(ts(3)), rowsA.get(0).getStartTime(), "A 有帧3，精确落帧");
        List<ClipTagResultRespVO> rowsB = respList.get(1).getResults();
        assertEquals(2, rowsB.size());
        assertEquals(String.valueOf(ts(2)), rowsB.get(0).getStartTime(), "B 无帧3，FRAME 行就近吸附到帧2");
        assertEquals(String.valueOf(ts(1)), rowsB.get(1).getStartTime());
        assertEquals(String.valueOf(ts(2)), rowsB.get(1).getEndTime());
    }

    @Test
    void shouldReturnEmptyResultsForExistingClipWithoutMatchingRows() {
        stubBatchClipsExist(CLIP_NO);
        when(clipFrameRepository.selectByClipNos(List.of(CLIP_NO)))
                .thenReturn(List.of(clipFrame(CLIP_NO, frameIdsJson(1))));
        when(tagSegmentRepository.selectTagResultRowsByClipNos(eq(List.of(CLIP_NO)), eq(List.of(pair("tag_a", null))), anyList())).thenReturn(List.of());

        List<ClipTagResultsRespVO> respList = service.getTagResultsByClipNosAndTagCode(List.of(CLIP_NO), "tag_a", null, null);

        assertEquals(1, respList.size());
        assertEquals(CLIP_NO, respList.get(0).getClipNo());
        assertTrue(respList.get(0).getResults().isEmpty(), "存在的 clip 无匹配行给空 results，不抛错");
    }

    @Test
    void shouldDedupeAndCapBatchTagResultClipNos() {
        String clipB = "E2520_0039";
        stubBatchClipsExist(CLIP_NO, clipB);
        when(clipFrameRepository.selectByClipNos(List.of(CLIP_NO, clipB))).thenReturn(List.of(
                clipFrame(CLIP_NO, frameIdsJson(1)),
                clipFrame(clipB, frameIdsJson(1))));
        when(tagSegmentRepository.selectTagResultRowsByClipNos(eq(List.of(CLIP_NO, clipB)), eq(List.of(pair("tag_a", null))), anyList())).thenReturn(List.of());

        // 重复项与空白项剔除，顺序保持首次出现
        List<ClipTagResultsRespVO> respList = service.getTagResultsByClipNosAndTagCode(Arrays.asList(CLIP_NO, clipB, CLIP_NO, " "), "tag_a", null, null);
        assertEquals(List.of(CLIP_NO, clipB), respList.stream().map(ClipTagResultsRespVO::getClipNo).toList());
        verify(tagSegmentRepository).selectTagResultRowsByClipNos(eq(List.of(CLIP_NO, clipB)), eq(List.of(pair("tag_a", null))), anyList());

        // 超上限 / 全空白 → 30010，且不得再触达明细源（前述成功路径只调过一次）
        List<String> tooMany = new ArrayList<>();
        for (int i = 0; i < 501; i++) {
            tooMany.add("C" + i);
        }
        assertEquals(30010, assertThrows(ServiceException.class,
                () -> service.getTagResultsByClipNosAndTagCode(tooMany, "tag_a", null, null)).getCode());
        assertEquals(30010, assertThrows(ServiceException.class,
                () -> service.getTagResultsByClipNosAndTagCode(List.of(" ", ""), "tag_a", null, null)).getCode());
        verify(tagSegmentRepository, times(1)).selectTagResultRowsByClipNos(any(), any(), anyList());
    }

    @Test
    void shouldAllowUpTo500TagResultClipNos() {
        List<String> clipNos = new ArrayList<>();
        List<ClipDO> clips = new ArrayList<>();
        for (int i = 0; i < 500; i++) {
            String no = "C" + i;
            clipNos.add(no);
            ClipDO clipDO = new ClipDO();
            clipDO.setClipNo(no);
            clips.add(clipDO);
        }
        when(clipRepository.selectByClipNos(anyList())).thenReturn(clips);
        when(tagSegmentRepository.selectTagResultRowsByClipNos(anyList(), eq(List.of(pair("tag_a", null))), anyList())).thenReturn(List.of());

        List<ClipTagResultsRespVO> respList = service.getTagResultsByClipNosAndTagCode(clipNos, "tag_a", null, null);

        assertEquals(500, respList.size(), "500 个 clipNo 达标放行（上限已从 50 提升到 500）");
    }

    // ==================== 标签结果明细：tagCode/tagValue 多组合 ====================

    @Test
    void shouldPushDownMultipleTagCodeValuePairsAsOrUnion() {
        stubBatchClipsExist(CLIP_NO);
        when(clipFrameRepository.selectByClipNos(List.of(CLIP_NO)))
                .thenReturn(List.of(clipFrame(CLIP_NO, frameIdsJson(1, 2, 3))));
        List<TagCodeValue> pairs = List.of(pair("tag_a", "v1"), pair("tag_b", null));
        when(tagSegmentRepository.selectTagResultRowsByClipNos(eq(List.of(CLIP_NO)), eq(pairs), anyList()))
                .thenReturn(targetRows(
                        targetRow(CLIP_NO, "FRAME", "obj_1", "tag_a", "A", "ENUM", "v1", "RULE", ts(1), ts(1)),
                        targetRow(CLIP_NO, "CLIP", null, "tag_b", "B", "ENUM", "v2", "RULE", ts(2), ts(3))));

        List<ClipTagResultRespVO> rows = service.getTagResultsByClipNosAndTagCode(List.of(CLIP_NO), null, null, pairs)
                .get(0).getResults();

        assertEquals(2, rows.size(), "组合间 OR 并集：两个 tagCode 的行都返回");
        assertEquals("tag_a", rows.get(0).getTagCode());
        assertEquals("v1", rows.get(0).getTagValue());
        assertEquals("tag_b", rows.get(1).getTagCode());
        assertEquals(String.valueOf(ts(1)), rows.get(0).getStartTime());
        assertEquals(String.valueOf(ts(2)), rows.get(1).getStartTime());
        assertEquals(String.valueOf(ts(3)), rows.get(1).getEndTime());
        verify(tagSegmentRepository).selectTagResultRowsByClipNos(eq(List.of(CLIP_NO)), eq(pairs), anyList());
    }

    @Test
    void shouldPushDownSameTagCodeWithDifferentValues() {
        stubBatchClipsExist(CLIP_NO);
        List<TagCodeValue> pairs = List.of(pair("tag_a", "v1"), pair("tag_a", "v2"));
        when(tagSegmentRepository.selectTagResultRowsByClipNos(eq(List.of(CLIP_NO)), eq(pairs), anyList()))
                .thenReturn(targetRows(
                        targetRow(CLIP_NO, "FRAME", "obj_1", "tag_a", "A", "ENUM", "v1", "RULE", ts(1), ts(1)),
                        targetRow(CLIP_NO, "FRAME", "obj_1", "tag_a", "A", "ENUM", "v2", "RULE", ts(2), ts(2))));

        List<ClipTagResultRespVO> rows = service.getTagResultsByClipNosAndTagCode(List.of(CLIP_NO), null, null, pairs)
                .get(0).getResults();

        assertEquals(2, rows.size(), "同 tagCode 不同 tagValue 的组合各自过滤，不互相覆盖");
        assertEquals("v1", rows.get(0).getTagValue());
        assertEquals("v2", rows.get(1).getTagValue());
        verify(tagSegmentRepository).selectTagResultRowsByClipNos(eq(List.of(CLIP_NO)), eq(pairs), anyList());
    }

    @Test
    void shouldFoldLegacyTagCodeIntoTagCodeValues() {
        stubBatchClipsExist(CLIP_NO);
        when(tagSegmentRepository.selectTagResultRowsByClipNos(eq(List.of(CLIP_NO)),
                eq(List.of(pair("tag_b", null), pair("tag_a", "v1"))), anyList())).thenReturn(List.of());

        service.getTagResultsByClipNosAndTagCode(List.of(CLIP_NO), "tag_a", "v1", List.of(pair("tag_b", null)));

        verify(tagSegmentRepository).selectTagResultRowsByClipNos(eq(List.of(CLIP_NO)),
                eq(List.of(pair("tag_b", null), pair("tag_a", "v1"))), anyList());
    }

    @Test
    void shouldIgnoreLegacyTagValueWhenTagCodeBlank() {
        stubBatchClipsExist(CLIP_NO);
        when(tagSegmentRepository.selectTagResultRowsByClipNos(eq(List.of(CLIP_NO)), eq(List.of(pair("tag_b", null))), anyList()))
                .thenReturn(List.of());

        service.getTagResultsByClipNosAndTagCode(List.of(CLIP_NO), " ", "v1", List.of(pair("tag_b", null)));

        verify(tagSegmentRepository).selectTagResultRowsByClipNos(eq(List.of(CLIP_NO)), eq(List.of(pair("tag_b", null))), anyList());
    }

    @Test
    void shouldDedupeAndTrimTagCodeValuePairs() {
        stubBatchClipsExist(CLIP_NO);
        when(tagSegmentRepository.selectTagResultRowsByClipNos(eq(List.of(CLIP_NO)),
                eq(List.of(pair("tag_a", "v1"), pair("tag_b", null))), anyList())).thenReturn(List.of());

        // 重复组合 / 空白变体 / 旧字段与列表重复 → 归一化去重，保持首次出现顺序
        service.getTagResultsByClipNosAndTagCode(List.of(CLIP_NO), "tag_a", "v1",
                Arrays.asList(pair(" tag_a ", " v1 "), pair("tag_a", "v1"), pair("tag_b", "  "), pair("tag_b", null)));

        verify(tagSegmentRepository).selectTagResultRowsByClipNos(eq(List.of(CLIP_NO)),
                eq(List.of(pair("tag_a", "v1"), pair("tag_b", null))), anyList());
    }

    @Test
    void shouldValidateTagCodeValuePairsBeforeAnyQuery() {
        // 组合全空（旧字段与列表同时为空）→ 30010
        assertEquals(30010, assertThrows(ServiceException.class,
                () -> service.getTagResultsByClipNosAndTagCode(List.of(CLIP_NO), null, null, null)).getCode());
        assertEquals(30010, assertThrows(ServiceException.class,
                () -> service.getTagResultsByClipNosAndTagCode(List.of(CLIP_NO), " ", "v1", List.of())).getCode());
        // 组合内空 tagCode / null 项 → 30010
        assertEquals(30010, assertThrows(ServiceException.class,
                () -> service.getTagResultsByClipNosAndTagCode(List.of(CLIP_NO), null, null,
                        List.of(pair("tag_a", null), pair(" ", "v1")))).getCode());
        assertEquals(30010, assertThrows(ServiceException.class,
                () -> service.getTagResultsByClipNosAndTagCode(List.of(CLIP_NO), null, null,
                        Arrays.asList(pair("tag_a", null), null))).getCode());
        // 超上限 100 → 30010
        List<TagCodeValue> tooMany = new ArrayList<>();
        for (int i = 0; i < 101; i++) {
            tooMany.add(pair("tag_" + i, null));
        }
        assertEquals(30010, assertThrows(ServiceException.class,
                () -> service.getTagResultsByClipNosAndTagCode(List.of(CLIP_NO), null, null, tooMany)).getCode());
        verifyNoInteractions(clipRepository, clipFrameRepository, queryExecutor, tagSegmentRepository);
    }

    @Test
    void shouldAllowUpTo100TagCodeValuePairs() {
        stubBatchClipsExist(CLIP_NO);
        List<TagCodeValue> pairs = new ArrayList<>();
        for (int i = 0; i < 100; i++) {
            pairs.add(pair("tag_" + i, null));
        }
        when(tagSegmentRepository.selectTagResultRowsByClipNos(eq(List.of(CLIP_NO)), eq(pairs), anyList())).thenReturn(List.of());

        List<ClipTagResultsRespVO> respList = service.getTagResultsByClipNosAndTagCode(List.of(CLIP_NO), null, null, pairs);

        assertEquals(1, respList.size());
        assertTrue(respList.get(0).getResults().isEmpty());
        verify(tagSegmentRepository).selectTagResultRowsByClipNos(eq(List.of(CLIP_NO)), eq(pairs), anyList());
    }

    // ==================== 完整分组键汇总（GET /clips/tagSummary/byFullGroupKey） ====================

    @Test
    void shouldSplitFullGroupByTargetId() {
        ClipTagSummaryFullGroupRespVO resp = service.assembleFullGroup(CLIP_NO, aligned(5),
                fullGroupSegments(
                        fullGroupRow("FRAME", "tag_a", "v1", "RULE", "obj_1", "标签A", "ENUM", ts(1), ts(2), 2L),
                        fullGroupRow("FRAME", "tag_a", "v1", "RULE", "obj_2", "标签A", "ENUM", ts(1), ts(2), 2L),
                        fullGroupUniverse(1, 2, 3, 4, 5)));

        assertEquals(2, resp.getGroups().size(), "同一标签值/来源、不同 target_id 必须拆成独立分组");
        assertEquals(List.of("obj_1", "obj_2"),
                resp.getGroups().stream().map(ClipTagSummaryFullGroupRespVO.TagGroupVO::getTargetId).toList());
        assertEquals("FRAME", resp.getGroups().get(0).getLevel());
        assertEquals("v1", resp.getGroups().get(0).getTagValue());
        assertFullGroupSegment(resp.getGroups().get(0).getSegments().get(0), 1, 2);
    }

    @Test
    void shouldMergeOverlappingSegmentsWithinFullGroup() {
        ClipTagSummaryFullGroupRespVO resp = service.assembleFullGroup(CLIP_NO, aligned(5),
                fullGroupSegments(
                        fullGroupRow("CLIP", "tag_a", "v1", "RULE", null, "标签A", "ENUM", ts(1), ts(3), null),
                        fullGroupRow("CLIP", "tag_a", "v1", "RULE", null, "标签A", "ENUM", ts(2), ts(5), null),
                        fullGroupUniverse(1, 2, 3, 4, 5)));

        assertEquals(1, resp.getGroups().size());
        assertEquals("CLIP", resp.getGroups().get(0).getLevel());
        assertEquals(1, resp.getGroups().get(0).getSegments().size(), "重叠区间必须合并为一段");
        assertFullGroupSegment(resp.getGroups().get(0).getSegments().get(0), 1, 5);
    }

    @Test
    void shouldFoldValuelessFullGroupValues() {
        ClipTagSummaryFullGroupRespVO resp = service.assembleFullGroup(CLIP_NO, aligned(5),
                fullGroupSegments(
                        fullGroupRow("CLIP", "tag_speed", "90", "RULE", null, "速度", "NUMBER", ts(1), ts(2), null),
                        fullGroupRow("CLIP", "tag_speed", "100", "RULE", null, "速度", "NUMBER", ts(3), ts(4), null),
                        fullGroupUniverse(1, 2, 3, 4, 5)));

        assertEquals(1, resp.getGroups().size(), "NUMBER 值折叠后同 code/来源应合并为一组");
        assertNull(resp.getGroups().get(0).getTagValue(), "NUMBER 不展示值");
        assertEquals("NUMBER", resp.getGroups().get(0).getValueType());
        assertEquals(1, resp.getGroups().get(0).getSegments().size());
        assertFullGroupSegment(resp.getGroups().get(0).getSegments().get(0), 1, 4);
    }

    @Test
    void shouldSplitFullGroupByLevel() {
        ClipTagSummaryFullGroupRespVO resp = service.assembleFullGroup(CLIP_NO, aligned(5),
                fullGroupSegments(
                        fullGroupRow("CLIP", "tag_a", "v1", "RULE", null, "标签A", "ENUM", ts(1), ts(3), null),
                        fullGroupRow("FRAME", "tag_a", "v1", "RULE", null, "标签A", "ENUM", ts(2), ts(4), 3L),
                        fullGroupUniverse(1, 2, 3, 4, 5)));

        assertEquals(2, resp.getGroups().size());
        assertEquals(List.of("CLIP", "FRAME"),
                resp.getGroups().stream().map(ClipTagSummaryFullGroupRespVO.TagGroupVO::getLevel).toList(),
                "同一完整分组键按 level 拆组，CLIP 在前、FRAME 在后");
    }

    @Test
    void shouldKeepNullTargetIdFullGroup() {
        ClipTagSummaryFullGroupRespVO resp = service.assembleFullGroup(CLIP_NO, aligned(5),
                fullGroupSegments(
                        fullGroupRow("CLIP", "tag_a", "v1", "RULE", null, "标签A", "ENUM", ts(1), ts(3), null),
                        fullGroupUniverse(1, 2, 3, 4, 5)));

        assertEquals(1, resp.getGroups().size());
        assertNull(resp.getGroups().get(0).getTargetId(), "clip 级无目标标签的 targetId 为 null");
        assertEquals("CLIP", resp.getGroups().get(0).getLevel());
    }

    @Test
    void shouldQueryFullGroupSegmentsWithCurrentMonthPartition() {
        stubClipExists();
        when(clipFrameRepository.selectByClipNo(CLIP_NO))
                .thenReturn(clipFrame("[\"" + ts(1) + "\",\"" + ts(2) + "\"]"));
        when(clipTagDateRepository.selectTagDateByClipNo(CLIP_NO)).thenReturn(null);
        when(tagSegmentRepository.selectTagSegmentsByFullGroupKey(eq(CLIP_NO), any(), anyList())).thenReturn(List.of());

        ClipTagSummaryFullGroupRespVO resp = service.getTagSummaryByFullGroupKey(CLIP_NO);

        ArgumentCaptor<List<CreateTimeWindow>> windowsCaptor = windowsCaptor();
        verify(tagSegmentRepository).selectTagSegmentsByFullGroupKey(eq(CLIP_NO), eq(Set.of()), windowsCaptor.capture());
        List<CreateTimeWindow> windows = windowsCaptor.getValue();
        assertEquals(1, windows.size(), "数仓无日期行时分区只有当月一个窗口");
        LocalDateTime expectedStart = YearMonth.now().atDay(1).atStartOfDay();
        assertEquals(expectedStart, windows.get(0).getStartInclusive(), "当月窗口左闭，起点为当月首日 00:00");
        assertEquals(expectedStart.plusMonths(1), windows.get(0).getEndExclusive(), "窗口左闭右开，止于下月首日");
        assertEquals(2, resp.getFrameCount());
        assertTrue(resp.getGroups().isEmpty());
    }

    @Test
    void shouldResolvePartitionWindowsFromWarehouseTagDates() {
        stubClipExists();
        when(clipFrameRepository.selectByClipNo(CLIP_NO))
                .thenReturn(clipFrame("[\"" + ts(1) + "\",\"" + ts(2) + "\"]"));
        YearMonth now = YearMonth.now();
        YearMonth first = now.minusMonths(2);
        // 乱序 + 同月重复日期：收敛为 {first, first+1, now} 三个相邻月 → 合并成一个窗口
        String tagDate = first.plusMonths(1).atDay(3) + "," + first.atDay(20) + "," + first.atDay(5);
        when(clipTagDateRepository.selectTagDateByClipNo(CLIP_NO)).thenReturn(tagDate);
        when(tagSegmentRepository.selectTagSegmentsByFullGroupKey(eq(CLIP_NO), any(), anyList())).thenReturn(List.of());

        service.getTagSummaryByFullGroupKey(CLIP_NO);

        verify(clipTagDateRepository).selectTagDateByClipNo(CLIP_NO);
        ArgumentCaptor<List<CreateTimeWindow>> windowsCaptor = windowsCaptor();
        verify(tagSegmentRepository).selectTagSegmentsByFullGroupKey(eq(CLIP_NO), eq(Set.of()), windowsCaptor.capture());
        List<CreateTimeWindow> windows = windowsCaptor.getValue();
        assertEquals(1, windows.size(), "相邻月必须合并为一个窗口（含当月兜底）");
        assertWindow(windows.get(0), first, now);
    }

    @Test
    void shouldSkipDirtyTagDateElementsAndKeepValidMonths() {
        stubClipExists();
        when(clipFrameRepository.selectByClipNo(CLIP_NO))
                .thenReturn(clipFrame("[\"" + ts(1) + "\",\"" + ts(2) + "\"]"));
        YearMonth now = YearMonth.now();
        YearMonth valid = now.minusMonths(3);
        // 脏元素（非日期 / 非法月份 / 空白）跳过，仅合法月份 + 当月进窗口
        String tagDate = "garbage," + valid.atDay(1) + ",2026-13-01,,  ";
        when(clipTagDateRepository.selectTagDateByClipNo(CLIP_NO)).thenReturn(tagDate);
        when(tagSegmentRepository.selectTagSegmentsByFullGroupKey(eq(CLIP_NO), any(), anyList())).thenReturn(List.of());

        service.getTagSummaryByFullGroupKey(CLIP_NO);

        ArgumentCaptor<List<CreateTimeWindow>> windowsCaptor = windowsCaptor();
        verify(tagSegmentRepository).selectTagSegmentsByFullGroupKey(eq(CLIP_NO), eq(Set.of()), windowsCaptor.capture());
        List<CreateTimeWindow> windows = windowsCaptor.getValue();
        assertEquals(2, windows.size(), "脏元素跳过后仅剩合法月份窗口 + 当月窗口");
        assertWindow(windows.get(0), valid, valid);
        assertWindow(windows.get(1), now, now);
    }

    @Test
    void shouldFallbackToCurrentMonthWhenTagDateBlank() {
        stubClipExists();
        when(clipFrameRepository.selectByClipNo(CLIP_NO))
                .thenReturn(clipFrame("[\"" + ts(1) + "\",\"" + ts(2) + "\"]"));
        when(tagSegmentRepository.selectTagSegmentsByFullGroupKey(eq(CLIP_NO), any(), anyList())).thenReturn(List.of());

        for (String tagDate : Arrays.asList("", "   ", ",,")) {
            when(clipTagDateRepository.selectTagDateByClipNo(CLIP_NO)).thenReturn(tagDate);
            service.getTagSummaryByFullGroupKey(CLIP_NO);
        }

        ArgumentCaptor<List<CreateTimeWindow>> windowsCaptor = windowsCaptor();
        verify(tagSegmentRepository, times(3)).selectTagSegmentsByFullGroupKey(eq(CLIP_NO), eq(Set.of()), windowsCaptor.capture());
        for (List<CreateTimeWindow> windows : windowsCaptor.getAllValues()) {
            assertEquals(1, windows.size(), "tag_date 空白或全空元素时兜底只有当月一个窗口");
            assertWindow(windows.get(0), YearMonth.now(), YearMonth.now());
        }
    }

    @Test
    void shouldNotFallbackWhenTagDateQueryFails() {
        stubClipExists();
        // ① 数仓日期汇总熔断打开 → 10006，不得发起后续任何查询（不做查库降级、不返回半成品数据）
        doReturn(GuardedResult.circuitOpen(SOURCE)).when(queryExecutor).executeGuarded(anyString(), any());
        assertEquals(10006, assertThrows(ServiceException.class,
                () -> service.getTagSummaryByFullGroupKey(CLIP_NO)).getCode());
        verifyNoInteractions(clipTagDateRepository, clipFrameRepository, tagSegmentRepository);
    }

    @Test
    void shouldMergeAdjacentMonthsAndAlwaysIncludeCurrentMonth() {
        stubClipExists();
        when(clipFrameRepository.selectByClipNo(CLIP_NO))
                .thenReturn(clipFrame("[\"" + ts(1) + "\",\"" + ts(2) + "\"]"));
        when(tagSegmentRepository.selectTagSegmentsByFullGroupKey(eq(CLIP_NO), any(), anyList())).thenReturn(List.of());
        YearMonth now = YearMonth.now();
        YearMonth first = now.minusMonths(12);
        // 故意乱序 + 同月重复日期 + 显式含当月：验证排序去重、相邻月合并与当月兜底
        String tagDate = first.atDay(10) + "," + first.minusMonths(1).atDay(1) + "," + first.plusMonths(2).atDay(1)
                + "," + first.atDay(20) + "," + now.atDay(1);
        when(clipTagDateRepository.selectTagDateByClipNo(CLIP_NO)).thenReturn(tagDate);

        service.getTagSummaryByFullGroupKey(CLIP_NO);

        ArgumentCaptor<List<CreateTimeWindow>> windowsCaptor = windowsCaptor();
        verify(tagSegmentRepository).selectTagSegmentsByFullGroupKey(eq(CLIP_NO), eq(Set.of()), windowsCaptor.capture());
        List<CreateTimeWindow> windows = windowsCaptor.getValue();
        assertEquals(3, windows.size(), "相邻月必须合并：前两月一个窗口，隔月各一个，当月去重后单独成窗口");
        assertWindow(windows.get(0), first.minusMonths(1), first);
        assertWindow(windows.get(1), first.plusMonths(2), first.plusMonths(2));
        assertWindow(windows.get(2), now, now);
    }

    @Test
    void shouldFallbackToCurrentMonthWhenAllTagDatesInvalid() {
        stubClipExists();
        when(clipFrameRepository.selectByClipNo(CLIP_NO))
                .thenReturn(clipFrame("[\"" + ts(1) + "\",\"" + ts(2) + "\"]"));
        when(tagSegmentRepository.selectTagSegmentsByFullGroupKey(eq(CLIP_NO), any(), anyList())).thenReturn(List.of());

        for (String tagDate : Arrays.asList("not-a-date", "garbage,2026-13-01,,  ", "2026-02-30")) {
            when(clipTagDateRepository.selectTagDateByClipNo(CLIP_NO)).thenReturn(tagDate);
            service.getTagSummaryByFullGroupKey(CLIP_NO);
        }

        ArgumentCaptor<List<CreateTimeWindow>> windowsCaptor = windowsCaptor();
        verify(tagSegmentRepository, times(3)).selectTagSegmentsByFullGroupKey(eq(CLIP_NO), eq(Set.of()), windowsCaptor.capture());
        for (List<CreateTimeWindow> windows : windowsCaptor.getAllValues()) {
            assertEquals(1, windows.size(), "tag_date 全脏时兜底只有当月一个窗口");
            assertWindow(windows.get(0), YearMonth.now(), YearMonth.now());
        }
    }

    // ==================== 测试脚手架 ====================

    // ==================== 分区窗口下推：其余单 clip 接口（口径同 byFullGroupKey） ====================

    /** first..now 相邻月（含当月兜底）合并成一个窗口的日期串 */
    private static String adjacentMonthsTagDate(YearMonth first) {
        return first.plusMonths(1).atDay(3) + "," + first.atDay(20);
    }

    @Test
    void shouldPushTimeWindowsToTagSegmentsInGeneralSummary() {
        stubClipExists();
        when(clipFrameRepository.selectByClipNo(CLIP_NO)).thenReturn(clipFrame(frameIdsJson(1, 2)));
        YearMonth now = YearMonth.now();
        YearMonth first = now.minusMonths(2);
        when(clipTagDateRepository.selectTagDateByClipNo(CLIP_NO)).thenReturn(adjacentMonthsTagDate(first));
        when(tagStatRepository.selectTagGroupsByClipNo(CLIP_NO, List.of(), List.of())).thenReturn(List.of());
        when(tagSegmentRepository.selectTagSegments(eq(CLIP_NO), any(), any(), anyList())).thenReturn(List.of());

        service.getTagSummary(CLIP_NO);

        verify(clipTagDateRepository, times(1)).selectTagDateByClipNo(CLIP_NO);
        ArgumentCaptor<List<CreateTimeWindow>> captor = windowsCaptor();
        verify(tagSegmentRepository).selectTagSegments(eq(CLIP_NO), any(), any(), captor.capture());
        List<CreateTimeWindow> windows = captor.getValue();
        assertEquals(1, windows.size(), "相邻月合并为一个窗口（含当月兜底）");
        assertWindow(windows.get(0), first, now);
    }

    @Test
    void shouldPushTimeWindowsToTagSegmentsInQualitySummary() {
        stubClipExists();
        when(clipFrameRepository.selectByClipNo(CLIP_NO)).thenReturn(clipFrame(frameIdsJson(1, 2)));
        when(tagStatCategoryTagRegistry.qualityTagCodes()).thenReturn(List.of("tag_a"));
        YearMonth now = YearMonth.now();
        YearMonth first = now.minusMonths(2);
        when(clipTagDateRepository.selectTagDateByClipNo(CLIP_NO)).thenReturn(adjacentMonthsTagDate(first));
        when(tagStatRepository.selectTagGroupsByClipNo(eq(CLIP_NO), any(), any())).thenReturn(List.of());
        when(tagSegmentRepository.selectTagSegments(eq(CLIP_NO), any(), any(), anyList())).thenReturn(List.of());

        service.getQualityTagSummary(CLIP_NO);

        verify(clipTagDateRepository, times(1)).selectTagDateByClipNo(CLIP_NO);
        ArgumentCaptor<List<CreateTimeWindow>> captor = windowsCaptor();
        verify(tagSegmentRepository).selectTagSegments(eq(CLIP_NO), any(), any(), captor.capture());
        List<CreateTimeWindow> windows = captor.getValue();
        assertEquals(1, windows.size());
        assertWindow(windows.get(0), first, now);
    }

    @Test
    void shouldPushTimeWindowsToTargetRows() {
        stubClipExists();
        when(clipFrameRepository.selectByClipNo(CLIP_NO)).thenReturn(clipFrame(frameIdsJson(1, 2)));
        YearMonth now = YearMonth.now();
        YearMonth first = now.minusMonths(2);
        when(clipTagDateRepository.selectTagDateByClipNo(CLIP_NO)).thenReturn(adjacentMonthsTagDate(first));
        when(tagSegmentRepository.selectTargetRows(eq(CLIP_NO), anyList())).thenReturn(List.of());

        service.getTargetList(CLIP_NO);

        verify(clipTagDateRepository, times(1)).selectTagDateByClipNo(CLIP_NO);
        ArgumentCaptor<List<CreateTimeWindow>> captor = windowsCaptor();
        verify(tagSegmentRepository).selectTargetRows(eq(CLIP_NO), captor.capture());
        List<CreateTimeWindow> windows = captor.getValue();
        assertEquals(1, windows.size());
        assertWindow(windows.get(0), first, now);
    }

    @Test
    void shouldPushTimeWindowsToTargetRowsByTargetId() {
        stubClipExists();
        when(clipFrameRepository.selectByClipNo(CLIP_NO)).thenReturn(clipFrame(frameIdsJson(1, 2)));
        YearMonth now = YearMonth.now();
        YearMonth first = now.minusMonths(2);
        when(clipTagDateRepository.selectTagDateByClipNo(CLIP_NO)).thenReturn(adjacentMonthsTagDate(first));
        when(tagSegmentRepository.selectTargetRowsByTargetId(eq(CLIP_NO), eq("obj_1"), anyList())).thenReturn(List.of());

        service.getTargetFrames(CLIP_NO, "obj_1");

        verify(clipTagDateRepository, times(1)).selectTagDateByClipNo(CLIP_NO);
        ArgumentCaptor<List<CreateTimeWindow>> captor = windowsCaptor();
        verify(tagSegmentRepository).selectTargetRowsByTargetId(eq(CLIP_NO), eq("obj_1"), captor.capture());
        List<CreateTimeWindow> windows = captor.getValue();
        assertEquals(1, windows.size());
        assertWindow(windows.get(0), first, now);
    }

    @Test
    void shouldPushTimeWindowsToClipIntervalsAndLoadDateOnce() {
        stubClipExists();
        when(clipFrameRepository.selectByClipNo(CLIP_NO)).thenReturn(clipFrame(frameIdsJson(1, 2, 3)));
        YearMonth now = YearMonth.now();
        YearMonth first = now.minusMonths(2);
        when(clipTagDateRepository.selectTagDateByClipNo(CLIP_NO)).thenReturn(adjacentMonthsTagDate(first));
        when(tagSegmentRepository.selectTagClipIntervals(eq(CLIP_NO), eq("tag_a"), eq("v1"), eq("RULE"), anyList()))
                .thenReturn(List.of());

        service.getTagFrames(CLIP_NO, "CLIP", "tag_a", "v1", "RULE", 1, 3);

        verify(clipTagDateRepository, times(1)).selectTagDateByClipNo(CLIP_NO);
        ArgumentCaptor<List<CreateTimeWindow>> captor = windowsCaptor();
        verify(tagSegmentRepository).selectTagClipIntervals(eq(CLIP_NO), eq("tag_a"), eq("v1"), eq("RULE"), captor.capture());
        List<CreateTimeWindow> windows = captor.getValue();
        assertEquals(1, windows.size());
        assertWindow(windows.get(0), first, now);
    }

    @Test
    void shouldPushTimeWindowsToFrameHitsAndLoadDateOnce() {
        stubClipExists();
        when(clipFrameRepository.selectByClipNo(CLIP_NO)).thenReturn(clipFrame(frameIdsJson(1, 2, 3)));
        YearMonth now = YearMonth.now();
        YearMonth first = now.minusMonths(2);
        when(clipTagDateRepository.selectTagDateByClipNo(CLIP_NO)).thenReturn(adjacentMonthsTagDate(first));
        when(tagSegmentRepository.selectTagFrames(eq(CLIP_NO), eq("tag_a"), eq("v1"), eq("RULE"), anyList()))
                .thenReturn(List.of());

        service.getTagFrames(CLIP_NO, "FRAME", "tag_a", "v1", "RULE", 1, 3);

        verify(clipTagDateRepository, times(1)).selectTagDateByClipNo(CLIP_NO);
        ArgumentCaptor<List<CreateTimeWindow>> captor = windowsCaptor();
        verify(tagSegmentRepository).selectTagFrames(eq(CLIP_NO), eq("tag_a"), eq("v1"), eq("RULE"), captor.capture());
        List<CreateTimeWindow> windows = captor.getValue();
        assertEquals(1, windows.size());
        assertWindow(windows.get(0), first, now);
    }

    @Test
    void shouldNotDegradeWhenTagFramesGuardFails() {
        stubClipExists();
        when(clipFrameRepository.selectByClipNo(CLIP_NO)).thenReturn(clipFrame(frameIdsJson(1, 2, 3)));
        // 日期窗口守卫熔断打开 → 10006，不得发起任何标签结果表查询（不做查库降级）
        doReturn(GuardedResult.circuitOpen(SOURCE)).when(queryExecutor).executeGuarded(anyString(), any());
        assertEquals(10006, assertThrows(ServiceException.class,
                () -> service.getTagFrames(CLIP_NO, "FRAME", "tag_a", "v1", "RULE", 1, 3)).getCode());
        verifyNoInteractions(tagSegmentRepository);
    }

    // ==================== 分区窗口下推：批量并集（batchByNo / tagResults） ====================

    @Test
    void shouldPushUnionTimeWindowsInBatchSummary() {
        String clipB = "E2520_0039";
        stubBatchClipsExist(CLIP_NO, clipB);
        when(clipFrameRepository.selectByClipNos(List.of(CLIP_NO, clipB))).thenReturn(List.of(
                clipFrame(CLIP_NO, frameIdsJson(1)), clipFrame(clipB, frameIdsJson(1))));
        when(tagStatRepository.selectTagGroupsByClipNos(List.of(CLIP_NO, clipB), List.of(), List.of())).thenReturn(List.of());
        YearMonth now = YearMonth.now();
        YearMonth a = now.minusMonths(4);
        YearMonth b = now.minusMonths(2);
        when(clipTagDateRepository.selectTagDateByClipNos(List.of(CLIP_NO, clipB))).thenReturn(List.of(
                new ClipTagDateDO(CLIP_NO, a.atDay(10).toString()),
                new ClipTagDateDO(clipB, b.atDay(10).toString())));
        when(tagSegmentRepository.selectTagSegmentsByClipNos(eq(List.of(CLIP_NO, clipB)), any(), anyList())).thenReturn(List.of());

        service.getTagSummaryBatch(List.of(CLIP_NO, clipB));

        verify(clipTagDateRepository, times(1)).selectTagDateByClipNos(List.of(CLIP_NO, clipB));
        verify(clipTagDateRepository, never()).selectTagDateByClipNo(anyString());
        ArgumentCaptor<List<CreateTimeWindow>> captor = windowsCaptor();
        verify(tagSegmentRepository).selectTagSegmentsByClipNos(eq(List.of(CLIP_NO, clipB)), any(), captor.capture());
        List<CreateTimeWindow> windows = captor.getValue();
        assertEquals(3, windows.size(), "并集 {now-4, now-2, now} 互不相邻 → 三个窗口");
        assertWindow(windows.get(0), a, a);
        assertWindow(windows.get(1), b, b);
        assertWindow(windows.get(2), now, now);
    }

    @Test
    void shouldMergeAdjacentMonthsAcrossClipsInBatchSummary() {
        String clipB = "E2520_0039";
        stubBatchClipsExist(CLIP_NO, clipB);
        when(clipFrameRepository.selectByClipNos(List.of(CLIP_NO, clipB))).thenReturn(List.of(
                clipFrame(CLIP_NO, frameIdsJson(1)), clipFrame(clipB, frameIdsJson(1))));
        when(tagStatRepository.selectTagGroupsByClipNos(List.of(CLIP_NO, clipB), List.of(), List.of())).thenReturn(List.of());
        YearMonth now = YearMonth.now();
        YearMonth first = now.minusMonths(2);
        when(clipTagDateRepository.selectTagDateByClipNos(List.of(CLIP_NO, clipB))).thenReturn(List.of(
                new ClipTagDateDO(CLIP_NO, first.atDay(10).toString()),
                new ClipTagDateDO(clipB, first.plusMonths(1).atDay(10).toString())));
        when(tagSegmentRepository.selectTagSegmentsByClipNos(eq(List.of(CLIP_NO, clipB)), any(), anyList())).thenReturn(List.of());

        service.getTagSummaryBatch(List.of(CLIP_NO, clipB));

        ArgumentCaptor<List<CreateTimeWindow>> captor = windowsCaptor();
        verify(tagSegmentRepository).selectTagSegmentsByClipNos(eq(List.of(CLIP_NO, clipB)), any(), captor.capture());
        List<CreateTimeWindow> windows = captor.getValue();
        assertEquals(1, windows.size(), "跨 clip 相邻月 {now-2, now-1, now} 合并为一个窗口");
        assertWindow(windows.get(0), first, now);
    }

    @Test
    void shouldUseQueryableClipsForBatchDateWindow() {
        String frameless = "E2520_0040";
        stubBatchClipsExist(CLIP_NO, frameless);
        when(clipFrameRepository.selectByClipNos(List.of(CLIP_NO, frameless))).thenReturn(List.of(
                clipFrame(CLIP_NO, frameIdsJson(1)), clipFrame(frameless, "[]")));
        when(tagStatRepository.selectTagGroupsByClipNos(List.of(CLIP_NO), List.of(), List.of())).thenReturn(List.of());
        when(clipTagDateRepository.selectTagDateByClipNos(List.of(CLIP_NO))).thenReturn(List.of());
        when(tagSegmentRepository.selectTagSegmentsByClipNos(eq(List.of(CLIP_NO)), any(), anyList())).thenReturn(List.of());

        service.getTagSummaryBatch(List.of(CLIP_NO, frameless));

        // 无对齐帧的 clip 不查 infra，其日期不进并集：日期 IN 清单只含有对齐帧的 clip
        verify(clipTagDateRepository).selectTagDateByClipNos(List.of(CLIP_NO));
        verify(tagSegmentRepository).selectTagSegmentsByClipNos(eq(List.of(CLIP_NO)), any(), anyList());
    }

    @Test
    void shouldFallbackToCurrentMonthWhenBatchTagDatesDirty() {
        String clipB = "E2520_0039";
        stubBatchClipsExist(CLIP_NO, clipB);
        when(clipFrameRepository.selectByClipNos(List.of(CLIP_NO, clipB))).thenReturn(List.of(
                clipFrame(CLIP_NO, frameIdsJson(1)), clipFrame(clipB, frameIdsJson(1))));
        when(tagStatRepository.selectTagGroupsByClipNos(List.of(CLIP_NO, clipB), List.of(), List.of())).thenReturn(List.of());
        // A 全脏、B 数仓缺行 → 并集仅当月
        when(clipTagDateRepository.selectTagDateByClipNos(List.of(CLIP_NO, clipB))).thenReturn(List.of(
                new ClipTagDateDO(CLIP_NO, "garbage,2026-13-01,,  ")));
        when(tagSegmentRepository.selectTagSegmentsByClipNos(eq(List.of(CLIP_NO, clipB)), any(), anyList())).thenReturn(List.of());

        service.getTagSummaryBatch(List.of(CLIP_NO, clipB));

        ArgumentCaptor<List<CreateTimeWindow>> captor = windowsCaptor();
        verify(tagSegmentRepository).selectTagSegmentsByClipNos(eq(List.of(CLIP_NO, clipB)), any(), captor.capture());
        List<CreateTimeWindow> windows = captor.getValue();
        assertEquals(1, windows.size(), "脏日期跳过 + 缺行兜底 → 仅当月一个窗口");
        assertWindow(windows.get(0), YearMonth.now(), YearMonth.now());
    }

    @Test
    void shouldNotDegradeWhenBatchSummaryGuardFails() {
        String clipB = "E2520_0039";
        stubBatchClipsExist(CLIP_NO, clipB);
        when(clipFrameRepository.selectByClipNos(List.of(CLIP_NO, clipB))).thenReturn(List.of(
                clipFrame(CLIP_NO, frameIdsJson(1)), clipFrame(clipB, frameIdsJson(1))));
        doReturn(GuardedResult.circuitOpen(SOURCE)).when(queryExecutor).executeGuarded(anyString(), any());
        assertEquals(10006, assertThrows(ServiceException.class,
                () -> service.getTagSummaryBatch(List.of(CLIP_NO, clipB))).getCode());
        verifyNoInteractions(tagStatRepository, tagSegmentRepository);
    }

    @Test
    void shouldPushUnionTimeWindowsInTagResults() {
        stubBatchClipsExist(CLIP_NO);
        when(clipFrameRepository.selectByClipNos(anyList())).thenReturn(List.of());
        YearMonth now = YearMonth.now();
        YearMonth first = now.minusMonths(2);
        when(clipTagDateRepository.selectTagDateByClipNos(List.of(CLIP_NO))).thenReturn(List.of(
                new ClipTagDateDO(CLIP_NO, adjacentMonthsTagDate(first))));
        when(tagSegmentRepository.selectTagResultRowsByClipNos(eq(List.of(CLIP_NO)), any(), anyList())).thenReturn(List.of());

        service.getTagResultsByClipNosAndTagCode(List.of(CLIP_NO), null, null, List.of(pair("tag_a", null)));

        verify(clipTagDateRepository, times(1)).selectTagDateByClipNos(List.of(CLIP_NO));
        verify(clipTagDateRepository, never()).selectTagDateByClipNo(anyString());
        ArgumentCaptor<List<CreateTimeWindow>> captor = windowsCaptor();
        verify(tagSegmentRepository).selectTagResultRowsByClipNos(eq(List.of(CLIP_NO)), any(), captor.capture());
        List<CreateTimeWindow> windows = captor.getValue();
        assertEquals(1, windows.size());
        assertWindow(windows.get(0), first, now);
    }

    @Test
    void shouldUseExistingClipsForTagResultsDateWindow() {
        String missing = "E2520_9999";
        stubBatchClipsExist(CLIP_NO);
        when(clipFrameRepository.selectByClipNos(anyList())).thenReturn(List.of());
        when(clipTagDateRepository.selectTagDateByClipNos(List.of(CLIP_NO))).thenReturn(List.of());
        when(tagSegmentRepository.selectTagResultRowsByClipNos(eq(List.of(CLIP_NO)), any(), anyList())).thenReturn(List.of());

        service.getTagResultsByClipNosAndTagCode(List.of(CLIP_NO, missing), null, null, List.of(pair("tag_a", null)));

        // 不存在的 clip 被剔除：日期 IN 清单只含存在的 clip（本接口无对齐帧的 clip 也查 infra，用 existing 全集）
        verify(clipTagDateRepository).selectTagDateByClipNos(List.of(CLIP_NO));
        verify(tagSegmentRepository).selectTagResultRowsByClipNos(eq(List.of(CLIP_NO)), any(), anyList());
    }

    @Test
    void shouldNotDegradeWhenTagResultsGuardFails() {
        stubBatchClipsExist(CLIP_NO);
        when(clipFrameRepository.selectByClipNos(anyList())).thenReturn(List.of());
        doReturn(GuardedResult.circuitOpen(SOURCE)).when(queryExecutor).executeGuarded(anyString(), any());
        assertEquals(10006, assertThrows(ServiceException.class,
                () -> service.getTagResultsByClipNosAndTagCode(List.of(CLIP_NO), null, null, List.of(pair("tag_a", null)))).getCode());
        verifyNoInteractions(tagSegmentRepository);
    }

    private void stubClipExists() {
        when(clipRepository.selectClipByClipNo(CLIP_NO)).thenReturn(new ClipDO());
    }

    /** 批量存在性校验桩：selectByClipNos 返回给定 clipNo 的 ClipDO 列表 */
    private void stubBatchClipsExist(String... clipNos) {
        List<ClipDO> clips = new ArrayList<>(clipNos.length);
        for (String clipNo : clipNos) {
            ClipDO clipDO = new ClipDO();
            clipDO.setClipNo(clipNo);
            clips.add(clipDO);
        }
        when(clipRepository.selectByClipNos(anyList())).thenReturn(clips);
    }

    /** 给②分组行 / ③段行打上 clipNo（批量链路 SQL 带出该列，Java 侧按它分桶） */
    private static TagGroupRow batchGroup(String clipNo, String tagCode, String tagName,
                                          String valueType, String tagValue, String resultSource) {
        TagGroupRow row = group(tagCode, tagName, valueType, tagValue, resultSource);
        row.setClipNo(clipNo);
        return row;
    }

    private static TagSegmentRow batchRow(TagSegmentRow row, String clipNo) {
        row.setClipNo(clipNo);
        return row;
    }

    private static TagGroupVO byCode(List<TagGroupVO> groupList, String tagCode) {
        return groupList.stream().filter(group -> tagCode.equals(group.getTagCode())).findFirst().orElseThrow();
    }

    private static void assertSegment(TagSegmentVO segment, int firstNo, int lastNo) {
        assertEquals(firstNo, segment.getFirstFrameNo());
        assertEquals(lastNo, segment.getLastFrameNo());
        assertEquals(String.valueOf(ts(firstNo)), segment.getFirstFrameTs(), "(ts, no) 必须成对一致");
        assertEquals(String.valueOf(ts(lastNo)), segment.getLastFrameTs(), "(ts, no) 必须成对一致");
    }

    /** 按帧标签段的断言：首尾帧号、(ts, no) 成对一致、段内标签名称列表（去重键序即 tagCode 序） */
    private static void assertSegment(SegmentVO segment, int firstNo, int lastNo, List<String> tagNames) {
        assertEquals(firstNo, segment.getFirstFrameNo());
        assertEquals(lastNo, segment.getLastFrameNo());
        assertEquals(String.valueOf(ts(firstNo)), segment.getFirstFrameTs(), "(ts, no) 必须成对一致");
        assertEquals(String.valueOf(ts(lastNo)), segment.getLastFrameTs(), "(ts, no) 必须成对一致");
        assertEquals(tagNames, segment.getTags().stream().map(ClipTargetFramesRespVO.TagVO::getTagName).toList(),
                "段内标签按去重键字典序");
    }

    private static void assertSegment(SegmentVO segment, int firstNo, int lastNo, List<String> tagNames, String message) {
        assertEquals(firstNo, segment.getFirstFrameNo(), message);
        assertEquals(lastNo, segment.getLastFrameNo(), message);
        assertEquals(String.valueOf(ts(firstNo)), segment.getFirstFrameTs(), "(ts, no) 必须成对一致");
        assertEquals(String.valueOf(ts(lastNo)), segment.getLastFrameTs(), "(ts, no) 必须成对一致");
        assertEquals(tagNames, segment.getTags().stream().map(ClipTargetFramesRespVO.TagVO::getTagName).toList(), message);
    }

    /** 对齐帧列表：帧号 k 的 ts = k * 1000 */
    private static long[] aligned(int count) {
        long[] frames = new long[count];
        for (int i = 0; i < count; i++) {
            frames[i] = ts(i + 1);
        }
        return frames;
    }

    /** 帧号 k 的 ts = 1.79e18 + k * 1e6（纳秒量级，帧距 1ms） */
    private static long ts(int frameNo) {
        return BASE_TS + frameNo * 1_000_000L;
    }

    /** 纳秒 ts 的毫秒表达（模拟数采人工链路写入 infra_tag_result 的 start_time / end_time） */
    private static long ms(long nanos) {
        return nanos / 1_000_000L;
    }

    private static List<TagGroupRow> groups(TagGroupRow... rows) {
        return List.of(rows);
    }

    /** 把单行 builder 与多行 builder（universe / isolatedFrameSegments）拼成一个入参列表 */
    private static List<TagSegmentRow> segments(Object... items) {
        List<TagSegmentRow> rows = new ArrayList<>();
        for (Object item : items) {
            if (item instanceof TagSegmentRow row) {
                rows.add(row);
            } else if (item instanceof Collection<?> collection) {
                for (Object element : collection) {
                    rows.add((TagSegmentRow) element);
                }
            } else {
                throw new IllegalArgumentException("不支持的段行类型：" + item);
            }
        }
        return rows;
    }

    private static TagGroupRow group(String tagCode, String tagName, String valueType, String tagValue, String resultSource) {
        return new TagGroupRow(null, tagCode, tagName, valueType, tagValue, resultSource);
    }

    private static TagSegmentRow frame(String tagCode, String gValue, String resultSource,
                                       long firstTs, long lastTs, long hitFrames) {
        return new TagSegmentRow(null, "FRAME", tagCode, gValue, resultSource, firstTs, lastTs, hitFrames);
    }

    private static TagSegmentRow clip(String tagCode, String gValue, String resultSource, Long firstTs, Long lastTs) {
        return new TagSegmentRow(null, "CLIP", tagCode, gValue, resultSource, firstTs, lastTs, null);
    }

    private static List<TagSegmentRow> universe(int... frameNos) {
        List<TagSegmentRow> rows = new ArrayList<>(frameNos.length);
        for (int frameNo : frameNos) {
            rows.add(universeRow(ts(frameNo)));
        }
        return rows;
    }

    private static List<TagSegmentRow> universeTs(long... timestamps) {
        List<TagSegmentRow> rows = new ArrayList<>(timestamps.length);
        for (long timestamp : timestamps) {
            rows.add(universeRow(timestamp));
        }
        return rows;
    }

    private static TagSegmentRow universeRow(long timestamp) {
        return new TagSegmentRow(null, "UNIVERSE", null, null, null, timestamp, timestamp, null);
    }

    /** 完整分组键段行（含 target_id 与组元数据） */
    private static TagSegmentFullGroupRow fullGroupRow(String lvl, String tagCode, String gValue, String resultSource,
                                                       String targetId, String tagName, String valueType,
                                                       Long firstTs, Long lastTs, Long hitFrames) {
        TagSegmentFullGroupRow row = new TagSegmentFullGroupRow();
        row.setLvl(lvl);
        row.setTagCode(tagCode);
        row.setGValue(gValue);
        row.setResultSource(resultSource);
        row.setTargetId(targetId);
        row.setTagName(tagName);
        row.setValueType(valueType);
        row.setFirstTs(firstTs);
        row.setLastTs(lastTs);
        row.setHitFrames(hitFrames);
        return row;
    }

    private static List<TagSegmentFullGroupRow> fullGroupUniverse(int... frameNos) {
        List<TagSegmentFullGroupRow> rows = new ArrayList<>(frameNos.length);
        for (int frameNo : frameNos) {
            rows.add(fullGroupRow("UNIVERSE", null, null, null, null, null, null, ts(frameNo), ts(frameNo), null));
        }
        return rows;
    }

    /** 把单行与多行（fullGroupUniverse 等）拼成一个完整分组键段行列表 */
    private static List<TagSegmentFullGroupRow> fullGroupSegments(Object... items) {
        List<TagSegmentFullGroupRow> rows = new ArrayList<>();
        for (Object item : items) {
            if (item instanceof TagSegmentFullGroupRow row) {
                rows.add(row);
            } else if (item instanceof Collection<?> collection) {
                for (Object element : collection) {
                    rows.add((TagSegmentFullGroupRow) element);
                }
            } else {
                throw new IllegalArgumentException("不支持的段行类型：" + item);
            }
        }
        return rows;
    }

    private static void assertFullGroupSegment(ClipTagSummaryFullGroupRespVO.TagSegmentVO segment,
                                               int firstNo, int lastNo) {
        assertEquals(firstNo, segment.getFirstFrameNo());
        assertEquals(lastNo, segment.getLastFrameNo());
        assertEquals(String.valueOf(ts(firstNo)), segment.getFirstFrameTs(), "(ts, no) 必须成对一致");
        assertEquals(String.valueOf(ts(lastNo)), segment.getLastFrameTs(), "(ts, no) 必须成对一致");
    }

    /** 捕获下推给 Mapper 的分区窗口列表（List 泛型擦除，只能裸转换） */
    @SuppressWarnings("unchecked")
    private static ArgumentCaptor<List<CreateTimeWindow>> windowsCaptor() {
        return ArgumentCaptor.forClass(List.class);
    }

    /** 断言窗口覆盖月份闭区间 [startMonth, endMonthInclusive]，且为左闭右开 */
    private static void assertWindow(CreateTimeWindow window, YearMonth startMonth, YearMonth endMonthInclusive) {
        assertEquals(startMonth.atDay(1).atStartOfDay(), window.getStartInclusive(),
                "窗口起点必须为 " + startMonth + " 首日 00:00");
        assertEquals(endMonthInclusive.plusMonths(1).atDay(1).atStartOfDay(), window.getEndExclusive(),
                "窗口终点必须为 " + endMonthInclusive + " 次月首日 00:00（左闭右开）");
    }

    /**
     * 构造 {@code count} 条互不相邻的单帧 FRAME 段（落在奇数帧号上），用于触发截断；
     * 每条 hitFrames=1 与帧号跨度自洽（配合 {@link #oddUniverse}），不会触发哨兵 WARN。
     */
    private static List<TagSegmentRow> isolatedFrameSegments(String tagCode, String gValue, String resultSource, int count) {
        List<TagSegmentRow> rows = new ArrayList<>(count);
        for (int i = 0; i < count; i++) {
            int frameNo = 2 * i + 1;
            rows.add(frame(tagCode, gValue, resultSource, ts(frameNo), ts(frameNo), 1));
        }
        return rows;
    }

    /** 与 {@link #isolatedFrameSegments} 配套的 U 全集（奇数帧），使空洞只落在偶数帧上 */
    private static List<TagSegmentRow> oddUniverse(int count) {
        int[] frameNos = new int[count];
        for (int i = 0; i < count; i++) {
            frameNos[i] = 2 * i + 1;
        }
        return universe(frameNos);
    }

    private static List<TargetRow> targetRows(TargetRow... rows) {
        return List.of(rows);
    }

    private static TagCodeValue pair(String tagCode, String tagValue) {
        return new TagCodeValue(tagCode, tagValue);
    }

    private static TargetRow targetRow(String entityType, String targetId, String tagCode, String tagName,
                                       String valueType, String tagValue, String resultSource,
                                       Long startTime, Long endTime) {
        return new TargetRow(null, entityType, targetId, tagCode, tagName, valueType, tagValue, resultSource,
                startTime, endTime);
    }

    /** 批量链路明细行：带 clipNo（SQL 带出 entity_id 作 clipNo 列，Java 侧按它分桶） */
    private static TargetRow targetRow(String clipNo, String entityType, String targetId, String tagCode, String tagName,
                                       String valueType, String tagValue, String resultSource,
                                       Long startTime, Long endTime) {
        TargetRow row = targetRow(entityType, targetId, tagCode, tagName, valueType, tagValue, resultSource,
                startTime, endTime);
        row.setClipNo(clipNo);
        return row;
    }

    private static ClipFrameDO clipFrame(String frameIdsJson) {
        return clipFrame(CLIP_NO, frameIdsJson);
    }

    private static ClipFrameDO clipFrame(String clipNo, String frameIdsJson) {
        ClipFrameDO clipFrame = new ClipFrameDO();
        clipFrame.setClipNo(clipNo);
        clipFrame.setFrameIds(frameIdsJson);
        return clipFrame;
    }

    /** 按帧号构造 dm_clip_frame.frame_ids 的 jsonb 数组文本（元素为纳秒 ts 字符串） */
    private static String frameIdsJson(int... frameNos) {
        StringBuilder json = new StringBuilder("[");
        for (int i = 0; i < frameNos.length; i++) {
            if (i > 0) {
                json.append(',');
            }
            json.append('"').append(ts(frameNos[i])).append('"');
        }
        return json.append(']').toString();
    }

    private void inject(String fieldName, Object value) {
        try {
            java.lang.reflect.Field field = ClipTagSummaryServiceImpl.class.getDeclaredField(fieldName);
            field.setAccessible(true);
            field.set(service, value);
        } catch (ReflectiveOperationException e) {
            throw new IllegalStateException(e);
        }
    }
}

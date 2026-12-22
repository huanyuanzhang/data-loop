package com.deepway.adc.datamini.service.adapter.metadata;

import com.deepway.adc.datamini.controller.vo.clip.DatasetRefReqVO;
import com.deepway.adc.datamini.controller.vo.clip.GtPreheatStatusConditionReqVO;
import com.deepway.adc.datamini.controller.vo.clip.MetadataFilterReqVO;
import org.junit.jupiter.api.Test;

import java.util.Arrays;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;

/**
 * MetadataQueryBuilder 查询条件构建测试（重点：taskTypeList/taskType → label_status 条件）。
 */
class MetadataQueryBuilderTest {

    private final MetadataQueryBuilder builder = new MetadataQueryBuilder();

    @Test
    void shouldFallbackToSingleTaskType() {
        MetadataFilterReqVO filter = new MetadataFilterReqVO();
        filter.setTaskType("traffic_light");

        Map<String, Object> conditions = builder.buildConditions(filter, null, null);

        assertEquals(List.of("traffic_light"), conditions.get("labelStatusProjects"));
        assertEquals(List.of("$.traffic_light"), conditions.get("labelStatusPaths"));
        assertNull(conditions.get("labelStatusNoLabel"));
    }

    @Test
    void shouldPreferTaskTypeListOverTaskType() {
        MetadataFilterReqVO filter = new MetadataFilterReqVO();
        filter.setTaskType("traffic_light");
        filter.setTaskTypeList(List.of("3d_fusion"));

        Map<String, Object> conditions = builder.buildConditions(filter, null, null);

        assertEquals(List.of("3d_fusion"), conditions.get("labelStatusProjects"));
        assertEquals(List.of("$.3d_fusion"), conditions.get("labelStatusPaths"));
        assertNull(conditions.get("labelStatusNoLabel"));
    }

    @Test
    void shouldFallbackToTaskTypeWhenListHasNoValidValue() {
        MetadataFilterReqVO filter = new MetadataFilterReqVO();
        filter.setTaskType("traffic_light");
        filter.setTaskTypeList(List.of(" ", ""));

        Map<String, Object> conditions = builder.buildConditions(filter, null, null);

        assertEquals(List.of("traffic_light"), conditions.get("labelStatusProjects"));
        assertEquals(List.of("$.traffic_light"), conditions.get("labelStatusPaths"));
    }

    @Test
    void shouldBuildOrConditionsForMixedList() {
        MetadataFilterReqVO filter = new MetadataFilterReqVO();
        filter.setTaskTypeList(List.of("no_label", "3d_fusion", "traffic_light"));

        Map<String, Object> conditions = builder.buildConditions(filter, null, null);

        assertEquals(Boolean.TRUE, conditions.get("labelStatusNoLabel"));
        assertEquals(List.of("3d_fusion", "traffic_light"), conditions.get("labelStatusProjects"));
        assertEquals(List.of("$.3d_fusion", "$.traffic_light"), conditions.get("labelStatusPaths"));
    }

    @Test
    void shouldDeduplicateAndTrimTaskTypeListValues() {
        MetadataFilterReqVO filter = new MetadataFilterReqVO();
        filter.setTaskTypeList(List.of(" 3d_fusion ", "3d_fusion", "NO_LABEL"));

        Map<String, Object> conditions = builder.buildConditions(filter, null, null);

        assertEquals(Boolean.TRUE, conditions.get("labelStatusNoLabel"));
        assertEquals(List.of("3d_fusion"), conditions.get("labelStatusProjects"));
        assertEquals(List.of("$.3d_fusion"), conditions.get("labelStatusPaths"));
    }

    @Test
    void shouldNotRenderLabelConditionWhenAllValuesBlank() {
        MetadataFilterReqVO filter = new MetadataFilterReqVO();
        filter.setTaskType("  ");
        filter.setTaskTypeList(List.of(" "));

        Map<String, Object> conditions = builder.buildConditions(filter, null, null);

        assertFalse(conditions.containsKey("labelStatusNoLabel"));
        assertFalse(conditions.containsKey("labelStatusProjects"));
        assertFalse(conditions.containsKey("labelStatusPaths"));
    }

    @Test
    void shouldMarkClipNoExactWhenFullClipIdLength() {
        MetadataFilterReqVO filter = new MetadataFilterReqVO();
        filter.setClipNo("  " + "c".repeat(60) + " ");

        Map<String, Object> conditions = builder.buildConditions(filter, null, null);

        assertEquals("c".repeat(60), conditions.get("clipNoFilter"));
        assertEquals(Boolean.TRUE, conditions.get("clipNoExact"));
    }

    @Test
    void shouldKeepClipNoFuzzyWhenPartialClipNo() {
        MetadataFilterReqVO filter = new MetadataFilterReqVO();
        filter.setClipNo(" E2520_0038 ");

        Map<String, Object> conditions = builder.buildConditions(filter, null, null);

        assertEquals("E2520_0038", conditions.get("clipNoFilter"));
        assertEquals(Boolean.FALSE, conditions.get("clipNoExact"));
    }

    @Test
    void shouldNormalizeClipNosTrimBlankDedupe() {
        MetadataFilterReqVO filter = new MetadataFilterReqVO();
        filter.setClipNos(Arrays.asList(" clip_A ", "clip_B", "", "  ", "clip_A", null, "clip_C"));

        Map<String, Object> conditions = builder.buildConditions(filter, null, null);

        assertEquals(List.of("clip_A", "clip_B", "clip_C"), conditions.get("clipNos"));
    }

    @Test
    void shouldSkipClipNosWhenAllBlank() {
        MetadataFilterReqVO filter = new MetadataFilterReqVO();
        filter.setClipNos(List.of("", "   "));

        Map<String, Object> conditions = builder.buildConditions(filter, null, null);

        assertFalse(conditions.containsKey("clipNos"));
    }

    @Test
    void shouldRenderOnlyNoLabelForNoLabelEntry() {
        MetadataFilterReqVO filter = new MetadataFilterReqVO();
        filter.setTaskTypeList(List.of("no_label"));

        Map<String, Object> conditions = builder.buildConditions(filter, null, null);

        assertEquals(Boolean.TRUE, conditions.get("labelStatusNoLabel"));
        assertFalse(conditions.containsKey("labelStatusProjects"));
        assertFalse(conditions.containsKey("labelStatusPaths"));
    }

    // ==================== dataset 预热状态条件 ====================

    @Test
    void shouldPutPreheatStatusConditionsWhenDatasetCarriesThem() {
        DatasetRefReqVO dataset = new DatasetRefReqVO();
        dataset.setDatasetId(42L);
        dataset.setVersionId(7L);
        dataset.setClipPreheatStatusList(List.of("PENDING", "RUNNING"));
        GtPreheatStatusConditionReqVO gtOcc = new GtPreheatStatusConditionReqVO();
        gtOcc.setLabelType("occ");
        gtOcc.setStatuses(List.of("RUNNING"));
        GtPreheatStatusConditionReqVO gtOd = new GtPreheatStatusConditionReqVO();
        gtOd.setLabelType("od");
        gtOd.setStatuses(List.of("PENDING", "FAILED"));
        dataset.setGtPreheatStatusList(List.of(gtOcc, gtOd));

        Map<String, Object> conditions = builder.buildConditions(new MetadataFilterReqVO(), null, dataset);

        assertEquals(List.of("PENDING", "RUNNING"), conditions.get("clipPreheatStatusList"));
        assertEquals(List.of(gtOcc, gtOd), conditions.get("gtPreheatStatusList"));
        assertEquals(42L, conditions.get("datasetId"));
        assertEquals(7L, conditions.get("versionId"));
    }

    @Test
    void shouldNotPutPreheatStatusWhenDatasetOrListsMissing() {
        Map<String, Object> noDataset = builder.buildConditions(new MetadataFilterReqVO(), null, null);
        assertFalse(noDataset.containsKey("clipPreheatStatusList"));
        assertFalse(noDataset.containsKey("gtPreheatStatusList"));

        DatasetRefReqVO noId = new DatasetRefReqVO();
        noId.setClipPreheatStatusList(List.of("READY"));
        Map<String, Object> noIdConditions = builder.buildConditions(new MetadataFilterReqVO(), null, noId);
        assertFalse(noIdConditions.containsKey("clipPreheatStatusList"));
        assertFalse(noIdConditions.containsKey("gtPreheatStatusList"));

        DatasetRefReqVO emptyLists = new DatasetRefReqVO();
        emptyLists.setDatasetId(42L);
        emptyLists.setClipPreheatStatusList(List.of());
        emptyLists.setGtPreheatStatusList(List.of());
        Map<String, Object> emptyConditions = builder.buildConditions(new MetadataFilterReqVO(), null, emptyLists);
        assertFalse(emptyConditions.containsKey("clipPreheatStatusList"));
        assertFalse(emptyConditions.containsKey("gtPreheatStatusList"));
    }

    // ==================== dataset 版本增量条件 ====================

    @Test
    void shouldPutVersionReleaseTimeOnlyWhenIncrementOnly() {
        DatasetRefReqVO dataset = new DatasetRefReqVO();
        dataset.setDatasetId(42L);
        dataset.setOnlyVersionIncrement(true);
        dataset.setVersionReleaseTime(" 2026-11-08 10:00:00 ");

        Map<String, Object> conditions = builder.buildConditions(new MetadataFilterReqVO(), null, dataset);
        assertEquals("2026-11-08 10:00:00", conditions.get("versionReleaseTime"));

        dataset.setOnlyVersionIncrement(false);
        assertFalse(builder.buildConditions(new MetadataFilterReqVO(), null, dataset)
                .containsKey("versionReleaseTime"));

        dataset.setOnlyVersionIncrement(null);
        assertFalse(builder.buildConditions(new MetadataFilterReqVO(), null, dataset)
                .containsKey("versionReleaseTime"));

        // 增量标记为 true 但发布为空：不携带条件（接口层 @AssertTrue 已拦截，此处为构建器兜底）
        dataset.setOnlyVersionIncrement(true);
        dataset.setVersionReleaseTime(" ");
        assertFalse(builder.buildConditions(new MetadataFilterReqVO(), null, dataset)
                .containsKey("versionReleaseTime"));

        // datasetId 为空时 dataset 子查询不生效，增量条件也不得携带
        dataset.setDatasetId(null);
        dataset.setVersionReleaseTime("2026-11-08 10:00:00");
        assertFalse(builder.buildConditions(new MetadataFilterReqVO(), null, dataset)
                .containsKey("versionReleaseTime"));
    }
}

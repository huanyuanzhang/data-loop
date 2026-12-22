package com.deepway.adc.datamini.service.support;

import com.deepway.adc.datamini.config.TagStatProperties;
import com.deepway.adc.datamini.dal.dataobject.tag.TagCategoryDO;
import com.deepway.adc.datamini.repository.tag.TagCategoryRepository;
import com.deepway.adc.datamini.repository.tag.TagDefinitionRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.lang.reflect.Field;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/**
 * 统计目录集合注册表：排除清单与质量标签清单的子树展开、排序去重、TTL 缓存与失败保留快照。
 */
class TagStatCategoryTagRegistryTest {

    private TagStatProperties properties;
    private TagCategoryRepository tagCategoryRepository;
    private TagDefinitionRepository tagDefinitionRepository;
    private TagStatCategoryTagRegistry registry;

    @BeforeEach
    void setUp() throws Exception {
        properties = new TagStatProperties();
        tagCategoryRepository = mock(TagCategoryRepository.class);
        tagDefinitionRepository = mock(TagDefinitionRepository.class);
        registry = new TagStatCategoryTagRegistry();
        setField(registry, "tagStatProperties", properties);
        setField(registry, "tagCategoryRepository", tagCategoryRepository);
        setField(registry, "tagDefinitionRepository", tagDefinitionRepository);
    }

    @Test
    void shouldExpandBothSetsToSortedTagCodesAndCacheWithinTtl() {
        properties.setExcludedCategoryCodes(List.of("cate_clip_metric"));
        properties.setQualityCategoryCodes(List.of("cate_clip_metric"));
        properties.setExclusionRefreshIntervalSeconds(300);
        when(tagCategoryRepository.selectByCode("cate_clip_metric")).thenReturn(category("cate_clip_metric"));
        when(tagDefinitionRepository.selectTagCodesByCategoryPath("cate_clip_metric"))
                .thenReturn(List.of("tag_metric_b", "tag_metric_a"));

        assertEquals(List.of("tag_metric_a", "tag_metric_b"), registry.excludedTagCodes(),
                "子树展开结果必须去重且按 tagCode 升序（SQL 参数顺序稳定）");
        assertEquals(List.of("tag_metric_a", "tag_metric_b"), registry.qualityTagCodes(),
                "质量标签清单与排除清单来自同一份目录配置时应一致");
        assertEquals(List.of("tag_metric_a", "tag_metric_b"), registry.qualityTagCodes(),
                "TTL 内重复访问走缓存");
        verify(tagCategoryRepository, times(1)).selectByCode("cate_clip_metric");
        verify(tagDefinitionRepository, times(1)).selectTagCodesByCategoryPath("cate_clip_metric");
    }

    @Test
    void shouldKeepSetsIndependentWhenCategoriesDiffer() {
        properties.setExcludedCategoryCodes(List.of("cate_clip_metric"));
        properties.setQualityCategoryCodes(List.of("cate_clip_quality"));
        when(tagCategoryRepository.selectByCode("cate_clip_metric")).thenReturn(category("cate_clip_metric"));
        when(tagDefinitionRepository.selectTagCodesByCategoryPath("cate_clip_metric"))
                .thenReturn(List.of("tag_metric_a"));
        when(tagCategoryRepository.selectByCode("cate_clip_quality")).thenReturn(category("cate_clip_quality"));
        when(tagDefinitionRepository.selectTagCodesByCategoryPath("cate_clip_quality"))
                .thenReturn(List.of("tag_quality_a"));

        assertEquals(List.of("tag_metric_a"), registry.excludedTagCodes());
        assertEquals(List.of("tag_quality_a"), registry.qualityTagCodes());
    }

    @Test
    void shouldSkipUnknownOrBlankCategoryAndKeepResolvedOnes() {
        properties.setExcludedCategoryCodes(List.of("cate_missing", " ", "cate_clip_metric"));
        when(tagCategoryRepository.selectByCode("cate_missing")).thenReturn(null);
        when(tagCategoryRepository.selectByCode("cate_clip_metric")).thenReturn(category("cate_clip_metric"));
        when(tagDefinitionRepository.selectTagCodesByCategoryPath("cate_clip_metric"))
                .thenReturn(List.of("tag_metric_a"));

        assertEquals(List.of("tag_metric_a"), registry.excludedTagCodes(),
                "不存在的目录跳过，不影响其余目录展开");
    }

    @Test
    void shouldReturnEmptyWithoutQueryingWhenNoCategoryConfigured() {
        properties.setExcludedCategoryCodes(List.of());
        properties.setQualityCategoryCodes(List.of());

        assertEquals(List.of(), registry.excludedTagCodes());
        assertEquals(List.of(), registry.qualityTagCodes());
        verifyNoInteractions(tagCategoryRepository, tagDefinitionRepository);
    }

    @Test
    void shouldReloadImmediatelyOnceConfigAddedAfterEmptyReturns() {
        // 空配置不占用加载时间戳：配置补齐后下一次调用必须立即展开，而不是等 TTL
        properties.setExcludedCategoryCodes(List.of());
        assertEquals(List.of(), registry.excludedTagCodes());

        properties.setQualityCategoryCodes(List.of("cate_clip_metric"));
        when(tagCategoryRepository.selectByCode("cate_clip_metric")).thenReturn(category("cate_clip_metric"));
        when(tagDefinitionRepository.selectTagCodesByCategoryPath("cate_clip_metric"))
                .thenReturn(List.of("tag_metric_a"));

        assertEquals(List.of("tag_metric_a"), registry.qualityTagCodes());
    }

    @Test
    void shouldKeepPreviousSnapshotWhenOneSetFailsToReload() {
        properties.setExcludedCategoryCodes(List.of("cate_clip_metric"));
        properties.setQualityCategoryCodes(List.of("cate_clip_quality"));
        properties.setExclusionRefreshIntervalSeconds(0);
        when(tagCategoryRepository.selectByCode("cate_clip_metric")).thenReturn(category("cate_clip_metric"));
        when(tagDefinitionRepository.selectTagCodesByCategoryPath("cate_clip_metric"))
                .thenReturn(List.of("tag_metric_a"));
        when(tagCategoryRepository.selectByCode("cate_clip_quality")).thenReturn(category("cate_clip_quality"));
        when(tagDefinitionRepository.selectTagCodesByCategoryPath("cate_clip_quality"))
                .thenReturn(List.of("tag_quality_a"));
        assertEquals(List.of("tag_metric_a"), registry.excludedTagCodes());

        // TTL=0 使每次访问都重载；排除目录查询失败 → 排除清单保留上一份快照，质量清单正常更新
        when(tagCategoryRepository.selectByCode("cate_clip_metric"))
                .thenThrow(new RuntimeException("PG unavailable"));
        when(tagDefinitionRepository.selectTagCodesByCategoryPath("cate_clip_quality"))
                .thenReturn(List.of("tag_quality_b"));

        assertEquals(List.of("tag_metric_a"), registry.excludedTagCodes(),
                "单个集合加载失败必须保留该集合的上一份快照");
        assertEquals(List.of("tag_quality_b"), registry.qualityTagCodes(),
                "一个集合失败不影响另一集合刷新");
    }

    private static TagCategoryDO category(String categoryPath) {
        TagCategoryDO category = new TagCategoryDO();
        category.setCategoryPath(categoryPath);
        return category;
    }

    private static void setField(Object target, String name, Object value) throws Exception {
        Field field = target.getClass().getDeclaredField(name);
        field.setAccessible(true);
        field.set(target, value);
    }
}

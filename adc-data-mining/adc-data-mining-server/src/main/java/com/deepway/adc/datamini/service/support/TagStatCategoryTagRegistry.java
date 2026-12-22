package com.deepway.adc.datamini.service.support;

import com.deepway.adc.datamini.config.TagStatProperties;
import com.deepway.adc.datamini.dal.dataobject.tag.TagCategoryDO;
import com.deepway.adc.datamini.repository.tag.TagCategoryRepository;
import com.deepway.adc.datamini.repository.tag.TagDefinitionRepository;
import jakarta.annotation.Resource;
import lombok.extern.slf4j.Slf4j;
import org.apache.commons.lang3.StringUtils;
import org.springframework.stereotype.Component;

import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;

/**
 * 标签统计目录集合注册表 — 把配置的目录编码展开为「该目录及全部子孙目录」下的叶子 tagCode 清单
 * <p>
 * 数仓分组统计表 {@code v_tag_code_stat_clip_di} 只有叶子 tag_code，没有目录路径列，跨数据源无法 join，
 * 因此由应用侧经标签目录（{@code infra_tag_category} 物化路径）与标签定义（{@code infra_tag_definition}）
 * 展开子树后，以 {@code tag_code IN / NOT IN} 下推到统计 SQL。
 * <p>
 * 维护两份集合，共用同一份 TTL 快照：
 * <ul>
 *   <li>{@link #excludedTagCodes()}：不参与标签统计的目录（配置 {@code excluded-category-codes}）</li>
 *   <li>{@link #qualityTagCodes()}：质量标签汇总的数据范围（配置 {@code quality-category-codes}）</li>
 * </ul>
 * 目录/标签定义仅在标签树发布时变更，访问时按 TTL 惰性刷新（不引入 @Scheduled，与 TagScopeRegistry 同模式）；
 * 单个集合解析失败只保留该集合的上一份快照，不影响另一集合。
 */
@Slf4j
@Component
public class TagStatCategoryTagRegistry {

    private static final String SET_EXCLUDED = "excluded";
    private static final String SET_QUALITY = "quality";

    @Resource
    private TagStatProperties tagStatProperties;
    @Resource
    private TagCategoryRepository tagCategoryRepository;
    @Resource
    private TagDefinitionRepository tagDefinitionRepository;

    /** 排除清单（tag_code 升序，保证 SQL 参数顺序稳定）；初始为空 = 未加载成功前不排除 */
    private volatile List<String> excludedTagCodes = List.of();
    /** 质量标签清单；初始为空 = 未加载成功前质量标签汇总为空 */
    private volatile List<String> qualityTagCodes = List.of();
    private volatile long loadedAt = 0L;
    /** 两份配置都为空只告警一次，避免每次统计调用刷日志 */
    private volatile boolean emptyConfigWarned = false;

    /**
     * 当前生效的排除 tagCode 清单；两个目录配置均为空时直接返回空列表，不发起任何查询，
     * 也不占用加载时间戳（配置补齐后下一次调用立即重载，不必等 TTL）。
     */
    public List<String> excludedTagCodes() {
        ensureFresh();
        return excludedTagCodes;
    }

    /**
     * 当前生效的质量标签 tagCode 清单；未配置质量目录时返回空列表（绝不退化为全量标签）。
     */
    public List<String> qualityTagCodes() {
        ensureFresh();
        return qualityTagCodes;
    }

    private void ensureFresh() {
        List<String> excludedConfig = tagStatProperties.getExcludedCategoryCodes();
        List<String> qualityConfig = tagStatProperties.getQualityCategoryCodes();
        if (isEmpty(excludedConfig) && isEmpty(qualityConfig)) {
            if (!emptyConfigWarned) {
                log.warn("[tag-stat-category] 未配置 excluded-category-codes / quality-category-codes，"
                        + "标签统计不排除任何标签且质量标签汇总为空");
                emptyConfigWarned = true;
            }
            return;
        }
        emptyConfigWarned = false;
        long now = System.currentTimeMillis();
        if (now - loadedAt >= tagStatProperties.getExclusionRefreshIntervalSeconds() * 1000L) {
            reload(now);
        }
    }

    private synchronized void reload(long now) {
        // double-check：并发到达时仅首个线程真正加载
        if (now - loadedAt < tagStatProperties.getExclusionRefreshIntervalSeconds() * 1000L) {
            return;
        }
        log.debug("[tag-stat-category] 开始加载目录集合，loadedAt={}，ttl={}s",
                loadedAt, tagStatProperties.getExclusionRefreshIntervalSeconds());
        // 两份配置常指向同一目录（默认都是 cate_clip_metric）：同一轮加载内按目录缓存展开结果，避免重复查库
        Map<String, List<String>> tagCodesByCategory = new HashMap<>();
        List<String> excluded = resolve(tagStatProperties.getExcludedCategoryCodes(), SET_EXCLUDED,
                excludedTagCodes, tagCodesByCategory);
        List<String> quality = resolve(tagStatProperties.getQualityCategoryCodes(), SET_QUALITY,
                qualityTagCodes, tagCodesByCategory);
        excludedTagCodes = excluded;
        qualityTagCodes = quality;
        loadedAt = now;
        log.info("[tag-stat-category] 目录集合加载完成，excluded={} 个，quality={} 个", excluded.size(), quality.size());
        log.debug("[tag-stat-category] excludedTagCodes={}，qualityTagCodes={}", excluded, quality);
    }

    /**
     * 展开单个集合的目录子树；失败返回上一份快照（从未成功则为空清单），不影响另一集合。
     *
     * @param tagCodesByCategory 同一轮加载内的目录展开缓存（目录编码 → 子树叶子 tagCode）
     */
    private List<String> resolve(List<String> categoryCodes, String setName, List<String> previous,
                                 Map<String, List<String>> tagCodesByCategory) {
        if (isEmpty(categoryCodes)) {
            return List.of();
        }
        try {
            Set<String> resolved = new TreeSet<>();
            for (String rawCategoryCode : categoryCodes) {
                if (StringUtils.isBlank(rawCategoryCode)) {
                    continue;
                }
                String categoryCode = rawCategoryCode.trim();
                List<String> tagCodes = tagCodesByCategory.get(categoryCode);
                if (tagCodes == null) {
                    tagCodes = loadCategoryTagCodes(categoryCode, setName);
                    tagCodesByCategory.put(categoryCode, tagCodes);
                }
                resolved.addAll(tagCodes);
            }
            List<String> tagCodes = List.copyOf(resolved);
            if (tagCodes.isEmpty()) {
                log.warn("[tag-stat-category] {} 已配置目录 {}，但未解析到任何 tagCode"
                        + "（检查目录编码、category_path 与标签定义是否已发布）", setName, categoryCodes);
            }
            return tagCodes;
        } catch (Exception e) {
            log.warn("[tag-stat-category] {} 目录解析失败，保留上一份快照（{} 个 tagCode）", setName, previous.size(), e);
            return previous;
        }
    }

    /** 单个目录编码 → 子树叶子 tagCode；目录不存在返回空清单（已告警，不抛错） */
    private List<String> loadCategoryTagCodes(String categoryCode, String setName) {
        TagCategoryDO tagCategory = tagCategoryRepository.selectByCode(categoryCode);
        if (tagCategory == null) {
            log.warn("[tag-stat-category] {} 目录不存在，跳过：categoryCode={}", setName, categoryCode);
            return List.of();
        }
        return tagDefinitionRepository.selectTagCodesByCategoryPath(tagCategory.getCategoryPath());
    }

    private static boolean isEmpty(List<String> list) {
        return list == null || list.isEmpty();
    }
}

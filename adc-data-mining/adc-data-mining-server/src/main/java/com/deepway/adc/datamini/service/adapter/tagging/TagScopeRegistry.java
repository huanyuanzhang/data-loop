package com.deepway.adc.datamini.service.adapter.tagging;

import com.deepway.adc.datamini.repository.selectdb.TagScopeRepository;
import com.deepway.adc.datamini.dal.mapper.selectdb.dto.TagScopeRow;
import com.deepway.adc.datamini.config.TagScopeProperties;
import com.deepway.adc.datamini.service.dto.query.TagScope;
import jakarta.annotation.Resource;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;

import java.util.*;

/**
 * 标签使用范围注册表 — TTL 惰性刷新缓存（不引入 @Scheduled，避免依赖 @EnableScheduling）
 * <p>
 * 范围表是正确性底座：路由错 → 条件被渲染到没有该标签数据的列/表 → 恒空漏召。
 * 表极小、变更频率与 ETL 一致，访问时判断过期后重载，不放在查询链路上每次查库。
 * <p>
 * 数据合并（两数据集，均为 tagCode → 范围集合）：
 * <ol>
 *   <li><b>第一数据集：硬编码基线</b>（{@link #hardcodedBaseline()}）— 历史权威映射，
 *       加载时优先；数据库视图数据仅补充基线未覆盖的 tagCode，不覆盖基线条目</li>
 *   <li><b>第二数据集：范围视图</b>（v_tag_code_entity_type，ETL 派生）— 按
 *       clip(ego) &gt; target &gt; frame 优先次序判定后合并</li>
 * </ol>
 * <ul>
 *   <li>加载失败 → 保留上一份快照并记 WARN</li>
 *   <li>从未加载成功 → 仅硬编码基线可用（基线未覆盖的 tagCode 视为未知 → 两列 OR 兜底 + 20001 提示）</li>
 * </ul>
 */
@Slf4j
@Component
public class TagScopeRegistry {

    @Resource
    private TagScopeRepository tagScopeRepository;
    @Resource
    private TagScopeProperties tagScopeProperties;

    /** 初始即硬编码基线：数据库从未加载成功时也保持可用 */
    private volatile Map<String, EnumSet<TagScope>> scopes = hardcodedBaseline();
    private volatile long loadedAt = 0L;

    /**
     * 第一数据集：硬编码基线（tagCode → 范围）。
     * <p>
     * 保留历史权威映射：即使范围视图尚未就绪/加载失败，这些标签也能正确路由。
     * 加载时基线条目优先，数据库补充数据不得覆盖。
     */
    private static Map<String, EnumSet<TagScope>> hardcodedBaseline() {
        Map<String, EnumSet<TagScope>> baseline = new LinkedHashMap<>();
        // clip ego 级
        baseline.put("tag_ego_behavior", EnumSet.of(TagScope.EGO));
        baseline.put("tag_environment_weather", EnumSet.of(TagScope.EGO));
        baseline.put("tag_environment_sky_condition", EnumSet.of(TagScope.EGO));
        baseline.put("tag_road_type_highway", EnumSet.of(TagScope.EGO));
        baseline.put("tag_road_type_urban", EnumSet.of(TagScope.EGO));
        // target 级
        baseline.put("tag_participant_type_static_object", EnumSet.of(TagScope.TARGET));
        baseline.put("tag_participant_type_vehicle", EnumSet.of(TagScope.TARGET));
        baseline.put("tag_participant_type_cycling", EnumSet.of(TagScope.TARGET));
        baseline.put("tag_participant_type_pedestrian_vru", EnumSet.of(TagScope.TARGET));
        baseline.put("tag_road_marking", EnumSet.of(TagScope.TARGET));
        baseline.put("tag_participant_attr_position", EnumSet.of(TagScope.TARGET));
        baseline.put("tag_participant_attr_posture", EnumSet.of(TagScope.TARGET));
        baseline.put("tag_road_lane_color", EnumSet.of(TagScope.TARGET));
        // frame 级
        baseline.put("tag_ego_speed", EnumSet.of(TagScope.FRAME));
        baseline.put("tag_participant_attr_speed", EnumSet.of(TagScope.FRAME));
        baseline.put("tag_participant_attr_distance", EnumSet.of(TagScope.FRAME));
        baseline.put("tag_participant_attr_azimuth", EnumSet.of(TagScope.FRAME));
        return baseline;
    }

    /**
     * 查询 tagCode 的使用范围集合；未登记返回空集合（视为未知，走两列 OR 兜底）
     */
    public EnumSet<TagScope> scopeOf(String tagCode) {
        return ensureFresh().getOrDefault(tagCode, EnumSet.noneOf(TagScope.class));
    }

    /**
     * tagCode 是否已在范围表登记
     */
    public boolean isKnown(String tagCode) {
        return ensureFresh().containsKey(tagCode);
    }

    /**
     * 访问时判断过期后重载；double-check 避免并发重复加载
     */
    private Map<String, EnumSet<TagScope>> ensureFresh() {
        long now = System.currentTimeMillis();
        if (now - loadedAt >= tagScopeProperties.getRefreshIntervalSeconds() * 1000L) {
            reload(now);
        }
        return scopes;
    }

    private synchronized void reload(long now) {
        // double-check：并发到达时仅首个线程真正加载
        if (now - loadedAt < tagScopeProperties.getRefreshIntervalSeconds() * 1000L) {
            return;
        }
        try {
            // 第一数据集：硬编码基线优先，数据库仅补充基线未覆盖的 tagCode（已存在则不触碰）
            Map<String, EnumSet<TagScope>> fresh = hardcodedBaseline();
            for (TagScopeRow row : tagScopeRepository.selectAllScopes()) {
                TagScope scope = resolveScope(row);
                if (scope == null) {
                    log.warn("No scope flag set for tagCode '{}', ignored", row.tagCode());
                    continue;
                }
                fresh.computeIfAbsent(row.tagCode(), k -> EnumSet.of(scope));
            }
            scopes = fresh;
            loadedAt = now;
            log.info("Tag scope registry loaded {} tagCodes (hardcoded baseline + v_tag_code_entity_type)", fresh.size());
        } catch (Exception e) {
            // 加载失败：保留上一份快照（从未成功则维持硬编码基线 → 基线未覆盖标签走两列 OR 兜底 + 20001 提示）
            log.warn("Tag scope reload failed, keeping previous snapshot", e);
        }
    }

    /**
     * 按优先次序判定标签查询时使用的范围，命中即止：
     * <ol>
     *   <li>is_clip → EGO（clip 即自车 ego 行）</li>
     *   <li>is_clip_target / is_frame_target → TARGET（target 优先于 frame）</li>
     *   <li>is_frame → FRAME</li>
     * </ol>
     * 一个标签可能同时打到多个范围，必须按此次序指定查询时的范围，
     * 避免同一标签被同时路由到 EGO 与 TARGET 两个维度造成重复/漏查。
     *
     * @return 命中的范围；四个标志位全为 false 时返回 null（视为未登记）
     */
    private TagScope resolveScope(TagScopeRow row) {
        if (row.isClip()) {
            if (row.isClipTarget()) {
                return TagScope.TARGET;
            }
            return TagScope.EGO;
        }
        if (row.isFrame()) {
            return TagScope.FRAME;
        }
        return null;
    }
}

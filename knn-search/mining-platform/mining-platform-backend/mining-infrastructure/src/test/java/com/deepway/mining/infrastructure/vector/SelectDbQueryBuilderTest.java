package com.deepway.mining.infrastructure.vector;

import com.deepway.mining.domain.MiningDomain.*;
import com.deepway.mining.infrastructure.vector.SelectDbQueryBuilder.SqlWithParams;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class SelectDbQueryBuilderTest {

    @Test
    void buildsSafeDenseSearchWithScalarTagsAndSceneFilters() {
        FieldMapping m = FieldMapping.defaultsFor(EngineType.SELECTDB);
        ScalarFilter f = new ScalarFilter(
                "2026-12-01 00:00:00", "2026-12-05 23:59:59", null,
                List.of("front_wide", "front_tele"), List.of("shanghai"), "E2521_2220",
                30.0, 120.0, true, false, "qwen3-vl-emb-8b-1024d",
                List.of("反光锥桶"), "rain", "night", "highway", Map.of(),
                null, null
        );

        SqlWithParams q = SelectDbQueryBuilder.buildDenseSearch(
                "dwd_mining_clip_frame_di", m, "image_vec", List.of(0.5f, -0.5f), f, 20
        );

        assertThat(q.sql()).contains("inner_product_approximate(`image_vec`, [0.50000000,-0.50000000]) AS _score");
        assertThat(q.sql()).contains("FROM `dwd_mining_clip_frame_di`");
        assertThat(q.sql()).contains("`camera_view` IN (?,?)");
        assertThat(q.sql()).contains("ARRAY_CONTAINS(`tags`, ?)");
        assertThat(q.sql()).contains("CAST(`scene`['weather'] AS STRING) = ?");
        assertThat(q.sql()).endsWith("ORDER BY _score DESC LIMIT ?");
        assertThat(q.params()).contains("front_wide", "front_tele", "shanghai", "反光锥桶", "rain", "night", "highway", 20);
    }

    @Test
    void buildsFulltextSearchWithMatchPhraseAndBm25() {
        FieldMapping m = FieldMapping.defaultsFor(EngineType.SELECTDB);
        SqlWithParams q = SelectDbQueryBuilder.buildFulltextSearch(
                "ad_mining_frame", m, List.of("caption_zh", "tags_text"),
                "施工 锥桶", FulltextMatchMode.MATCH_PHRASE, ScalarFilter.empty(), 50, true
        );
        assertThat(q.sql()).contains("score() AS _score");
        assertThat(q.sql()).contains("(`caption_zh` MATCH_PHRASE ? OR `tags_text` MATCH_PHRASE ?)");
        assertThat(q.params()).containsExactly("施工 锥桶", "施工 锥桶", 50);
    }

    @Test
    void clipTimeWindowFiltersClipStartTsAsClosedInterval() {
        FieldMapping m = FieldMapping.defaultsFor(EngineType.SELECTDB);
        assertThat(m.clipStartTsField()).isEqualTo("clip_start_ts");
        assertThat(m.clipEndTsField()).isEqualTo("clip_end_ts");

        ScalarFilter f = new ScalarFilter(
                null, null, null, null, null, null, null, null, null, null, null, null,
                null, null, null, Map.of(),
                "2026-08-08 00:00:00.000", "2026-08-08 23:59:59.999"
        );
        SqlWithParams q = SelectDbQueryBuilder.buildDenseSearch(
                "dwd_mining_clip_di", m, "text_vec", List.of(0.1f), f, 10
        );

        assertThat(q.sql()).contains("`clip_start_ts` >= ?");
        assertThat(q.sql()).contains("`clip_start_ts` <= ?");
        assertThat(q.sql()).contains("`clip_start_ts` AS _clip_start_ts");
        assertThat(q.sql()).contains("`clip_end_ts` AS _clip_end_ts");
        // 帧时间列不参与片段起始时间窗，未给的 frame_ts 条件不应出现
        assertThat(q.sql()).doesNotContain("`frame_ts` >=");
        assertThat(q.params()).containsExactly("2026-08-08 00:00:00.000", "2026-08-08 23:59:59.999", 10);
    }

    @Test
    void clipTimeWindowFailsLoudlyWhenMappingHasNoClipStartTs() {
        FieldMapping noClipTs = new FieldMapping(
                "", "frame_ts", "clip_id", "camera_view", "frame_id", "frame_offset_ms", "storage_type",
                "frame_uri", "vehicle_id", "city", "clip_uri", "ego_speed", "has_takeover", "labeled",
                "embedding_ver", "tags", "tags_text", "caption_zh", "scene", "image_vec", "text_vec",
                "caption_zh", "", ""
        );
        ScalarFilter f = new ScalarFilter(
                null, null, null, null, null, null, null, null, null, null, null, null,
                null, null, null, Map.of(),
                "2026-08-08 00:00:00.000", "2026-08-08 23:59:59.999"
        );

        // 不能静默丢掉过滤条件，否则调用方以为加了时间窗其实没有
        assertThatThrownBy(() -> SelectDbQueryBuilder.buildFulltextSearch(
                "ad_mining_frame", noClipTs, List.of("caption_zh"), "锥桶",
                FulltextMatchMode.MATCH_ANY, f, 10, false
        )).isInstanceOf(DomainException.class).hasMessageContaining("不支持片段起始时间窗");

        assertThatThrownBy(() -> SelectDbQueryBuilder.buildDenseSearch(
                "ad_mining_frame", noClipTs, "text_vec", List.of(0.1f), f, 10
        )).isInstanceOf(DomainException.class).hasMessageContaining("不支持片段起始时间窗");

        // 没有时间窗时不受影响
        assertThat(SelectDbQueryBuilder.buildDenseSearch("ad_mining_frame", noClipTs, "text_vec",
                List.of(0.1f), ScalarFilter.empty(), 10).sql()).contains("FROM `ad_mining_frame`");
    }

    @Test
    void rejectsMaliciousIdentifiers() {
        FieldMapping m = FieldMapping.defaultsFor(EngineType.SELECTDB);
        assertThatThrownBy(() -> SelectDbQueryBuilder.buildDenseSearch(
                "ad_mining_frame; DROP TABLE users", m, "image_vec", List.of(1.0f), ScalarFilter.empty(), 10
        )).isInstanceOf(DomainException.class);
    }

    @Test
    void buildsBatchFetchFramesByClipsOrderedByTime() {
        FieldMapping m = FieldMapping.defaultsFor(EngineType.SELECTDB);
        SqlWithParams q = SelectDbQueryBuilder.buildFetchFramesByClips(
                "dwd_mining_clip_frame_di", m, List.of("clip_a", "clip_b"), List.of("front_wide")
        );
        assertThat(q.sql()).contains("FROM `dwd_mining_clip_frame_di`");
        assertThat(q.sql()).contains("`clip_id` IN (?,?)");
        assertThat(q.sql()).contains("`camera_view` IN (?)");
        assertThat(q.sql()).endsWith("ORDER BY `clip_id` ASC, `frame_ts` ASC, `frame_offset_ms` ASC");
        assertThat(q.params()).containsExactly("clip_a", "clip_b", "front_wide");
    }
}

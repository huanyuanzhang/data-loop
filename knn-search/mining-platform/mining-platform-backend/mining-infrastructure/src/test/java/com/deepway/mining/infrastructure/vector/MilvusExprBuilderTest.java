package com.deepway.mining.infrastructure.vector;

import com.deepway.mining.domain.MiningDomain.EngineType;
import com.deepway.mining.domain.MiningDomain.FieldMapping;
import com.deepway.mining.domain.MiningDomain.ScalarFilter;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class MilvusExprBuilderTest {

    @Test
    void translatesScalarFilterToMilvusBooleanExpr() {
        FieldMapping m = FieldMapping.defaultsFor(EngineType.MILVUS);
        ScalarFilter f = new ScalarFilter(
                null, null, null, List.of("front_wide"), List.of("shanghai", "beijing"),
                null, 40.0, null, true, false, null, null,
                "rain", "night", "highway", Map.of(),
                null, null
        );
        String expr = MilvusExprBuilder.buildFilter(m, f);
        assertThat(expr).contains("camera_view in [\"front_wide\"]");
        assertThat(expr).contains("city in [\"shanghai\", \"beijing\"]");
        assertThat(expr).contains("ego_speed >= 40.0");
        assertThat(expr).contains("has_takeover == true");
        assertThat(expr).contains("labeled == false");
        assertThat(expr).contains("weather == \"rain\"");
        assertThat(expr).contains("lighting == \"night\"");
        assertThat(expr).contains("road_type == \"highway\"");
    }

    @Test
    void rejectsClipTimeWindowWhenEngineMappingHasNoClipStartColumn() {
        FieldMapping m = FieldMapping.defaultsFor(EngineType.MILVUS);
        assertThat(m.clipStartTsField()).isEmpty();

        ScalarFilter withWindow = new ScalarFilter(
                null, null, null, null, null, null, null, null, null, null, null, null,
                null, null, null, Map.of(), "2026-08-08 00:00:00.000", null
        );
        assertThatThrownBy(() -> MilvusExprBuilder.buildFilter(m, withWindow))
                .isInstanceOf(com.deepway.mining.domain.MiningDomain.DomainException.class)
                .hasMessageContaining("不支持片段起始时间窗");

        // 不带时间窗时 Milvus 仍照常工作
        assertThat(MilvusExprBuilder.buildFilter(m, ScalarFilter.empty())).isEmpty();
    }
}

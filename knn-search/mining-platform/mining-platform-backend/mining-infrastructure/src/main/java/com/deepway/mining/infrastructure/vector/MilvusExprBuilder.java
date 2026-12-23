package com.deepway.mining.infrastructure.vector;

import com.deepway.mining.domain.MiningDomain.FieldMapping;
import com.deepway.mining.domain.MiningDomain.ScalarFilter;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;

/**
 * Milvus 标量过滤表达式构造器（将统一 ScalarFilter 转为安全的 Milvus filter 布尔表达式）。
 */
public final class MilvusExprBuilder {
    private MilvusExprBuilder() {}

    public static String buildFilter(FieldMapping m, ScalarFilter f) {
        if (f == null) {
            return "";
        }
        SelectDbQueryBuilder.requireClipWindowSupport(m, f);
        List<String> clauses = new ArrayList<>();
        if (notBlank(f.clipId()) && notBlank(m.clipIdField())) {
            clauses.add(safeField(m.clipIdField()) + " == " + quote(f.clipId()));
        }
        if (f.cameraViews() != null && !f.cameraViews().isEmpty() && notBlank(m.cameraViewField())) {
            addIn(clauses, safeField(m.cameraViewField()), f.cameraViews());
        }
        if (f.cities() != null && !f.cities().isEmpty() && notBlank(m.cityField())) {
            addIn(clauses, safeField(m.cityField()), f.cities());
        }
        if (notBlank(f.vehicleId()) && notBlank(m.vehicleIdField())) {
            clauses.add(safeField(m.vehicleIdField()) + " == " + quote(f.vehicleId()));
        }
        if (f.minSpeed() != null && notBlank(m.egoSpeedField())) {
            clauses.add(safeField(m.egoSpeedField()) + " >= " + f.minSpeed());
        }
        if (f.maxSpeed() != null && notBlank(m.egoSpeedField())) {
            clauses.add(safeField(m.egoSpeedField()) + " <= " + f.maxSpeed());
        }
        if (f.hasTakeover() != null && notBlank(m.hasTakeoverField())) {
            clauses.add(safeField(m.hasTakeoverField()) + " == " + f.hasTakeover());
        }
        if (f.labeled() != null && notBlank(m.labeledField())) {
            clauses.add(safeField(m.labeledField()) + " == " + f.labeled());
        }
        if (notBlank(f.embeddingVer()) && notBlank(m.embeddingVerField())) {
            clauses.add(safeField(m.embeddingVerField()) + " == " + quote(f.embeddingVer()));
        }
        // Milvus schema 中 weather / lighting / road_type 既可能是顶层字段，也可能位于 JSON/dynamic 字段
        if (notBlank(f.weather())) {
            clauses.add(sceneField(m, "weather") + " == " + quote(f.weather()));
        }
        if (notBlank(f.lighting())) {
            clauses.add(sceneField(m, "lighting") + " == " + quote(f.lighting()));
        }
        if (notBlank(f.roadType())) {
            clauses.add(sceneField(m, "road_type") + " == " + quote(f.roadType()));
        }
        if (f.extraScene() != null) {
            for (Map.Entry<String, String> e : f.extraScene().entrySet()) {
                if (notBlank(e.getKey()) && notBlank(e.getValue())) {
                    clauses.add(sceneField(m, e.getKey()) + " == " + quote(e.getValue()));
                }
            }
        }
        return String.join(" and ", clauses);
    }

    private static String sceneField(FieldMapping m, String key) {
        String safeKey = SelectDbQueryBuilder.requireIdentifier(key, "scene 键名");
        if (notBlank(m.sceneField())) {
            return safeField(m.sceneField()) + "[\"" + safeKey + "\"]";
        }
        return safeKey;
    }

    private static String safeField(String field) {
        return SelectDbQueryBuilder.requireIdentifier(field, "Milvus 字段名");
    }

    private static void addIn(List<String> clauses, String field, List<String> values) {
        List<String> cleaned = values.stream().filter(MilvusExprBuilder::notBlank).map(MilvusExprBuilder::quote).toList();
        if (!cleaned.isEmpty()) {
            clauses.add(field + " in [" + String.join(", ", cleaned) + "]");
        }
    }

    private static String quote(String s) {
        String escaped = s.trim().replace("\\", "\\\\").replace("\"", "\\\"");
        return "\"" + escaped + "\"";
    }

    private static boolean notBlank(String s) {
        return s != null && !s.isBlank();
    }
}

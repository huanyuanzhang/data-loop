package com.deepway.mining.infrastructure.vector;

import com.deepway.mining.domain.MiningDomain.DomainException;
import com.deepway.mining.domain.MiningDomain.FieldMapping;
import com.deepway.mining.domain.MiningDomain.FulltextMatchMode;
import com.deepway.mining.domain.MiningDomain.ScalarFilter;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Pattern;

/**
 * SelectDB / Apache Doris 4.x SQL 构造器：
 * - 标识符白名单防 SQL 注入
 * - 所有标量过滤值通过 PreparedStatement 参数绑定
 * - 支持 VARIANT scene 路径与 ARRAY tags 倒排过滤
 * - 支持 ANN 向量内积检索与中文分词 MATCH_ANY / MATCH_ALL / MATCH_PHRASE
 */
public final class SelectDbQueryBuilder {
    private static final Pattern SAFE_IDENTIFIER = Pattern.compile("^[a-zA-Z_][a-zA-Z0-9_]{0,127}$");

    private SelectDbQueryBuilder() {}

    public record SqlWithParams(String sql, List<Object> params) {}

    public static String requireIdentifier(String raw, String label) {
        if (raw == null || raw.isBlank() || !SAFE_IDENTIFIER.matcher(raw.trim()).matches()) {
            throw new DomainException("INVALID_IDENTIFIER", label + " 包含非法字符：" + raw);
        }
        return raw.trim();
    }

    public static String formatVectorLiteral(List<Float> vector) {
        if (vector == null || vector.isEmpty()) {
            throw new DomainException("INVALID_VECTOR", "查询向量不能为空");
        }
        StringBuilder sb = new StringBuilder(vector.size() * 11 + 2);
        sb.append('[');
        for (int i = 0; i < vector.size(); i++) {
            float v = vector.get(i);
            if (!Float.isFinite(v)) {
                throw new DomainException("INVALID_VECTOR", "查询向量包含非法浮点值");
            }
            if (i > 0) sb.append(',');
            sb.append(String.format(Locale.ROOT, "%.8f", v));
        }
        sb.append(']');
        return sb.toString();
    }

    public static SqlWithParams buildDenseSearch(
            String table,
            FieldMapping m,
            String vectorColumn,
            List<Float> queryVector,
            ScalarFilter filter,
            int topK
    ) {
        String safeTable = requireIdentifier(table, "表名");
        String safeVec = requireIdentifier(vectorColumn, "向量列名");
        String selectCols = buildProjection(m);
        String vecLiteral = formatVectorLiteral(queryVector);

        List<String> where = new ArrayList<>();
        List<Object> params = new ArrayList<>();
        appendScalarPredicates(m, filter, where, params);

        StringBuilder sql = new StringBuilder();
        sql.append("SELECT ").append(selectCols)
                .append(", inner_product_approximate(`").append(safeVec).append("`, ").append(vecLiteral).append(") AS _score ")
                .append("FROM `").append(safeTable).append("` ");
        if (!where.isEmpty()) {
            sql.append("WHERE ").append(String.join(" AND ", where)).append(' ');
        }
        sql.append("ORDER BY _score DESC LIMIT ?");
        params.add(Math.max(1, topK));
        return new SqlWithParams(sql.toString(), params);
    }

    public static SqlWithParams buildFulltextSearch(
            String table,
            FieldMapping m,
            List<String> textColumns,
            String queryText,
            FulltextMatchMode matchMode,
            ScalarFilter filter,
            int topK,
            boolean withBm25Score
    ) {
        String safeTable = requireIdentifier(table, "表名");
        if (queryText == null || queryText.isBlank()) {
            throw new DomainException("INVALID_QUERY", "全文检索关键词不能为空");
        }
        List<String> cols = new ArrayList<>();
        for (String col : textColumns) {
            if (col != null && !col.isBlank()) {
                cols.add(requireIdentifier(col, "全文检索列名"));
            }
        }
        if (cols.isEmpty()) {
            cols.add(requireIdentifier(m.captionZhField(), "默认全文检索列名"));
        }

        String op = switch (matchMode == null ? FulltextMatchMode.MATCH_ANY : matchMode) {
            case MATCH_ALL -> "MATCH_ALL";
            case MATCH_PHRASE -> "MATCH_PHRASE";
            case MATCH_ANY -> "MATCH_ANY";
        };

        String selectCols = buildProjection(m);
        List<String> where = new ArrayList<>();
        List<Object> params = new ArrayList<>();
        appendScalarPredicates(m, filter, where, params);

        List<String> matchClauses = new ArrayList<>();
        for (String col : cols) {
            matchClauses.add("`" + col + "` " + op + " ?");
            params.add(queryText.trim());
        }
        where.add("(" + String.join(" OR ", matchClauses) + ")");

        StringBuilder sql = new StringBuilder();
        sql.append("SELECT ").append(selectCols)
                .append(withBm25Score ? ", score() AS _score " : ", 1.0 AS _score ")
                .append("FROM `").append(safeTable).append("` ")
                .append("WHERE ").append(String.join(" AND ", where)).append(' ');
        if (withBm25Score) {
            sql.append("ORDER BY _score DESC ");
        }
        sql.append("LIMIT ?");
        params.add(Math.max(1, topK));
        return new SqlWithParams(sql.toString(), params);
    }

    public static SqlWithParams buildFetchFramesByClips(
            String table,
            FieldMapping m,
            List<String> clipIds,
            List<String> cameraViews
    ) {
        String safeTable = requireIdentifier(table, "表名");
        String clipCol = requireIdentifier(m.clipIdField(), "clip_id");
        String selectCols = buildProjection(m);

        List<String> where = new ArrayList<>();
        List<Object> params = new ArrayList<>();
        addInClause(where, params, clipCol, clipIds);
        if (where.isEmpty()) {
            throw new DomainException("INVALID_QUERY", "clip_id 列表不能为空");
        }
        if (cameraViews != null && !cameraViews.isEmpty() && notBlank(m.cameraViewField())) {
            addInClause(where, params, requireIdentifier(m.cameraViewField(), "camera_view"), cameraViews);
        }

        List<String> orderBy = new ArrayList<>();
        orderBy.add("`" + clipCol + "` ASC");
        if (notBlank(m.frameTsField())) {
            orderBy.add("`" + requireIdentifier(m.frameTsField(), "frame_ts") + "` ASC");
        }
        if (notBlank(m.frameOffsetMsField())) {
            orderBy.add("`" + requireIdentifier(m.frameOffsetMsField(), "frame_offset_ms") + "` ASC");
        }

        String sql = "SELECT " + selectCols
                + " FROM `" + safeTable + "` WHERE " + String.join(" AND ", where)
                + " ORDER BY " + String.join(", ", orderBy);
        return new SqlWithParams(sql, params);
    }

    private static String buildProjection(FieldMapping m) {
        List<String> exprs = new ArrayList<>();
        addCol(exprs, m.idField(), "_id");
        addCol(exprs, m.frameTsField(), "_frame_ts");
        addCol(exprs, m.clipIdField(), "_clip_id");
        addCol(exprs, m.clipStartTsField(), "_clip_start_ts");
        addCol(exprs, m.clipEndTsField(), "_clip_end_ts");
        addCol(exprs, m.cameraViewField(), "_camera_view");
        addCol(exprs, m.frameIdField(), "_frame_id");
        addCol(exprs, m.frameOffsetMsField(), "_frame_offset_ms");
        addCol(exprs, m.storageTypeField(), "_storage_type");
        addCol(exprs, m.frameUriField(), "_frame_uri");
        addCol(exprs, m.vehicleIdField(), "_vehicle_id");
        addCol(exprs, m.cityField(), "_city");
        addCol(exprs, m.clipUriField(), "_clip_uri");
        addCol(exprs, m.egoSpeedField(), "_ego_speed");
        addCol(exprs, m.hasTakeoverField(), "_has_takeover");
        addCol(exprs, m.labeledField(), "_labeled");
        addCol(exprs, m.embeddingVerField(), "_embedding_ver");
        addCol(exprs, m.tagsField(), "_tags");
        addCol(exprs, m.captionZhField(), "_caption_zh");
        addCol(exprs, m.sceneField(), "_scene");
        return String.join(", ", exprs);
    }

    private static void addCol(List<String> exprs, String col, String alias) {
        if (col != null && !col.isBlank()) {
            exprs.add("`" + requireIdentifier(col, alias) + "` AS " + alias);
        } else {
            exprs.add("NULL AS " + alias);
        }
    }

    /**
     * 片段起始时间窗必须有列可落，否则条件会被静默丢掉、返回一个「看起来加了过滤其实没加」的结果集。
     */
    public static void requireClipWindowSupport(FieldMapping m, ScalarFilter f) {
        if (f == null) {
            return;
        }
        boolean requested = notBlank(f.clipStartTime()) || notBlank(f.clipEndTime());
        if (requested && !notBlank(m.clipStartTsField())) {
            throw new DomainException("INVALID_ARGUMENT",
                    "该索引未映射片段起始时间列（clip_start_ts），不支持片段起始时间窗过滤");
        }
    }

    private static void appendScalarPredicates(
            FieldMapping m,
            ScalarFilter f,
            List<String> where,
            List<Object> params
    ) {
        if (f == null) return;
        requireClipWindowSupport(m, f);

        if (notBlank(f.startTime()) && notBlank(m.frameTsField())) {
            where.add("`" + requireIdentifier(m.frameTsField(), "frame_ts") + "` >= ?");
            params.add(f.startTime().trim());
        }
        if (notBlank(f.endTime()) && notBlank(m.frameTsField())) {
            where.add("`" + requireIdentifier(m.frameTsField(), "frame_ts") + "` <= ?");
            params.add(f.endTime().trim());
        }
        if (notBlank(f.clipId()) && notBlank(m.clipIdField())) {
            where.add("`" + requireIdentifier(m.clipIdField(), "clip_id") + "` = ?");
            params.add(f.clipId().trim());
        }
        // 片段起始时间闭区间：上下界都作用于 clip_start_ts，命中 Clip 表的按天分区裁剪
        if (notBlank(m.clipStartTsField())) {
            String clipTsCol = requireIdentifier(m.clipStartTsField(), "clip_start_ts");
            if (notBlank(f.clipStartTime())) {
                where.add("`" + clipTsCol + "` >= ?");
                params.add(f.clipStartTime().trim());
            }
            if (notBlank(f.clipEndTime())) {
                where.add("`" + clipTsCol + "` <= ?");
                params.add(f.clipEndTime().trim());
            }
        }
        if (f.cameraViews() != null && !f.cameraViews().isEmpty() && notBlank(m.cameraViewField())) {
            addInClause(where, params, requireIdentifier(m.cameraViewField(), "camera_view"), f.cameraViews());
        }
        if (f.cities() != null && !f.cities().isEmpty() && notBlank(m.cityField())) {
            addInClause(where, params, requireIdentifier(m.cityField(), "city"), f.cities());
        }
        if (notBlank(f.vehicleId()) && notBlank(m.vehicleIdField())) {
            where.add("`" + requireIdentifier(m.vehicleIdField(), "vehicle_id") + "` = ?");
            params.add(f.vehicleId().trim());
        }
        if (f.minSpeed() != null && notBlank(m.egoSpeedField())) {
            where.add("`" + requireIdentifier(m.egoSpeedField(), "ego_speed") + "` >= ?");
            params.add(f.minSpeed());
        }
        if (f.maxSpeed() != null && notBlank(m.egoSpeedField())) {
            where.add("`" + requireIdentifier(m.egoSpeedField(), "ego_speed") + "` <= ?");
            params.add(f.maxSpeed());
        }
        if (f.hasTakeover() != null && notBlank(m.hasTakeoverField())) {
            where.add("`" + requireIdentifier(m.hasTakeoverField(), "has_takeover") + "` = ?");
            params.add(f.hasTakeover());
        }
        if (f.labeled() != null && notBlank(m.labeledField())) {
            where.add("`" + requireIdentifier(m.labeledField(), "labeled") + "` = ?");
            params.add(f.labeled());
        }
        if (notBlank(f.embeddingVer()) && notBlank(m.embeddingVerField())) {
            where.add("`" + requireIdentifier(m.embeddingVerField(), "embedding_ver") + "` = ?");
            params.add(f.embeddingVer().trim());
        }
        if (f.tags() != null && !f.tags().isEmpty() && notBlank(m.tagsField())) {
            String col = requireIdentifier(m.tagsField(), "tags");
            for (String tag : f.tags()) {
                if (notBlank(tag)) {
                    where.add("ARRAY_CONTAINS(`" + col + "`, ?)");
                    params.add(tag.trim());
                }
            }
        }
        if (notBlank(m.sceneField())) {
            String sceneCol = requireIdentifier(m.sceneField(), "scene");
            addSceneEquals(where, params, sceneCol, "weather", f.weather());
            addSceneEquals(where, params, sceneCol, "lighting", f.lighting());
            addSceneEquals(where, params, sceneCol, "road_type", f.roadType());
            if (f.extraScene() != null) {
                for (Map.Entry<String, String> e : f.extraScene().entrySet()) {
                    if (notBlank(e.getKey()) && notBlank(e.getValue())) {
                        addSceneEquals(where, params, sceneCol, e.getKey(), e.getValue());
                    }
                }
            }
        }
    }

    private static void addInClause(List<String> where, List<Object> params, String col, List<String> values) {
        List<String> cleaned = values.stream().filter(SelectDbQueryBuilder::notBlank).map(String::trim).toList();
        if (cleaned.isEmpty()) return;
        String placeholders = String.join(",", cleaned.stream().map(v -> "?").toList());
        where.add("`" + col + "` IN (" + placeholders + ")");
        params.addAll(cleaned);
    }

    private static void addSceneEquals(List<String> where, List<Object> params, String sceneCol, String key, String value) {
        if (!notBlank(value)) return;
        String safeKey = requireIdentifier(key, "scene 键名");
        where.add("CAST(`" + sceneCol + "`['" + safeKey + "'] AS STRING) = ?");
        params.add(value.trim());
    }

    private static boolean notBlank(String s) {
        return s != null && !s.isBlank();
    }
}

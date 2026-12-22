package com.deepway.adc.datamini.dal.mapper;

import com.baomidou.mybatisplus.annotation.InterceptorIgnore;
import com.deepway.adc.datamini.config.SelectDBConfiguration;
import com.deepway.adc.datamini.dal.dataobject.ClipFrameDO;
import com.deepway.adc.datamini.dal.mapper.selectdb.dto.ClipTagDateDO;
import com.deepway.adc.datamini.dal.mapper.selectdb.dto.TagGroupRow;
import com.deepway.adc.datamini.dal.mapper.tag.TagSegmentMapper;
import com.deepway.adc.datamini.dal.mapper.tag.dto.CreateTimeWindow;
import com.deepway.adc.datamini.dal.mapper.tag.dto.TagCodeValue;
import com.deepway.adc.datamini.dal.mapper.tag.dto.TagSegmentFullGroupRow;
import com.deepway.adc.datamini.dal.mapper.tag.dto.TagSegmentRow;
import com.deepway.adc.datamini.dal.mapper.tag.dto.TargetRow;
import com.deepway.adc.datamini.repository.query.tag.TagSearchQuery;
import com.deepway.adc.datamini.repository.query.tag.TagStatWarehouseQuery;
import org.apache.ibatis.builder.xml.XMLMapperBuilder;
import org.apache.ibatis.io.Resources;
import org.apache.ibatis.mapping.BoundSql;
import org.apache.ibatis.mapping.ParameterMapping;
import org.apache.ibatis.session.Configuration;
import org.junit.jupiter.api.Test;

import java.io.ByteArrayInputStream;
import java.io.InputStream;
import java.lang.reflect.Field;
import java.nio.charset.StandardCharsets;
import java.time.LocalDateTime;
import java.util.Arrays;
import java.util.Collection;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * Clip 标签汇总三条新 SQL 的 Mapper 契约（不连库，直接解析真实 mapper XML）。
 * <p>
 * 钉住四件事：
 * <ol>
 *   <li>resultType 的列别名与行 DTO 字段逐一对齐——DTO 用 Lombok class 而非 record，
 *       record 在部分列查询下会抛 {@code ExecutorException}；</li>
 *   <li>标签段 SQL 的关键语义：只消费 CLIP/FRAME 两类实体行、gf 的 DISTINCT（多 target 重复帧会让
 *       ROW_NUMBER 整体偏移）、三类 lvl 分支齐全、valueless 清单走 {@code #{}} 参数绑定而非拼接；</li>
 *   <li>分组清单 SQL 锁定行序（GROUP BY / ORDER BY 三列），且既有 {@code selectTagsByClipNos}
 *       未被改动（它在分布统计链路上，改了会波及 /clips/query 的 tagDetails）；</li>
 *   <li>PG 侧语句不手写 tenant_id、不起 JSqlParser 保留字别名；标签段 SQL 另经
 *       {@code @InterceptorIgnore(tenantLine)} 跳过租户改写（CTE 引用会被追加 tenant_id）。</li>
 * </ol>
 */
class ClipTagSummaryMapperContractTest {

    private static final String DWS_DB = "dws_db";
    private static final String ADS_DB = "ads_db";
    private static final String DWD_DB = "dwd_db";

    private static final String SEGMENT_NS = "com.deepway.adc.datamini.dal.mapper.tag.TagSegmentMapper";
    private static final String STAT_NS = "com.deepway.adc.datamini.dal.mapper.selectdb.TagStatMapper";
    private static final String FRAME_NS = "com.deepway.adc.datamini.dal.mapper.ClipFrameMapper";

    /** JSqlParser 保留字裸别名（TenantLineInnerInterceptor 解析阶段即抛 MybatisPlusException） */
    private static final Pattern RESERVED_ALIAS = Pattern.compile("(?i)\\bAS\\s+(start|end|value|key|group|order)\\b");

    @Test
    void shouldPinTagSegmentSqlContract() throws NoSuchMethodException {
        Configuration configuration = parsePgMapper("mapper/pg/TagSegmentMapper.xml");
        assertEquals(TagSegmentRow.class,
                configuration.getMappedStatement(SEGMENT_NS + ".selectTagSegments").getResultMaps().get(0).getType(),
                "行 DTO 必须是 Lombok class（record 在部分列查询下抛 ExecutorException）");

        // 段 SQL 是 CTE + UNION ALL，必须跳过租户改写：TenantLineInnerInterceptor 会向
        // d/uf/seg 等 CTE 引用追加 tenant_id 条件，运行期报列不存在
        InterceptorIgnore ignore = TagSegmentMapper.class
                .getMethod("selectTagSegments", String.class, Collection.class, Collection.class, List.class)
                .getAnnotation(InterceptorIgnore.class);
        assertNotNull(ignore, "selectTagSegments 必须标注 @InterceptorIgnore 跳过租户改写");
        assertEquals("true", ignore.tenantLine(), "只需跳过 tenantLine，其余拦截器不应被忽略");

        // valueless 清单非空：CASE 走 foreach + #{} 绑定，参数个数 = 清单大小 + clipNo + 窗口起止
        BoundSql withValueless = boundSql(configuration, SEGMENT_NS + ".selectTagSegments",
                params("clipNo", "C1", "valuelessTagCodes", List.of("tag_num", "tag_bool"),
                        "includedTagCodes", List.of(), "timeWindows", twoWindows()));
        String sql = normalize(withValueless.getSql());
        assertNoPlaceholderLeft(sql);
        assertSegmentAliasesMatchDto(sql);

        // 分区窗口：裸左闭右开区间 OR 连接，且必须落在基表扫描层 CTE d（uf/gf/seg 均派生自 d）
        assertWindowRendered(sql, 2);
        assertTrue(sql.contains("(create_time >= ? AND create_time < ?) OR (create_time >= ? AND create_time < ?)"),
                "两个窗口必须以 OR 连接，实际 SQL：" + sql);
        assertTrue(sql.indexOf("create_time >= ?") < sql.indexOf("uf AS"),
                "窗口条件必须在基表扫描层 CTE d 内，不得加在派生层（否则分区裁剪不生效）");
        assertFalse(sql.contains("tenant_id"), "租户条件由拦截器追加，不得手写");

        assertTrue(sql.contains("FROM infra_tag_result"), "明细表为 PG infra_tag_result");
        assertTrue(sql.contains("entity_type IN ('CLIP', 'FRAME')"), "只消费 clip 级与帧级两类实体行");
        assertTrue(sql.contains("entity_id = ?"), "按 entity_id 点查（列里装 clip_no）");
        assertTrue(sql.contains("deleted = 0"), "必须排除逻辑删除行");
        // PG 方言：别名双引号保形 + 空列 TEXT（PG 无 STRING 类型，运行期报 type "string" does not exist）
        assertEquals(3, countOccurrences(sql, "CAST(NULL AS TEXT)"),
                "UNIVERSE 行的三个空列必须 CAST(NULL AS TEXT)，PG 无 STRING 类型");
        assertFalse(sql.contains("AS STRING"), "残留 SelectDB 方言 CAST(NULL AS STRING)");

        // 帧级 islands 的关键结构
        assertTrue(sql.contains("SELECT DISTINCT start_time AS frame_ts FROM d WHERE entity_type = 'FRAME'"),
                "uf 必须 DISTINCT 出 U 全集");
        assertTrue(sql.contains("ROW_NUMBER() OVER (ORDER BY frame_ts) AS u_no"),
                "island 公式依赖 U 中排名，ORDER BY 必须是 frame_ts 升序");
        assertTrue(sql.contains("SELECT DISTINCT tag_code, g_value, result_source, start_time AS frame_ts FROM d WHERE entity_type = 'FRAME'"),
                "gf 必须 DISTINCT：同一帧同一标签会在多个 target_id 行上重复，不去重会让 ROW_NUMBER 整体偏移、段被切碎");
        assertTrue(sql.contains("PARTITION BY gf.tag_code, gf.g_value, gf.result_source ORDER BY gf.frame_ts"),
                "组内 ROW_NUMBER 的 ORDER BY 同样必须是 frame_ts 升序");
        assertTrue(sql.contains("GROUP BY tag_code, g_value, result_source, island"), "帧级按 island 聚段");

        // 三类 lvl 分支齐全
        assertTrue(sql.contains("'FRAME' AS lvl"), "缺少帧级段分支");
        assertTrue(sql.contains("'CLIP' AS lvl"), "缺少 clip 级区间分支");
        assertTrue(sql.contains("'UNIVERSE' AS lvl"), "缺少 U 全集搭车回传分支");
        assertEquals(2, countOccurrences(sql, "UNION ALL"), "三个分支应由两个 UNION ALL 连接（一次扫描）");

        // valueless 值抹除：CASE + 参数绑定
        assertTrue(sql.contains("CASE WHEN tag_code IN ( ? , ? ) THEN NULL ELSE tag_value END AS g_value"),
                "valueless 类型的分组值必须在 SQL 侧抹除为 NULL，实际 SQL：" + sql);
        List<ParameterMapping> mappings = withValueless.getParameterMappings();
        assertEquals(7, mappings.size(), "参数应为 2 个 valueless code + 1 个 clipNo + 2 个窗口起止，全部 #{} 绑定");
        List<String> props = mappings.stream().map(ParameterMapping::getProperty).toList();
        assertEquals(List.of("__frch_valuelessCode_0", "__frch_valuelessCode_1", "clipNo"), props.subList(0, 3),
                "valueless 清单必须逐个 #{} 绑定（foreach 会把 item 重写成 __frch_ 前缀），不得拼接进 SQL 文本");
        assertTrue(props.get(3).endsWith(".startInclusive") && props.get(4).endsWith(".endExclusive")
                        && props.get(5).endsWith(".startInclusive") && props.get(6).endsWith(".endExclusive"),
                "分区窗口起止必须 #{} 绑定，实际参数：" + props);
        assertFalse(sql.contains("tag_num"), "valueless 清单绝不允许拼接进 SQL 文本");

        // valueless 清单为空：CASE 退化为直接取 tag_value
        BoundSql withoutValueless = boundSql(configuration, SEGMENT_NS + ".selectTagSegments",
                params("clipNo", "C1", "valuelessTagCodes", List.of(), "includedTagCodes", List.of(),
                        "timeWindows", twoWindows()));
        String degraded = normalize(withoutValueless.getSql());
        assertTrue(degraded.contains("tag_value AS g_value"), "空清单时 CASE 应退化为 tag_value");
        assertFalse(degraded.contains("CASE WHEN tag_code IN"), "空清单不应渲染 IN ()");
        assertEquals(5, withoutValueless.getParameterMappings().size(), "空清单时剩 clipNo + 2 个窗口起止共 5 个参数");
    }

    /**
     * 完整分组键段 SQL：分区裁剪、target_id 进入分组键、valueless 按行自身 value_type 折叠。
     * 该语句是 /clips/tagSummary/byFullGroupKey 的唯一数据源，不走数仓统计表。
     */
    @Test
    void shouldPinSelectTagSegmentsByFullGroupKeyContract() throws NoSuchMethodException {
        Configuration configuration = parsePgMapper("mapper/pg/TagSegmentMapper.xml");
        assertEquals(TagSegmentFullGroupRow.class,
                configuration.getMappedStatement(SEGMENT_NS + ".selectTagSegmentsByFullGroupKey")
                        .getResultMaps().get(0).getType(),
                "完整分组键段行必须是 TagSegmentFullGroupRow（继承 TagSegmentRow 复用切段算法）");

        InterceptorIgnore ignore = TagSegmentMapper.class
                .getMethod("selectTagSegmentsByFullGroupKey", String.class, Collection.class, List.class)
                .getAnnotation(InterceptorIgnore.class);
        assertNotNull(ignore, "selectTagSegmentsByFullGroupKey 必须标注 @InterceptorIgnore 跳过租户改写");
        assertEquals("true", ignore.tenantLine(), "infra_tag_result 无 tenant_id 列，只需跳过 tenantLine");

        BoundSql bound = boundSql(configuration, SEGMENT_NS + ".selectTagSegmentsByFullGroupKey",
                params("clipNo", "C1", "valuelessTagCodes", List.of(), "timeWindows", List.of(
                        new CreateTimeWindow(LocalDateTime.of(2026, 11, 1, 0, 0), LocalDateTime.of(2026, 12, 1, 0, 0)),
                        new CreateTimeWindow(LocalDateTime.of(2027, 1, 1, 0, 0), LocalDateTime.of(2027, 2, 1, 0, 0)))));
        String sql = normalize(bound.getSql());
        assertNoPlaceholderLeft(sql);
        assertEquals(5, bound.getParameterMappings().size(), "空 valueless 清单 + clipNo + 每个窗口起止共 5 个参数");
        assertEquals(List.of("clipNo",
                        "__frch_w_0.startInclusive", "__frch_w_0.endExclusive",
                        "__frch_w_1.startInclusive", "__frch_w_1.endExclusive"),
                bound.getParameterMappings().stream().map(ParameterMapping::getProperty).toList(),
                "分区窗口必须逐项 #{} 绑定（foreach 会把 item 重写成 __frch_ 前缀），不得拼接进 SQL 文本");

        assertTrue(sql.contains("FROM infra_tag_result"), "明细表为 PG infra_tag_result");
        assertTrue(sql.contains("entity_type IN ('CLIP', 'FRAME')"), "只消费 clip 级与帧级两类实体行");
        assertTrue(sql.contains("entity_id = ?"), "按 entity_id 点查（列里装 clip_no）");
        assertTrue(sql.contains("deleted = 0"), "必须排除逻辑删除行");
        assertTrue(sql.contains("(create_time >= ? AND create_time < ?) OR (create_time >= ? AND create_time < ?)"),
                "月份窗口必须逐个展开为裸左闭右开区间并用 OR 连接，实际 SQL：" + sql);
        assertEquals(2, countOccurrences(sql, "create_time >= ?"), "每个窗口分支各自约束分区键下界");
        assertEquals(2, countOccurrences(sql, "create_time < ?"), "每个窗口分支各自约束分区键上界");
        assertEquals(1, countOccurrences(sql, " OR "), "两个窗口之间只出现一次 OR");
        assertFalse(sql.toLowerCase().contains("date_trunc"), "日期边界在 Java 侧算好，SQL 不得做日期运算");
        assertFalse(sql.toLowerCase().contains("to_char"), "日期边界在 Java 侧算好，SQL 不得做日期运算");
        assertFalse(sql.contains("tenant_id"), "租户条件由拦截器追加，不得手写");

        assertTrue(sql.contains("CASE WHEN UPPER(value_type) IN ('NUMBER', 'BOOL', 'JSON') THEN NULL ELSE tag_value END AS g_value"),
                "空 valueless 清单时退化为按行自身 value_type 折叠，实际 SQL：" + sql);
        assertFalse(sql.contains("OR tag_code IN"), "空清单不得渲染 tag_code IN ()");
        assertTrue(sql.contains("PARTITION BY gf.tag_code, gf.g_value, gf.result_source, gf.target_id"),
                "完整分组键必须把 target_id 纳入 island 分区");
        assertTrue(sql.contains("GROUP BY seg.tag_code, seg.g_value, seg.result_source, seg.target_id, seg.island"),
                "帧级按完整分组键 + island 聚段");
        assertTrue(sql.contains("GROUP BY d.tag_code, d.g_value, d.result_source, d.target_id"),
                "clip 级按完整分组键 + 原始区间聚合");
        assertEquals(2, countOccurrences(sql, "JOIN gm"), "FRAME / CLIP 两个分支都要带出组元数据");
        assertTrue(sql.contains("'UNIVERSE' AS lvl"), "缺少 U 全集搭车回传分支");
        assertEquals(2, countOccurrences(sql, "UNION ALL"), "三个分支应由两个 UNION ALL 连接（一次扫描）");

        // 继承字段沿用 TagSegmentRow 的七个别名契约；本语句额外三个列必须落在子类字段上
        assertSegmentAliasesMatchDto(sql);
        for (String alias : List.of("targetId", "tagName", "valueType")) {
            assertTrue(sql.contains("AS \"" + alias + "\""), "完整分组键段 SQL 缺少列别名 " + alias + "，实际 SQL：" + sql);
            assertFieldExists(TagSegmentFullGroupRow.class, alias);
        }
        assertFalse(RESERVED_ALIAS.matcher(sql).find(), "别名不得裸写 JSqlParser 保留字");

        // valueless 清单非空：清单内 tag_code 一并抹除，与行自身 value_type 检查取并集
        BoundSql withValueless = boundSql(configuration, SEGMENT_NS + ".selectTagSegmentsByFullGroupKey",
                params("clipNo", "C1", "valuelessTagCodes", List.of("tag_num", "tag_bool"),
                        "timeWindows", List.of(new CreateTimeWindow(
                                LocalDateTime.of(2026, 11, 1, 0, 0), LocalDateTime.of(2026, 12, 1, 0, 0)))));
        String valuelessSql = normalize(withValueless.getSql());
        assertTrue(valuelessSql.contains("CASE WHEN UPPER(value_type) IN ('NUMBER', 'BOOL', 'JSON') "
                        + "OR tag_code IN ( ? , ? ) THEN NULL ELSE tag_value END AS g_value"),
                "下推 valueless 清单必须追加到 CASE 折叠条件，实际 SQL：" + valuelessSql);
        List<String> properties = withValueless.getParameterMappings().stream()
                .map(ParameterMapping::getProperty).toList();
        assertEquals(5, properties.size(), "clipNo + 2 个 valueless code + 窗口起止共 5 个参数");
        assertEquals(List.of("__frch_valuelessCode_0", "__frch_valuelessCode_1", "clipNo"),
                properties.subList(0, 3), "valueless 清单必须逐个 #{} 绑定，不得拼接进 SQL 文本");
        // foreach 的 __frch_ 序号是 MyBatis 动态上下文内的全局计数，只断言窗口属性后缀
        assertTrue(properties.get(3).endsWith(".startInclusive") && properties.get(4).endsWith(".endExclusive"),
                "分区窗口起止必须 #{} 绑定，实际参数：" + properties);
    }

    @Test
    void shouldPinIncludedTagCodesPushDownContract() {
        Configuration configuration = parsePgMapper("mapper/pg/TagSegmentMapper.xml");
        BoundSql bound = boundSql(configuration, SEGMENT_NS + ".selectTagSegments",
                params("clipNo", "C1", "valuelessTagCodes", List.of(), "includedTagCodes", List.of("tag_clip_metric_a"),
                        "timeWindows", twoWindows()));
        String sql = normalize(bound.getSql());
        assertNoPlaceholderLeft(sql);

        // gf 与 CLIP 两个分支各渲染一次 IN 过滤；uf（U 全集）不得过滤
        assertEquals(2, countOccurrences(sql, "tag_code IN ( ? )"),
                "includedTagCodes 必须只过滤 gf 与 CLIP 两个分支，实际 SQL：" + sql);
        assertTrue(sql.contains("SELECT DISTINCT start_time AS frame_ts FROM d WHERE entity_type = 'FRAME' )"),
                "U 全集必须跨全部标签（空洞=无任何标签命中的帧），uf 不得随 includedTagCodes 过滤");
        List<String> props = bound.getParameterMappings().stream().map(ParameterMapping::getProperty).toList();
        assertEquals(7, props.size(), "clipNo + 2 个窗口起止 + gf/CLIP 各 1 个 includedTagCode 共 7 个参数");
        assertEquals("clipNo", props.get(0));
        assertEquals(4, props.stream().filter(p -> p.endsWith(".startInclusive") || p.endsWith(".endExclusive")).count(),
                "2 个窗口起止必须 #{} 绑定，实际参数：" + props);
        assertEquals(2, props.stream().filter(p -> p.startsWith("__frch_includedTagCode_")).count(),
                "限定清单必须在 gf 与 CLIP 两个分支各逐个 #{} 绑定（foreach 会把 item 重写成 __frch_ 前缀），不得拼接进 SQL 文本");
        assertFalse(sql.contains("tag_clip_metric_a"), "限定清单绝不允许拼接进 SQL 文本");

        // 空清单：两个分支都不渲染 IN
        BoundSql empty = boundSql(configuration, SEGMENT_NS + ".selectTagSegments",
                params("clipNo", "C1", "valuelessTagCodes", List.of(), "includedTagCodes", List.of(),
                        "timeWindows", twoWindows()));
        assertFalse(normalize(empty.getSql()).contains("tag_code IN"), "空限定清单不应渲染 IN");
        assertEquals(5, empty.getParameterMappings().size(), "空限定清单时剩 clipNo + 2 个窗口起止共 5 个参数");
    }

    @Test
    void shouldPinSelectTagFramesContract() throws NoSuchMethodException {
        Configuration configuration = parsePgMapper("mapper/pg/TagSegmentMapper.xml");
        assertEquals(Long.class,
                configuration.getMappedStatement(SEGMENT_NS + ".selectTagFrames").getResultMaps().get(0).getType(),
                "单列查询必须直接映射为 Long，避免 DTO 列数不匹配");

        InterceptorIgnore ignore = TagSegmentMapper.class
                .getMethod("selectTagFrames", String.class, String.class, String.class, String.class, List.class)
                .getAnnotation(InterceptorIgnore.class);
        assertNotNull(ignore, "selectTagFrames 必须标注 @InterceptorIgnore 跳过租户改写");
        assertEquals("true", ignore.tenantLine(), "infra_tag_result 无 tenant_id 列，只需跳过 tenantLine");

        // tagValue 非空：值过滤走 #{} 绑定
        BoundSql withValue = boundSql(configuration, SEGMENT_NS + ".selectTagFrames",
                params("clipNo", "C1", "tagCode", "tag_a", "tagValue", "v1", "resultSource", "RULE",
                        "timeWindows", twoWindows()));
        String sql = normalize(withValue.getSql());
        assertTrue(sql.contains("SELECT DISTINCT start_time"), "多 target 重复帧必须 DISTINCT");
        assertTrue(sql.contains("FROM infra_tag_result"), "明细表为 PG infra_tag_result");
        assertTrue(sql.contains("entity_type = 'FRAME'"), "只取帧级命中行");
        assertTrue(sql.contains("start_time IS NOT NULL"));
        assertTrue(sql.contains("deleted = 0"), "必须排除逻辑删除行");
        assertTrue(sql.contains("tag_value = ?"), "tagValue 非空时必须加值过滤");
        assertWindowRendered(sql, 2);
        assertEquals(8, withValue.getParameterMappings().size(), "clipNo/tagCode/resultSource/tagValue + 2 个窗口起止全部 #{} 绑定");
        assertFalse(sql.contains("ORDER BY"), "排序与单位归一化在 Java 侧，SQL 不放大单位");
        assertFalse(RESERVED_ALIAS.matcher(sql).find(), "别名不得裸写 JSqlParser 保留字");

        // valueless（tagValue=null）：不加值过滤，与汇总的 g_value 折叠口径一致
        BoundSql withoutValue = boundSql(configuration, SEGMENT_NS + ".selectTagFrames",
                params("clipNo", "C1", "tagCode", "tag_a", "tagValue", null, "resultSource", "RULE",
                        "timeWindows", twoWindows()));
        String degraded = normalize(withoutValue.getSql());
        assertFalse(degraded.contains("tag_value"), "valueless 时不应加值过滤");
        assertEquals(7, withoutValue.getParameterMappings().size(), "clipNo/tagCode/resultSource + 2 个窗口起止");
    }

    @Test
    void shouldPinSelectTagClipIntervalsContract() throws NoSuchMethodException {
        Configuration configuration = parsePgMapper("mapper/pg/TagSegmentMapper.xml");
        assertEquals(TagSegmentRow.class,
                configuration.getMappedStatement(SEGMENT_NS + ".selectTagClipIntervals").getResultMaps().get(0).getType(),
                "CLIP 区间行复用 TagSegmentRow，列别名必须与 DTO 对齐");

        InterceptorIgnore ignore = TagSegmentMapper.class
                .getMethod("selectTagClipIntervals", String.class, String.class, String.class, String.class, List.class)
                .getAnnotation(InterceptorIgnore.class);
        assertNotNull(ignore, "selectTagClipIntervals 必须标注 @InterceptorIgnore 跳过租户改写");
        assertEquals("true", ignore.tenantLine());

        BoundSql withValue = boundSql(configuration, SEGMENT_NS + ".selectTagClipIntervals",
                params("clipNo", "C1", "tagCode", "tag_a", "tagValue", "v1", "resultSource", "RULE",
                        "timeWindows", twoWindows()));
        String sql = normalize(withValue.getSql());
        assertNoPlaceholderLeft(sql);
        assertSegmentAliasesMatchDto(sql);

        assertTrue(sql.contains("SELECT DISTINCT 'CLIP' AS lvl"), "必须 DISTINCT 去 target 重复，且行为 clip 级");
        assertTrue(sql.contains("FROM infra_tag_result"));
        assertTrue(sql.contains("entity_type = 'CLIP'"), "只取 clip 级区间行");
        assertTrue(sql.contains("deleted = 0"), "必须排除逻辑删除行");
        assertTrue(sql.contains("tag_value = ?"), "tagValue 非空时必须加值过滤");
        assertFalse(sql.contains("start_time IS NOT NULL"), "start_time 可为 null（覆盖整个 clip），不得过滤");
        assertFalse(sql.contains("ORDER BY"), "排序在 Java 侧，SQL 不放大单位");
        assertFalse(RESERVED_ALIAS.matcher(sql).find());
        assertWindowRendered(sql, 2);
        assertEquals(8, withValue.getParameterMappings().size(), "clipNo/tagCode/resultSource/tagValue + 2 个窗口起止");

        BoundSql withoutValue = boundSql(configuration, SEGMENT_NS + ".selectTagClipIntervals",
                params("clipNo", "C1", "tagCode", "tag_a", "tagValue", null, "resultSource", "RULE",
                        "timeWindows", twoWindows()));
        assertFalse(normalize(withoutValue.getSql()).contains("tag_value = ?"), "valueless 时不应加值过滤");
        assertEquals(7, withoutValue.getParameterMappings().size(), "clipNo/tagCode/resultSource + 2 个窗口起止");
    }

    @Test
    void shouldPinSelectTargetRowsContract() throws NoSuchMethodException {
        Configuration configuration = parsePgMapper("mapper/pg/TagSegmentMapper.xml");
        assertEquals(TargetRow.class,
                configuration.getMappedStatement(SEGMENT_NS + ".selectTargetRows").getResultMaps().get(0).getType(),
                "行 DTO 必须是 Lombok class（record 在部分列查询下抛 ExecutorException）");

        InterceptorIgnore ignore = TagSegmentMapper.class
                .getMethod("selectTargetRows", String.class, List.class)
                .getAnnotation(InterceptorIgnore.class);
        assertNotNull(ignore, "selectTargetRows 必须标注 @InterceptorIgnore 跳过租户改写");
        assertEquals("true", ignore.tenantLine(), "infra_tag_result 无 tenant_id 列，只需跳过 tenantLine");

        BoundSql bound = boundSql(configuration, SEGMENT_NS + ".selectTargetRows",
                params("clipNo", "C1", "timeWindows", twoWindows()));
        String sql = normalize(bound.getSql());
        assertNoPlaceholderLeft(sql);

        // 九个列别名与 TargetRow 字段逐一对齐（PG 下别名双引号保形）
        for (String alias : List.of("entityType", "targetId", "tagCode", "tagName", "valueType",
                "tagValue", "resultSource", "startTime", "endTime")) {
            assertTrue(sql.contains("AS \"" + alias + "\""), "目标行 SQL 缺少列别名 " + alias + "，实际 SQL：" + sql);
            assertFieldExists(TargetRow.class, alias);
        }

        assertTrue(sql.contains("FROM infra_tag_result"), "明细表为 PG infra_tag_result");
        assertTrue(sql.contains("entity_id = ?"), "按 entity_id 点查（列里装 clip_no）");
        assertTrue(sql.contains("target_id IS NOT NULL"), "分组维度：只要 target_id 非空都算目标物");
        assertTrue(sql.contains("deleted = 0"), "必须排除逻辑删除行");
        assertFalse(sql.contains("entity_type IN"), "需求明确不按 entity_type 过滤，加过滤反而可能漏掉潜在形态");
        assertTrue(sql.contains("ORDER BY target_id, tag_code, result_source"), "组序沿用 SQL 天然序，前端行序才稳定");
        assertFalse(RESERVED_ALIAS.matcher(sql).find(), "别名不得裸写 JSqlParser 保留字");
        assertWindowRendered(sql, 2);
        assertTrue(sql.indexOf("create_time >= ?") < sql.indexOf("ORDER BY"), "窗口条件必须在 ORDER BY 之前的 WHERE 层");
        assertEquals(5, bound.getParameterMappings().size(), "clipNo + 2 个窗口起止共 5 个参数，全部 #{} 绑定");
    }

    @Test
    void shouldPinSelectTargetRowsByTargetIdContract() throws NoSuchMethodException {
        Configuration configuration = parsePgMapper("mapper/pg/TagSegmentMapper.xml");
        assertEquals(TargetRow.class,
                configuration.getMappedStatement(SEGMENT_NS + ".selectTargetRowsByTargetId").getResultMaps().get(0).getType(),
                "行 DTO 必须是 Lombok class（record 在部分列查询下抛 ExecutorException）");

        InterceptorIgnore ignore = TagSegmentMapper.class
                .getMethod("selectTargetRowsByTargetId", String.class, String.class, List.class)
                .getAnnotation(InterceptorIgnore.class);
        assertNotNull(ignore, "selectTargetRowsByTargetId 必须标注 @InterceptorIgnore 跳过租户改写");
        assertEquals("true", ignore.tenantLine(), "infra_tag_result 无 tenant_id 列，只需跳过 tenantLine");

        BoundSql bound = boundSql(configuration, SEGMENT_NS + ".selectTargetRowsByTargetId",
                params("clipNo", "C1", "targetId", "obj_3", "timeWindows", twoWindows()));
        String sql = normalize(bound.getSql());
        assertNoPlaceholderLeft(sql);

        // 九个列别名与 TargetRow 字段逐一对齐（PG 下别名双引号保形），与 selectTargetRows 同形
        for (String alias : List.of("entityType", "targetId", "tagCode", "tagName", "valueType",
                "tagValue", "resultSource", "startTime", "endTime")) {
            assertTrue(sql.contains("AS \"" + alias + "\""), "目标行 SQL 缺少列别名 " + alias + "，实际 SQL：" + sql);
        }

        assertTrue(sql.contains("FROM infra_tag_result"), "明细表为 PG infra_tag_result");
        assertTrue(sql.contains("entity_id = ?"), "按 entity_id 点查（列里装 clip_no）");
        assertTrue(sql.contains("target_id = ?"), "必须按 targetId 精确过滤");
        assertFalse(sql.contains("target_id IS NOT NULL"), "精确过滤后无需再判非空");
        assertTrue(sql.contains("deleted = 0"), "必须排除逻辑删除行");
        assertFalse(sql.contains("entity_type IN"), "与 selectTargetRows 同口径：不按 entity_type 过滤");
        assertTrue(sql.contains("ORDER BY tag_code, result_source"), "组内沿用 SQL 天然序，帧内标签行序才稳定");
        assertFalse(RESERVED_ALIAS.matcher(sql).find(), "别名不得裸写 JSqlParser 保留字");
        assertWindowRendered(sql, 2);
        assertTrue(sql.indexOf("create_time >= ?") < sql.indexOf("ORDER BY"), "窗口条件必须在 ORDER BY 之前的 WHERE 层");
        assertEquals(6, bound.getParameterMappings().size(), "clipNo/targetId + 2 个窗口起止共 6 个参数，全部 #{} 绑定");
    }

    /**
     * 批量段 SQL（batchByNo）：entity_id IN 绑定、island/U 全集按 entity_id 分区、
     * 分区窗口落在基表扫描层 CTE d、参数序 clipNos → valueless → windows。
     */
    @Test
    void shouldPinSelectTagSegmentsByClipNosWindowContract() throws NoSuchMethodException {
        Configuration configuration = parsePgMapper("mapper/pg/TagSegmentMapper.xml");
        assertEquals(TagSegmentRow.class,
                configuration.getMappedStatement(SEGMENT_NS + ".selectTagSegmentsByClipNos").getResultMaps().get(0).getType(),
                "批量段行复用 TagSegmentRow");

        InterceptorIgnore ignore = TagSegmentMapper.class
                .getMethod("selectTagSegmentsByClipNos", List.class, Collection.class, List.class)
                .getAnnotation(InterceptorIgnore.class);
        assertNotNull(ignore, "selectTagSegmentsByClipNos 必须标注 @InterceptorIgnore 跳过租户改写");
        assertEquals("true", ignore.tenantLine());

        BoundSql bound = boundSql(configuration, SEGMENT_NS + ".selectTagSegmentsByClipNos",
                params("clipNos", List.of("C1", "C2"), "valuelessTagCodes", List.of(), "timeWindows", twoWindows()));
        String sql = normalize(bound.getSql());
        assertNoPlaceholderLeft(sql);
        assertSegmentAliasesMatchDto(sql);

        assertTrue(sql.contains("FROM infra_tag_result"), "明细表为 PG infra_tag_result");
        assertTrue(sql.contains("entity_id IN ( ? , ? )"), "批量按 entity_id IN 点查，逐个 #{} 绑定");
        assertTrue(sql.contains("deleted = 0"), "必须排除逻辑删除行");
        assertTrue(sql.contains("PARTITION BY entity_id ORDER BY frame_ts"), "U 全集排名必须按 entity_id 分区，不能跨 clip 混算");
        assertTrue(sql.contains("PARTITION BY gf.entity_id, gf.tag_code, gf.g_value, gf.result_source"),
                "island 组内排名必须按 entity_id 分区");
        assertWindowRendered(sql, 2);
        assertTrue(sql.contains("(create_time >= ? AND create_time < ?) OR (create_time >= ? AND create_time < ?)"),
                "两个窗口必须以 OR 连接，实际 SQL：" + sql);
        assertTrue(sql.indexOf("create_time >= ?") < sql.indexOf("uf AS"),
                "窗口条件必须在基表扫描层 CTE d 内，不得加在派生层（否则分区裁剪不生效）");
        assertFalse(sql.contains("tenant_id"), "租户条件由拦截器追加，不得手写");

        List<String> props = bound.getParameterMappings().stream().map(ParameterMapping::getProperty).toList();
        assertEquals(6, props.size(), "2 个 clipNo + 2 个窗口起止共 6 个参数");
        assertEquals(List.of("__frch_clipNo_0", "__frch_clipNo_1"), props.subList(0, 2), "clipNos 逐个 #{} 绑定");
        assertTrue(props.get(2).endsWith(".startInclusive") && props.get(3).endsWith(".endExclusive")
                        && props.get(4).endsWith(".startInclusive") && props.get(5).endsWith(".endExclusive"),
                "分区窗口起止必须 #{} 绑定，实际参数：" + props);
    }

    /**
     * 明细批量 SQL（tagResults）：组合 OR 组与窗口 OR 组各自带外层括号并列、窗口组在组合组之后 ORDER BY 之前、
     * 参数序 clipNos → tagCodeValues → windows。
     */
    @Test
    void shouldPinSelectTagResultRowsByClipNosWindowContract() throws NoSuchMethodException {
        Configuration configuration = parsePgMapper("mapper/pg/TagSegmentMapper.xml");
        assertEquals(TargetRow.class,
                configuration.getMappedStatement(SEGMENT_NS + ".selectTagResultRowsByClipNos").getResultMaps().get(0).getType(),
                "明细行复用 TargetRow");

        InterceptorIgnore ignore = TagSegmentMapper.class
                .getMethod("selectTagResultRowsByClipNos", List.class, List.class, List.class)
                .getAnnotation(InterceptorIgnore.class);
        assertNotNull(ignore, "selectTagResultRowsByClipNos 必须标注 @InterceptorIgnore 跳过租户改写");
        assertEquals("true", ignore.tenantLine());

        BoundSql bound = boundSql(configuration, SEGMENT_NS + ".selectTagResultRowsByClipNos",
                params("clipNos", List.of("C1", "C2"),
                        "tagCodeValues", List.of(new TagCodeValue("tag_a", null), new TagCodeValue("tag_b", "v1")),
                        "timeWindows", twoWindows()));
        String sql = normalize(bound.getSql());
        assertNoPlaceholderLeft(sql);

        assertTrue(sql.contains("FROM infra_tag_result"), "明细表为 PG infra_tag_result");
        assertTrue(sql.contains("entity_id IN ( ? , ? )"), "批量按 entity_id IN 点查");
        assertTrue(sql.contains("deleted = 0"), "必须排除逻辑删除行");
        assertTrue(sql.contains("(tag_code = ? ) OR (tag_code = ? AND tag_value = ? )"),
                "组合间 OR 并集，valueless 组合不做值过滤，实际 SQL：" + sql);
        assertWindowRendered(sql, 2);
        assertTrue(sql.contains("(create_time >= ? AND create_time < ?) OR (create_time >= ? AND create_time < ?)"),
                "两个窗口必须以 OR 连接，实际 SQL：" + sql);
        assertTrue(sql.indexOf("tag_code = ?") < sql.indexOf("create_time >= ?"), "窗口组应在组合 OR 组之后");
        assertTrue(sql.indexOf("create_time >= ?") < sql.indexOf("ORDER BY"), "窗口组应在 ORDER BY 之前");
        assertTrue(sql.contains("ORDER BY entity_id, tag_code, entity_type, target_id, start_time"), "行序契约");
        assertFalse(sql.contains("tenant_id"), "租户条件由拦截器追加，不得手写");

        List<String> props = bound.getParameterMappings().stream().map(ParameterMapping::getProperty).toList();
        assertEquals(9, props.size(), "2 clipNo + 3 组合参数（tag_a 无值 1 + tag_b 有值 2）+ 4 窗口起止共 9 个参数");
        assertEquals(List.of("__frch_clipNo_0", "__frch_clipNo_1"), props.subList(0, 2), "clipNos 逐个 #{} 绑定");
        assertEquals(3, props.stream().filter(p -> p.startsWith("__frch_pair_")).count(), "组合参数逐个 #{} 绑定");
        assertEquals(4, props.stream().filter(p -> p.endsWith(".startInclusive") || p.endsWith(".endExclusive")).count(),
                "2 个窗口起止必须 #{} 绑定，实际参数：" + props);
    }

    @Test
    void shouldPinTagGroupSqlContract() {
        Configuration configuration = parseSelectDbMapper("mapper/selectdb/TagStatMapper.xml");
        assertEquals(TagGroupRow.class,
                configuration.getMappedStatement(STAT_NS + ".selectTagGroupsByClipNo").getResultMaps().get(0).getType());

        BoundSql bound = boundSql(configuration, STAT_NS + ".selectTagGroupsByClipNo",
                params("clipNo", "C1", "includedTagCodes", List.of(), "excludedTagCodes", List.of()));
        String sql = normalize(bound.getSql());
        assertNoPlaceholderLeft(sql);
        assertGroupAliasesMatchDto(sql);

        assertTrue(sql.contains(DWS_DB + ".v_tag_code_stat_clip_di"), "分组清单必须取数仓分组统计表");
        assertTrue(sql.contains("WHERE clip_id = ?"));
        assertTrue(sql.contains("MAX(tag_name) AS tagName"), "tag_name 用 MAX 收敛防脏数据行翻倍");
        assertTrue(sql.contains("MAX(value_type) AS valueType"), "value_type 用 MAX 收敛，Java 侧据此折叠 valueless 分组");
        assertTrue(sql.contains("GROUP BY tag_code, tag_value, result_source"), "分组键必须是三列");
        assertTrue(sql.contains("ORDER BY tag_code, tag_value, result_source"), "缺了稳定行序前端会抖");
        assertFalse(sql.contains("NOT IN"), "空排除清单不应渲染 NOT IN");
        assertFalse(sql.contains("tag_code IN"), "空限定清单不应渲染 IN");
        assertEquals(1, bound.getParameterMappings().size());
    }

    @Test
    void shouldPinExcludedTagCodesNotInContract() {
        Configuration configuration = parseSelectDbMapper("mapper/selectdb/TagStatMapper.xml");
        List<String> excluded = List.of("tag_clip_metric_a", "tag_clip_metric_b");

        // ① 汇总分组清单：非空排除清单 → NOT IN 且逐个 #{} 绑定，绝不拼接
        BoundSql groupBound = boundSql(configuration, STAT_NS + ".selectTagGroupsByClipNo",
                params("clipNo", "C1", "includedTagCodes", List.of(), "excludedTagCodes", excluded));
        String groupSql = normalize(groupBound.getSql());
        assertTrue(groupSql.contains("tag_code NOT IN"),
                "非空排除清单必须渲染 NOT IN，实际 SQL：" + groupSql);
        assertEquals(3, groupBound.getParameterMappings().size(), "clipNo + 2 个排除 tagCode 全部 #{} 绑定");
        assertFalse(groupSql.contains("tag_clip_metric_a"), "排除清单绝不允许拼接进 SQL 文本");

        BoundSql groupBatchBound = boundSql(configuration, STAT_NS + ".selectTagGroupsByClipNos",
                params("clipNos", List.of("C1"), "includedTagCodes", List.of(), "excludedTagCodes", excluded));
        assertTrue(normalize(groupBatchBound.getSql()).contains("tag_code NOT IN"),
                "批量分组清单必须同样渲染 NOT IN");
        assertEquals(3, groupBatchBound.getParameterMappings().size(), "clipNo + 2 个排除 tagCode");

        // ①' 质量标签汇总：非空限定清单 → IN，且不渲染 NOT IN
        List<String> included = List.of("tag_clip_metric_a");
        BoundSql includedBound = boundSql(configuration, STAT_NS + ".selectTagGroupsByClipNo",
                params("clipNo", "C1", "includedTagCodes", included, "excludedTagCodes", List.of()));
        String includedSql = normalize(includedBound.getSql());
        assertTrue(includedSql.contains("tag_code IN"), "质量标签汇总必须渲染 IN，实际 SQL：" + includedSql);
        assertFalse(includedSql.contains("NOT IN"), "未配置排除清单时不得渲染 NOT IN");
        assertEquals(2, includedBound.getParameterMappings().size(), "clipNo + 1 个质量 tagCode");
        assertFalse(includedSql.contains("tag_clip_metric_a"), "限定清单绝不允许拼接进 SQL 文本");

        // ② 分布统计交集路径（clipIds 下推，无 SQL 端 LIMIT）
        TagSearchQuery statsQuery = new TagSearchQuery("stats", null, null, null, null, 0,
                List.of("C1"), "tag_code", null, null, "20260101", "20260131",
                null, null, null, null, null, null, null, null, null, null, null, null);
        BoundSql statsBound = boundSql(configuration, STAT_NS + ".tagSearchStats",
                params("query", statsQuery, "excludedTagCodes", excluded));
        String statsSql = normalize(statsBound.getSql());
        assertTrue(statsSql.contains("tag_code NOT IN"),
                "交集路径统计必须渲染 NOT IN，实际 SQL：" + statsSql);
        assertEquals(3, statsBound.getParameterMappings().size(), "clipId + 2 个排除 tagCode");

        // ③ dist-tag 快路径：SQL 端 LIMIT，排除必须在 SQL 内完成
        TagStatWarehouseQuery warehouseQuery = new TagStatWarehouseQuery();
        warehouseQuery.setClipStartDateStart("2026-01-01");
        warehouseQuery.setClipStartDateEnd("2026-01-31");
        warehouseQuery.setGroupBy("tag_code");
        warehouseQuery.setLimit(50);
        BoundSql warehouseBound = boundSql(configuration, STAT_NS + ".tagSearchStatsWarehouse",
                params("query", warehouseQuery, "excludedTagCodes", excluded));
        String warehouseSql = normalize(warehouseBound.getSql());
        assertTrue(warehouseSql.contains("tag_code NOT IN"),
                "快路径统计必须渲染 NOT IN，实际 SQL：" + warehouseSql);
        assertEquals(5, warehouseBound.getParameterMappings().size(), "起止日期 + 2 个排除 tagCode + limit");
    }

    /**
     * 打标来源过滤：resultSources 非空时 dist-tag 回退交集路径（canTagFastQuery 拒绝快路径），
     * 数仓快查语句不消费来源条件；仅慢路径统计按 result_source IN 过滤 tag 行。
     */
    @Test
    void shouldRenderResultSourceFilterOnlyInSlowPathStats() {
        Configuration configuration = parseSelectDbMapper("mapper/selectdb/TagStatMapper.xml");
        TagStatWarehouseQuery warehouseQuery = new TagStatWarehouseQuery();
        warehouseQuery.setClipStartDateStart("2026-01-01");
        warehouseQuery.setClipStartDateEnd("2026-01-31");
        warehouseQuery.setGroupBy("tag_code");
        warehouseQuery.setLimit(50);
        String warehouseSql = normalize(boundSql(configuration, STAT_NS + ".tagSearchStatsWarehouse",
                params("query", warehouseQuery, "excludedTagCodes", List.of())).getSql());
        assertFalse(warehouseSql.contains("result_source"), "数仓快查不消费来源条件：" + warehouseSql);

        TagSearchQuery slowQuery = new TagSearchQuery("stats", null, null, null, null, 0,
                List.of("C1"), "tag_code", null, null, "20260101", "20260131",
                null, null, null, null, null, null, null, null, null, null, null,
                List.of("AI", "MANUAL"));
        BoundSql slowBound = boundSql(configuration, STAT_NS + ".tagSearchStats",
                params("query", slowQuery, "excludedTagCodes", List.of()));
        String slowSql = normalize(slowBound.getSql());
        assertTrue(slowSql.contains("result_source IN"), slowSql);
        assertEquals(3, slowBound.getParameterMappings().size(), "clipId + 2 个来源");

        TagSearchQuery noSourceQuery = new TagSearchQuery("stats", null, null, null, null, 0,
                List.of("C1"), "tag_code", null, null, "20260101", "20260131",
                null, null, null, null, null, null, null, null, null, null, null, null);
        String noSourceSql = normalize(boundSql(configuration, STAT_NS + ".tagSearchStats",
                params("query", noSourceQuery, "excludedTagCodes", List.of())).getSql());
        assertFalse(noSourceSql.contains("result_source"), noSourceSql);
    }

    @Test
    void shouldNotTouchExistingSelectTagsByClipNos() {
        Configuration configuration = parseSelectDbMapper("mapper/selectdb/TagStatMapper.xml");
        String sql = normalize(boundSql(configuration, STAT_NS + ".selectTagsByClipNos",
                params("clipNos", List.of("C1", "C2"))).getSql());

        // 回归护栏：该语句在分布统计链路（ClipDetailFetcher）上，口径不得被本次需求带偏
        assertTrue(sql.contains("GROUP BY clip_id,tag_code,tag_value"), "既有分组口径被改动");
        assertFalse(sql.contains("value_type"), "既有语句不应被塞进 value_type");
        assertFalse(sql.contains("result_source"), "既有语句不应被塞进 result_source");
        assertFalse(sql.contains("ORDER BY"), "既有语句原本不排序，不要新增排序");
    }

    /**
     * Clip 标签生成日期汇总点查（v_dwd_clip_tag_date）：dwd 库占位符、clip_id 装 clip_no、
     * 单列 String 映射、LIMIT 1 防御多行；日期 → 月份窗口收敛在 Java 侧，SQL 不做日期运算。
     */
    @Test
    void shouldPinClipTagDateSqlContract() {
        Configuration configuration = parseSelectDbMapper("mapper/selectdb/ClipTagDateMapper.xml");
        String ns = "com.deepway.adc.datamini.dal.mapper.selectdb.ClipTagDateMapper";
        assertEquals(String.class,
                configuration.getMappedStatement(ns + ".selectTagDateByClipNo").getResultMaps().get(0).getType(),
                "单列查询直接映射为 String");

        BoundSql bound = boundSql(configuration, ns + ".selectTagDateByClipNo", params("clipNo", "C1"));
        String sql = normalize(bound.getSql());
        assertNoPlaceholderLeft(sql);
        assertTrue(sql.contains("FROM " + DWD_DB + ".v_dwd_clip_tag_date"), "日期汇总必须取数仓 dwd 层视图");
        assertTrue(sql.contains("WHERE clip_id = ?"), "clip_id 列装 clip_no，按 clipNo 点查");
        assertTrue(sql.contains("LIMIT 1"), "防御历史覆盖写入留下的多行");
        assertFalse(sql.toLowerCase().contains("date_format"), "日期收敛在 Java 侧，SQL 不得做日期运算");
        assertEquals(1, bound.getParameterMappings().size(), "仅 clipNo 一个参数，#{} 绑定");
        assertEquals("clipNo", bound.getParameterMappings().get(0).getProperty());
    }

    /**
     * Clip 标签生成日期汇总批量版（v_dwd_clip_tag_date）：dwd 库占位符、clip_id IN 逐个绑定、
     * 行 DTO 为 Lombok class、不加 LIMIT、SQL 不做日期运算。
     */
    @Test
    void shouldPinClipTagDateBatchSqlContract() {
        Configuration configuration = parseSelectDbMapper("mapper/selectdb/ClipTagDateMapper.xml");
        String ns = "com.deepway.adc.datamini.dal.mapper.selectdb.ClipTagDateMapper";
        assertEquals(ClipTagDateDO.class,
                configuration.getMappedStatement(ns + ".selectTagDateByClipNos").getResultMaps().get(0).getType(),
                "批量日期行必须是 Lombok class ClipTagDateRow（record 在部分列查询下抛 ExecutorException）");
        assertFieldExists(ClipTagDateDO.class, "clipId");
        assertFieldExists(ClipTagDateDO.class, "tagDate");

        BoundSql bound = boundSql(configuration, ns + ".selectTagDateByClipNos", params("clipNos", List.of("C1", "C2")));
        String sql = normalize(bound.getSql());
        assertNoPlaceholderLeft(sql);
        assertTrue(sql.contains("FROM " + DWD_DB + ".v_dwd_clip_tag_date"), "日期汇总必须取数仓 dwd 层视图");
        assertTrue(sql.contains("clip_id AS clipId"), "clip_id 列装 clip_no，别名对齐 DTO 字段");
        assertTrue(sql.contains("tag_date AS tagDate"), "tag_date 原文别名对齐 DTO 字段");
        assertTrue(sql.contains("WHERE clip_id IN ( ? , ? )"), "批量按 clip_id IN 点查，逐个 #{} 绑定");
        assertFalse(sql.contains("LIMIT"), "批量不加 LIMIT：每 clip 一行，历史多行重复贡献相同月份去重无害");
        assertFalse(sql.toLowerCase().contains("date_format"), "日期收敛在 Java 侧，SQL 不得做日期运算");
        assertEquals(List.of("__frch_clipNo_0", "__frch_clipNo_1"),
                bound.getParameterMappings().stream().map(ParameterMapping::getProperty).toList(),
                "clipNos 逐个 #{} 绑定，不得拼接进 SQL 文本");
    }

    @Test
    void shouldPinClipFrameSqlContract() {
        Configuration configuration = parsePgMapper("mapper/pg/ClipFrameMapper.xml");
        assertEquals(ClipFrameDO.class,
                configuration.getMappedStatement(FRAME_NS + ".selectByClipNo").getResultMaps().get(0).getType());

        BoundSql bound = boundSql(configuration, FRAME_NS + ".selectByClipNo", params("clipNo", "C1"));
        String sql = normalize(bound.getSql());

        assertTrue(sql.contains("SELECT clip_no, frame_ids FROM dm_clip_frame"), "只查两列，实际 SQL：" + sql);
        assertTrue(sql.contains("clip_no = ?"));
        assertTrue(sql.contains("deleted = 0"));
        assertTrue(sql.contains("LIMIT 1"), "防御历史覆盖写入留下的多行");
        assertFalse(sql.contains("tenant_id"), "租户条件由拦截器追加，不得手写");
        assertFalse(RESERVED_ALIAS.matcher(sql).find(),
                "别名不得裸写 JSqlParser 保留字（TenantLineInnerInterceptor 解析阶段即抛异常）");
        assertEquals(1, bound.getParameterMappings().size());

        // 列名靠 mapUnderscoreToCamelCase 映射，DTO 必须有对应字段
        assertFieldExists(ClipFrameDO.class, "clipNo");
        assertFieldExists(ClipFrameDO.class, "frameIds");
    }

    @Test
    void shouldResolveAllSchemaPlaceholdersAndTolerateNull() {
        String xml = "<mapper><select id=\"x\">FROM ${dbs.dws}.s JOIN ${dbs.ads}.a JOIN ${dbs.dwd}.d</select></mapper>";
        assertEquals("<mapper><select id=\"x\">FROM dws_db.s JOIN ads_db.a JOIN dwd_db.d</select></mapper>",
                SelectDBConfiguration.resolveDbsPlaceholders(xml, DWS_DB, ADS_DB, DWD_DB));

        // null 不得抛 NPE（Properties.setProperty 不接受 null 值）：否则漏配的环境直接起不来
        assertDoesNotThrow(() -> SelectDBConfiguration.resolveDbsPlaceholders(xml, null, null, null));
    }

    // ==================== 断言辅助 ====================

    /** 段 SQL 的七个列别名必须与 TagSegmentRow 字段逐一对齐（列数/列名契约；PG 下别名双引号保形） */
    private static void assertSegmentAliasesMatchDto(String sql) {
        List<String> aliases = List.of("lvl", "tagCode", "gValue", "resultSource", "firstTs", "lastTs", "hitFrames");
        for (String alias : aliases) {
            String expected = "lvl".equals(alias) ? "AS lvl" : "AS \"" + alias + "\"";
            assertTrue(sql.contains(expected), "段 SQL 缺少列别名 " + expected + "，实际 SQL：" + sql);
            assertFieldExists(TagSegmentRow.class, alias);
        }
        assertEquals(aliases.size(), 7, "列数变化时必须同步更新 TagSegmentRow 与本契约");
    }

    /** 分组清单 SQL 的五个列别名必须与 TagGroupRow 字段逐一对齐 */
    private static void assertGroupAliasesMatchDto(String sql) {
        for (String alias : List.of("tagCode", "tagName", "valueType", "tagValue", "resultSource")) {
            assertTrue(sql.contains("AS " + alias), "分组 SQL 缺少列别名 " + alias + "，实际 SQL：" + sql);
            assertFieldExists(TagGroupRow.class, alias);
        }
    }

    /** 两个互不相邻的分区窗口（2026-11 与 2027-01），供各语句契约复用 */
    private static List<CreateTimeWindow> twoWindows() {
        return List.of(
                new CreateTimeWindow(LocalDateTime.of(2026, 11, 1, 0, 0), LocalDateTime.of(2026, 12, 1, 0, 0)),
                new CreateTimeWindow(LocalDateTime.of(2027, 1, 1, 0, 0), LocalDateTime.of(2027, 2, 1, 0, 0)));
    }

    /** 窗口必须逐个展开为裸左闭右开区间：每个分支各自约束分区键上下界，SQL 不得做日期运算 */
    private static void assertWindowRendered(String sql, int windowCount) {
        assertEquals(windowCount, countOccurrences(sql, "create_time >= ?"), "每个窗口分支各自约束分区键下界");
        assertEquals(windowCount, countOccurrences(sql, "create_time < ?"), "每个窗口分支各自约束分区键上界");
        assertTrue(sql.contains("(create_time >= ? AND create_time < ?)"), "窗口必须渲染为裸左闭右开区间，实际 SQL：" + sql);
        assertFalse(sql.toLowerCase().contains("date_trunc"), "日期边界在 Java 侧算好，SQL 不得做日期运算");
        assertFalse(sql.toLowerCase().contains("to_char"), "日期边界在 Java 侧算好，SQL 不得做日期运算");
    }

    private static void assertFieldExists(Class<?> type, String fieldName) {
        boolean exists = Arrays.stream(type.getDeclaredFields())
                .map(Field::getName)
                .anyMatch(fieldName::equals);
        assertTrue(exists, type.getSimpleName() + " 缺少字段 " + fieldName + "（列名与 DTO 字段必须对齐）");
    }

    /** selectdb 库名占位符在 XML 装载阶段替换，替换后 SQL 里不得残留 ${...} */
    private static void assertNoPlaceholderLeft(String sql) {
        assertFalse(sql.contains("${"), "库名占位符未被替换，SQL 会静默变成 FROM .表名：" + sql);
    }

    private static int countOccurrences(String text, String token) {
        int count = 0;
        int from = 0;
        while ((from = text.indexOf(token, from)) >= 0) {
            count++;
            from += token.length();
        }
        return count;
    }

    private static String normalize(String sql) {
        return sql.replaceAll("\\s+", " ").trim();
    }

    private static Map<String, Object> params(Object... keyValues) {
        Map<String, Object> map = new HashMap<>();
        for (int i = 0; i < keyValues.length; i += 2) {
            map.put((String) keyValues[i], keyValues[i + 1]);
        }
        return map;
    }

    private static BoundSql boundSql(Configuration configuration, String statementId, Map<String, Object> params) {
        assertNotNull(configuration.getMappedStatement(statementId), "缺少语句 " + statementId);
        return configuration.getMappedStatement(statementId).getBoundSql(params);
    }

    // ==================== mapper 解析 ====================

    /** selectdb mapper：先按生产同款流程替换 ${dbs.*} 占位符，再交给 MyBatis 解析 */
    private static Configuration parseSelectDbMapper(String resource) {
        try (InputStream in = Resources.getResourceAsStream(resource)) {
            String xml = new String(in.readAllBytes(), StandardCharsets.UTF_8);
            String resolved = SelectDBConfiguration.resolveDbsPlaceholders(xml, DWS_DB, ADS_DB, DWD_DB);
            return parse(resource, resolved, true);
        } catch (Exception e) {
            throw new IllegalStateException("解析 " + resource + " 失败", e);
        }
    }

    private static Configuration parsePgMapper(String resource) {
        try (InputStream in = Resources.getResourceAsStream(resource)) {
            return parse(resource, new String(in.readAllBytes(), StandardCharsets.UTF_8), true);
        } catch (Exception e) {
            throw new IllegalStateException("解析 " + resource + " 失败", e);
        }
    }

    private static Configuration parse(String resource, String xml, boolean mapUnderscoreToCamelCase) throws Exception {
        Configuration configuration = new Configuration();
        configuration.setMapUnderscoreToCamelCase(mapUnderscoreToCamelCase);
        try (InputStream in = new ByteArrayInputStream(xml.getBytes(StandardCharsets.UTF_8))) {
            new XMLMapperBuilder(in, configuration, resource, configuration.getSqlFragments()).parse();
        }
        return configuration;
    }
}

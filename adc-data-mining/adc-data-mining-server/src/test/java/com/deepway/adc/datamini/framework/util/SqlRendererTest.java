package com.deepway.adc.datamini.framework.util;

import com.deepway.adc.datamini.enums.DirectionEnum;
import com.deepway.adc.datamini.repository.query.tag.TagSearchQuery;
import org.apache.ibatis.binding.MapperMethod;
import org.apache.ibatis.builder.xml.XMLMapperBuilder;
import org.apache.ibatis.parsing.PropertyParser;
import org.apache.ibatis.session.Configuration;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;

import java.io.ByteArrayInputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.util.Arrays;
import java.util.List;
import java.util.Properties;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class SqlRendererTest {

    private static final String STATEMENT_PREFIX = "com.deepway.adc.datamini.dal.mapper.selectdb.TagSearchMapper.";

    private static Configuration configuration;

    /** 与 SelectDBConfiguration 一致：装载前用 PropertyParser 完成库名占位符替换 */
    @BeforeAll
    static void loadMapper() throws Exception {
        configuration = new Configuration();
        String resource = "mapper/selectdb/TagSearchMapper.xml";
        try (InputStream input = SqlRendererTest.class.getClassLoader().getResourceAsStream(resource)) {
            Properties variables = new Properties();
            variables.setProperty("dbs.dws", "dws");
            variables.setProperty("dbs.ads", "ads");
            String xml = PropertyParser.parse(new String(input.readAllBytes(), StandardCharsets.UTF_8), variables);
            new XMLMapperBuilder(new ByteArrayInputStream(xml.getBytes(StandardCharsets.UTF_8)),
                    configuration, resource, configuration.getSqlFragments()).parse();
        }
    }

    @Test
    void shouldInlineParametersOfUnifiedSelect() {
        TagSearchQuery query = query("SELECT DISTINCT clip_id FROM dws.v_tag_result_frame WHERE 1==1"
                        + " AND scene_tags['road'] = #{query.tagValues[0]}"
                        + " AND speed BETWEEN #{query.tagValues[1]} AND #{query.tagValues[2]}"
                        + " AND clip_id > #{query.cursor}",
                Arrays.asList("it's\\x", 1.5, 10), "clip-1", 30);

        String sql = render("tagSearchClipUnified", query);

        assertTrue(sql.contains("scene_tags['road'] = 'it''s\\\\x'"), sql);
        assertTrue(sql.contains("speed BETWEEN 1.5 AND 10"), sql);
        assertTrue(sql.contains("clip_id > 'clip-1'"), sql);
        assertTrue(sql.contains("ORDER BY clip_id ASC"), sql);
        assertTrue(sql.contains("LIMIT 30"), sql);
        assertNoPlaceholderLeft(sql);
    }

    @Test
    void shouldSkipQuestionMarkInsideStringLiteral() {
        TagSearchQuery query = query("SELECT clip_id FROM dws.v_tag_result_retrieval"
                        + " WHERE ARRAY_CONTAINS(CAST(tags['a?b'] AS ARRAY<STRING>), #{query.tagValues[0]})",
                List.of("v?1"), null, 20);

        String sql = render("tagSearchClipCombine", query);

        assertTrue(sql.contains("CAST(tags['a?b'] AS ARRAY<STRING>), 'v?1')"), sql);
        assertTrue(sql.contains("LIMIT 20"), sql);
        assertFalse(sql.contains("#{"), sql);
    }

    @Test
    void shouldDropBlankLinesFromDynamicSql() {
        String sql = render("tagSearchClipUnified",
                query("SELECT DISTINCT clip_id FROM dws.v_tag_result_frame WHERE 1==1", List.of(), null, 10));

        assertFalse(sql.lines().anyMatch(String::isBlank), sql);
    }

    @Test
    void shouldFormatLiterals() {
        assertEquals("NULL", SqlRenderer.toLiteral(null));
        assertEquals("'NEXT'", SqlRenderer.toLiteral(DirectionEnum.NEXT));
        assertEquals("'2026-01-31'", SqlRenderer.toLiteral(LocalDate.of(2026, 1, 31)));
        assertEquals("100", SqlRenderer.toLiteral(new java.math.BigDecimal("1E+2")));
        assertEquals("true", SqlRenderer.toLiteral(true));
    }

    private static String render(String statement, TagSearchQuery query) {
        MapperMethod.ParamMap<Object> param = new MapperMethod.ParamMap<>();
        param.put("query", query);
        param.put("param1", query);
        return SqlRenderer.render(configuration, STATEMENT_PREFIX + statement, param);
    }

    private static TagSearchQuery query(String clause, List<Object> values, String cursor, int limit) {
        return new TagSearchQuery("tag_only", clause, values, cursor, limit, 0, null, null, null, null,
                "2026-01-01", "2026-01-31", DirectionEnum.NEXT, false, null, null, null, null, null, null,
                null, null, null, null);
    }

    private static void assertNoPlaceholderLeft(String sql) {
        assertFalse(sql.contains("#{"), sql);
        assertFalse(sql.replaceAll("'(?:[^'\\\\]|\\\\.|'')*'", "''").contains("?"), sql);
    }
}

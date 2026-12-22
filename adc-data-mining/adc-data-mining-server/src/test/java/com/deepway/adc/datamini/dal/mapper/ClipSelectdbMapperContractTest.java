package com.deepway.adc.datamini.dal.mapper;

import com.deepway.adc.datamini.config.SelectDBConfiguration;
import org.apache.ibatis.builder.xml.XMLMapperBuilder;
import org.apache.ibatis.io.Resources;
import org.apache.ibatis.mapping.BoundSql;
import org.apache.ibatis.session.Configuration;
import org.junit.jupiter.api.Test;

import java.io.ByteArrayInputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * ClipSelectdbMapper 数据集过滤片段契约：dataset 子查询内 onlyVersionIncrement → create_time 下界。
 */
class ClipSelectdbMapperContractTest {

    private static final String DWS_DB = "dws_db";
    private static final String ADS_DB = "ads_db";
    private static final String DWD_DB = "dwd_db";
    private static final String NS = "com.deepway.adc.datamini.dal.mapper.selectdb.ClipSelectdbMapper";

    @Test
    void shouldRenderVersionReleaseTimeInDatasetSubquery() {
        Configuration configuration = parseSelectDbMapper();
        Map<String, Object> conditions = new HashMap<>();
        conditions.put("datasetId", 42L);
        conditions.put("versionId", 7L);
        conditions.put("versionReleaseTime", "2026-11-08 10:00:00");

        for (String statement : List.of("selectClipIdsByConditions", "selectCountByConditions")) {
            BoundSql bound = boundSql(configuration, statement, conditions);
            String sql = bound.getSql();
            assertTrue(sql.contains("FROM " + ADS_DB + ".`ads_dm_dataset_item` WHERE dataset_id = ?"), sql);
            assertTrue(sql.contains("AND version_id = ?"), sql);
            assertTrue(sql.contains("AND item_type = 'CLIP'"), sql);
            assertTrue(sql.contains("AND create_time > CAST(? AS DATETIME)"), sql);
            assertTrue(bound.getParameterMappings().stream()
                            .anyMatch(p -> "conditions.versionReleaseTime".equals(p.getProperty())),
                    bound.getParameterMappings().toString());
        }
    }

    @Test
    void shouldNotRenderVersionReleaseTimeWhenAbsent() {
        Configuration configuration = parseSelectDbMapper();
        Map<String, Object> conditions = new HashMap<>();
        conditions.put("datasetId", 42L);

        for (String statement : List.of("selectClipIdsByConditions", "selectCountByConditions")) {
            BoundSql bound = boundSql(configuration, statement, conditions);
            assertFalse(bound.getSql().contains("create_time"), bound.getSql());
            assertFalse(bound.getParameterMappings().stream()
                    .anyMatch(p -> "conditions.versionReleaseTime".equals(p.getProperty())));
        }
    }

    private static BoundSql boundSql(Configuration configuration, String statement, Map<String, Object> conditions) {
        Map<String, Object> params = new HashMap<>();
        params.put("conditions", conditions);
        return configuration.getMappedStatement(NS + "." + statement).getBoundSql(params);
    }

    /** selectdb mapper：先按生产同款流程替换 ${dbs.*} 占位符，再交给 MyBatis 解析 */
    private static Configuration parseSelectDbMapper() {
        String resource = "mapper/selectdb/ClipSelectdbMapper.xml";
        try (InputStream in = Resources.getResourceAsStream(resource)) {
            String xml = new String(in.readAllBytes(), StandardCharsets.UTF_8);
            String resolved = SelectDBConfiguration.resolveDbsPlaceholders(xml, DWS_DB, ADS_DB, DWD_DB);
            Configuration configuration = new Configuration();
            configuration.setMapUnderscoreToCamelCase(true);
            try (InputStream resolvedIn = new ByteArrayInputStream(resolved.getBytes(StandardCharsets.UTF_8))) {
                new XMLMapperBuilder(resolvedIn, configuration, resource, configuration.getSqlFragments()).parse();
            }
            return configuration;
        } catch (Exception e) {
            throw new IllegalStateException("解析 " + resource + " 失败", e);
        }
    }
}

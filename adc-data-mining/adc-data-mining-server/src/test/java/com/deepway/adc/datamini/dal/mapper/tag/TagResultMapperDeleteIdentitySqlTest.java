package com.deepway.adc.datamini.dal.mapper.tag;

import com.deepway.adc.datamini.dal.dataobject.tag.TagResultDO;
import org.apache.ibatis.builder.xml.XMLMapperBuilder;
import org.apache.ibatis.io.Resources;
import org.apache.ibatis.mapping.BoundSql;
import org.apache.ibatis.session.Configuration;
import org.junit.jupiter.api.Test;

import java.io.InputStream;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * 判重删除的身份条件契约：{@code target_id} 只在非空时进入 WHERE。
 *
 * <p>离线解析真实 mapper XML（不连库），钉住「同一帧内多个目标物的同值结果不互相删除」这条口径。
 * 少了 target_id 等值条件，自动打标一帧里 32 个都判成「大型车」的目标物会被当成同一条结果，
 * 既在内存去重阶段被合并，也会被写入前的物理删除连带清掉。</p>
 */
class TagResultMapperDeleteIdentitySqlTest {

    private static final String NS = "com.deepway.adc.datamini.dal.mapper.tag.TagResultMapper";
    private static final String MAPPER_RESOURCE = "mapper/pg/TagResultMapper.xml";

    @Test
    void shouldAddTargetIdPredicateOnlyWhenTargetIdIsNotBlankInBatchDelete() {
        Configuration configuration = parseTagResultMapper();

        String batchSql = boundSql(configuration, "deleteByIdentityBatch", Map.of("tagResultList",
                List.of(tagResult("1789439644699999000_0"), tagResult(null), tagResult("  "))));

        assertEquals(3, countOccurrences(batchSql, "(entity_type ="), "三条身份分组都要保留在 WHERE 里，实际 SQL：" + batchSql);
        assertEquals(1, countOccurrences(batchSql, "AND target_id ="), "只有 targetId 非空的那条才带 target_id 等值条件，实际 SQL：" + batchSql);
        assertEquals(3, countOccurrences(batchSql, "AND tag_value ="), "原有身份条件不能被 if 挤掉，实际 SQL：" + batchSql);
        assertTrue(batchSql.contains("create_time >="), "分区裁剪条件必须留在最外层 WHERE，实际 SQL：" + batchSql);
    }

    @Test
    void shouldAddTargetIdPredicateOnlyWhenTargetIdIsNotBlankInSingleDelete() {
        Configuration configuration = parseTagResultMapper();

        String withTargetSql = boundSql(configuration, "deleteByIdentity", deleteByIdentityParam("1789439644699999000_0"));
        assertEquals(1, countOccurrences(withTargetSql, "AND target_id ="), withTargetSql);

        String nullTargetSql = boundSql(configuration, "deleteByIdentity", deleteByIdentityParam(null));
        assertFalse(nullTargetSql.contains("target_id"), "无目标物时不限定 target_id，实际 SQL：" + nullTargetSql);

        String blankTargetSql = boundSql(configuration, "deleteByIdentity", deleteByIdentityParam("  "));
        assertFalse(blankTargetSql.contains("target_id"), "空白目标物等同于无目标物，实际 SQL：" + blankTargetSql);
    }

    private static Map<String, Object> deleteByIdentityParam(String targetId) {
        Map<String, Object> param = new HashMap<>();
        param.put("entityType", "FRAME");
        param.put("entityId", "clip_E2507_2808_20260915");
        param.put("tagCode", "tag_participant_type_vehicle");
        param.put("source", "autolabel_od");
        param.put("sourceId", "v1");
        param.put("targetId", targetId);
        param.put("tagValue", "大型车");
        param.put("startTime", 1789439644699999000L);
        param.put("endTime", 1789439644699999000L);
        return param;
    }

    private static TagResultDO tagResult(String targetId) {
        TagResultDO tagResult = new TagResultDO();
        tagResult.setEntityType("FRAME");
        tagResult.setEntityId("clip_E2507_2808_20260915");
        tagResult.setTagCode("tag_participant_type_vehicle");
        tagResult.setSource("autolabel_od");
        tagResult.setSourceId("v1");
        tagResult.setTargetId(targetId);
        tagResult.setTagValue("大型车");
        tagResult.setStartTime(1789439644699999000L);
        tagResult.setEndTime(1789439644699999000L);
        return tagResult;
    }

    private static String boundSql(Configuration configuration, String statementId, Object param) {
        BoundSql boundSql = configuration.getMappedStatement(NS + "." + statementId).getBoundSql(param);
        return boundSql.getSql().replaceAll("\\s+", " ");
    }

    private static int countOccurrences(String sql, String fragment) {
        int count = 0;
        for (int index = sql.indexOf(fragment); index >= 0; index = sql.indexOf(fragment, index + fragment.length())) {
            count++;
        }
        return count;
    }

    private static Configuration parseTagResultMapper() {
        Configuration configuration = new Configuration() {
            @Override
            public <T> void addMapper(Class<T> type) {
                // 测试只验证 XML 契约：TagResultMapper 继承 MyBatis-Plus BaseMapper，跳过接口注册
            }
        };
        try (InputStream in = Resources.getResourceAsStream(MAPPER_RESOURCE)) {
            assertNotNull(in, "classpath 缺少 " + MAPPER_RESOURCE);
            new XMLMapperBuilder(in, configuration, MAPPER_RESOURCE, configuration.getSqlFragments()).parse();
        } catch (Exception e) {
            throw new IllegalStateException("解析 TagResultMapper.xml 失败", e);
        }
        return configuration;
    }
}

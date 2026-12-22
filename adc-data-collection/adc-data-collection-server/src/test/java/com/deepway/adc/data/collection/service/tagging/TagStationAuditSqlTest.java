package com.deepway.adc.data.collection.service.tagging;

import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.core.MybatisSqlSessionFactoryBuilder;
import com.baomidou.mybatisplus.core.config.GlobalConfig;
import com.baomidou.mybatisplus.core.toolkit.GlobalConfigUtils;
import com.deepway.adc.data.collection.dal.dataobject.tagging.TagAccessCodeDO;
import com.deepway.adc.data.collection.dal.dataobject.tagging.TagRecordDO;
import com.deepway.adc.data.collection.dal.dataobject.tagging.TagTaskDO;
import com.deepway.adc.data.collection.dal.mapper.tagging.TagAccessCodeMapper;
import com.deepway.adc.data.collection.dal.mapper.tagging.TagRecordMapper;
import com.deepway.adc.data.collection.dal.mapper.tagging.TagTaskMapper;
import com.deepway.adc.data.collection.framework.mybatis.handler.DataCollectionDBFieldHandler;
import com.deepway.adc.data.collection.repository.tagging.TagTaskRepository;
import com.deepway.adc.framework.mybatis.core.dataobject.BaseDO;
import org.apache.ibatis.builder.xml.XMLMapperBuilder;
import org.apache.ibatis.mapping.BoundSql;
import org.apache.ibatis.mapping.Environment;
import org.apache.ibatis.mapping.ParameterMapping;
import org.apache.ibatis.reflection.ParamNameResolver;
import org.apache.ibatis.reflection.SystemMetaObject;
import org.apache.ibatis.transaction.jdbc.JdbcTransactionFactory;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.test.util.ReflectionTestUtils;

import javax.sql.DataSource;
import java.io.InputStream;
import java.lang.reflect.Method;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;

/**
 * 使用真实 MyBatis-Plus 映射与 XML 验证匿名打标台审计参数，不连接数据库。
 */
class TagStationAuditSqlTest {

    private static final String TAGGER = "测试打标人";
    private static final Long TASK_ID = 31L;
    private static final Long START_TIME = 1789992000000L;
    private static final Long END_TIME = 1789992001000L;
    private static final int RECORD_DELTA = 1;
    private static final String TASK_MAPPER_XML = "mapper/tagging/TagTaskMapper.xml";
    private final DataCollectionDBFieldHandler fieldHandler = new DataCollectionDBFieldHandler();
    private MybatisConfiguration configuration;

    @BeforeEach
    void setUp() {
        SecurityContextHolder.clearContext();
        configuration = new MybatisConfiguration();
        configuration.setEnvironment(new Environment("audit-test", new JdbcTransactionFactory(), mock(DataSource.class)));
        GlobalConfig globalConfig = new GlobalConfig();
        globalConfig.setDbConfig(new GlobalConfig.DbConfig());
        globalConfig.setMetaObjectHandler(fieldHandler);
        GlobalConfigUtils.setGlobalConfig(configuration, globalConfig);
        InputStream input = getClass().getClassLoader().getResourceAsStream(TASK_MAPPER_XML);
        assertNotNull(input);
        XMLMapperBuilder builder = new XMLMapperBuilder(input, configuration, TASK_MAPPER_XML, configuration.getSqlFragments());
        builder.parse();
        configuration.addMapper(TagAccessCodeMapper.class);
        configuration.addMapper(TagRecordMapper.class);
        new MybatisSqlSessionFactoryBuilder().build(configuration);
    }

    @AfterEach
    void tearDown() {
        SecurityContextHolder.clearContext();
    }

    @Test
    void loginUpdateBindsTaggerAndDoesNotOverwriteCreator() {
        TagAccessCodeDO update = new TagAccessCodeDO();
        update.setId(TASK_ID);
        update.setLastUsedTime(LocalDateTime.now());
        update.setUpdater(TAGGER);
        assertUpdateAudit(TagAccessCodeMapper.class, update);
    }

    @Test
    void taskUpdateBindsTaggerAndDoesNotOverwriteCreator() {
        TagTaskDO update = new TagTaskDO();
        update.setId(TASK_ID);
        update.setSubmitTime(LocalDateTime.now());
        update.setUpdater(TAGGER);
        assertUpdateAudit(TagTaskMapper.class, update);
    }

    @Test
    void taskAndRecordInsertBindBothAuditFieldsWithoutLogin() {
        for (BaseDO entity : List.of(new TagTaskDO(), new TagRecordDO())) {
            entity.setCreator(TAGGER);
            entity.setUpdater(TAGGER);
            fieldHandler.insertFill(SystemMetaObject.forObject(entity));
            Class<?> mapper = entity instanceof TagTaskDO ? TagTaskMapper.class : TagRecordMapper.class;
            BoundSql sql = configuration.getMappedStatement(mapper.getName() + ".insert").getBoundSql(entity);
            assertEquals(TAGGER, boundValue(sql, "creator"));
            assertEquals(TAGGER, boundValue(sql, "updater"));
            assertNotNull(boundValue(sql, "createTime"));
            assertNotNull(boundValue(sql, "updateTime"));
        }
        assertNull(SecurityContextHolder.getContext().getAuthentication());
    }

    @Test
    void missingExplicitUpdaterReproducesOldNullBinding() {
        TagAccessCodeDO oldUpdate = new TagAccessCodeDO();
        oldUpdate.setId(TASK_ID);
        oldUpdate.setLastUsedTime(LocalDateTime.now());
        fieldHandler.updateFill(SystemMetaObject.forObject(oldUpdate));
        BoundSql sql = configuration.getMappedStatement(TagAccessCodeMapper.class.getName() + ".updateById").getBoundSql(Map.of("et", oldUpdate));
        assertTrue(sql.getSql().contains("updater"));
        assertNull(boundValue(sql, "et.updater"));
    }

    @Test
    void customSqlBindsExplicitUpdaterWithLogicalDeleteGuard() throws NoSuchMethodException {
        Method countMethod = TagTaskMapper.class.getMethod("updateRecordCount", Long.class, int.class, String.class);
        assertCustomSql(countMethod, new Object[]{TASK_ID, RECORD_DELTA, TAGGER});
        Method boundsMethod = TagTaskMapper.class.getMethod("expandRecordTimeBounds", Long.class, Long.class, Long.class, String.class);
        assertCustomSql(boundsMethod, new Object[]{TASK_ID, START_TIME, END_TIME, TAGGER});
    }

    @Test
    void repositoryForwardsTaggerToBothCustomStatements() {
        TagTaskMapper mapper = mock(TagTaskMapper.class);
        TagTaskRepository repository = new TagTaskRepository();
        ReflectionTestUtils.setField(repository, "tagTaskMapper", mapper);
        repository.updateRecordCount(TASK_ID, RECORD_DELTA, TAGGER);
        repository.expandRecordTimeBounds(TASK_ID, START_TIME, END_TIME, TAGGER);
        verify(mapper).updateRecordCount(TASK_ID, RECORD_DELTA, TAGGER);
        verify(mapper).expandRecordTimeBounds(TASK_ID, START_TIME, END_TIME, TAGGER);
    }

    private void assertUpdateAudit(Class<?> mapper, BaseDO entity) {
        fieldHandler.updateFill(SystemMetaObject.forObject(entity));
        BoundSql sql = configuration.getMappedStatement(mapper.getName() + ".updateById").getBoundSql(Map.of("et", entity));
        assertEquals(TAGGER, boundValue(sql, "et.updater"));
        assertNotNull(boundValue(sql, "et.updateTime"));
        assertFalse(sql.getSql().contains("creator"));
        assertTrue(sql.getSql().contains("deleted=0"));
        assertNull(SecurityContextHolder.getContext().getAuthentication());
    }

    private void assertCustomSql(Method method, Object[] args) {
        Object parameters = new ParamNameResolver(configuration, method).getNamedParams(args);
        BoundSql sql = configuration.getMappedStatement(TagTaskMapper.class.getName() + "." + method.getName()).getBoundSql(parameters);
        assertEquals(TAGGER, boundValue(sql, "updater"));
        assertEquals(TASK_ID, boundValue(sql, "taskId"));
        String normalized = sql.getSql().replaceAll("\\s+", " ");
        assertTrue(normalized.contains("updater = ?"));
        assertTrue(normalized.contains("deleted = 0"));
        assertFalse(normalized.contains("creator"));
    }

    private Object boundValue(BoundSql sql, String property) {
        assertTrue(sql.getParameterMappings().stream().map(ParameterMapping::getProperty).anyMatch(property::equals), "SQL 缺少参数：" + property);
        return SystemMetaObject.forObject(sql.getParameterObject()).getValue(property);
    }
}

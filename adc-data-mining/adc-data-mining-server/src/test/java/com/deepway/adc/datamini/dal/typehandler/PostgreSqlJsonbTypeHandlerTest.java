package com.deepway.adc.datamini.dal.typehandler;

import com.baomidou.mybatisplus.annotation.TableField;
import com.baomidou.mybatisplus.annotation.TableName;
import com.deepway.adc.datamini.dal.dataobject.tag.TagDefinitionDO;
import com.deepway.adc.datamini.dal.dataobject.tag.TagTreeVersionDO;
import org.apache.ibatis.type.JdbcType;
import org.junit.jupiter.api.Test;
import org.postgresql.util.PGobject;

import java.lang.reflect.Field;
import java.lang.reflect.Proxy;
import java.sql.PreparedStatement;
import java.util.concurrent.atomic.AtomicReference;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertInstanceOf;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * PostgreSQL JSONB 类型处理器测试。
 */
class PostgreSqlJsonbTypeHandlerTest {

    @Test
    void shouldBindJsonTextAsPostgreSqlJsonbObject() throws Exception {
        AtomicReference<Object> boundValueReference = new AtomicReference<>();
        PreparedStatement preparedStatement = (PreparedStatement) Proxy.newProxyInstance(
                PreparedStatement.class.getClassLoader(), new Class<?>[]{PreparedStatement.class},
                (proxy, method, arguments) -> {
                    if ("setObject".equals(method.getName())) {
                        boundValueReference.set(arguments[1]);
                    }
                    return null;
                });

        new PostgreSqlJsonbTypeHandler().setParameter(preparedStatement, 1,
                "{\"key\":\"value\"}", JdbcType.OTHER);

        PGobject jsonbObject = assertInstanceOf(PGobject.class, boundValueReference.get());
        assertEquals("jsonb", jsonbObject.getType());
        assertEquals("{\"key\":\"value\"}", jsonbObject.getValue());
    }

    @Test
    void shouldConfigureAllTagJsonbFieldsWithTypeHandler() throws Exception {
        assertJsonbMapping(TagDefinitionDO.class, "valueConfig");
        assertJsonbMapping(TagTreeVersionDO.class, "snapshotData");
        assertJsonbMapping(TagTreeVersionDO.class, "diffData");
    }

    private void assertJsonbMapping(Class<?> dataObjectClass, String fieldName) throws Exception {
        TableName tableName = dataObjectClass.getAnnotation(TableName.class);
        assertTrue(tableName.autoResultMap());

        Field jsonbField = dataObjectClass.getDeclaredField(fieldName);
        TableField tableField = jsonbField.getAnnotation(TableField.class);
        assertEquals(JdbcType.OTHER, tableField.jdbcType());
        assertEquals(PostgreSqlJsonbTypeHandler.class, tableField.typeHandler());
    }
}

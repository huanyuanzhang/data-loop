package com.deepway.adc.datamini.dal.typehandler;

import org.apache.ibatis.type.BaseTypeHandler;
import org.apache.ibatis.type.JdbcType;
import org.postgresql.util.PGobject;

import java.sql.CallableStatement;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;

/**
 * PostgreSQL JSONB 字符串类型处理器。
 *
 * 用于业务层以 JSON 字符串保存、数据库层使用 JSONB 类型的字段。写入时将字符串包装成
 * PostgreSQL {@code jsonb} 对象，读取时保持 JSON 文本，适用于快照、配置和扩展数据等字段。
 */
public class PostgreSqlJsonbTypeHandler extends BaseTypeHandler<String> {

    private static final String JSONB_TYPE_NAME = "jsonb";

    /**
     * 将 JSON 文本绑定为 PostgreSQL JSONB 参数，避免 JDBC 默认按 varchar 发送。
     */
    @Override
    public void setNonNullParameter(PreparedStatement preparedStatement, int parameterIndex,
                                   String jsonValue, JdbcType jdbcType) throws SQLException {
        PGobject jsonbObject = new PGobject();
        jsonbObject.setType(JSONB_TYPE_NAME);
        jsonbObject.setValue(jsonValue);
        preparedStatement.setObject(parameterIndex, jsonbObject);
    }

    @Override
    public String getNullableResult(ResultSet resultSet, String columnName) throws SQLException {
        return resultSet.getString(columnName);
    }

    @Override
    public String getNullableResult(ResultSet resultSet, int columnIndex) throws SQLException {
        return resultSet.getString(columnIndex);
    }

    @Override
    public String getNullableResult(CallableStatement callableStatement, int columnIndex) throws SQLException {
        return callableStatement.getString(columnIndex);
    }
}

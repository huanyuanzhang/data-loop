package com.deepway.adc.data.management.framework.mybatis;

import org.apache.ibatis.type.JdbcType;
import org.apache.ibatis.type.LocalDateTimeTypeHandler;
import org.apache.ibatis.type.MappedTypes;

import java.sql.CallableStatement;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.LocalDateTime;
import java.time.OffsetDateTime;

/**
 * 兼容 PostgreSQL TIMESTAMPTZ 列的 LocalDateTime TypeHandler。
 * <p>
 * PG JDBC 驱动不允许直接将 TIMESTAMPTZ 映射到 LocalDateTime（会丢失时区信息）。
 * 本 Handler 先以 OffsetDateTime 读取，再转换为 LocalDateTime，从而兼容 TIMESTAMPTZ 列。
 * 对于普通 TIMESTAMP 列同样兼容（fallback 到原生 LocalDateTime 读取）。
 */
@MappedTypes(LocalDateTime.class)
public class PostgresLocalDateTimeTypeHandler extends LocalDateTimeTypeHandler {

    @Override
    public void setNonNullParameter(PreparedStatement ps, int i, LocalDateTime parameter, JdbcType jdbcType) throws SQLException {
        ps.setObject(i, parameter);
    }

    @Override
    public LocalDateTime getNullableResult(ResultSet rs, String columnName) throws SQLException {
        return toLocalDateTime(rs.getObject(columnName));
    }

    @Override
    public LocalDateTime getNullableResult(ResultSet rs, int columnIndex) throws SQLException {
        return toLocalDateTime(rs.getObject(columnIndex));
    }

    @Override
    public LocalDateTime getNullableResult(CallableStatement cs, int columnIndex) throws SQLException {
        return toLocalDateTime(cs.getObject(columnIndex));
    }

    private static LocalDateTime toLocalDateTime(Object value) {
        if (value == null) {
            return null;
        }
        if (value instanceof LocalDateTime ldt) {
            return ldt;
        }
        if (value instanceof OffsetDateTime odt) {
            return odt.toLocalDateTime();
        }
        // fallback: 尝试 toString 解析
        return LocalDateTime.parse(value.toString().replace(' ', 'T'));
    }
}

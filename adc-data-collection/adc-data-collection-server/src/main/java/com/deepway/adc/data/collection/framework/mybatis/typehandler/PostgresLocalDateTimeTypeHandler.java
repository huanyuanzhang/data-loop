package com.deepway.adc.data.collection.framework.mybatis.typehandler;

import org.apache.ibatis.type.BaseTypeHandler;
import org.apache.ibatis.type.JdbcType;
import org.apache.ibatis.type.MappedJdbcTypes;
import org.apache.ibatis.type.MappedTypes;

import java.sql.CallableStatement;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.ResultSetMetaData;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.sql.Types;
import java.time.LocalDateTime;
import java.time.OffsetDateTime;
import java.time.ZoneId;

/**
 * PostgreSQL TIMESTAMPTZ cannot be read directly as LocalDateTime by the driver.
 */
@MappedTypes(LocalDateTime.class)
@MappedJdbcTypes(value = {JdbcType.TIMESTAMP, JdbcType.TIMESTAMP_WITH_TIMEZONE}, includeNullJdbcType = true)
public class PostgresLocalDateTimeTypeHandler extends BaseTypeHandler<LocalDateTime> {

    @Override
    public void setNonNullParameter(PreparedStatement ps, int i, LocalDateTime parameter, JdbcType jdbcType) throws SQLException {
        ps.setObject(i, parameter);
    }

    @Override
    public LocalDateTime getNullableResult(ResultSet rs, String columnName) throws SQLException {
        return toLocalDateTime(readValue(rs, columnName));
    }

    @Override
    public LocalDateTime getNullableResult(ResultSet rs, int columnIndex) throws SQLException {
        return toLocalDateTime(readValue(rs, columnIndex));
    }

    @Override
    public LocalDateTime getNullableResult(CallableStatement cs, int columnIndex) throws SQLException {
        return toLocalDateTime(readValue(cs, columnIndex));
    }

    private Object readValue(ResultSet rs, String columnName) throws SQLException {
        if (isTimestampWithTimezone(rs, rs.findColumn(columnName))) {
            return rs.getObject(columnName, OffsetDateTime.class);
        }
        return rs.getTimestamp(columnName);
    }

    private Object readValue(ResultSet rs, int columnIndex) throws SQLException {
        if (isTimestampWithTimezone(rs, columnIndex)) {
            return rs.getObject(columnIndex, OffsetDateTime.class);
        }
        return rs.getTimestamp(columnIndex);
    }

    private Object readValue(CallableStatement cs, int columnIndex) throws SQLException {
        try {
            return cs.getObject(columnIndex, OffsetDateTime.class);
        } catch (SQLException ignored) {
            return cs.getTimestamp(columnIndex);
        }
    }

    private boolean isTimestampWithTimezone(ResultSet rs, int columnIndex) throws SQLException {
        ResultSetMetaData metaData = rs.getMetaData();
        int columnType = metaData.getColumnType(columnIndex);
        return columnType == Types.TIMESTAMP_WITH_TIMEZONE;
    }

    private LocalDateTime toLocalDateTime(Object value) {
        if (value == null) {
            return null;
        }
        if (value instanceof OffsetDateTime offsetDateTime) {
            return offsetDateTime.atZoneSameInstant(ZoneId.systemDefault()).toLocalDateTime();
        }
        if (value instanceof Timestamp timestamp) {
            return timestamp.toLocalDateTime();
        }
        if (value instanceof LocalDateTime localDateTime) {
            return localDateTime;
        }
        throw new IllegalArgumentException("Unsupported datetime value type: " + value.getClass());
    }

}

package com.deepway.adc.data.collection.framework.mybatis.typehandler;

import com.deepway.adc.data.collection.api.tagging.dto.TagCategoryNodeDTO;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.SerializationFeature;
import com.fasterxml.jackson.datatype.jsr310.JavaTimeModule;
import org.apache.ibatis.type.BaseTypeHandler;
import org.apache.ibatis.type.JdbcType;
import org.apache.ibatis.type.MappedJdbcTypes;
import org.apache.ibatis.type.MappedTypes;

import java.sql.CallableStatement;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Types;
import java.util.List;

/**
 * PostgreSQL JSONB 列 TypeHandler（List&lt;TagCategoryNodeDTO&gt;）。
 * <p>
 * 写入时使用 {@code setObject(pos, json, Types.OTHER)} 让 PG 识别为 JSONB；
 * 读取时将 JSON 字符串反序列化为目录链节点列表。
 */
@MappedTypes(List.class)
@MappedJdbcTypes(value = JdbcType.OTHER, includeNullJdbcType = true)
public class PostgresJsonbCategoryPathTypeHandler extends BaseTypeHandler<List<TagCategoryNodeDTO>> {

    private static final ObjectMapper OBJECT_MAPPER = new ObjectMapper()
            .registerModule(new JavaTimeModule())
            .disable(SerializationFeature.WRITE_DATES_AS_TIMESTAMPS);

    @Override
    public void setNonNullParameter(PreparedStatement ps, int i, List<TagCategoryNodeDTO> parameter, JdbcType jdbcType) throws SQLException {
        try {
            ps.setObject(i, OBJECT_MAPPER.writeValueAsString(parameter), Types.OTHER);
        } catch (JsonProcessingException e) {
            throw new SQLException("List<TagCategoryNodeDTO> 序列化为 JSON 失败", e);
        }
    }

    @Override
    public List<TagCategoryNodeDTO> getNullableResult(ResultSet rs, String columnName) throws SQLException {
        return parse(rs.getString(columnName));
    }

    @Override
    public List<TagCategoryNodeDTO> getNullableResult(ResultSet rs, int columnIndex) throws SQLException {
        return parse(rs.getString(columnIndex));
    }

    @Override
    public List<TagCategoryNodeDTO> getNullableResult(CallableStatement cs, int columnIndex) throws SQLException {
        return parse(cs.getString(columnIndex));
    }

    private List<TagCategoryNodeDTO> parse(String json) {
        if (json == null || json.isEmpty()) {
            return null;
        }
        try {
            return OBJECT_MAPPER.readValue(json, new TypeReference<List<TagCategoryNodeDTO>>() {});
        } catch (JsonProcessingException e) {
            throw new RuntimeException("JSONB 反序列化为 List<TagCategoryNodeDTO> 失败", e);
        }
    }

}

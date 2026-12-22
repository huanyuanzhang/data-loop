package com.deepway.adc.datamini.framework.util;

import org.apache.ibatis.mapping.BoundSql;
import org.apache.ibatis.mapping.MappedStatement;
import org.apache.ibatis.mapping.ParameterMapping;
import org.apache.ibatis.mapping.ParameterMode;
import org.apache.ibatis.reflection.MetaObject;
import org.apache.ibatis.session.Configuration;

import java.math.BigDecimal;
import java.text.SimpleDateFormat;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.Date;
import java.util.List;
import java.util.stream.Collectors;

/**
 * MyBatis SQL 渲染工具 — 将 MappedStatement 按入参渲染为参数已内联的可读 SQL（仅供展示/人工验证，禁止回放执行）
 * <p>
 * 与真实执行同源：经 {@link MappedStatement#getBoundSql(Object)} 走同一套动态 SQL（含 ${} 文本替换与 #{} 解析），
 * 参数取值逻辑对齐 {@code DefaultParameterHandler}，保证展示 SQL 与执行 SQL 一致。
 */
public final class SqlRenderer {

    private static final DateTimeFormatter DATE_TIME_FORMATTER = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss");

    private SqlRenderer() {
    }

    /**
     * @param configuration 执行该语句的 SqlSessionFactory 对应的 Configuration（多数据源需取对应库）
     * @param statementId   Mapper 全限定方法名，如 {@code xxx.TagSearchMapper.tagSearchClipUnified}
     * @param parameter     与 Mapper 调用时一致的参数对象（@Param 注解参数需传 ParamMap）
     */
    public static String render(Configuration configuration, String statementId, Object parameter) {
        MappedStatement ms = configuration.getMappedStatement(statementId);
        BoundSql boundSql = ms.getBoundSql(parameter);
        String sql = compactBlankLines(boundSql.getSql());

        List<ParameterMapping> mappings = boundSql.getParameterMappings();
        if (mappings == null || mappings.isEmpty()) {
            return sql;
        }
        MetaObject metaObject = parameter == null ? null : configuration.newMetaObject(parameter);
        boolean parameterHasTypeHandler = parameter != null
                && configuration.getTypeHandlerRegistry().hasTypeHandler(parameter.getClass());

        StringBuilder sb = new StringBuilder(sql.length() + mappings.size() * 16);
        int mappingIndex = 0;
        boolean inQuote = false;
        for (int i = 0; i < sql.length(); i++) {
            char c = sql.charAt(i);
            if (inQuote) {
                sb.append(c);
                if (c == '\\' && i + 1 < sql.length()) {
                    sb.append(sql.charAt(++i));
                } else if (c == '\'') {
                    inQuote = false;
                }
                continue;
            }
            if (c == '\'') {
                inQuote = true;
                sb.append(c);
            } else if (c == '?' && mappingIndex < mappings.size()) {
                ParameterMapping mapping = mappings.get(mappingIndex++);
                Object value = mapping.getMode() == ParameterMode.OUT ? null
                        : resolveValue(boundSql, metaObject, parameter, parameterHasTypeHandler, mapping.getProperty());
                sb.append(toLiteral(value));
            } else {
                sb.append(c);
            }
        }
        return sb.toString();
    }

    /** 取值逻辑对齐 DefaultParameterHandler#setParameters */
    private static Object resolveValue(BoundSql boundSql, MetaObject metaObject, Object parameter,
                                       boolean parameterHasTypeHandler, String property) {
        if (boundSql.hasAdditionalParameter(property)) {
            return boundSql.getAdditionalParameter(property);
        }
        if (parameter == null) {
            return null;
        }
        if (parameterHasTypeHandler) {
            return parameter;
        }
        return metaObject.getValue(property);
    }

    static String toLiteral(Object value) {
        if (value == null) {
            return "NULL";
        }
        if (value instanceof BigDecimal decimal) {
            return decimal.toPlainString();
        }
        if (value instanceof Number || value instanceof Boolean) {
            return value.toString();
        }
        if (value instanceof Enum<?> e) {
            return quote(e.name());
        }
        if (value instanceof LocalDateTime dateTime) {
            return quote(dateTime.format(DATE_TIME_FORMATTER));
        }
        if (value instanceof LocalDate date) {
            return quote(date.toString());
        }
        if (value instanceof Date date) {
            return quote(new SimpleDateFormat("yyyy-MM-dd HH:mm:ss").format(date));
        }
        return quote(String.valueOf(value));
    }

    /** SelectDB 兼容 MySQL 协议：反斜杠为转义符，单引号双写 */
    private static String quote(String s) {
        return "'" + s.replace("\\", "\\\\").replace("'", "''") + "'";
    }

    /** 去掉 XML 动态标签留下的空白行与行尾空白，便于前端展示 */
    private static String compactBlankLines(String sql) {
        return sql.lines()
                .map(String::stripTrailing)
                .filter(line -> !line.isBlank())
                .collect(Collectors.joining("")); //原本用的 \n
    }
}

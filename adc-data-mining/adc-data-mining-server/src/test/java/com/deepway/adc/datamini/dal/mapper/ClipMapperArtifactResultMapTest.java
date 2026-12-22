package com.deepway.adc.datamini.dal.mapper;

import com.deepway.adc.datamini.dal.dataobject.ClipDO;
import org.apache.ibatis.builder.xml.XMLMapperBuilder;
import org.apache.ibatis.io.Resources;
import org.apache.ibatis.mapping.BoundSql;
import org.apache.ibatis.mapping.Environment;
import org.apache.ibatis.mapping.ResultMap;
import org.apache.ibatis.mapping.ResultMapping;
import org.apache.ibatis.session.Configuration;
import org.apache.ibatis.session.SqlSession;
import org.apache.ibatis.session.SqlSessionFactory;
import org.apache.ibatis.session.SqlSessionFactoryBuilder;
import org.apache.ibatis.transaction.jdbc.JdbcTransactionFactory;
import org.junit.jupiter.api.Test;

import javax.sql.DataSource;
import java.io.InputStream;
import java.lang.reflect.InvocationHandler;
import java.lang.reflect.Method;
import java.lang.reflect.Proxy;
import java.sql.Connection;
import java.sql.DatabaseMetaData;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.ResultSetMetaData;
import java.sql.Timestamp;
import java.sql.Types;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * ClipMapper 产物 (type, name) collection 映射契约（clipArtifactList）。
 * <p>
 * 用假 JDBC ResultSet 直接跑真实 mapper XML（不连库），钉住三件事：
 * <ol>
 *   <li>resultMap 的 clipArtifactList 是 ClipArtifactItem 集合，映射 clipArtifactType / clipArtifactName 两列；</li>
 *   <li>两条 select 都带出 collection 所需的 clipArtifactType / clipArtifactName 别名列（resultMap 共用，缺一即错）；</li>
 *   <li>同一 clip 多行产物正确合并进 clipArtifactList，LEFT JOIN 未命中不产生元素。</li>
 * </ol>
 */
class ClipMapperArtifactResultMapTest {

    private static final String NS = "com.deepway.adc.datamini.dal.mapper.ClipMapper";

    /**
     * 静态契约：resultMap collection 元素为 ClipArtifactItem (type, name)，且两条 SQL 均提供对应别名列。
     */
    @Test
    void shouldPinArtifactCollectionResultMapContract() {
        Configuration configuration = parsePgClipMapper();

        ResultMap clipDo = configuration.getResultMap(NS + ".ClipDO");
        ResultMapping collection = clipDo.getPropertyResultMappings().stream()
                .filter(m -> "clipArtifactList".equals(m.getProperty()))
                .findFirst()
                .orElseThrow(() -> new AssertionError("ClipDO 缺少 clipArtifactList collection 映射"));
        assertEquals(List.class, collection.getJavaType(), "clipArtifactList 应为 List 集合");

        ResultMap itemMap = configuration.getResultMap(collection.getNestedResultMapId());
        assertEquals(ClipDO.ClipArtifactItem.class, itemMap.getType(),
                "collection 元素为 (artifactType, artifactName) 的 ClipArtifactItem");
        assertEquals(List.of("clipArtifactType", "clipArtifactName"),
                itemMap.getPropertyResultMappings().stream().map(ResultMapping::getColumn).toList(),
                "元素应映射 clipArtifactType / clipArtifactName 两列");

        assertSelectProvidesArtifactAlias(configuration, "selectAndArtifactByClipIds", Map.of("clipIds", List.of(1L)));
        assertSelectProvidesArtifactAlias(configuration, "selectAndArtifactByClipNos", Map.of("clipNos", List.of("E1")));
    }

    /**
     * 运行时实证：同一 clip 的多个 artifact_type 行逐个合并；LEFT JOIN 未命中产物的 clip 不产生元素。
     */
    @Test
    void shouldMergeArtifactTypesPerClip() {
        Configuration configuration = parsePgClipMapper();
        configuration.setEnvironment(new Environment("artifact-test", new JdbcTransactionFactory(),
                new FakeDataSource(clipArtifactRows())));
        SqlSessionFactory factory = new SqlSessionFactoryBuilder().build(configuration);

        List<ClipDO> clips;
        try (SqlSession session = factory.openSession()) {
            clips = session.selectList(NS + ".selectAndArtifactByClipIds", Map.of("clipIds", List.of(1L, 2L, 3L)));
        }

        assertEquals(3, clips.size(), "同一 clip 的多行必须合并为一个 ClipDO");
        ClipDO clip1 = clips.get(0);
        assertEquals(1L, clip1.getId());

        List<String> types1 = artifactTypes(clip1);
        assertNotNull(types1);
        assertEquals(List.of("gt", "clip.mcap"), types1, "同一 clip 的多个 artifact_type 应合并为多项");

        ClipDO clip2 = clips.get(1);
        assertEquals(List.of("quality.report"), artifactTypes(clip2));

        ClipDO clip3 = clips.get(2);
        assertTrue(isEmptyOrAllNull(artifactTypes(clip3)),
                "LEFT JOIN 未命中产物时不应产生元素，实际：" + clip3.getClipArtifactList());
    }

    /** 取产物类型序列（(type, name) 对集合中提取 artifactType） */
    private static List<String> artifactTypes(ClipDO clip) {
        List<ClipDO.ClipArtifactItem> items = clip.getClipArtifactList();
        if (items == null) {
            return null;
        }
        List<String> types = new ArrayList<>(items.size());
        for (ClipDO.ClipArtifactItem item : items) {
            types.add(item.getArtifactType());
        }
        return types;
    }

    private static boolean isEmptyOrAllNull(List<String> list) {
        return list == null || list.isEmpty() || list.stream().allMatch(v -> v == null);
    }

    // ---------- mapper 解析 ----------

    private static Configuration parsePgClipMapper() {
        Configuration configuration = new Configuration() {
            @Override
            public <T> void addMapper(Class<T> type) {
                // 测试只验证 XML 契约：ClipMapper 继承 MyBatis-Plus BaseMapper，跳过接口注册
            }
        };
        try (InputStream in = Resources.getResourceAsStream("mapper/pg/ClipMapper.xml")) {
            assertNotNull(in, "classpath 缺少 mapper/pg/ClipMapper.xml");
            new XMLMapperBuilder(in, configuration, "mapper/pg/ClipMapper.xml", configuration.getSqlFragments()).parse();
        } catch (Exception e) {
            throw new IllegalStateException("解析 ClipMapper.xml 失败", e);
        }
        return configuration;
    }

    private static void assertSelectProvidesArtifactAlias(Configuration configuration, String statementId, Map<String, Object> param) {
        BoundSql boundSql = configuration.getMappedStatement(NS + "." + statementId).getBoundSql(param);
        String sql = boundSql.getSql().replaceAll("\\s+", " ");
        assertTrue(sql.contains("artifact.artifact_type AS clipArtifactType")
                        && sql.contains("artifact.artifact_name AS clipArtifactName"),
                statementId + " 必须提供 clipArtifactType / clipArtifactName 别名列，实际 SQL：" + sql);
    }

    // ---------- 假 JDBC 数据（列标签小写，模拟 PostgreSQL 未加引号别名的行为） ----------

    private static List<Map<String, Object>> clipArtifactRows() {
        return List.of(
                clipRow(1L, "E2520_0001", "gt", "ground-truth.json"),
                clipRow(1L, "E2520_0001", "clip.mcap", "E2520_0001.mcap"),
                clipRow(2L, "E2520_0002", "quality.report", "quality-report.json"),
                clipRow(3L, "E2520_0003", null, null));
    }

    private static Map<String, Object> clipRow(long id, String clipNo, String artifactType, String artifactName) {
        Map<String, Object> row = new LinkedHashMap<>();
        row.put("id", id);
        row.put("clip_no", clipNo);
        row.put("clipartifacttype", artifactType);
        row.put("clipartifactname", artifactName);
        return row;
    }

    // ---------- 假 JDBC 栈 ----------

    private static final class FakeDataSource implements DataSource {
        private final Connection connection;

        FakeDataSource(List<Map<String, Object>> rows) {
            FakeResultSet fakeResultSet = new FakeResultSet(rows);
            DatabaseMetaData metaData = newProxy(DatabaseMetaData.class, (p, m, a) -> switch (m.getName()) {
                case "supportsMultipleResultSets" -> false;
                default -> objectMethod(p, m, a);
            });
            Connection[] holder = new Connection[1];
            PreparedStatement statement = newProxy(PreparedStatement.class, (p, m, a) -> switch (m.getName()) {
                case "execute" -> true;
                case "executeQuery", "getResultSet" -> fakeResultSet.proxy();
                case "getUpdateCount" -> -1;
                case "getMoreResults" -> false;
                case "getConnection" -> holder[0];
                case "isClosed" -> false;
                case "close", "clearParameters", "setLong", "setObject", "setString", "setInt", "addBatch" -> null;
                default -> objectMethod(p, m, a);
            });
            this.connection = newProxy(Connection.class, (p, m, a) -> switch (m.getName()) {
                case "prepareStatement" -> statement;
                case "getAutoCommit" -> true;
                case "getMetaData" -> metaData;
                case "isClosed" -> false;
                case "close", "commit", "rollback", "setAutoCommit", "setTransactionIsolation" -> null;
                default -> objectMethod(p, m, a);
            });
            holder[0] = connection;
        }

        @Override
        public Connection getConnection() {
            return connection;
        }

        @Override
        public Connection getConnection(String username, String password) {
            return connection;
        }

        @Override
        public java.io.PrintWriter getLogWriter() {
            return null;
        }

        @Override
        public void setLogWriter(java.io.PrintWriter out) {
        }

        @Override
        public void setLoginTimeout(int seconds) {
        }

        @Override
        public int getLoginTimeout() {
            return 0;
        }

        @Override
        public java.util.logging.Logger getParentLogger() {
            return null;
        }

        @Override
        public <T> T unwrap(Class<T> iface) {
            throw new UnsupportedOperationException();
        }

        @Override
        public boolean isWrapperFor(Class<?> iface) {
            return false;
        }
    }

    private static final class FakeResultSet {
        private final List<Map<String, Object>> rows;
        private final List<String> columns;
        private int cursor = -1;
        private boolean lastNull;
        private ResultSet proxy;

        FakeResultSet(List<Map<String, Object>> rows) {
            this.rows = rows;
            this.columns = rows.isEmpty() ? List.of() : new ArrayList<>(rows.get(0).keySet());
        }

        ResultSet proxy() {
            if (proxy == null) {
                proxy = buildProxy();
            }
            return proxy;
        }

        private ResultSet buildProxy() {
            ResultSetMetaData metaData = newProxy(ResultSetMetaData.class, (p, m, a) -> switch (m.getName()) {
                case "getColumnCount" -> columns.size();
                case "getColumnLabel", "getColumnName" -> columns.get((Integer) a[0] - 1);
                case "getColumnType" -> columnType(columns.get((Integer) a[0] - 1));
                case "getColumnTypeName" -> "fake";
                case "isNullable" -> ResultSetMetaData.columnNullable;
                default -> objectMethod(p, m, a);
            });
            return newProxy(ResultSet.class, (p, m, a) -> switch (m.getName()) {
                case "next" -> {
                    cursor++;
                    yield cursor < rows.size();
                }
                case "getMetaData" -> metaData;
                case "wasNull" -> lastNull;
                case "getString" -> {
                    Object v = valueAt(a[0]);
                    lastNull = v == null;
                    yield v == null ? null : String.valueOf(v);
                }
                case "getLong" -> {
                    Object v = valueAt(a[0]);
                    lastNull = v == null;
                    yield v == null ? 0L : ((Number) v).longValue();
                }
                case "getObject" -> {
                    Object v = valueAt(a[0]);
                    lastNull = v == null;
                    yield v;
                }
                case "getTimestamp" -> {
                    Object v = valueAt(a[0]);
                    lastNull = v == null;
                    yield v == null ? null : Timestamp.from((Instant) v);
                }
                case "isClosed" -> false;
                case "close" -> null;
                default -> objectMethod(p, m, a);
            });
        }

        /** 列名大小写不敏感查找，模拟 PG JDBC 的 findColumn 行为。 */
        private Object valueAt(Object key) {
            Map<String, Object> row = rows.get(cursor);
            if (key instanceof Integer index) {
                return row.get(columns.get(index - 1));
            }
            return row.get(String.valueOf(key).toLowerCase(Locale.ROOT));
        }

        private int columnType(String column) {
            Object v = rows.isEmpty() ? null : rows.get(0).get(column);
            if (v instanceof Long) {
                return Types.BIGINT;
            }
            if (v instanceof Integer) {
                return Types.INTEGER;
            }
            if (v instanceof Instant) {
                return Types.TIMESTAMP;
            }
            return Types.VARCHAR;
        }
    }

    @SuppressWarnings("unchecked")
    private static <T> T newProxy(Class<T> iface, InvocationHandler handler) {
        return (T) Proxy.newProxyInstance(ClipMapperArtifactResultMapTest.class.getClassLoader(), new Class<?>[]{iface}, handler);
    }

    private static Object objectMethod(Object proxy, Method method, Object[] args) {
        return switch (method.getName()) {
            case "toString" -> "fakeJDBC";
            case "hashCode" -> System.identityHashCode(proxy);
            case "equals" -> proxy == args[0];
            default -> defaultValue(method.getReturnType());
        };
    }

    private static Object defaultValue(Class<?> type) {
        if (!type.isPrimitive() || type == void.class) {
            return null;
        }
        if (type == boolean.class) {
            return false;
        }
        if (type == long.class) {
            return 0L;
        }
        if (type == int.class) {
            return 0;
        }
        if (type == short.class) {
            return (short) 0;
        }
        if (type == byte.class) {
            return (byte) 0;
        }
        if (type == char.class) {
            return (char) 0;
        }
        if (type == float.class) {
            return 0f;
        }
        if (type == double.class) {
            return 0d;
        }
        return null;
    }
}

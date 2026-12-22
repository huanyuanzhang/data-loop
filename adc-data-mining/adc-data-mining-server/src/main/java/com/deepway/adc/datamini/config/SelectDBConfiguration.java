package com.deepway.adc.datamini.config;

import com.alibaba.druid.pool.DruidDataSource;
import org.apache.ibatis.parsing.PropertyParser;
import org.apache.ibatis.session.SqlSessionFactory;
import org.mybatis.spring.SqlSessionFactoryBean;
import org.mybatis.spring.annotation.MapperScan;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.io.ByteArrayResource;
import org.springframework.core.io.Resource;
import org.springframework.core.io.support.PathMatchingResourcePatternResolver;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;

import javax.sql.DataSource;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.Properties;

/**
 * SelectDB 数据源配置（兼容 MySQL 协议，使用 Druid 连接池）
 */
@Configuration
@MapperScan(
        basePackages = "com.deepway.adc.datamini.dal.mapper.selectdb",
        sqlSessionFactoryRef = "selectDBSqlSessionFactory"
)
public class SelectDBConfiguration {

    @Bean(name = "selectDBDataSource")
    @ConfigurationProperties(prefix = "spring.selectdb")
    public DataSource selectDbDataSource() {
        return new DruidDataSource();
    }

    @Bean(name = "selectDBSqlSessionFactory")
    public SqlSessionFactory selectDbSqlSessionFactory(
            @Qualifier("selectDBDataSource") DataSource dataSource,
            SelectDbSchemaProperties schemaProperties) throws Exception {
        SqlSessionFactoryBean factoryBean = new SqlSessionFactoryBean();
        factoryBean.setDataSource(dataSource);
        factoryBean.setMapperLocations(resolveMapperLocations(schemaProperties));
        org.apache.ibatis.session.Configuration config = new org.apache.ibatis.session.Configuration();
        config.setMapUnderscoreToCamelCase(true);
        factoryBean.setConfiguration(config);
        return factoryBean.getObject();
    }

    /**
     * 装载 selectdb mapper XML，并在解析前完成库名占位符（${dbs.dws}/${dbs.ads}/${dbs.dwd}）替换
     * <p>
     * ⚠️ 不能用 MyBatis configuration variables + SQL 文本 ${}：MyBatis 3.5.6 起
     * DynamicContext 不再把 variables 放进运行时 bindings，含 ${} 的文本（TextSqlNode）
     * 经 OGNL 求值拿不到值会**静默替换为空串**（SQL 变成 {@code FROM .表名}，启动不报错、
     * 查询全挂），include {@code <sql>} 片段文本同样不生效。因此必须在 XML 装载阶段
     * 用 PropertyParser（纯字符串替换，未命中的参数级 ${query.xxx} 原样保留）完成替换。
     */
    private Resource[] resolveMapperLocations(SelectDbSchemaProperties schemaProperties) throws IOException {
        Resource[] locations = new PathMatchingResourcePatternResolver()
                .getResources("classpath:mapper/selectdb/*.xml");
        Resource[] resolved = new Resource[locations.length];
        for (int i = 0; i < locations.length; i++) {
            String xml = new String(locations[i].getInputStream().readAllBytes(), StandardCharsets.UTF_8);
            String replaced = resolveDbsPlaceholders(xml, schemaProperties.getDws(), schemaProperties.getAds(),
                    schemaProperties.getDwd());
            resolved[i] = new ByteArrayResource(replaced.getBytes(StandardCharsets.UTF_8),
                    "selectdb-mapper[" + locations[i].getFilename() + "]");
        }
        return resolved;
    }

    /**
     * 库名占位符替换：flat key 精确匹配（PropertyParser 为字符串语义，无 OGNL 导航）。
     * <p>
     * public 供 mapper 契约测试走生产同款替换流程；null 值按空串处理，避免
     * {@code Properties.setProperty} 直接 NPE 让应用起不来。
     */
    public static String resolveDbsPlaceholders(String xml, String dws, String ads, String dwd) {
        Properties variables = new Properties();
        variables.setProperty("dbs.dws", nullToEmpty(dws));
        variables.setProperty("dbs.ads", nullToEmpty(ads));
        variables.setProperty("dbs.dwd", nullToEmpty(dwd));
        return PropertyParser.parse(xml, variables);
    }

    private static String nullToEmpty(String value) {
        return value == null ? "" : value;
    }

    @Bean(name = "selectDBTransactionManager")
    public DataSourceTransactionManager selectDbTransactionManager(
            @Qualifier("selectDBDataSource") DataSource dataSource) {
        return new DataSourceTransactionManager(dataSource);
    }
}

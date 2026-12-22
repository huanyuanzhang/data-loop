package com.deepway.adc.datamini.config;

import com.baomidou.mybatisplus.annotation.DbType;
import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.core.config.GlobalConfig;
import com.baomidou.mybatisplus.core.handlers.MetaObjectHandler;
import com.baomidou.mybatisplus.extension.incrementer.PostgreKeyGenerator;
import com.baomidou.mybatisplus.extension.plugins.MybatisPlusInterceptor;
import com.baomidou.mybatisplus.extension.plugins.inner.PaginationInnerInterceptor;
import com.deepway.adc.framework.mybatis.core.handler.DefaultDBFieldHandler;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

import java.util.List;

/**
 * MyBatis-Plus 装配（只服务 pg 主数据源；SelectDB 侧仍是纯 MyBatis，见 SelectDBConfiguration）
 * <p>
 * 框架的 AdcMybatisAutoConfiguration 已在 application.yml 排除：它的 keyGenerator 靠
 * spring.datasource.dynamic.primary 推断数据库类型，本项目自建双数据源、没有 dynamic 配置，
 * getDbType() 返回 null 后 null.ordinal() 会启动即 NPE。因此这三个 bean 在此自己装配，
 * 由 DataSourceConfiguration 显式注入 pgSqlSessionFactory（自建会话工厂不读 mybatis-plus.* 的 yaml）。
 */
@Configuration(proxyBeanMethods = false)
public class MybatisPlusConfiguration {

    /**
     * 分页插件。DbType 显式写死 POSTGRE_SQL：本项目有两个数据源，
     * 无参构造靠连接元数据自动探测，SelectDB（MySQL 协议）一旦共用同一实例会拼错方言。
     */
    @Bean
    public MybatisPlusInterceptor mybatisPlusInterceptor() {
        MybatisPlusInterceptor interceptor = new MybatisPlusInterceptor();
        interceptor.addInnerInterceptor(new PaginationInnerInterceptor(DbType.POSTGRE_SQL));
        return interceptor;
    }

    /** BaseDO 的 createTime/updateTime/creator/updater 带 @TableField(fill=...)，由此填充 */
    @Bean
    public MetaObjectHandler defaultMetaObjectHandler() {
        return new DefaultDBFieldHandler();
    }

    /**
     * idType 必须是 INPUT：标签 5 张表的 id 列无 DEFAULT，靠 DO 上的 @KeySequence 取号，
     * 取号需要 keyGenerators 里注册 PostgreKeyGenerator 才会生成 selectKey。
     * 逻辑删除 1/0 只对有 @TableLogic 的字段生效（BaseDO.deleted），现有 8 个 DO 没挂，不会被静默滤行。
     */
    @Bean
    public GlobalConfig mpGlobalConfig(MetaObjectHandler metaObjectHandler) {
        GlobalConfig.DbConfig dbConfig = new GlobalConfig.DbConfig();
        dbConfig.setIdType(IdType.INPUT);
        dbConfig.setLogicDeleteValue("1");
        dbConfig.setLogicNotDeleteValue("0");
        dbConfig.setKeyGenerators(List.of(new PostgreKeyGenerator()));
        GlobalConfig globalConfig = new GlobalConfig();
        globalConfig.setDbConfig(dbConfig);
        globalConfig.setMetaObjectHandler(metaObjectHandler);
        globalConfig.setBanner(false);
        return globalConfig;
    }
}

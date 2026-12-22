package com.deepway.adc.datamini.config;

import lombok.Data;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.stereotype.Component;

/**
 * SelectDB 库名占位符配置（spring.selectdb.schemas）
 * <p>
 * 背景：只有生产环境 selectdb 表按数仓分层分库（dws / ads / dwd），其余环境所有表都在单一库中。
 * mapper XML 与 Java 拼接 SQL 统一使用占位符引用库名（XML 中 {@code ${dbs.dws}} / {@code ${dbs.ads}} / {@code ${dbs.dwd}}），
 * 值由 {@link SelectDBConfiguration} 在 mapper XML 装载阶段以 MyBatis PropertyParser 完成替换
 * （不能依赖 configuration variables 的运行时替换，见 SelectDBConfiguration#resolveMapperLocations 注释），
 * 各环境只改本配置，SQL 零改动。
 * <p>
 * 占位符仅替换库段（替换后直接拼入 SQL，无参数绑定）；库名必须是 {@code \w+}（字母数字下划线）。
 * <p>
 * ⚠️ 与 Druid 数据源绑定（spring.selectdb.*）共享前缀树：Druid 绑定按默认 ignoreUnknownFields 忽略本配置键。
 */
@Data
@Component
@ConfigurationProperties(prefix = "spring.selectdb.schemas")
public class SelectDbSchemaProperties {

    /** dws 层库名：v_tag_result_combine / v_tag_result_retrieval / v_tag_result_frame / v_tag_code_stat_clip_di 等所在库 */
    private String dws;

    /** ads 层库名：v_tag_code_entity_type 所在库 */
    private String ads;

    /** dwd 层库名：v_dwd_clip_tag_date 所在库（生产 dwd，测试 test） */
    private String dwd;

}

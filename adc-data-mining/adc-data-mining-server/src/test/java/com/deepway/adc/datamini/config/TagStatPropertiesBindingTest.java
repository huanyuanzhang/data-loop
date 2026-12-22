package com.deepway.adc.datamini.config;

import org.junit.jupiter.api.Test;
import org.springframework.boot.autoconfigure.AutoConfigurations;
import org.springframework.boot.autoconfigure.context.ConfigurationPropertiesAutoConfiguration;
import org.springframework.boot.test.context.ConfigDataApplicationContextInitializer;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * 统计排除配置绑定：application.yml 的 dataclip.query.tag-stat 必须能绑定到 {@link TagStatProperties}。
 * <p>
 * 绑定失败（键名/层级写错）时 excludedCategoryCodes 会保持空清单，排除清单静默为空，
 * 表现为「标签统计永远不排除」。
 */
class TagStatPropertiesBindingTest {

    private final ApplicationContextRunner runner = new ApplicationContextRunner()
            .withInitializer(new ConfigDataApplicationContextInitializer())
            .withConfiguration(AutoConfigurations.of(ConfigurationPropertiesAutoConfiguration.class))
            .withUserConfiguration(TagStatProperties.class);

    @Test
    void shouldBindCategoryCodesFromApplicationYml() {
        runner.run(context -> {
            TagStatProperties properties = context.getBean(TagStatProperties.class);
            assertThat(properties.getExcludedCategoryCodes()).containsExactly("cate_clip_metric");
            assertThat(properties.getQualityCategoryCodes()).containsExactly("cate_clip_metric");
            assertThat(properties.getExclusionRefreshIntervalSeconds()).isPositive();
        });
    }
}

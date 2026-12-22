package com.deepway.adc.datamini.config;

import lombok.Data;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.stereotype.Component;

import java.util.ArrayList;
import java.util.List;

/**
 * 标签统计目录配置（dataclip.query.tag-stat）
 * <p>
 * 按目录编码展开该目录及全部子孙目录下的叶子标签：
 * <ul>
 *   <li>{@link #excludedCategoryCodes}：不参与标签统计（Clip 标签汇总与标签分布统计）</li>
 *   <li>{@link #qualityCategoryCodes}：质量标签汇总接口（GET /clips/tagSummary/quality/byNo）的数据范围</li>
 * </ul>
 */
@Data
@Component
@ConfigurationProperties(prefix = "dataclip.query.tag-stat")
public class TagStatProperties {

    /** 不参与标签统计的目录编码清单；空清单 = 不排除 */
    private List<String> excludedCategoryCodes = new ArrayList<>();

    /** 质量标签汇总的目录编码清单；空清单 = 质量标签汇总为空 */
    private List<String> qualityCategoryCodes = new ArrayList<>();

    /** 目录子树展开结果（排除清单 / 质量标签清单）的缓存 TTL（秒） */
    private long exclusionRefreshIntervalSeconds = 300;
}

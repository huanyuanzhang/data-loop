package com.deepway.adc.datamini.service.adapter.tagging;

import com.deepway.adc.datamini.enums.TagTableModeEnum;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import java.util.EnumMap;
import java.util.List;
import java.util.Map;

/**
 * 标签检索策略选择器：按 dataclip.query.sources.tagging.table-mode 选择当前生效的物理表渲染策略
 * （默认 COMBINE），配置的模式没有对应实现时启动即失败。
 */
@Component
public class TagTableQueryStrategyResolver {

    private final Map<TagTableModeEnum, TagTableQueryStrategy> strategies = new EnumMap<>(TagTableModeEnum.class);
    private final TagTableQueryStrategy current;

    public TagTableQueryStrategyResolver(List<TagTableQueryStrategy> strategyList,
                                         @Value("${dataclip.query.sources.tagging.table-mode:COMBINE}")
                                         TagTableModeEnum mode) {
        for (TagTableQueryStrategy strategy : strategyList) {
            TagTableQueryStrategy duplicated = strategies.put(strategy.mode(), strategy);
            if (duplicated != null) {
                throw new IllegalStateException("Duplicated tag table query strategy for mode " + strategy.mode());
            }
        }
        this.current = strategies.get(mode);
        if (this.current == null) {
            throw new IllegalStateException("No tag table query strategy registered for mode " + mode);
        }
    }

    public TagTableQueryStrategy current() {
        return current;
    }

    public TagTableQueryStrategy get(TagTableModeEnum mode) {
        TagTableQueryStrategy strategy = strategies.get(mode);
        if (strategy == null) {
            throw new IllegalArgumentException("No tag table query strategy registered for mode " + mode);
        }
        return strategy;
    }
}

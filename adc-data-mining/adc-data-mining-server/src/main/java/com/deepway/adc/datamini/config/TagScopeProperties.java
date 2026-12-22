package com.deepway.adc.datamini.config;

import lombok.Data;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.stereotype.Component;

import java.util.ArrayList;
import java.util.List;

/**
 * 标签范围配置（dataclip.query.tag-scope）：统一宽表查询链路与 MiningTask 形态判定共用
 * <p>
 * 默认值需在 yml 显式配置，不要只靠代码里的 {@code :default} 兜底。
 */
@Data
@Component
@ConfigurationProperties(prefix = "dataclip.query.tag-scope")
public class TagScopeProperties {

    /** TagScopeRegistry 范围表缓存 TTL（秒） */
    private long refreshIntervalSeconds = 300;

    /** 是否启用 2.4 的 target_id 谓词裁剪（TagFormRouter 形态判定用） */
    private boolean targetIdPredicateEnabled = false;

    /** 形态 C（frame 表驱动，无候选集）：frame 表不全覆盖 clip，命中一律返回 20005 */
    private boolean frameDrivenEnabled = false;

    /** 跨行域组间 OR 放开开关（Phase 2 灰度）：false=跨行域 OR 拒绝（20007）；true=块级布尔编译器以 UNION 表达 */
    private boolean crossDomainOrEnabled = false;

    /**
     * 身份（目标物类型）标签 tag code 精确清单：组内每个身份叶子代表一个目标物（宽表占一行），
     * 作为顺序分组的锚——锚叶子开启新组，其后非锚叶子（跟随属性）归入最近的左侧锚所在组；
     * 每个身份簇（身份+跟随属性）即一个目标物的完整描述，所有身份簇之间统一 OR
     * （组内同行 AND、组间 OR：任一目标物命中即可）；
     * 从身份开始且无 children 的 AND 平组直接生成行级 AND/OR，无需按身份数量增加聚合；
     * 前置无主条件、children 保留独立约束；无身份时保持现状 field 归并；
     * 清单为空时锚判定不生效，行为与未引入锚模型完全一致（回滚开关语义）
     */
    private List<String> identityTagCodes = new ArrayList<>();
}

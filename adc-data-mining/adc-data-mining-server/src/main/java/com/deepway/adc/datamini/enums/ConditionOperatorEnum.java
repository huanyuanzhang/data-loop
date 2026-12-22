package com.deepway.adc.datamini.enums;

/**
 * 条件操作符枚举
 */
public enum ConditionOperatorEnum {
    // 等于
    EQ,
    // 在给定集合内（多值匹配任一）；要求 value 为非空 List，渲染为 column IN (?, ?, …)
    IN,
    // 不在给定集合内（存在性语义）；要求 value 为非空 List。
    // clip 级语义：只要该 clip 下存在至少一行的 tag 值不在列表中，该 clip 即命中。
    // 注意：这是"存在性"而非"全称性"——不要求所有行都不在列表中，只需至少一行满足 NOT_IN 条件。
    // 与 IN（值间 OR，命中任一）对仗：IN 要求至少一行命中列表中的某个值，NOT_IN 要求至少一行不命中列表。
    NOT_IN,
    // 值间 AND（全部命中）：要求 value 为非空 List，语义为 clip 级——列表中每个值都需在该 clip
    // 的行集（跨帧跨行）中出现；与 IN（值间 OR，命中任一）对仗。单值 List 合法，退化为「该值存在」。
    // 空 List / null / 非 List 标量 fail-closed 拒绝（抛 ConditionValueInvalidException，绝不静默丢条件）。
    IN_ALL,
    // 不在给定集合内（全称性语义）；要求 value 为非空 List。
    // clip 级语义：该 clip 必须出现该标签（至少一行标签非空），且所有行的 tag 值都不在列表中才命中。
    // 与 NOT_IN（存在性）对立：NOT_IN 只需至少一行不命中；NOT_IN_ALL 要求标签存在且全部行都不命中。
    // 空值口径与 NOT_IN 不同：
    //   | 算子        | clip 完全没有该标签时 |
    //   |-------------|----------------------|
    //   | NOT_IN      | 命中（「存在一行不命中」空真通过） |
    //   | NOT_IN_ALL  | 不命中（标签都不存在，谈不上「所有行都不命中」） |
    // 若业务预期「没有该标签的 clip 也该被召回」，应使用 NOT_IN 而非 NOT_IN_ALL。
    // 渲染侧由此推论：WHERE 预过滤可安全剪掉「标签完全缺失」的 clip（见设计文档
    // doc/tag-in-all-operator-design.md §7.2）——它们注定倒在 HAVING 的存在性断言上，剪枝不改变结果集。
    NOT_IN_ALL,
    // 大于
    GT,
    // 小于
    LT,
    // 大于等于
    GTE,
    // 小于等于
    LTE,
    // 模糊匹配
    LIKE,
    // 落在区间内；数值（INT/NUMBER）区间统一用单个叶子条件承载，禁止拆成 GT 与 LT 两条独立叶子
    //（跨行域组求交时两条叶子会被误召，服务端无法强制，只能按契约约束）
    // value 契约：边界对象 {"min":1,"max":10,"minInclusive":true,"maxInclusive":false}（min/max 必须同时为
    // JSON number，开闭属性缺省 true 仅收 boolean）；[min,max] 数组为向后兼容别名（等价双闭）；
    // 单边区间用 GTE/GT/LTE/LT + 标量值（比较类算子不收边界对象）
    BETWEEN,
    // 键或字段存在
    EXISTS,
    // 数组或字符串包含
    CONTAINS
}

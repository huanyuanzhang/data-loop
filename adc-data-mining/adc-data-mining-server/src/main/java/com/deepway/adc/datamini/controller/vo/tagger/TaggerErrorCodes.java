package com.deepway.adc.datamini.controller.vo.tagger;

/**
 * Tagger 管理业务错误码（本模块码段 31xxx；统一 CommonResult + HTTP 200，对齐 H18 约定）
 */
public final class TaggerErrorCodes {

    /** tagger 不存在 */
    public static final int TAGGER_NOT_FOUND = 31001;

    /** tagger_code 重复 */
    public static final int TAGGER_CODE_DUPLICATED = 31002;

    /** tagger 版本不存在 */
    public static final int TAGGER_VERSION_NOT_FOUND = 31003;

    /** tagger 版本重复登记 */
    public static final int TAGGER_VERSION_DUPLICATED = 31004;

    /** 上线校验不通过（§6 配置把关：无 ACTIVE 版本 / 绑定无效） */
    public static final int ONLINE_CHECK_FAILED = 31005;

    /** 状态切换不合法 */
    public static final int TAGGER_STATE_INVALID = 31006;

    /** 绑定重复（同一 tagger 已存在绑定，tagger 级 1:1） */
    public static final int BINDING_DUPLICATED = 31007;

    /** 绑定不存在 */
    public static final int BINDING_NOT_FOUND = 31008;

    /** 适用范围配置不存在 */
    public static final int SCOPE_NOT_FOUND = 31009;

    /** 攒批实例 / 任务不存在或状态不合法 */
    public static final int TASK_STATE_INVALID = 31010;

    /** clip 在上游 dm_clip 中不存在 */
    public static final int CLIP_NOT_FOUND = 31011;

    /** 参数非法 */
    public static final int PARAM_INVALID = 31012;

    /** 标签编码不在当前发布标签树中 */
    public static final int TAG_CODE_INVALID = 31013;

    /** 标签值与标签定义不匹配（枚举值越界 / 非枚举类型不允许填值） */
    public static final int TAG_VALUE_INVALID = 31014;

    /** 条件导入命中 clip 数超过单次上限（拒绝非截断，提示收窄筛选条件） */
    public static final int GAP_IMPORT_LIMIT_EXCEEDED = 31015;

    /** FAILED 缺口非滞留（在途 / 被活跃任务认领 / 已消解），拒绝人工删除或人工重试 */
    public static final int FAILED_GAP_NOT_STRANDED = 31016;

    /** FAILED 缺口 target_version 高于 tagger 当前 ACTIVE（异常数据），拒绝人工重试 */
    public static final int FAILED_GAP_VERSION_INVALID = 31017;

    private TaggerErrorCodes() {
    }
}

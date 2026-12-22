package com.deepway.adc.datamini.enums;

/**
 * 操作日志文案常量（mzt-biz-log {@code @LogRecord}）
 * <p>
 * 统一管理，避免 Service 方法上散着一堆模板字符串（§9.3 常量收口）。
 * {@code {{...}}} 内是 SpEL：{@code #参数名} 取方法入参，{@code #_ret} 取方法返回值，
 * 二者都由 {@code LogRecordEvaluationContext} 在方法执行完毕后注入。
 */
public interface LogRecordConstants {

    // ======================= MINING_TASK 挖掘任务 =======================

    String MINING_TASK_TYPE = "MINING 挖掘任务";
    String MINING_TASK_CREATE_SUB_TYPE = "创建挖掘任务";
    String MINING_TASK_CREATE_SUCCESS = "创建了挖掘任务【{{#_ret.taskName}}】（编号 {{#_ret.taskNo}}）";
    String MINING_TASK_RERUN_SUB_TYPE = "重跑挖掘任务";
    String MINING_TASK_RERUN_SUCCESS = "重跑了挖掘任务【{{#_ret.taskName}}】（编号 {{#_ret.taskNo}}），当前轮次 {{#_ret.totalRounds}}";

    // ======================= TAG_CATEGORY 标签目录 =======================

    String TAG_CATEGORY_TYPE = "MINING 标签目录";
    String TAG_CATEGORY_SAVE_SUB_TYPE = "保存标签目录";
    String TAG_CATEGORY_SAVE_SUCCESS = "保存了草稿中的标签目录【{{#tagCategorySaveReqVO.categoryName}}】（编码 {{#_ret}}，保存模式 {{#tagCategorySaveReqVO.saveMode}}）";
    String TAG_CATEGORY_CHANGE_STATUS_SUB_TYPE = "变更标签目录状态";
    String TAG_CATEGORY_CHANGE_STATUS_SUCCESS = "把草稿中的标签目录【{{#tagCategoryCode}}】改为{{#tagCategoryStatus == 1 ? '启用' : '下线'}}";
    String TAG_CATEGORY_DELETE_SUB_TYPE = "删除标签目录";
    String TAG_CATEGORY_DELETE_SUCCESS = "删除了草稿中的标签目录【{{#tagCategoryCode}}】";

    // ======================= TAG_DEFINITION 标签定义 =======================

    String TAG_DEFINITION_TYPE = "MINING 标签定义";
    String TAG_DEFINITION_SAVE_SUB_TYPE = "保存标签定义";
    String TAG_DEFINITION_SAVE_SUCCESS = "保存了草稿中的标签【{{#tagDefinitionSaveReqVO.tagName}}】（编码 {{#_ret}}，所属目录 {{#tagDefinitionSaveReqVO.categoryCode}}，保存模式 {{#tagDefinitionSaveReqVO.saveMode}}）";
    String TAG_DEFINITION_DELETE_SUB_TYPE = "删除标签定义";
    String TAG_DEFINITION_DELETE_SUCCESS = "删除了草稿中的标签【{{#tagDefinitionCode}}】";

    // ======================= TAG_RESULT 标签结果 =======================
    // 机器批量入口 TagResultService.createResults 刻意不加：它由外部打标系统 @PermitAll 高频调用，
    // 记进操作日志会把管理后台的审计流水冲掉，那条链路的留痕走 infra_api_access_log。

    // ======================= TAG_VERSION 标签树版本 =======================

    String TAG_VERSION_TYPE = "MINING 标签树版本";
    String TAG_VERSION_SUBMIT_REVIEW_SUB_TYPE = "提交版本审核";
    String TAG_VERSION_SUBMIT_REVIEW_SUCCESS = "提交了标签树版本【{{#tagTreeVersionCode}}】的审核申请";
    String TAG_VERSION_REVIEW_SUB_TYPE = "审核版本发布";
    String TAG_VERSION_REVIEW_SUCCESS = "审核了标签树版本【{{#tagVersionReviewReqVO.versionCode}}】，结论{{#tagVersionReviewReqVO.approved ? '通过' : '驳回'}}";
    String TAG_VERSION_ABANDON_SUB_TYPE = "废弃草稿版本";
    String TAG_VERSION_ABANDON_SUCCESS = "废弃了标签树草稿版本【{{#tagTreeVersionCode}}】";
    String TAG_VERSION_ROLLBACK_SUB_TYPE = "回滚版本";
    String TAG_VERSION_ROLLBACK_SUCCESS = "以标签树版本【{{#tagVersionRollbackReqVO.targetVersionCode}}】为基线创建了回滚草稿【{{#_ret.versionCode}}】";

    // ======================= SHARE_CONDITION 条件分享短链 =======================

    String SHARE_CONDITION_TYPE = "MINING 条件分享";
    String SHARE_CONDITION_CREATE_SUB_TYPE = "创建条件分享短链";
    String SHARE_CONDITION_CREATE_SUCCESS = "创建了条件分享短链【{{#_ret['shareId']}}】";

}

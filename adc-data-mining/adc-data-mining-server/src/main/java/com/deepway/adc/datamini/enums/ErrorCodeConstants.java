package com.deepway.adc.datamini.enums;

import com.deepway.adc.framework.common.exception.ErrorCode;

/**
 * adc-data-mining 模块错误码清单（本模块自有码段 30xxx）
 * <p>
 * 全项目唯一一张错误码表：挖掘任务占 30001~30007，Clip 查询占 30008+，标签占 30100~30134，
 * 末尾另有两条沿用原数值的存量对外码。
 * 一律 {@link ErrorCode} 实例，配合 {@code ServiceExceptionUtil.exception(...)} 抛出，
 * 由框架的全局异常处理转成 HTTP 200 + {@code CommonResult}（code/msg/data）。
 * <p>
 * msg 里的 {@code {}} 是占位符，由 {@code ServiceExceptionUtil.doFormat} 按参数顺序替换。
 * 比较错误码用 {@code getCode().equals(...)}——ErrorCode 不是编译期常量，不能用 ==。
 */
public interface ErrorCodeConstants {

    // ==================== 挖掘任务 30001~30007 ====================

    /** 重跑被拒：任务排队中或执行中 */
    ErrorCode RERUN_NOT_ALLOWED = new ErrorCode(30001, "任务排队中或执行中，禁止重跑");

    /** 任务不存在 */
    ErrorCode TASK_NOT_FOUND = new ErrorCode(30002, "任务不存在");

    /** 缺少采集时间范围（collectTime），无法派生 dt 分区 */
    ErrorCode MISSING_COLLECT_TIME = new ErrorCode(30003, "缺少采集时间范围（collectTime），无法派生 dt 分区");

    /** 条件形态不支持（20004 顶层否定 / 20005 frame 驱动）；参数：形态码、拒绝原因 */
    ErrorCode FORM_REJECTED = new ErrorCode(30004, "条件形态不支持：{} {}");

    /** roundNo 超范围（6.6 参数校验）；参数：轮次上限 */
    ErrorCode ROUND_INVALID = new ErrorCode(30005, "roundNo 超出范围（1~{}）");

    /** 采集时间配置非法：固定范围（start/end）与相对时间（days）互斥，或相对天数越界；参数：具体原因 */
    ErrorCode INVALID_COLLECT_TIME = new ErrorCode(30006, "采集时间配置非法：{}");

    /** 标签条件区间值非法（NUMBER 区间 A+B 方案）：边界对象/数组校验失败、比较类算子配边界对象等；参数：定位明细 */
    ErrorCode CONDITION_VALUE_INVALID = new ErrorCode(30007, "标签条件区间值非法：{}");

    // ==================== Clip 查询 30008+ ====================

    /** 标签条件命中首尾帧查询失败（POST /clips/tagHitFrameRange，熔断/超时/异常不降级直接报错）；参数：引擎错误串明细 */
    ErrorCode TAG_FRAME_RANGE_QUERY_FAILED = new ErrorCode(30008, "标签条件命中首尾帧查询失败：{}");

    /** 标签帧明细查询参数非法（GET /clips/tagSummary/frames：level 非 CLIP/FRAME、帧号区间非法）；参数：具体原因 */
    ErrorCode TAG_FRAMES_QUERY_INVALID = new ErrorCode(30009, "标签帧查询参数非法：{}");

    /** 批量标签汇总参数非法（GET /clips/tagSummary/batchByNo：clipNos 为空或超出单批上限）；参数：具体原因 */
    ErrorCode CLIP_TAG_SUMMARY_BATCH_INVALID = new ErrorCode(30010, "批量标签汇总参数非法：{}");

    /** Clip 交集查询中止：数据源熔断/超时/异常，不返回部分结果；参数：数据源与失败类型 */
    ErrorCode CLIP_INTERSECT_QUERY_FAILED = new ErrorCode(30012, "Clip 交集查询失败（{}），请稍后重试");

    // ==================== 快捷查询条件 30013~30014 ====================
    // 30011 空洞来历不明，遵循 30118「编号保留不复用」先例，新码段从 30013 起。

    /** 快捷查询条件不存在（DELETE /quick/conditions/delete/{id}，含并发下已被删除） */
    ErrorCode QUICK_CONDITION_NOT_FOUND = new ErrorCode(30013, "快捷查询条件不存在");

    /** 删除被拒：仅创建者可删除自己的快捷查询条件 */
    ErrorCode QUICK_CONDITION_DELETE_FORBIDDEN = new ErrorCode(30014, "仅创建者可删除该快捷查询条件");

    // ==================== 标签管理 30100~30131 ====================
    // 迁自 adc-portal，原码段 1_001_202_000~031，按本模块 5 位码风格重编（0NN → 301NN）；常量名与 msg 文案保持原样。

    ErrorCode TAG_CATEGORY_NOT_EXISTS = new ErrorCode(30100, "标签目录不存在");
    ErrorCode TAG_CATEGORY_CODE_DUPLICATE = new ErrorCode(30101, "标签目录编码已存在");
    ErrorCode TAG_CATEGORY_PARENT_NOT_EXISTS = new ErrorCode(30102, "上级标签目录不存在");
    ErrorCode TAG_CATEGORY_PARENT_INVALID = new ErrorCode(30103, "上级目录不能是当前目录或其下级目录");
    ErrorCode TAG_CATEGORY_HAS_TAG = new ErrorCode(30104, "当前目录已挂载标签，不能新增下级目录");
    ErrorCode TAG_CATEGORY_HAS_CHILD = new ErrorCode(30105, "当前目录存在下级目录，不能挂载标签");
    ErrorCode TAG_CATEGORY_NOT_EMPTY = new ErrorCode(30106, "目录存在下级目录或标签，不能删除");
    ErrorCode TAG_DEFINITION_NOT_EXISTS = new ErrorCode(30107, "标签定义不存在");
    ErrorCode TAG_DEFINITION_CODE_DUPLICATE = new ErrorCode(30108, "标签编码已存在");
    ErrorCode TAG_VALUE_TYPE_INVALID = new ErrorCode(30109, "标签值类型不合法");
    ErrorCode TAG_VALUE_CONFIG_INVALID = new ErrorCode(30110, "标签值配置不合法");
    ErrorCode TAG_VERSION_NOT_EXISTS = new ErrorCode(30111, "标签树版本不存在");
    ErrorCode TAG_VERSION_CODE_DUPLICATE = new ErrorCode(30112, "标签树版本号已存在");
    ErrorCode TAG_VERSION_STATUS_INVALID = new ErrorCode(30113, "当前标签树版本状态不允许执行该操作");
    ErrorCode TAG_VERSION_REVIEWING_LOCKED = new ErrorCode(30114, "标签树正在审核中，不能新增、修改或删除");
    ErrorCode TAG_VERSION_REJECT_REASON_REQUIRED = new ErrorCode(30115, "审核驳回时必须填写驳回原因");
    ErrorCode TAG_VERSION_ACTIVE_CONFLICT = new ErrorCode(30116, "当前存在多个上线版本，请先修复版本数据");
    ErrorCode TAG_VERSION_SNAPSHOT_INVALID = new ErrorCode(30117, "标签树版本快照不存在或格式错误");
    // 30118 曾用于「标签结果不存在」，标签结果已不支持按 ID 单条查询后废弃；编号保留不复用，避免调用方拿到语义不同的错误码。
    ErrorCode TAG_RESULT_DEFINITION_OFFLINE = new ErrorCode(30119, "标签不存在或未启用，不能用于打标");
    ErrorCode TAG_RESULT_VALUE_INVALID = new ErrorCode(30120, "标签值不符合标签定义");
    ErrorCode TAG_RESULT_TIME_RANGE_INVALID = new ErrorCode(30121, "标签生效结束时间不能早于开始时间");
    ErrorCode TAG_RESULT_CONFIDENCE_INVALID = new ErrorCode(30122, "置信度必须在 0 到 1 之间");
    ErrorCode TAG_STATUS_INVALID = new ErrorCode(30123, "状态值不合法");
    ErrorCode TAG_TREE_QUERY_SCOPE_INVALID = new ErrorCode(30124, "标签树查询范围或版本参数不合法");
    ErrorCode TAG_DEFINITION_HAS_RESULT = new ErrorCode(30125, "标签已产生打标结果，不允许修改或删除");
    ErrorCode TAG_CATEGORY_HAS_RESULT = new ErrorCode(30126, "目录或其下级目录存在已产生打标结果的标签，不允许修改或删除");
    ErrorCode TAG_VERSION_DIFF_INVALID = new ErrorCode(30127, "标签树版本差异不存在、格式错误或与当前上线版本不匹配");
    ErrorCode TAG_SAVE_MODE_INVALID = new ErrorCode(30128, "保存模式不合法");
    ErrorCode TAG_RESULT_QUERY_TIME_REQUIRED = new ErrorCode(30129, "打标结果查询必须指定创建时间范围");
    ErrorCode TAG_RESULT_QUERY_TIME_RANGE_INVALID = new ErrorCode(30130, "打标结果查询结束时间不能早于开始时间");
    ErrorCode TAG_RESULT_QUERY_TIME_RANGE_TOO_LARGE = new ErrorCode(30131, "打标结果单次查询时间范围不能超过一年");
    ErrorCode TAG_RESULT_SOURCE_INVALID = new ErrorCode(30132, "来源无效，如需新增来源请联系管理员确认");
    ErrorCode TAG_VALUE_HAS_RESULT = new ErrorCode(30133, "标签选项 {} 已产生打标结果，不允许删除或修改");
    ErrorCode TAG_RESULT_TAGGER_KEY_INVALID = new ErrorCode(30134, "打标器标识不能为空，自动打标请填 tagger_code，人工打标请填结果来源编码");

    // ==================== 标签修改记录 30135+ ====================

    /** 批量提交条数超上限；参数：上限值 */
    ErrorCode TAG_MODIFY_SUBMIT_TOO_MANY = new ErrorCode(30135, "单次提交记录数不能超过 {} 条");
    /** 批量提交单条校验失败；参数：数组下标、业务键、失败原因 */
    ErrorCode TAG_MODIFY_SUBMIT_ITEM_INVALID = new ErrorCode(30136, "第 {} 条记录（{}）校验失败：{}");
    /** 合并后与结果表已有数据完全相同（同 clip + 同 targetId + 同标签 + 同值 + 同区间） */
    ErrorCode TAG_MODIFY_ALREADY_EXISTS = new ErrorCode(30137, "数据已经存在：{}");
    // 30138（原「已有待确认修改与本次提交区间重叠」）随「最新优先」改造退役，编号永久保留不复用。
    /** 提交时未能解析登录用户 */
    ErrorCode TAG_MODIFY_LOGIN_REQUIRED = new ErrorCode(30139, "未能解析登录用户，请重新登录后再试");
    /** 分页查询参数非法；参数：具体原因 */
    ErrorCode TAG_MODIFY_QUERY_PARAM_INVALID = new ErrorCode(30140, "查询参数非法：{}");
    /** 修改/删除的旧值原行不存在或已变更（键+旧值+区间无法在结果表定位原行）；参数：业务键 */
    ErrorCode TAG_MODIFY_ORIGINAL_NOT_FOUND = new ErrorCode(30141, "原标签记录不存在或已变更：{}");
    /** 确认时记录不存在或已删除；参数：记录ID */
    ErrorCode TAG_MODIFY_CONFIRM_NOT_FOUND = new ErrorCode(30142, "修改记录不存在或已删除：{}");
    /** 确认时记录非待确认状态（并发重复确认/已撤销/已废弃），幂等拒绝 */
    ErrorCode TAG_MODIFY_CONFIRM_ALREADY_PROCESSED = new ErrorCode(30143, "该记录已处理（非待确认状态），请勿重复操作");
    /** 确认时结果表已被自动流程改动（原行定位失败/CREATE 新值同键同区间已存在）；参数：业务键 */
    ErrorCode TAG_MODIFY_CONFIRM_CONFLICT = new ErrorCode(30144, "数据已被自动流程更新，请刷新后重新确认或撤销：{}");

    // ==================== 存量对外码 ====================
    // 数值沿用改造前 Controller 里写死的 404，未并入本模块 30xxx 码段：本轮解冻的错误码只有「挖掘任务与标签合表」，
    // 这两条前端已在按 404 分支处理，改数值属于前端要发版的变更。收进本表只为消掉 Controller 里的裸数字（§9.3）。

    /** Clip 不存在（GET /clips/getOne/byNo） */
    ErrorCode CLIP_NOT_FOUND = new ErrorCode(404, "Clip不存在");

    /** 分享条件不存在（GET /conditions/share/{shareId}） */
    ErrorCode SHARE_CONDITION_NOT_FOUND = new ErrorCode(404, "分享条件不存在");

}

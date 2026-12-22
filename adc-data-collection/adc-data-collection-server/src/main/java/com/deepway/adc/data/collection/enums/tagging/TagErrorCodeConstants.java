package com.deepway.adc.data.collection.enums.tagging;

import com.deepway.adc.framework.common.exception.ErrorCode;

/**
 * adc-data-collection 打标（tagging）模块错误码清单，自有码段 31xxx。
 *
 * <p>一律 {@link ErrorCode} 实例，配合 {@code ServiceExceptionUtil.exception(...)} 抛出，
 * 由框架全局异常处理转成 HTTP 200 + CommonResult。msg 里的 {@code {}} 是占位符，按参数顺序替换。
 * 比较错误码用 {@code getCode().equals(...)}——ErrorCode 不是编译期常量，不能用 ==。</p>
 */
public interface TagErrorCodeConstants {

    // ==================== 计划 31100~31109 ====================
    ErrorCode TAG_PLAN_NOT_EXISTS = new ErrorCode(31100, "打标计划不存在");
    ErrorCode TAG_PLAN_CLOSED = new ErrorCode(31101, "打标计划已关闭，不能再建作业");
    ErrorCode TAG_PLAN_NO_TAG_SELECTED = new ErrorCode(31102, "未圈选任何标签值，不能生成计划");
    ErrorCode TAG_PLAN_VEHICLE_EMPTY = new ErrorCode(31103, "车辆白名单不能为空");
    ErrorCode TAG_PLAN_DATE_INVALID = new ErrorCode(31104, "日期范围非法，结束日期不能早于开始日期");
    ErrorCode TAG_PLAN_ITEM_NOT_EXISTS = new ErrorCode(31105, "计划标签明细不存在或不属于该计划");

    // ==================== 访问码 / 登录 31110~31119 ====================
    ErrorCode TAG_ACCESS_CODE_NOT_EXISTS = new ErrorCode(31110, "访问码不存在");
    ErrorCode TAG_ACCESS_CODE_INVALID = new ErrorCode(31111, "访问码无效");
    ErrorCode TAG_ACCESS_CODE_EXPIRED = new ErrorCode(31112, "访问码已过期");
    ErrorCode TAG_ACCESS_CODE_DISABLED = new ErrorCode(31113, "访问码已停用");
    ErrorCode TAG_ACCESS_CODE_LOGIN_LOCKED = new ErrorCode(31114, "登录失败次数过多，请 {} 分钟后重试");

    // ==================== 车辆 31120~31129 ====================
    ErrorCode TAG_VEHICLE_NOT_IN_SCOPE = new ErrorCode(31120, "车辆不在该计划白名单内");
    ErrorCode TAG_VEHICLE_NO_INVALID = new ErrorCode(31121, "车编号格式非法");

    // ==================== 作业 31130~31139 ====================
    ErrorCode TAG_TASK_NOT_EXISTS = new ErrorCode(31130, "打标作业不存在");
    ErrorCode TAG_TASK_OCCUPIED = new ErrorCode(31131, "该车该日作业已被 {} 占用，不能进入");
    ErrorCode TAG_TASK_NOT_RUNNING = new ErrorCode(31132, "作业非进行中，不能打点");

    // ==================== 打标台会话 31140~31149 ====================
    ErrorCode TAG_STATION_TOKEN_INVALID = new ErrorCode(31140, "打标台会话已失效，请重新登录");
    ErrorCode TAG_STATION_NO_TASK = new ErrorCode(31141, "当前会话尚未打开作业");

    // ==================== 记录 31150~31169 ====================
    ErrorCode TAG_RECORD_NOT_EXISTS = new ErrorCode(31150, "打标记录不存在");
    ErrorCode TAG_RECORD_ACT_INVALID = new ErrorCode(31151, "非法的记录操作类型：{}");
    ErrorCode TAG_RECORD_ACT_NOT_ALLOWED = new ErrorCode(31152, "记录当前状态不允许该操作");
    ErrorCode TAG_RECORD_BATCH_TOO_LARGE = new ErrorCode(31153, "单次批量操作不能超过 {} 条");
    ErrorCode TAG_RECORD_TIME_INVALID = new ErrorCode(31154, "记录起止时间非法，结束必须晚于开始且不超过 24 小时");
    ErrorCode TAG_RECORD_RUNNING_CONFLICT = new ErrorCode(31155, "该按钮已在打点中，不能重复开始");
    ErrorCode TAG_RECORD_NOT_RUNNING = new ErrorCode(31156, "该按钮没有进行中的打点");
    ErrorCode TAG_RECORD_IDEMPOTENT_HIT = new ErrorCode(31157, "重复提交，已忽略");

    // ==================== CLIP 31170~31189 ====================
    ErrorCode TAG_CLIP_NOT_EXISTS = new ErrorCode(31170, "CLIP 台账不存在");
    ErrorCode TAG_CLIP_PARSE_FAILED = new ErrorCode(31171, "CLIP 名解析失败：{}");
    ErrorCode TAG_CLIP_FIELD_MISMATCH = new ErrorCode(31172, "CLIP 结构化字段与名称解析不一致：{}");
    ErrorCode TAG_CLIP_REMATCH_BATCH_TOO_LARGE = new ErrorCode(31173, "单次重匹配不能超过 {} 条");
    ErrorCode TAG_CLIP_QUERY_COND_REQUIRED = new ErrorCode(31174, "CLIP 台账查询必须指定车编号或日期区间");
    ErrorCode TAG_CLIP_MATCH_FAILED = new ErrorCode(31175, "CLIP 匹配失败：{}");
    ErrorCode TAG_CLIP_BATCH_CONDITION_REQUIRED = new ErrorCode(31176, "必须指定至少一个 CLIP 查询条件");
    ErrorCode TAG_CLIP_BATCH_BUSY = new ErrorCode(31177, "已有 CLIP 批量匹配任务执行中，请稍后重试");
    ErrorCode TAG_CLIP_BATCH_NOT_EXISTS = new ErrorCode(31178, "CLIP 批量任务不存在或已过期");
    ErrorCode TAG_CLIP_BATCH_UNAVAILABLE = new ErrorCode(31179, "CLIP 批量任务暂不可用，请稍后重试");
    ErrorCode TAG_CLIP_MATCH_BUSY = new ErrorCode(31180, "CLIP 正在匹配，请稍后重试");
    ErrorCode TAG_CLIP_MATCH_INTERRUPTED = new ErrorCode(31181, "CLIP 匹配已中断");
    ErrorCode TAG_CLIP_MATCH_LOCK_UNAVAILABLE = new ErrorCode(31182, "CLIP 匹配锁服务暂不可用");

    // ==================== 跨服务 31190~31199 ====================
    ErrorCode TAG_RESULT_RPC_FAILED = new ErrorCode(31190, "写入标签结果失败：{}");
    ErrorCode TAG_TREE_RPC_FAILED = new ErrorCode(31191, "展开标签目录失败：{}");
}

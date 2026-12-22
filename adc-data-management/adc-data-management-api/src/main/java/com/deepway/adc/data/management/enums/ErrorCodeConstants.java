package com.deepway.adc.data.management.enums;

import com.deepway.adc.framework.common.exception.ErrorCode;

/**
 * 数据管理错误码
 */
public interface ErrorCodeConstants {

    ErrorCode BOS_EVENT_EMPTY = new ErrorCode(1_001_000_001, "BOS 事件列表不能为空");
    ErrorCode BOS_FILE_DOWNLOAD_FAILED = new ErrorCode(1_001_000_002, "BOS 文件下载失败");
    ErrorCode SLICE_METADATA_PARSE_FAILED = new ErrorCode(1_001_000_003, "切片元数据解析失败");
    ErrorCode SLICE_METADATA_INVALID = new ErrorCode(1_001_000_004, "切片元数据不完整");

    // ========== 数据集模块 1_001_001_000 ==========
    ErrorCode DATASET_NOT_EXISTS = new ErrorCode(1_001_001_000, "数据集不存在，id={}");
    ErrorCode DATASET_NO_EXISTS = new ErrorCode(1_001_001_001, "数据集编号已存在：{}");
    ErrorCode DATASET_NAME_EXISTS = new ErrorCode(1_001_001_002, "数据集名称已存在：{}");
    ErrorCode DATASET_SOURCE_REF_ID_REQUIRED = new ErrorCode(1_001_001_003, "MINING 来源必须指定 sourceRefId（挖掘任务ID）");
    ErrorCode DATASET_SOURCE_REF_ID_INVALID = new ErrorCode(1_001_001_004, "MINING 来源 sourceRefId 必须为数字型挖掘任务ID，实际：{}");
    ErrorCode DATASET_MINING_TASK_NOT_DISPATCHED = new ErrorCode(1_001_001_005, "挖掘任务尚未派发（PENDING），无法创建数据集");
    ErrorCode DATASET_MINING_ROUND_NOT_SUCCESS = new ErrorCode(1_001_001_006, "挖掘任务最新轮次状态为 {}，仅 SUCCESS 状态可创建数据集");
    ErrorCode DATASET_MINING_QUERY_FAILED = new ErrorCode(1_001_001_007, "查询挖掘任务最新轮次失败：{}");
    ErrorCode DATASET_ONLY_MINING_SUPPORT_SYNC = new ErrorCode(1_001_001_008, "仅 MINING 来源数据集支持同步操作");
    ErrorCode DATASET_MINING_ROUND_EMPTY = new ErrorCode(1_001_001_009, "MINING 数据集缺少 sourceRefId（挖掘任务ID），无法同步");
    ErrorCode DATASET_BUILDING_VERSION_EXISTS = new ErrorCode(1_001_001_010, "已有草稿（BUILDING）（versionId={}，versionNo={}），无法同步");
    ErrorCode DATASET_MINING_NO_NEW_DATA = new ErrorCode(1_001_001_011, "挖掘任务当前轮次仍为 {}，暂无新增数据");
    ErrorCode DATASET_MINING_TASK_NOT_DISPATCHED_SYNC = new ErrorCode(1_001_001_012, "挖掘任务尚未派发（PENDING），暂无数据可同步");
    ErrorCode DATASET_MINING_ROUND_STATUS_INVALID = new ErrorCode(1_001_001_013, "挖掘任务最新轮次状态为 {}，仅 SUCCESS 状态可同步");
    ErrorCode DATASET_IMPORT_PAGE_FAILED = new ErrorCode(1_001_001_014, "挖掘服务返回失败：{}");
    ErrorCode DATASET_ROUND_INVALID = new ErrorCode(1_001_001_015, "挖掘轮次号必须为数字，实际：{}");
    ErrorCode DATASET_MINING_TASK_DATASET_EXISTS = new ErrorCode(1_001_001_016, "挖掘任务已创建数据集（datasetNo={}），一个挖掘任务仅允许创建一个数据集");
    ErrorCode DATASET_MINING_TASK_DATASET_EXISTS_CONFLICT = new ErrorCode(1_001_001_019, "该挖掘任务已创建数据集，一个挖掘任务仅允许创建一个数据集");
    ErrorCode DATASET_CREATE_LOCK_FAILED = new ErrorCode(1_001_001_017, "该挖掘任务正在创建数据集，请稍后重试");
    ErrorCode DATASET_CREATE_LOCK_INTERRUPTED = new ErrorCode(1_001_001_018, "获取数据集创建锁被中断");
    ErrorCode DATASET_MINING_TASK_NOT_BOUND = new ErrorCode(1_001_001_020, "挖掘任务 {} 尚未创建数据集，无法查询版本");
    ErrorCode DATASET_READ_ONLY = new ErrorCode(1_001_001_021, "数据集已冻结或已归档，不允许{}");
    ErrorCode DATASET_ARCHIVE_HAS_ACTIVE_IMPORT = new ErrorCode(1_001_001_022, "数据集存在进行中的挖掘导入任务，请等待导入完成后再归档");
    ErrorCode DATASET_ARCHIVE_REQUIRES_LOCKED = new ErrorCode(1_001_001_023, "数据集需先冻结后才能归档");
    ErrorCode DATASET_FREEZE_HAS_ACTIVE_IMPORT = new ErrorCode(1_001_001_024, "数据集存在进行中的挖掘导入任务，请等待导入完成后再冻结");
    ErrorCode DATASET_FREEZE_STATUS_INVALID = new ErrorCode(1_001_001_025, "数据集当前状态不允许冻结，状态={}");
    ErrorCode DATASET_MINING_ROUND_ALREADY_IMPORTED = new ErrorCode(1_001_001_026,
            "挖掘任务第 {} 轮已导入完成，无需重复同步");
    ErrorCode DATASET_MINING_ROUND_IMPORTING = new ErrorCode(1_001_001_027,
            "挖掘任务第 {} 轮正在{}，请等待完成后再操作");
    ErrorCode DATASET_GT_TASK_TYPE_REQUIRED = new ErrorCode(1_001_001_028, "GT 数据集必须指定任务类型（taskType）");
    ErrorCode DATASET_GT_TASK_TYPE_EXISTS = new ErrorCode(1_001_001_029, "任务类型（taskType={}）已创建 GT 数据集（datasetNo={}），一个任务类型仅允许创建一个 GT 数据集");
    ErrorCode DATASET_NOT_GT = new ErrorCode(1_001_001_030, "数据集（datasetNo={}）不是 GT 数据集（usageType={}）");
    ErrorCode DATASET_TAG_STAT_CALL_FAILED = new ErrorCode(1_001_001_031, "标签统计接口调用失败：{}");
    ErrorCode DATASET_CREATE_INTERRUPTED = new ErrorCode(1_001_001_032, "数据集创建被中断");
    ErrorCode DATASET_FREEZE_HAS_BUILDING = new ErrorCode(1_001_001_033, "数据集存在草稿，请先发布该版本后再冻结");
    ErrorCode DATASET_LOCK_FAILED = new ErrorCode(1_001_001_034, "数据集正在被其他操作处理，请稍后重试");
    ErrorCode DATASET_LOCK_INTERRUPTED = new ErrorCode(1_001_001_035, "获取数据集操作锁被中断");
    ErrorCode DATASET_PUBLISH_USE_TYPE_REQUIRED = new ErrorCode(1_001_001_036, "仿真数据集选择发布时必须指定版本使用类型（SIMULATION/REPLAY）");
    ErrorCode DATASET_CREATE_PUBLISH_FAILED = new ErrorCode(1_001_001_037, "数据集已创建成功但自动发布失败（versionNo={}），请手动重试发布：{}");
    ErrorCode DATASET_SYNC_BLOCKED_BY_PUBLISH = new ErrorCode(1_001_001_038, "数据集创建时选择发布，当前版本发布完成前不允许同步新轮次（versionNo={}）");
    ErrorCode DATASET_JOIN_BLOCKED_BY_PUBLISH = new ErrorCode(1_001_001_039, "该版本正在导入自动发布轮次，发布完成前不允许手动加入条目（versionNo={}）");
    ErrorCode DATASET_DELETE_ONLY_ANNOTATION = new ErrorCode(1_001_001_040, "仅送标数据集支持删除（usageType={}）");

    // ========== 数据集版本模块 1_001_002_000 ==========
    ErrorCode VERSION_NOT_EXISTS = new ErrorCode(1_001_002_000, "版本不存在，id={}");
    ErrorCode VERSION_STATUS_NOT_BUILDING = new ErrorCode(1_001_002_001, "仅草稿（BUILDING）状态版本可执行此操作，当前状态={}");
    ErrorCode VERSION_CREATE_LOCK_FAILED = new ErrorCode(1_001_002_002, "其他用户正在为该数据集创建版本，请稍后重试");
    ErrorCode VERSION_LOCK_INTERRUPTED = new ErrorCode(1_001_002_003, "获取版本创建锁被中断");
    ErrorCode VERSION_FREEZE_LOCK_FAILED = new ErrorCode(1_001_002_004, "其他用户正在操作该数据集版本，请稍后重试");
    ErrorCode VERSION_FREEZE_LOCK_INTERRUPTED = new ErrorCode(1_001_002_005, "获取版本冻结锁被中断");
    ErrorCode VERSION_STATUS_CHANGED = new ErrorCode(1_001_002_006, "版本状态已变更（可能已被其他操作发布），请刷新后重试");
    ErrorCode VERSION_NO_ITEMS = new ErrorCode(1_001_002_007, "版本下没有任何条目，无法冻结");
    ErrorCode VERSION_COMPARE_DIFF_DATASET = new ErrorCode(1_001_002_008, "两个版本不属于同一数据集，无法对比");
    ErrorCode VERSION_COMPARE_ID_REQUIRED = new ErrorCode(1_001_002_009, "两个版本 ID 不能为空");
    ErrorCode VERSION_IMPORT_ACTIVE = new ErrorCode(1_001_002_010, "挖掘数据{}，请等待完成后再发布");
    ErrorCode ITEM_REMOVE_IMPORT_ACTIVE = new ErrorCode(1_001_002_011, "挖掘数据{}，请等待导入完成后再移除条目");
    ErrorCode VERSION_DEPRECATE_IMPORT_ACTIVE = new ErrorCode(1_001_002_012, "挖掘数据{}，请等待导入完成后再废弃版本");
    ErrorCode VERSION_CREATE_BUILDING_EXISTS = new ErrorCode(1_001_002_013,
            "已存在草稿（versionNo={}），请先发布或废弃该版本后再新建版本");
    ErrorCode VERSION_NO_NOT_EXISTS = new ErrorCode(1_001_002_014, "数据集版本不存在，datasetNo={}，versionNo={}");
    ErrorCode VERSION_DEPRECATE_STATUS_INVALID = new ErrorCode(1_001_002_015, "仅已发布（RELEASED）版本可废弃，当前状态={}");
    ErrorCode VERSION_PREHEAT_STATUS_NOT_TRIGGERABLE = new ErrorCode(1_001_002_016,
            "仅预热失败或已取消的版本可重新触发预热，当前预热状态={}");
    ErrorCode VERSION_PREHEAT_NOT_SIMULATION = new ErrorCode(1_001_002_017, "仅仿真数据集支持预热，当前数据集类型={}");
    ErrorCode VERSION_PREHEAT_TRIGGER_FAILED = new ErrorCode(1_001_002_018, "触发预热失败：{}");
    ErrorCode VERSION_USE_TYPE_INVALID = new ErrorCode(1_001_002_019, "版本使用类型非法：{}");

    // ========== Clip 模块 1_001_003_000 ==========
    ErrorCode CLIP_NOT_EXISTS = new ErrorCode(1_001_003_000, "Clip 不存在，clipNo={}");
    ErrorCode CLIP_LABEL_STATUS_INVALID = new ErrorCode(1_001_003_001, "labelStatus 非法：{}，仅支持 1=标注中、2=已验收");
    ErrorCode CLIP_LABEL_GT_REQUIRED = new ErrorCode(1_001_003_002, "labelStatus=2（已验收）时 gtVersion 与 gtPath 不能为空");
    ErrorCode CLIP_LABEL_CALLBACK_LOCK_FAILED = new ErrorCode(1_001_003_003, "该 Clip 正在回传标注状态，请稍后重试");
    ErrorCode CLIP_GT_COPY_FAILED = new ErrorCode(1_001_003_004, "GT 产物处理失败：{}");
    ErrorCode CLIP_GT_TASK_TYPE_INVALID = new ErrorCode(1_001_003_005, "taskType 非法：{}，仅支持合法配置的标注任务类型");

    // ========== 数据集跨云同步模块 1_001_005_000 ==========
    ErrorCode SYNC_TARGET_INVALID = new ErrorCode(1_001_005_000, "同步目标已失效，请刷新页面后重新选择");
    ErrorCode SYNC_VERSION_NOT_RELEASED = new ErrorCode(1_001_005_001, "仅已发布（RELEASED）版本可同步，当前状态={}");
    ErrorCode SYNC_TASK_ACTIVE_EXISTS = new ErrorCode(1_001_005_002, "该版本已有同步任务进行中");
    ErrorCode SYNC_TARGET_BUSY = new ErrorCode(1_001_005_003, "所选目标正在同步其他版本，请在完成后提交");
    ErrorCode SYNC_TASK_NOT_EXISTS = new ErrorCode(1_001_005_004, "同步任务不存在，id={}");
    ErrorCode SYNC_TASK_STATUS_INVALID = new ErrorCode(1_001_005_005, "任务当前状态不允许此操作，状态={}");
    ErrorCode SYNC_VERSION_CHANGED = new ErrorCode(1_001_005_006, "版本已不是已发布状态，当前状态={}");
    ErrorCode SYNC_PIPELINE_NOT_CONFIGURED = new ErrorCode(1_001_005_007, "同步流水线未配置（datasetSyncPipelineId），请联系管理员");
    ErrorCode SYNC_TARGET_NOT_CONFIGURED = new ErrorCode(1_001_005_008, "同步目标暂不可用，请联系管理员检查同步目标配置");
    ErrorCode SYNC_MANIFEST_READ_FAILED = new ErrorCode(1_001_005_009, "版本 manifest.json 读取失败：{}");
    ErrorCode SYNC_CLIPS_BATCH_TOO_LARGE = new ErrorCode(1_001_005_010, "clips 判定清单超过单批上限 5000，实际：{}");
    ErrorCode SYNC_REPLICA_AVAILABLE = new ErrorCode(1_001_005_011, "该版本在目标区域已同步完成（副本可用），无需重复同步");
    ErrorCode SYNC_TASK_TERMINAL_EXISTS = new ErrorCode(1_001_005_012,
            "该版本在该目标已有同步任务（任务号={}），请使用重试，不允许重复创建");

}

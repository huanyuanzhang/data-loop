"""定位格式转换组件 - localization 非 json 时从 raw_data_addr 解析生成

支持 db3 和 ebag 两种原始数据格式:

    - db3: 通过 rosbags 库 CDR 反序列化 /localization/output
    - ebag: 通过 EBagReader + protobuf 反序列化 /localization/output

gt_web_8769 只消费 localization/*.json (文件名纳秒时间戳), 字段布局与
test_lidar_merge_v2/core.py extract_localization (Pipeline A) 保持一致:

    - local_localize_result.position / rotation / euler_ypr:
        LocalizeOutput 完整解析时写入 (下游 bev_mapping.py 必读)
    - global_localize_result.global_level.{latitude, longitude, altitude}:
        gt_web_8769 script/geo.py 消费 (GPS 轨迹 + 城市推断)
    - common_header.timestamp_sec: 时间戳 (秒)

clip 解压后若 localization/ 下不是 json, 则下载 raw_data_addr 的
 db3/ebag, 解析 /localization/output 生成符合格式的 json (csv 不做转换)

    - 幂等: localization/ 已有 *.json 时跳过
    - 失败不阻断流程 (仅告警, gt_web_8769 地理抽取自动跳过)
"""

import json
import logging
import sqlite3
from pathlib import Path

from gt_push_prehandle.common.ebag_reader import EBagReader
from gt_push_prehandle.common.ebag_parser import extract_descriptors, build_fds_data, build_msgclass

from gt_push_prehandle.common.clip_layout import resolve_data_root
from gt_push_prehandle.common.bos_utils import download_bos_dir, download_bos_file

# 精简消息定义 (gt_push_prehandle/common/msg_defs.py), 共 21 个:
#   - localization_msgs/msg/* (15 个) - /localization/output (LocalizeOutput 及其依赖)
#   - canbus_sensor_msgs/msg/SensorIns (1 个) - /data_interface/sensor/ins_data
#   - common_msgs/msg/Header/Vector3D/Quaternion/StatusPb (4 个, 传递依赖)
#   - std_msgs/msg/Header (1 个, 6 字段扩展版, 与录制数据字节布局一致)
# 公共模块, 供所有子项目复用
from gt_push_prehandle.common.msg_defs import MSG_DEFS

logger = logging.getLogger(__name__)

LOCALIZATION_OUTPUT_TOPIC = "/localization/output"
LOCALIZE_OUTPUT_MSG_KEY = "LocalizeOutput"


# ============================================================
# 消息定义加载策略
# ============================================================

# db3 message_definitions 表中的 LocalizeOutput 定义 (1-header) 与实际
# 录制数据 (2-header) 不匹配, 不能依赖 db3 内定义。
# 注册策略: 优先从 interface_v1.7.3 加载真实 .msg 文件, 回退硬编码定义。
#
# 消息定义来源 (gt_push_prehandle/common/msg_defs.py):
#   - 15 个 localization_msgs (从 interface_v1.7.3 复制, 与权威 .msg 字节级一致)
#   - 1 个 canbus_sensor_msgs/SensorIns (从 interface_v1.7.3 复制)
#   - 4 个 common_msgs (Header/Vector3D/Quaternion/StatusPb, 传递依赖)
#   - 1 个 std_msgs/Header (自定义 6 字段扩展版, 与录制数据字节布局一致)
# 总计 21 个, 导入见文件顶部 from gt_push_prehandle.common.msg_defs import MSG_DEFS
#
# 加载策略 (在 _setup_loc_typestore 中实现):
# 1. 从 MSG_DEFS 加载全部 21 个
# 2. 如果 interface_v1.7.3 目录可用, 重写加载 common_msgs + localization_msgs (优先源)
# 3. 注册失败仅告警, 不阻断流程

# 自定义 std_msgs/msg/Header (6 字段扩展版, 与录制数据字节布局一致)
_CUSTOM_STD_HEADER = """builtin_interfaces/Time stamp
string frame_id
string source_type
uint64 timestamp_p
uint64 timestamp_s
uint64 seq"""


def _find_interface_msg_dir():
    """查找 interface_v1.7.3 消息定义目录 (权威 LocalizeOutput 定义来源)。"""
    here = Path(__file__).resolve()
    candidates = []
    # 检查多个父目录 (兼容不同项目布局)
    for i in range(1, 5):
        if i < len(here.parents):
            candidates.append(here.parents[i])
    # 也检查当前工作目录
    cwd = Path.cwd()
    candidates.append(cwd)
    candidates.append(cwd.parent)
    candidates.append(cwd.parent.parent)
    # 硬编码常见路径
    candidates.append(Path("/Users/deepway/PyWorkspace"))
    candidates.append(Path("/Users/deepway/PyWorkspace/gt_push_prehandle"))

    for parent in candidates:
        d = parent / "interface_v1.7.3"
        if d.is_dir():
            logger.info("[loc] _find_interface_msg_dir 找到: %s", d)
            return d
    logger.warning("[loc] _find_interface_msg_dir 未找到 interface_v1.7.3, "
                   "已检查 %d 个父目录", len(candidates))
    return None


def _setup_loc_typestore(log):
    """初始化 typestore 并注册消息定义。

    加载策略 (精简到 21 个消息定义):
    1. 从 MSG_DEFS (gt_push_prehandle/common/msg_defs.py) 加载全部 21 个
    2. 如果 interface_v1.7.3 可用, 重写加载 localization_msgs / common_msgs 以保证最新定义优先
    3. 兑底使用 MSG_DEFS 中的硬编码

    :return: typestore; rosbags 缺失或注册失败返回 None
    """
    try:
        from rosbags.typesys import Stores, get_typestore, get_types_from_msg
    except ImportError:
        logger.warning("rosbags 未安装, 无法解析 LocalizeOutput "
                       "(pip install rosbags)")
        return None

    typestore = get_typestore(Stores.EMPTY)

    # ---- 第 1 步: builtin_interfaces/msg/Time 已在 Stores.EMPTY 中, 不需手动注册 ----

    # ---- 第 2 步: 注册自定义 std_msgs/Header (6 字段扩展版, 覆盖 MSG_DEFS 中的标准版) ----
    try:
        typestore.register(get_types_from_msg(
            _CUSTOM_STD_HEADER, "std_msgs/msg/Header"))
    except Exception as e:
        logger.warning("自定义 std_msgs/Header 注册失败: %s", e)

    # ---- 第 3 步: 从 MSG_DEFS 逐个注册所有消息 (含 common_msgs / localization_msgs) ----
    log("[loc] 从 MSG_DEFS 注册 %d 个消息定义" % len(MSG_DEFS))
    registered_count = 0
    failed_count = 0
    # 按包名排序, 保证依赖顺序 (std_msgs/sensor_msgs 先, 其他后)
    for msg_type in sorted(MSG_DEFS.keys()):
        if msg_type == "std_msgs/msg/Header":
            # 上面已注册自定义版, 跳过标准版
            continue
        if _register_msg_safe(typestore, msg_type, MSG_DEFS[msg_type], log, verbose=False):
            registered_count += 1
        else:
            failed_count += 1
    log("[loc] MSG_DEFS 注册完成: 成功 %d / 失败 %d"
        % (registered_count, failed_count))

    # ---- 第 4 步: 如果 interface_v1.7.3 可用, 重写加载 localization_msgs (优先源) ----
    msg_dir = _find_interface_msg_dir()
    if msg_dir is not None:
        localize_ok = False
        for pkg in ("common_msgs", "localization_msgs"):
            pkg_dir = msg_dir / pkg / "share" / pkg / "msg"
            if not pkg_dir.is_dir():
                continue
            for msg_file in sorted(pkg_dir.glob("*.msg")):
                msg_type = "%s/msg/%s" % (pkg, msg_file.stem)
                if _register_msg_safe(typestore, msg_type, msg_file.read_text(),
                                      log, verbose=False):
                    if msg_type == "localization_msgs/msg/LocalizeOutput":
                        localize_ok = True
        if localize_ok:
            log("[loc] 已从 %s 重写加载 %d 个消息" % (msg_dir, 0))

    return typestore


def _register_msg_safe(typestore, msg_type: str, msg_def: str,
                       log=None, verbose: bool = True) -> bool:
    """安全注册消息定义, 异常时仅警告, 不阻断。

    :return: True 成功, False 失败
    """
    try:
        from rosbags.typesys import get_types_from_msg
        typestore.register(get_types_from_msg(msg_def, msg_type))
        return True
    except Exception as e:
        if verbose and log is not None:
            log("[loc] 消息注册失败 %s: %s" % (msg_type, e))
        return False


# ============================================================
# db3 topic 查找与消息解析
# ============================================================

def _find_topic(db3_path: str, exact_name: str, msg_key: str):
    """按 topic 名精确匹配, 兜底按消息类型关键字匹配。

    :return: (topic_id, topic_name, msg_type) 或 None
    """
    conn = sqlite3.connect(db3_path)
    try:
        rows = conn.execute("SELECT id, name, type FROM topics").fetchall()
    finally:
        conn.close()
    for tid, name, msg_type in rows:
        if name == exact_name:
            return tid, name, msg_type
    for tid, name, msg_type in rows:
        if msg_key in (msg_type or ""):
            return tid, name, msg_type
    return None


def _fetch_messages(db3_path: str, topic_id: int) -> list:
    conn = sqlite3.connect(db3_path)
    try:
        return conn.execute(
            "SELECT timestamp, data FROM messages "
            "WHERE topic_id = ? ORDER BY timestamp ASC",
            (topic_id,),
        ).fetchall()
    finally:
        conn.close()


def _first_attr_path(obj, paths, default=None):
    """按路径列表尝试获取嵌套属性。"""
    for path in paths:
        cur = obj
        for name in path:
            if cur is None or not hasattr(cur, name):
                cur = None
                break
            cur = getattr(cur, name)
        if cur is not None:
            return cur
    return default


def _write_loc_json(loc_dir: Path, ts_ns: int, msg) -> bool:
    """写出完整 LocalizeOutput 结构定位 json (文件名用 common_header.timestamp_sec)。

    支持两种输入:
    - CDR 消息对象 (db3, rosbags 反序列化): 通过 __slots__ 递归转 dict
    - dict (ebag, protobuf 反序列化): 直接使用

    输出结构与原始 LocalizeOutput 消息一致:
    - header: {timestamp_p, seq}
    - common_header: {timestamp_sec, module_name, common_frame_id}
    - global_localize_result: {global_level.{lon,lat,alt,...}, road_level, lane_level, lane_in_level}
    - local_localize_result: {position, rotation, euler_ypr, velocity, ...}
    - global_to_local: {rotation, translation}
    """
    def _msg_to_dict(obj, depth=0):
        """递归将 CDR 消息转为 dict, 保留所有字段。

        支持两种类型:
        - @dataclass (rosbags 反序列化): 字段在 dataclasses.fields()
        - __slots__ 类型 (旧版本 rosbags): 字段在 __slots__
        """
        import dataclasses
        if obj is None:
            return None
        if depth > 5:
            return str(obj)

        def _is_msg_like(val):
            """判断值是否像 ROS 消息对象 (嵌套对象)"""
            if isinstance(val, (str, bytes, int, float, bool)):
                return False
            return dataclasses.is_dataclass(val) or hasattr(val, '__slots__')

        def _convert_val(val, depth):
            """处理单个字段值"""
            if val is None:
                return None
            if _is_msg_like(val):
                return _msg_to_dict(val, depth + 1)
            if isinstance(val, (int, float, str, bool)):
                return val
            if hasattr(val, '__iter__') and not isinstance(val, (str, bytes)):
                try:
                    return list(val)
                except Exception:
                    return str(val)
            return val

        result = {}

        # 1. 优先: @dataclass (rosbags 反序列化后的对象)
        if dataclasses.is_dataclass(obj) and not isinstance(obj, type):
            for field in dataclasses.fields(obj):
                # 跳过 ClassVar (常量) 和私有字段
                if field.name.startswith('_') or field.name == '__msgtype__':
                    continue
                # ClassVar 类型检查 (跳过常量字段如 AHRS_NOT_READY_FOR_INIT)
                if 'ClassVar' in str(field.type):
                    continue
                try:
                    val = getattr(obj, field.name)
                except AttributeError:
                    continue
                if val is None:
                    continue
                result[field.name] = _convert_val(val, depth)
            return result

        # 2. 回退: __slots__ (旧版本 rosbags)
        for field in getattr(obj, '__slots__', []):
            if field.startswith('_'):
                continue
            try:
                val = getattr(obj, field)
            except AttributeError:
                continue
            if val is None:
                continue
            result[field] = _convert_val(val, depth)
        return result

    # 支持 dict (ebag) 和消息对象 (db3)
    if isinstance(msg, dict):
        data = msg
    else:
        data = _msg_to_dict(msg)
    if not data:
        # 诊断: 空数据, 可能是 __slots__ 缺失或全部为 None
        import dataclasses
        is_dc = dataclasses.is_dataclass(msg)
        slots = getattr(msg, '__slots__', None)
        logger.warning("[loc] _msg_to_dict 返回空 dict, msg 类型=%s, is_dataclass=%s, __slots__=%s"
                       % (type(msg).__name__, is_dc, slots))
        return False
    out = loc_dir / f"{ts_ns}.json"
    with open(out, "w", encoding="utf-8") as f:
        json.dump(data, f, indent=2, default=str)
    return True


def _parse_localization_output(db3_path: str, loc_dir: Path,
                               typestore, log) -> int:
    """解析 /localization/output → localization/{header.timestamp_p}.json。

    文件名使用 header.timestamp_p (纳秒时间戳), 输出完整 LocalizeOutput 结构。
    返回写入条数。
    """
    topic_info = _find_topic(db3_path, LOCALIZATION_OUTPUT_TOPIC,
                             LOCALIZE_OUTPUT_MSG_KEY)
    if topic_info is None:
        return 0
    tid, topic_name, msg_type = topic_info
    log("[loc] db3 %s topic: %s (%s)"
        % (Path(db3_path).name, topic_name, msg_type))

    messages = _fetch_messages(db3_path, tid)
    log("[loc] db3 找到 %d 条 %s 原始消息" % (len(messages), topic_name))
    count, errors, first_error = 0, 0, None
    error_types = {}  # 按错误类型聚合
    skipped_invalid_loc = 0  # 经纬度无效被过滤的条数
    for ts, data in messages:
        try:
            msg = typestore.deserialize_cdr(data, msg_type)
            # 验证经纬度有效性
            lon = _first_attr_path(msg, [
                ("global_localize_result", "global_level", "longitude"),
                ("global_localize_result", "longitude"),
            ])
            lat = _first_attr_path(msg, [
                ("global_localize_result", "global_level", "latitude"),
                ("global_localize_result", "latitude"),
            ])
            if lon is None or lat is None or abs(lat) < 1e-6 or abs(lon) < 1e-6:
                skipped_invalid_loc += 1
                continue
            # 文件名: common_header.timestamp_sec * 1e9
            ts_sec = _first_attr_path(msg, [
                ("common_header", "timestamp_sec"),
            ], default=0)
            ts_ns = int(ts_sec * 1e9) if ts_sec and ts_sec > 0 else int(ts)
            # 写出完整结构
            if _write_loc_json(loc_dir, ts_ns, msg):
                count += 1
        except Exception as e:
            errors += 1
            err_short = str(e)[:200]
            error_types[err_short] = error_types.get(err_short, 0) + 1
            if first_error is None:
                first_error = err_short
    if errors:
        log("[loc] LocalizeOutput 反序列化失败 %d 条" % errors)
        for err_msg, err_cnt in list(error_types.items())[:5]:
            log("[loc]   错误类型(%d 条): %s" % (err_cnt, err_msg))
    if skipped_invalid_loc:
        log("[loc] 经纬度无效过滤: %d 条" % skipped_invalid_loc)
    log("[loc] db3 解析结果: 成功 %d / 失败 %d / 经纬度无效 %d / 总 %d"
        % (count, errors, skipped_invalid_loc, len(messages)))
    return count


# ============================================================
# ebag 解析
# ============================================================

def _protobuf_to_dict(msg, depth=0) -> dict:
    """递归将 protobuf 消息转为 dict, 保留所有字段

    使用 protobuf 官方的 MessageToDict 转换, 兼容所有版本 (包括 7.x 的 upb 后端).
    官方 API 内部处理所有 FieldDescriptor 版本差异.
    """
    if msg is None:
        return None
    try:
        from google.protobuf.json_format import MessageToDict
        # protobuf 7.x: 参数名为 always_print_fields_with_no_presence
        # protobuf 5.x/6.x: 参数名为 always_print_fields_with_no_presence
        # protobuf 3.x/4.x: 参数名为 including_default_value_fields
        # 使用 inspect 动态检测可用的参数名
        import inspect
        sig = inspect.signature(MessageToDict)
        params = sig.parameters
        kwargs = {"preserving_proto_field_name": True}
        if "always_print_fields_with_no_presence" in params:
            kwargs["always_print_fields_with_no_presence"] = True
        elif "including_default_value_fields" in params:
            kwargs["including_default_value_fields"] = True
        return MessageToDict(msg, **kwargs)
    except ImportError:
        # 降级方案: 手动转换 (兼容旧版本)
        if depth > 5:
            return str(msg)
        result = {}
        for field in msg.DESCRIPTOR.fields:
            try:
                val = getattr(msg, field.name)
            except Exception:
                continue
            if val is None:
                continue
            # 通过值类型判断是否为 repeated/message
            if hasattr(val, '__iter__') and not isinstance(val, (str, bytes)):
                try:
                    result[field.name] = [_protobuf_to_dict(v, depth + 1) if hasattr(v, 'DESCRIPTOR') else v
                                          for v in val]
                except Exception:
                    result[field.name] = [str(v) for v in val]
            elif hasattr(val, 'DESCRIPTOR'):
                result[field.name] = _protobuf_to_dict(val, depth + 1)
            else:
                result[field.name] = val
        return result


def _parse_localization_from_ebag(ebag_path: str, loc_dir: Path, log) -> int:
    """从 ebag 解析 /localization/output → localization/{ts}.json。

    使用 EBagReader + protobuf 反序列化。
    文件名使用 common_header.timestamp_sec * 1e9。
    返回写入条数。
    """
    bag = EBagReader()
    if not bag.open(ebag_path, quick=True):
        log("[loc] 无法打开 ebag: %s" % ebag_path)
        return 0

    try:
        conns = bag.get_connections()
        # 查找 /localization/output topic
        target_conn = None
        for conn_id, conn in conns.items():
            if conn.topic == "/localization/output":
                target_conn = conn
                break
        # 兑底: 按消息类型关键字匹配
        if target_conn is None:
            for conn_id, conn in conns.items():
                if "LocalizeOutput" in conn.datatype or "localize" in conn.topic.lower():
                    target_conn = conn
                    break
        if target_conn is None:
            log("[loc] ebag 中未找到 /localization/output topic")
            return 0

        log("[loc] ebag %s topic: %s (%s)"
            % (Path(ebag_path).name, target_conn.topic, target_conn.datatype))

        # 构建 protobuf 消息类
        try:
            fdps = extract_descriptors(target_conn.msg_def)
            fds_data = build_fds_data(fdps)
            lookup_name = ""
            for fdp in fdps:
                for mt in fdp.message_type:
                    lookup_name = fdp.package + "." + mt.name
            msg_class = build_msgclass(fds_data, lookup_name)
        except Exception as e:
            log("[loc] 构建消息类失败: %s" % e)
            return 0

        # 遍历消息
        count, errors, first_error = 0, 0, None
        for topic, time, raw_bytes in bag.read_messages_sequential(
                topics={target_conn.topic}):
            try:
                msg = msg_class()
                msg.ParseFromString(raw_bytes)

                # 验证经纬度有效性
                lon = None
                lat = None
                if hasattr(msg, 'global_localize_result'):
                    glr = msg.global_localize_result
                    if hasattr(glr, 'global_level'):
                        gl = glr.global_level
                        lon = getattr(gl, 'longitude', None)
                        lat = getattr(gl, 'latitude', None)
                if lon is None or lat is None or abs(lat) < 1e-6 or abs(lon) < 1e-6:
                    continue

                # 文件名: common_header.timestamp_sec * 1e9
                ts_ns = 0
                if hasattr(msg, 'common_header'):
                    ts_sec = getattr(msg.common_header, 'timestamp_sec', 0)
                    if ts_sec and ts_sec > 0:
                        ts_ns = int(ts_sec * 1e9)
                if ts_ns == 0:
                    ts_ns = time.to_nsec()

                # 转为 dict 并写出
                data = _protobuf_to_dict(msg)
                if _write_loc_json(loc_dir, ts_ns, data):
                    count += 1
            except Exception as e:
                errors += 1
                if first_error is None:
                    first_error = str(e)

        if errors:
            log("[loc] ebag LocalizeOutput 反序列化失败 %d 条 (首个: %s)"
                % (errors, first_error))
        return count
    finally:
        bag.close()


# ============================================================
# 主入口
# ============================================================

def _download_raw_data(row: dict, work_dir: str,
                       ak: str, sk: str, endpoint: str, log) -> tuple:
    """下载 raw_data_addr 指向的 db3 或 ebag。

    :return: (db3_list, ebag_list)
    """
    raw_addr = (row.get("raw_data_addr") or "").strip()
    clip_name = row.get("clip_name", "clip")
    cache_dir = Path(work_dir) / "_raw_cache" / clip_name
    cache_dir.mkdir(parents=True, exist_ok=True)

    db3s = []
    ebags = []

    # 单文件场景
    if raw_addr.endswith(".db3"):
        local_db3 = cache_dir / Path(raw_addr).name
        download_bos_file(ak, sk, endpoint, raw_addr, str(local_db3))
        if local_db3.is_file():
            db3s.append(local_db3)
        return db3s, ebags
    if raw_addr.endswith(".ebag"):
        local_ebag = cache_dir / Path(raw_addr).name
        download_bos_file(ak, sk, endpoint, raw_addr, str(local_ebag))
        if local_ebag.is_file():
            ebags.append(local_ebag)
        return db3s, ebags

    # 目录场景
    log("[loc] 下载 raw_data_addr: %s" % raw_addr)
    files = download_bos_dir(ak, sk, endpoint, raw_addr, str(cache_dir))
    if not files:
        return db3s, ebags
    db3s = sorted(cache_dir.rglob("*.db3"))
    ebags = sorted(cache_dir.rglob("*.ebag"))
    log("[loc] raw 数据下载完成: %d 个文件, 其中 %d 个 db3, %d 个 ebag"
        % (len(files), len(db3s), len(ebags)))
    return db3s, ebags


def ensure_localization_json(clip_dir: str, row: dict, work_dir: str,
                             ak: str, sk: str, endpoint: str,
                             tag: str = "") -> tuple:
    """确保 localization/ 下为 gt_web_8769 格式的定位 json。

    优先级逻辑:
    1. raw_data_addr 非空 → 下载原始数据 (db3/ebag) 重新解析 (始终覆盖)
    2. raw_data_addr 为空 → 使用 localization/ 下现有文件:
       - JSON → 直接使用, 不转换
       - 仅 CSV / 无文件 → 报错 (CSV 不做转换)

    :return: (生成的 json 条数, error)
    """
    def log(msg):
        logger.info("[%s] %s", tag, msg)

    data_root = resolve_data_root(clip_dir)
    loc_dir = data_root / "localization"
    raw_addr = (row.get("raw_data_addr") or "").strip()

    # ━━ 优先级 1: raw_data_addr 非空, 下载原始数据重新解析 ━━
    if raw_addr:
        log("raw_data_addr 非空, 下载原始数据重新解析: %s" % raw_addr)
        print(f"[{tag}] [loc] raw_data_addr 非空, 下载原始数据重新解析")

        # 先清除 localization/ 下所有旧文件, 再下载解析
        if loc_dir.is_dir():
            removed = 0
            for p in loc_dir.iterdir():
                if p.is_file():
                    try:
                        p.unlink()
                        removed += 1
                    except OSError:
                        pass
            if removed:
                log("已清除 localization/ 下 %d 个旧文件" % removed)

        db3s, ebags = _download_raw_data(row, work_dir, ak, sk, endpoint, log)
        if not db3s and not ebags:
            err_msg = f"raw_data_addr 下载无 db3/ebag 文件: {raw_addr}"
            print(f"[{tag}] [loc] 错误: {err_msg}")
            return 0, err_msg

        loc_dir.mkdir(parents=True, exist_ok=True)

        total = 0
        # 解析 db3
        if db3s:
            typestore = _setup_loc_typestore(log)
            if typestore is None:
                log("rosbags 不可用, 跳过 db3 解析")
                print(f"[{tag}] [loc] 警告: rosbags 不可用, 跳过 db3 解析")
            else:
                for db3 in db3s:
                    total += _parse_localization_output(str(db3), loc_dir, typestore, log)
        # 解析 ebag
        for ebag in ebags:
            total += _parse_localization_from_ebag(str(ebag), loc_dir, log)

        if total == 0:
            err_msg = "db3/ebag 中未解析出任何 /localization/output 消息"
            print(f"[{tag}] [loc] 错误: {err_msg} (db3={len(db3s)}, ebag={len(ebags)})")
            return 0, err_msg

        log("定位 json 生成完成: %d 条 -> %s" % (total, loc_dir))
        print(f"[{tag}] [loc] 定位 json 生成完成: {total} 条")
        return total, None

    # ━━ 优先级 2: raw_data_addr 为空, 使用现有文件 ━━
    if not loc_dir.is_dir():
        print(f"[{tag}] [loc] localization/ 目录不存在且 raw_data_addr 为空")
        return 0, "localization/ 目录不存在且 raw_data_addr 为空"

    existing_json = sorted(loc_dir.glob("*.json"))
    if existing_json:
        log("localization/ 已有 %d 个 json, 直接使用" % len(existing_json))
        print(f"[{tag}] [loc] localization/ 已有 {len(existing_json)} 个 json, 直接使用")
        return len(existing_json), None

    # 检查 csv 文件: 不做转换, 直接报错提示 (提供明确失败原因)
    existing_csv = sorted(loc_dir.glob("*.csv"))
    if existing_csv:
        msg = (f"localization/ 只有 {len(existing_csv)} 个 csv, 无 json "
               f"(csv 不做转换), 且 raw_data_addr 为空")
        print(f"[{tag}] [loc] {msg}")
        return 0, msg

    print(f"[{tag}] [loc] localization/ 下无 json, 且 raw_data_addr 为空")
    return 0, "localization/ 下无 json 文件, 且 raw_data_addr 为空"


# ============================================================
# 时间戳对齐 + 删除未匹配
# ============================================================

def _parse_ns_from_filename(name: str):
    """从文件名解析纳秒时间戳, 支持多种格式:

    - 1785393331025048703.json                (纯纳秒时间戳)
    - 000001_1783669571951893000.json         (frame_index + 纳秒)
    - 1783669571.957329000.json               (sec.frac)
    """
    import os
    stem, _ext = os.path.splitext(name)
    if not stem:
        return None
    # 纯数字: 纳秒时间戳 (或 ≤13 位毫秒)
    if stem.isdigit():
        val = int(stem)
        if len(stem) <= 13:
            return val * 1_000_000
        return val
    # 含下划线: 从右往左找 ≥13 位纯数字段 (纳秒时间戳)
    if "_" in stem:
        for p in reversed(stem.split("_")):
            if p.isdigit() and len(p) >= 13:
                return int(p)
    # 小数点格式: sec.frac → 纳秒
    if "." in stem:
        try:
            return int(float(stem) * 1e9)
        except (ValueError, OverflowError):
            pass
    return None


def align_localization_to_frames(clip_dir: str, tag: str = "",
                                  delta_ms: int = 20) -> tuple:
    """将 localization/ 下的 JSON 按 frames/ 时间戳对齐, 删除未匹配的 JSON。

    匹配策略: 一帧只匹配一个定位, 取离帧时间戳最近的那个 localization,
    保证不能重复匹配 (一个 localization 只能被一个 frame 占用)。

    流程:
    1. 读取 frames/*.json 的所有时间戳 (文件名即时间戳)
    2. 读取 localization/*.json 的所有时间戳
    3. 按帧顺序依次为每个 frame 找最近的 localization (贪心)
       - 若距离 > delta_ms 则该帧不绑定任何定位
       - 已被其他帧匹配的 localization 不再重复匹配
    4. 删除未被任何帧匹配的 localization JSON

    :param clip_dir: clip 本地目录
    :param tag: 日志标签
    :param delta_ms: 时间差阈值 (毫秒), 超过则不匹配
    :return: (matched_count, deleted_count, error)
    """
    def log(msg):
        logger.info("[%s] [loc-align] %s", tag, msg)

    data_root = resolve_data_root(clip_dir)
    loc_dir = data_root / "localization"
    frames_dir = data_root / "frames"

    if not loc_dir.is_dir():
        log("localization/ 不存在, 跳过对齐")
        return 0, 0, None

    # 递归扫描: 兼容嵌套子目录下的定位 json (对齐/删除均覆盖)
    loc_files = sorted(p for p in loc_dir.rglob("*.json") if p.is_file())
    if not loc_files:
        log("localization/ 下无 JSON, 跳过对齐")
        return 0, 0, None

    if not frames_dir.is_dir():
        log("frames/ 不存在, 跳过对齐")
        return 0, 0, None

    frame_files = sorted(p for p in frames_dir.glob("*.json")
                         if not p.name.startswith("_"))
    if not frame_files:
        log("frames/ 下无 JSON, 跳过对齐")
        return 0, 0, None

    # 1. 提取定位时间戳, 构建有序列表 (用于二分查找)
    loc_ts_list = []  # [(ts_ns, loc_file), ...]
    for lf in loc_files:
        ts = _parse_ns_from_filename(lf.name)
        if ts is not None:
            loc_ts_list.append((ts, lf))
    loc_ts_list.sort(key=lambda x: x[0])
    loc_ts_only = [t for t, _ in loc_ts_list]

    if not loc_ts_only:
        log("localization/ 下无有效时间戳, 跳过对齐")
        return 0, 0, None

    # 2. 提取帧时间戳
    frame_ts_list = []
    for ff in frame_files:
        ts = _parse_ns_from_filename(ff.name)
        if ts is not None:
            frame_ts_list.append(ts)
    frame_ts_list.sort()

    if not frame_ts_list:
        log("frames/ 下无有效时间戳, 跳过对齐 (示例文件名: %s)"
            % ", ".join(f.name for f in frame_files[:3]))
        return 0, 0, None

    # 诊断: 打印样本时间戳
    log("帧时间戳样本: %s"
        % ", ".join(str(t) for t in frame_ts_list[:3]))
    log("定位时间戳样本: %s"
        % ", ".join(str(t) for t in loc_ts_only[:3]))

    # 3. 按帧顺序贪心匹配: 一帧只匹配一个定位, 不可重复匹配
    import bisect
    delta_ns = int(delta_ms) * 1_000_000
    matched_loc_set = set()  # 记录已被匹配的 loc_file
    matched_count = 0
    unmatched_frames = 0

    for frame_ts in frame_ts_list:
        # 二分查找最近的定位
        idx = bisect.bisect_left(loc_ts_only, frame_ts)
        best_dt = None
        best_loc = None
        # 检查右侧
        if idx < len(loc_ts_only):
            dt = abs(loc_ts_only[idx] - frame_ts)
            if dt <= delta_ns:
                best_dt = dt
                best_loc = loc_ts_list[idx][1]
        # 检查左侧 (可能更近)
        if idx > 0:
            dt_prev = abs(loc_ts_only[idx - 1] - frame_ts)
            if dt_prev <= delta_ns and (best_dt is None or dt_prev < best_dt):
                best_dt = dt_prev
                best_loc = loc_ts_list[idx - 1][1]
        # 一帧只匹配一个定位: 如果该定位已被匹配, 跳过
        if best_loc is not None and best_loc not in matched_loc_set:
            matched_loc_set.add(best_loc)
            matched_count += 1
        elif best_loc is None:
            unmatched_frames += 1

    # 4. 删除未被匹配的 localization JSON (含嵌套子目录)
    unmatched = [lf for lf in loc_files if lf not in matched_loc_set]
    deleted = 0
    for lf in unmatched:
        try:
            lf.unlink()
            deleted += 1
        except OSError as e:
            log(f"删除失败: {lf.name}: {e}")
    # 清理 localization/ 下残留的空子目录
    if deleted:
        for d in sorted((p for p in loc_dir.rglob("*") if p.is_dir()),
                        key=lambda p: len(p.parts), reverse=True):
            try:
                if not any(d.iterdir()):
                    d.rmdir()
            except OSError:
                pass

    log(f"对齐完成: {matched_count} 帧成功绑定定位, "
        f"{unmatched_frames} 帧未找到定位, "
        f"删除 {deleted} 个未匹配 localization "
        f"(总 {len(loc_files)} 个, 帧 {len(frame_ts_list)} 个, 阈值 {delta_ms}ms)")
    return matched_count, deleted, None

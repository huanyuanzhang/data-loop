#!/usr/bin/env python3
"""
GT 推送预处理 — 后置流程组件

从 BOS 扫描 {clip_name}.json (由前置解析流程推送) 作为输入,
将结果转换为 CSV 与 scene JSON 并上传到 BOS。

project / date 优先从上游解析流程 outputs 透传读取 (GtPushPipelineComponent 顶层仅
返回 {project, date}), 兑底走 ctx.input 参数 / BOS 扫描 results。

平台组件配置:
    编排模式 (推荐):
        entry_script: postprocess_component.py
        class_name:   GtPushPostprocessComponent

输入参数 JSON 示例:
    {
      "src_bucket": "adc-data-label-test",
      "date":       "20260817",
      "project":    "three_d_fusion"   // 可选, 不填则扫描所有 project
    }
"""

from __future__ import annotations

import csv
import json
import os
import sys
import tempfile
import time
import types as _types
from pathlib import Path
from typing import Any, List, Dict, Optional

# 顶层 import gt_push_prehandle.* 之前的预设置:
# 本模块常被作为脚本直接运行 (python postprocess_component.py),
# 此时 sys.path 缺少 gt_push_prehandle 包的父目录, sys.modules 也未注入包占位符,
# 会导致下面的 from gt_push_prehandle.common.project_config import 报
# "No module named 'gt_push_prehandle'"。这里在 import 之前先做 setup,
# 与下面的 _ensure_repo_on_path / _ensure_package_context 保持一致语义。
_PRE_REPO_ROOT = Path(__file__).resolve().parent
_PRE_PARENT_ROOT = _PRE_REPO_ROOT.parent
if str(_PRE_PARENT_ROOT) not in sys.path:
    sys.path.insert(0, str(_PRE_PARENT_ROOT))
if "gt_push_prehandle" not in sys.modules:
    _pre_pkg = _types.ModuleType("gt_push_prehandle")
    _pre_pkg.__file__ = str(_PRE_REPO_ROOT / "__init__.py")
    _pre_pkg.__path__ = [str(_PRE_REPO_ROOT)]
    _pre_pkg.__package__ = "gt_push_prehandle"
    sys.modules["gt_push_prehandle"] = _pre_pkg
del _PRE_REPO_ROOT, _PRE_PARENT_ROOT, _pre_pkg

# 复用 project_config 的集中配置表 (与解析流程 push_dir 对齐)
from gt_push_prehandle.common.project_config import (
    PROJECT_PUSH_CONFIG, render_template,
)

try:
    from pipeline_sdk.component import PipelineComponent
except ImportError:
    class PipelineComponent:  # type: ignore[no-redef]
        """Fallback base class when pipeline_sdk is not available."""
        pass

REPO_ROOT = Path(__file__).resolve().parent
PACKAGE_NAME = "gt_push_prehandle"

# 需要从输出中移除的字段 (未在交付报告列头中的字段)
EXCLUDED_FIELDS = {"videos", "meta_json", "tags_file", "task_dir",
                   "gt_local", "loc_json", "loc_bound", "src_kind",
                   "frames_migrated", "frames_json_updated",
                   "pcd_converted", "png_converted", "unzip_upload_url"}

# 硬编码的上传配置
UPLOAD_BUCKET = "adc-data-label-test"
UPLOAD_BASE = "gt_push_info"  # bos:/{bucket}/gt_push_info/{date}/{module_name}/...


def _ensure_repo_on_path() -> None:
    # 注意: 要让 "import gt_push_prehandle" 成功, 需把包的父目录加入 sys.path,
    # 而不是包目录本身 (REPO_ROOT 是 gt_push_prehandle 包目录, 故取其 parent)。
    root = str(REPO_ROOT.parent)
    if root not in sys.path:
        sys.path.insert(0, root)


def _ensure_package_context() -> None:
    """Allow sibling modules to use package-relative imports when component.py is loaded as a script."""
    import types
    if PACKAGE_NAME in sys.modules:
        return
    module = types.ModuleType(PACKAGE_NAME)
    module.__file__ = str(REPO_ROOT / "__init__.py")
    module.__path__ = [str(REPO_ROOT)]  # type: ignore[attr-defined]
    module.__package__ = PACKAGE_NAME
    sys.modules[PACKAGE_NAME] = module


_ensure_repo_on_path()
_ensure_package_context()


# ---------------------------------------------------------------------------
# 平台上下文解析
# ---------------------------------------------------------------------------

class _RuntimeContext:
    """Minimal serializable context used by Ray work tasks."""

    def __init__(self, raw: Dict[str, Any]):
        self.raw = raw

    @property
    def runtime(self) -> Dict[str, Any]:
        value = self.raw.get("runtime")
        return value if isinstance(value, dict) else {}

    @property
    def parameters(self) -> Dict[str, Any]:
        value = self.raw.get("parameters")
        return value if isinstance(value, dict) else {}

    @property
    def upstream_outputs(self) -> Any:
        """上游 outputs; 运行时为 分片结果列表 (例: [{result.outputs, ...}, ...]),
        也兼容老格式:  dict[node_id] = node_outputs."""
        value = self.raw.get("upstreamOutputs")
        if isinstance(value, (dict, list)):
            return value
        return {}

    @property
    def resources(self) -> Dict[str, Any]:
        value = self.raw.get("resources")
        return value if isinstance(value, dict) else {}

    def input(self, name: str, default: Any = None) -> Any:
        if name not in self.parameters:
            return default
        value = self.parameters[name]
        if isinstance(value, dict):
            source = value.get("source")
            if source:
                resolved = self._resolve_source(str(source))
                if resolved is not None:
                    return resolved
            return value.get("defaultValue", default)
        return value

    def _resolve_source(self, source: str) -> Any:
        node_id, _, output_name = source.partition(".")
        if not node_id or not output_name:
            return None
        node_outputs = self.upstream_outputs.get(node_id)
        if not isinstance(node_outputs, dict):
            return None
        return node_outputs.get(output_name)


# ---------------------------------------------------------------------------
# 工具函数
# ---------------------------------------------------------------------------

def _first_non_empty(*values: Any) -> str:
    for value in values:
        if value is not None and str(value).strip():
            return str(value)
    return ""


def _pick_field_from_shard_list(value: Any, field: str) -> str:
    """从分片结果列表/字典中提取指定字段 (例: project / date)。

    解析流程 GtPushPipelineComponent 透传 outputs = {project, date}, 运行中
    upstream_outputs 或输入参数可能是以下任一结构 (本函数逐个尝试,
    选首个非空值返回):
    - 顶层包裹: {"jobs": [{id, outputs, status, ...}, ...]}
    - 列表项 (带 result 包装): [{"id", "result": {"outputs": {date, project}, ...}}, ...]
    - 列表项 (无 result 包装):   [{"id", "outputs": {date, project}, ...}, ...]
    - dict 直接字段: value[field]
    - fan-out 聚合: value["shards"]["outputs"][i][field]
    - dict 嵌套 (e.g. {"<node_id>": {"date": ...}}): 递归 value.values()
    """
    if isinstance(value, list):
        return _pick_from_list(value, field)
    if not isinstance(value, dict):
        return ""
    # {"jobs": [...]} 顶层包裹
    jobs = value.get("jobs")
    if isinstance(jobs, list):
        v = _pick_from_list(jobs, field)
        if v:
            return v
    # {"shards": {"outputs": [...]}} fan-out 聚合
    shards = value.get("shards")
    if isinstance(shards, dict):
        outputs_list = shards.get("outputs")
        if isinstance(outputs_list, list):
            v = _pick_from_list(outputs_list, field)
            if v:
                return v
    # dict 本身含 field
    direct = value.get(field)
    if direct is not None and str(direct).strip():
        return str(direct).strip()
    # dict 本身不含 field — 可能是 node_id -> node_outputs 映射
    for sub in value.values():
        if isinstance(sub, (dict, list)):
            v = _pick_field_from_shard_list(sub, field)
            if v:
                return v
    return ""


def _pick_from_list(items: List[Any], field: str) -> str:
    """从一个 shard 列表里选首个非空 field 值。

    支持两种 item 格式:
    1. 带 result 包装: item["result"]["outputs"][field]
    2. 无 result 包装: item["outputs"][field]
    """
    for item in items:
        if not isinstance(item, dict):
            continue
        # 优先尝试 item["result"]["outputs"][field]
        result = item.get("result")
        if isinstance(result, dict):
            outputs = result.get("outputs")
            if isinstance(outputs, dict):
                v = outputs.get(field)
                if v is not None and str(v).strip():
                    return str(v).strip()
        # 兼客: item["outputs"][field] (无 result 包装)
        outputs = item.get("outputs")
        if isinstance(outputs, dict):
            v = outputs.get(field)
            if v is not None and str(v).strip():
                return str(v).strip()
    return ""


def _pick_field_from_upstream(ctx: Any, field: str) -> str:
    """从 ctx 上游 / 输入参数中提取指定字段 (例: project / date)。

    依次检查:
    1. ctx.upstream_outputs ({"jobs": [...]} / 列表 / dict / fan-out 聚合)
    2. ctx.input("clip_stats")  (后置流程分片结果列表输入)
    """
    # 1. upstream_outputs
    if hasattr(ctx, "upstream_outputs"):
        v = _pick_field_from_shard_list(ctx.upstream_outputs, field)
        if v:
            return v
    # 2. 多种可能的输入参数名 (兼容不同平台配置)
    for param_name in ("clip_stats", "shards", "upstream", "upstream_outputs", "jobs"):
        v = _pick_field_from_shard_list(ctx.input(param_name), field)
        if v:
            return v
    return ""


def _safe_int(value: Any, default: int = 0) -> int:
    """安全转为 int, 失败返回 default。"""
    try:
        return int(str(value).strip())
    except (ValueError, TypeError):
        return default


def _sanitize_filename(name: str) -> str:
    """将 scene 名转为合法文件名。

    处理策略:
      - 替换 / \\ : * ? " < > | 等非法字符为 _
      - 去除前后空白
      - 限制最大长度 200

    :param name: 原始 scene 名
    :return: 文件名安全字符串
    """
    if not name:
        return "unknown"
    s = str(name).strip()
    # 替换常见非法字符
    for ch in r'/\:*?"<>|':
        s = s.replace(ch, "_")
    # 去除控制字符
    s = "".join(ch for ch in s if ch.isprintable())
    s = s.strip().strip(".")
    if not s:
        return "unknown"
    return s[:200]


def _write_scene_json_files(date_scene_stats: Dict[str, Dict[str, Dict[str, Any]]],
                            output_dir: str) -> Dict[str, Dict[str, str]]:
    """为每个日期下的每个 scene 生成独立 JSON 文件, 返回 {date: {scene: file_path}}。

    文件结构: {output_dir}/{date}/tag/{scene_name}.json (如 20260812/tag/盲区机动车.json)
    内容:     {clip_count, frame_count, clip_list}

    :param date_scene_stats: _aggregate_scene_stats 返回的聚合结果
                             结构: {date: {scene: {clip_count, frame_count, clip_list}}}
    :param output_dir:       输出目录 (绝对路径或相对路径)
    :return: {date: {scene: 实际写入的文件路径}}
    """
    out_dir = Path(output_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    written: Dict[str, Dict[str, str]] = {}
    for date, scene_stats in date_scene_stats.items():
        if not isinstance(scene_stats, dict):
            continue
        # 日期目录: {output_dir}/{date}/tag/
        tag_dir = out_dir / date / "tag"
        tag_dir.mkdir(parents=True, exist_ok=True)
        written[date] = {}
        for scene, info in scene_stats.items():
            if not isinstance(info, dict):
                continue
            # 文件名: {scene_name}.json
            fname = f"{_sanitize_filename(scene)}.json"
            fpath = tag_dir / fname
            payload = {
                "clip_count": int(info.get("clip_count", 0) or 0),
                "frame_count": int(info.get("frame_count", 0) or 0),
                "clip_list": list(info.get("clip_list", []) or []),
            }
            with open(fpath, "w", encoding="utf-8") as f:
                json.dump(payload, f, ensure_ascii=False, indent=2)
            written[date][scene] = str(fpath)
    return written


def _scan_clip_stats_from_bos(ak: str, sk: str, endpoint: str,
                              src_bucket: str, date: str,
                              project: str = "") -> List[Dict[str, Any]]:
    """从 BOS 扫描 gt_push_info/parse/{date}/{project?}/ 下的 {clip_name}.json 并解析。

    行为:
      - project 非空: 仅扫描 gt_push_info/parse/{date}/{project}/*.json
      - project 为空: 扫描 gt_push_info/parse/{date}/*/*.json (所有 project);
                      若无 project 子目录则兜底扫描 {date}/*.json (旧路径)

    :return: results 列表, 每个元素是单个 {clip_name}.json 解析后的 dict
    """
    if not ak or not sk or not endpoint or not src_bucket or not date:
        print(f"[后置处理] BOS 扫描参数不全 "
              f"(ak/sk/endpoint/src_bucket/date): "
              f"{(ak and 'Y') or 'N'}/{(sk and 'Y') or 'N'}/"
              f"{(endpoint and 'Y') or 'N'}/{src_bucket!r}/{date!r}")
        return []
    if not str(src_bucket).strip():
        return []

    from gt_push_prehandle.common.bos_utils import (
        list_bos_objects, make_bos_client,
    )

    client = make_bos_client(ak, sk, endpoint)
    results: List[Dict[str, Any]] = []

    # 决定扫描 prefix 列表
    prefixes: List[str] = []
    project = str(project or "").strip()
    if project:
        prefixes = [f"gt_push_info/parse/{date}/{project}/"]
    else:
        # 先列 {date}/ 一级子目录, 收集所有 project
        date_prefix = f"gt_push_info/parse/{date}/"
        seen_dirs: set = set()
        try:
            items = list_bos_objects(client, src_bucket, date_prefix)
            plen = len(date_prefix)
            for obj in items:
                rel = obj.key[plen:]
                if "/" in rel:
                    proj = rel.split("/", 1)[0]
                    if proj:
                        seen_dirs.add(proj)
        except Exception as e:
            print(f"[后置处理] 扫描 {date_prefix} 失败: {e}")
        if seen_dirs:
            prefixes = [f"gt_push_info/parse/{date}/{p}/" for p in sorted(seen_dirs)]
        else:
            # 兜底: 直接扫描 {date}/*.json (旧路径, 无 project 子目录)
            prefixes = [date_prefix]

    print(f"[后置处理] BOS 扫描: bucket={src_bucket}, date={date}, "
          f"project={project or '(all)'}, prefixes={prefixes}")

    total_found = 0
    for prefix in prefixes:
        try:
            items = list_bos_objects(client, src_bucket, prefix)
        except Exception as e:
            print(f"[后置处理] 扫描 {prefix} 失败: {e}")
            continue
        json_items = [o for o in items
                      if o.key.endswith(".json") and not o.key.endswith("/")]
        total_found += len(json_items)
        print(f"  - {prefix}: 发现 {len(json_items)} 个 JSON")
        for obj in json_items:
            # 0 字节文件直接跳过 (BOS 上传未完成/上传了空文件)
            obj_size = getattr(obj, "size", None)
            if obj_size is not None and _safe_int(obj_size, 0) == 0:
                print(f"    [跳过] {obj.key}: 文件为 0 字节 (size={obj_size})")
                continue
            try:
                resp = client.get_object(src_bucket, obj.key)
                body = getattr(resp, "body", None)
                if body is None:
                    # SDK 对某些响应不设置 body 属性, 兑底走 get_object_to_file
                    import tempfile as _tf
                    _tmp = Path(_tf.gettempdir()) / f"_bos_{int(time.time() * 1e6)}_{Path(obj.key).name}"
                    try:
                        client.get_object_to_file(src_bucket, obj.key, str(_tmp))
                        if not _tmp.exists() or _tmp.stat().st_size == 0:
                            print(f"    [跳过] {obj.key}: 下载后文件为空 (body=None 且 to_file 0 字节)")
                            continue
                        text = _tmp.read_text(encoding="utf-8", errors="replace")
                    finally:
                        try:
                            if _tmp.exists():
                                _tmp.unlink()
                        except OSError:
                            pass
                else:
                    data = body.read()
                    if hasattr(data, "decode"):
                        text = data.decode("utf-8")
                    else:
                        text = bytes(data).decode("utf-8")
                if not text or not text.strip():
                    print(f"    [跳过] {obj.key}: body 内容为空")
                    continue
                parsed = json.loads(text)
                if isinstance(parsed, dict):
                    # 从 key 反推 clip_name (兑底, JSON 内若无)
                    if not str(parsed.get("clip_name", "")).strip():
                        stem = Path(obj.key).stem
                        if stem.endswith(".json"):
                            stem = Path(obj.key).name
                        parsed["clip_name"] = stem
                    results.append(parsed)
                else:
                    print(f"    [跳过] {obj.key}: 顶层不是 dict")
            except Exception as e:
                print(f"    [跳过] {obj.key}: 解析失败: {e}")

    print(f"[后置处理] BOS 扫描完成: 共 {total_found} 个 JSON, 成功解析 {len(results)} 条")
    return results


def _aggregate_scene_stats(results: List[Dict[str, Any]]) -> Dict[str, Dict[str, Dict[str, Any]]]:
    """从扁平的 task results 列表按日期 + scene 两级聚合统计。

    接受下列输入结构 (均为扁平 results 列表):
      - BOS 扫描 {clip_name}.json 返回的 list[dict]

    聚合规则:
      - 第一级: 按 date 聚类 (如 "20260812"), date 取自 results[*].date
      - 第二级: 在每天内, 按 scene 聚类并去重
      - 统计:
        - clip_count: 这一天符合该 scene 的 clip 个数
        - frame_count: 所有 clip 的 actual_frame_count 相加
        - clip_list: 符合 scene 的每个 clip 的目录名

    :param results: 扁平的 task 结果列表
    :return: {date: {scene: {"clip_count": int, "frame_count": int, "clip_list": [str, ...]}}}
    """
    # 两级聚合: date -> scene -> stats
    date_scene_map: Dict[str, Dict[str, Dict[str, Any]]] = {}
    seen_clip_per_date_scene: Dict[str, Dict[str, set]] = {}  # date -> scene -> set(clip_name)

    for result in results or []:
        if not isinstance(result, dict):
            continue

        # 提取关键字段
        date = str(result.get("date", "")).strip()
        if not date:
            continue  # 无 date 字段则跳过

        scene_list = result.get("scene") or []
        if not isinstance(scene_list, list):
            scene_list = [scene_list]  # 兼容字符串

        clip_name = str(result.get("clip_name", "")).strip()
        actual_frame_count = _safe_int(result.get("actual_frame_count"), 0)

        if not clip_name:
            continue

        # 初始化 date 层
        if date not in date_scene_map:
            date_scene_map[date] = {}
            seen_clip_per_date_scene[date] = {}

        # 遍历该 clip 的所有 scene
        for scene in scene_list:
            if not isinstance(scene, str) or not scene.strip():
                continue
            scene = scene.strip()

            # 初始化 scene 层
            if scene not in date_scene_map[date]:
                date_scene_map[date][scene] = {
                    "clip_count": 0,
                    "frame_count": 0,
                    "clip_list": [],
                }
                seen_clip_per_date_scene[date][scene] = set()

            # 去重: 同一 clip 在同一 date+scene 内只统计一次
            if clip_name in seen_clip_per_date_scene[date][scene]:
                continue
            seen_clip_per_date_scene[date][scene].add(clip_name)

            # 累加统计
            date_scene_map[date][scene]["clip_count"] += 1
            date_scene_map[date][scene]["frame_count"] += actual_frame_count
            date_scene_map[date][scene]["clip_list"].append(clip_name)

    return date_scene_map


def _resolve_dst_bucket(results: List[Dict[str, Any]]) -> str:
    """从 results[*].push_addr 解析目标 bucket,
    兑底使用 unzip_upload_url / 环境变量 / UPLOAD_BUCKET。

    push_addr 格式:   bos:/nn-data/nn_data/od_gt_data/{date}/{clip_name}/  ← 解析流程推送目标
    unzip_upload_url: bos:/adc-data-label-prod/send_label/gt_upload/...     ← GT 上传 bucket (不同)
    scene JSON 应当与 push_addr 同 bucket (与解析流程推送数据同级), 优先 push_addr。

    优先级:
      1. results[*].push_addr 中的 bucket
      2. results[*].unzip_upload_url 中的 bucket
      3. 环境变量 / UPLOAD_BUCKET
    """
    for r in results or []:
        if not isinstance(r, dict):
            continue
        push_addr = str(r.get("push_addr", "")).strip()
        if push_addr.startswith("bos:/"):
            rest = push_addr[len("bos:/"):]
            parts = rest.split("/", 1)
            if parts and parts[0]:
                return parts[0]
    for r in results or []:
        if not isinstance(r, dict):
            continue
        unzip_url = str(r.get("unzip_upload_url", "")).strip()
        if unzip_url.startswith("bos:/"):
            rest = unzip_url[len("bos:/"):]
            parts = rest.split("/", 1)
            if parts and parts[0]:
                return parts[0]
    return _first_non_empty(
        os.environ.get("DST_BOS_BUCKET"),
        os.environ.get("BOS_DST_BUCKET"),
        os.environ.get("BOS_BUCKET"),
        UPLOAD_BUCKET,
    )


def _build_scene_json_bos_url(bucket: str, date_str: str, scene_name: str,
                              project: str = "") -> str:
    """构建 scene JSON 的 BOS URL, 目录走 PROJECT_PUSH_CONFIG 集中配置。

    路径: bos:/{bucket}/{push_dir}/{scene_name}.json
      - push_dir 从 PROJECT_PUSH_CONFIG[project] 读取并渲染 {date} / {module_name}
      - scene_name 经 _sanitize_filename 处理为安全文件名

    这样 scene JSON 推送目录与解析流程的 push_dir 保持一致, 由 project_config.py
    统一管理, 避免在多文件间出现硬编码路径不一致问题。

    :raises ValueError: project 为空 或 未在 PROJECT_PUSH_CONFIG 中时
    """
    fname = f"{_sanitize_filename(scene_name)}.json"
    if not project:
        raise ValueError(
            "scene JSON 推送需要 project 参数 (用于从 PROJECT_PUSH_CONFIG 读取 push_dir), "
            "但当前未提取到 project 字段, 请检查 jobs[*].results[*].project 是否完整"
        )
    if project not in PROJECT_PUSH_CONFIG:
        raise ValueError(
            f"project '{project}' 未在 PROJECT_PUSH_CONFIG 中配置 push_dir, "
            f"无法确定 scene JSON 推送目录。可选项目: {sorted(PROJECT_PUSH_CONFIG.keys())}"
        )
    # 按 project 读取 push_dir 并渲染
    push_dir_template = PROJECT_PUSH_CONFIG[project].get("push_dir", "")
    if not push_dir_template:
        raise ValueError(
            f"project '{project}' 在 PROJECT_PUSH_CONFIG 中未配置 push_dir, "
            "无法构建 scene JSON 推送路径"
        )
    push_dir = render_template(
        push_dir_template, module_name=project, date=date_str).strip("/")
    # scene JSON 上传到 {date}/tag/ 子目录
    return f"bos:/{bucket}/{push_dir}/tag/{fname}"


def _upload_scene_json_to_bos(scene_files: Dict[str, Dict[str, str]],
                              results: List[Dict[str, Any]],
                              ak: str, sk: str, endpoint: str,
                              project: str = "") -> Dict[str, Dict[str, str]]:
    """上传每个日期下每个 scene 的 JSON 到 BOS, 路径与解析流程推送数据同级 (同 date/bucket)。

    目标路径: bos:/{dst_bucket}/{push_dir}/{scene_name}.json
      - push_dir 走 PROJECT_PUSH_CONFIG[project] (与解析流程同配置)
      - dst_bucket 从 results[*].push_addr 解析 (与解析流程推送目标同 bucket)

    :param scene_files: {date: {scene: local_file_path}} 来自 _write_scene_json_files
    :param results:     扁平的 task 结果列表 (用于解析 dst_bucket)
    :param ak/sk/endpoint: BOS 凭证
    :param project:     业务模块名, 用于从 PROJECT_PUSH_CONFIG 读取 push_dir
    :return: {date: {scene: bos_url}}  上传成功的 URL 映射
    """
    if not scene_files:
        return {}
    if not ak or not sk:
        print("[后置处理] 警告: AK/SK 未配置, 跳过 scene JSON 上传")
        return {}

    from gt_push_prehandle.common.bos_utils import make_bos_client, parse_bos_url

    bucket = _resolve_dst_bucket(results)
    client = make_bos_client(ak, sk, endpoint)
    ak_masked = _mask_credential(ak)

    total_count = sum(len(scenes) for scenes in scene_files.values())
    print(f"[后置处理] 上传 scene JSON: bucket={bucket}, "
          f"dates={list(scene_files.keys())}, total={total_count}")
    print(f"[后置处理]   AK: {ak_masked}, endpoint: {endpoint}")

    uploaded: Dict[str, Dict[str, str]] = {}
    ok_count = 0
    fail_count = 0
    for date, scene_file_map in scene_files.items():
        uploaded[date] = {}
        for scene, fpath in scene_file_map.items():
            if not fpath or not Path(fpath).is_file():
                print(f"  [跳过] {date}/{scene}: 文件不存在 ({fpath})")
                fail_count += 1
                continue
            try:
                bos_url = _build_scene_json_bos_url(bucket, date, scene, project=project)
                target_bucket, target_key = parse_bos_url(bos_url)
                client.put_object_from_file(target_bucket, target_key, fpath)
                uploaded[date][scene] = bos_url
                print(f"  [OK] {date}/{scene} -> {bos_url}")
                ok_count += 1
            except Exception as e:
                print(f"  [FAIL] {date}/{scene}: {e}")
                fail_count += 1

    print(f"[后置处理] 上传完成: 成功 {ok_count}, 失败 {fail_count}, 总计 {total_count}")
    return uploaded


def _mask_credential(value: str) -> str:
    """对凭证进行脱敏: 显示前 4 位和后 4 位, 中间用 * 替代。

    例如: ABCDEFGHIJKLMNOP -> ABCD********MNOP
    """
    if not value:
        return "(empty)"
    if len(value) <= 8:
        return "*" * len(value)
    return f"{value[:4]}{'*' * (len(value) - 8)}{value[-4:]}"


# ---------------------------------------------------------------------------
# 核心逻辑：后置流程
# ---------------------------------------------------------------------------

def _load_postprocess_input(ctx: Any) -> List[Dict[str, Any]]:
    """从 ctx 加载后置处理输入: 直接返回扁平的 results 列表 (下游统一消费)。

    唯一输入模式: 从 bos:/{src_bucket}/gt_push_info/parse/{date}/{project?}/
    扫描 {clip_name}.json (不再读取上游 jobs/results 输出)。
    src_bucket + date 缺失时直接报错, 避免静默产出空报告。

    :return: 扁平的 task results 列表, 每个元素为 {clip_name}.json 解析后的 dict
    """
    src_bucket = _first_non_empty(
        ctx.input("src_bucket"),
        ctx.input("clip_stats_src_bucket"),
        os.environ.get("BOS_BUCKET"),
        os.environ.get("BOS_SRC_BUCKET"),
    )
    # ⭐ date 优先从上游解析流程的 outputs.date 透传读取, 兑底 ctx.input / 环境变量
    date = _first_non_empty(
        _pick_field_from_upstream(ctx, "date"),
        ctx.input("date"),
        ctx.input("clip_stats_date"),
    )
    # ⭐ project 优先从上游解析流程的 outputs.project 透传读取, 兑底 ctx.input / BOS 扫描
    project = _first_non_empty(
        _pick_field_from_upstream(ctx, "project"),
        ctx.input("project"),
        ctx.input("clip_stats_project"),
    )

    # 源 BOS 凭证 (扫描 {clip_name}.json 用)
    ak = _first_non_empty(
        ctx.input("ak"),
        os.environ.get("BOS_ACCESS_KEY_ID"),
        os.environ.get("BOS_AK"),
    )
    sk = _first_non_empty(
        ctx.input("sk"),
        os.environ.get("BOS_SECRET_ACCESS_KEY"),
        os.environ.get("BOS_SK"),
    )
    endpoint = _first_non_empty(
        ctx.input("endpoint"),
        os.environ.get("BOS_ENDPOINT"),
        "https://bj.bcebos.com",
    )

    flattened: List[Dict[str, Any]] = []

    if not src_bucket or not date:
        raise ValueError(
            "[后置处理] 缺少必填输入: src_bucket/date "
            f"(src_bucket={src_bucket!r}, date={date!r}); "
            "后置输入仅支持 BOS 扫描模式, 请在组件参数中配置 src_bucket 与 date"
        )

    print(f"[后置处理] 输入模式: BOS 扫描 "
          f"(src_bucket={src_bucket}, date={date}, project={project or '(all)'})")
    flattened = _scan_clip_stats_from_bos(
        ak=ak, sk=sk, endpoint=endpoint,
        src_bucket=src_bucket, date=date, project=project,
    )
    # 防御性二次过滤: 即使 path 已限定, 也按 results[*].project/date 进一步筛选
    if project:
        before = len(flattened)
        flattened = [r for r in flattened
                     if isinstance(r, dict) and str(r.get("project", "")).strip() == project]
        if len(flattened) != before:
            print(f"[后置处理] project 二次过滤: {before} → {len(flattened)} 条")
    if date:
        before = len(flattened)
        flattened = [r for r in flattened
                     if isinstance(r, dict) and str(r.get("date", "")).strip() == date]
        if len(flattened) != before:
            print(f"[后置处理] date 二次过滤: {before} → {len(flattened)} 条")

    return flattened


def _pick_project_from_results(flattened: List[Dict[str, Any]]) -> str:
    """从 results 中提取首个非空 project 字段。"""
    for r in flattened:
        if isinstance(r, dict):
            p = str(r.get("project", "")).strip()
            if p:
                return p
    return ""


# 交付报告 (delivery_report) 列定义
# 从 {clip_name}.json 解析后的 results 中提取业务关键指标, 拼装成扁平行
DELIVERY_REPORT_COLUMNS = [
    "passed",            # Step 13.5 push_verify.passed (无则空)
    "clip_name",
    "frame_count",       # Step 0/1 复用
    "actual_frame_count",# Step 11 _count_actual_frames
    "scene",             # Step 0 复用 (list, 拼为逗号分隔字符串)
    "push_addr",         # Step 13 推送成功后的目标 BOS 路径
    "clip_addr",
    "zip_addr",
    "raw_data_addr",
    "gt_path",
    "accept_detail",     # 验收明细推送地址 (解析流程随 clip 一起推送后记录)
    "pcd_transformed",   # Step 7 写入 (当前实现是 n_t 数量, 表示 PCD 转换数)
    "png_converted",     # Step 8 写入
    "frames_json_updated",# Step 8/9 累加
    "unmatched_deleted", # Step 11 写入
    "checks",            # Step 13.5 push_verify.checks (dict → JSON 字符串)
]


def _build_delivery_report_rows(results: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """从 {clip_name}.json 解析后的 results 构建 delivery_report 行。

    字段映射 (与 DELIVERY_REPORT_COLUMNS 一一对应):
      passed             <- result["push_verify"]["passed"] (无则空)
      frame_count        <- result["frame_count"]
      actual_frame_count <- result["actual_frame_count"]
      scene              <- result["scene"] (list, 拼为逗号分隔字符串)
      push_addr          <- result["push_addr"]
      clip_addr/zip_addr/raw_data_addr/gt_path <- 直接读
      accept_detail      <- result["accept_detail"] (验收明细推送地址, 无则空)
      pcd_transformed    <- result["pcd_transformed"] (Step 7 写入 n_t)
      png_converted      <- result["png_converted"]
      frames_json_updated<- result["frames_json_updated"]
      unmatched_deleted  <- result["unmatched_deleted"]
      checks             <- result["push_verify"]["checks"] (dict, JSON 字符串)

    :param results: 扁平的 task results 列表 (来自 _scan_clip_stats_from_bos)
    :return: 按 DELIVERY_REPORT_COLUMNS 顺序的 list[dict], 每行对应一个 clip
    """
    rows: List[Dict[str, Any]] = []
    for r in results or []:
        if not isinstance(r, dict):
            continue
        row: Dict[str, Any] = {}
        for col in DELIVERY_REPORT_COLUMNS:
            row[col] = ""  # 默认空

        # 顶层字段直接读
        for col in ("clip_name", "frame_count", "actual_frame_count",
                    "push_addr", "clip_addr", "zip_addr", "raw_data_addr",
                    "gt_path", "accept_detail", "pcd_transformed",
                    "png_converted", "frames_json_updated", "unmatched_deleted"):
            v = r.get(col, "")
            if v is None:
                v = ""
            row[col] = v

        # scene: list → 逗号分隔字符串
        scene_val = r.get("scene", "")
        if isinstance(scene_val, list):
            row["scene"] = ",".join(str(s) for s in scene_val if s)
        else:
            row["scene"] = str(scene_val) if scene_val is not None else ""

        # push_verify 嵌套字段: passed / checks
        push_verify = r.get("push_verify", {}) or {}
        if not isinstance(push_verify, dict):
            push_verify = {}
        if "passed" in push_verify:
            row["passed"] = push_verify.get("passed", "")
        if "checks" in push_verify and push_verify["checks"] is not None:
            try:
                row["checks"] = json.dumps(push_verify["checks"], ensure_ascii=False)
            except (TypeError, ValueError):
                row["checks"] = str(push_verify["checks"])

        rows.append(row)
    return rows


def _generate_and_upload_delivery_report(results: List[Dict[str, Any]],
                                         date: str, project: str,
                                         src_bucket: str,
                                         ak: str, sk: str, endpoint: str
                                         ) -> Dict[str, Any]:
    """生成 {date}_{project}_delivery_report.csv, 上传到 BOS。

    目标路径: bos:/{src_bucket}/gt_push_info/delivery_report/{date}/{date}_{project}_delivery_report.csv
    内容: CSV 格式, 列头为 DELIVERY_REPORT_COLUMNS, 每行对应一个 clip

    :param results:    扁平的 task results 列表
    :param date:       推送日期 YYYYMMDD
    :param project:    业务模块名 (用于 path 拼装)
    :param src_bucket: 源 BOS bucket (与 check_info / {clip_name}.json 同 bucket)
    :param ak/sk/endpoint: BOS 凭证
    :return: {local_path, bos_url, row_count, csv_name}  缺参数时 skipped=True
    """
    if not date or not project:
        return {"skipped": True, "reason": f"missing date/project: date={date!r} project={project!r}"}
    if not src_bucket or not ak or not sk or not endpoint:
        return {
            "skipped": True,
            "reason": (f"missing bos credentials: bucket={src_bucket!r} "
                       f"ak={'Y' if ak else 'N'} sk={'Y' if sk else 'N'} "
                       f"endpoint={'Y' if endpoint else 'N'}"),
        }

    rows = _build_delivery_report_rows(results)
    csv_name = f"{date}_{project}_delivery_report.csv"

    # 1. 写本地临时 CSV
    with tempfile.NamedTemporaryFile(
        mode="w",
        suffix=".csv",
        prefix="delivery_report_",
        delete=False,
        encoding="utf-8",
        newline="",
    ) as f:
        writer = csv.DictWriter(
            f, fieldnames=DELIVERY_REPORT_COLUMNS, extrasaction="ignore")
        writer.writeheader()
        for row in rows:
            # 将 list/dict 字段转为字符串 (checks 已在 _build 中转)
            for k, v in list(row.items()):
                if isinstance(v, (list, dict)):
                    row[k] = json.dumps(v, ensure_ascii=False)
            writer.writerow(row)
        local_path = f.name

    print(f"[后置处理] 生成 delivery_report CSV: {local_path} (共 {len(rows)} 行)")

    # 2. 上传到 BOS
    from gt_push_prehandle.common.bos_utils import upload_single_file

    bos_key = f"gt_push_info/delivery_report/{date}/{csv_name}"
    bos_url, err = upload_single_file(
        ak=ak, sk=sk, endpoint=endpoint,
        local_path=local_path, bucket=src_bucket, remote_key=bos_key,
        tag="delivery_report",
    )
    if err:
        print(f"[后置处理] delivery_report CSV 上传失败: {err}")
        return {
            "skipped": False,
            "local_path": local_path,
            "bos_url": None,
            "row_count": len(rows),
            "csv_name": csv_name,
            "error": err,
        }

    print(f"[后置处理] delivery_report CSV 已上传: {bos_url} (共 {len(rows)} 行)")

    # 3. 清理临时文件
    try:
        Path(local_path).unlink(missing_ok=True)
    except OSError:
        pass

    return {
        "skipped": False,
        "local_path": local_path,
        "bos_url": bos_url,
        "row_count": len(rows),
        "csv_name": csv_name,
    }


def _run_postprocess(ctx: Any) -> Dict[str, Any]:
    """执行后置流程 ({clip_name}.json 扫描 → CSV / scene JSON), 返回结果摘要。

    输入模式: 仅 BOS 扫描, 从 bos:/{src_bucket}/gt_push_info/parse/{date}/{project?}/
    扫描 {clip_name}.json (由 ctx.input("src_bucket") + ctx.input("date") 触发,
    缺失时报错); 不再读取上游 jobs/results 输出。

    不再使用 project: CSV 路径只按日期归档, project 仅在记录中保留。
    """
    # 1. 加载输入 (仅 BOS 扫描) → 直接得到扁平的 results 列表
    results_all = _load_postprocess_input(ctx)
    print(f"[后置处理] 输入汇总: results={len(results_all)}")

    # 按日期 + scene 两级聚合统计
    # 从 results 中提取 date、scene、actual_frame_count、clip_name
    scene_stats_agg = _aggregate_scene_stats(results_all)
    if scene_stats_agg:
        # 统计总览
        total_dates = len(scene_stats_agg)
        total_scenes = sum(len(scenes) for scenes in scene_stats_agg.values())
        total_clips = sum(
            s["clip_count"]
            for date_stats in scene_stats_agg.values()
            for s in date_stats.values()
        )
        total_frames = sum(
            s["frame_count"]
            for date_stats in scene_stats_agg.values()
            for s in date_stats.values()
        )
        print(f"[后置处理] 日期+Scene 聚合: 共 {total_dates} 天, "
              f"{total_scenes} 个 scene, {total_clips} 个 clip, 总实际帧数 {total_frames}")

        # ⭐ 为每个日期下的每个 scene 生成独立 JSON 文件
        #   文件路径: {output_dir}/{date}/tag/{scene_name}.json (如 20260812/tag/盲区机动车.json)
        #   内容:   {clip_count, frame_count, clip_list}
        work_dir = ctx.input("work_dir") or "/tmp/gt_push_postprocess"
        scene_dir = Path(work_dir)
        scene_files = _write_scene_json_files(scene_stats_agg, str(scene_dir))
        for date, scene_file_map in scene_files.items():
            for scene, fpath in scene_file_map.items():
                print(f"  - {date}/{scene} -> {fpath}")
    else:
        scene_files = {}

    # 上传到 BOS
    # 源凭证 (scene JSON 上传用: 推到源 bucket)
    src_ak = _first_non_empty(
        ctx.input("ak"),
        os.environ.get("BOS_ACCESS_KEY_ID"),
        os.environ.get("BOS_AK"),
    )
    src_sk = _first_non_empty(
        ctx.input("sk"),
        os.environ.get("BOS_SECRET_ACCESS_KEY"),
        os.environ.get("BOS_SK"),
    )
    src_endpoint = (
        ctx.input("endpoint")
        or os.environ.get("BOS_ENDPOINT", "https://bj.bcebos.com")
    )
    # 目标凭证 (scene JSON 上传用: 推到目标 bucket nn-data, 必须用 DST_AK)
    dst_ak = _first_non_empty(
        ctx.input("dst_ak"),
        os.environ.get("DST_BOS_ACCESS_KEY_ID"),
        os.environ.get("DST_BOS_AK"),
        src_ak,                                  # 兜底回落: 源/目标是同账号时仍可用
    )
    dst_sk = _first_non_empty(
        ctx.input("dst_sk"),
        os.environ.get("DST_BOS_SECRET_ACCESS_KEY"),
        os.environ.get("DST_BOS_SK"),
        src_sk,
    )
    dst_endpoint = _first_non_empty(
        ctx.input("dst_endpoint"),
        os.environ.get("DST_BOS_ENDPOINT"),
        src_endpoint,
    )

    # scene JSON 上传 bucket: 源 BOS_BUCKET (与原始数据同 bucket)
    scene_bucket = _first_non_empty(
        os.environ.get("BOS_BUCKET"),
        os.environ.get("BOS_SRC_BUCKET"),
        UPLOAD_BUCKET,
    )

    # ⭐ 上传 scene JSON 到 BOS (与解析流程推送数据同级)
    #   目标路径: bos:/{dst_bucket}/{push_dir}/{scene_name}.json
    #   push_dir 走 PROJECT_PUSH_CONFIG[primary_project] (与解析流程同配置)
    #   dst_bucket 从 results[*].push_addr 解析, dst_ak 必须用目标凭证 (DST_BOS_AK)
    # ⭐ primary_project 优先从上游解析流程的 outputs.project 透传读取,
    #   兑底 ctx.input / clip_stats_project / BOS 扫描 results
    primary_project = _first_non_empty(
        _pick_field_from_upstream(ctx, "project"),
        ctx.input("project"),
        ctx.input("clip_stats_project"),
        _pick_project_from_results(results_all),
    )
    # 严格校验: project 必须从 results 中提取到且在配置表中, 否则直接报错
    if not primary_project:
        raise ValueError(
            "scene JSON 推送需要从 results[*].project 提取 project 字段, "
            "但当前未检测到任何非空 project, 请检查扫描到的 {clip_name}.json 是否写入 project"
        )
    if primary_project not in PROJECT_PUSH_CONFIG:
        raise ValueError(
            f"project '{primary_project}' 未在 PROJECT_PUSH_CONFIG 中配置 push_dir, "
            f"无法确定 scene JSON 推送目录。可选项目: {sorted(PROJECT_PUSH_CONFIG.keys())}"
        )
    print(f"[后置处理] scene JSON 推送目录使用 project={primary_project} "
          f"-> push_dir={PROJECT_PUSH_CONFIG[primary_project]['push_dir']}")
    scene_bos_urls = _upload_scene_json_to_bos(
        scene_files, results_all, dst_ak, dst_sk, dst_endpoint,
        project=primary_project,
    )
    if scene_bos_urls:
        print(f"[后置处理] 已上传 {len(scene_bos_urls)}/{len(scene_files)} 个 scene JSON 到 BOS")
    else:
        print(f"[后置处理] scene JSON 未上传 (无文件或 AK/SK 缺失)")

    # ⭐ 交付报告 (按 date × project 维度分别生成)
    #   路径: bos:/{src_bucket}/gt_push_info/delivery_report/{date}/{date}_{project}_delivery_report.csv
    #   格式: CSV, 列头为 DELIVERY_REPORT_COLUMNS, 每行对应一个 clip
    #   按 (date, project) 分组, 每组生成一份独立的交付报告
    delivery_reports: Dict[str, Dict[str, Any]] = {}
    if results_all:
        # 按 (date, project) 分组
        from collections import defaultdict
        date_project_groups = defaultdict(list)
        for r in results_all:
            if not isinstance(r, dict):
                continue
            date = str(r.get("date", "")).strip()
            project = str(r.get("project", "")).strip()
            if date and project:
                date_project_groups[(date, project)].append(r)

        # 对每组生成交付报告
        for (date, project), group_results in date_project_groups.items():
            key = f"{date}_{project}"
            delivery_reports[key] = _generate_and_upload_delivery_report(
                results=group_results,
                date=date,
                project=project,
                src_bucket=scene_bucket,
                ak=src_ak, sk=src_sk, endpoint=src_endpoint,
            )
        print(f"[后置处理] 已生成 {len(delivery_reports)} 份交付报告 (按 date×project 分组)")
    else:
        print("[后置处理] delivery_report 跳过: 无 results")

    return {
        "source": "gt_push_prehandle",
        "component": "postprocess",
        "result_count": len(results_all),
        "scene_stats": scene_stats_agg,  # ⭐ 日期+scene 两级聚合结果 {date: {scene: stats}}
        "scene_files": scene_files,      # ⭐ 每个日期每个 scene 的 JSON 路径 {date: {scene: path}}
        "scene_bos_urls": scene_bos_urls,  # ⭐ 每个日期每个 scene 的 BOS URL {date: {scene: bos_url}}
        "delivery_reports": delivery_reports,  # ⭐ 交付报告 dict {date_project: {local_path, bos_url, row_count, json_name}}
        "status": "success",
    }


# ---------------------------------------------------------------------------
# 平台组件类
# ---------------------------------------------------------------------------

class GtPushPostprocessComponent(PipelineComponent):
    """后置处理编排：从 BOS 扫描 {clip_name}.json, 按日期+项目聚类生成交付报告并上传到 BOS。"""

    def run(self, ctx: Any) -> Optional[Dict[str, Any]]:
        # scene JSON / 交付报告上传到源 bucket (与原始数据同 bucket)
        bucket = _first_non_empty(
            os.environ.get("BOS_BUCKET"),
            os.environ.get("BOS_SRC_BUCKET"),
            UPLOAD_BUCKET,
        )
        src_bucket = ctx.input("src_bucket")
        date = ctx.input("date")
        mode = "bos_scan" if (src_bucket and date) else "missing"
        print(f"[后置处理编排] input_mode={mode}, "
              f"src_bucket={src_bucket!r}, date={date!r}, "
              f"upload_bucket={bucket}")
        return _run_postprocess(ctx)


# ---------------------------------------------------------------------------
# CLI 入口 (本地测试)
# ---------------------------------------------------------------------------

if __name__ == "__main__":
    import argparse

    parser = argparse.ArgumentParser(
        description="GT 推送预处理 - 后置流程",
        epilog=(
            "输入模式 (仅 BOS 扫描): --src-bucket + --date [+ --project]\n"
            "     从 bos:/{src_bucket}/gt_push_info/parse/{date}/{project?}/ 扫描 {clip_name}.json\n"
        ),
    )
    # 输入参数 (必填)
    parser.add_argument("--src-bucket", default="",
                        help="源 bucket (必填, 与 --date 一起使用)")
    parser.add_argument("--date", default="",
                        help="推送日期 YYYYMMDD (必填)")
    parser.add_argument("--project", default="",
                        help="项目名, 限定 gt_push_info/parse/{date}/{project}/* (可选, 默认扫描所有 project)")
    # 通用参数
    parser.add_argument("--ak", default="", help="BOS AK")
    parser.add_argument("--sk", default="", help="BOS SK")
    parser.add_argument("--endpoint", default="", help="BOS Endpoint")
    parser.add_argument("--output", "-o", default="", help="本地输出 CSV 路径 (可选)")
    args = parser.parse_args()

    # 构造简单的 ctx 对象
    class SimpleCtx:
        def __init__(self, args):
            self._args = args
        def input(self, name, default=None):
            mapping = {
                # 输入
                "src_bucket": self._args.src_bucket,
                "date": self._args.date,
                "project": self._args.project,
                # 通用凭证
                "ak": self._args.ak,
                "sk": self._args.sk,
                "endpoint": self._args.endpoint,
                "work_dir": str(Path(self._args.output).parent) if self._args.output else "/tmp/gt_push_postprocess",
            }
            return mapping.get(name) or default

    if not (args.src_bucket and args.date):
        parser.error("--src-bucket 与 --date 为必填参数 (仅支持 BOS 扫描模式)")

    ctx = SimpleCtx(args)
    result = _run_postprocess(ctx)

    # 复制到指定输出路径
    if args.output and args.output != result["csv_path"]:
        import shutil
        Path(args.output).parent.mkdir(parents=True, exist_ok=True)
        shutil.copy(result["csv_path"], args.output)
        print(f"CSV 已复制到: {args.output}")

    print(json.dumps(result, ensure_ascii=False, indent=2))

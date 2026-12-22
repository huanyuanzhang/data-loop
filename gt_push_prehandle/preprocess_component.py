#!/usr/bin/env python3
"""
GT 推送预处理 — 前置处理流水线组件

负责 CSV + 标签 JSON 匹配，输出 tasks JSON。
前置流程的输出即为解析流水线 (component.py) 的输入 tasks。

平台组件配置:
    编排模式 (推荐):
        entry_script: preprocess_component.py
        class_name:   GtPushPreprocessComponent

    拆分模式 (仅拆 job):
        entry_script: preprocess_component.py
        class_name:   GtPushPreprocessLauncher

    Worker 模式 (执行单个 job):
        entry_script: preprocess_component.py
        class_name:   GtPushPreprocessWorker

输入参数 JSON 示例:
    {
      "csv_path": "/data/labels/input.csv",
      "tag_path": "/data/labels/tags.json",
      "ak": "...", "sk": "...", "endpoint": "..."
    }

注意:
    - 不再接收 project 参数
    - project 字段从 CSV 的同名列读取
    - 每个 task 中携带 project 字段, 解析流程据此路由到对应业务模块
    - 输出中不返回 project 字段 (后续流程从 tasks 中获取)
"""

from __future__ import annotations

import csv as _csv
import os
import sys
import tempfile
import importlib
import types
from contextlib import contextmanager
from datetime import datetime
from pathlib import Path
from typing import Any, List, Dict, Optional

try:
    from pipeline_sdk.component import PipelineComponent
except ImportError:
    class PipelineComponent:  # type: ignore[no-redef]
        """Fallback base class when pipeline_sdk is not available."""
        pass

REPO_ROOT = Path(__file__).resolve().parent
PACKAGE_NAME = "gt_push_prehandle"


def _ensure_repo_on_path() -> None:
    # 注意: 要让 "import gt_push_prehandle" 成功, 需把包的父目录加入 sys.path,
    # 而不是包目录本身 (REPO_ROOT 是 gt_push_prehandle 包目录, 故取其 parent)。
    root = str(REPO_ROOT.parent)
    if root not in sys.path:
        sys.path.insert(0, root)


def _ensure_package_context() -> None:
    """Allow sibling modules to use package-relative imports when component.py is loaded as a script."""
    if PACKAGE_NAME in sys.modules:
        return
    module = types.ModuleType(PACKAGE_NAME)
    module.__file__ = str(REPO_ROOT / "__init__.py")
    module.__path__ = [str(REPO_ROOT)]  # type: ignore[attr-defined]
    module.__package__ = PACKAGE_NAME
    sys.modules[PACKAGE_NAME] = module


_ensure_repo_on_path()
_ensure_package_context()


def _load_preprocess():
    """Load preprocess module lazily."""
    _ensure_repo_on_path()
    _ensure_package_context()
    mod = importlib.import_module("common.preprocess")
    return mod.run_preprocess, mod.tasks_to_json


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
    def upstream_outputs(self) -> Dict[str, Any]:
        value = self.raw.get("upstreamOutputs")
        return value if isinstance(value, dict) else {}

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

@contextmanager
def _guard_sys_exit():
    original = sys.exit

    def _exit(code: int = 0) -> None:
        if code:
            raise RuntimeError(f"pipeline aborted with exit code {code}")

    sys.exit = _exit  # type: ignore[assignment]
    try:
        yield
    finally:
        sys.exit = original


def _first_non_empty(*values: Any) -> str:
    for value in values:
        if value is not None and str(value).strip():
            return str(value)
    return ""


# ---------------------------------------------------------------------------
# 核心逻辑：前置流程
# ---------------------------------------------------------------------------

def _remove_local_file(local_path: str) -> None:
    """删除已下载的本地文件 (不存在则静默忽略, 仅删文件不删目录)。"""
    if not local_path:
        return
    try:
        p = Path(local_path)
        if p.is_file():
            p.unlink()
            print(f"[前置处理] 已删除本地文件: {local_path}")
    except OSError as e:
        print(f"[前置处理] 删除本地文件失败 {local_path}: {e}")


def _download_bos_file(bos_url: str, ak: str, sk: str, endpoint: str,
                       work_dir: str, filename: str = "") -> str:
    """下载 BOS 文件到本地, 返回本地路径。已是本地路径则直接返回。

    下载前会先删除已存在的目标文件, 确保总是最新的版本。
    """
    if not bos_url:
        return ""
    if not bos_url.startswith("bos:/"):
        return bos_url  # 已是本地路径

    from gt_push_prehandle.common.bos_utils import download_bos_file as bos_download

    Path(work_dir).mkdir(parents=True, exist_ok=True)
    if not filename:
        filename = bos_url.rstrip("/").split("/")[-1]
    local_path = str(Path(work_dir) / filename)

    # 下载前先删除旧的本地文件 (避免历史残留)
    _remove_local_file(local_path)

    print(f"[前置处理] 下载 BOS 文件: {bos_url} -> {local_path}")
    result = bos_download(ak, sk, endpoint, bos_url, local_path)
    if not result:
        raise RuntimeError(f"BOS 文件下载失败: {bos_url}")
    return local_path


def _build_preprocess_kwargs(ctx: Any) -> Dict[str, Any]:
    """从平台 ctx 提取参数，组装 run_preprocess() 的 kwargs dict。"""
    return dict(
        csv_path=ctx.input("csv_path") or "",
        tag_file=ctx.input("tag_path") or ctx.input("tag_file") or "",
        ak=_first_non_empty(ctx.input("ak"), os.environ.get("BOS_AK"), os.environ.get("BOS_ACCESS_KEY_ID")),
        sk=_first_non_empty(ctx.input("sk"), os.environ.get("BOS_SK"), os.environ.get("BOS_SECRET_ACCESS_KEY")),
        endpoint=ctx.input("endpoint") or os.environ.get("BOS_ENDPOINT", "https://bj.bcebos.com"),
        work_dir=ctx.input("work_dir") or "./gt_push_work",
    )


def _upload_check_info_csv(check_rows: List[Dict[str, Any]],
                           source_csv_name: str,
                           src_bucket: str,
                           ak: str, sk: str, endpoint: str,
                           push_date: str) -> Dict[str, Any]:
    """将 check_info_rows 写为 CSV 并上传到 BOS。

    BOS 路径: bos:/{src_bucket}/gt_push_info/check/{push_date}/{source_csv_name}_check_info.csv

    :param check_rows:       _validate_and_dedup 返回的丢弃行列表
                             (每行含原 CSV 列 + msg)
    :param source_csv_name:  源 CSV 文件名 (不含扩展名, 如 "2")
    :param src_bucket:       源 BOS bucket
    :param ak/sk/endpoint:   BOS 凭证
    :param push_date:        推送日期 YYYYMMDD (check_info 路径中的 {date} 层级)
    :return: 上传信息 dict
             - skipped    : bool (无 check_rows 时 True)
             - local_path : 本地临时 CSV 路径
             - bos_url    : 上传后的 BOS URL
             - row_count  : 上传行数
             - csv_name   : 上传的 CSV 文件名
    """
    if not check_rows:
        return {"skipped": True, "reason": "no check_info rows"}

    if not src_bucket or not ak or not sk or not endpoint:
        return {
            "skipped": True,
            "reason": f"src_bucket/ak/sk/endpoint 不全: "
                      f"bucket={src_bucket!r} ak={'Y' if ak else 'N'} "
                      f"sk={'Y' if sk else 'N'} endpoint={'Y' if endpoint else 'N'}",
        }

    # ---- 1. 决定 CSV 列 ----
    # 取首行所有 keys, 排除内部字段 (_*), msg 放最后
    first = check_rows[0]
    orig_cols: List[str] = []
    seen: set = set()
    for k in first.keys():
        if k.startswith("_"):
            continue
        if k == "msg":
            continue
        if k in seen:
            continue
        seen.add(k)
        orig_cols.append(k)
    fieldnames = orig_cols + ["msg"]

    # ---- 2. 写本地临时 CSV ----
    csv_name = f"{source_csv_name}_check_info.csv"
    with tempfile.NamedTemporaryFile(
        mode="w",
        suffix=".csv",
        prefix="check_info_",
        delete=False,
        encoding="utf-8",
        newline="",
    ) as f:
        writer = _csv.DictWriter(f, fieldnames=fieldnames, extrasaction="ignore")
        writer.writeheader()
        for row in check_rows:
            # 保证 msg 字段在最后, 其他字段按 orig_cols 顺序
            writer.writerow(row)
        local_path = f.name

    print(f"[前置处理] 生成 check_info CSV: {local_path} (共 {len(check_rows)} 行)")

    # ---- 3. 上传到 BOS ----
    from gt_push_prehandle.common.bos_utils import upload_single_file

    bos_key = f"gt_push_info/check/{push_date}/{csv_name}"
    bos_url, err = upload_single_file(
        ak=ak, sk=sk, endpoint=endpoint,
        local_path=local_path, bucket=src_bucket, remote_key=bos_key,
        tag="check_info",
    )
    if err:
        print(f"[前置处理] check_info CSV 上传失败: {err}")
        return {
            "skipped": False,
            "local_path": local_path,
            "bos_url": None,
            "row_count": len(check_rows),
            "csv_name": csv_name,
            "error": err,
        }

    print(f"[前置处理] check_info CSV 已上传: {bos_url} (共 {len(check_rows)} 行)")

    # ---- 4. 清理临时文件 ----
    try:
        Path(local_path).unlink(missing_ok=True)
    except OSError:
        pass

    return {
        "skipped": False,
        "local_path": local_path,
        "bos_url": bos_url,
        "row_count": len(check_rows),
        "csv_name": csv_name,
    }


def _run_preprocess(ctx: Any) -> Dict[str, Any]:
    """执行前置流程 (CSV + 标签匹配生成 tasks)，返回结果摘要。

    project 字段从 CSV 同名列读取, 每个 task 内嵌 project 字段, 解析流程据此路由业务模块。

    额外动作: 若存在被丢弃的行 (check_info), 生成 {源csv名}_check_info.csv 并上传到 BOS。
    """
    run_preprocess, _ = _load_preprocess()
    kwargs = _build_preprocess_kwargs(ctx)

    ak = kwargs["ak"]
    sk = kwargs["sk"]
    endpoint = kwargs["endpoint"]
    work_dir = kwargs["work_dir"]

    # 下载 BOS 文件到本地
    csv_local = _download_bos_file(kwargs["csv_path"], ak, sk, endpoint, work_dir, "input.csv")
    tag_local = _download_bos_file(kwargs["tag_file"], ak, sk, endpoint, work_dir, "tags.json")

    print("[前置处理] csv=%s, tag_path=%s" % (csv_local, tag_local))

    # 使用本地路径调用 run_preprocess
    preprocess_kwargs = dict(kwargs)
    preprocess_kwargs["csv_path"] = csv_local
    preprocess_kwargs["tag_file"] = tag_local

    with _guard_sys_exit():
        tasks, check_info_rows = run_preprocess(**preprocess_kwargs)

    print("[前置处理] 完成: %d 个任务, %d 行丢弃" % (len(tasks), len(check_info_rows)))

    # ---- check_info CSV 生成 + 上传 ----
    # 源 csv 名从原始 BOS 路径提取 (而非下载后的本地固定名 "input.csv")
    _orig_csv = kwargs["csv_path"]
    if _orig_csv and _orig_csv.startswith("bos:/"):
        _orig_csv = _orig_csv.rstrip("/").split("/")[-1]
    source_csv_name = Path(_orig_csv).stem or Path(csv_local).stem or "input"
    # src_bucket 优先 ctx input, 否则读环境变量 BOS_BUCKET
    src_bucket = ctx.input("src_bucket") or os.environ.get("BOS_BUCKET", "")
    # 推送日期 (与 build_tasks 内部使用的 push_date 保持一致,
    # 项目原则: 统一日期贯穿所有上传路径, 避免跨日运行日期漂移)
    push_date = datetime.now().strftime("%Y%m%d")

    check_info_info: Dict[str, Any] = {"skipped": True, "reason": "no check_info rows"}
    if check_info_rows and src_bucket:
        check_info_info = _upload_check_info_csv(
            check_rows=check_info_rows,
            source_csv_name=source_csv_name,
            src_bucket=src_bucket,
            ak=ak, sk=sk, endpoint=endpoint,
            push_date=push_date,
        )
    elif check_info_rows and not src_bucket:
        print("[前置处理] 警告: 有 %d 行 check_info 但未提供 src_bucket, 跳过上传"
              % len(check_info_rows))
        check_info_info = {
            "skipped": True,
            "reason": "no src_bucket (请配置 ctx.input('src_bucket') 或环境变量 BOS_BUCKET)",
            "row_count": len(check_info_rows),
        }

    # tasks 生成后, 清理已下载的本地 csv 和 tag 文件
    _remove_local_file(csv_local)
    _remove_local_file(tag_local)

    return {
        "source": "gt_push_prehandle",
        "component": "preprocess",
        "task_count": len(tasks),
        "tasks": tasks,  # 每个 task 内嵌 project 字段, 解析流程据此路由
        "check_info": check_info_info,  # check_info CSV 上传信息
        "status": "success",
    }


# ---------------------------------------------------------------------------
# 平台组件类
# ---------------------------------------------------------------------------

class GtPushPreprocessLauncher(PipelineComponent):
    """前置处理拆分：单 job，供平台 fan-out 调度 worker。"""

    def run(self, ctx: Any) -> Optional[Dict[str, Any]]:
        return {
            "source": "gt_push_prehandle",
            "component": "preprocess",
            "job_count": 1,
            "jobs": [{"job_index": 0}],
        }


class GtPushPreprocessWorker(PipelineComponent):
    """前置处理 Worker：执行 CSV + 标签匹配生成 tasks。"""

    def run(self, ctx: Any) -> Optional[Dict[str, Any]]:
        return _run_preprocess(ctx)


class GtPushPreprocessComponent(PipelineComponent):
    """前置处理编排：直接执行前置流程并返回 tasks JSON。

    输出的 tasks 可直接传给 component.py 的解析流水线作为输入。
    tasks 中每个元素内嵌 project 字段, 解析流程据此路由业务模块。
    """

    def run(self, ctx: Any) -> Optional[Dict[str, Any]]:
        print("[前置处理编排] csv=%s, tag_path=%s" % (
            ctx.input("csv_path") or "", ctx.input("tag_path") or ""))
        return _run_preprocess(ctx)


# ---------------------------------------------------------------------------
# CLI 入口 (本地测试)
# ---------------------------------------------------------------------------

if __name__ == "__main__":
    import argparse

    parser = argparse.ArgumentParser(description="GT 推送预处理 - 前置流程")
    parser.add_argument("--csv", required=True, help="输入 CSV 文件路径 (支持 bos:/ 链接)")
    parser.add_argument("--tag-path", default="", help="标签 JSON 文件路径 (支持 bos:/ 链接)")
    parser.add_argument("--ak", default="", help="BOS AK")
    parser.add_argument("--sk", default="", help="BOS SK")
    parser.add_argument("--endpoint", default="", help="BOS Endpoint")
    parser.add_argument("--output", "-o", default="", help="输出 tasks JSON 文件")
    args = parser.parse_args()

    # 构造简单的 ctx 对象
    class SimpleCtx:
        def __init__(self, args):
            self._args = args
        def input(self, name, default=None):
            mapping = {
                "csv_path": self._args.csv,
                "tag_path": self._args.tag_path,
                "ak": self._args.ak,
                "sk": self._args.sk,
                "endpoint": self._args.endpoint,
            }
            return mapping.get(name) or default

    ctx = SimpleCtx(args)
    result = _run_preprocess(ctx)

    if args.output:
        with open(args.output, "w", encoding="utf-8") as f:
            f.write(result["tasks"])
        print(f"tasks 已写入: {args.output}")
    else:
        print(result["tasks"])

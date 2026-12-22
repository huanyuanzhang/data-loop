#!/usr/bin/env python3
"""
GT 推送预处理 — 解析流水线组件

通过调用 run_pipeline() 函数接口执行解析流水线（下载 + 转换 + 推送）。
前置处理流水线请使用 preprocess_component.py，其输出的 tasks JSON 作为本组件输入。

平台组件配置:
    编排模式 (推荐，自动拆 job 并并行执行):
        entry_script: component.py
        class_name:   GtPushPipelineComponent

    拆分模式 (仅拆 job，交由平台 fan-out):
        entry_script: component.py
        class_name:   GtPushPipelineLauncher

    Worker 模式 (执行单个 job):
        entry_script: component.py
        class_name:   GtPushPipelineWorker

输入参数 JSON 示例:
    {
      "project": "three_d_fusion",
      "tasks": [ {"clip_name": "...", "clip_addr": "...", ...}, ... ],
      "dst_bucket": "adc-data-label-prod",
      "ak": "...", "sk": "...", "endpoint": "..."
    }

BOS 凭证通过环境变量注入: BOS_AK 或 BOS_ACCESS_KEY_ID / BOS_SK 或 BOS_SECRET_ACCESS_KEY / BOS_ENDPOINT / BOS_BUCKET
Ray CPU/内存资源由平台 ctx.resources.worker 下发；每个 Ray remote 只处理一个业务 task。
"""

from __future__ import annotations

import json
import os
import re
import sys
import importlib
import types
import traceback
import threading
from concurrent.futures import ThreadPoolExecutor, as_completed
from contextlib import contextmanager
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


# 业务模块列表 - 与 gt_push_prehandle/__init__.py 保持一致
# 新增业务模块时, 此处需同步追加 (Ray worker 通过 stub 包导入, 不会自动执行 __init__.py)
_BUSINESS_MODULES = (
    "three_d_fusion",
    "lane_bev_2d",
    "avm",
)


def _import_business_modules() -> None:
    """逐个 import 业务模块, 触发 @register 装饰器完成注册

    Ray worker 上 _ensure_package_context() 通过 stub ModuleType 注入 sys.modules,
    不会真正执行 gt_push_prehandle/__init__.py 的 import 语句,
    因此这里必须显式 import 每个业务模块, 否则注册表会缺失。
    """
    for _name in _BUSINESS_MODULES:
        try:
            __import__(f"gt_push_prehandle.{_name}")
        except ImportError as _e:
            print(f"警告: 业务模块 '{_name}' 导入失败: {_e}")


def _ensure_package_context() -> None:
    """Allow sibling modules to use package-relative imports when component.py is loaded as a script."""
    if PACKAGE_NAME in sys.modules:
        # 包已加载，确保业务模块已注册
        pkg = sys.modules[PACKAGE_NAME]
        if not getattr(pkg, "_modules_registered", False):
            _import_business_modules()
            pkg._modules_registered = True
        return
    module = types.ModuleType(PACKAGE_NAME)
    module.__file__ = str(REPO_ROOT / "__init__.py")
    module.__path__ = [str(REPO_ROOT)]  # type: ignore[attr-defined]
    module.__package__ = PACKAGE_NAME
    sys.modules[PACKAGE_NAME] = module
    # 导入业务模块触发注册 (与 __init__.py 等价, 见 _BUSINESS_MODULES)
    _import_business_modules()
    module._modules_registered = True


_ensure_repo_on_path()
_ensure_package_context()


def _load_run_pipeline():
    """Load run_pipeline lazily so Ray workers do not deserialize a package-scoped function reference."""
    _ensure_repo_on_path()
    _ensure_package_context()
    return importlib.import_module("common.runner").run_pipeline


def _load_base_config():
    """Load BaseConfig lazily."""
    _ensure_repo_on_path()
    _ensure_package_context()
    from common.base_config import BaseConfig, BosCredential
    return BaseConfig, BosCredential


TASKS_PER_JOB = 10
DEFAULT_OUTPUT_ROOT = Path(os.environ.get("PIPELINE_OUTPUT_ROOT", "/tmp/pipeline-platform/gt_push"))
DEFAULT_PLATFORM_WORKER_CPU = 2
DEFAULT_PLATFORM_WORKER_MEMORY_GB = 6.0

# 项目类型别名
PROJECT_ALIASES = {
    "three_d_fusion": "three_d_fusion",
    "3d_fusion": "three_d_fusion",
    "3df": "three_d_fusion",
    "avm": "avm",
}

_RAY_INIT_LOCK = threading.Lock()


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


def _as_bool(value: Any, default: bool = False) -> bool:
    if value is None:
        return default
    if isinstance(value, bool):
        return value
    if isinstance(value, (int, float)):
        return bool(value)
    return str(value).strip().lower() in {"1", "true", "yes", "on"}


def _as_int(value: Any, default: int) -> int:
    if value is None:
        return default
    return int(value)


def _first_non_empty(*values: Any) -> str:
    for value in values:
        if value is not None and str(value).strip():
            return str(value)
    return ""


def _resolve_project(ctx: Any) -> str:
    """解析项目类型：兼容历史入参 (当所有 task 均为同一 project 时仍可用)。"""
    # 优先从上游输出获取 project
    raw = ctx.input("project") or ctx.input("pipeline_type")
    if not raw:
        return ""
    key = str(raw).strip().lower()
    if key in PROJECT_ALIASES:
        return PROJECT_ALIASES[key]
    return str(raw).strip()


def _project_alias(name: str) -> str:
    """项目名别名归一化。"""
    if not name:
        return ""
    key = str(name).strip().lower()
    return PROJECT_ALIASES.get(key, str(name).strip())


def _parse_tasks_list(value: Any) -> List[Dict[str, Any]]:
    """解析 tasks 参数：支持 JSON 字符串、列表或上游输出引用。"""
    if value is None:
        return []
    if isinstance(value, str):
        try:
            return json.loads(value)
        except json.JSONDecodeError:
            return []
    if isinstance(value, list):
        return value
    return []


def _is_fan_out_context(ctx: Any) -> bool:
    """判断是否处于 fan-out 模式（平台已拆分 job）。"""
    return ctx.input("job_index") is not None


def _platform_worker_count(ctx: Any, default: int = 1) -> int:
    """从平台 ctx 获取 worker 数量。"""
    resources = ctx.resources
    if isinstance(resources, dict):
        workers = resources.get("worker")
        if isinstance(workers, dict):
            return workers.get("count", default)
        if isinstance(workers, int):
            return workers
    return default


def _platform_worker_cpu(ctx: Any, default: int = DEFAULT_PLATFORM_WORKER_CPU) -> int:
    """从平台 ctx.resources.worker 获取单 worker CPU 数 (兼容 numCpus / num_cpus)。"""
    resources = ctx.resources
    if isinstance(resources, dict):
        worker = resources.get("worker")
        if isinstance(worker, dict):
            value = worker.get("numCpus")
            if value is None:
                value = worker.get("num_cpus")
            if value is not None:
                return max(1, _as_int(value, default))
    return default


def _platform_worker_memory_gb(ctx: Any) -> float:
    """从平台 ctx.resources.worker 获取单 worker 内存 GB (兼容 memoryGb / memory_gb / memoryMb)。"""
    resources = ctx.resources
    if isinstance(resources, dict):
        worker = resources.get("worker")
        if isinstance(worker, dict):
            value = worker.get("memoryGb")
            if value is None:
                value = worker.get("memory_gb")
            if value is None:
                value = worker.get("memoryMb")
                if value is not None:
                    return max(0.0, float(value) / 1024.0)
            if value is not None:
                return max(0.0, float(value))
    return DEFAULT_PLATFORM_WORKER_MEMORY_GB


def _ray_remote_options(ctx: Any) -> Dict[str, Any]:
    """组装 Ray remote 资源选项: 平台配置优先, 缺省兜底 2C/6G。"""
    memory_bytes = int(_platform_worker_memory_gb(ctx) * 1024 * 1024 * 1024)
    return {
        "num_cpus": _platform_worker_cpu(ctx),
        "memory": memory_bytes,
        "num_gpus": 0,
    }


def _resource_summary(ctx: Any, job_workers: int) -> str:
    """生成资源摘要字符串。"""
    resources = ctx.resources
    if isinstance(resources, dict) and resources:
        return json.dumps(resources, ensure_ascii=False)
    return f"job_workers={job_workers}"


def _log_legacy_concurrency_parameters(ctx: Any) -> None:
    """检查并记录旧版并发参数。"""
    for param in ("workers", "job_workers"):
        if ctx.input(param) is not None:
            print(f"注意: 参数 '{param}' 已弃用，请使用 resources.worker.count")


# ---------------------------------------------------------------------------
# Job 拆分
# ---------------------------------------------------------------------------

def split_tasks_into_jobs(tasks: List[Dict[str, Any]], batch_size: int) -> List[List[Dict[str, Any]]]:
    """将 tasks 列表按 batch_size 拆分为多个 job。"""
    return [tasks[i:i + batch_size] for i in range(0, len(tasks), batch_size)]


# ---------------------------------------------------------------------------
# Ray Worker 执行
# ---------------------------------------------------------------------------

def _run_single_task(task: Dict[str, Any], project: str, ctx: Any) -> Dict[str, Any]:
    """执行单个 task 的解析流程。

    project 优先使用 task 自身的 project 字段, 缺省回落到入参 project (兼容旧调用)。
    """
    run_pipeline = _load_run_pipeline()
    BaseConfig, BosCredential = _load_base_config()

    # 优先使用 task 自带的 project 字段 (前置流程从 CSV 解析得到)
    task_project = _project_alias(task.get("project", "")) if isinstance(task, dict) else ""
    actual_project = task_project or project
    if not actual_project:
        raise ValueError(f"task 缺少 project 字段: clip={task.get('clip_name', '?')}")

    # 源凭证 (BOS_AK / BOS_SK / BOS_ENDPOINT)
    src_ak = _first_non_empty(
        ctx.input("ak"),
        os.environ.get("BOS_AK"),
        os.environ.get("BOS_ACCESS_KEY_ID"),
    )
    src_sk = _first_non_empty(
        ctx.input("sk"),
        os.environ.get("BOS_SK"),
        os.environ.get("BOS_SECRET_ACCESS_KEY"),
    )
    src_endpoint = ctx.input("endpoint") or os.environ.get("BOS_ENDPOINT", "https://bj.bcebos.com")

    # 目标凭证 (DST_BOS_* 优先, 缺省回落 src)
    dst_ak = _first_non_empty(
        ctx.input("dst_ak"),
        os.environ.get("DST_BOS_ACCESS_KEY_ID"),
        os.environ.get("DST_BOS_AK"),
        src_ak,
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
    # 目标 bucket (DST_BOS_BUCKET 优先, 缺省回落 BOS_DST_BUCKET / BOS_BUCKET)
    dst_bucket = _first_non_empty(
        ctx.input("dst_bucket"),
        os.environ.get("DST_BOS_BUCKET"),
        os.environ.get("BOS_DST_BUCKET"),
        os.environ.get("BOS_BUCKET"),
    )

    upload_base = ctx.input("upload_base") or ""
    work_dir = ctx.input("work_dir") or str(DEFAULT_OUTPUT_ROOT)
    dry_run = _as_bool(ctx.input("dry_run"))

    # 推送日期: 优先从 task.date 取, 缺省回落空 (apply_project 内部用今天)
    push_date = str(task.get("date", "")).strip() if isinstance(task, dict) else ""

    # 构建 BaseConfig (src 和 dst 使用各自独立的凭证)
    src = BosCredential(ak=src_ak, sk=src_sk, endpoint=src_endpoint)
    dst = BosCredential(ak=dst_ak, sk=dst_sk, endpoint=dst_endpoint)
    base_config = BaseConfig(
        src=src,
        dst=dst,
        project=actual_project,
        dst_bucket=dst_bucket,
        work_dir=work_dir,
        dry_run=dry_run,
        push_date=push_date,
    )
    if upload_base:
        base_config.unzip_upload_base = upload_base

    # 打印 AK (脱敏) - 确认 src/dst 是否用了不同账号
    def _mask(v: str) -> str:
        if not v:
            return "(empty)"
        if len(v) <= 8:
            return "*" * len(v)
        return f"{v[:4]}{'*' * (len(v) - 8)}{v[-4:]}"

    print(f"[{task.get('clip_name', '?')}] AK 解析:")
    print(f"  源 AK:  {_mask(src_ak)}  endpoint: {src_endpoint}")
    print(f"  目标 AK: {_mask(dst_ak)}  endpoint: {dst_endpoint}")
    print(f"  目标 bucket: {dst_bucket or '(empty, 推送将被跳过)'}")
    print(f"  推送日期: {push_date or '(今天)'}")

    # 调用 run_pipeline，传入 tasks 列表（单个 task）
    results = run_pipeline(
        project=actual_project,
        base_config=base_config,
        tasks=[task],
    )

    # 返回第一个结果
    if results:
        return results[0]
    return {"status": "failed", "error": "no result returned"}


def _run_job_with_ray_works(ctx: Any, project: str, job_index: int, tasks: List[Dict[str, Any]]) -> Dict[str, Any]:
    """使用 Ray 并行执行 job 内的 tasks。"""
    try:
        import ray
    except ImportError:
        print("Ray 未安装，使用串行模式")
        return _run_job_serial(ctx, project, job_index, tasks)

    with _RAY_INIT_LOCK:
        if not ray.is_initialized():
            ray.init(ignore_reinit_error=True, logging_level="WARNING")

    remote_options = _ray_remote_options(ctx)
    print(f"提交 Ray works: job={job_index}, task_count={len(tasks)}, resources={remote_options}")
    remote_fn = ray.remote(_run_single_task).options(**remote_options)

    futures = [remote_fn.remote(task, project, ctx) for task in tasks]
    results = ray.get(futures)

    success_count = sum(1 for r in results if r.get("status") == "success")
    failed_count = len(results) - success_count

    return {
        "job_index": job_index,
        "project": project,
        "date": _pick_job_date(tasks, results),  # ⭐ 推送日期
        "task_count": len(tasks),
        "success_count": success_count,
        "failed_count": failed_count,
        "results": results,
    }


def _run_job_serial(ctx: Any, project: str, job_index: int, tasks: List[Dict[str, Any]]) -> Dict[str, Any]:
    """串行执行 job 内的 tasks（Ray 不可用时的降级方案）。"""
    results = [_run_single_task(task, project, ctx) for task in tasks]
    success_count = sum(1 for r in results if r.get("status") == "success")
    failed_count = len(results) - success_count

    return {
        "job_index": job_index,
        "project": project,
        "date": _pick_job_date(tasks, results),  # ⭐ 推送日期
        "task_count": len(tasks),
        "success_count": success_count,
        "failed_count": failed_count,
        "results": results,
    }


def _first_task_meta(tasks: List[Dict[str, Any]]) -> Dict[str, str]:
    """从 tasks 第一条数据提取本次运行的项目与日期 (供下游 postprocess 读取)。

    解析流程平台组件只透传 {date, project} 两个字段, 其他统计/聚合
    结果不再向上层暴露 (下游 postprocess 仅从 ctx.upstream_outputs 解析 project/date)。
    """
    if not tasks:
        return {"project": "", "date": ""}
    first = tasks[0] if isinstance(tasks[0], dict) else {}
    return {
        "project": str(first.get("project", "")).strip(),
        "date": str(first.get("date", "")).strip(),
    }


def _pick_job_date(tasks: List[Dict[str, Any]],
                   results: List[Dict[str, Any]]) -> str:
    """从 job 内的 tasks/results 中挑选一个统一的 date 字符串 (YYYYMMDD)。
    优先级:
      1. 第一个 task.date (preprocess 已注入)
      2. 第一个 result.push_addr 中 od_gt_data 段后的日期
      3. 第一个 result.date
      4. 空字符串 (由调用方兜底为今天)
    """
    # 1. task.date
    for t in tasks or []:
        if isinstance(t, dict):
            d = str(t.get("date", "")).strip()
            if d:
                return d
    # 2. push_addr 解析
    for r in results or []:
        if not isinstance(r, dict):
            continue
        push_addr = str(r.get("push_addr", "")).strip()
        if push_addr:
            m = re.search(r"od_gt_data/(\d{8})", push_addr)
            if m:
                return m.group(1)
        # 3. result.date
        d = str(r.get("date", "")).strip()
        if d:
            return d
    return ""


# ---------------------------------------------------------------------------
# 平台组件类
# ---------------------------------------------------------------------------

class GtPushPipelineComponent(PipelineComponent):
    """编排组件：自动拆 job，并在每个 job 内按 work 并行执行 task。"""

    def run(self, ctx: Any) -> Optional[Dict[str, Any]]:
        # 兼容: 当上游未给 tasks 但给了 project 时, 仍允许使用 project 兜底
        default_project = _resolve_project(ctx)

        tasks = _parse_tasks_list(ctx.input("tasks"))
        _log_legacy_concurrency_parameters(ctx)

        # 校验每个 task 携带 project (前置流程已从 CSV 解析)
        missing_project = [t.get("clip_name", "?") for t in tasks
                           if isinstance(t, dict) and not _project_alias(t.get("project", ""))]
        if missing_project and not default_project:
            raise ValueError(
                f"以下 task 缺少 project 字段 (CSV 必须包含 project 列): {missing_project[:5]}"
            )
        # 缺 project 的 task 兜底使用 default_project
        if missing_project:
            for t in tasks:
                if isinstance(t, dict) and not _project_alias(t.get("project", "")):
                    t["project"] = default_project

        # 统计涉及的 project 类型
        project_set = sorted({_project_alias(t.get("project", "")) for t in tasks if isinstance(t, dict)})
        print(f"GT推送: 接收 {len(tasks)} 个 task, 涉及项目: {project_set}")

        if _is_fan_out_context(ctx):
            shard_index = ctx.input("job_index")
            if shard_index is None:
                raise ValueError("fan-out mode requires parameter 'job_index'")
            resource_summary = _resource_summary(ctx, _platform_worker_count(ctx, 1))
            print("GT推送分片: shard_index=%d, task_count=%d, projects=%s, resources=%s" % (
                _as_int(shard_index, 0),
                len(tasks),
                project_set,
                resource_summary,
            ))
            _run_job_with_ray_works(ctx, default_project, _as_int(shard_index, 0), tasks)
            # ⭐ fan-out 分支也仅透传本次运行的项目与日期
            return _first_task_meta(tasks)

        batch_size = _as_int(ctx.input("tasks_per_job"), TASKS_PER_JOB)
        jobs = split_tasks_into_jobs(tasks, batch_size)
        job_workers = min(len(jobs), _platform_worker_count(ctx, len(jobs)))
        resource_summary = _resource_summary(ctx, job_workers)
        print("GT推送编排: total_tasks=%d, job_count=%d, tasks_per_job=%d, job_workers=%d, projects=%s, resources=%s" % (
            len(tasks),
            len(jobs),
            batch_size,
            job_workers,
            project_set,
            resource_summary,
        ))

        job_results: List[Dict[str, Any]] = []
        failed_jobs: List[Dict[str, Any]] = []
        with ThreadPoolExecutor(max_workers=job_workers) as pool:
            future_map = {
                pool.submit(_run_job_with_ray_works, ctx, project, job_index, job_tasks): job_index
                for job_index, job_tasks in enumerate(jobs)
            }
            for future in as_completed(future_map):
                job_index = future_map[future]
                try:
                    result = future.result()
                    job_results.append(result)
                    print("job %d 完成: %d 个 task" % (job_index, result["task_count"]))
                except Exception as error:
                    error_traceback = traceback.format_exc()
                    print(f"job {job_index} 失败: {error}")
                    failed_jobs.append(
                        {
                            "job_index": job_index,
                            "task_count": len(jobs[job_index]),
                            "status": "failed",
                            "error": str(error),
                            "traceback": error_traceback,
                        }
                    )

        job_results.sort(key=lambda item: item["job_index"])
        failed_jobs.sort(key=lambda item: item["job_index"])
        if failed_jobs:
            failure_details = "\n\n".join(
                f"job {item['job_index']} failed: {item['error']}\n{item['traceback']}"
                for item in failed_jobs
            )
            raise RuntimeError(f"{len(failed_jobs)}/{len(jobs)} jobs failed\n{failure_details}")

        # ---- 各 job 仅统计 task_count / success_count / failed_count, 顶层不再返回 scene 聚合 ----

        # ⭐ 顶层仅透传本次运行的项目与日期, 供下游 postprocess 读取
        return _first_task_meta(tasks)


class GtPushPipelineLauncher(PipelineComponent):
    """解析流水线拆分：按 tasks_per_job 拆 job，供平台 fan-out 调度 worker。"""

    def run(self, ctx: Any) -> Optional[Dict[str, Any]]:
        project = _resolve_project(ctx)
        tasks = _parse_tasks_list(ctx.input("tasks"))
        batch_size = _as_int(ctx.input("tasks_per_job"), TASKS_PER_JOB)
        jobs = split_tasks_into_jobs(tasks, batch_size)

        print("GT推送拆分: project=%s, total_tasks=%d, job_count=%d" % (project, len(tasks), len(jobs)))

        # ⭐ 顶层仅透传本次运行的项目与日期, 供下游 postprocess 读取
        return _first_task_meta(tasks)


class GtPushPipelineWorker(PipelineComponent):
    """解析流水线 Worker：执行单个 job 内的 tasks。"""

    def run(self, ctx: Any) -> Optional[Dict[str, Any]]:
        project = _resolve_project(ctx)
        tasks = _parse_tasks_list(ctx.input("tasks"))
        shard_index = _as_int(ctx.input("job_index"), 0)

        batch_size = _as_int(ctx.input("tasks_per_job"), TASKS_PER_JOB)
        jobs = split_tasks_into_jobs(tasks, batch_size)
        if shard_index >= len(jobs):
            raise ValueError(f"job_index {shard_index} out of range (total {len(jobs)} jobs)")
        job_tasks = jobs[shard_index]

        resource_summary = _resource_summary(ctx, 1)
        print("GT推送Worker: project=%s, job_index=%d, task_count=%d, resources=%s" % (
            project, shard_index, len(job_tasks), resource_summary))

        _run_job_with_ray_works(ctx, project, shard_index, job_tasks)

        # ⭐ 顶层仅透传本次运行的项目与日期, 供下游 postprocess 读取
        return _first_task_meta(tasks)


# ---------------------------------------------------------------------------
# CLI 入口 (本地测试)
# ---------------------------------------------------------------------------

if __name__ == "__main__":
    import argparse

    parser = argparse.ArgumentParser(description="GT 推送预处理 - 解析流程")
    parser.add_argument("--project", default="three_d_fusion", help="项目类型")
    parser.add_argument("--tasks", required=True, help="tasks JSON 文件路径")
    parser.add_argument("--ak", default="", help="BOS AK")
    parser.add_argument("--sk", default="", help="BOS SK")
    parser.add_argument("--endpoint", default="", help="BOS Endpoint")
    parser.add_argument("--dst-bucket", default="", help="目标 bucket")
    parser.add_argument("--upload-base", default="", help="上传路径模板")
    parser.add_argument("--work-dir", default="", help="工作目录")
    parser.add_argument("--dry-run", action="store_true", help="试运行")
    args = parser.parse_args()

    # 加载 tasks
    with open(args.tasks, "r", encoding="utf-8") as f:
        tasks = json.load(f)

    # 构造简单的 ctx 对象
    class SimpleCtx:
        def __init__(self, args, tasks):
            self._args = args
            self._tasks = tasks
            self.resources = {}
        def input(self, name, default=None):
            mapping = {
                "project": self._args.project,
                "tasks": self._tasks,
                "ak": self._args.ak,
                "sk": self._args.sk,
                "endpoint": self._args.endpoint,
                "dst_bucket": self._args.dst_bucket,
                "upload_base": self._args.upload_base,
                "work_dir": self._args.work_dir,
                "dry_run": self._args.dry_run,
            }
            return mapping.get(name) or default

    ctx = SimpleCtx(args, tasks)

    # 直接执行所有 tasks
    result = _run_job_serial(ctx, args.project, 0, tasks)
    print(json.dumps(result, ensure_ascii=False, indent=2))

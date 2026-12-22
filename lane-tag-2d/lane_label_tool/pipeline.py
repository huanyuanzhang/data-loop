#!/usr/bin/env python3
"""管线执行模块 — 管理从 BOS 目录下载到 BEV clip 生成的完整流水线。

新流程（无 db3 解析/对齐，只需输入 BOS 下载地址）：
1. 探测 BOS 目录一级子目录，按两种情况处理：
   - 情况 1（含 ins_data_bev / localization_bev / localization_v2_bev）：下载
     calibration / front_wide_camera / ins_data_bev / localization_bev /
     localization_v2_bev / ins_data / localization / localization_v2 / frames，
     直接对 BEV 全图切分 clip
   - 情况 2（不含 BEV 目录）：下载 front_long_lidar / frames / calibration /
     front_wide_camera / ins_data / localization / localization_v2，先生成两套
     BEV 全图，再切分 clip
2. 基于位姿轨迹按 200m 切 clip，并从 BEV 整图裁剪每个 clip 的底图

数据布局以 ins_data_bev 是否存在区分新旧：新数据图层为
ins_data(ins_data_bev) / localization(localization_bev)；历史数据沿用
localization_bev / localization_v2_bev 目录，仅图层改名展示。

管线任务在后台线程池中并行执行，状态持久化到 JSON 文件。
"""
from __future__ import annotations

import json
import logging
import shutil
import threading
import time
import traceback
import uuid
from concurrent.futures import ThreadPoolExecutor
from dataclasses import asdict, dataclass, field
from datetime import datetime, timezone
from pathlib import Path

logger = logging.getLogger(__name__)

# ---------------------------------------------------------------------------
# 管线步骤及其预估耗时占比（用于进度条）
# ---------------------------------------------------------------------------
#: 情况 1（BOS 已含 BEV 全图）：下载 → 切分
STEPS_WITH_BEV = [
    ("downloading", "下载 BOS 目录",   0.55),
    ("clipping",    "BEV 切分 clip",   0.40),
    ("done",        "完成",            0.05),
]

#: 情况 2（原始数据）：下载 → 生成全图 → 切分
STEPS_RAW = [
    ("downloading", "下载 BOS 目录",   0.30),
    ("building",    "生成 BEV 全图",   0.40),
    ("clipping",    "BEV 切分 clip",   0.25),
    ("done",        "完成",            0.05),
]

#: 下载数据时需要清理的本地子目录（含 BOS 原始数据与后续生成产物，每次全部重下重切）
_BOS_DATA_SUBDIRS = (
    "calibration",
    "front_wide_camera",
    "front_long_lidar",
    "ins_data",
    "localization",
    "localization_v2",
    "ins_data_bev",
    "localization_bev",
    "localization_v2_bev",
    "frames",
    "clips_200x100",
    "GT_HDMAP_V3",
)


@dataclass
class PipelineTask:
    """单个管线任务。"""
    task_id: str = ""
    pingcode: str = ""  # 已弃用，仅兼容历史任务文件
    bos_path: str = ""
    clip_name: str = ""  # 取 BOS 路径最后一个子目录名
    mode: int = 1  # 1=BOS 已含 BEV 全图(直接切分) 2=原始数据(先生成全图再切分)
    status: str = "pending"
    progress: float = 0.0
    message: str = ""
    error: str | None = None
    output_dir: str = ""
    clip_count: int = 0
    created_at: str = ""
    finished_at: str | None = None
    log_file: str = ""
    _cancelled: bool = field(default=False, repr=False)

    def to_dict(self) -> dict:
        d = asdict(self)
        d.pop("_cancelled", None)
        return d

    @staticmethod
    def from_dict(d: dict) -> PipelineTask:
        d = dict(d)
        d.pop("_cancelled", None)
        d.pop("pose_source", None)  # 兼容历史任务文件
        return PipelineTask(**d)

    def cancel(self):
        self._cancelled = True

    def is_cancelled(self) -> bool:
        return self._cancelled


class PipelineManager:
    """管理所有管线任务（后台线程池并行执行）。"""

    DEFAULT_MAX_WORKERS = 8  # 默认并行任务数

    def __init__(
        self,
        work_dir: Path,
        project_root: str = "",
        calib_dir: str = "",
        max_workers: int = 0,
    ):
        self.work_dir = Path(work_dir)
        self.pipeline_dir = self.work_dir / ".pipeline"
        self.pipeline_dir.mkdir(parents=True, exist_ok=True)

        self.project_root = project_root or str(Path(__file__).resolve().parent.parent)
        self.calib_dir = calib_dir or str(
            Path(self.project_root).parent / "send_label_4_collect" / "calib"
        )
        self.max_workers = max_workers or self.DEFAULT_MAX_WORKERS

        self._tasks: dict[str, PipelineTask] = {}
        self._lock = threading.Lock()
        self._pool: ThreadPoolExecutor | None = None
        self._running = False

        self._load_tasks()

    # ------------------------------------------------------------------
    # 持久化
    # ------------------------------------------------------------------

    @property
    def _tasks_file(self) -> Path:
        return self.pipeline_dir / "tasks.json"

    def _load_tasks(self) -> None:
        if self._tasks_file.exists():
            try:
                data = json.loads(self._tasks_file.read_text())
                for d in data:
                    task = PipelineTask.from_dict(d)
                    # 重启后将 running 状态标记为 error
                    if task.status not in ("done", "error", "cancelled"):
                        task.status = "error"
                        task.error = "服务重启，任务中断"
                    self._tasks[task.task_id] = task
            except Exception:
                logger.warning("无法加载历史任务文件")

    def _save_tasks(self) -> None:
        self.pipeline_dir.mkdir(parents=True, exist_ok=True)
        data = [t.to_dict() for t in self._tasks.values()]
        self._tasks_file.write_text(json.dumps(data, ensure_ascii=False, indent=2))

    # ------------------------------------------------------------------
    # 公共 API
    # ------------------------------------------------------------------

    def submit(self, bos_path: str) -> PipelineTask:
        """提交新任务，返回 task 对象。clip_name 取 BOS 路径最后一个子目录。"""
        from lane_label_tool.nnmap_adapter import dataset_name_from_bos_path

        task = PipelineTask(
            task_id=uuid.uuid4().hex[:12],
            bos_path=bos_path,
            clip_name=dataset_name_from_bos_path(bos_path),
            status="pending",
            message="等待执行",
            created_at=datetime.now(timezone.utc).isoformat(),
            log_file=str(self.pipeline_dir / f"{uuid.uuid4().hex[:12]}.log"),
        )
        task.log_file = str(self.pipeline_dir / f"{task.task_id}.log")
        with self._lock:
            self._tasks[task.task_id] = task
            self._save_tasks()
        self._ensure_pool()
        # 提交到线程池执行
        self._pool.submit(self._run_task_wrapper, task)
        logger.info("任务已提交: %s [%s] %s (并行数: %d)",
                    task.task_id, task.clip_name, bos_path, self.max_workers)
        return task

    def get_status(self, task_id: str) -> dict | None:
        with self._lock:
            task = self._tasks.get(task_id)
        return task.to_dict() if task else None

    def list_tasks(self) -> list[dict]:
        with self._lock:
            return [t.to_dict() for t in self._tasks.values()]

    def cancel_task(self, task_id: str) -> bool:
        with self._lock:
            task = self._tasks.get(task_id)
            if task is None:
                return False
            if task.status in ("done", "error", "cancelled"):
                return False
            task.cancel()
            task.status = "cancelled"
            task.message = "已取消"
            task.finished_at = datetime.now(timezone.utc).isoformat()
            self._save_tasks()
            return True

    def get_log(self, task_id: str) -> str:
        with self._lock:
            task = self._tasks.get(task_id)
        if task is None:
            return ""
        log_path = Path(task.log_file)
        if log_path.exists():
            return log_path.read_text(errors="replace")
        return ""

    def get_output_dir(self, task_id: str) -> str | None:
        with self._lock:
            task = self._tasks.get(task_id)
        if task and task.output_dir:
            return task.output_dir
        return None

    # ------------------------------------------------------------------
    # 后台线程池
    # ------------------------------------------------------------------

    def _ensure_pool(self) -> None:
        """确保线程池已创建。"""
        if self._pool is not None:
            return
        self._running = True
        self._pool = ThreadPoolExecutor(
            max_workers=self.max_workers,
            thread_name_prefix="pipeline-worker",
        )
        logger.info("线程池已创建: max_workers=%d", self.max_workers)

    def _run_task_wrapper(self, task: PipelineTask) -> None:
        """线程池任务包装器，捕获异常防止线程退出。"""
        try:
            if task.is_cancelled():
                return
            self._run_task(task)
        except Exception as e:
            logger.error("任务 %s 执行异常: %s", task.task_id, e)
            with self._lock:
                task.status = "error"
                task.error = str(e)
                task.finished_at = datetime.now(timezone.utc).isoformat()
                self._save_tasks()

    def _update_task(self, task: PipelineTask, **kwargs) -> None:
        with self._lock:
            for k, v in kwargs.items():
                setattr(task, k, v)
            self._save_tasks()

    def _run_task(self, task: PipelineTask) -> None:
        """在后台线程中执行完整管线。"""
        log_handler = logging.FileHandler(task.log_file, encoding="utf-8")
        log_handler.setFormatter(logging.Formatter("%(asctime)s [%(levelname)s] %(message)s", "%H:%M:%S"))
        task_logger = logging.getLogger(f"pipeline.{task.task_id}")
        task_logger.addHandler(log_handler)
        task_logger.setLevel(logging.INFO)

        cumulative_progress = 0.0
        task_start = time.time()

        task_logger.info("=" * 60)
        task_logger.info("管线开始: %s %s", task.clip_name or task.task_id, task.bos_path)
        task_logger.info("=" * 60)

        try:
            # 步骤表初始为情况 1；下载步骤探测出 mode=2 时切换为含"生成全图"的步骤表
            steps = STEPS_WITH_BEV
            step_index = 0
            while step_index < len(steps):
                step_name, step_label, step_weight = steps[step_index]
                if task.is_cancelled():
                    self._update_task(task, status="cancelled", message="已取消")
                    return

                self._update_task(
                    task,
                    status=step_name if step_name != "done" else "done",
                    message=step_label,
                    progress=cumulative_progress,
                )

                step_start = time.time()
                task_logger.info("[步骤] %s 开始...", step_label)

                if step_name == "downloading":
                    prepared_root = self._step_download(task, task_logger)
                    # mode=2 (原始数据) -> 切换步骤表，插入"生成 BEV 全图"步骤
                    if task.mode == 2:
                        steps = STEPS_RAW
                    cumulative_progress = steps[step_index][2]

                elif step_name == "building":
                    self._step_build_bev(task, prepared_root, task_logger)
                    cumulative_progress += step_weight

                elif step_name == "clipping":
                    clip_count = self._step_gen_clips(task, prepared_root, task_logger)
                    cumulative_progress += step_weight

                elif step_name == "done":
                    cumulative_progress += step_weight

                step_elapsed = time.time() - step_start
                task_logger.info("[步骤] %s 完成 (%.1fs)", step_label, step_elapsed)
                step_index += 1

            total_elapsed = time.time() - task_start
            self._update_task(
                task,
                status="done",
                progress=1.0,
                message=f"完成 ({task.clip_count} clips)",
                finished_at=datetime.now(timezone.utc).isoformat(),
            )
            task_logger.info("=" * 60)
            task_logger.info("管线完成: %d clips, 总耗时 %.1fs", task.clip_count, total_elapsed)
            task_logger.info("=" * 60)

        except Exception as exc:
            tb = traceback.format_exc()
            # 提取关键报错位置（最后 3 行 traceback，含文件名+行号+代码）
            tb_lines = tb.strip().split('\n')
            # 取最后 6 行（3 个 frame，每个 frame 2 行：位置 + 代码）
            key_lines = tb_lines[-6:] if len(tb_lines) > 6 else tb_lines
            error_detail = '\n'.join(key_lines)

            self._update_task(
                task,
                status="error",
                error=f"{exc}\n\n{error_detail}",
                message=f"失败: {exc}",
                finished_at=datetime.now(timezone.utc).isoformat(),
            )
            task_logger.error("管线失败:\n%s", tb)
            logger.error("任务 %s 失败:\n%s", task.task_id, tb)

        finally:
            log_handler.close()
            task_logger.removeHandler(log_handler)

    # ------------------------------------------------------------------
    # 管线步骤实现
    # ------------------------------------------------------------------

    def get_prepared_root(self, bos_path: str) -> Path:
        """数据集本地目录：prepared/{clip_name}，clip_name 取 BOS 路径最后一级。

        目录名不含其它标识，下载前凭该目录是否存在即可判断缓存命中。
        """
        from lane_label_tool.nnmap_adapter import dataset_name_from_bos_path

        clip_name = dataset_name_from_bos_path(bos_path)
        if not clip_name:
            raise ValueError(f'无法从 BOS 路径解析 clip 名称: {bos_path}')
        return self.work_dir / "prepared" / clip_name

    def local_dataset_mode(self, bos_path: str) -> int | None:
        """本地数据集已缓存时，遍历已下载子目录判定情况(1/2)；未缓存返回 None。

        情况 1: 含 ins_data_bev / localization_bev / localization_v2_bev
                （已有 BEV 全图，直接切 clip）
        情况 2: 仅原始数据（需先生成全图再切 clip）
        """
        from lane_label_tool.nnmap_adapter import BEV_SUBDIR_NAMES

        prepared_root = self.get_prepared_root(bos_path)
        if not (prepared_root.exists() and any(prepared_root.iterdir())):
            return None
        subdirs = {p.name for p in prepared_root.iterdir() if p.is_dir()}
        has_bev = any(name in subdirs for name in BEV_SUBDIR_NAMES)
        return 1 if has_bev else 2

    def _step_download(self, task: PipelineTask, tlog: logging.Logger) -> Path:
        """探测 BOS 子目录判定情况(1/2)，删除本地旧数据后重新下载。"""
        from lane_label_tool.nnmap_adapter import (
            download_dataset_from_bos,
            inspect_bos_dataset,
        )

        prepared_root = self.get_prepared_root(task.bos_path)

        # 无条件删除本地已有的数据子目录（含 BOS 原始数据、clips_200x100、GT_HDMAP_V3），
        # 确保每次都重新下载并重新切 clip
        if prepared_root.exists():
            for sub in _BOS_DATA_SUBDIRS:
                sub_path = prepared_root / sub
                if sub_path.exists():
                    shutil.rmtree(sub_path, ignore_errors=True)
                    tlog.info("[下载] 已删除旧数据目录: %s", sub_path)

        # 探测 BOS 一级子目录，判定情况并确定下载清单
        check = inspect_bos_dataset(task.bos_path)
        if not check["ok"]:
            raise RuntimeError(
                f"BOS 目录校验失败: {check['error'] or '未知错误'}"
            )
        task.mode = int(check["mode"])
        subdirs = check["subdirs_to_download"]
        tlog.info("[校验] BOS 子目录: %s -> 情况 %d",
                  ", ".join(check["subdirs"]), task.mode)
        if check["missing"]:
            tlog.warning("[校验] BOS 缺少非必需子目录: %s", ", ".join(check["missing"]))
        tlog.info("[下载] 清单: %s", ", ".join(subdirs))

        tlog.info("[下载] 开始: %s", task.bos_path)
        tlog.info("[下载] 目标: %s", prepared_root)

        # 下载进度回调 -> 更新任务状态
        _last_update = [0.0]  # 避免过于频繁更新

        def _on_progress(downloaded, total):
            now = time.time()
            if now - _last_update[0] < 2:  # 每 2 秒更新一次
                return
            _last_update[0] = now
            pct = downloaded / total if total > 0 else 0
            self._update_task(
                task,
                progress=pct * 0.30,  # 下载步骤占总进度 30%
                message=f"下载中 {pct*100:.0f}% ({downloaded/1e6:.0f}/{total/1e6:.0f} MB)",
            )

        stats = download_dataset_from_bos(
            task.bos_path,
            prepared_root,
            subdirs=subdirs,
            progress_callback=_on_progress,
            cancel_check=task.is_cancelled,
        )
        tlog.info("[下载] 完成: %d 个文件 (%.1f MB)，跳过缓存 %d 个",
                  stats["downloaded"], stats["total_bytes"] / 1e6, stats["skipped"])
        if stats["missing_subdirs"]:
            tlog.warning("[下载] 缺失子目录: %s", ", ".join(stats["missing_subdirs"]))
        task.output_dir = str(prepared_root)
        return prepared_root

    def _step_build_bev(self, task: PipelineTask, prepared_root: Path,
                        tlog: logging.Logger) -> None:
        """情况 2：从原始数据生成两套 BEV 全图（目录命名随数据布局）。"""
        from lane_label_tool.nnmap_adapter import build_bev_full_maps

        tlog.info("[全图生成] 开始: %s", prepared_root)
        built = build_bev_full_maps(self.project_root, prepared_root)
        for stem, png_path in built.items():
            tlog.info("[全图生成] %s -> %s", stem, png_path)

    def _step_gen_clips(self, task: PipelineTask, prepared_root: Path, tlog: logging.Logger) -> int:
        """切分 clip：对两套全图分别切分（来源随数据布局），
        每个 clip 目录含各来源的 {source}_bev.png / {source}_lanes.json。
        """
        from lane_label_tool.nnmap_adapter import run_gen_bev_clips

        clips_root = prepared_root / "clips_200x100"
        tlog.info("[Clip生成] 开始: %s -> %s", prepared_root, clips_root)
        manifest = run_gen_bev_clips(
            self.project_root,
            prepared_root,
            clips_root,
        )
        if manifest is None:
            tlog.warning("[Clip生成] 无可用 BEV 全图，跳过切分")
            task.clip_count = 0
            task.output_dir = str(prepared_root)
            return 0
        clip_count = int(manifest["clip_count"])
        tlog.info("[Clip生成] 完成: %d 个 clip", clip_count)
        task.clip_count = clip_count
        task.output_dir = str(prepared_root)
        return clip_count


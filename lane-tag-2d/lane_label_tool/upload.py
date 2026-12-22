#!/usr/bin/env python3
"""BOS 上传模块 — 将本地标注数据集推送到百度 BOS。

上传内容按 {本地路径}/upload_config.json 的 data_type 决定：
- 无配置文件 / data_type=clip：上传整个 clips_200x100/（保留相对目录结构）
- data_type=ins_data：仅上传 ins_data_bev/{父目录名}.json（扁平 key）
- data_type=localization：仅上传 localization_bev/{父目录名}.json（扁平 key）

BOS key 组装：{bos_prefix}/{用户 prefix}/{数据集名}/{内容相对 key}
- clip 类型 rel_key 形如 clips_200x100/clip_0000/lanes.json（保留结构）
- 单文件类型 rel_key 恒为 {父目录名}.json（ins_data 与 localization 推同一前缀
  会互相覆盖 {父目录名}.json，属预期行为，任务日志中留痕提示）

上传任务在后台线程池中并行执行（默认 3 路），状态持久化到
{work_dir}/.upload/tasks.json，日志写入 {work_dir}/.upload/{task_id}.log。
服务重启后未完成任务标记为 error（与 pipeline 语义一致）。
"""
from __future__ import annotations

import json
import logging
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
# 上传计划（纯函数层，无状态）
# ---------------------------------------------------------------------------

#: upload_config.json 中允许的 data_type 集合
VALID_DATA_TYPES = ('clip', 'ins_data', 'localization')

#: data_type=ins_data/localization 时对应的源目录（仅上传其下的 {父目录名}.json）
SINGLE_FILE_SOURCES = {
    'ins_data': 'ins_data_bev',
    'localization': 'localization_bev',
}

UPLOAD_CONFIG_NAME = 'upload_config.json'

#: 不上传的派生缓存目录（lane_label_tool 本地生成，非数据集内容）
EXCLUDED_DIR_NAMES = frozenset({'viewer_frames', 'cache'})


@dataclass
class UploadPlan:
    """一次上传的文件清单与目标信息（提交时构造，执行时重建）。"""
    dataset_name: str
    data_type: str
    source_root: Path
    files: list = field(default_factory=list)   # [(本地路径 Path, 相对 key str)]
    total_bytes: int = 0

    @property
    def file_count(self) -> int:
        return len(self.files)


def _dataset_name(local_path: str) -> str:
    """取本地路径最后一级作为数据集名（兼容 Windows/Linux 分隔符）。"""
    normalized = str(local_path).replace('\\', '/').rstrip('/')
    return normalized.rsplit('/', 1)[-1] if normalized else ''


def load_data_type(local_root: Path) -> str:
    """读取 upload_config.json 的 data_type；文件不存在默认 'clip'。

    抛 ValueError 带明确原因（解析失败 / data_type 非法）。
    """
    config_path = Path(local_root) / UPLOAD_CONFIG_NAME
    if not config_path.is_file():
        return 'clip'
    try:
        config = json.loads(config_path.read_text(encoding='utf-8'))
    except (OSError, ValueError) as exc:
        raise ValueError(f'{UPLOAD_CONFIG_NAME} 解析失败: {exc}') from exc
    if not isinstance(config, dict):
        raise ValueError(f'{UPLOAD_CONFIG_NAME} 内容必须是 JSON 对象')
    data_type = str(config.get('data_type', '') or '').strip()
    if data_type not in VALID_DATA_TYPES:
        raise ValueError(
            f'data_type 无效: {data_type!r} (允许 {" / ".join(VALID_DATA_TYPES)})'
        )
    return data_type


def _is_excluded(rel_key: str) -> bool:
    """相对 key 的任一路径段命中排除目录名则跳过（如 viewer_frames/）。"""
    return any(part in EXCLUDED_DIR_NAMES for part in rel_key.split('/'))


def _build_dir_plan(local_root: Path, dataset_name: str, data_type: str) -> UploadPlan:
    """clip 类型：上传 clips_200x100/ 全部文件，rel_key 保留目录结构。"""
    clips_root = local_root / 'clips_200x100'
    if not clips_root.is_dir():
        raise ValueError(f'clips_200x100 目录不存在: {clips_root}')
    files: list[tuple[Path, str]] = []
    total_bytes = 0
    for path in sorted(clips_root.rglob('*')):
        if not path.is_file():
            continue
        rel_key = path.relative_to(local_root).as_posix()
        if _is_excluded(rel_key):
            continue
        files.append((path, rel_key))
        total_bytes += path.stat().st_size
    if not files:
        raise ValueError(f'clips_200x100 目录为空: {clips_root}')
    return UploadPlan(dataset_name, data_type, local_root, files, total_bytes)


def _build_single_file_plan(local_root: Path, dataset_name: str, data_type: str) -> UploadPlan:
    """ins_data/localization 类型：仅上传 {源目录}/{父目录名}.json，rel_key 恒为 {父目录名}.json。"""
    source_dir = SINGLE_FILE_SOURCES[data_type]
    lane_file = local_root / source_dir / f'{dataset_name}.json'
    if not lane_file.is_file():
        raise ValueError(f'{source_dir}/{dataset_name}.json 不存在: {lane_file}')
    size = lane_file.stat().st_size
    return UploadPlan(dataset_name, data_type, local_root, [(lane_file, f'{dataset_name}.json')], size)


def _build_raw_plan(local_root: Path, dataset_name: str) -> UploadPlan:
    """raw 类型：原样上传目录下全部文件（排除派生缓存目录），rel_key 保留目录结构。"""
    files: list[tuple[Path, str]] = []
    total_bytes = 0
    for path in sorted(local_root.rglob('*')):
        if not path.is_file():
            continue
        rel_key = path.relative_to(local_root).as_posix()
        if _is_excluded(rel_key):
            continue
        files.append((path, rel_key))
        total_bytes += path.stat().st_size
    if not files:
        raise ValueError(f'目录下没有可上传的文件: {local_root}')
    return UploadPlan(dataset_name, 'raw', local_root, files, total_bytes)


def build_upload_plan(local_path: str | Path, mode: str = 'typed') -> UploadPlan:
    """构造上传计划（策略分发：普通目录原样 / 目录树 / 单文件）。

    本地预检的统一入口，任何不满足条件都抛 ValueError 带明确原因。
    mode: 'raw' 普通上传（原样传目录，不做类型判断）；'typed' 现有结构上传。
    """
    local_root = Path(local_path).expanduser()
    if not local_root.is_dir():
        raise ValueError(f'本地路径不存在或不是目录: {local_root}')
    if mode == 'raw':
        dataset_name = _dataset_name(str(local_root))
        if not dataset_name:
            raise ValueError(f'无法从路径解析数据集名: {local_root}')
        return _build_raw_plan(local_root, dataset_name)
    data_type = load_data_type(local_root)
    dataset_name = _dataset_name(str(local_root))
    if not dataset_name:
        raise ValueError(f'无法从路径解析数据集名: {local_root}')
    if data_type == 'clip':
        return _build_dir_plan(local_root, dataset_name, data_type)
    return _build_single_file_plan(local_root, dataset_name, data_type)


def build_key_prefix(bos_addr: str, user_prefix: str, dataset_name: str) -> tuple[str, str]:
    """返回 (bucket, key_prefix)，key_prefix 形如 'send_label/xxx/pre_A/collect-001'。"""
    from lane_label_tool.nnmap_adapter import _parse_bos_path

    bucket, bos_prefix = _parse_bos_path(bos_addr)  # bos_prefix 已带尾部 '/'
    parts = [bos_prefix.rstrip('/')]
    clean_user = str(user_prefix or '').strip().strip('/')
    if clean_user:
        parts.append(clean_user)
    parts.append(dataset_name)
    return bucket, '/'.join(parts)


def check_bos_reachable(bos_addr: str) -> str | None:
    """BOS 全局预检（每批一次）：地址格式 / 凭证 / bucket 可达。

    返回错误信息；None 表示通过。
    """
    from lane_label_tool.nnmap_adapter import _create_bos_client, _parse_bos_path

    try:
        bucket, _ = _parse_bos_path(bos_addr)
    except ValueError as exc:
        return str(exc)
    try:
        client = _create_bos_client()
    except RuntimeError as exc:
        return str(exc)
    try:
        # 与 pipeline 下载同款探测：list_objects 一次真实请求，
        # 同时验证凭证 / bucket 存在 / 读权限（BosClient 无 head_bucket 方法）
        client.list_objects(bucket, max_keys=1)
    except Exception as exc:  # SDK 异常类型多样（网络/权限/不存在），统一转消息
        return f'BOS bucket 不可达或无权限: {bucket} ({exc})'
    return None


# ---------------------------------------------------------------------------
# 任务模型
# ---------------------------------------------------------------------------

class _TaskCancelled(Exception):
    """任务取消信号（执行层 -> 编排层）。"""


@dataclass
class UploadTask:
    """单个上传任务。"""
    task_id: str = ''
    local_path: str = ''
    dataset_name: str = ''
    data_type: str = ''
    mode: str = 'typed'   # raw（普通原样上传） / typed（clip|ins_data|localization）
    bos_addr: str = ''
    prefix: str = ''
    status: str = 'pending'   # pending / uploading / done / error / cancelled
    progress: float = 0.0
    message: str = ''
    error: str | None = None
    file_count: int = 0
    uploaded_count: int = 0
    total_bytes: int = 0
    uploaded_bytes: int = 0
    created_at: str = ''
    finished_at: str | None = None
    log_file: str = ''
    _cancelled: bool = field(default=False, repr=False)

    def to_dict(self) -> dict:
        d = asdict(self)
        d.pop('_cancelled', None)
        return d

    @staticmethod
    def from_dict(d: dict) -> UploadTask:
        d = dict(d)
        d.pop('_cancelled', None)
        return UploadTask(**d)

    def cancel(self):
        self._cancelled = True

    def is_cancelled(self) -> bool:
        return self._cancelled


# ---------------------------------------------------------------------------
# 执行层：逐文件上传（含重试 / 取消检查点 / 进度回调）
# ---------------------------------------------------------------------------

#: 单文件上传失败的最大重试次数（指数退避 1s/2s/4s）
MAX_RETRIES_PER_FILE = 3
#: 进度更新节流间隔（秒）
PROGRESS_UPDATE_INTERVAL = 2.0


def _put_object_with_retry(client, bucket: str, key: str, file_path: Path,
                           tlog: logging.Logger) -> None:
    """单文件 put_object_from_file，失败按指数退避重试。"""
    delay = 1.0
    for attempt in range(1, MAX_RETRIES_PER_FILE + 1):
        try:
            client.put_object_from_file(bucket, key, str(file_path))
            return
        except Exception as exc:
            if attempt >= MAX_RETRIES_PER_FILE:
                raise
            tlog.warning('[上传] %s 第 %d 次失败: %s，%.0fs 后重试',
                         key, attempt, exc, delay)
            time.sleep(delay)
            delay *= 2


def upload_plan_files(client, bucket: str, key_prefix: str, plan: UploadPlan,
                      tlog: logging.Logger, progress_cb=None, cancel_check=None) -> None:
    """按计划逐文件上传。

    :param progress_cb: callback(uploaded_count, uploaded_bytes, total)
    :param cancel_check: 返回 True 时抛 _TaskCancelled 中止
    """
    total = len(plan.files)
    uploaded_bytes = 0
    _last_update = [0.0]

    def _report(count: int, force: bool = False):
        if progress_cb is None:
            return
        now = time.time()
        if not force and now - _last_update[0] < PROGRESS_UPDATE_INTERVAL:
            return
        _last_update[0] = now
        progress_cb(count, uploaded_bytes, total)

    for index, (local_file, rel_key) in enumerate(plan.files, 1):
        if cancel_check is not None and cancel_check():
            raise _TaskCancelled()
        key = f'{key_prefix}/{rel_key}'
        _put_object_with_retry(client, bucket, key, local_file, tlog)
        uploaded_bytes += local_file.stat().st_size
        _report(index, force=(index == total))
    tlog.info('[上传] 完成: %d 个文件, %.2f MB', total, uploaded_bytes / 1e6)


# ---------------------------------------------------------------------------
# 编排层：任务管理（持久化 / 线程池 / 状态机）
# ---------------------------------------------------------------------------

class UploadManager:
    """管理所有上传任务（后台线程池并行执行）。"""

    DEFAULT_MAX_WORKERS = 3  # 任务级并行：避免带宽打满影响同机 pipeline 下载

    def __init__(self, work_dir: Path, max_workers: int = 0):
        self.work_dir = Path(work_dir)
        self.upload_dir = self.work_dir / '.upload'
        self.upload_dir.mkdir(parents=True, exist_ok=True)

        self.max_workers = max_workers or self.DEFAULT_MAX_WORKERS
        self._tasks: dict[str, UploadTask] = {}
        self._lock = threading.Lock()
        self._pool: ThreadPoolExecutor | None = None
        self._load_tasks()

    # ------------------------------------------------------------------
    # 持久化
    # ------------------------------------------------------------------

    @property
    def _tasks_file(self) -> Path:
        return self.upload_dir / 'tasks.json'

    def _load_tasks(self) -> None:
        if not self._tasks_file.exists():
            return
        try:
            data = json.loads(self._tasks_file.read_text(encoding='utf-8'))
            for d in data:
                task = UploadTask.from_dict(d)
                # 重启后将运行中状态标记为 error（任务不跨进程恢复）
                if task.status not in ('done', 'error', 'cancelled'):
                    task.status = 'error'
                    task.error = '服务重启，任务中断'
                self._tasks[task.task_id] = task
        except Exception:
            logger.warning('无法加载历史上传任务文件')

    def _save_tasks(self) -> None:
        self.upload_dir.mkdir(parents=True, exist_ok=True)
        data = [t.to_dict() for t in self._tasks.values()]
        self._tasks_file.write_text(json.dumps(data, ensure_ascii=False, indent=2),
                                    encoding='utf-8')

    # ------------------------------------------------------------------
    # 公共 API
    # ------------------------------------------------------------------

    def submit_batch(self, bos_addr: str, prefix: str, local_paths: list, mode: str = 'typed') -> list[dict]:
        """批量提交：每路径本地预检 + BOS 全局预检（懒计算，每批一次）。

        返回逐路径结果 [{local_path, ok, task_id?, error?, dataset_name?, data_type?,
        file_count?, total_bytes?}]；单路径失败不影响其他路径。
        本地预检先行：本地路径问题报最精确的原因；仅当本地合法时才做
        BOS 网络预检（避免无效路径白等网络超时）。
        mode: 'raw'（普通原样上传）/ 'typed'（按 data_type 结构上传，默认）。
        """
        results: list[dict] = []
        bos_error_state: list = [None, False]  # [error, checked]

        def _bos_error() -> str | None:
            if not bos_error_state[1]:
                bos_error_state[0] = check_bos_reachable(bos_addr)
                bos_error_state[1] = True
            return bos_error_state[0]

        for raw in local_paths:
            local_path = str(raw or '').strip()
            if not local_path:
                results.append({'local_path': str(raw), 'ok': False,
                                'error': '本地路径为空'})
                continue
            try:
                plan = build_upload_plan(local_path, mode)
            except ValueError as exc:
                results.append({'local_path': local_path, 'ok': False,
                                'error': str(exc)})
                continue
            error = _bos_error()
            if error:
                results.append({'local_path': local_path, 'ok': False,
                                'error': error})
                continue

            task = UploadTask(
                task_id=uuid.uuid4().hex[:12],
                local_path=str(plan.source_root),
                dataset_name=plan.dataset_name,
                data_type=plan.data_type,
                mode=mode,
                bos_addr=bos_addr,
                prefix=str(prefix or '').strip(),
                status='pending',
                message='等待执行',
                file_count=plan.file_count,
                total_bytes=plan.total_bytes,
                created_at=datetime.now(timezone.utc).isoformat(),
                log_file=str(self.upload_dir / f'{uuid.uuid4().hex[:12]}.log'),
            )
            task.log_file = str(self.upload_dir / f'{task.task_id}.log')
            with self._lock:
                self._tasks[task.task_id] = task
                self._save_tasks()
            self._ensure_pool()
            self._pool.submit(self._run_task_wrapper, task)
            logger.info('上传任务已提交: %s [%s] %s -> %s',
                        task.task_id, plan.dataset_name, plan.data_type, bos_addr)
            results.append({
                'local_path': local_path, 'ok': True,
                'task_id': task.task_id,
                'dataset_name': plan.dataset_name,
                'data_type': plan.data_type,
                'file_count': plan.file_count,
                'total_bytes': plan.total_bytes,
            })
        return results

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
            if task.status in ('done', 'error', 'cancelled'):
                return False
            task.cancel()
            task.status = 'cancelled'
            task.message = '已取消'
            task.finished_at = datetime.now(timezone.utc).isoformat()
            self._save_tasks()
            return True

    def get_log(self, task_id: str) -> str:
        with self._lock:
            task = self._tasks.get(task_id)
        if task is None:
            return ''
        log_path = Path(task.log_file)
        if log_path.exists():
            return log_path.read_text(encoding='utf-8', errors='replace')
        return ''

    # ------------------------------------------------------------------
    # 后台线程池
    # ------------------------------------------------------------------

    def _ensure_pool(self) -> None:
        if self._pool is not None:
            return
        self._pool = ThreadPoolExecutor(
            max_workers=self.max_workers,
            thread_name_prefix='upload-worker',
        )
        logger.info('上传线程池已创建: max_workers=%d', self.max_workers)

    def _run_task_wrapper(self, task: UploadTask) -> None:
        """线程池任务包装器，捕获异常防止线程退出。"""
        try:
            if task.is_cancelled():
                return
            self._run_task(task)
        except Exception as e:
            logger.error('上传任务 %s 执行异常: %s', task.task_id, e)
            with self._lock:
                task.status = 'error'
                task.error = str(e)
                task.finished_at = datetime.now(timezone.utc).isoformat()
                self._save_tasks()

    def _update_task(self, task: UploadTask, **kwargs) -> None:
        with self._lock:
            for k, v in kwargs.items():
                setattr(task, k, v)
            self._save_tasks()

    def _run_task(self, task: UploadTask) -> None:
        """在后台线程中执行单个上传任务。"""
        from lane_label_tool.nnmap_adapter import _create_bos_client

        log_handler = logging.FileHandler(task.log_file, encoding='utf-8')
        log_handler.setFormatter(
            logging.Formatter('%(asctime)s [%(levelname)s] %(message)s', '%H:%M:%S'))
        task_logger = logging.getLogger(f'upload.{task.task_id}')
        task_logger.addHandler(log_handler)
        task_logger.setLevel(logging.INFO)

        task_start = time.time()
        task_logger.info('=' * 60)
        task_logger.info('上传开始: %s (%s) -> %s',
                         task.dataset_name, task.data_type, task.bos_addr)
        task_logger.info('=' * 60)

        try:
            # 执行时重建计划（提交到执行间隙文件可能变化，以最新状态为准）
            plan = build_upload_plan(task.local_path, task.mode)
            client = _create_bos_client()
            bucket, key_prefix = build_key_prefix(task.bos_addr, task.prefix,
                                                  plan.dataset_name)
            task_logger.info('[上传] bucket=%s', bucket)
            task_logger.info('[上传] key 前缀=%s/', key_prefix)
            task_logger.info('[上传] 文件清单: %d 个, %.2f MB',
                             plan.file_count, plan.total_bytes / 1e6)
            if plan.data_type in SINGLE_FILE_SOURCES:
                task_logger.warning(
                    '[上传] 单文件模式 (data_type=%s): 同一前缀下 ins_data 与 '
                    'localization 会互相覆盖 {父目录名}.json', plan.data_type)

            self._update_task(task, status='uploading',
                              data_type=plan.data_type,
                              file_count=plan.file_count,
                              total_bytes=plan.total_bytes,
                              message='上传中 0%')

            def _on_progress(count: int, uploaded_bytes: int, total: int):
                pct = uploaded_bytes / plan.total_bytes if plan.total_bytes else 0
                self._update_task(
                    task,
                    progress=pct,
                    uploaded_count=count,
                    uploaded_bytes=uploaded_bytes,
                    message=(f'上传中 {count}/{total} · '
                             f'{uploaded_bytes / 1e6:.0f}/{plan.total_bytes / 1e6:.0f} MB'),
                )

            upload_plan_files(
                client, bucket, key_prefix, plan, task_logger,
                progress_cb=_on_progress,
                cancel_check=task.is_cancelled,
            )

            elapsed = time.time() - task_start
            self._update_task(
                task,
                status='done',
                progress=1.0,
                uploaded_count=plan.file_count,
                uploaded_bytes=plan.total_bytes,
                message=(f'完成 ({plan.file_count} 文件 · '
                         f'{plan.total_bytes / 1e6:.1f} MB)'),
                finished_at=datetime.now(timezone.utc).isoformat(),
            )
            task_logger.info('=' * 60)
            task_logger.info('上传完成: 总耗时 %.1fs', elapsed)
            task_logger.info('=' * 60)

        except _TaskCancelled:
            self._update_task(task, status='cancelled', message='已取消',
                              finished_at=datetime.now(timezone.utc).isoformat())
            task_logger.info('[上传] 任务已取消')

        except Exception as exc:
            tb = traceback.format_exc()
            # 提取关键报错位置（最后 6 行 traceback：3 个 frame 的位置 + 代码）
            tb_lines = tb.strip().split('\n')
            key_lines = tb_lines[-6:] if len(tb_lines) > 6 else tb_lines
            error_detail = '\n'.join(key_lines)
            self._update_task(
                task,
                status='error',
                error=f'{exc}\n\n{error_detail}',
                message=f'失败: {exc}',
                finished_at=datetime.now(timezone.utc).isoformat(),
            )
            task_logger.error('上传失败:\n%s', tb)
            logger.error('上传任务 %s 失败:\n%s', task.task_id, tb)

        finally:
            log_handler.close()
            task_logger.removeHandler(log_handler)

"""BOS SDK 封装组件 - URL 解析 / 下载 / 上传 (零业务逻辑, 供其他组件复用)"""

import logging
import os
import random
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

logger = logging.getLogger(__name__)

try:
    from baidubce.bce_client_configuration import BceClientConfiguration
    from baidubce.auth.bce_credentials import BceCredentials
    from baidubce.services.bos.bos_client import BosClient
except ImportError:
    BosClient = None

_CHUNK_SIZE = 256 * 1024  # 256KB 分块 (流式下载进度条)

# ---- 限流重试参数 (可用环境变量覆盖) ----
# BOS_RATE_LIMIT_MAX_RETRIES: 限流错误的额外重试次数 (叠加在基础 3 次之上)
# BOS_UPLOAD_INTERVAL: 已废弃, 保留环境变量仅为兼容 (不生效)
_RATE_LIMIT_MAX_RETRIES = int(os.environ.get("BOS_RATE_LIMIT_MAX_RETRIES", "5"))
_RATE_LIMIT_KEYWORDS = ("request rate is too high", "ratelimit", "too many requests")


def _is_rate_limit_error(e: Exception) -> bool:
    """判断是否为 bucket 限流错误 (Your request rate is too high ...)。"""
    return any(k in str(e).lower() for k in _RATE_LIMIT_KEYWORDS)


def _retry_wait(attempt: int, rate_limited: bool) -> float:
    """重试等待: 普通错误线性退避; 限流错误指数退避 + 抖动。"""
    if rate_limited:
        base = min(10.0 * (2 ** (attempt - 1)), 60.0)
        return base + random.uniform(0, 2)
    return attempt * 3.0


# ============================================================
# URL 工具
# ============================================================

def parse_bos_url(bos_url: str) -> tuple:
    """bos:/bucket/path 或 bos://bucket/path -> (bucket, key/prefix)"""
    url = str(bos_url).strip().rstrip("/")
    if url.startswith("bos://"):
        url = url[6:]
    elif url.startswith("bos:/"):
        url = url[5:]
    parts = url.split("/", 1)
    return parts[0], parts[1] if len(parts) > 1 else ""


def is_bos_url(path: str) -> bool:
    return str(path).strip().startswith("bos:/")


def _format_size(size_bytes: int) -> str:
    if size_bytes < 1024:
        return f"{size_bytes} B"
    elif size_bytes < 1024 * 1024:
        return f"{size_bytes / 1024:.1f} KB"
    elif size_bytes < 1024 * 1024 * 1024:
        return f"{size_bytes / (1024 * 1024):.1f} MB"
    return f"{size_bytes / (1024 * 1024 * 1024):.2f} GB"


def _require_sdk():
    if BosClient is None:
        raise ImportError("请安装 BOS SDK: pip install bce-python-sdk")


def make_bos_client(ak: str, sk: str, endpoint: str):
    """创建 BOS 客户端 (参数名遵循 SDK 规范, 勿用 socket_timeout_in_mills)"""
    _require_sdk()
    creds = BceCredentials(ak, sk)
    config = BceClientConfiguration(
        credentials=creds,
        endpoint=endpoint,
        connection_timeout_in_mills=60000,   # 60秒连接超时
        recv_buf_size=10 * 1024 * 1024,      # 10MB 接收缓冲区
    )
    return BosClient(config)


# ============================================================
# 列举
# ============================================================

def list_bos_objects(client, bucket: str, prefix: str) -> list:
    """列出 prefix 下所有对象 (不含目录占位符)"""
    if not prefix.endswith("/"):
        prefix += "/"
    objects = []
    marker = ""
    while True:
        resp = client.list_objects(bucket, prefix=prefix, max_keys=1000, marker=marker)
        for obj in (resp.contents or []):
            if not obj.key.endswith("/"):
                objects.append(obj)
        if resp.is_truncated:
            marker = resp.next_marker
        else:
            break
    return objects


# ============================================================
# 下载
# ============================================================

def _download_one_file(client, bucket: str, key: str, local_path: Path,
                       max_retries: int = 5, show_progress: bool = False) -> None:
    """下载单个对象, 带重试; 大文件流式下载并显示进度"""
    local_path.parent.mkdir(parents=True, exist_ok=True)
    last_err = None
    for attempt in range(1, max_retries + 1):
        try:
            if show_progress:
                _download_with_progress(client, bucket, key, local_path)
            else:
                client.get_object_to_file(bucket, key, str(local_path))
            return
        except Exception as e:
            last_err = e
            if attempt < max_retries:
                wait = min(attempt * 5, 30)
                logger.warning("下载失败(第%d次): %s, %ds 后重试... (%s)",
                               attempt, e, wait, key)
                time.sleep(wait)
                local_path.unlink(missing_ok=True)
    raise RuntimeError(f"下载失败 {key}: {last_err}")


def _download_with_progress(client, bucket: str, key: str, local_path: Path) -> None:
    """256KB 分块流式下载 + 进度条; body 为 None 时回退 get_object_to_file"""
    response = client.get_object(bucket, key)
    body = getattr(response, "body", None)
    if body is None:
        client.get_object_to_file(bucket, key, str(local_path))
        return
    total = int(getattr(response, "content_length", 0) or 0)
    downloaded = 0
    with open(local_path, "wb") as f:
        while True:
            chunk = body.read(_CHUNK_SIZE) if hasattr(body, "read") else None
            if not chunk:
                break
            f.write(chunk)
            downloaded += len(chunk)
            if total:
                pct = downloaded * 100 // total
                print(f"\r  下载 {Path(key).name}: {pct}% "
                      f"({_format_size(downloaded)}/{_format_size(total)})",
                      end="", flush=True)
    if total:
        print(flush=True)


def download_bos_dir(ak: str, sk: str, endpoint: str,
                     bos_url: str, local_dir: str,
                     max_retries: int = 5,
                     download_workers: int = 8,
                     exclude_dirs: list = None) -> list:
    """下载 BOS 目录到本地 (已存在的文件跳过)。返回本地文件列表

    :param download_workers: 并行下载线程数, 1 时退化为串行
    :param exclude_dirs: 跳过的第一级子目录名列表 (如 ["ins_data"]),
                         根目录下散落文件不受影响
    """
    client = make_bos_client(ak, sk, endpoint)
    bucket, prefix = parse_bos_url(bos_url)
    if not prefix.endswith("/"):
        prefix += "/"

    local_dir = Path(local_dir)
    local_dir.mkdir(parents=True, exist_ok=True)

    logger.info("列出 BOS 文件: bos:/%s/%s", bucket, prefix)
    objects = list_bos_objects(client, bucket, prefix)
    if not objects:
        logger.warning("BOS 目录为空或不存在: %s", bos_url)
        return []

    # 按第一级子目录过滤
    if exclude_dirs:
        _ex = set(exclude_dirs)

        def _first_dir(key: str):
            rel = key[len(prefix):]
            return rel.split("/", 1)[0] if "/" in rel else None

        _before = len(objects)
        objects = [o for o in objects if (_first_dir(o.key) or "") not in _ex]
        logger.info("排除目录 %s: 跳过 %d 个文件", exclude_dirs, _before - len(objects))
        if not objects:
            logger.warning("排除后无可下载文件: %s", bos_url)
            return []

    total_size = sum(obj.size for obj in objects)
    logger.info("共 %d 个文件, 总大小 %s, 并行数 %d",
                len(objects), _format_size(total_size), download_workers)

    def _download_one(obj):
        rel_path = obj.key[len(prefix):]
        if not rel_path:
            return None, None
        local_path = local_dir / rel_path
        if local_path.exists():
            logger.info("跳过 %s (已存在)", rel_path)
            return rel_path, None
        logger.info("下载 %s (%s)", rel_path, _format_size(obj.size))
        try:
            _download_one_file(client, bucket, obj.key, local_path, max_retries,
                               show_progress=obj.size > 100 * 1024 * 1024)
            return rel_path, None
        except Exception as e:
            return rel_path, e

    if download_workers <= 1:
        # 串行模式 (保持旧行为, 无线程开销)
        downloaded = []
        for obj in objects:
            rel_path, err = _download_one(obj)
            if rel_path is None:
                continue
            if err is not None:
                raise err
            downloaded.append(str(local_dir / rel_path))
        return downloaded

    # 并行模式
    downloaded = []
    failed = []
    done = 0
    with ThreadPoolExecutor(max_workers=download_workers) as pool:
        futures = {pool.submit(_download_one, obj): obj for obj in objects}
        for future in as_completed(futures):
            done += 1
            rel_path, err = future.result()
            if rel_path is None:
                continue
            if err is not None:
                failed.append((rel_path, err))
                logger.error("下载失败: %s - %s", rel_path, err)
                for f in futures:
                    f.cancel()
                raise err
            downloaded.append(str(local_dir / rel_path))
            if done % 20 == 0 or done == len(objects):
                logger.info("下载进度: %d/%d", done, len(objects))
    if failed:
        # 实际失败在 raise 处已退出, 此处仅兜底
        logger.warning("下载完成但有 %d 个失败: %s",
                       len(failed), [r for r, _ in failed[:3]])
    return downloaded


def download_bos_file(ak: str, sk: str, endpoint: str,
                      bos_url: str, local_path: str,
                      max_retries: int = 5) -> str:
    """下载 BOS 单个文件到本地。返回本地路径"""
    client = make_bos_client(ak, sk, endpoint)
    bucket, key = parse_bos_url(bos_url)
    local_path = Path(local_path)
    if local_path.exists():
        logger.info("跳过 %s (已存在)", local_path.name)
        return str(local_path)
    _download_one_file(client, bucket, key, local_path, max_retries,
                       show_progress=True)
    return str(local_path)


# ============================================================
# 上传
# ============================================================

def upload_dir(ak: str, sk: str, endpoint: str,
               local_dir: str, upload_prefix: str, tag: str = "",
               dry_run: bool = False, exclude_patterns: list = None,
               include_patterns: list = None,
               upload_workers: int = 4) -> tuple:
    """上传整个目录到 BOS (保留相对路径, 支持并行)。
    上传后路径: {upload_prefix}/{local_dir.name}/...
    返回: (bos_url, error)
    """
    if BosClient is None:
        return None, "请安装 BOS SDK: pip install bce-python-sdk"

    local_dir = Path(local_dir)
    if not local_dir.is_dir():
        return None, f"目录不存在: {local_dir}"

    bucket, prefix = parse_bos_url(upload_prefix)
    remote_base = f"{prefix}/{local_dir.name}/" if prefix else f"{local_dir.name}/"
    bos_url = f"bos:/{bucket}/{remote_base}"

    exclude_patterns = exclude_patterns or []
    include_patterns = include_patterns or []
    files = []
    excluded_dir_count = 0
    for f in local_dir.rglob("*"):
        if not f.is_file():
            continue
        fname = f.name
        if fname.startswith("_"):  # 过滤临时文件
            continue
        # 计算相对于 local_dir 的路径组件 (用于目录名匹配)
        rel_parts = f.relative_to(local_dir).parts
        if include_patterns:
            if not any(fname.endswith(p.lstrip('*')) if p.startswith('*') else fname == p
                       for p in include_patterns):
                continue
        elif any(fname.endswith(p.lstrip('*')) if p.startswith('*') else fname == p
                 for p in exclude_patterns):
            continue
        # 目录名/路径组件匹配: 文件所在路径中任一部分在 exclude_patterns 中则排除
        # 例: exclude_patterns=["label_result"] 会跳过 label_result/foo.json
        if exclude_patterns and any(part in exclude_patterns for part in rel_parts):
            excluded_dir_count += 1
            continue
        files.append((f, f.relative_to(local_dir)))
    if excluded_dir_count:
        logger.info("[%s] 按目录排除 %d 个文件 (匹配 %s)",
                    tag, excluded_dir_count, exclude_patterns)
    if not files:
        return None, f"目录为空: {local_dir}"

    total_size = sum(f.stat().st_size for f, _ in files)
    if dry_run:
        logger.info("[%s] [DRY-RUN] 将上传: %s (%d 文件, %s) -> %s",
                    tag, local_dir.name, len(files), _format_size(total_size), bos_url)
        return bos_url, None

    logger.info("[%s] 上传目录: %s (%d 文件, %s) -> %s [并行: %d]",
                tag, local_dir.name, len(files), _format_size(total_size),
                bos_url, upload_workers)

    def _upload_one(item):
        file_path, rel_path = item
        key = f"{remote_base}{rel_path.as_posix()}"
        cli = make_bos_client(ak, sk, endpoint)
        max_attempts = 3 + _RATE_LIMIT_MAX_RETRIES
        for attempt in range(1, max_attempts + 1):
            try:
                cli.put_object_from_file(bucket, key, str(file_path))
                return rel_path, None
            except Exception as e:
                rate_limited = _is_rate_limit_error(e)
                # 限流错误给额外重试机会, 其他错误仍限 3 次
                allow = max_attempts if rate_limited else 3
                if attempt < allow:
                    wait = _retry_wait(attempt, rate_limited)
                    logger.warning("[%s] 第 %d 次上传失败%s: %s, %.1fs 后重试...",
                                   tag, attempt,
                                   " (限流)" if rate_limited else "", e, wait)
                    time.sleep(wait)
                else:
                    return rel_path, e

    done = 0
    with ThreadPoolExecutor(max_workers=max(1, upload_workers)) as pool:
        futures = {pool.submit(_upload_one, item): item for item in files}
        for future in as_completed(futures):
            done += 1
            rel_path, err = future.result()
            if done % 20 == 0 or done == len(files):
                logger.info("[%s] 上传进度: %d/%d", tag, done, len(files))
            if err:
                for f in futures:
                    f.cancel()
                return None, f"上传失败: {rel_path}: {err}"

    logger.info("[%s] 上传完成: %d 文件, %s -> %s",
                tag, len(files), _format_size(total_size), bos_url)
    return bos_url, None


def upload_file(ak: str, sk: str, endpoint: str,
                local_path: str, upload_prefix: str, tag: str = "",
                dry_run: bool = False) -> tuple:
    """上传单个文件到 BOS。返回: (bos_url, error)"""
    if BosClient is None:
        return None, "请安装 BOS SDK: pip install bce-python-sdk"

    local_path = Path(local_path)
    if not local_path.is_file():
        return None, f"文件不存在: {local_path}"

    bucket, prefix = parse_bos_url(upload_prefix)
    remote_key = f"{prefix}/{local_path.name}" if prefix else local_path.name
    bos_url = f"bos:/{bucket}/{remote_key}"

    if dry_run:
        logger.info("[%s] [DRY-RUN] 将上传: %s (%s) -> %s",
                    tag, local_path.name, _format_size(local_path.stat().st_size), bos_url)
        return bos_url, None

    client = make_bos_client(ak, sk, endpoint)
    logger.info("[%s] 上传文件: %s (%s) -> %s",
                tag, local_path.name, _format_size(local_path.stat().st_size), bos_url)
    max_attempts = 3 + _RATE_LIMIT_MAX_RETRIES
    for attempt in range(1, max_attempts + 1):
        try:
            client.put_object_from_file(bucket, remote_key, str(local_path))
            return bos_url, None
        except Exception as e:
            rate_limited = _is_rate_limit_error(e)
            allow = max_attempts if rate_limited else 3
            if attempt < allow:
                wait = _retry_wait(attempt, rate_limited)
                logger.warning("[%s] 上传失败%s: %s, %.1fs 后重试...",
                               tag, " (限流)" if rate_limited else "", e, wait)
                time.sleep(wait)
            else:
                return None, f"上传失败: {e}"


def upload_single_file(ak: str, sk: str, endpoint: str,
                       local_path: str, bucket: str, remote_key: str,
                       tag: str = "",
                       dry_run: bool = False) -> tuple:
    """上传单个文件到 BOS 指定路径 (remote_key 可含 '/' 用于目录式路径)

    与 upload_file 区别: upload_file 会用 local_path.name 拼接到 prefix 之后;
    本函数 remote_key 由调用方完全指定, 可用于: bos:/bucket/a/b/c.json 这种
    任意目录路径。

    :param remote_key: 完整远程 key, 含任意层级目录 (不含 bucket)
    :return: (bos_url, error)  bos_url = bos:/{bucket}/{remote_key}
    """
    if BosClient is None:
        return None, "请安装 BOS SDK: pip install bce-python-sdk"

    local_path = Path(local_path)
    if not local_path.is_file():
        return None, f"文件不存在: {local_path}"

    # 规范化 remote_key: 去除前导 /
    remote_key = remote_key.lstrip("/")
    if not remote_key:
        return None, "remote_key 不能为空"

    bos_url = f"bos:/{bucket}/{remote_key}"

    if dry_run:
        logger.info("[%s] [DRY-RUN] 将上传: %s (%s) -> %s",
                    tag, local_path.name, _format_size(local_path.stat().st_size), bos_url)
        return bos_url, None

    client = make_bos_client(ak, sk, endpoint)
    logger.info("[%s] 上传文件: %s -> %s",
                tag, local_path.name, bos_url)
    max_attempts = 3 + _RATE_LIMIT_MAX_RETRIES
    for attempt in range(1, max_attempts + 1):
        try:
            client.put_object_from_file(bucket, remote_key, str(local_path))
            return bos_url, None
        except Exception as e:
            rate_limited = _is_rate_limit_error(e)
            allow = max_attempts if rate_limited else 3
            if attempt < allow:
                wait = _retry_wait(attempt, rate_limited)
                logger.warning("[%s] 上传失败%s: %s, %.1fs 后重试...",
                               tag, " (限流)" if rate_limited else "", e, wait)
                time.sleep(wait)
            else:
                return None, f"上传失败: {e}"

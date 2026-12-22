#!/usr/bin/env python3
"""down_bos.py —— BOS 目录下载脚本（参考 pipeline 实现）

用法：
    export BOS_AK=xxx BOS_SK=yyy    # 百度云 AK/SK
    python tmp/down_bos.py bos:/your-bucket/path/to/data
    python tmp/down_bos.py bos:/your-bucket/path/to/data -o /path/to/out

下载路径：默认 <cwd>/lane_label_tool/down_origin，可用 -o/--output 定制（不存在自动创建）
"""
import argparse
import os
import sys
import threading
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

# 默认下载路径（相对当前工作目录，可用 --output 覆盖）
DEFAULT_OUTPUT_DIR = "lane_label_tool/down_origin"
# 并发数（与 pipeline 保持一致）
WORKERS = 8


def parse_bos_path(bos_path: str):
    """解析 bos:/bucket/prefix，返回 (bucket, prefix)。"""
    p = bos_path.strip()
    if p.startswith("bos:/"):
        p = p[5:]
    elif p.startswith("/"):
        p = p[1:]
    bucket, _, prefix = p.partition("/")
    if not prefix:
        raise ValueError(f"路径需为 bucket/prefix 形式: {bos_path}")
    if not prefix.endswith("/"):
        prefix += "/"
    return bucket, prefix


def make_client():
    """与 nnmap_adapter._create_bos_client 同样的配置方式。"""
    from baidubce.bce_client_configuration import BceClientConfiguration
    from baidubce.auth.bce_credentials import BceCredentials
    from baidubce.services.bos.bos_client import BosClient

    ak = os.environ.get("BOS_AK", "").strip()
    sk = os.environ.get("BOS_SK", "").strip()
    endpoint = os.environ.get("BOS_ENDPOINT", "bj.bcebos.com").strip()
    if not ak or not sk:
        raise RuntimeError("请先 export BOS_AK 和 BOS_SK 环境变量")
    cfg = BceClientConfiguration(BceCredentials(ak, sk), endpoint)
    return BosClient(cfg)


def list_objects(client, bucket, prefix):
    """递归列出 prefix 下所有文件，返回 [(key, size), ...]。"""
    objects = []
    marker = ""
    while True:
        resp = client.list_objects(bucket, prefix=prefix, marker=marker, max_keys=1000)
        for item in (resp.contents or []):
            if item.key.endswith("/"):
                continue
            objects.append((item.key, int(item.size or 0)))
        if not resp.is_truncated:
            break
        marker = resp.next_marker or ""
        if not marker:
            break
    return objects


def download_one(args):
    """单文件下载。args = (client, bucket, key, local_path, size)。"""
    client, bucket, key, local_path, size = args
    if local_path.exists() and local_path.stat().st_size == size:
        return ("skip", key)
    local_path.parent.mkdir(parents=True, exist_ok=True)
    tmp = local_path.with_suffix(local_path.suffix + ".part")
    try:
        client.get_object_to_file(bucket, key, str(tmp))
        if tmp.exists() and tmp.stat().st_size == size:
            tmp.replace(local_path)
            return ("ok", key)
        tmp.unlink(missing_ok=True)
        return ("error", f"{key}: size mismatch")
    except Exception as e:
        tmp.unlink(missing_ok=True)
        return ("error", f"{key}: {e}")


def main():
    parser = argparse.ArgumentParser(description="BOS 目录下载脚本（参考 pipeline 实现）")
    parser.add_argument("bos_path", help="bos:/bucket/prefix 形式的远端路径")
    parser.add_argument(
        "-o", "--output", default=DEFAULT_OUTPUT_DIR,
        help=f"本地下载目录（默认 {DEFAULT_OUTPUT_DIR}，相对当前工作目录）",
    )
    args = parser.parse_args()

    try:
        bucket, prefix = parse_bos_path(args.bos_path)
    except ValueError as e:
        print(f"错误: {e}", file=sys.stderr)
        sys.exit(2)

    output_dir = Path(args.output)
    print(f"[INFO] bucket={bucket}  prefix={prefix}")
    output_dir.mkdir(parents=True, exist_ok=True)
    print(f"[INFO] output={output_dir.resolve()}")

    client = make_client()
    print("[INFO] 正在列出对象...")
    objects = list_objects(client, bucket, prefix)
    total_bytes = sum(s for _, s in objects)
    print(f"[INFO] 共 {len(objects)} 个文件, 总大小 {total_bytes/1e6:.2f} MB")

    # 构造下载列表
    tasks = []
    skipped = 0
    for key, size in objects:
        local = output_dir / key[len(prefix):]
        if local.exists() and local.stat().st_size == size:
            skipped += 1
            continue
        tasks.append((client, bucket, key, local, size))
    print(f"[INFO] 跳过已存在 {skipped} 个, 需要下载 {len(tasks)} 个")
    if not tasks:
        print("[DONE] 全部已存在")
        return

    ok = err = 0
    lock = threading.Lock()
    with ThreadPoolExecutor(max_workers=WORKERS) as ex:
        futures = [ex.submit(download_one, t) for t in tasks]
        for i, fut in enumerate(as_completed(futures), 1):
            status, info = fut.result()
            with lock:
                if status == "ok":
                    ok += 1
                else:
                    err += 1
                    print(f"[WARN] {info}")
            if i % 10 == 0 or i == len(tasks):
                print(f"[INFO] 进度 {i}/{len(tasks)}  ok={ok}  err={err}")

    print(f"[DONE] 成功 {ok}, 失败 {err}, 输出 {output_dir.resolve()}")
    sys.exit(0 if err == 0 else 1)


if __name__ == "__main__":
    main()

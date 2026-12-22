"""图片处理组件 - png -> jpg (参考 gt_web_8769/script/dw_data_tools/png2jpg.py)

采用 cv2 读写转换:
    - 同名 jpg 已存在 -> 跳过转换, 删除冗余 png
    - 转换成功 -> 保存 jpg, 删除原 png (remove_png=True 时)
    - png 不可读/写入失败 -> 删除该 png, 记入 removed_unreadable
"""

import logging
import os
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

logger = logging.getLogger(__name__)

try:
    import cv2
except ImportError:
    cv2 = None


def _delete_png(png_file: str):
    """删除 PNG; 成功返回 None, 失败返回错误信息"""
    try:
        if os.path.exists(png_file):
            os.remove(png_file)
        return None
    except Exception as exc:
        return f"error: {png_file}: delete failed: {exc}"


def _convert_one_png(png_file: str, remove_png: bool = True,
                     quality: int = None) -> str:
    """转换单个 png。返回: converted/deleted/removed_unreadable/error: ..."""
    jpg_file = png_file[:-4] + ".jpg"

    if os.path.exists(jpg_file):
        if not remove_png:
            return "skipped_exists"
        err = _delete_png(png_file)
        return err or "deleted"

    try:
        image = cv2.imread(png_file)
        if image is None:
            if not remove_png:
                return f"error: {png_file}: unreadable"
            err = _delete_png(png_file)
            return err or "removed_unreadable"
        params = ([cv2.IMWRITE_JPEG_QUALITY, quality]
                  if quality is not None else [])
        if not cv2.imwrite(jpg_file, image, params):
            if not remove_png:
                return f"error: {png_file}: imwrite failed"
            err = _delete_png(png_file)
            return err or "removed_unreadable"
        if not remove_png:
            return "converted"
        err = _delete_png(png_file)
        return err or "converted"
    except Exception:
        if not remove_png:
            return f"error: {png_file}: convert failed"
        err = _delete_png(png_file)
        return err or "removed_unreadable"


def convert_png_to_jpg(clip_dir: str, tag: str = "",
                       quality: int = None,
                       remove_png: bool = True,
                       max_workers: int = None) -> tuple:
    """递归将 clip 目录下所有 .png 转换为同名 .jpg (cv2 实现)。

    :param quality:     jpg 压缩质量 (1-100); None 时用 cv2 默认值
    :param remove_png:  转换成功后删除原 png (True 时不可读 png 也会被删除)
    :param max_workers: 并行转换数 (默认 CPU 核数)
    :return: (converted_count, error)
             converted_count 含实际转换 + 已有 jpg 删除冗余 png 的数量
    """
    if cv2 is None:
        return 0, "缺少 opencv 依赖: pip install opencv-python"

    clip_dir = Path(clip_dir)
    png_files = sorted(str(p) for p in clip_dir.rglob("*.png")
                       if not p.name.startswith("_"))
    if not png_files:
        logger.info("[%s] Step 5: 未找到 png 文件, 跳过", tag)
        return 0, None

    if max_workers is None:
        max_workers = os.cpu_count() or 8

    logger.info("[%s] Step 5: png -> jpg, 共 %d 个文件 "
                "(quality=%s, remove_png=%s)",
                tag, len(png_files), quality, remove_png)

    converted = 0       # 实际转换
    deleted = 0         # 已有 jpg, 删除冗余 png
    skipped = 0         # remove_png=False 且已有 jpg
    removed_unreadable = 0
    errors = 0
    sample_errors = []

    with ThreadPoolExecutor(max_workers=max_workers) as pool:
        futures = {pool.submit(_convert_one_png, f, remove_png, quality): f
                   for f in png_files}
        done = 0
        for future in as_completed(futures):
            result = future.result()
            done += 1
            if result == "converted":
                converted += 1
            elif result == "deleted":
                deleted += 1
            elif result == "skipped_exists":
                skipped += 1
            elif result == "removed_unreadable":
                removed_unreadable += 1
            elif isinstance(result, str) and result.startswith("error:"):
                errors += 1
                if len(sample_errors) < 10:
                    sample_errors.append(result)
            if done % 50 == 0 or done == len(futures):
                logger.info("[%s] png 转换进度: %d/%d", tag, done, len(futures))

    logger.info("[%s] png -> jpg 完成: converted=%d, deleted_redundant=%d, "
                "skipped_exists=%d, removed_unreadable=%d, errors=%d",
                tag, converted, deleted, skipped, removed_unreadable, errors)
    if sample_errors:
        for msg in sample_errors:
            logger.warning("[%s] %s", tag, msg)
    if errors:
        return converted + deleted, f"{errors} 个 png 转换失败: {sample_errors[:3]}"
    return converted + deleted, None

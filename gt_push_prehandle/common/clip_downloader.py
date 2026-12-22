"""Clip 下载组件 - clip_addr 直下 / zip_addr 下载 / raw_data_addr 兜底

只负责下载, zip 不解压 (解压由流水线下 GT 下载后执行),
解压后上传 clip + GT, 再进行 pcd->npy / png->jpg 转换。
"""

import logging
import shutil
import zipfile
from pathlib import Path

from gt_push_prehandle.common.bos_utils import (
    download_bos_dir, download_bos_file,
)
from gt_push_prehandle.common.clip_layout import resolve_data_root

logger = logging.getLogger(__name__)


def prepare_clip(row: dict, work_dir: str,
                 ak: str, sk: str, endpoint: str,
                 dry_run: bool = False,
                 download_workers: int = 8,
                 exclude_dirs: list = None) -> tuple:
    """准备 clip 本地目录 (只负责下载, zip 不解压)。

    优先级 (zip_addr 优先, 不管 clip_addr 是否为空; avm 项目例外, clip_addr 优先):
      1. avm 项目 + clip_addr 非空: 直接下载 clip_addr 目录 (忽略 zip_addr)
      2. zip_addr 非空 + 以 .zip 结尾: 下载 zip 到 work_dir/_zip_cache/, 暂不解压
      3. zip_addr 非空 + 非 .zip (目录形式): 按目录下载到 work_dir/{clip_name}
      4. zip_addr 为空 + clip_addr 非空: 直接下载 clip_addr 目录到 work_dir/{clip_name}
      5. clip_addr/zip_addr 都为空: 兜底下载 raw_data_addr 目录

    :param download_workers: clip 内部文件下载并发数
    :param exclude_dirs: clip_addr 直下时跳过的第一级子目录名列表 (仅 clip_addr 路径生效)
    :return: (clip_dir, src_kind, zip_local_path, error)
             src_kind: "zip" (zip 文件) / "zip_dir" (目录) / "clip" (直下) / "raw" (兜底)
             zip_local_path: zip 文件本地路径 (仅 src_kind="zip" 时非空)
    """
    clip_name = row["clip_name"]
    clip_addr = (row.get("clip_addr") or "").strip()
    zip_addr = (row.get("zip_addr") or "").strip()
    raw_data_addr = (row.get("raw_data_addr") or "").strip()
    clip_dir = Path(work_dir) / clip_name

    if not clip_addr and not zip_addr and not raw_data_addr:
        return None, "", None, "clip_addr / zip_addr / raw_data_addr 均为空"

    # avm 项目: clip_addr 优先 (clip_addr 非空时直下, 忽略 zip_addr)
    _prefer_clip = str(row.get("project") or "").strip() == "avm" and bool(clip_addr)

    if dry_run:
        if _prefer_clip:
            src, kind = clip_addr, "clip"
        elif zip_addr:
            src = zip_addr
            kind = "zip" if zip_addr.lower().endswith(".zip") else "zip_dir"
        elif clip_addr:
            src, kind = clip_addr, "clip"
        else:
            src, kind = raw_data_addr, "raw"
        logger.info("[%s] [DRY-RUN] 将下载: %s (kind=%s)", clip_name, src, kind)
        return clip_dir, kind, None, None

    # 路径一: zip_addr 不为空, 优先下载 (不管 clip_addr 是否为空)
    #   - zip_addr 以 .zip 结尾: 下载为单文件, 后续 Step 3 解压 + 上传
    #   - zip_addr 非 .zip (目录形式): 按目录下载, 后续 Step 3 直接上传
    #   - avm 例外: clip_addr 非空时跳过本路径, 走路径二直下 clip_addr
    if zip_addr and not _prefer_clip:
        if zip_addr.lower().endswith(".zip"):
            # zip 文件模式
            kind = "zip"
            logger.info("[%s] Step 1: zip_addr 为 zip 文件, 优先下载 -> %s (暂不解压)",
                        clip_name, zip_addr)
            zip_dir = Path(work_dir) / "_zip_cache"
            zip_dir.mkdir(parents=True, exist_ok=True)
            zip_local = zip_dir / Path(zip_addr.rstrip("/")).name
            # 强制重新下载: 清掉上次残留的同名 zip (download_bos_file 对已存在文件会跳过)
            if zip_local.exists():
                try:
                    zip_local.unlink()
                except OSError as e:
                    logger.warning("[%s] 删除残留 zip 失败: %s - %s", clip_name, zip_local, e)
            download_bos_file(ak, sk, endpoint, zip_addr, str(zip_local))
            logger.info("[%s] zip 已下载: %s (待 Step 3 解压)", clip_name, zip_local)
            return clip_dir, kind, str(zip_local), None
        else:
            # 目录模式: zip_addr 指向一个 BOS 目录, 按目录下载
            kind = "zip_dir"
            logger.info("[%s] Step 1: zip_addr 为目录, 优先下载 -> %s (workers=%d)",
                        clip_name, zip_addr, download_workers)
            files = download_bos_dir(ak, sk, endpoint, zip_addr, str(clip_dir),
                                     download_workers=download_workers,
                                     exclude_dirs=exclude_dirs)
            if not files:
                return None, "", None, f"zip_addr 目录下载结果为空: {zip_addr}"
            return clip_dir, kind, None, None

    # 路径二: clip_addr 不为空, 直接下载 clip_addr 数据
    #   (zip_addr 为空, 或 avm 项目 clip_addr 优先)
    if clip_addr:
        kind = "clip"
        logger.info("[%s] Step 1: 直下 clip_addr -> %s (workers=%d%s)",
                    clip_name, clip_addr, download_workers,
                    f", 排除目录={exclude_dirs}" if exclude_dirs else "")
        files = download_bos_dir(ak, sk, endpoint, clip_addr, str(clip_dir),
                                 download_workers=download_workers,
                                 exclude_dirs=exclude_dirs)
        if not files:
            return None, "", None, f"clip_addr 下载结果为空: {clip_addr}"
        return clip_dir, kind, None, None

    # 路径三: clip_addr/zip_addr 都为空, 兜底下载 raw_data_addr
    kind = "raw"
    logger.info("[%s] Step 1: clip_addr/zip_addr 均为空, 兜底下载 raw_data_addr -> %s (workers=%d)",
                clip_name, raw_data_addr, download_workers)
    files = download_bos_dir(ak, sk, endpoint, raw_data_addr, str(clip_dir),
                             download_workers=download_workers)
    if not files:
        return None, "", None, f"raw_data_addr 下载结果为空: {raw_data_addr}"
    return clip_dir, kind, None, None


def extract_zip(zip_local: str, work_dir: str, clip_name: str) -> tuple:
    """解压 zip 到 work_dir, 返回 (clip_dir, error)

    zip 内自带同名根目录 ({clip_name}), 解压后即 work_dir/{clip_name}
    """
    work_path = Path(work_dir)
    work_path.mkdir(parents=True, exist_ok=True)
    clip_dir = work_path / clip_name

    logger.info("[%s] 解压 %s -> %s", clip_name, zip_local, work_path)
    try:
        with zipfile.ZipFile(zip_local) as zf:
            zf.extractall(work_path)
    except zipfile.BadZipFile as e:
        return None, f"zip 解压失败: {e}"

    # zip 必须包含同名根目录 ({clip_name}), 否则报错
    if not clip_dir.is_dir():
        return None, (f"zip 内无同名根目录 {clip_name}/, "
                      f"解压内容散落于 {work_path}, 请检查 zip 打包结构")

    logger.info("[%s] 解压完成: %s", clip_name, clip_dir)
    return clip_dir, None


def download_lane_localization(clip_addr: str, clip_dir: str,
                               ak: str, sk: str, endpoint: str,
                               download_workers: int = 8) -> tuple:
    """lane_bev_2d 定位数据就位: 优先 localization_v2, 兜底 localization。

    Step 1 已按 v2 是否存在选择性下载 (localization_v2 或 localization),
    因此优先本地处理, 本地均无时才从 BOS 兜底下载:
      0. 本地 localization_v2 含 json → json 平铺移入 localization/
      1. 本地 localization 含 json → 嵌套 json 平铺到顶层后复用
      2. clip_addr/localization_v2 含 json → 下载到 localization/
      3. 否则 clip_addr/localization 含 json → 下载到 localization/

    json 无论嵌套多深均递归收集并平铺到 localization/ 顶层
    (后续定位对齐/删除只扫顶层 *.json);
    BOS 下载采用临时目录中转, 成功后替换本地 localization (避免混杂);
    v2 内容就位后删除本地残留 localization_v2 目录 (避免推送重复数据)。

    :return: (本地 localization 目录, 平铺后的 json 数, error)
    """
    data_root = resolve_data_root(clip_dir)
    loc_dst = data_root / "localization"
    loc_v2_local = data_root / "localization_v2"

    def _flatten_jsons_into(dst: Path, src_dir: Path) -> int:
        """递归收集 src_dir 下所有 json, 平铺移动到 dst 顶层。返回 json 数

        源无 json 时兜底: 整体移动 src_dir 内容 (保持旧行为)。
        同名冲突时保留先到者。完成后清理 src_dir 下残留空子目录。
        """
        jsons = sorted(p for p in src_dir.rglob("*.json") if p.is_file())
        dst.mkdir(parents=True, exist_ok=True)
        if not jsons:
            for item in src_dir.iterdir():
                target = dst / item.name
                if item != target and not target.exists():
                    shutil.move(str(item), str(target))
            return 0
        moved = 0
        for jf in jsons:
            target = dst / jf.name
            if jf == target:
                moved += 1
                continue
            if target.exists():
                jf.unlink()  # 同名冲突: 保留已到 localization 顶层的
                continue
            shutil.move(str(jf), str(target))
            moved += 1
        # 清理源目录下残留的空子目录 (src_dir == dst 时同样适用)
        for d in sorted((p for p in src_dir.rglob("*") if p.is_dir()),
                        key=lambda p: len(p.parts), reverse=True):
            try:
                if not any(d.iterdir()):
                    d.rmdir()
            except OSError:
                pass
        return moved

    def _replace_loc_from(tmp_dir: Path) -> int:
        """用临时目录 json (递归平铺) 替换本地 localization, 返回 json 数"""
        if loc_dst.exists():
            shutil.rmtree(loc_dst, ignore_errors=True)
        return _flatten_jsons_into(loc_dst, tmp_dir)

    def _adopt_v2(src_dir: Path) -> tuple:
        """将 v2 目录 json 平铺移入 localization 并清理残留"""
        n = _replace_loc_from(src_dir)
        if src_dir.exists():
            shutil.rmtree(src_dir, ignore_errors=True)
        logger.info("localization_v2 已就位到 localization: %s (%d 个 json)",
                    loc_dst, n)
        return str(loc_dst), n, None

    # 0. 本地优先: localization_v2 存在则平铺移入 localization
    if loc_v2_local.is_dir() and any(loc_v2_local.rglob("*.json")):
        return _adopt_v2(loc_v2_local)
    # 1. 本地已有 localization (源无 v2 时的兜底内容):
    #    嵌套 json 平铺到顶层后复用
    if loc_dst.is_dir() and any(loc_dst.rglob("*.json")):
        n = _flatten_jsons_into(loc_dst, loc_dst)
        logger.info("本地 localization 就位 (%d 个 json)", n)
        return str(loc_dst), n, None

    if clip_addr and str(clip_addr).strip().startswith("bos:/"):
        base = clip_addr.rstrip("/")
        tmp_loc = data_root / "_loc_download_tmp"
        try:
            # 2. 优先: localization_v2
            v2_url = base + "/localization_v2"
            logger.info("尝试下载定位 (优先 v2): %s", v2_url)
            files = download_bos_dir(ak, sk, endpoint, v2_url, str(tmp_loc),
                                     download_workers=download_workers)
            src_kind = "localization_v2"
            if not files:
                # 3. 兜底: localization
                loc_url = base + "/localization"
                logger.info("localization_v2 不存在, 下载 localization: %s", loc_url)
                if tmp_loc.exists():
                    shutil.rmtree(tmp_loc, ignore_errors=True)
                files = download_bos_dir(ak, sk, endpoint, loc_url, str(tmp_loc),
                                         download_workers=download_workers)
                src_kind = "localization"
            if not files:
                return None, 0, (f"clip_addr 下未找到定位数据: "
                                 f"{base}/localization_v2 和 {base}/localization 均为空")
            n = _replace_loc_from(tmp_loc)
            logger.info("定位下载完成: %d 个文件 (%s), json 平铺 %d 个 -> %s",
                        len(files), src_kind, n, loc_dst)
            return str(loc_dst), n, None
        finally:
            if tmp_loc.exists():
                shutil.rmtree(tmp_loc, ignore_errors=True)

    return None, 0, "本地未找到定位数据 (localization_v2 / localization 均无 json)"


def download_gt(gt_path: str, clip_dir: str,
                ak: str, sk: str, endpoint: str,
                project: str = "",
                download_workers: int = 8) -> tuple:
    """下载 GT 到 clip_dir 下, 返回 (本地 GT 路径, error)

    每次都强制下载并覆盖本地已有 GT (包括 Step 1 随 clip_addr/zip 带下来的旧数据):
    下载前先清空本地目标目录, 保证本地 GT 与远端完全一致 (不会残留旧文件)。

    按 project 区分下载行为 (统一下到 clip_dir 下, 便于下游直接读取):
      - three_d_fusion (默认): 下载 gt_path -> clip_dir/label_result/
      - lane_bev_2d (车道线):   优先下载 gt_path/clips_200x100 -> clip_dir/clips_200x100/
        - clips_200x100 不存在时, 回退下载 gt_path/{clip_name}.json ->
          clip_dir/label_result/{clip_name}.json, 由 converter 切分生成 clips_200x100

    后续推送时:
      - three_d_fusion: Step 5.5 label_result → GT_OBJECT_V2
      - lane_bev_2d: clips_200x100 原名跟随 clip 一起推送, 不重命名
    """
    if not gt_path:
        return None, "gt_path 为空"

    # 按项目区分: 车道线项目只下载 clips_200x100 子目录,
    # 统一放在 clip_dir 下 (与原始数据同级), 不再走 data_root
    is_lane_bev = project == "lane_bev_2d"
    if is_lane_bev:
        gt_local_dir = str(Path(clip_dir) / "clips_200x100")
        src_path = gt_path.rstrip("/") + "/clips_200x100"
    else:
        gt_local_dir = str(Path(clip_dir) / "label_result")
        src_path = gt_path
    clip_name = Path(clip_dir).name

    # 覆盖语义: 先清空本地已有 GT 目录 (可能来自 clip_addr 直下 / zip 解压),
    # 避免 download_bos_dir 的"已存在即跳过"导致旧 GT 掩盖远端新内容;
    # 下载失败会直接报错终止, 不会静默使用旧数据。
    if Path(gt_local_dir).exists():
        logger.info("[%s] Step 2: 清空本地已有 GT 目录 (覆盖下载): %s",
                    clip_name, gt_local_dir)
        shutil.rmtree(gt_local_dir, ignore_errors=True)

    def _do_download(src: str, dst: str) -> list:
        """统一 bos:/ 与 /mnt/data/bos/ 两种路径格式的下载

        路径识别:
          - 以 .json 结尾 -> download_bos_file (避免被 download_bos_dir 当目录列举返回空)
          - 否则 -> download_bos_dir (目录下载)
        """
        if src.startswith("bos:/"):
            bos_url = src
        elif src.startswith("/mnt/data/bos/"):
            bos_url = "bos:/" + src[len("/mnt/data/bos/"):]
        else:
            return []
        logger.info("[%s] Step 2: 下载 gt_path (project=%s) -> %s (workers=%d)",
                    clip_name, project or "three_d_fusion(default)", bos_url, download_workers)
        if bos_url.endswith(".json"):
            # 单文件下载 (回退路径下载全图标注 JSON)
            Path(dst).mkdir(parents=True, exist_ok=True)
            local_path = str(Path(dst) / Path(bos_url.rstrip("/")).name)
            try:
                download_bos_file(ak, sk, endpoint, bos_url, local_path)
                return [local_path]
            except Exception as e:
                logger.error("[%s] 单文件下载失败: %s - %s", clip_name, bos_url, e)
                return []
        return download_bos_dir(ak, sk, endpoint, bos_url, dst,
                                download_workers=download_workers)

    files = _do_download(src_path, gt_local_dir)
    if files:
        return gt_local_dir, None

    # clips_200x100 下载为空
    if is_lane_bev:
        # 回退: 下载 {clip_name}.json 到 label_result, 由 converter 切分
        json_dst_dir = str(Path(clip_dir) / "label_result")
        # 同样先清空, 避免残留旧 JSON / 旧目录干扰 (download_bos_file 存在即跳过)
        if Path(json_dst_dir).exists():
            shutil.rmtree(json_dst_dir, ignore_errors=True)
        Path(json_dst_dir).mkdir(parents=True, exist_ok=True)
        json_src = gt_path.rstrip("/") + "/" + clip_name + ".json"
        logger.info("[%s] clips_200x100 不存在, 回退下载 %s -> %s",
                    clip_name, json_src, json_dst_dir)
        json_files = _do_download(json_src, json_dst_dir)
        if not json_files:
            return None, (f"lane_bev_2d: clips_200x100 和 {clip_name}.json "
                          f"均下载失败. 请确认 GT 路径下存在 clips_200x100 或 {clip_name}.json")
        json_path = str(Path(json_dst_dir) / (clip_name + ".json"))
        logger.info("[%s] 全图 JSON 已下载: %s (待 converter 切分生成 clips_200x100)",
                    clip_name, json_path)
        return json_path, None

    return None, f"gt_path 下载结果为空: {src_path}"

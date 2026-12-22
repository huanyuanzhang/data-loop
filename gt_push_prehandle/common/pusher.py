"""推送组件 - 将处理后的 clip 数据推送到目标 bucket (bucket/AK 可配置)"""

import json
import logging
import tempfile
import time
from pathlib import Path
from typing import Dict, List

from gt_push_prehandle.common.bos_utils import (
    list_bos_objects, make_bos_client, parse_bos_url,
    upload_dir, upload_single_file,
)

logger = logging.getLogger(__name__)


# 推送完整性校验: 哪些一级子目录必须与 actual_frame_count 一致
#   - frames: 帧 JSON (始终校验)
#   - *_lidar: 点云 PCD (按目录名校验)
#   - *_camera: 图片 JPG/PNG (按目录名校验)
#   - GT_OBJECT_V2: 仅 three_d_fusion 项目才需要校验
def check_already_pushed(ak: str, sk: str, endpoint: str,
                        src_bucket: str, date: str, project: str,
                        clip_name: str,
                        dry_run: bool = False) -> Dict[str, object]:
    """检查 clip 是否已经推送过且校验通过: 读取 bos:/{src_bucket}/gt_push_info/parse/{date}/{project}/{clip_name}.json,
    若文件存在且其 push_verify.passed == true, 则判定为已推送完成, 跳过解析流程。

    路径约定 (与 push_clip_stats_info 一致):
      - project 非空: gt_push_info/parse/{date}/{project}/{clip_name}.json
      - project 为空: gt_push_info/parse/{date}/{clip_name}.json (project 为空兑底)

    行为表:
      - BOS 凭证/bucket/date/clip_name 任意为空  -> skip=False, reason=missing_input
      - 文件不存在 (get_object 报 NoSuchKey 等)  -> skip=False, reason=not_found
      - 文件存在但 push_verify 不存在/不通过    -> skip=False, reason=verify_not_passed
      - 文件存在且 push_verify.passed == true   -> skip=True,  reason=already_pushed_and_verified
      - 下载/解析异常                          -> skip=False, reason=error, 并记录错误详情
      - dry_run=True                           -> skip=False, reason=dry_run

    :return: {
        "skip":        bool,         # 是否跳过当前 clip
        "reason":      str,          # 跳过/不跳过的原因
        "remote_key":  str,          # 实际查询的 BOS key
        "existing":    dict | None,  # 下载到的 {clip_name}.json 内容 (跳过时提供供复用)
        "verify_passed": bool | None,  # 读到的 push_verify.passed (None 表示文件不存在/无 push_verify)
        "error":       str | None,   # 异常描述
    }
    """
    out: Dict[str, object] = {
        "skip": False,
        "reason": "",
        "remote_key": "",
        "existing": None,
        "verify_passed": None,
        "error": None,
    }
    if dry_run:
        out["reason"] = "dry_run"
        return out
    if not ak or not sk or not endpoint or not src_bucket or not date or not clip_name:
        out["reason"] = "missing_input"
        out["error"] = (
            f"凭证/bucket/date/clip_name 不全: "
            f"ak={'Y' if ak else 'N'}, sk={'Y' if sk else 'N'}, endpoint={'Y' if endpoint else 'N'}, "
            f"src_bucket={src_bucket!r}, date={date!r}, clip_name={clip_name!r}"
        )
        return out

    project = str(project or "").strip()
    date = str(date).strip()
    if project:
        remote_key = f"gt_push_info/parse/{date}/{project}/{clip_name}.json"
    else:
        remote_key = f"gt_push_info/parse/{date}/{clip_name}.json"
    out["remote_key"] = remote_key

    try:
        client = make_bos_client(ak, sk, endpoint)
    except Exception as e:
        out["reason"] = "error"
        out["error"] = f"创建 BOS 客户端失败: {e}"
        return out

    # 下载对象 (使用 SDK 原生 get_object, 不引入额外文件 IO)
    try:
        resp = client.get_object(src_bucket, remote_key)
    except Exception as e:
        # BOS 常见异常: NoSuchKey / NotFound / 404 / “key does not exist” — 统一视为 “不存在”
        # 同时检查异常类名与消息文本 (部分 SDK 把 NoSuchKey 放在 message 里,
        # BceServerError 报 “The specified key does not exist.”)
        err_name = type(e).__name__
        err_str = str(e)
        combined = (err_name + " " + err_str).lower()
        if ("nosuchkey" in combined or "notfound" in combined
                or "404" in err_str
                or "not found" in combined
                or "key does not exist" in combined
                or "does not exist" in combined):
            out["reason"] = "not_found"
        else:
            out["reason"] = "error"
            out["error"] = f"下载 {clip_name}.json 失败: {err_name}: {err_str}"
        return out

    # 读取 body
    body = getattr(resp, "body", None)
    if body is None:
        # 一些 SDK 变体在响应上直接提供 data
        body = getattr(resp, "data", None)
    if body is None:
        out["reason"] = "error"
        out["error"] = "BOS 响应 body 为空"
        return out
    try:
        raw = body.read() if hasattr(body, "read") else body
        if hasattr(raw, "decode"):
            text = raw.decode("utf-8")
        else:
            text = bytes(raw).decode("utf-8")
    except Exception as e:
        out["reason"] = "error"
        out["error"] = f"读取 body 失败: {e}"
        return out

    # 解析 JSON
    try:
        existing = json.loads(text)
    except Exception as e:
        out["reason"] = "error"
        out["error"] = f"JSON 解析失败: {e}"
        return out
    if not isinstance(existing, dict):
        out["reason"] = "error"
        out["error"] = f"JSON 顶层不是 dict: {type(existing).__name__}"
        return out
    out["existing"] = existing

    # 检查 push_verify.passed
    pv = existing.get("push_verify")
    if not isinstance(pv, dict):
        out["reason"] = "verify_not_passed"
        out["verify_passed"] = None
        return out
    passed = bool(pv.get("passed"))
    out["verify_passed"] = passed
    if passed:
        out["skip"] = True
        out["reason"] = "already_pushed_and_verified"
    else:
        out["reason"] = "verify_not_passed"
    return out


def _list_bos_root_objects(client, bucket: str, prefix: str) -> list:
    """列举 prefix 下的直接对象 (不含任何子目录下的文件, 不含目录占位符)。"""
    if not prefix.endswith("/"):
        prefix += "/"
    objects = list_bos_objects(client, bucket, prefix)
    if not prefix:
        return objects
    plen = len(prefix)
    return [o for o in objects if o.key != prefix and "/" not in o.key[plen:]]


def _list_bos_first_level(client, bucket: str, prefix: str) -> List[Dict[str, str]]:
    """列举 prefix 下的一级子项 (子目录 + 文件, 不含目录占位符)。

    返回: [{"name": "front_long_lidar", "is_dir": bool, "key": "完整 key"}, ...]
    """
    if not prefix.endswith("/"):
        prefix += "/"
    items = list_bos_objects(client, bucket, prefix)
    seen: Dict[str, Dict[str, str]] = {}
    for obj in items:
        rel = obj.key[len(prefix):]
        if not rel:
            continue
        head = rel.split("/", 1)[0]
        if head in seen:
            continue
        # 是否为子目录: 存在以 head/ 开头的对象, 且 head 自身不是文件
        is_dir = any(o.key[len(prefix):].startswith(head + "/") and o.key != prefix + head
                     for o in items)
        seen[head] = {
            "name": head,
            "is_dir": is_dir,
            "key": prefix + head,
        }
    return list(seen.values())


def verify_pushed_files(push_addr: str, ak: str, sk: str, endpoint: str,
                        actual_frame_count: int,
                        project: str = "",
                        data_root_prefix: str = "",
                        expected_videos: int = 0) -> Dict[str, object]:
    """校验推送到 BOS 的 clip 目录下各子目录文件数是否与 actual_frame_count 一致,
    并额外校验 meta.json 与视频文件存在性。

    校验范围 (在 push_addr 路径下):
      - frames/                            -> JSON 计数, expected=actual_frame_count
      - *_lidar/                           -> PCD 计数,   expected=actual_frame_count
      - *_camera/                          -> 图片计数,   expected=actual_frame_count
      - GT_OBJECT_V2/  (仅 three_d_fusion) -> JSON 计数,  expected=actual_frame_count
      - localization/                      -> JSON 计数,  与点云/图片同级走同一遍历, 但仅统计
                                              (skipped=True, 不参与 result["passed"], 后续再评估
                                               是否与 actual_frame_count 对比)
      - meta.json (根目录)                 -> 存在性,    必检, 缺失则 passed=False
      - videos/ 下的 MP4/AVI 或根目录 {clip_name}.mp4 -> expected=expected_videos

    :param push_addr: 推送后的 BOS URL, 如 bos:/{bucket}/{prefix}/{clip_name}
    :param actual_frame_count: 期望的文件数 (即 frames/*.json 数)
    :param project: 业务模块名, 用于判断是否校验 GT_OBJECT_V2
    :param data_root_prefix: clip 下数据根目录的相对路径前缀 (默认空, 即 push_addr 直接为数据根;
                            若 push_addr 包含一层 wrapper 子目录, 传 wrapper 名)
    :param expected_videos: 期望的视频数, 0 表示不校验视频
    :return: {
        "passed": bool,
        "actual_frame_count": int,
        "checks": [
            {"dir": "frames", "count": int, "expected": int, "passed": bool, "skipped": bool}, ...
        ],
        "errors": [str, ...]
    }
    """
    result: Dict[str, object] = {
        "passed": True,
        "actual_frame_count": int(actual_frame_count) if actual_frame_count else 0,
        "checks": [],
        "errors": [],
    }
    expected = int(actual_frame_count) if actual_frame_count else 0
    if not push_addr or not str(push_addr).startswith("bos:/"):
        result["passed"] = False
        result["errors"].append(f"push_addr 非法: {push_addr!r}")
        return result
    if expected <= 0:
        result["passed"] = False
        result["errors"].append(f"actual_frame_count 无效: {actual_frame_count!r}")
        return result
    if not ak or not sk:
        result["passed"] = False
        result["errors"].append("AK/SK 为空, 无法校验")
        return result

    try:
        client = make_bos_client(ak, sk, endpoint)
    except Exception as e:
        result["passed"] = False
        result["errors"].append(f"创建 BOS 客户端失败: {e}")
        return result

    bucket, key = parse_bos_url(push_addr)
    root_prefix = key.rstrip("/")
    if data_root_prefix:
        root_prefix = f"{root_prefix}/{data_root_prefix.strip('/')}" if root_prefix \
            else data_root_prefix.strip("/")

    # 列举一级子目录
    try:
        first_level = _list_bos_first_level(client, bucket, root_prefix + "/")
    except Exception as e:
        result["passed"] = False
        result["errors"].append(f"列举根目录失败: {root_prefix}: {e}")
        return result

    # 决定需要校验的子目录
    #   - frames: 帧 JSON (始终校验, 与 actual_frame_count 对比)
    #   - *_lidar: 点云 PCD (按目录名校验, 与 actual_frame_count 对比)
    #   - *_camera: 图片 JPG/PNG (按目录名校验, 与 actual_frame_count 对比)
    #   - GT_OBJECT_V2: 仅 three_d_fusion/avm 项目才需要校验, 与 actual_frame_count 对比
    #   - localization: 定位 JSON, 与点云/图片同级走同一个遍历循环,
    #                   但仅统计文件数 (is_stat_only=True), 不与 actual_frame_count 对比
    targets: List[tuple] = []  # [(subdir_name, full_prefix)]
    for it in first_level:
        name = it["name"]
        if not it["is_dir"]:
            # 根目录散落文件 (如 metadata.yaml) 不校验
            continue
        if name == "frames":
            targets.append((name, it["key"]))
        elif name.endswith("_lidar") or name.endswith("_camera"):
            targets.append((name, it["key"]))
        elif name == "GT_OBJECT_V2" and project in ("three_d_fusion", "avm"):
            targets.append((name, it["key"]))
        elif name == "localization":
            # 定位数据, 走主循环统一处理 (仅统计不参与完整性判断)
            targets.append((name, it["key"]))

    if not targets:
        result["passed"] = False
        result["errors"].append(f"根目录下未发现可校验的子目录: {root_prefix}")
        return result

    for sub_name, sub_prefix in targets:
        # localization 走同一遍历但仅统计, 不参与完整性判断 (后续再评估是否与 actual_frame_count 对比)
        is_stat_only = (sub_name == "localization")
        # 决定校验文件类型 (frames/GT_OBJECT_V2/localization 算 JSON, lidar 算 PCD, camera 算图片)
        if sub_name in ("frames", "GT_OBJECT_V2", "localization"):
            file_ext = (".json",)
        elif sub_name.endswith("_lidar"):
            file_ext = (".pcd",)
        else:  # _camera
            file_ext = (".jpg", ".jpeg", ".png")
        try:
            objects = list_bos_objects(client, bucket, sub_prefix + "/")
        except Exception as e:
            if not is_stat_only:
                result["passed"] = False
            result["errors"].append(f"列举 {sub_name} 失败: {e}")
            result["checks"].append({
                "dir": sub_name, "count": 0,
                "expected": 0 if is_stat_only else expected,
                "passed": not is_stat_only,  # stat-only: 永远 passed=True
                "skipped": is_stat_only,
            })
            continue
        matched = [o for o in objects
                   if not o.key.endswith("/") and o.key.lower().endswith(file_ext)]
        count = len(matched)
        if is_stat_only:
            # 仅统计, 不与 actual_frame_count 对比, 不影响 result["passed"]
            passed = True
            expected_for_check = 0
        else:
            passed = (count == expected)
            expected_for_check = expected
            if not passed:
                result["passed"] = False
        result["checks"].append({
            "dir": sub_name,
            "count": count,
            "expected": expected_for_check,
            "passed": passed,
            "skipped": is_stat_only,
        })

    # ---- 额外校验: meta.json (存在性, 必检) ----
    # push 根目录下应存在 meta.json (数据根目录标定, 由 calib_converter 从
    # calibration/hardware_config.json 生成, 下游视频投影必需), 通过 root 层列举直接定位;
    # 缺失则校验不通过 (passed=False)
    try:
        root_objects = _list_bos_root_objects(client, bucket, root_prefix)
    except Exception as e:
        root_objects = []
        result["errors"].append(f"列举根目录对象失败: {e}")
    meta_found = any(Path(o.key).name == "meta.json" for o in root_objects)
    meta_count = 1 if meta_found else 0
    if not meta_found:
        result["passed"] = False
        result["errors"].append(f"meta.json 缺失: {root_prefix}/meta.json")
    result["checks"].append({
        "dir": "meta.json",
        "count": meta_count,
        "expected": 1,
        "passed": meta_found,
        "skipped": False,
    })

    # ---- 额外校验: 视频文件 (存在性, 数量 = expected_videos) ----
    if expected_videos > 0:
        # 优先查找 videos/ 子目录
        video_count = 0
        try:
            videos_prefix = f"{root_prefix}/videos" if root_prefix else "videos"
            video_objs = list_bos_objects(client, bucket, videos_prefix + "/")
            video_count = sum(1 for o in video_objs
                              if not o.key.endswith("/")
                              and o.key.lower().endswith((".mp4", ".avi")))
        except Exception as e:
            result["errors"].append(f"列举 videos 失败: {e}")
        # 兜底: 根目录下 {clip_name}.mp4 (历史布局)
        if video_count == 0 and root_objects:
            clip_name_root = Path(root_prefix).name
            for o in root_objects:
                if Path(o.key).name == f"{clip_name_root}.mp4":
                    video_count += 1
                    break
        videos_passed = (video_count >= expected_videos)
        if not videos_passed:
            result["passed"] = False
        result["checks"].append({
            "dir": "videos",
            "count": video_count,
            "expected": expected_videos,
            "passed": videos_passed,
            "skipped": False,
        })

    return result


def push_clip(clip_dir: str, clip_name: str,
              dst_ak: str, dst_sk: str, dst_endpoint: str,
              dst_upload_base: str,
              upload_workers: int = 4,
              dry_run: bool = False,
              exclude_patterns: list = None) -> tuple:
    """将本地 clip 目录推送到目标 bucket。

    推送内容: 整个 clip_dir (默认含 GT_OBJECT_V2, 即重命名后的真值目录)
    排除项: label_result (Step 5.5 重命名失败时的兜底保护)
            + metadata.yaml / summary.json / desc.yaml (元数据与统计文件不推送)
            + exclude_patterns 调用方额外指定的排除项
            (如 lane_bev_2d 传入 GT_OBJECT_V2, 不推送真值)

    :param dst_upload_base: 目标根路径, 如 bos:/{dst_bucket}/{dst_prefix}
    :param exclude_patterns: 额外排除的目录/文件名列表 (叠加在默认排除项之上)
    :return: (push_addr, error)
    """
    # 打印 AK (脱敏: 仅显示前后各 4 位, 中间省略)
    ak_masked = _mask_credential(dst_ak) if dst_ak else "(empty)"
    excludes = ["label_result", "metadata.yaml", "summary.json", "desc.yaml"]
    for p in (exclude_patterns or []):
        if p not in excludes:
            excludes.append(p)
    print(f"[{clip_name}] Step 6: 推送到目标 bucket -> {dst_upload_base}/{clip_name}/")
    print(f"[{clip_name}]   推送 AK: {ak_masked}, endpoint: {dst_endpoint}, 排除: {excludes}")
    bos_url, err = upload_dir(
        dst_ak, dst_sk, dst_endpoint,
        clip_dir, dst_upload_base, tag=clip_name,
        dry_run=dry_run, upload_workers=upload_workers,
        exclude_patterns=excludes)
    if err:
        return None, f"推送失败: {err}"
    print(f"[{clip_name}] 推送完成: {bos_url}")
    return bos_url, None


def _mask_credential(value: str) -> str:
    """对凭证进行脱敏: 显示前 4 位和后 4 位, 中间用 * 替代。

    例如: ABCDEFGHIJKLMNOP -> ABCD********MNOP
    """
    if not value:
        return "(empty)"
    if len(value) <= 8:
        return "*" * len(value)
    return f"{value[:4]}{'*' * (len(value) - 8)}{value[-4:]}"


def push_clip_stats_info(src_ak: str, src_sk: str, src_endpoint: str,
                          src_bucket: str, date: str, clip_name: str,
                          stats: dict, tag: str = "",
                          project: str = "",
                          dry_run: bool = False) -> tuple:
    """将 clip 统计信息推送到源 BOS 的 gt_push_info/parse/{date}/{project}/{clip_name}.json。

    用于下游"gt_push_info" 看板消费: 下游消费者只需看 {clip_name}.json
    而不需要解析原始 clip 路径, 统计信息含项目/帧数/推地址/错误等。

    上传路径: bos:/{src_bucket}/gt_push_info/parse/{date}/{project}/{clip_name}.json
      (project 为空时回退为 gt_push_info/parse/{date}/{clip_name}.json)
    使用源 BOS 凭证 (src_ak/src_sk/src_endpoint), 与 push_clip 的目标凭证互不影响。

    :param src_bucket: 源 bucket 名 (与 clip_addr / raw_data_addr 中所含的 bucket 一致)
    :param date:      统计信息中的 date 字段 (YYYYMMDD), 为空时跳过
    :param stats:     clip 统计信息 dict, 会被序列化为 JSON
    :param project:   项目名 (如 three_d_fusion / lane_bev_2d), 作为上传目录的一级
    :return: (bos_url, error)
    """
    if not date or not str(date).strip():
        return None, "date 为空, 跳过统计信息上传"
    if not src_bucket:
        return None, "src_bucket 为空, 跳过统计信息上传"
    if not clip_name:
        return None, "clip_name 为空, 跳过统计信息上传"

    date = str(date).strip()
    project = str(project or "").strip()
    if project:
        remote_key = f"gt_push_info/parse/{date}/{project}/{clip_name}.json"
    else:
        remote_key = f"gt_push_info/parse/{date}/{clip_name}.json"

    # 生成本地临时文件: 保证不冲突 + 推送成功后清理
    tmp_dir = Path(tempfile.gettempdir())
    tmp_file = tmp_dir / f"clip_stats_{clip_name}_{int(time.time() * 1000)}.json"
    try:
        with open(tmp_file, "w", encoding="utf-8") as f:
            json.dump(stats, f, ensure_ascii=False, indent=2)
        bos_url, err = upload_single_file(
            src_ak, src_sk, src_endpoint,
            str(tmp_file), src_bucket, remote_key,
            tag=tag or clip_name, dry_run=dry_run,
        )
        if err:
            return None, err
        return bos_url, None
    except OSError as e:
        return None, f"生成统计信息临时文件失败: {e}"
    finally:
        try:
            if tmp_file.exists():
                tmp_file.unlink()
        except OSError:
            pass


def push_gt_to_src_bos(clip_dir: str, clip_addr: str,
                       src_ak: str, src_sk: str, src_endpoint: str,
                       gt_subdir: str = "label_result",
                       tag: str = "",
                       upload_workers: int = 4,
                       dry_run: bool = False) -> tuple:
    """将本地 GT 目录推送到源 BOS 的 clip_addr 路径下。

    适用场景 (prompt/1.txt 场景 2): clip_addr 不为空时, 原始 clip 数据已存在
    于源 BOS, 只需把 label_result 推回去与 clip_addr 数据放在一起 (后续 Step 5.5
    会将本地 label_result 改名为 GT_OBJECT_V2)。
    推送目标: bos:/{src_bucket}/{clip_addr_key}/{gt_subdir}/
    推送内容: {clip_dir}/{gt_subdir}/ 下所有文件

    :param clip_dir:   本地 clip 根目录 (含 GT 子目录)
    :param clip_addr:  源 BOS 路径, 如 bos:/bucket/some/path/{clip_name}
    :param src_ak/sk/endpoint: 源 BOS 凭证 (与原 clip_addr 一致)
    :param gt_subdir:  GT 子目录名, 默认 label_result (重命名前)
    :return: (bos_url, error)
    """
    if not clip_addr or not str(clip_addr).strip():
        return None, "clip_addr 为空, 跳过 GT 推送到源 BOS"
    if not clip_dir:
        return None, "clip_dir 为空, 跳过 GT 推送到源 BOS"

    # GT 目录定位: 统一在 clip_dir 下 (Step 2 已直接下载到 clip_dir/{gt_subdir})
    gt_local = Path(clip_dir) / gt_subdir
    if not gt_local.is_dir():
        return None, f"本地 GT 目录不存在: {gt_local}"
    if not any(gt_local.iterdir()):
        return None, f"本地 GT 目录为空: {gt_local}"

    # 解析 clip_addr 得到源 bucket 和路径
    try:
        src_bucket, src_key = parse_bos_url(clip_addr)
    except Exception as e:
        return None, f"解析 clip_addr 失败: {e}"
    if not src_bucket or not src_key:
        return None, f"clip_addr 解析后不完整: bucket={src_bucket!r}, key={src_key!r}"

    # 推送到 bos:/{src_bucket}/{src_key}/{gt_subdir}/
    upload_prefix = f"bos:/{src_bucket}/{src_key}"
    tag_eff = tag or Path(clip_dir).name

    if dry_run:
        print(f"[{tag_eff}] [DRY-RUN] 将推送 GT -> {upload_prefix}/{gt_subdir}/")
        return f"{upload_prefix}/{gt_subdir}/", None

    print(f"[{tag_eff}] 推送 GT -> {upload_prefix}/{gt_subdir}/")
    bos_url, err = upload_dir(
        src_ak, src_sk, src_endpoint,
        str(gt_local), upload_prefix, tag=tag_eff,
        dry_run=dry_run, upload_workers=upload_workers,
    )
    if err:
        return None, f"GT 推送到源 BOS 失败: {err}"
    print(f"[{tag_eff}] GT 推送完成: {bos_url}")
    return bos_url, None

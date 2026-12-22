"""前置流程 - CSV + 标签 JSON 匹配, 生成 tasks JSON

功能:
  1. 加载 CSV (clip_name, clip_addr, frame_count, raw_data_addr, zip_addr, gt_path, project)
     - date 列可选: 不为空时作为推送日期; 为空/缺失时用 build_tasks 调用时刻的当天日期
  2. 加载标签 JSON (可选, 用于补充标签信息和覆盖 gt_path 为本地路径)
  3. 按 clip_name 匹配, 生成 tasks JSON 数组
  4. 输出 tasks JSON 文件 (供解析流程 run_pipeline 消费)

tasks JSON 格式::

    [
        {
            "clip_name": "...",
            "clip_addr": "...",
            "frame_count": "...",
            "raw_data_addr": "...",
            "zip_addr": "...",
            "gt_path": "...",
            "project": "three_d_fusion",  # 业务模块名 (来自 CSV 同名列)
            "date": "20260811",            # 推送日期 (YYYYMMDD, CSV 列优先, 否则今天)
            "tag": [{...}]
        }
    ]

CSV date 列语义:
  - CSV 含 date 列且非空 → task["date"] = CSV 值
  - CSV 含 date 列但为空 → task["date"] = build_tasks 调用时刻的当天日期
  - CSV 不含 date 列 → task["date"] = build_tasks 调用时刻的当天日期

CSV 必填字段与去重:
  - 必填字段: date / clip_name / zip_addr / gt_path / project
  - 5 元组去重 key: (date, clip_name, zip_addr, gt_path, project)
  - clip_name 重复但 5 元组不同 → 整 clip 都不跑, 全部写 check_info.csv
  - 5 元组重复 → 后续行丢弃, 写 check_info.csv
  - 必填字段为空 → 丢弃, 写 check_info.csv (记录首个空字段名)
  - clip_name 一致性: zip_addr 非空时其文件名须与 clip_name 一致,
    clip_addr 非空时其末级目录名须与 clip_name 一致, 不一致则丢弃
  - check_info.csv 输出列同输入 + msg 列, 上传到
    bos:/{src_bucket}/gt_push_info/check/{push_date}/{源csv名}_check_info.csv

用法::

    # 作为模块调用
    from gt_push_prehandle.common.preprocess import run_preprocess
    tasks = run_preprocess(csv_path="input.csv", tag_file="tags.json")

    # 命令行
    python preprocess.py --csv input.csv --tag-file tags.json --output tasks.json
"""

from __future__ import annotations

import argparse
import json
from datetime import datetime
from pathlib import Path
from typing import List, Optional

from gt_push_prehandle.common.csv_loader import fetch_csv, load_rows

# CSV 核心字段 (tasks JSON 输出时只保留这些)
# project 字段决定解析流程走哪个业务模块 (来自 CSV 同名列)
# 注: date 字段由前置流程统一注入 (取 build_tasks 调用时刻的当天日期),
#     解析流程推送时使用该日期, 而非 datetime.now() 重新计算
# accept_detail_addr 为 CSV 新增可选列: 验收明细地址, 由前置流程透传到 task
# 顶层, 解析流程会写入 {clip_name}.json
# 注: CSV 列名兼容两种写法: accept_detail / accept_detail_addr (统一归一到 accept_detail_addr)
CORE_FIELDS = ["clip_name", "clip_addr", "frame_count",
               "raw_data_addr", "zip_addr", "gt_path", "project", "date",
               "accept_detail_addr"]

# CSV 必填字段 (校验用, 任一为空则丢入 check_info)
REQUIRED_TASK_FIELDS = ("date", "clip_name", "zip_addr", "gt_path", "project")
# 5 元组去重 key (顺序与 REQUIRED_TASK_FIELDS 保持一致, 仅作 None-safe 去重)
DEDUP_KEY_FIELDS = REQUIRED_TASK_FIELDS
# check_info.csv 附加列
CHECK_INFO_MSG_COLUMN = "msg"


def load_tags(tag_file: str) -> dict:
    """加载标签 JSON 文件, 返回 clip_name -> tag_entry 映射

    :param tag_file: 标签 JSON 文件路径
    :return: {clip_name: tag_dict} 映射
    """
    if not tag_file or not Path(tag_file).exists():
        return {}

    with open(tag_file, "r", encoding="utf-8") as f:
        data = json.load(f)

    tags = data.get("tag", [])
    mapping = {}
    for tag in tags:
        clip_name = tag.get("clip_name", "")
        if clip_name:
            mapping[clip_name] = tag

    print(f"[前置] 加载标签文件: {tag_file} (共 {len(mapping)} 个 clip)")
    return mapping


def _extract_tag_from_row(row: dict) -> dict:
    """从 CSV 行中提取标签信息 (核心 6 列以外的字段)

    CSV 格式:
        clip_name, clip_addr, frame_count, raw_data_addr, zip_addr, gt_path,
        task_id, supplier, vehicle_id, vehicle_model, data_source,
        scene, weather, sky, region, road_type, collection_method, ...

    核心 6 列作为 task 顶层字段, 其余列归入 tag。
    """
    tag = {}
    for key, value in row.items():
        if key.startswith("_"):      # 跳过内部字段 (_line 等)
            continue
        if key in CORE_FIELDS:
            continue
        if value:                    # 只保留非空值
            tag[key] = value
    return tag


def _dedup_key(row: dict) -> tuple:
    """生成 5 元组去重 key, None-safe。"""
    return tuple(str(row.get(k, "") or "").strip() for k in DEDUP_KEY_FIELDS)


def _row_all_columns(row: dict, csv_header: list) -> dict:
    """按 CSV 表头顺序返回行 (含 msg 列) 的副本, 避免原行被改。

    :param row:        csv.DictReader 解析出的行
    :param csv_header: csv 表头列表 (按出现顺序)
    :return: 新 dict, 包含 csv_header 全部列 + msg (空字符串)
    """
    out = {}
    for col in csv_header:
        if col.startswith("_"):
            continue
        out[col] = row.get(col, "")
    out[CHECK_INFO_MSG_COLUMN] = ""
    return out


def _find_first_empty_required_field(row: dict) -> str:
    """从 REQUIRED_TASK_FIELDS 中找出首个空字段名, 若全部非空则返回空串。"""
    for k in REQUIRED_TASK_FIELDS:
        v = row.get(k, "")
        if v is None or not str(v).strip():
            return k
    return ""


def _check_clip_name_consistency(row: dict) -> str:
    """校验 clip_name 与 zip_addr / clip_addr 的名称一致性。

    规则:
      - zip_addr 非空时, 其文件名 (去掉扩展名) 必须与 clip_name 一致
      - clip_addr 非空时, 其最后一级目录名必须与 clip_name 一致

    :return: 不一致时的错误描述; 一致或字段为空时返回空串
    """
    clip_name = str(row.get("clip_name", "") or "").strip()
    if not clip_name:
        return ""  # clip_name 为空由必填校验处理, 此处不重复报错

    # zip_addr: 取文件名 (去扩展名) 与 clip_name 比对
    zip_addr = str(row.get("zip_addr", "") or "").strip()
    if zip_addr:
        zip_stem = Path(zip_addr.rstrip("/")).stem
        if zip_stem != clip_name:
            return (f"clip_name 与 zip_addr 不一致: "
                    f"clip_name={clip_name!r}, zip 文件名={zip_stem!r}")

    # clip_addr: 取最后一级目录名与 clip_name 比对
    clip_addr = str(row.get("clip_addr", "") or "").strip()
    if clip_addr:
        last_part = Path(clip_addr.rstrip("/")).name
        if last_part != clip_name:
            return (f"clip_name 与 clip_addr 不一致: "
                    f"clip_name={clip_name!r}, 目录名={last_part!r}")

    return ""


def _validate_and_dedup(rows: List[dict], csv_header: Optional[list] = None) -> tuple:
    """校验必填字段 + 去重, 返回 (valid_rows, check_info_rows)。

    规则 (按顺序执行, 后续步骤依赖前面的丢弃标记):
      1. clip_name 冲突: 同一 clip_name 出现 >=2 次且 5 元组不完全相同
         → 整 clip 全部丢弃, 每行 msg 写
           "clip_name 重复但其他字段不同, 整 clip 跳过 (共 K 行)"
      2. 5 元组重复:    同 (date, clip_name, zip_addr, gt_path, project)
         → 保留首行, 后续重复行丢弃, msg
           "与第 {首行 line} 行重复 (5 元组完全相同)"
      3. 必填字段为空:  date / clip_name / zip_addr / gt_path / project
         任一为空 → 丢弃, msg "必填字段 {首个空字段} 为空"
      4. clip_name 一致性: zip_addr 非空时其文件名须与 clip_name 一致,
         clip_addr 非空时其末级目录名须与 clip_name 一致
         → 不一致则丢弃, msg 写具体不一致字段
      5. 剩余行 → valid_rows (进入 tasks)

    :param rows:       load_rows 返回的行列表 (含内部字段 _line)
    :param csv_header: CSV 表头 (用于 check_info 行按原顺序输出); 缺省时从 rows[*] keys 推断
    :return: (valid_rows, check_info_rows)
             valid_rows   - 通过所有校验的去重后的行列表
             check_info_rows - 被丢弃的行, 每行含 CSV 全部原列 + msg 列, 按 line 排序
    """
    if not rows:
        return [], []

    if not csv_header:
        # 从首行 keys 推断表头 (排除内部字段), 顺序可能与原 CSV 不一致
        seen = set()
        header: list = []
        for r in rows:
            for k in r.keys():
                if k.startswith("_"):
                    continue
                if k not in seen:
                    seen.add(k)
                    header.append(k)
        csv_header = header or list(DEDUP_KEY_FIELDS)

    # 按行号预排序 (保持原 CSV 顺序, 便于后续定位)
    rows_sorted = sorted(rows, key=lambda r: r.get("_line", 0))

    # ---- Step 1: clip_name 冲突判定 (5 元组不完全相同才算冲突) ----
    clip_name_groups: dict = {}  # clip_name -> [row, ...]
    for r in rows_sorted:
        cn = str(r.get("clip_name", "") or "").strip()
        if cn:
            clip_name_groups.setdefault(cn, []).append(r)

    # 只在 clip_name 出现 >=2 次且 5 元组不完全相同时才标冲突
    conflict_clips = set()
    for cn, lst in clip_name_groups.items():
        if len(lst) < 2:
            continue
        keys = {_dedup_key(r) for r in lst}
        if len(keys) > 1:  # 5 元组不完全相同 → 冲突
            conflict_clips.add(cn)
    # 冲突的整 clip 全部丢 (即使部分行 5 元组相同也丢, 按用户原话 "整 clip 都不跑")
    clip_name_conflict_rows: set = set()
    for cn in conflict_clips:
        for r in clip_name_groups[cn]:
            clip_name_conflict_rows.add(id(r))

    # ---- Step 2: 5 元组去重 (跳过 clip_name 冲突的整 clip) ----
    seen_keys: dict = {}  # 5 元组 -> 首行 row
    dup_dropped: set = set()  # 重复行 id

    for r in rows_sorted:
        if id(r) in clip_name_conflict_rows:
            continue
        key = _dedup_key(r)
        if key in seen_keys:
            dup_dropped.add(id(r))
        else:
            seen_keys[key] = r

    # ---- Step 3: 必填字段为空 (跳过前面已丢弃的行) ----
    empty_dropped: set = set()
    for r in rows_sorted:
        if id(r) in clip_name_conflict_rows or id(r) in dup_dropped:
            continue
        empty_field = _find_first_empty_required_field(r)
        if empty_field:
            empty_dropped.add(id(r))
            r["_empty_field"] = empty_field  # 临时标记, 后面写 msg 用

    # ---- Step 4: clip_name 与 zip_addr / clip_addr 名称一致性 (跳过前面已丢弃的行) ----
    mismatch_dropped: set = set()
    for r in rows_sorted:
        if id(r) in clip_name_conflict_rows or id(r) in dup_dropped or id(r) in empty_dropped:
            continue
        mismatch_msg = _check_clip_name_consistency(r)
        if mismatch_msg:
            mismatch_dropped.add(id(r))
            r["_mismatch_msg"] = mismatch_msg  # 临时标记, 后面写 msg 用

    # ---- 组装 check_info_rows (按 line 排序) ----
    check_info_rows: List[dict] = []
    clip_name_count_by_group = {cn: len(lst) for cn, lst in clip_name_groups.items()}

    def _msg_for_conflict(r: dict) -> str:
        cn = str(r.get("clip_name", "") or "").strip()
        k = clip_name_count_by_group.get(cn, 0)
        return f"clip_name 重复但其他字段不同, 整 clip 跳过 (共 {k} 行)"

    for r in rows_sorted:
        if id(r) in clip_name_conflict_rows:
            ci_row = _row_all_columns(r, csv_header)
            ci_row[CHECK_INFO_MSG_COLUMN] = _msg_for_conflict(r)
            check_info_rows.append(ci_row)
        elif id(r) in dup_dropped:
            ci_row = _row_all_columns(r, csv_header)
            first = seen_keys.get(_dedup_key(r))
            first_line = first.get("_line", "?") if first else "?"
            ci_row[CHECK_INFO_MSG_COLUMN] = f"与第 {first_line} 行重复 (5 元组完全相同)"
            check_info_rows.append(ci_row)
        elif id(r) in empty_dropped:
            ci_row = _row_all_columns(r, csv_header)
            ci_row[CHECK_INFO_MSG_COLUMN] = f"必填字段 {r.get('_empty_field', '')} 为空"
            check_info_rows.append(ci_row)
        elif id(r) in mismatch_dropped:
            ci_row = _row_all_columns(r, csv_header)
            ci_row[CHECK_INFO_MSG_COLUMN] = r.get("_mismatch_msg", "")
            check_info_rows.append(ci_row)

    # ---- 组装 valid_rows ----
    valid_rows: List[dict] = []
    dropped_ids = clip_name_conflict_rows | dup_dropped | empty_dropped | mismatch_dropped
    for r in rows_sorted:
        if id(r) in dropped_ids:
            continue
        # 清理临时标记
        r.pop("_empty_field", None)
        r.pop("_mismatch_msg", None)
        valid_rows.append(r)

    return valid_rows, check_info_rows


def build_tasks(csv_path: str, tag_file: str = "",
                ak: str = "", sk: str = "", endpoint: str = "",
                work_dir: str = "./gt_push_work") -> tuple:
    """从 CSV + 标签 JSON 构建 tasks 列表

    流程:
      1. 加载 CSV, 获取每个 clip 的基础信息
         - 核心 6 列 (clip_name/clip_addr/frame_count/raw_data_addr/zip_addr/gt_path)
           作为 task 顶层字段
         - 其余列 (task_id/supplier/vehicle_id/...) 归入 tag 数组
      2. 加载标签 JSON (可选), 按 clip_name 匹配
         - 匹配成功: 用标签 JSON 的信息合并/覆盖 tag, 并用标签 JSON 的 gt_path
           (本地路径) 覆盖 CSV 的 gt_path
         - 匹配失败: 保留 CSV 行中提取的 tag
      3. 校验必填字段 + 去重, 丢弃行写入 check_info_rows (由上层上传到 BOS)

    :param csv_path:  CSV 文件路径 (BOS 地址或本地路径)
    :param tag_file:  标签 JSON 文件路径 (可选)
    :param ak/sk/endpoint: BOS 凭证 (CSV 在 BOS 时需要)
    :param work_dir:  工作目录 (下载 CSV 用)
    :return: (tasks, check_info_rows) 元组
             - tasks           : 通过校验/去重的 task 列表 (进入解析流程)
             - check_info_rows : 被丢弃的行, 每行含 CSV 原列 + msg, 上层需上传到 BOS
    """
    # 1. 加载 CSV
    local_csv = fetch_csv(csv_path, work_dir, ak=ak, sk=sk, endpoint=endpoint)
    rows = load_rows(local_csv)
    if not rows:
        print("[前置] CSV 无有效记录")
        return [], []

    # 2. 校验必填字段 + 去重
    valid_rows, check_info_rows = _validate_and_dedup(rows)
    print(f"[前置] 校验/去重完成: 通过 {len(valid_rows)} 条, "
          f"丢弃 {len(check_info_rows)} 条 (写 check_info.csv)")
    if check_info_rows:
        # 摘要前 5 条 msg, 便于日志
        for r in check_info_rows[:5]:
            print(f"  - line {r.get('_line', '?')}: {r.get(CHECK_INFO_MSG_COLUMN, '')}")
        if len(check_info_rows) > 5:
            print(f"  - ... (其余 {len(check_info_rows) - 5} 条省略)")

    if not valid_rows:
        print("[前置] 校验后无有效行, 跳过 tasks 构建")
        return [], check_info_rows

    # 3. 加载标签 JSON
    tag_map = load_tags(tag_file) if tag_file else {}
    if tag_file and not tag_map:
        print(f"[前置] 警告: 标签文件为空或加载失败: {tag_file}")
        print(f"[前置]   文件存在: {Path(tag_file).exists()}")

    # 4. 逐行匹配构建 tasks
    tasks = []
    matched = 0
    # 推送日期 (整个批次共享, 解析流程推送时使用此日期, 避免跨日运行日期漂移)
    push_date = datetime.now().strftime("%Y%m%d")
    for row in valid_rows:
        clip_name = row["clip_name"]

        # 核心字段 (含 date, 供解析流程推送时使用)
        task = {field: row.get(field, "") for field in CORE_FIELDS}
        # 验收明细地址列名兼容: accept_detail -> accept_detail_addr
        if not task.get("accept_detail_addr"):
            task["accept_detail_addr"] = row.get("accept_detail", "")
        # 注入 date (CSV 没提供时使用批次的 push_date)
        if not task.get("date"):
            task["date"] = push_date

        # 从 CSV 行提取标签信息 (核心列以外的字段)
        csv_tag = _extract_tag_from_row(row)

        tag_entry = tag_map.get(clip_name)
        if tag_entry:
            matched += 1
            # 标签 JSON 匹配: 合并 CSV tag + JSON tag (JSON 优先)
            merged_tag = {**csv_tag, **tag_entry}
            # gt_path 以 CSV 为准, tag 里的 gt_path 也替换为 CSV 的
            csv_gt_path = task["gt_path"]
            merged_tag["gt_path"] = csv_gt_path
            task["tag"] = [merged_tag]
        else:
            # 无标签 JSON 匹配: 使用 CSV 行中提取的 tag
            task["tag"] = [csv_tag] if csv_tag else []
            if tag_map:
                print(f"[前置]   未匹配: {clip_name}")

        tasks.append(task)

    print(f"[前置] 构建 tasks 完成: {len(tasks)} 条 (匹配标签 {matched} 条, 未匹配 {len(tasks) - matched} 条)")

    # 打印 tasks 完整 JSON
    print("\n[前置] tasks JSON:")
    print(json.dumps(tasks, ensure_ascii=False, indent=2))

    return tasks, check_info_rows


def tasks_to_json(tasks: list) -> str:
    """将 tasks 列表序列化为 JSON 字符串

    :param tasks: tasks 列表
    :return: JSON 字符串
    """
    return json.dumps(tasks, ensure_ascii=False, indent=2)


def run_preprocess(csv_path: str, tag_file: str = "",
                   output: str = "",
                   ak: str = "", sk: str = "", endpoint: str = "",
                   work_dir: str = "./gt_push_work") -> tuple:
    """前置流程主入口

    :param csv_path:  CSV 文件路径 (BOS 地址或本地路径)
    :param tag_file:  标签 JSON 文件路径 (可选)
    :param output:    输出 tasks JSON 文件路径 (为空则不写文件)
    :param ak/sk/endpoint: BOS 凭证
    :param work_dir:  工作目录
    :return: (tasks, check_info_rows) 元组
             - tasks           : 通过校验/去重的 task 列表
             - check_info_rows : 被丢弃的行 (每行含原 CSV 列 + msg), 上层需上传到 BOS
    """
    print(f"[前置流程] CSV: {csv_path}, 标签: {tag_file or '无'}")

    tasks, check_info_rows = build_tasks(csv_path, tag_file,
                                         ak=ak, sk=sk, endpoint=endpoint,
                                         work_dir=work_dir)

    if output and tasks:
        output_path = Path(output)
        output_path.parent.mkdir(parents=True, exist_ok=True)
        with open(output_path, "w", encoding="utf-8") as f:
            f.write(tasks_to_json(tasks))
        print(f"[前置流程] tasks JSON 已写入: {output} ({len(tasks)} 条)")

    return tasks, check_info_rows


# ============================================================
# CLI 入口
# ============================================================

def main():
    parser = argparse.ArgumentParser(
        description="前置流程: CSV + 标签 JSON → tasks JSON")
    parser.add_argument("--csv", required=True,
                        help="输入 CSV 文件路径 (BOS 地址或本地路径)")
    parser.add_argument("--tag-file", default="",
                        help="标签 JSON 文件路径 (可选)")
    parser.add_argument("--output", "-o", default="",
                        help="输出 tasks JSON 文件路径")
    parser.add_argument("--ak", default="", help="BOS AK (CSV 在 BOS 时需要)")
    parser.add_argument("--sk", default="", help="BOS SK")
    parser.add_argument("--endpoint", default="", help="BOS Endpoint")
    parser.add_argument("--work-dir", default="./gt_push_work",
                        help="工作目录")
    args = parser.parse_args()

    tasks, check_info_rows = run_preprocess(
        csv_path=args.csv,
        tag_file=args.tag_file,
        output=args.output,
        ak=args.ak, sk=args.sk, endpoint=args.endpoint,
        work_dir=args.work_dir,
    )
    print(f"\n前置流程完成: 共 {len(tasks)} 个 tasks, 丢弃 {len(check_info_rows)} 行 (需上传 check_info)")


if __name__ == "__main__":
    main()

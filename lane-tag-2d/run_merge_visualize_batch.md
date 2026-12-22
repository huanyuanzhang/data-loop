# run_merge_visualize_batch.sh 使用说明

按 txt 列表批量处理数据集：先对每个数据集的 `clips_200x100` 运行 `merge_clip_2.py` 生成 `merged_lanes.json`，再运行 `visualize_lane_overlays.py` 生成 merged 后的可视化质检图（lanes / curbs / groups）。

## 输入列表

txt 文件每行一个数据集路径，例如：

```text
/mnt/seaweedfs/wangjingbo/offline_map_full/YJ_1801_2_Master_2025_03_31/YJ_1801_2_Master_2025_03_31-13_42_45_799_0
/mnt/seaweedfs/wangjingbo/offline_map_full/YJ_1801_2_Master_2025_03_31/YJ_1801_2_Master_2025_03_31-13_42_45_799_2
```

每个数据集路径下需存在 `clips_200x100/`（含 `clips_manifest.json` 和 `clip_xxxx/`）。

## 基本用法

```bash
cd /home/wangjingbo/work/4dlabel_data_tools_v4.1
./run_merge_visualize_batch.sh YJ_1801_2_Master_2025_03_31_subdirs.txt
```

## 参数

```text
./run_merge_visualize_batch.sh [--force] <list.txt> [success_log] [fail_log]
```

- `--force`：强制重跑所有数据集；不加时默认跳过 success 日志中已成功的数据集（支持断点续跑）。
- `success_log` / `fail_log`：可选，自定义成功/失败日志路径。默认在列表文件旁生成：
  - `<list.txt>.merge_visualize_success.txt`
  - `<list.txt>.merge_visualize_failed.txt`

## 环境变量

| 变量 | 默认值 | 说明 |
|------|--------|------|
| `PYTHON_BIN` | `python3`（PATH 中） | 执行 python 的解释器，需自行指定到含依赖的环境 |
| `VIEW_STEM` | `mapillary_bev` | 叠加底图，可改为 `rgb_bev` |
| `CLIPS_SUBDIR` | `clips_200x100` | 数据集内的 clip 目录名 |
| `FORCE` | `0` | 设为 `1` 等效于 `--force` |

## 输出

每个数据集的 `clips_200x100/` 下生成：

- `merged_lanes.json`：融合后的车道线/路沿
- `merged_mapillary_bev_lanes_overlay.png`：车道线叠加图
- `merged_mapillary_bev_curbs_overlay.png`：路沿叠加图
- `merged_mapillary_bev_groups_overlay.png`：Group 叠加图

## 示例

```bash
# 断点续跑（跳过已成功的）
./run_merge_visualize_batch.sh YJ_1801_2_Master_2025_03_31_subdirs.txt

# 强制重刷全部
./run_merge_visualize_batch.sh --force YJ_1801_2_Master_2025_03_31_subdirs.txt

# 指定 python 环境（需包含 cv2/numpy 等依赖）
PYTHON_BIN=/mnt/seaweedfs/wangjingbo/env/torch/bin/python ./run_merge_visualize_batch.sh YJ_1801_2_Master_2025_03_31_subdirs.txt

# 换用 rgb_bev 底图
VIEW_STEM=rgb_bev ./run_merge_visualize_batch.sh YJ_1801_2_Master_2025_03_31_subdirs.txt
```

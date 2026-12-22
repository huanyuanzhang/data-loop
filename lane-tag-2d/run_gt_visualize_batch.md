# run_gt_visualize_batch.sh 使用说明

按 txt 列表批量处理已完成 merge 的数据集：先运行 `generate_map_gt.py` 生成单帧 `GT_HDMAP_V3` 真值，再运行 `batch_visualize_gt.py`（内部调用 `visualize_gt_hdmap_v3.py` + `ffmpeg`）生成可视化质检视频。

支持**多数据集并行**和**断点续跑**。

## 输入列表

txt 文件每行一个数据集路径，通常直接使用上一步 merge 批处理生成的成功日志，例如：

```bash
YJ_1801_2_Master_2025_03_31_subdirs.txt.merge_visualize_success.txt
```

每个数据集路径下需存在 `clips_200x100/merged_lanes.json`。

## 基本用法

```bash
cd /home/wangjingbo/work/4dlabel_data_tools_v4.1
PYTHON_BIN=/mnt/seaweedfs/wangjingbo/env/torch/bin/python \
  ./run_gt_visualize_batch.sh YJ_1801_2_Master_2025_03_31_subdirs.txt.merge_visualize_success.txt
```

## 参数

```text
./run_gt_visualize_batch.sh [--force] <list.txt> [success_log] [fail_log]
```

- `--force`：强制重新生成全部结果（覆盖已有 GT 和视频）。不加时按下方断点规则跳过。
- `success_log` / `fail_log`：可选，自定义成功/失败日志路径。默认在列表文件旁生成：
  - `<list.txt>.gt_visualize_success.txt`
  - `<list.txt>.gt_visualize_failed.txt`

## 断点续跑规则

不加 `--force` 时，按以下规则跳过：

1. 已在 success 日志中的数据集：整个跳过。
2. `GT_HDMAP_V3/manifest.json` 和视频 `<数据集名>.mp4` 都已存在：整个跳过（并补记 success 日志）。
3. 只有 GT 已存在：跳过 GT 生成，只补视频。
4. 只有视频已存在：跳过视频渲染，只补 GT（理论上较少见）。

中断后直接重新运行同一命令即可续跑。

## 环境变量

| 变量 | 默认值 | 说明 |
|------|--------|------|
| `PARALLEL` | `4` | 同时处理的数据集个数 |
| `WORKERS` | `4` | 每个数据集内帧渲染的并行 worker 数 |
| `PYTHON_BIN` | `python3`（PATH 中） | python 解释器，需含 cv2/numpy 等依赖 |
| `CLIPS_SUBDIR` | `clips_200x100` | 数据集内的 clip 目录名 |
| `FPS` | `10` | 输出视频帧率 |
| `CRF` | `25` | H.264 编码质量，越小越清晰、文件越大 |
| `KEEP_PNGS` | `0` | 设为 `1` 保留中间逐帧 PNG |
| `FORCE` | `0` | 设为 `1` 等效于 `--force` |

总并行度约为 `PARALLEL × WORKERS`，请按机器核数调整（例如 64 核机器可用 `PARALLEL=8 WORKERS=8`）。

视频编码依赖 `ffmpeg`，需确保其在 PATH 中。

## 输出

每个数据集目录下生成：

- `GT_HDMAP_V3/`：单帧真值 JSON（含 `manifest.json`）
- `GT_HDMAP_V3_vis/`：中间逐帧叠加 PNG（默认编码后删除）
- `<数据集名>.mp4`：可视化质检视频

## 示例

```bash
# 断点续跑（默认，跳过已完成的数据集）
./run_gt_visualize_batch.sh YJ_1801_2_Master_2025_03_31_subdirs.txt.merge_visualize_success.txt

# 强制重新生成全部（覆盖已有 GT 和视频）
./run_gt_visualize_batch.sh --force YJ_1801_2_Master_2025_03_31_subdirs.txt.merge_visualize_success.txt

# 指定 python 环境、并行度、帧率和编码质量
PYTHON_BIN=/mnt/seaweedfs/wangjingbo/env/torch/bin/python PARALLEL=8 WORKERS=8 FPS=15 CRF=20 \
  ./run_gt_visualize_batch.sh YJ_1801_2_Master_2025_03_31_subdirs.txt.merge_visualize_success.txt

# 保留中间 PNG
KEEP_PNGS=1 ./run_gt_visualize_batch.sh <list.txt>
```

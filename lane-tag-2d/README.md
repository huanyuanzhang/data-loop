# 4D Label 数据工具 v4.1

本工程用于从原始 BEV 地图生成可标注的 `clip`、在 Web 工具中完成车道线/路沿标注与质检、将多个 clip 的标注融合为全局地图，并最终生成面向单帧前视相机的 `GT_HDMAP_V3` 真值。

---

## 目录

- [整体工作流](#整体工作流)
- [环境准备](#环境准备)
- [数据组织](#数据组织)
- [Step 1: 生成 clip — `gen_clip.py`](#step-1-生成-clip--gen_clippy)
- [Step 2: 标注与质检 — `lane_label_tool/app.py`](#step-2-标注与质检--lane_label_toolapppy)
- [Step 3: 融合 clip 标注 — `merge_clip_2.py`](#step-3-融合-clip-标注--merge_clip_2py)
- [Step 4: 生成单帧真值 — `generate_map_gt.py`](#step-4-生成单帧真值--generate_map_gtpy)
- [可视化检查](#可视化检查)
  - [`visualize_lane_overlays.py`](#visualize_lane_overlayspy)
  - [`visualize_gt_hdmap_v3.py`](#visualize_gt_hdmap_v3py)
- [坐标系与 JSON 格式](#坐标系与-json-格式)
- [常见问题](#常见问题)

---

## 整体工作流

```text
原始数据集 (BEV 地图 + 位姿 + 前视相机)
        │
        ▼
  gen_clip.py
        │
        ▼
 clips_200x100/clip_0000/
   ├── lanes.json        ← 新建/编辑
   ├── rgb_bev.png
   └── mapillary_bev.png
        │
        ▼
 lane_label_tool/app.py  (Web 标注)
        │
        ▼
 merge_clip_2.py
        │
        ▼
 clips_200x100/merged_lanes.json
        │
        ▼
 generate_map_gt.py
        │
        ▼
 GT_HDMAP_V3/<frame_token>.json
        │
        ▼
 visualize_gt_hdmap_v3.py / visualize_lane_overlays.py  (质检)
```

1. **`gen_clip.py`**：将完整 BEV 地图按 200m × 100m 重叠切分为 `clip_xxxx` 目录。
2. **`lane_label_tool/app.py`**：在浏览器中加载 clip，逐段标注车道线（lane）和路沿（curb），支持属性编辑、Group 关系、撤销重做、首帧相机投影检查等。
3. **`merge_clip_2.py`**：将所有 clip 中标注的局部像素坐标转换回 aligned-map 坐标，并按几何重叠关系拼接为完整的线要素。
4. **`generate_map_gt.py`**：将 merged 后的全局线要素投影到每个 ego 帧，生成 `GT_HDMAP_V3` 单帧真值。
5. **可视化工具**：在 clip 图像、全图 BEV 图像或单帧前视图像上叠加车道线，用于人工质检。

---

## 环境准备

推荐使用已部署的 conda 环境：

```bash
PYTHON=/mnt/seaweedfs/wangjingbo/env/torch/bin/python
```

该环境已包含 `cv2`、`numpy`、`scipy` 等依赖。所有脚本均建议在该环境下执行。

```bash
cd /home/wangjingbo/work/4dlabel_data_tools_v4.1
$PYTHON -c "import cv2, numpy; print('cv2', cv2.__version__, 'numpy', numpy.__version__)"
```

---

## 数据组织

一个典型数据集目录结构如下：

```text
/path/to/dataset/
├── meta.json
├── front_wide_camera/
│   ├── <frame_token>.jpg
│   └── ...
├── localization/
│   └── ...
├── lidar/
│   └── ...
└── clips_200x100/               ← gen_clip.py 输出
    ├── clips_manifest.json
    ├── clip_0000/
    │   ├── lanes.json           ← 标注工具读写
    │   ├── rgb_bev.png
    │   └── mapillary_bev.png
    ├── clip_0001/
    │   └── ...
    ├── merged_lanes.json        ← merge_clip_2.py 输出
    └── GT_HDMAP_V3/             ← generate_map_gt.py 输出
        └── <frame_token>.json
```

---

## Step 1: 生成 clip — `gen_clip.py`

将完整数据集切分为 200m × 100m 的 BEV clip，用于后续标注。

```bash
cd /home/wangjingbo/work/4dlabel_data_tools_v4.1
$PYTHON gen_clip.py \
  --root /path/to/dataset \
  --outdir /path/to/dataset/clips_200x100 \
  --pose-source localization \
  --lidar-deskew \
  --clip-length-meters 200 \
  --clip-height-meters 100 \
  --clip-overlap-meters 50 \
  --workers 8
```

常用参数：

| 参数 | 说明 |
|------|------|
| `--root` | 原始数据集根目录 |
| `--outdir` | clip 输出目录，通常命名为 `clips_200x100` |
| `--pose-source` | 位姿来源：`auto`/`gps`/`ins`/`localization`，推荐 `localization` |
| `--lidar-deskew` | 使用定位位姿做逐点运动补偿 |
| `--clip-length-meters` | clip 沿行驶方向长度（米） |
| `--clip-height-meters` | clip 横向宽度（米） |
| `--clip-overlap-meters` | 相邻 clip 重叠长度（米） |
| `--workers` | 并行 worker 数 |
| `--max-frames` | 仅处理前 N 帧，0 表示全部 |
| `--frame-stride` | 每隔 N 帧取一帧建图 |
| `--show-bev-trajectory` | 在 BEV 图上叠加 ego 轨迹 |

输出目录包含每个 clip 的 `rgb_bev.png`、`mapillary_bev.png` 与 `lanes.json`（初始为空或来自预标注）。

---

## Step 2: 标注与质检 — `lane_label_tool/app.py`

启动 Web 标注服务：

```bash
cd /home/wangjingbo/work/4dlabel_data_tools_v4.1
$PYTHON lane_label_tool/app.py \
  --host 0.0.0.0 \
  --port 8767
```

浏览器打开：`http://<服务器IP>:8767/`

首次打开后，在顶部“数据路径”输入框填入 clip 目录，例如：

```text
/mnt/seaweedfs/wangjingbo/offline_map_full/YJ_1801_2_Master_2025_03_31/YJ_1801_2_Master_2025_03_31-13_42_45_799_0/clips_200x100
```

点击“加载数据”后，即可按 clip 浏览、标注车道线。

也可以启动时直接指定默认数据集：

```bash
$PYTHON lane_label_tool/app.py \
  --host 0.0.0.0 \
  --port 8767 \
  --dataset-root /path/to/dataset/clips_200x100
```

### 标注能力概要

- 在 `rgb_bev` / `mapillary_bev` 底图上叠加并编辑 `lanes.json`
- 创建/删除 lane、拖拽点、插点、端点追加、切分、缩短
- 批量平移/旋转选中的 lane
- 属性编辑：`class`、`subclass`、`color`、`orientation`、`is_road_boundary`
- Group：`double-line` / `split` / `merge`
- 撤销 / 重做 / 自动保存
- 首帧相机投影预览，用于检查 BEV 标注在真实前视图像上的效果

详细操作说明见 `lane_label_tool/README.md`。

---

## Step 3: 融合 clip 标注 — `merge_clip_2.py`

所有 clip 标注完成后，使用 `merge_clip_2.py` 将局部 `lanes.json` 转换到 aligned-map 坐标并拼接成完整地图。

```bash
cd /home/wangjingbo/work/4dlabel_data_tools_v4.1
$PYTHON merge_clip_2.py \
  --clips-dir /path/to/dataset/clips_200x100 \
  --out /path/to/dataset/clips_200x100/merged_lanes.json \
  --render-target rgb_bev \
  --min-overlap-meters 4.0 \
  --point-distance-meters 0.5 \
  --direction-cosine-threshold 0.95 \
  --endpoint-direction-meters 10.0 \
  --dedup-distance-meters 0.2 \
  --comparison-spacing-meters 0.2
```

常用参数：

| 参数 | 说明 | 推荐值 |
|------|------|--------|
| `--clips-dir` | 包含 `clip_xxxx` 的 clip 目录 | - |
| `--out` | 输出融合 JSON 路径 | - |
| `--render-target` | 用于输出像素坐标的全图 BEV 视图 | `rgb_bev` |
| `--min-overlap-meters` | 判定两条线可合并的最小重叠长度 | 4.0 |
| `--point-distance-meters` | 重叠判定最近点距离阈值 | 0.5 |
| `--direction-cosine-threshold` | 重叠段方向一致性阈值 | 0.95 |
| `--endpoint-direction-meters` | 端点局部方向估计长度 | 10.0 |
| `--dedup-distance-meters` | 输出点去重距离 | 0.2 |
| `--comparison-spacing-meters` | 用于比较的重采样间距 | 0.2 |

> 旧版 `merge_clip.py` 仍保留，但当前工作流推荐使用 `merge_clip_2.py`（基于米级几何重叠的独立融合实现）。

---

## Step 4: 生成单帧真值 — `generate_map_gt.py`

将 `merged_lanes.json` 中的全局车道线/路沿投影到每一帧 ego 坐标系，输出 `GT_HDMAP_V3` 真值。

```bash
cd /home/wangjingbo/work/4dlabel_data_tools_v4.1
$PYTHON generate_map_gt.py \
  --clips-dir /path/to/dataset/clips_200x100 \
  --merged-json /path/to/dataset/clips_200x100/merged_lanes.json \
  --outdir /path/to/dataset/GT_HDMAP_V3 \
  --target both \
  --forward-min -10 \
  --forward-max 150 \
  --overwrite
```

常用参数：

| 参数 | 说明 |
|------|------|
| `--clips-dir` | clip 目录，脚本会从中解析默认输出路径 |
| `--merged-json` | `merge_clip_2.py` 生成的融合 JSON |
| `--outdir` | 输出目录，默认 `<clips-dir>/../GT_HDMAP_V3` |
| `--target` | 生成 `lanes`、`curbs` 或 `both` |
| `--forward-min` / `--forward-max` | 保留的 ego 纵向范围（米） |
| `--overwrite` | 允许覆盖已存在的单帧 JSON |

输出为每个 frame token 对应一个 JSON 文件，包含投影到该帧 ego 坐标系的车道线和路沿。

---

## 可视化检查

### `visualize_lane_overlays.py`

在 clip 或全图 BEV 图像上叠加车道线/路沿/Group，用于检查标注和融合结果。

```bash
cd /home/wangjingbo/work/4dlabel_data_tools_v4.1

# 1) 检查单个 clip 的标注
$PYTHON visualize_lane_overlays.py clip \
  --clip-dir /path/to/dataset/clips_200x100/clip_0000 \
  --image-name rgb_bev.png \
  --out /tmp/clip_0000_lanes.png

# 2) 检查融合后的全图 lanes
$PYTHON visualize_lane_overlays.py merged \
  --clips-dir /path/to/dataset/clips_200x100 \
  --merged-json /path/to/dataset/clips_200x100/merged_lanes.json \
  --view-stem rgb_bev \
  --target lanes \
  --out /tmp/merged_lanes.png

# 3) 检查融合后的全图 curbs / groups
$PYTHON visualize_lane_overlays.py merged \
  --clips-dir /path/to/dataset/clips_200x100 \
  --merged-json /path/to/dataset/clips_200x100/merged_lanes.json \
  --view-stem rgb_bev \
  --target curbs \
  --out /tmp/merged_curbs.png
```

### `visualize_gt_hdmap_v3.py`

更全面的可视化工具，支持 clip、merged、前视投影和单帧真值检查。

```bash
cd /home/wangjingbo/work/4dlabel_data_tools_v4.1

# 1) 检查单个 clip 标注
$PYTHON visualize_gt_hdmap_v3.py clip \
  --clip-dir /path/to/dataset/clips_200x100/clip_0000 \
  --image-name rgb_bev.png \
  --out /tmp/clip_0000_overlay.png

# 2) 检查融合全图
$PYTHON visualize_gt_hdmap_v3.py merged \
  --clips-dir /path/to/dataset/clips_200x100 \
  --merged-json /path/to/dataset/clips_200x100/merged_lanes.json \
  --view-stem rgb_bev \
  --target lanes \
  --out /tmp/merged_overlay.png

# 3) 将融合结果投影到某一帧前视相机
$PYTHON visualize_gt_hdmap_v3.py gt_hdmap \
  --clips-dir /path/to/dataset/clips_200x100 \
  --merged-json /path/to/dataset/clips_200x100/merged_lanes.json \
  --camera-file <front_wide_camera_filename>.jpg \
  --target both \
  --thickness 2 \
  --out /tmp/front_overlay.png

# 4) 检查单个 GT_HDMAP_V3 真值文件
$PYTHON visualize_gt_hdmap_v3.py single_gt \
  --dataset-root /path/to/dataset \
  --gt-json /path/to/dataset/GT_HDMAP_V3/<frame_token>.json \
  --thickness 2 \
  --out /tmp/single_gt_overlay.png
```

---

## 坐标系与 JSON 格式

### clip 内 `lanes.json`（局部像素坐标）

```json
{
  "clip_id": 0,
  "clip_index": 0,
  "image_file": "/path/to/clip_0000/rgb_bev.png",
  "clip_to_aligned_map": {
    "origin_xy": [100.0, 200.0],
    "rotation": [[1.0, 0.0], [0.0, 1.0]],
    "u_min": -100.0,
    "u_max": 100.0,
    "v_min": -50.0,
    "v_max": 50.0,
    "meters_per_pixel": 0.05
  },
  "aligned_map_to_world": {
    "start_xy": [1000.0, 2000.0],
    "rotation": [[1.0, 0.0], [0.0, 1.0]],
    "meters_per_pixel": 0.05
  },
  "source_frames": [],
  "lane_instances": [
    {
      "instance_id": 1,
      "type": 1,
      "class": "solid",
      "subclass": "other",
      "color": "white",
      "orientation": "forward",
      "legacy_color": 2,
      "is_road_boundary": false,
      "points_image": [[120.0, 300.0], [121.5, 295.0]]
    }
  ],
  "group": [
    {"group_id": 1, "type": "double-line", "line_ids": [1, 2]}
  ]
}
```

### 坐标转换

**clip 像素 → aligned-map：**

```text
local_u = u_min + image_x * meters_per_pixel
local_v = v_max - image_y * meters_per_pixel
aligned_xy = [local_u, local_v] @ rotation + origin_xy
```

**aligned-map → world：**

```text
world_xy = aligned_xy @ aligned_map_to_world.rotation + aligned_map_to_world.start_xy
```

### 字段规范

- `class`：只能为 `dash` 或 `solid`
- `subclass`：只能为 `deceleration`、`diversion` 或 `other`
- `color`：只能为 `white`、`yellow` 或 `other`
- `orientation`：`forward` 或 `reverse`，缺失时默认 `forward`
- `type`、`legacy_color` 保留用于兼容已有数据

---

## 常见问题

**Q: 标注工具保存失败？**  
A: 运行服务的用户必须对真实 `lanes.json` 及其所在 `clip_xxxx` 目录有写权限。工具不会写入项目目录或其他 overlay 位置。

**Q: 端口 8767 被占用？**  
A: 使用 `ss -ltnp | grep ':8767'` 查看占用进程，可换用 `--port 8768` 启动。

**Q: merge 后车道线断裂？**  
A: 调整 `merge_clip_2.py` 的 `--min-overlap-meters`、`--point-distance-meters` 和 `--direction-cosine-threshold`，放宽阈值可增加拼接率。

**Q: 如何仅生成部分帧真值？**  
A: `generate_map_gt.py` 不支持按帧筛选，但可通过 `--forward-min` / `--forward-max` 限制纵向范围；也可在生成后按文件名挑选。

---

## 相关文档

- `lane_label_tool/README.md`：Web 标注工具详细操作手册
- `lane_label_tool/车道线标注.md`：中文标注规范说明

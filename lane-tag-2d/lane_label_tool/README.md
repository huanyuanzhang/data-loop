# Lane Studio 使用说明

这是一个面向 `clip_xxxx` 目录的本地车道线标注工具，适配当前数据组织方式：

- `clips_manifest.json`
- `clip_0000/lanes.json`
- `clip_0000/rgb_bev.png`
- `clip_0000/mapillary_bev.png`

核心能力：

- 手动填写数据路径并在运行时切换数据集
- 按 clip 浏览与切换 `rgb_bev` / `mapillary_bev`
- 将 `lanes.json` 中的 `lane_instances[*].points_image` 叠加到底图上
- 支持空白区域拖拽框选 lane
- 支持 lane 多选
- 支持点拖拽、双击线段插点、前端加点、尾端加点、按点切分、缩短前后端
- 支持批量平移和批量旋转选中 lane
- 支持属性批量修改兼容 `type`、标准 `class` / `subclass` / `color` / `orientation` 与 `is_road_boundary`
- 支持创建、查看、选中和删除 `double-line` / `split` / `merge` Group；一条 lane 可属于多个 Group
- 支持撤销 / 重做
- 支持显示过滤、隐藏选中、锁定未选中
- 支持缩略导航小地图
- 支持自动保存与操作审计日志
- 支持邻近 clip 预加载进度可视化
- 支持将当前 clip 的车道线从 `points_image` 反算后，以 `z=0` 投影到该 clip 首帧 `front_wide_camera`
- 支持打开首帧相机投影大图，进行缩放和平移检查
- 支持旋转轴高亮显示
- 支持自定义常用单键快捷键和平移/旋转步长
- 保存后直接回写到对应 clip 的 `lanes.json`

## 启动方式

在 `gpu04` 服务器上使用当前部署目录执行：

```bash
ssh gpu04
cd /home/wfc/lane_labeling/4dlabel_data_tools
eval "$(micromamba shell hook --shell bash)"
micromamba activate wfc
python lane_label_tool/app.py \
  --host 0.0.0.0 \
  --port 8767
```

非交互式脚本里也可以直接使用：

```bash
cd /home/wfc/lane_labeling/4dlabel_data_tools
micromamba run -n wfc python lane_label_tool/app.py \
  --host 0.0.0.0 \
  --port 8767
```

浏览器打开：

```text
http://10.71.253.110:8767/
```

检查端口是否已经启动：

```bash
ss -ltnp | grep ':8767'
```

## 保存权限要求

标注保存只会修改真实数据集里的 `clips_200x100/clip_xxxx/lanes.json`。

运行服务的用户必须对真实 `lanes.json` 以及它所在的 `clip_xxxx` 目录有写权限；否则保存接口会返回权限错误，不会把结果保存到项目目录或其他 overlay 位置。

如果希望启动时就默认加载一个数据集，也可以加上：

```bash
--dataset-root /path/to/output/clips_200x100
```

## 端到端流程

1. 生成 clip 数据：

```bash
micromamba run -n wfc python gen_clip.py \
  --root /path/to/source_dataset \
  --outdir /path/to/output/clips_200x100
```

2. 启动标注工具并加载 `clips_200x100`：

```bash
micromamba run -n wfc python lane_label_tool/app.py \
  --host 0.0.0.0 \
  --port 8767 \
  --dataset-root /path/to/output/clips_200x100
```

3. 标注完成后合并回完整 aligned map 坐标：

```bash
micromamba run -n wfc python merge_clip.py \
  --clips-dir /path/to/output/clips_200x100 \
  --out /path/to/output/merged_lanes.json
```

4. 可选：可视化检查标注结果：

```bash
micromamba run -n wfc python visualize_lane_overlays.py merged \
  --clips-dir /path/to/output/clips_200x100 \
  --merged-json /path/to/output/merged_lanes.json
```

当前 `wfc` 环境检查结果：

- `merge_clip.py` 可以在 `wfc` 环境正常启动，并已用最小新格式 clip 数据验证 `points_image -> aligned map -> world` 的转换输出。
- `lane_label_tool/app.py` 在 `wfc` 环境可正常导入 `cv2`。
- 使用前可确认 `micromamba run -n wfc python -c "import cv2"` 可以成功执行。

## 新版 clip 坐标系与 JSON 格式

新版 `lanes.json` 不再只用全局 aligned map 的 `x_min / y_max` 做平移换算，而是为每个 clip 保存一个局部 `u/v` 坐标系。车道线点仍保存在 `lane_instances[*].points_image` 中，表示当前 clip 图像像素坐标。

核心字段如下：

```json
{
  "clip_id": 0,
  "clip_index": 0,
  "image_file": "/path/to/clip_0000/rgb_bev.png",
  "clip_to_aligned_map": {
    "origin_xy": [100.0, 200.0],
    "rotation": [
      [1.0, 0.0],
      [0.0, 1.0]
    ],
    "u_min": -100.0,
    "u_max": 100.0,
    "v_min": -50.0,
    "v_max": 50.0,
    "meters_per_pixel": 0.05
  },
  "aligned_map_to_world": {
    "start_xy": [1000.0, 2000.0],
    "rotation": [
      [1.0, 0.0],
      [0.0, 1.0]
    ],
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
      "points_image": [
        [120.0, 300.0],
        [121.5, 295.0]
      ]
    }
  ],
  "group": [
    {
      "group_id": 1,
      "type": "double-line",
      "line_ids": [1, 2]
    }
  ]
}
```

### 车道类别与 Group

- `class` 只能为 `dash` 或 `solid`；`subclass` 只能为 `deceleration`、`diversion` 或 `other`；`color` 只能为 `white`、`yellow` 或 `other`；`orientation` 只能为 `forward`（正向）或 `reverse`（逆向），缺失时默认 `forward`。
- `type`、`legacy_color` 和 `is_road_boundary` 保留用于兼容已有数据和下游工具。旧 JSON 中的数值 `color` 保存后会迁移到 `legacy_color`，标准 `color` 默认写为 `other`。
- 右侧“关系标注”面板：先选择一个或多个同类对象，再选择 Group 类型并创建。`double-line`、`split`、`merge` 的成员数量不设上限。
- 点击 Group 条目可选中其全部成员；删除对象或修改 `instance_id` 时，工具会同步维护引用。空 Group 会被清理。
- 读取时兼容顶层 `groups`，保存时统一写为文档规定的 `group`。

`points_image` 转 aligned map 的公式：

```text
local_u = u_min + image_x * meters_per_pixel
local_v = v_max - image_y * meters_per_pixel
aligned_xy = [local_u, local_v] @ rotation + origin_xy
```

aligned map 转 world 的公式：

```text
world_xy = aligned_xy @ aligned_map_to_world.rotation + aligned_map_to_world.start_xy
```

标注工具中的首帧前视投影使用同一套换算逻辑：先把 `points_image` 反算到 aligned map，再转 world，再根据当前 clip 的 `source_frames[0]` 转到车体系，最后投影到 `front_wide_camera`。

兼容说明：

- 新生成的数据优先使用 `origin_xy / rotation / u_min / u_max / v_min / v_max`。
- `merge_clip.py` 和标注工具仍兼容旧格式 `x_min / x_max / y_min / y_max`。
- 标注工具保存时会保留坐标系顶层字段；如遇到新格式，会继续按新格式投影和合并。

## 界面结构

- 左侧：数据路径、clip 导航、图层切换、lane 列表
- 中央：底图和 lane 叠加画布
- 右侧：属性编辑、增删改操作、精细位姿调整、快捷键说明、自动保存与审计
- 新增：右侧支持快捷键与步长设置、首帧相机投影预览，左侧支持查看相邻 clip 预热进度

## 基本操作

1. 在顶部“数据路径”输入框填写数据目录，例如 `/home/wangjingbo/code/output/E2507_2809_104_udf_clips_200x100`。
2. 点击“加载数据”后，工具会读取对应目录下的 `clips_manifest.json`。
3. 左侧选择 clip，或用“上一段 / 下一段”切换。
4. 用左侧“底图图层”切换 `rgb_bev` 或 `mapillary_bev`。
5. 中央画布会显示当前 clip 的底图和所有 lane。
6. 右侧“首帧相机投影”面板会自动生成当前 clip 的投影视图；点击“打开大图预览”可以放大检查投影位置。

## 选择与编辑

### 单选

- 单击线段：选中对应 lane
- 单击点：选中对应点，并可拖拽修改位置

### 多选

- 在 lane 列表中使用 `Ctrl/Cmd` 或 `Shift` 进行多选
- 在画布中按住 `Ctrl/Cmd` 再单击 lane，可追加或切换选中状态
- 在画布空白区域按下鼠标并拖拽，可以框选矩形范围内的 lane
- `Ctrl/Cmd + 空白区域拖拽` 会在当前选择基础上追加框选结果
- 多选后，右侧属性面板支持批量修改 `type`、`color`、`orientation`、`is_road_boundary`

### 显示过滤与锁定

- “显示全部”：恢复当前 clip 的完整显示
- “只显示选中”：主画布只显示当前选中的 lane，适合局部精修
- “隐藏选中”：把当前选中 lane 暂时隐藏
- “锁定未选中”：把未选中的 lane 锁住，避免误操作
- “全部解锁”：同时恢复隐藏 lane 并清除锁定状态
- 被锁定的 lane 仍可查看和选中，但不能执行拖点、平移、旋转、删除、切分等编辑动作

### 点编辑

- 拖拽选中点：修改点位置
- 双击线段：在该段中插入新点
- “前端加点 / 尾端加点”：进入打点模式，在对应端追加点
- “结束打点”或 `Esc`：退出打点模式
- “删除选中点”：删除当前点
- “缩短前端 / 缩短尾端”：删除 lane 首点或尾点
- “按点切分”：将活动 lane 在当前点处分成两条

### Lane 增删

- “新建 Lane”：创建空 lane，并自动进入尾端打点模式
- “删除选中 Lane”：删除当前所有选中 lane

## 视图与画布操作

- 鼠标滚轮：缩放
- `Shift + 左键拖拽`：平移画布
- 鼠标中键拖拽：平移画布
- 空白区域拖拽：框选 lane
- 点击左侧缩略导航：快速把主画布视野移动到指定区域
- “适配视图”：重新适配当前画布视野
- “底图透明度”：调整底图显示强度，便于观察 lane
- 右侧“首帧相机投影”面板：将 lane 从 clip 局部像素反算后投影到首帧 `front_wide_camera` 图像
- “打开大图预览”：查看相机投影大图，支持滚轮缩放和拖拽平移
- 顶部工具栏“撤销 / 重做”：显式操作入口，适合键盘和鼠标混合工作流
- 选中某个点后，画布会高亮当前旋转轴；未选中点时，会以选区中心显示旋转参考位置
- 左侧“邻近 clip 预热”会展示前后相邻 clip 的 JSON 与底图预加载进度

## 键盘快捷键

- `N`：新建 lane
- `Shift + Delete`：删除选中 lane
- `Delete` / `Backspace`：删除选中点
- 右侧“快捷键与步长”面板可修改常用单键，以及默认/Shift 两档平移、旋转步长
- 默认快捷键为 `W A S D` 平移、`Q / E` 旋转、`N` 新建、`H` 隐藏选中、`L` 锁定未选中、`V` 恢复显示、`1 / 2` 切换图层
- `Shift + 当前平移键`：使用设置中的较大平移步长
- `Shift + 当前旋转键`：使用设置中的较大旋转步长
- `Ctrl/Cmd + A`：全选当前 clip 的所有 lane
- `Ctrl/Cmd + S`：保存 JSON
- `Ctrl/Cmd + Z`：撤销
- `Ctrl/Cmd + Y` 或 `Ctrl/Cmd + Shift + Z`：重做
- `H`：隐藏当前选中 lane
- `L`：锁定未选中 lane
- `V`：恢复完整显示模式
- `1`：切换到底图 `rgb_bev`
- `2`：切换到底图 `mapillary_bev`
- `Esc`：退出打点模式并取消当前点选中

## 自动保存与审计

- 右侧“自动保存”默认开启，修改后约 1.5 秒会自动保存当前 clip
- 自动保存走与手动保存相同的 JSON 回写路径
- 右侧审计面板会记录加载 clip、编辑、撤销重做、自动保存和视野导航等关键事件
- 如果不希望自动保存，可手动关闭开关，之后只会响应显式保存操作
- 左侧预热卡片会持续显示相邻 clip 是否已经预加载完成，便于判断快速切换是否已就绪

## 企业级工作台布局

- 左侧面板：数据集、clip 导航、图层和 lane 列表
- 中央画布：作为主工作区，优先展示 BEV 图和车道线操作结果
- 右侧面板：属性编辑、车道线编辑、位姿调整和快捷键参考
- 顶部与画布底部：保留状态、历史栈和操作提示，便于长时间标注时快速确认上下文

## 保存约束

- `instance_id` 必须是正整数
- 同一个 clip 内 `instance_id` 不允许重复
- lane 点坐标保存到 `points_image`
- 工具不会修改坐标系相关顶层字段，只会回写 lane 相关内容和必要元数据

## 建议工作流

1. 先输入数据路径并加载数据集。
2. 选一个更清晰的底图层，再调节底图透明度。
3. 先用拖点、插点、缩短、切分修正已有 lane。
4. 多条 lane 需要整体微调时，使用多选加当前设置中的平移 / 旋转快捷键做精细位姿调整；如果先选中某个点，旋转会以该点为轴，画布会显示旋转锚点高亮。
5. 新建 lane 时用 `N`，再配合尾端打点快速完成。
6. 每完成一个 clip 就保存一次。

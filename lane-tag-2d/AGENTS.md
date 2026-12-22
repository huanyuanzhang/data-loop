# Lane Tag 3D 项目知识库

> 本文档面向所有 AI Agent 和人类开发者，目的是让新接手者在 5 分钟内理解项目全貌并开始开发。
> 维护原则：修改核心模块后请同步更新对应章节的行号；行号会过时，但函数名不会，所以同时给出函数名和行号便于定位。

---

## 1. 项目一句话定位

一个 **BEV 车道线标注工具（Lane Studio）** + **数据预处理流水线（Pipeline）**。
- 前者：浏览器里在 BEV 底图上画/改车道线和路沿，保存回 `lanes.json`
- 后者：从 BOS 下载数据 → 解析对齐 → 生成 clip → 喂给标注工具

---

## 2. 技术栈

| 层 | 技术 | 备注 |
|---|---|---|
| 后端 | Python 3 标准库 `http.server` | **无 Web 框架**，纯手写路由 |
| 后端依赖 | `opencv-python`、`numpy` | 仅此两个第三方包 |
| 前端 | 原生 HTML / CSS / JS | **无构建工具、无框架**，改完直接刷新 |
| 并发 | `ThreadPoolExecutor` | pipeline 任务并行 |
| 协同 | 乐观锁 + 心跳轮询 | 非实时推送，靠 revision 字段防冲突 |

依赖检查命令：`python -c "import cv2, numpy; print('ok')"`

---

## 3. 目录结构

```
lane_tag_3d/
├── lane_label_tool/                # 主服务目录
│   ├── app.py                      # HTTP 服务 + API 路由（~1000 行）
│   ├── pipeline.py                 # 流水线任务管理（~530 行）
│   ├── collaboration.py            # 多人协同 + 乐观锁
│   ├── nnmap_adapter.py            # pipeline 调用的外部适配层
│   ├── prepare_data.py             # 数据解析/标定提取
│   └── static/                     # 前端三件套
│       ├── index.html              # 标注页（三栏布局）
│       ├── pipeline.html           # 流水线页
│       ├── app.js                  # 标注页逻辑（~3730 行）
│       ├── pipeline.js             # 流水线页逻辑
│       └── styles.css
├── gen_clip.py                     # 生成 clip（点云合并 + BEV + 切片）
├── merge_clip.py                   # 合并 clip 回完整坐标
├── bev_mapping.py                  # BEV 构建 + 相机投影工具函数
├── dataset_gt_lane_aggregator.py   # 车道线 GT 聚合/去重
├── generate_map_gt.py              # 生成 map GT
├── visualize_lane_overlays.py      # 可视化检查标注结果
├── visualize_gt_hdmap_v3.py        # HD map GT 可视化
├── batch_visualize_gt.py           # 批量可视化
├── merge_clip_2.py                 # merge_clip 的另一版本
├── README.md                       # 使用说明（面向使用者）
└── AGENTS.md                       # 本文件（面向开发者/agent）
```

---

## 4. 启动方式

### 本地启动

```bash
# 1. 装依赖
pip install opencv-python numpy

# 2. 启动（项目根目录下）
python lane_label_tool/app.py --host 127.0.0.1 --port 8767
```

浏览器访问：`http://127.0.0.1:8767/`

### 服务器部署（gpu04）

```bash
ssh gpu04
cd /home/wfc/lane_labeling/4dlabel_data_tools
eval "$(micromamba shell hook --shell bash)"
micromamba activate wfc
python lane_label_tool/app.py --host 0.0.0.0 --port 8767
```

### 启动参数

| 参数 | 默认值 | 作用 |
|---|---|---|
| `--host` | `127.0.0.1` | 监听地址 |
| `--port` | `8765` | 监听端口 |
| `--dataset-root` | 无 | 启动时默认加载的数据集 |
| `--work-dir` | `./pipeline_workspace` | pipeline 工作目录 |
| `--calib-dir` | `<project_root>/calib` | 标定文件目录 |
| `--workers` | `8` | pipeline 并行任务数 |

### 停止服务

- 前台运行：`Ctrl + C`
- 后台运行：`ss -ltnp | grep :8767` 找 PID → `kill <PID>`

### 热更新

- **前端改动**：浏览器刷新即可（Ctrl+F5 强制刷新绕过缓存）
- **后端改动**：必须重启 Python 服务

---

## 5. 两大核心模块

### 5.1 Pipeline 流水线

**入口**：浏览器访问 `/pipeline` → 填 `pingcode` + `bos_path` → POST `/api/pipeline/submit`

**5 个步骤**（[pipeline.py:29](lane_label_tool/pipeline.py#L29) `STEPS`）：

| 步骤 | 名称 | 权重 | 实现方法 |
|---|---|---|---|
| 1 | downloading | 10% | `_step_download` 从 BOS 下载 db3 |
| 2 | parsing | 35% | `_step_parse` 解析+对齐+提取标定 |
| 3 | merging | 40% | `_step_gen_clips` 调 gen_clip.py 生成 clip |
| 4 | cleaning | 10% | `_step_cleanup` 删除原始 db3 和冗余图片 |
| 5 | done | 5% | — |

**数据流转路径**：

```
BOS 远端 db3
   │  ①downloading
   ▼
pipeline_workspace/raw/{pingcode}/xxx.db3
   │  ②parsing
   ▼
pipeline_workspace/prepared/{pingcode}_{vid}_{t0}_{t1}/
   ├── calibration/  localization/  dense_lidar/  front_wide_camera/
   │  ③merging (gen_clip.py)
   ▼
   └── clips_200x100/clip_xxxx/{lanes.json, rgb_bev.png, mapillary_bev.png}
   │  ④cleaning
   ▼
标注工具加载 prepared/{name}/clips_200x100
```

**任务状态持久化**：`pipeline_workspace/.pipeline/tasks.json`
**日志**：`pipeline_workspace/.pipeline/{task_id}.log`
**并行**：`ThreadPoolExecutor`，默认 8 个 worker
**容错**：服务重启后，未完成任务标记为 `error`（不会跨进程恢复）

### 5.2 Lane Studio 标注工具

**页面布局**（三栏）：

```
┌─────────────────────────────────────────────────────┐
│ topbar: 数据路径输入 + 扫描按钮                      │
├─────────────────────────────────────────────────────┤
│ top-nav: 子路径切换 / clip 切换 / 底图 / 透明度      │
├──────────┬──────────────────────┬───────────────────┤
│ 左栏      │ 中央画布              │ 右栏               │
│          │                       │                   │
│ Clip 导航 │ canvas-toolbar        │ 首帧相机投影       │
│ 显示锁定  │ editorCanvas (主画布) │ 属性编辑           │
│ 缩略导航  │ canvas-footer         │ 关系标注 Group     │
│ 对象列表  │                       │ 对象编辑按钮       │
│          │                       │ 精细位姿调整       │
│          │                       │ 快捷键设置         │
└──────────┴──────────────────────┴───────────────────┘
```

**标注对象两类**（[app.js:980](lane_label_tool/static/app.js#L980) `setAnnotationKind`）：
- `lane`：车道线
- `curb`：路沿

两类对象在 payload 里是独立集合（`lanes` 和 `curbs`），通过右侧"标注对象"下拉切换。

**核心能力**：选择（单选/多选/框选）/ 编辑（拖点/插点/切分/缩短/平移/旋转）/ 属性批量修改 / Group（double-line/split/merge）/ 撤销重做 / 自动保存 / 首帧相机投影校验 / 多人协同

---

## 6. 数据模型

### 6.1 clip 目录结构

```
clips_200x100/
├── clips_manifest.json          # 数据集索引
├── clip_0000/
│   ├── lanes.json               # 车道线 + 路沿 + Group + 坐标系
│   ├── rgb_bev.png              # 真实渲染 BEV 底图
│   └── mapillary_bev.png        # 语义分割 BEV 底图
├── clip_0001/
│   └── ...
```

### 6.2 lanes.json 字段结构

```json
{
  "clip_id": 0,
  "clip_index": 0,
  "image_file": "/path/to/clip_0000/rgb_bev.png",
  "clip_to_aligned_map": {
    "origin_xy": [100.0, 200.0],
    "rotation": [[1.0, 0.0], [0.0, 1.0]],
    "u_min": -100.0, "u_max": 100.0,
    "v_min": -50.0, "v_max": 50.0,
    "meters_per_pixel": 0.05
  },
  "aligned_map_to_world": {
    "start_xy": [1000.0, 2000.0],
    "rotation": [[1.0, 0.0], [0.0, 1.0]],
    "meters_per_pixel": 0.05
  },
  "source_frames": [],
  "lanes": {
    "instances": [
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
    "groups": [
      { "group_id": 1, "type": "double-line", "line_ids": [1, 2] }
    ]
  },
  "curbs": {
    "instances": [...],
    "groups": [...]
  }
}
```

**字段约束**：
- `class`：只能 `solid` 或 `dash`
- `subclass`：只能 `deceleration` / `diversion` / `other`
- `color`：只能 `white` / `yellow` / `other`
- `orientation`：只能 `forward` / `reverse`（缺失默认 `forward`）
- `instance_id`：正整数，同 clip 内不重复
- `type` / `legacy_color` / `is_road_boundary`：兼容旧数据和下游工具

### 6.3 三层坐标系

```
clip 像素 (points_image)  →  aligned map (米)  →  world (米)
```

**像素 → aligned map**：
```
local_u = u_min + image_x * meters_per_pixel
local_v = v_max - image_y * meters_per_pixel   # 注意 y 轴翻转
aligned_xy = [local_u, local_v] @ rotation + origin_xy
```

**aligned map → world**：
```
world_xy = aligned_xy @ aligned_map_to_world.rotation + aligned_map_to_world.start_xy
```

**注意**：像素 y 轴向下，世界 v 轴向上，所以 `v = v_max - image_y * mpp`。

---

## 7. 前端 app.js 模块地图

> 行号会随改动漂移，定位时优先用函数名搜索。

### 7.1 全局状态与配置
- [app.js:1](lane_label_tool/static/app.js#L1) `DEFAULT_SETTINGS`：默认快捷键和步长
- [app.js:46](lane_label_tool/static/app.js#L46) `state`：单一全局 state 对象（所有状态都在这）
- [app.js:128](lane_label_tool/static/app.js#L128) `dom`：所有 DOM 引用集中注册

### 7.2 数据模型与 payload
- [app.js:299](lane_label_tool/static/app.js#L299) `ensureCollections`：保证 payload 里 lane/curb/group 集合齐全
- [app.js:321](lane_label_tool/static/app.js#L321) `getInstances` / `setInstances`：按 kind 取/设对象集合
- [app.js:255](lane_label_tool/static/app.js#L255) `getAttrSchema` / `getAttrLabel`：属性 schema（lane 和 curb 不同）
- [app.js:980](lane_label_tool/static/app.js#L980) `setAnnotationKind` / [app.js:1012](lane_label_tool/static/app.js#L1012) `convertSelectionKind`：切换 lane/curb 类型

### 7.3 数据集与 clip 加载（网络层）
- [app.js:1975](lane_label_tool/static/app.js#L1975) `openDataset` / [app.js:2003](lane_label_tool/static/app.js#L2003) `switchDataset`
- [app.js:2300](lane_label_tool/static/app.js#L2300) `loadClip`：带请求 id 防竞态
- [app.js:2215](lane_label_tool/static/app.js#L2215) `primeClipCache` / [app.js:2234](lane_label_tool/static/app.js#L2234) `preloadNeighborClipsAndImages`：邻近 clip 预热
- [app.js:2052](lane_label_tool/static/app.js#L2052) `primeImageCache` / [app.js:2073](lane_label_tool/static/app.js#L2073) `loadImage`：BEV 底图加载
- [app.js:386](lane_label_tool/static/app.js#L386) `trimClipCache` / `trimImageCache`：LRU 缓存清理

### 7.4 画布渲染
- [app.js:1766](lane_label_tool/static/app.js#L1766) `render()`：主渲染入口
- [app.js:1650](lane_label_tool/static/app.js#L1650) `drawLane()`：单条 lane 绘制（含选中/活动/锁定等样式）
- [app.js:1477](lane_label_tool/static/app.js#L1477) `drawBoxSelection()`：框选矩形
- [app.js:1506](lane_label_tool/static/app.js#L1506) `drawJunctionPoint()`：路口连接端点高亮
- [app.js:723](lane_label_tool/static/app.js#L723) `renderMiniMap()`：缩略导航图
- [app.js:1391](lane_label_tool/static/app.js#L1391) `imageToScreen` / `screenToImage`：图像↔屏幕坐标换算

### 7.5 选区与命中
- [app.js:1176](lane_label_tool/static/app.js#L1176) `getSelectedLanes` / `getActiveLane` / `setSelection`
- [app.js:2956](lane_label_tool/static/app.js#L2956) `findHit`：点击命中检测（lane 和点）
- [app.js:2941](lane_label_tool/static/app.js#L2941) `distanceToSegment`：点到线段距离
- [app.js:1616](lane_label_tool/static/app.js#L1616) `applyBoxSelection`：框选落定
- [app.js:3021](lane_label_tool/static/app.js#L3021) `handleCanvasSelection`

### 7.6 画布交互事件
- [app.js:3038](lane_label_tool/static/app.js#L3038) `handleCanvasMouseDown`：按下（开始拖点/平移/框选）
- [app.js:3131](lane_label_tool/static/app.js#L3131) `handleCanvasMouseMove`
- [app.js:3165](lane_label_tool/static/app.js#L3165) `handleCanvasMouseUp`
- [app.js:3199](lane_label_tool/static/app.js#L3199) `handleCanvasDoubleClick`：双击插点 / 双击空白新建 lane
- [app.js:3216](lane_label_tool/static/app.js#L3216) `handleCanvasWheel`：滚轮缩放

### 7.7 编辑操作（核心业务）
- [app.js:2510](lane_label_tool/static/app.js#L2510) `createLane` / [app.js:2541](lane_label_tool/static/app.js#L2541) `deleteSelectedLanes`
- [app.js:2558](lane_label_tool/static/app.js#L2558) `appendPoint`：前端/尾端加点
- [app.js:2578](lane_label_tool/static/app.js#L2578) `deleteSelectedPoint`
- [app.js:2593](lane_label_tool/static/app.js#L2593) `trimLane`：缩短前后端
- [app.js:2612](lane_label_tool/static/app.js#L2612) `splitSelectedLane`：按点切分
- [app.js:2647](lane_label_tool/static/app.js#L2647) `translateSelection` / [app.js:2671](lane_label_tool/static/app.js#L2671) `rotateSelection`：批量平移/旋转
- [app.js:1527](lane_label_tool/static/app.js#L1527) `connectJunctionByRect`：连接路口
- [app.js:2994](lane_label_tool/static/app.js#L2994) `insertPointOnSegment`：双击线段插点

### 7.8 撤销/重做
- [app.js:2389](lane_label_tool/static/app.js#L2389) `pushHistory`：提交快照
- [app.js:2418](lane_label_tool/static/app.js#L2418) `undo` / [app.js:2428](lane_label_tool/static/app.js#L2428) `redo`
- [app.js:2438](lane_label_tool/static/app.js#L2438) `finalizeMutation`：所有编辑操作的统一收尾（push history + 标记 dirty + 触发自动保存 + 重渲染）

### 7.9 保存与自动保存
- [app.js:2849](lane_label_tool/static/app.js#L2849) `saveCurrentClip`：POST `/api/clip/{id}/save`，带 revision 乐观锁
- [app.js:543](lane_label_tool/static/app.js#L543) `scheduleAutosave`：1.5s 防抖调度

### 7.10 多人协同
- [app.js:421](lane_label_tool/static/app.js#L421) `updatePresenceUI`
- [app.js:451](lane_label_tool/static/app.js#L451) `sendPresenceHeartbeat`
- [app.js:471](lane_label_tool/static/app.js#L471) `startPresencePolling`
- [app.js:479](lane_label_tool/static/app.js#L479) `leavePresence`

### 7.11 投影预览
- [app.js:2095](lane_label_tool/static/app.js#L2095) `refreshProjectionPreview`：调 `/api/projection/{id}` 拿 PNG
- [app.js:2191](lane_label_tool/static/app.js#L2191) `openProjectionModal` / [app.js:2206](lane_label_tool/static/app.js#L2206) `closeProjectionModal`

### 7.12 UI 同步刷新
- [app.js:1932](lane_label_tool/static/app.js#L1932) `updateManifestUI`：数据集摘要、clip 下拉、子路径下拉
- [app.js:1250](lane_label_tool/static/app.js#L1250) `updateLaneList`：对象列表
- [app.js:1270](lane_label_tool/static/app.js#L1270) `updateSelectionPanel` / [app.js:1285](lane_label_tool/static/app.js#L1285) `updateAttrInputs`：属性面板回填
- [app.js:1074](lane_label_tool/static/app.js#L1074) `updateGroupList` / [app.js:1099](lane_label_tool/static/app.js#L1099) `updateGroupControls`
- [app.js:591](lane_label_tool/static/app.js#L591) `updateVisibilityUI` / [app.js:653](lane_label_tool/static/app.js#L653) `updatePreloadUI`

### 7.13 事件绑定与初始化
- [app.js:3234](lane_label_tool/static/app.js#L3234) `attachAttrInputHandlers`：属性表单联动
- [app.js:3280](lane_label_tool/static/app.js#L3280) `attachCanvasHandlers`：画布事件
- [app.js:3295](lane_label_tool/static/app.js#L3295) `attachButtonHandlers`：按钮点击
- [app.js:3422](lane_label_tool/static/app.js#L3422) `attachSelectHandlers`：下拉切换
- [app.js:3545](lane_label_tool/static/app.js#L3545) `attachKeyboardHandlers`：快捷键
- [app.js:3692](lane_label_tool/static/app.js#L3692) `init()`：入口

---

## 8. 后端 API 一览

> 路由定义在 [app.py:789](lane_label_tool/app.py#L789)（GET）和 [app.py:841](lane_label_tool/app.py#L841)（POST）

| API | 方法 | 作用 |
|---|---|---|
| `/api/dataset` | GET | 当前数据集根路径 |
| `/api/manifest` | GET | 数据集 manifest |
| `/api/dataset/open` | POST | 打开根路径，扫描子数据集 |
| `/api/dataset/select` | POST | 切换子数据集 |
| `/api/clip/{id}` | GET | 加载 clip 的 lanes.json |
| `/api/clip/{id}/save` | POST | 保存（带 revision 乐观锁） |
| `/api/image/{id}/{layer}` | GET | BEV 底图（rgb_bev / mapillary_bev） |
| `/api/projection/{id}` | GET | 首帧相机投影预览 PNG |
| `/api/presence` | GET | 当前数据集在线编辑者 |
| `/api/presence/heartbeat` | POST | 心跳 |
| `/api/presence/leave` | POST | 离开 |
| `/api/pipeline/submit` | POST | 提交流水线任务 |
| `/api/pipeline/list` | GET | 任务列表 |
| `/api/pipeline/status/{id}` | GET | 单任务状态 |
| `/api/pipeline/log/{id}` | GET | 任务日志 |
| `/api/pipeline/cancel/{id}` | POST | 取消任务 |

---

## 9. 常见开发场景指引

### 加新编辑操作
1. 在 [app.js 7.7 编辑操作](#77-编辑操作核心业务) 加新函数
2. 函数末尾调 `finalizeMutation(message)` 收尾（自动 push history + 标 dirty + 触发自动保存 + 重渲染）
3. 在 [app.js:3295](lane_label_tool/static/app.js#L3295) `attachButtonHandlers` 绑定按钮，或在 [app.js:3545](lane_label_tool/static/app.js#L3545) `attachKeyboardHandlers` 绑定快捷键
4. 在 [index.html](lane_label_tool/static/index.html) 加对应按钮元素

### 改属性 schema
1. [app.js:255](lane_label_tool/static/app.js#L255) `getAttrSchema` / `getAttrLabel`：改字段定义
2. [index.html](lane_label_tool/static/index.html) 属性面板：改表单元素
3. [app.js:3234](lane_label_tool/static/app.js#L3234) `attachAttrInputHandlers`：改联动逻辑
4. 后端 [app.py](lane_label_tool/app.py) save 接口的字段校验（如有）

### 加新 API
1. [app.py:789](lane_label_tool/app.py#L789)（GET）或 [app.py:841](lane_label_tool/app.py#L841)（POST）加路由分支
2. 前端用 `fetchJson(url, options)` 调用（[app.js:1801](lane_label_tool/static/app.js#L1801)）

### 加新标注对象类型（参考 lane/curb）
1. [app.js:299](lane_label_tool/static/app.js#L299) `ensureCollections`：加新集合字段
2. [app.js:255](lane_label_tool/static/app.js#L255) `getAttrSchema`：加 kind 分支
3. [index.html](lane_label_tool/static/index.html) `annotationKindInput`：加 option
4. payload 结构加新顶层字段

### 改快捷键
1. [app.js:1](lane_label_tool/static/app.js#L1) `DEFAULT_SETTINGS`：改默认值
2. [app.js:3545](lane_label_tool/static/app.js#L3545) `attachKeyboardHandlers`：改处理逻辑

### 调整布局/样式
- 结构：[index.html](lane_label_tool/static/index.html)
- 样式：[styles.css](lane_label_tool/static/styles.css)
- 布局类名：`app-shell` / `workspace-grid` / `left-sidebar` / `canvas-column` / `right-sidebar`

### 修改 pipeline 步骤
1. [pipeline.py:29](lane_label_tool/pipeline.py#L29) `STEPS`：改步骤定义和权重
2. [pipeline.py:247](lane_label_tool/pipeline.py#L247) `_run_task`：改步骤分发
3. 对应的 `_step_xxx` 方法：改实现

---

## 10. 约定与注意事项

### 保存相关
- 保存接口带 `revision` 乐观锁，多人同时保存会冲突报错
- 自动保存 1.5s 防抖（[app.js:543](lane_label_tool/static/app.js#L543) `scheduleAutosave`）
- 切换 clip 前会自动保存当前 clip
- 运行服务的用户必须对 `clips_200x100/clip_xxxx/` 有写权限

### Pipeline 相关
- 服务重启后，未完成（非 done/error/cancelled）的任务标记为 `error`
- pipeline 任务不会跨进程恢复
- `output_dir` 指向 `prepared/{name}/clips_200x100`，pipeline 完成后点"标注"按钮会带 `?root=...` 跳转到标注页

### 前端开发
- 无构建步骤，改完刷新即可（Ctrl+F5 强制刷新绕过缓存）
- 全局 state 在 [app.js:46](lane_label_tool/static/app.js#L46) `state` 对象，单一数据源
- 所有 DOM 引用集中在 [app.js:128](lane_label_tool/static/app.js#L128) `dom` 对象
- 编辑操作统一走 `finalizeMutation` 收尾，不要手动调 `pushHistory` + `markDirty` + `render`

### 后端开发
- 改完需重启 Python 服务
- 无框架，路由是 if-elif 链，注意路由顺序（具体路径在通配路径前面）
- `app.py` 用 `ThreadingHTTPServer`，注意线程安全（共享状态有锁）

### 坐标系
- 像素 y 轴向下，世界 v 轴向上，换算时 `v = v_max - image_y * mpp`
- `points_image` 是 clip 局部像素坐标，不是世界坐标
- 投影链：像素 → aligned map → world → 车体 → 相机

---

## 维护说明

本文档由初始分析生成，后续维护要点：
1. **行号会过时，函数名不会** —— 定位时优先用函数名搜索
2. 修改了核心模块后，同步更新对应章节的行号
3. 加了新功能后，在"常见开发场景"补一条
4. 加了新 API 后，在第 8 节表格补一行
5. 文档保持简洁，每节只写可执行的开发信息，不写废话

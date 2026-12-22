# TrailerDetection

> 来源: `perception_em_msgs.msg.TrailerDetection`
> Proto: `proto/interface_msgs/perception_em_msgs/proto/TrailerDetection.proto`

## Proto 字段完整定义

```
TrailerDetection
├── header, common_header, localize_state
├── valid: bool                    # 是否检测到挂车
├── angle: double                  # 铰接角 (rad, [-pi, pi])
├── head_pts: Vector3D[]           # 牵引车轮廓点
└── body_pts: Vector3D[]           # 挂车轮廓点
```

## 展示策略

> 挂车检测专用可视化，牵引车/挂车分色区分

### 几何层

| 元素 | 字段 | 渲染方式 | 颜色 | 透明度层次 |
|------|------|---------|------|----------|
| **牵引车轮廓** | head_pts[] | line strip (thickness 0.2) | 蓝色 (0,0.8,1) | 0.8 强调层 |
| **挂车轮廓** | body_pts[] | line strip (thickness 0.2) | 橙色 (1,0.5,0) | 0.8 强调层 |

### Label 层

```
∠24.5° 有效          ← 铰接角 (度) + 状态
TRAC                  ← 牵引车中心点
TRAILER               ← 挂车中心点
```

- 铰接角转换为度: angle * 180 / PI
- valid ? "有效" : "无效"
- 标签字号: 固定屏幕 `10px`，与其他感知标签保持一致

### 设计决策表

| 决策项 | 选择 | 理由 |
|--------|------|------|
| 牵引车颜色 | 蓝色 (0,0.8,1,0.8) | 区分牵引车，与挂车橙色对比 |
| 挂车颜色 | 橙色 (1,0.5,0,0.8) | 区分挂车，警示色调表示拖挂状态 |
| 线宽 | 0.2m | 比 lane/path 线更宽，轮廓更清晰 |
| 铰接角显示 | 度数 | 直观理解，如 ∠24.5° |
| 状态显示 | 有效/无效 | valid 字段可视化 |
| 无 3D bbox | 仅轮廓 | 挂车检测输出轮廓点，无完整 bbox |

### 已实现

- [x] 牵引车轮廓渲染 (蓝色)
- [x] 挂车轮廓渲染 (橙色)
- [x] TRAC/TRAILER 中心点 Label
- [x] 铰接角 + 有效状态 Label
- [x] 为 `EmObstacles` 中的 platoon front“有挂”显示提供本地 1s 有效角度缓存

### 待增强

- [ ] 铰接角弧形指示器
- [ ] 牵引车/挂车中心线

## 代码位置

`packages/suite-base/src/messageConverters/obstacleConverters.ts` → `trailerDetectionConverter`

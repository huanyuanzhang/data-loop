---
title: 播放性能与内存
feature_id: playback-performance
order: 2
source_paths:
  - packages/suite-base/src/players/IterablePlayer/
  - packages/suite-base/src/panels/ThreeDeeRender/Stats.tsx
ai:
  capabilities:
    - playback.status
    - diagnostics.visibility.explain
---

# 播放性能与内存

![大消息播放时的性能面板](../../images/playback-performance-panel.png)

## 功能是什么

围绕"大录包流畅回放"的治理体系：前台播放缓冲 + 有上限的后台反序列化预加载（512 MiB）、3D 场景按最多 30Hz 合并绘制、折线/纹理/Mesh 池化复用等。对用户的目标是：**同样的机器，能更稳地播更大的文件**；同时提供可观测手段定位瓶颈。

## 入口与按钮位置

- 性能优化本身自动生效，无需配置。
- 可观测入口：
  - **3D 面板 Stats**（面板设置中开启帧率/绘制统计角标）；
  - 设置 → **实验性功能**中的内存/性能相关开关（如有）；
  - 面板开发角标（内部构建）显示每个面板的 React 提交耗时。

## 展示逻辑与"为什么看不到"排查

1. **播放整体卡顿、掉帧**：
   - 先关重图层（OCC、大点云、多路相机）二分定位；
   - 原始消息类面板展开大树会卡主线程，切虚拟化面板，见[原始消息面板](../panels/raw-messages)；
   - 3D 帧率最高 30Hz 是设计值（给视频解码与消息处理留预算），不是故障。
2. **播放很久后浏览器越来越卡/内存涨**：后台预加载有 512 MiB 上限，正常应稳定平台期；若持续增长，记录文件与复现步骤报 bug。
3. **seek 后长时间空白**：远程文件在按需下载解压 chunk，取决于带宽；本地文件应即时。
4. **图像/3D 帧数统计对不上**：每个 renderer 独立计数，隐藏面板不再参与绘制，属统计口径修正。
5. **视频 + 3D 同时播明显卡**：H.265 解码与 WebGL 抢 GPU，参考[H.265 视频解码](../panels/h265-video)的环境要求或减少并发相机数。

## 技术备注

- 关键机制：`BufferedIterableSource`（前台缓冲）+ `BlockLoader`（后台预加载，有上限）；`MarkerPool`、共享 SDF 文本图集、容量型 Buffer 复用；MSAA 默认关闭。
- 信息浮层节流：高频消息每 100ms 刷新一次显示。
- 完整优化清单与取舍：`docs/features/playback-performance/README.md`。

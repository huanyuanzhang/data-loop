# 知识库总入口（data-loop 工作区）

> 本知识库为 AI Agent 快速掌握各项目而构建。**阅读顺序：本文件 → 目标项目 AGENT.md → 专题文档。**
> 每个项目一套标准化文档（AGENT/01-overview/02-architecture/03-data-model/04-api/05-business-flows/06-data-flows/07-config-deploy/08-glossary），所有结论挂真实代码路径并经存在性校验。
> 规模：14 项目 × 9 文档 = 126 文件，约 1.9 万行。

## 项目清单（全部已建成）

### 后端服务（Java）

| 项目 | 一句话定位 | 入口 |
|---|---|---|
| adc-data-mining | 数据挖掘与标签中枢：标签树版本化、两亿行标签结果、clip 双源检索引擎、挖掘任务、tagger 自动打标全链路 | [AGENT.md](adc-data-mining/AGENT.md) |
| adc-data-management | 数据管理：入湖→切 clip→标准化→GT→数据集导入/发布/资产/预热/跨云同步→viz 可视化→datajob；dm_clip 三表的写入方 | [AGENT.md](adc-data-management/AGENT.md) |
| adc-portal | 门户/系统服务：RBAC/多租户/自研 OAuth2/社交登录（含 IDaaS）/开放平台管控面；7 个 CommonApi 的提供方 | [AGENT.md](adc-portal/AGENT.md) |
| adc-data-collection | 数据采集：车端触发配置发布/事件上报/BOS STS 直传/入湖通知 + 外网打标台与 CLIP 匹配引擎 | [AGENT.md](adc-data-collection/AGENT.md) |
| pipeline-platform | 流水线编排执行平台：DAG 编排多语言组件，触发/资源组准入/Ray Jobs 提交/状态轮询/结果采集/fanOut 聚合/可靠 MQ 通知（LEGACY+ITEM_DAG 双模式） | [AGENT.md](pipeline-platform/AGENT.md) |
| knn-search | 多模态 KNN 检索平台：文搜图/图搜图/文搜 Clip，SelectDB+Milvus 双引擎、RRF/MinMax 融合 + Python 灌库脚本（BOS 抽帧→VLM 描述→1024 维向量） | [AGENT.md](knn-search/AGENT.md) |

### 前端

| 项目 | 一句话定位 | 入口 |
|---|---|---|
| adc-portal-admin | 管理后台/门户主应用：Vue 3.5+Vite 8+Element Plus+Pinia+wujie 微前端宿主，消费全部后端 | [AGENT.md](adc-portal-admin/AGENT.md) |
| adc-open-frontend | 开放平台前端单仓三站点：外网开发者门户/内网管理后台（wujie 嵌入）/外网采集车打标台（访问码+HMAC 签名）；Umi Max 4+React 19+antd 6 | [AGENT.md](adc-open-frontend/AGENT.md) |
| clip-viewer | clip 查看器+快速标注工作台：React 19+Zustand+Three.js，BOS 直连为主数据通道，wujie 嵌入或独立态（实际根 cloud_viewer_item/clip-viewer） | [AGENT.md](clip-viewer/AGENT.md) |
| lichtblick | 可视化播放器（产品名 Dviz，Foxglove 系定制分支）：多数据源→统一 MessagePipeline→31 面板/3D 渲染，Web/Electron/Android 三端 | [AGENT.md](lichtblick/AGENT.md) |
| logsim-platform-frontend | 日志仿真平台前端：数据资产→仿真任务→ONNX/BC/HBM 回灌评测→报告→板卡/存储运维；React 19+antd 6+Router 7 | [AGENT.md](logsim-platform-frontend/AGENT.md) |
| knn-search-fe | 多模态数据挖掘平台前端：文搜图/文搜 Clip/图搜图、A/B 对比、历史重现、五类基建配置；React 19+Vite 8+antd 6 | [AGENT.md](knn-search-fe/AGENT.md) |

### 算法工具链（Python）

| 项目 | 一句话定位 | 入口 |
|---|---|---|
| gt_push_prehandle | GT 真值推送预处理组件：前置 CSV→tasks、解析逐 clip 13 步对齐清洗推送、后置交付报告+scene JSON；以 pipeline-platform 组件形式被调度 | [AGENT.md](gt_push_prehandle/AGENT.md) |
| lane-tag-2d | 2D 车道线标注/地图 GT 生成工具链：BOS 下载→BEV 全图→200×100m clip 切分→Web 标注→跨 clip 融合→GT_HDMAP_V3/V4→质检→上传 BOS | [AGENT.md](lane-tag-2d/AGENT.md) |

非项目目录：xtreme1-deep-dive、adc-data-mining/adc-data-mining-deep-dive（学习 HTML）、简历/分享文档。

## 跨项目关系

见 [CROSS-PROJECT-MAP.md](CROSS-PROJECT-MAP.md)——全局数据闭环图 + 已确证的 MQ/Feign/共享存储/BOS 文件契约。

## 文档规范（所有项目知识库统一遵循）

1. **AGENT.md 是唯一入口**：模块地图 + 关键架构事实 + 文档导航，其他 agent 读一个文件即知去哪个文档找什么。
2. **每条结论挂真实文件路径**（缩写约定在各项目 AGENT.md 定义），可跳转验证；行号为勘探快照，定位以类名/方法名为准。
3. **业务流/数据流双表达**：mermaid 图给结构 + 逐步文字给细节（方法/函数级调用链、事务边界、数据去向）。
4. **敏感值一律占位符**，不落真实密钥（各项目 07 文档记录了发现的密钥硬编码隐患）。
5. **复用已有资产并勘误**：项目内 AGENTS.md/docs/设计文档吸收进知识库，与代码不符处已标注纠正。

## 建议阅读路径

- **理解整个数据闭环**：本文件 → CROSS-PROJECT-MAP.md → mining/management/pipeline-platform 三个 AGENT.md。
- **接手某个项目**：该项目 AGENT.md → 02-architecture → 05-business-flows。
- **对接接口**：该项目 04-api.md + CROSS-PROJECT-MAP.md 契约表。
- **排查异步问题**：该项目 06-data-flows.md + 07-config-deploy.md 排障速查。
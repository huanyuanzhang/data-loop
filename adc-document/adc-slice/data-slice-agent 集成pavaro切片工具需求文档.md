# 需求：data-slice-agent 集成pavaro切片工具需求文档

> **文档版本**: v1.0   **创建日期**: 2026-06-30   **当前 Pavaro 版本**: 0.7.425   **状态**: 📋 草案

---

## 一、需求背景

自动化切片工具 **data-slice-agent**（Golang 编写）部署在 Ubuntu 服务器上，负责对采集数据进行自动化切片处理。目前已支持 **db3** 格式的切片，现需扩展支持 **ebag** 格式。

ebag 切片依赖 pavaro 工具（当前版本 0.7.425）。现有的 pavaro 便携包（`portable_package/`）已验证可在 Linux x86\_64 系统上正常运行，具备：

*   按时间范围切片
    
*   按 topic 精确过滤
    
*   多 ebag 合并切片
    
*   自带 GLIBC 2.35 运行时兼容
    

### 当前调用方式

data-slice-agent（Golang）通过 `os/exec` 调用 pavaro 进程：

```go
// 当前调用链：
// 1. 动态生成 slice_ebag.config 内容
// 2. 写入 conf/base/slice_ebag.config
// 3. 调用 pavaro 执行切片
// 4. 切片完成后恢复原配置文件
cmd := exec.CommandContext(ctx, "bash", "./bin/pavaro", "-c", "./dag/slice_ebag.dag")
cmd.Dir = pavaroHomeDir
cmd.Env = append(os.Environ(), "PAVARO_HOME_DIR="+pavaroHomeDir)
cmd.Stdout = os.Stdout
cmd.Stderr = os.Stderr
err := cmd.Run()

```

### 当前痛点

| # | 痛点 | 影响 |
| --- | --- | --- |
| 1 | pavaro 未集成到 deb 安装包 | 部署时需手动拷贝 portable\_package，运维成本高 |
| 2 | pavaro 依赖 **169 个 .so 文件**（约 700MB+），部署繁琐 | 环境依赖复杂，lib 目录庞大，LD\_LIBRARY\_PATH 管理困难 |
| 3 | pavaro 只支持读取 `slice_ebag.config` 配置文件 | 无法通过命令行直接传参，Go 端必须先写文件再调用，增加 I/O 开销；多 goroutine 并发调用时存在配置文件写入竞态风险 |
| 4 | `selected_topics` 只支持精确匹配 | 业务上 topic 新增频繁，每次都需要逐一枚举，维护成本高 |

---

## 二、需求详情

### 需求 1：pavaro 集成到 deb 安装包( $\color{#0089FF}{@刘超}$  处理)

#### 描述

data-slice-agent 的安装包是 `.deb` 格式，安装时需要将 pavaro 工具及其运行时一并打包，实现 **一键安装、开箱即用**。

#### 当前文件结构

```plaintext
portable_package/
├── bin/pavaro              # 主程序
├── bin/baginfo             # ebag 信息查看工具
├── lib/                    # 169 个依赖库文件（含 GLIBC 2.35）
│   ├── ld-linux-x86-64.so.2
│   ├── libc.so.6
│   ├── libstdc++.so.6
│   ├── libpavaro_runtime.so  (~124MB)
│   ├── libprotobuf.so        (~36MB)
│   └── ... (164 more)
├── dag/slice_ebag.dag      # DAG 配置
├── module/base/            # 模块配置
├── conf/base/              # 运行时配置
├── message/                # 消息缓冲配置
└── run_slice_ebag.sh       # 启动脚本

```

#### 期望方案

| 项目 | 内容 |
| --- | --- |
| 安装路径 | `/opt/data-slice-agent/pavaro/` 或 `/usr/lib/data-slice-agent/pavaro/` |
| deb 控制 | 在 `debian/control` 中声明 pavaro 相关文件，`postinst` 脚本设置必要的权限和环境 |
| 环境变量 | 安装后自动设置 `PAVARO_HOME_DIR` 指向安装路径 |
| 兼容性 | 因自带 GLIBC 2.35，无需依赖宿主机 GLIBC 版本 |

#### 验收标准

*   [ ] 无需手动拷贝 
    
*   [ ] 无需手动设置 
    
*   [ ] 卸载 deb 包时能清理 pavaro 相关文件
    

---

### 需求 2：pavaro 打包为单一可执行文件  $\color{#0089FF}{@李锋训}$ 

#### 描述

当前 pavaro 工具依赖 **169 个 .so 动态库文件**，目录体积庞大，分发和管理困难。期望将 pavaro 及其所有依赖打包为 **单个可执行文件（self-contained binary）**，简化部署。

#### 当前依赖分析

```plaintext
核心库（体积较大）:
  libpavaro_runtime.so      ~124 MB
  libprotoc.so              ~42 MB
  libprotobuf.so            ~36 MB
  libpavaro_service.so      ~36 MB
  libpavaro_tool.so         ~27 MB
  libpavaro_proto.so        ~14 MB
  libhealth.so              ~14 MB

系统库:
  libc.so.6                 ~2.2 MB  (GLIBC 2.35)
  libstdc++.so.6            ~2.3 MB
  ld-linux-x86-64.so.2      ~241 KB
  libgcc_s.so.1             ~125 KB

消息定义库 (libxxx_msgs.so):
  libgeometry_msgs.so       ~6.2 MB
  libsensor_msgs.so         ~7.0 MB
  libstd_msgs.so            ~6.4 MB
  ... (共 20+ 个消息库)

```

#### 候选方案

| 方案 | 描述 | 优点 | 缺点 |
| --- | --- | --- | --- |
| **A. 静态链接编译** | 重新编译 pavaro，将所有依赖静态链接 | 单一二进制，部署最简 | 需要修改构建系统，工作量大 |
| **B. AppImage 打包** | 使用 AppImage 将 pavaro + libs 打包为单文件 | 无需修改源码，成熟方案 | 运行时需 FUSE 或 `--appimage-extract-and-run` |
| **C. 自解压包 + 缓存** | 打包为 `.run` 自解压文件，首次运行解压到缓存目录 | 实现简单 | 首次启动慢，需要管理缓存 |
| **D. Cosmopolitan Libc** | 使用 Cosmopolitan 编译为 APE 格式 | 跨平台 | 兼容性未知，改动大 |

> \[!IMPORTANT\] **推荐方案 A（静态链接）**。若构建系统改动成本过高，**方案 B（AppImage）** 是最佳折中。 需要 pavaro 构建团队评估静态链接的可行性。

#### 验收标准

*   [ ] pavaro 打包为单一文件（或极少文件数）
    
*   [ ] 在裸 Ubuntu 18.04/20.04/22.04 系统上可直接运行
    
*   [ ] 文件体积控制在合理范围（压缩后 < 200MB）
    

---

### 需求 3：支持 inline 配置字符串传参  $\color{#0089FF}{@李锋训}$ 

#### 描述

当前 pavaro **只支持通过配置文件**（`slice_ebag.config`）传入参数。data-slice-agent（Golang）每次调用前需要：

1.  动态生成配置内容（Go 拼接字符串）
    
2.  写入文件 `conf/base/slice_ebag.config`（`os.WriteFile`）
    
3.  调用 pavaro 读取文件（`os/exec`）
    
4.  调用结束后恢复原配置文件（`os.Rename`）
    

这带来了 **文件 I/O 开销** 和 **goroutine 并发写入竞态** 风险（Go 天然并发模型下尤为突出）。期望 pavaro 增加支持 **inline 字符串传参**，允许直接通过命令行传入配置内容。

#### 当前调用方式

```bash
# 只能通过 -c 指定 DAG 文件，配置固定从 conf/base/slice_ebag.config 读取
pavaro -c dag/slice_ebag.dag

```
```go
// data-slice-agent (Golang) 中的处理流程
func executeSlice(ctx context.Context, cfg SliceConfig) error {
    configPath := filepath.Join(pavaroHome, "conf/base/slice_ebag.config")
    backupPath := configPath + ".bak"

    // 1. 备份原配置
    os.Rename(configPath, backupPath)
    defer os.Rename(backupPath, configPath) // 恢复

    // 2. 写入新配置
    content := buildConfigContent(cfg)

    os.WriteFile(configPath, [ ]byte(content), 0644)


    // 3. 调用 pavaro
    cmd := exec.CommandContext(ctx, "bash", "./bin/pavaro", "-c", "./dag/slice_ebag.dag")
    cmd.Dir = pavaroHome
    return cmd.Run()

    // ⚠️ 问题：多个 goroutine 同时调用时，configPath 会被覆盖
}

```

#### 期望调用方式

**方案 A：通过命令行参数直接传入 inline 配置**

```bash
# --inline-config 直接传入配置字符串
pavaro -c dag/slice_ebag.dag --inline-config 'slice {
    input_ebag : "/data/input.ebag"
    output_ebag : "/data/output.ebag"
    start_time : "2026-03-31-18:03:15"
    end_time : "2026-03-31-18:03:35"
    include_all_topics : false
    selected_topics : [
      "/perception/em/*",
      "/perception/nn/*",
      "/pnc/*",
      "/data_interface/chassis/*",
      "/v2v/*",
      "/platoon/*",
      "/localization/output",
      "/map/routing",
      "/vehicle_data_flag",
      "/psc/state_output",
      "/hmi/vehicle_config",
      "/app_version",
      "/map_mark_info"
    ]
}'

```

#### 优先级说明

当多种配置来源同时存在时，建议优先级如下：

```plaintext
--inline-config (最高 > conf/base/slice_ebag.config (最低/兜底)

```

#### 验收标准

*   [ ] 不影响原有的配置文件读取方式（向后兼容）
    
*   [ ] 配置解析错误时有明确的错误提示
    
*   [ ] 消除并发调用时的文件竞态风险
    

---

### 需求 4：selected\_topics 支持模糊匹配（glob/fnmatch）  $\color{#0089FF}{@李锋训}$ 

#### 描述

当前 `selected_topics` 仅支持 **精确匹配** topic 名称。业务上 topic 新增频繁（如新增 `/perception/em/occ_polygons`、`/perception/em/inner/occ_polygons` 等），每次都需要在配置中逐一枚举，维护成本高。

期望 `selected_topics` 支持 **glob/fnmatch 风格的模糊匹配**，类似 Python 的 `fnmatch.fnmatch()` 或 Go 标准库的 `path.Match()`/`filepath.Match()`。

#### 当前方式（精确匹配）

```plaintext
# 需要逐一列举每个 topic，新增 topic 时必须手动添加
selected_topics : [
    "/perception/em/lanes",
    "/perception/em/trailer_angle",
    "/perception/em/obstacles",
    "/perception/em/prediction",
    "/perception/em/safety_related_obstacles",
    "/perception/em/occ_points",
    "/perception/em/occ_polygons",
    "/perception/em/inner/occ_polygons",
    "/perception/em/inner/lidar_trailer_detection",
    "/perception/em/predictionleadervehicle",
    "/perception/nn/tlr",
    "/perception/nn/vld",
    "/perception/nn/tan",
    "/pnc/control",
    "/pnc/planning",
    "/pnc/debug_marker",
    "/pnc/ref_lines",
    "/pnc/control_debug",
    "/pnc/safety_control",
    "/pnc/safety_monitor",
    "/pnc/occ_cluster",
    "/pnc/control/predicted_trajectory_topic",
    ...
]

```

#### 期望方式（模糊匹配）

```plaintext
# 使用 glob 通配符，大幅简化配置
selected_topics : [
    "/perception/em/*",
    "/perception/nn/*",
    "/pnc/*",
    "/data_interface/chassis/*",
    "/v2v/*",
    "/platoon/*",
    "/localization/output",
    "/map/routing",
    "/vehicle_data_flag",
    "/psc/state_output",
    "/hmi/vehicle_config",
    "/app_version",
    "/map_mark_info"
]

```

#### 匹配规则定义

参照 Python `fnmatch` 语义：

| 通配符 | 含义 | 示例 |
| --- | --- | --- |
| `*` | 匹配任意层级路径 | `/pnc/*` 匹配 `/pnc/control` `/pnc/control/debug` |
|  |  |  |
|  |  |  |

#### 业务场景示例

以当前 PNC 切片配置为例：

| 当前配置（46 个精确 topic） | 简化后（13 条 glob 规则） |
| --- | --- |
| `/perception/em/lanes` | `/perception/em/*` |
| `/perception/em/trailer_angle` |  |
| `/perception/em/obstacles` |  |
| `/perception/em/prediction` |  |
| `/perception/em/safety_related_obstacles` |  |
| `/perception/em/occ_points` |  |
| `/perception/em/occ_polygons` |  |
| `/perception/em/inner/occ_polygons` | `/perception/em/**` |
| `/perception/em/inner/lidar_trailer_detection` |  |
| `/perception/nn/tlr` | `/perception/nn/*` |
| `/perception/nn/vld` |  |
| `/perception/nn/tan` |  |
| `/pnc/control` | `/pnc/*` |
| `/pnc/planning` |  |
| `/pnc/debug_marker` |  |
| ... (更多) | ... |

#### 向后兼容

*   不含通配符的 topic 名称按 **精确匹配** 处理（与当前行为一致）
    
*   含通配符的 topic 名称按 **glob 模式** 处理
    
*   无任何破坏性变更
    

#### 验收标准

*   [ ] 精确匹配 topic 行为不变（向后兼容）
    
*   [ ] 匹配结果可在日志中输出（便于调试，如：
    
*   [ ] 性能无明显退化（topic 匹配在初始化阶段完成，不影响切片性能）
    

---

## 三、开发计划

| **优先级** | **需求** | **owner** | **交付节点** | **备注** |
| --- | --- | --- | --- | --- |
| **P0** | 需求 1 - deb 打包集成 | $\color{#0089FF}{@刘超}$ | 20260703 | 阻塞 data-slice-agent 的自动化部署 |
| **P2** | ~~需求 2 - 单一可执行文件~~ | $\color{#0089FF}{@李锋训}$ |  | 不可行 |
| **P0** | 需求 3 - inline 配置传参 | $\color{#0089FF}{@李锋训}$ | 20260703 | 消除并发竞态风险，提升稳定性 |
| **P1** | 需求 4 - topic 模糊匹配 | $\color{#0089FF}{@李锋训}$ | 20260703 | 降低日常维护成本，提升易用性 |
|  |  |  |  |  |

---

## 四、附录

### A. 当前 lib 目录依赖清单（169 个文件）

关键依赖库及版本：

| 库名 | 版本 | 用途 |
| --- | --- | --- |
| `libc.so.6` | GLIBC 2.35 | C 运行时 |
| `libstdc++.so.6` | \- | C++ 标准库 |
| `libpavaro_runtime.so` | 0.7.425 | Pavaro 核心运行时 |
| `libpavaro_common.so` | 0.7.425 | Pavaro 公共库 |
| `libpavaro_service.so` | 0.7.425 | Pavaro 服务层 |
| `libpavaro_tool.so` | 0.7.425 | Pavaro 工具库 |
| `libpavaro_proto.so` | 0.7.425 | Pavaro Protobuf 定义 |
| `libprotobuf.so` | 16.0.0 | Google Protobuf |
| `libslice_ebag.so` | \- | ebag 切片核心库 |
| `libplay_ebag.so` | \- | ebag 回放库 |
| `libdpwlog.so` | 1.0.8 | 日志库 |

### B. data-slice-agent 技术栈

| 项目 | 说明 |
| --- | --- |
| 语言 | **Golang** |
| 进程调用 | `os/exec` 包调用 pavaro 子进程 |
| 并发模型 | goroutine，天然支持并发切片任务 |
| 打包格式 | `.deb`（dpkg 部署） |
| 已支持格式 | db3 切片 |
| 待支持格式 | ebag 切片（本需求） |
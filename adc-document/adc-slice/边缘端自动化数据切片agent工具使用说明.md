# 边缘端自动化数据切片agent工具使用说明

## 1. 解决什么问题

**背景：**路测车辆每天产生海量的 ROSBAG 原始数据,当路测过程中发现问题后，需要从当天的大量数据中快速提取问题时间窗口内的有效数据(1分钟)，上传至云端用于问题分析和复现。

**现状**

*   **人工切片效率低**：整个切片流程依赖人工在边缘端 PC 上手动执行（包括查找、裁剪、压缩、上传），操作繁琐，效率低下。
    
*   **云端平台使用切片数据效率低**：在 PingCode 上无法查看切片数据的关联链路，仍需人工到 BOS 目录中查找数据。
    

**切片自动化agent方案**

自动化流程将人工操作转变为全自动处理：云端根据测试问题自动生成切片作业下发给边缘agent → 边缘agent自动执行切片、压缩、上传 → 云端平台可直接查看下载数据链接。整个过程无需人工干预。

---

## 2. 自动切片全链路

![image](https://alidocs.oss-cn-zhangjiakou.aliyuncs.com/a/d5PV1qXAKT9jaJGK/e2cd604af2984cf7abf0903e5a975e8c0706.png)

**大体链路**

1.  **边缘agent移动硬盘车辆数据准备：**agent端实时监听移动硬盘插拔事件和文件变更事件，自动扫描原始采集rosbag数据,以车辆和采集日期汇总上报给云端，车辆数据准备ready**（**云端可以下发切片作业了**）**
    
2.  **云端自动下发切片作业：**云端扫描pingcode,根据车辆和采集日期，和问题发生时间下发切片作业到边缘agent
    
3.  **边缘agent自动调度执行作业：**完成切片、压缩zip、上传，结果上报云端，全链路有钉钉通知感知进度，故障恢复重试机制
    
4.  **路测平台查看下载数据**：zip上传到bos后自动解压缩，在路测平台问题详情可查看下载bag数据
    

---

## 3. 要求限制 （数运同学重点关注）

*   **系统要求**
    
    *   linux系统(ubuntu)， 至少CPU4核8G
        
*   **网络要求**
    
    *   带宽上行>10Mb/s, 越高越好
        
    *   有线优先
        
*   **移动硬盘要求**
    
    *   **挂载路径要求****：**必须是/media/_, 或/mnt/_前缀， 否则不会扫描到
        
    *   **硬盘类型要求**：强烈建议使用SSD, 磁盘读写可以并行4个切片job worker，性能好，切片效率高,   HDD只能1 worker, 读写缓慢
        
    *   **剩余空间要求**：移动硬盘剩余空间必须>30G,  <30G暂停接受作业，因切片数据会存到移动硬盘上，空间不足无法执行切片作业
        
*   **移动硬盘bag数据要求**
    
    *   **切片数据类型，目前****只支持rosbag db3文件切片， ebag不支持**
        
    *   **目录格式****强制要求**
        

为保证车辆某天的数据(bag, log, video)能准确的扫描识别，请按以上格式存储数据

```json

├── E2520_0038-0429  (车辆-日期)
│   ├── bag
│   │   ├── E2520_0038_Master_bag_2026_04_29-10_43_49_592  （采集批次）
│   │   │   ├── E2520_0038_Master_bag_2026_04_29-10_43_49_592_0.db3
│   │   │   ├── E2520_0038_Master_bag_2026_04_29-10_43_49_592_1.db3
│   │   │   ├── E2520_0038_Master_bag_2026_04_29-10_43_49_592_2.db3
│   │   │   ├── E2520_0038_Master_bag_2026_04_29-10_43_49_592_3.db3
│   │   │   ├── E2520_0038_Master_bag_2026_04_29-10_43_49_592_4.db3
│   │   │   └── metadata.yaml
│   │   └── E2520_0038_Slave_bag_2026_04_29-10_43_49_923    （采集批次）
│   │       ├── E2520_0038_Slave_bag_2026_04_29-10_43_49_923_0.db3
│   │       ├── E2520_0038_Slave_bag_2026_04_29-10_43_49_923_1.db3
│   │       ├── E2520_0038_Slave_bag_2026_04_29-10_43_49_923_2.db3
│   │       ├── E2520_0038_Slave_bag_2026_04_29-10_43_49_923_3.db3
│   │       ├── E2520_0038_Slave_bag_2026_04_29-10_43_49_923_4.db3
│   │       └── metadata.yaml
│   ├── log（可选）
│   │   ├── master
│   │   │   └── hermes_master.CameraAdapter.log
│   │   └── slave
│   │       └── hermes_slave.bsw_diagnose_00000099_2026-06-10_19-26-14_0000-00-00_00-00-00_001.log_ERROR
│   └── video（可选）
│       └── 2026-04-07_16.00.19.mkv
│   └── can（可选）
│       └── 2026_04_04_000956_ID0001.asc
│       └── 2026_04_04_000956_ID0001.asc
└── E2521_1455-0429 #(车辆-日期）
    ├── bag
    │   ├── E2521_1455_Master_bag_2026_04_29-10_43_49_592
    │   │   ├── E2521_1455_Master_bag_2026_04_29-10_43_49_592_0.db3
    │   │   ├── E2521_1455_Master_bag_2026_04_29-10_43_49_592_1.db3
    │   │   ├── E2521_1455_Master_bag_2026_04_29-10_43_49_592_2.db3
    │   │   ├── E2521_1455_Master_bag_2026_04_29-10_43_49_592_3.db3
    │   │   ├── E2521_1455_Master_bag_2026_04_29-10_43_49_592_4.db3
    │   │   └── metadata.yaml
    │   └── E2521_1455_Slave_bag_2026_04_29-10_43_49_923
    │       ├── E2521_1455_Slave_bag_2026_04_29-10_43_49_923_0.db3
    │       ├── E2521_1455_Slave_bag_2026_04_29-10_43_49_923_1.db3
    │       ├── E2521_1455_Slave_bag_2026_04_29-10_43_49_923_2.db3
    │       ├── E2521_1455_Slave_bag_2026_04_29-10_43_49_923_3.db3
    │       ├── E2521_1455_Slave_bag_2026_04_29-10_43_49_923_4.db3
    │       └── metadata.yaml
    ├── log
    │   ├── master
    │   │   └── log
    │   │       └── hermes_master.CameraAdapter.log
    │   └── slave
    │       └── log
    │           └── hermes_slave.CameraAdapter.log
    └── video
        └── 2026-04-07_16.00.19.mkv

```

*   **切片输出目录（自动生成）**
    

```json
挂载路径/media/data/
├── scenario
│   └── 20260429
│       ├── slice_job_1
│       │   ├── alg_E2520_0038_bag_2026_04_29-10_43_49_592_20260429104549_20260429104649
│       │   │   └── alg_E2520_0038_bag_2026_04_29-10_43_49_592_20260429104549_20260429104649.zip
│       │   └── pnc_E2520_0038_bag_2026_04_29-10_43_49_592_20260429104549_20260429104649
│       │       └── pnc_E2520_0038_bag_2026_04_29-10_43_49_592_20260429104549_20260429104649.zip
```

待确定； 一个pingcode关联多个车情况是否支持？

## 4. Linux agent安装

### 4.1 安装

 $\color{#0089FF}{@刘超}$ 会为每个边缘节点安装好

```bash
# 安装（会自动注册并启动服务）
sudo dpkg -i data-slice-agent_1.0.0_amd64.deb

# 如果提示依赖缺失，执行修复
sudo apt-get install -f

# 查看安装后的文件清单
dpkg -L data-slice-agent

# 确认服务运行状态
systemctl status data-slice-agent --no-pager

```

### 4.2 常用管理命令

```bash
# 服务管理
sudo systemctl start data-slice-agent      # 启动
sudo systemctl stop data-slice-agent       # 停止
sudo systemctl restart data-slice-agent    # 重启
sudo systemctl status data-slice-agent     # 查看状态

# 日志查看
sudo journalctl -u data-slice-agent -f            # 实时跟踪日志
sudo journalctl -u data-slice-agent --since "5 min ago"  # 最近5分钟
sudo journalctl -u data-slice-agent -p err        # 只查看错误日志

# 查看版本
/usr/local/bin/data-slice-agent --version

```

### 4.3 升级

```bash
# 直接安装新版 DEB 包即可覆盖升级
sudo dpkg -i data-slice-agent_1.0.1_amd64.deb

# 需要重启服务以加载新版本
sudo systemctl restart data-slice-agent

```

### 4.4 卸载（慎用）

```bash
# 标准卸载（保留配置文件）
sudo dpkg -r data-slice-agent

# 完全卸载（删除配置文件和数据）
sudo dpkg -P data-slice-agent

```
---

## 5. 如何使用

### 5.1 全链路自动化

采集人员只需插入移动硬盘(满足限制要求)，整个过程完全自动化，无需人工操作：

1.  **启动服务** → 服务自动与云端建立 WebSocket 长连接
    
2.  **插入移动硬盘** → 系统自动检测挂载 → 扫描原始数据 → 上报数据清单到云端
    
3.  **云端下发作业** → 测试人员在路测平台创建切片作业 → 自动下发
    
4.  **执行切片** → 边缘端自动接收 → 执行切片 → 压缩 → 上传 BOS → 上报结果
    
5.  **查看结果** → 路测平台任务详情可查看切片 ZIP 包，支持直接下载
    

![image.png](https://alidocs.oss-cn-zhangjiakou.aliyuncs.com/res/QvjnA3j5oRwm3OXo/img/e44556fe-a866-4091-bf2c-ac5d0324e473.png)

### 5.2 切片作业进度实时感知（3种方式）

作业进度感知可通过**切片图形化程序**，**钉钉群机器人实时感知，**和**云端数据平台作业查询感知**

#### a.本地dashboard图形界面（边缘端优先，数运同学重点关注）

`data-slice-dashboard` 是 Data Slice Agent 的图形化监控仪表盘程序，基于 [Fyne](https://fyne.io) 框架开发。以只读方式连接 Agent 的 SQLite 数据库，实时展示节点运行状态、作业进度、移动硬盘信息和通知事件。

*   **主要功能**
    

*   **实时统计**：总作业数、切片中、上传中、已完成、失败、中断数量
    
*   **移动硬盘监控**：挂载路径、空间使用、作业进度、原始数据批次统计
    
*   **作业列表**：按日期/硬盘筛选，展开查看切片文件详情
    
*   **事件列表**：实时显示钉钉通知事件，异常事件高亮标识
    
*   **自动刷新**：每 3 秒自动刷新数据
    

**打开方式**：程序列表 输入`data-slice-dashboard` 输入管理员密码，打开

##### 界面布局 

Dashboard 界面分为三个主要区域：

![image.png](https://alidocs.oss-cn-zhangjiakou.aliyuncs.com/res/QvjnA3j5oRwm3OXo/img/9d3a41e1-b25f-4f20-b3a2-9a9ab0ff9ca9.png)![image.png](https://alidocs.oss-cn-zhangjiakou.aliyuncs.com/res/QvjnA3j5oRwm3OXo/img/3ead95aa-8dc7-4cb4-9201-22242017945d.png)![image.png](https://alidocs.oss-cn-zhangjiakou.aliyuncs.com/res/QvjnA3j5oRwm3OXo/img/b38ca0fb-2b63-42b7-8ab3-29a3f61097a9.png)

*   **顶部信息栏**
    

显示 Agent 节点的全局信息：

| 字段 | 说明 | 示例 |
| --- | --- | --- |
| **在线状态** | 绿色圆点 + "在线" 表示 Agent 正在运行；灰色表示离线 | 🟢 在线 |
| **节点名称** | 从配置文件读取的 Agent 名称 | 边缘数据本-01-dev |
| **地点** | Agent 所在物理位置 | Hangzhou |
| **环境标识** | 环境标签，DEV/TEST 显示绿色，PROD 显示橙色 | 环境：DEV |
| **版本号** | 当前 Dashboard 版本（编译时注入） | v20260605.165843 |

---

*   **实时进度统计卡片**
    

显示所有作业的全局统计数据：

| 指标 | 说明 | 颜色标识 |
| --- | --- | --- |
| **总作业** | 系统中所有作业总数 | 默认 |
| **切片中** | 正在执行切片处理的作业数 | 蓝色（Primary） |
| **上传中** | 正在上传数据的作业数 | 黄色（Warning） |
| **已完成** | 成功完成的作业数 | 绿色（Success） |
| **失败** | 处理失败的作业数 | 红色（Error） |
| **中断** | 被中断的作业数 | 橙色（Orange） |
| **已切片** | 已切片数据的总大小（压缩后） | 默认 |
| **已上传** | 已上传数据的总大小 | 默认 |

**数据单位**：自动换算为 B / KB / MB / GB / TB。

##### 硬盘卡片信息

每个挂载的移动硬盘显示为一个独立卡片：

![image.png](https://alidocs.oss-cn-zhangjiakou.aliyuncs.com/res/QvjnA3j5oRwm3OXo/img/b9f29bdf-88ee-4755-aba8-9811c6284013.png)

**字段说明**

| 字段 | 说明 |
| --- | --- |
| **挂载路径** | 硬盘在系统中的挂载点，如 `/media/usb0` |
| **状态** | `Online`（在线，绿色）或 `Offline`（离线，灰色） |
| **空间** | 剩余空间 / 总容量，如 `10GB/1024GB` |
| **作业数** | 已完成作业数 / 总作业数，如 `5/8` |
| **批次信息** | 原始数据按车辆+日期分组的统计数据 |
| **时段** | 批次数据的时间范围，格式 `yyyyMMdd hh:mm:ss` |
| **文件统计** | BAG/LOG/VIDEO 文件的数量和大小 |
| **汇总行** | 所有批次的汇总统计（蓝色背景） |

低空间告警

当硬盘剩余空间低于配置阈值时：

*   **警告阈值**（默认 20GB）：系统发送钉钉告警通知
    
*   **临界阈值**（默认 10GB）：暂停接收新作业
    

---

##### 作业列表标签页

*   **过滤栏**
    

位于作业列表顶部，提供两个筛选条件：

| 筛选项 | 选项 | 说明 |
| --- | --- | --- |
| **日期** | 今天 / 昨天 / 近7天 / 全部 | 按数据日期筛选作业 |
| **硬盘** | 全部 / 各挂载路径 | 按移动硬盘筛选作业 |

点击 **刷新** 按钮可手动刷新数据。

*   **作业列表字段**
    

| 列名 | 说明 | 示例 |
| --- | --- | --- |
| **#** | 作业 ID | #123 |
| **车辆** | 车辆编号 | CAR001 |
| **日期** | 数据日期 | 2026-05-30 |
| **状态** | 当前处理状态 | 切片中 / 上传中 / 已完成 / 失败 / 中断 |
| **进度** | 已完成文件数 / 总文件数的百分比 | 75% |
| **耗时** | 处理总耗时 | 2h30m |
| **挂载路径** | 数据来源的移动硬盘 | /media/usb0 |

*   **作业状态说明**
    

| 状态 | 说明 |
| --- | --- |
| **待处理** | 作业已创建，等待处理 |
| **切片中** | 正在执行 ROSBAG 切片 |
| **切片完成** | 切片完成，等待压缩 |
| **压缩中** | 正在压缩切片文件 |
| **压缩完成** | 压缩完成，等待上传 |
| **上传中** | 正在上传到 BOS |
| **部分完成** | 部分文件已上传 |
| **已完成** | 所有文件处理完成 |
| **失败** | 处理过程中发生错误 |
| **中断** | 作业被手动中断 |
| **已取消** | 作业被取消 |

*   **展开详情**
    

点击任意作业行可展开查看切片文件详情：

```plaintext
▼ #123  CAR001  2026-05-30  切片中  75%  2h30m  /media/usb0
  切片文件 (4)
  ─────────────────────────────────
  已切片  scene_001.bag        150MB
  已切片  scene_002.bag        180MB
  切片中  scene_003.bag        120MB
  待处理  scene_004.bag        200MB

```

文件状态颜色标识：

*   **灰色**：待处理
    
*   **蓝色**：已切片 / 压缩完成
    
*   **黄色**：压缩中 / 上传中
    
*   **绿色**：已上传
    

---

##### 事件列表标签页

*   事件列表功能
    

实时显示 Agent 触发的所有通知事件（与钉钉通知同步），每 3 秒自动刷新。

```plaintext
┌─────────────────────────────────────────────────────────────┐
│  | 20260530 14:30:00  [info]  扫描完成：CAR001 2026-05-30    /media/usb0 │
│  | 20260530 14:35:00  [info]  作业开始：#123                  /media/usb0 │
│  | 20260530 15:00:00  [warn]  磁盘空间警告：剩余 18GB         /media/usb0 │
│  | 20260530 15:30:00  [error] 切片失败：#123 IO 错误          /media/usb0 │
└─────────────────────────────────────────────────────────────┘

```

*   **事件级别**
    

| 级别 | 颜色标识 | 背景色 | 说明 |
| --- | --- | --- | --- |
| **info** | 绿色 | 白色 | 普通信息事件（作业开始/完成、扫描完成等） |
| **warn** | 黄色 | 浅黄色 | 警告事件（磁盘空间不足、重试等） |
| **error** | 红色 | 浅红色 | 错误事件（切片失败、上传失败等） |

*   **事件字段说明**
    

| 字段 | 说明 |
| --- | --- |
| **时间** | 事件发生时间，格式 `yyyyMMdd hh:mm:ss` |
| **级别** | 事件级别标签（info/warn/error） |
| **标题** | 事件摘要信息 |
| **挂载路径** | 相关硬盘的挂载路径（如有） |

*   **事件类型**
    

| 事件类型 | 触发条件 |
| --- | --- |
| 扫描完成 | 移动硬盘扫描完成，发现新的原始数据 |
| 作业开始 | 开始处理新的切片作业 |
| 作业完成 | 作业所有文件处理完成 |
| 作业失败 | 切片或上传过程中发生错误 |
| 磁盘警告 | 硬盘剩余空间低于警告阈值 |
| 磁盘临界 | 硬盘剩余空间低于临界阈值 |

#### b.钉钉群机器人感知（边缘端优先，数运同学重点关注）

**每个边缘节点 配1个钉钉群机器人**，所有关键事件通过钉钉群机器人实时推送，可以从通知内容掌握整个系统的运行状态。通知类型如下：

##### agent上下线事件

| 通知类型 | 触发条件 | 示例内容 |
| --- | --- | --- |
| **agent上线** | agent与云端建立连接 | ![image.png](https://alidocs.oss-cn-zhangjiakou.aliyuncs.com/res/QvjnA3j5oRwm3OXo/img/ab565036-43a3-48a4-bba6-dadbedf78edd.png) |
| **agent下线** | agent与云端断开连接<br>(断开连接无法接受云端下发的切片作业) |  |

##### 移动硬盘事件

| 通知类型 | 触发条件 | 示例内容 |
| --- | --- | --- |
| **移动硬盘已插入** | 移动硬盘挂载到系统 | `【事件】移动硬盘 已插入`<br>![image.png](https://alidocs.oss-cn-zhangjiakou.aliyuncs.com/res/QvjnA3j5oRwm3OXo/img/6b1c22b7-f842-42fa-a3d9-c62514f3e114.png) |
| **移动硬盘扫描完成** | 完成原始数据扫描 | `【事件】移动硬盘扫描完成` + 数据详情<br>![image.png](https://alidocs.oss-cn-zhangjiakou.aliyuncs.com/res/QvjnA3j5oRwm3OXo/img/e305d596-696b-433b-abeb-a6a19f25dc9f.png) |
| **移动硬盘已拔出** | 移动硬盘被拔出 | `【事件】移动硬盘 已拔出` + 当前进度<br>![image.png](https://alidocs.oss-cn-zhangjiakou.aliyuncs.com/res/QvjnA3j5oRwm3OXo/img/0904a71b-b08c-4345-918e-213f5e9a6fe8.png) |
| **移动硬盘空间不足** | 磁盘剩余空间低于阈值 | `【事件】移动硬盘 空间不足(严重/警告)` |
| **原始数据目录格式不符合要求** | 移动硬盘扫描时，检测目录格式<br>bag包目录格式不对，需要按按要求 #3 目录要求改造 | ![image.png](https://alidocs.oss-cn-zhangjiakou.aliyuncs.com/res/QvjnA3j5oRwm3OXo/img/327a7e18-1031-4a12-9057-a3c153bb364d.png) |

##### 作业事件（按执行顺序）

| 通知类型 | 触发条件 | 示例内容 |
| --- | --- | --- |
| **作业已接收** | 云端下发作业，边缘端收到 | `【事件】作业已接收`<br>![image.png](https://alidocs.oss-cn-zhangjiakou.aliyuncs.com/res/QvjnA3j5oRwm3OXo/img/829d39d6-346c-4c62-b1aa-9d51c9800887.png) |
| **作业开始处理** | 作业进入调度队列 | `【事件】作业 #1 开始处理`![image.png](https://alidocs.oss-cn-zhangjiakou.aliyuncs.com/res/QvjnA3j5oRwm3OXo/img/0f26e775-273d-46e2-a5e5-c69669234958.png) |
| **切片完成** | ROSBAG 切片执行完毕 | `【事件】作业 #1 切片完成`![image.png](https://alidocs.oss-cn-zhangjiakou.aliyuncs.com/res/QvjnA3j5oRwm3OXo/img/746a6911-deb7-43b7-b5b2-478e2af4354c.png) |
| **上传前数据压缩中** | 开始压缩切片数据 | `【事件】作业 #1 上传前数据压缩中`<br>![image.png](https://alidocs.oss-cn-zhangjiakou.aliyuncs.com/res/QvjnA3j5oRwm3OXo/img/049ff708-6b9b-4480-b6dd-eaa085f4711c.png) |
| **上传前数据压缩完成,准备上传** | 压缩完成，准备上传 BOS | `【事件】作业 #1 上传前数据压缩完成,准备上传`<br>![image.png](https://alidocs.oss-cn-zhangjiakou.aliyuncs.com/res/QvjnA3j5oRwm3OXo/img/0f2f128e-a18f-43a6-b6d1-9238c69b2e6a.png) |
| **开始上传** | 开始向 BOS 上传 | `【事件】作业 #1 开始上传`<br>![image.png](https://alidocs.oss-cn-zhangjiakou.aliyuncs.com/res/QvjnA3j5oRwm3OXo/img/98755587-0226-45dc-b655-f44d58e04ffa.png) |
| **作业完成** | 上传成功，作业全部完成 | `【事件】作业 #1 完成`<br>![image.png](https://alidocs.oss-cn-zhangjiakou.aliyuncs.com/res/QvjnA3j5oRwm3OXo/img/c1f9e0ca-33cc-4c51-8314-710c6eb17daa.png) |
| **作业失败** | 切片或上传过程中出错 | `【事件】作业 #1 失败` + 原因<br>![image.png](https://alidocs.oss-cn-zhangjiakou.aliyuncs.com/res/QvjnA3j5oRwm3OXo/img/40700b8f-053f-4fb9-9aab-f51507c01b90.png) |
| **作业中断** | 服务重启或断电导致中断 | `【事件】作业 #1 中断` + 原因 |

##### 定期作业进度报告

| 通知类型 | 触发条件 | 示例内容 |
| --- | --- | --- |
| **作业进度简报** | 每 10 分钟自动发送 | `【事件】作业进度简报` + 各状态统计<br>![image.png](https://alidocs.oss-cn-zhangjiakou.aliyuncs.com/res/QvjnA3j5oRwm3OXo/img/814a56f5-f03f-4370-ab17-26b79906e987.png) |

##### 通知字段说明

每条通知包含以下信息：

*   **节点**：当前边缘端名称（配置 `agent.name`）
    
*   **地点**：物理位置（配置 `agent.location`，可选）
    
*   **挂载路径**：移动硬盘挂载点
    
*   **车辆/日期**：数据所属车辆和采集日期
    
*   **作业进度**：`完成进度 3/10 切片中 1 切片完成 1 压缩中 0 压缩完成 0 上传中 1 未开始 4 失败 0 中断 0`
    

##### 根据钉钉通知决定拔盘

插入移动硬盘后、拔除前，**建议先查看钉钉群**确认以下状态：

✅ **可以拔盘**：

*   当前挂载路径下所有作业均为"完成"或"失败"状态
    
*   进度简报显示"未开始"和"处理中"的作业数为 0
    
*   收到"移动硬盘已拔出"通知（实际已拔出后）
    

⚠️ **暂缓拔盘**：

*   进度简报中仍有"切片中"、"上传中"的作业
    
*   有作业收到"开始处理"但还未收到"完成"通知
    
*   正有新的作业持续下发
    

> **注意**：强制拔出正在读写的移动硬盘可能导致数据损坏或切片/上传失败。钉钉通知中的进度简报（每 5 分钟）可以帮助您判断当前是否安全。

---

#### c.数据平台作业管理感知

##### 边缘节点管理

![image.png](https://alidocs.oss-cn-zhangjiakou.aliyuncs.com/res/QvjnA3j5oRwm3OXo/img/14182a6a-6424-4de0-9d8d-7a45dfcbe226.png)

##### 切片作业管理

![image.png](https://alidocs.oss-cn-zhangjiakou.aliyuncs.com/res/QvjnA3j5oRwm3OXo/img/b77dd2cd-89d6-4338-ac83-33fc95305638.png)

##### 切片数据上传记录

![image.png](https://alidocs.oss-cn-zhangjiakou.aliyuncs.com/res/QvjnA3j5oRwm3OXo/img/80d9bc99-5ff3-473f-b250-77c83a2817fc.png)

## 6. 故障排查

### 6.1 重点关注钉钉失败事件

以下钉钉通知类型应重点关注：失败通知会自动 $\color{#0089FF}{@刘超}$ ，会及时排

| 通知 | 含义 | 常见原因 |
| --- | --- | --- |
| **作业失败** | `【事件】作业 #N 失败` | 切片工具异常、BOS 上传失败、磁盘空间不足 |
| **作业中断** | `【事件】作业 #N 中断` | 服务重启、断电、移动硬盘意外拔出 |
| **空间不足(严重)** | 磁盘低于临界阈值 | 移动硬盘空间不足 10GB，需清理或换盘 |
| **bag原始数据目录格式不对** | 原始数据目录格式不符合要求 | ![image.png](https://alidocs.oss-cn-zhangjiakou.aliyuncs.com/res/QvjnA3j5oRwm3OXo/img/18119d22-27d9-4908-8ab3-2e796afddb97.png)<br>请按要求整改 |

作业失败通知中会附带具体**原因**，例如：

```plaintext
【事件】作业 #42 失败
【节点】边缘数据本-01
【挂载路径】/media/disk1
【原因】slice execute: rosbag-slice-tool exited with code 1
【作业】完成进度 3/10 ...

```

根据原因定位问题后，可以查看详细日志进一步排查。

### 6.2 日志查看

```bash
# 查看所有日志
sudo journalctl -u data-slice-agent

# 只查看错误日志
sudo journalctl -u data-slice-agent -p err

# 实时跟踪
sudo journalctl -u data-slice-agent -f

# 查看指定时间范围
sudo journalctl -u data-slice-agent --since "2026-05-19 10:00:00" --until "2026-05-19 12:00:00"

# 查找特定作业 ID
sudo journalctl -u data-slice-agent | grep "jobId.*42"

# 查找失败相关的日志
sudo journalctl -u data-slice-agent | grep -i "fail\|error"

```

### 6.3 常见问题QA

#### Q: 我怎么知道移动硬盘里的数据都切完了

建议先查看钉钉群通知：`【事件】作业进度简报` ，作业进度显示：N/N 表示已经完成，如N-1/N表示还在处理中

![image.png](https://alidocs.oss-cn-zhangjiakou.aliyuncs.com/res/QvjnA3j5oRwm3OXo/img/b2379ca3-3da9-4db9-9a2c-66734c1cb13b.png)

#### Q: 服务无法启动

```bash
# 检查配置是否正确
/usr/local/bin/data-slice-agent --version

# 查看详细日志
sudo journalctl -u data-slice-agent -n 50 --no-pager

```

#### Q: 移动硬盘插入后无响应

```bash
# 确认硬盘已挂载
lsblk
df -h

# 检查挂载路径是否在配置的监控前缀中
# config.yaml 中 scanner.mount_path_prefix_list 需包含该路径

# 查看扫描日志
sudo journalctl -u data-slice-agent | grep -i "mount\|disk\|scanner"

```

#### Q: 切片作业一直卡住

*   检查钉钉通知：是否有"切片完成"或"开始上传"通知
    
*   确认 `rosbag-slice-tool` 是否在路径中：`which rosbag-slice-tool`
    
*   检查磁盘剩余空间：`df -h`（空间不足会导致切片失败）
    
*   查看日志中是否有超时或错误信息
    

#### Q: 上传失败

*   检查 BOS 配置（AK/SK/Endpoint/Bucket）是否正确
    
*   确认 `bcecmd` 配置 `~/.go-bcecli/credentials.json` 是否正确
    
*   检查网络连通性：`ping bj.bcebos.com`
    
*   日志中搜索 `upload` 关键词
    

#### Q: 如何重启服务

```bash
# 安全重启（会等待当前作业完成后退出）
sudo systemctl restart data-slice-agent

# 强制重启（立即终止）
sudo systemctl kill data-slice-agent
sudo systemctl start data-slice-agent

```

**待办**

1.  ebag格式支持
    
2.  打点合包（运营场景，司机打点） 2分钟
    
    1.  路测问题缺失？
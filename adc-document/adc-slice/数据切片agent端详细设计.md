# 数据切片agent端详细设计

# 背景

为解决L4路测回传数据过大，人工在边缘PC机手动切片效率低下，平台端协作难等问题，因此设计云端一体数据切片能力

**定位：**

:::
Agent 是数据平台的 边缘执行节点，通过 WebSocket 长连接接入云端平台，负责本地移动硬盘原始数据索引、接受云端下发切片作业、调度切片作业执行以及切片结果数据自动上传BOS, 全链路高度自动化
:::

**目标**：

:::
短期目标：全链路90%自动化，人工通过平台端下发切片作业，自动与pingcode

长期目标：全链路90%自动化
:::

**reference**:[《近地数据管理&切片 + 数据平台标准化建设》](https://alidocs.dingtalk.com/api/doc/transit?dentryUuid=N7dx2rn0Jbmo2QY0fyn4ylmjVMGjLRb3&queryString=utm_medium%3Ddingdoc_doc_plugin_card%26utm_source%3Ddingdoc_doc)[《数据平台标准化建设(V1)-Agent切片详细设计-》](https://alidocs.dingtalk.com/api/doc/transit?dentryUuid=Y1OQX0akWmPXAZxqivnl3wZ78GlDd3mE&queryString=utm_medium%3Ddingdoc_doc_plugin_card%26utm_source%3Ddingdoc_doc)  

[《数据切片——长兴》](https://alidocs.dingtalk.com/i/nodes/ydxXB52LJqBN53nqcMxKz0168qjMp697?cid=3002831142%3A6128200692&utm_source=im&utm_scene=person_space&iframeQuery=utm_medium%3Dim_card%26utm_source%3Dim&utm_medium=im_card&corpId=dingfda81433c13d1afaacaaa37764f94726)

# 核心问题

| **核心问题** | **解决方式** |
| --- | --- |
| 弱网通信不稳定，传输效率低 | （**网络建议**）边缘PC机尽量使用高带宽有线传输 |
| 数据少传、重复传输， | agent本地保存作业状态并具备恢复机制 |
| 作业处理关键链路状态怎么感知 | 关键链路节点增加**钉钉通知机器人，及时感知处理状态**<br>发起方：云端 |

# 整体架构

Agent 采用四层架构：通信层 → 调度层 → 执行层 → 存储层。

[请至钉钉文档查看「白板」](https://alidocs.dingtalk.com/i/nodes/dQPGYqjpJYjzBdA5CZvNYyOG8akx1Z5N?iframeQuery=anchorId%3DX02mogi1fkmrnqzwfkq7le)

#### 模块说明

###### WSClient — WebSocket 连接管理

*   **职责**: 建立/维护 wss 连接，处理断线重连，提供消息收发接口
    

###### HeartbeatManager — 心跳保活

*   **职责**: 每60秒发送 `AGENT_SIGN_IN` 签到消息，兼做心跳保活
    
*   **依赖**: WSClient,
    

###### MessageRouter — 消息路由

*   **职责**: 解析收到的 WebSocket 消息，按 `action` 字段分发到对应 Handler
    
*   **依赖**: WSClient
    
*   **路由表**:
    

| action | msgType | 方向 | Handler |
| --- | --- | --- | --- |
| `AGENT_SIGN_IN` | ACK | 下行 | HeartbeatManager |
| `RAW_DATA_REPORT` | COMMAND | 下行 | RawDataReporter |
| `JOB_DISPATCH` | COMMAND | 下行 | JobManager |
| `JOB_SCENE_RESULT_REPORT` | COMMAND | 下行 | StatusReporter |

###### RawDataScanner — 原始数据扫描

*   **职责**: 扫描指定目录 `{mount_path}/{day}/{carId}/` 下的源数据文件，构建本地索引；通过 inotify 监听增量变化及数据盘热插拔
    
*   **依赖**: StorageManager
    

###### RawDataReporter — 原始数据上报

*   **职责**: 全量/增量上报原始数据索引到云端；响应云端查询指令进行过滤上报
    
*   **依赖**: WSClient, RawDataScanner, StorageManager
    
*   **触发方式**: (1) 启动时全量上报 (2) 每5分钟周期增量上报 (3) 云端 `RAW_DATA_REPORT` 指令触发
    

###### JobManager — 作业管理

*   **职责**: 接收云端下发作业，维护本地作业队列和状态机，调度切片执行与上传，管理并发度
    
*   **依赖**: WSClient, SliceExecutor, UploadManager, StatusReporter, StorageManager
    

###### SliceExecutor — 切片执行

*   **职责**: 调度外部切片命令行工具（如 `rosbag_filter`），管理子进程生命周期，校验输出文件
    
*   **依赖**: StorageManager,
    

###### UploadManager — 上传管理

*   **职责**: 将切片结果文件通过百度云 BOS bcecmd上传工具上传，支持断点续传、并发控制
    
*   **依赖**: StorageManager,
    

###### StatusReporter — 状态上报

*   **职责**: 向云端主动上报或响应查询上报作业场景状态及切片数据列表
    
*   **依赖**: WSClient, StorageManager
    

###### StorageManager — 本地存储

*   **职责**: 封装 SQLite 操作，管理表结构
    
    *   job   分片作业表
        
    *   raw\_data\_file  原始数据文件表
        
    *   slice\_data\_file 切片数据文件表
        

# 原始数据管理设计

### 4.1 目录扫描策略

#### 全量扫描(只扫移动硬盘)

风险：全盘扫描：文件量大本地扫描会很慢

| 触发条件 | 频率 |
| --- | --- |
| Agent 启动时 | 一次 |
| 移动硬盘监听+~~增量监听~~ | 一次 |
| ~~周期定时~~ | 每5分钟 |
| ~~云端查询指令触发~~ | 按需 |

扫描目录结构(期望): `{mount_path}/{carId`\-`{day}`

如：/media/zp/cx006/1183-0415

问题：目前移动硬盘上原始数据目录结构不统一的

解决方案：

*   长期：需要统一 原始数据按`{mount_path}/{carId`\-`{day}/`
    
*   短期：可以通过扫描metadata.yaml得到master和slave两个目录，carId和日期可以通过db3文件名截取
    

```mermaid
/media/tst/01/                #挂载点mount path
├── 0455-0427/                   #车-时间
│   ├── bag/
│   │   └── rosbag2_master_2024_04_24-17_47_51/
│   │      |── rosbag2_master_2024_04_24-17_47_51_0.db3      #1分钟一个包
│   │      |── rosbag2_master_2024_04_24-17_47_51_1.db3   
│   │      |── metadata.yaml   
│   │   └── rosbag2_slave_2024_04_24-17_47_51/
│   │      |── rosbag2_slave_2024_04_24-17_47_51_0.db3       
│   │      |── rosbag2_slave_2024_04_24-17_47_51_1.db3   
│   │      |── metadata.yaml   
│   ├── log/
│   │   └── xxx.log        # 日志
│   └── video/
│       └── xx.mp4      # 视频文件


```

##### 原始数据汇总信息(上报给云端)

用于上报给云端

```json
{
 "diskStatus": "online/offline" //对应移动硬盘插拔
 "diskMountPath": "/dev/mnt/01" //挂载点
 "dataDay": "20260414", //数据采集时间
 "dataPath":"/dev/mnt/01/0455-0427/" //数据路径
 "carId": "VIN23412341231",
 "carIdType": "VIN",
 "reportType": "full", //
  "rawDatas":[
    {
       "dataType":"BAG", //BAG/VIDEO/LOG
       "startTime": "2026-04-14 23:55:22", //采集开始时间
       "endTime": "2026-04-14 23:55:22", //采集结束时间
       "dataSize": 1073741824, //数据大小B
    },
    {
       "dataType":"VIDEO", //BAG/VIDEO/LOG
       "startTime": "2026-04-14 23:55:22", //采集开始时间
       "endTime": "2026-04-14 23:55:22", //采集结束时间
       "dataSize": 1073741824, //数据大小B
    }
  ]
}
```

##### 原始数据目录信息

作用：用于构建bag包目录组  如 master, slave目录组，参考以下命令

```python
python filter_topic.py -c [config路径] -i [bag路径1] [bag路径2] -o [输出路径]

python filter_topic.py -c config_alg.json -i /home/data/rosbag2_master_2024_04_24-17_47_51 /home/data/rosbag2_slave_2024_04_24-17_47_51 -o output/
```

```json
{
  "summary_id": 1 , // 原始数据汇总id
  "carId": "VIN23412341231",
  "dataDay": "20260414", //数据采集时间
  "dataType":"BAG", //BAG/VIDEO/LOG
  "startTime": "2026-04-14 23:55:22", //采集开始时间
  "endTime": "2026-04-14 23:55:22", //采集结束时间
  "dataSize": 1073741824, //数据大小B
  "dataPath":"/media/zp/cx006/1453-0417/bag/E2521_1453_Master_bag_2026_04_17-11_46_59_461" //数据路径
  "device":"master",  //设备标识master/slave
  "dataGroup":"E2521_1453_Master_bag_2026_04_17-11_46_59",  //bag包组标识
}

{
  "summary_id": 1 , // 原始数据汇总id
  "carId": "VIN23412341231",
  "dataDay": "20260414", //数据采集时间
  "dataType":"BAG", //BAG/VIDEO/LOG
  "startTime": "2026-04-14 23:55:22", //采集开始时间
  "endTime": "2026-04-14 23:55:22", //采集结束时间
  "dataSize": 1073741824, //数据大小B
  "dataPath":"/media/zp/cx006/1453-0417/bag/E2521_1453_Slave_bag_2026_04_17-11_46_59_461" //数据路径
  "device":"slave",  //设备标识master/slave
  "dataGroup":"E2521_1453_Master_bag_2026_04_17-11_46_59",  //bag包组标识
}

{
  "summary_id": 1 , // 原始数据汇总id
  "carId": "VIN23412341231",
  "dataDay": "20260414", //数据采集时间
  "dataType":"LOG", //BAG/VIDEO/LOG
  "startTime": "2026-04-14 23:55:22", //采集开始时间
  "endTime": "2026-04-14 23:55:22", //采集结束时间
  "dataSize": 1073741824, //数据大小B
  "dataPath":"/media/zp/cx006/1453-0417/log/master_log" //数据路径
  "device":"master",  //设备标识master/slave
  "dataGroup":"",  //bag包组标识
}

{
  "summary_id": 1 , // 原始数据汇总id
  "carId": "VIN23412341231",
  "dataDay": "20260414", //数据采集时间
  "dataType":"LOG", //BAG/VIDEO/LOG
  "startTime": "2026-04-14 23:55:22", //采集开始时间
  "endTime": "2026-04-14 23:55:22", //采集结束时间
  "dataSize": 1073741824, //数据大小B
  "dataPath":"/media/zp/cx006/1453-0417/log/slave_log" //数据路径
  "device":"slave",  //设备标识master/slave
  "dataGroup":"",  //bag包组标识
}

{
  "summary_id": 1 , // 原始数据汇总id
  "carId": "VIN23412341231",
  "dataDay": "20260414", //数据采集时间
  "dataType":"VIDEO", //BAG/VIDEO/LOG
  "startTime": "2026-04-14 23:55:22", //采集开始时间
  "endTime": "2026-04-14 23:55:22", //采集结束时间
  "dataSize": 1073741824, //数据大小B
  "dataPath":"/media/zp/cx006/1453-0417/video" //数据路径
  "device":"",  //设备标识master/slave
  "dataGroup":"",  //bag包组标识
}

```

**0427待确认问题**： 

*   同一天，同一台车，采集的数据，可能分布在不同的移动硬盘上？  
    
    *   是的，可能在不同的硬盘上(需作业及时下发)
        
*   采集的bag文件名  时间 是什么？
    
    *   数据录制开始时间
        
*   切分数据文件 存在移动硬盘还是本地磁盘？ 
    
    *   移动硬盘
        
*   关键节点状态增加钉钉通知
    
    *   云端加 ()**15日待评估**  $\color{#0089FF}{@李智}$ @陈达)
        
*   磁盘热插拔如何容错恢复
    
    *   \--
        

#### 增量监听

使用 `fsnotify` 库（基于 Linux inotify）监听文件系统事件：

| 事件 | 处理 |
| --- | --- |
| `fsnotify.Create` | 添加到索引，标记 `change_type=add` |
| `fsnotify.Remove` | 从索引标记 `change_type=delete`, `is_deleted=1` |
| `fsnotify.Rename` | 旧路径标记删除，新路径标记新增 |

#### 数据盘热插拔 （须考虑异常情况处理， 状态恢复？）

*   监听 `/dev/sd*` 设备挂载事件（通过轮询 `/proc/mounts` 或 `golang.org/x/sys/unix` 的 netlink）
    
*   新盘挂载时触发全量扫描, 更新本地数据表状态
    

| 移动硬盘状态 | 本地job状态 | 本地切片文件状态 |
| --- | --- | --- |
| 拔除 | 处理中---->  中断 | 切片中，上传中 ----> 中断 |
| 重新插入 | 未开始,中断 --->处理中 | 未开始，中断 ----> 切片中 |

#### 全链路状态跟踪（15日待评估  $\color{#0089FF}{@李智}$  $\color{#0089FF}{@陈达}$ ）

关键链路事件增加钉钉通知

| **监听实体** | **时机** | **钉钉通知内容** |
| --- | --- | --- |
| 移动硬盘 | 移动硬盘拔除 | A节点 移动硬盘{目录}拔除<br>作业运行情况  N个处理中，N个成功， N个失败 |
|  | 移动硬盘插入 | A节点 移动硬盘{目录} 插入 |
| 作业 | 作业中 | A节点 移动硬盘{目录} <br>共N个作业，完成N个，处理中N个，未开始N个， 失败N个，中断N个 |
|  | 作业失败 | A节点 移动硬盘{目录} <br>共N个作业，完成N个，处理中N个，未开始N个， 失败N个，中断N个<br>作业{id}失败   {失败原因} |
|  | 作业中断 | A节点 移动硬盘{目录} <br>共N个作业，完成N个，处理中N个，未开始N个， 失败N个, 中断个<br>作业{id}中断    {中断原因} |
|  | 作业完成 | A节点 移动硬盘{目录} <br>共N个作业，完成N个，处理中N个，未开始N个， 失败N个, 中断个<br>作业{id}完成 |
| 切片 | 切片成功<br>切片失败<br>上传成功<br>上传失败 | 无需要钉钉，记录SLS日志<br>A节点 移动硬盘{目录} <br>作业{id}  切片文件：{slice\_file} 上传成功 |

# 数据库设计

### 5.1 SQLite 表结构

数据库文件路径: `{USER_HOME}/.data-slice-agent.db`

![image](https://alidocs.oss-cn-zhangjiakou.aliyuncs.com/a/pWAl4OZPEix48DGE/089370a680f0471689a0bb71f47819810706.png)

#### job 作业表

```sql
CREATE TABLE IF NOT EXISTS job (
			id              INTEGER PRIMARY KEY AUTOINCREMENT,
			job_id          INTEGER NOT NULL UNIQUE,
			req_job_id      TEXT,
			job_name        TEXT,
			job_type        INTEGER NOT NULL,
			scene_type      INTEGER NOT NULL,
			status          INTEGER NOT NULL DEFAULT 0,
			scene_status    INTEGER NOT NULL DEFAULT 0,
			job_start_time  TEXT,
			job_end_time    TEXT,
			location_type   TEXT,
			location_edge   TEXT,
			location        TEXT,
			param           TEXT,
			raw_data_day    TEXT,
			raw_data_car_id TEXT,
			raw_data_car_type TEXT,
			raw_start_time  TEXT,
			raw_end_time    TEXT,
			raw_data_pattern TEXT,
			retry_count     INTEGER NOT NULL DEFAULT 0,
			error_message   TEXT,
			created_at      TEXT NOT NULL DEFAULT (datetime('now')),
			updated_at      TEXT NOT NULL DEFAULT (datetime('now'))
		)
```

#### raw\_data\_summary 原始数据汇总表

```sql
CREATE TABLE IF NOT EXISTS raw_data_summary (
    id                INTEGER PRIMARY KEY AUTOINCREMENT,
    car_id            TEXT NOT NULL,                   -- 车标识 VIN
    car_id_type       TEXT NOT NULL DEFAULT 'VIN',     -- VIN/V_MODEL_NAME
    data_day          TEXT NOT NULL,                   -- 所在日 20260414
    disk_mount_path   TEXT NOT NULL,                   -- 磁盘挂载路径
    data_path         TEXT NOT NULL,                   -- 数据所在位置
    is_deleted        INTEGER NOT NULL DEFAULT 0,      -- 0:正常 1:已删除
    disk_status       TEXT NULL,                       -- 对应移动硬盘插拔 online/offline
    last_reported_at  TEXT,                            -- 最后上报时间
    created_at        TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at        TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(car_id, data_day, data_path)
);


```

#### raw\_data\_dir 原始数据目录表

```sql
CREATE TABLE IF NOT EXISTS raw_data_dir (
    id                INTEGER PRIMARY KEY AUTOINCREMENT,
    summary_id        INTEGER,                         -- 原始数据汇总id
    car_id            TEXT NOT NULL,                   -- 车标识 VIN
    data_day          TEXT NOT NULL,                   -- 所在日 20260414
    data_path         TEXT NOT NULL,                   -- 数据所在位置
    start_time        TEXT,                            -- 采集开始时间
    end_time          TEXT,                            -- 采集结束时间
    data_size         INTEGER,                         -- 文件大小(bytes)
    data_type         TEXT,                            -- BAG/EBAG/MCAP/VIDEO/LOG
    device            TEXT,                            -- 设备标识master/slave
    data_group        TEXT,                            -- bag包组标识
    is_deleted        INTEGER NOT NULL DEFAULT 0,      -- 0:正常 1:已删除
    created_at        TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at        TEXT NOT NULL DEFAULT (datetime('now'))
);


```

#### slice\_data\_file 切片数据文件表

```sql
CREATE TABLE IF NOT EXISTS slice_data_file (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    job_id          INTEGER NOT NULL,                 -- 关联作业ID
    scene_req_id    TEXT,                             -- 数据段需求ID (eventId/ruleId)
    data_start_time TEXT,                             -- 数据起始时间
    data_end_time   TEXT,                             -- 数据结束时间
    data_name       TEXT NOT NULL,                    -- 文件名
    data_path       TEXT NOT NULL,                   -- 文件路径
    data_ext        TEXT,                             -- 文件扩展名
    data_md5        TEXT,                             -- 文件MD5
    data_size       INTEGER,                          -- 文件大小(bytes)
    data_type       TEXT,                             -- BAG/VIDEO/LOG/VOICE
    status          INTEGER NOT NULL DEFAULT 0,       -- 0:初始 1:切片完成 2:上传中 4:上传完成
    data_object_key        TEXT,                      -- BOS URL bos:/111/1.db3
    is_deleted        INTEGER NOT NULL DEFAULT 0,      -- 0:正常 1:已删除
    created_at      TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at      TEXT NOT NULL DEFAULT (datetime('now')),
);

```

bos 3套环境 bucket +aksk  @陈达

### 5.2 数据清理策略

| 清理对象 | 条件 | 周期 |
| --- | --- | --- |
| 已完成作业 (jobs) | `status IN (2,3,99)` 且超过30天 | 每24小时 |
| 切片数据文件 | 关联 job 被清理时级联删除 | 随 jobs 清理 |
| 已删除原始数据文件 | `is_deleted=1` 且超过7天 | 每24小时 |
| 本地切片文件 | 关联 job 上传完成超过7天 | 每24小时（可配） |

磁盘空间监控:

*   每小时检查数据盘剩余空间
    
*   低于阈值（默认10GB）时记录 WARNING 日志
    
*   低于临界值（默认2GB）时暂停接收新作业，上报告警
    

# 通信设计

### 6.1 WebSocket 连接管理

#### 连接建立流程

```mermaid
sequenceDiagram
    participant Agent
    participant Gateway as WSS Gateway

    Agent->>Gateway: WebSocket Handshake<br/>Header: X-Auth-Token=<token>
    alt 鉴权成功
        Gateway-->>Agent: 101 Switching Protocols
        Agent->>Agent: 标记 connected=True
        Agent->>Gateway: AGENT_SIGN_IN (首次签到)
    else 鉴权失败
        Gateway-->>Agent: 403 Forbidden
        Agent->>Agent: 等待重试间隔后重连
    end

```

#### 断线重连策略

采用 **指数退避 + 随机抖动** 策略，避免雪崩重连：

| 参数 | 默认值 | 说明 |
| --- | --- | --- |
| `base_delay` | 1s | 初始重连间隔 |
| `max_delay` | 60s | 最大重连间隔 |
| `multiplier` | 2 | 退避倍数 |
| `jitter` | 0.5 | 抖动系数 (0~1) |
| `max_retries` | ∞ | 最大重试次数（无限重试） |

```plaintext
实际等待时间 = min(base_delay * multiplier^attempt, max_delay) * (1 + random(-jitter, jitter))

```

重连成功后：重置退避计数器，立即发送签到，恢复心跳定时器，触发未完成作业的状态上报。

#### 消息帧格式

所有消息均遵循云端公共参数结构：

```json
{
  "msgType": "COMMAND | ACK | REPORT",
  "action": "AGENT_SIGN_IN | RAW_DATA_REPORT | JOB_DISPATCH | JOB_SCENE_RESULT_REPORT",
  "timestamp": 1713590000,
  "requestId": "uuid-123456",
  "payload": { }
}

```

*   **上行消息** (Agent → 云端): `msgType` = `REPORT` 或 `ACK`
    
*   **下行消息** (云端 → Agent): `msgType` = `COMMAND` 或 `ACK`
    
*   `requestId` 用于请求-响应匹配，Agent 回复时须携带原 `requestId`
    

### 6.2 消息协议实现

#### 6.2.1 AGENT\_SIGN\_IN — 注册/心跳

| 项目 | 说明 |
| --- | --- |
| **触发条件** | (1) 连接建立后立即发送 (2) 每60秒周期发送 |
| **方向** | 上行 |
| **msgType** | REPORT |

**上行 payload:**

```json
{
  "agentID": "mac_address_xxxx",
  "agentName": "边缘数据本-01"
}

```

**下行 ACK payload (可忽略):**

```json
{
  "status": "success",
  "code": "00000",
  "message": "",
  "track": "",
  "time": ""
}

```

**Agent 处理逻辑:**

1.  读取 agentID(MAC地址) 和 agentName
    
2.  构造签到消息并通过 WSClient 发送
    
3.  下行 ACK 仅做日志记录，不影响业务流程
    
4.  若发送失败，标记连接异常触发重连
    

#### 6.2.2 RAW\_DATA\_REPORT — 原始数据上报

| 项目 | 说明 |
| --- | --- |
| **触发条件** | (1) 云端下发查询指令 (2) Agent主动全量/增量上报(启动+5min周期) |
| **方向** | 双向 |

**下行 COMMAND payload (云端查询触发):**

```json
{
  "dataDay": "20260415",
  "carId": "VIN23412341231"
}

```

**上行 REPORT payload:**

```json
{
 "diskStatus": "online/offline" //对应移动硬盘插拔
 "diskMountPath": "/dev/mnt/01" //挂载点
 "dataDay": "20260414", //数据采集时间
 "dataPath":"/dev/mnt/01/0455-0427/" //数据路径
 "carId": "VIN23412341231",
 "carIdType": "VIN",
 "reportType": "full", //
  "rawDatas":[
    {
       "dataType":"BAG", //BAG/VIDEO/LOG
       "startTime": "2026-04-14 23:55:22", //采集开始时间
       "endTime": "2026-04-14 23:55:22", //采集结束时间
       "dataSize": 1073741824, //数据大小B
    },
    {
       "dataType":"VIDEO", //BAG/VIDEO/LOG
       "startTime": "2026-04-14 23:55:22", //采集开始时间
       "endTime": "2026-04-14 23:55:22", //采集结束时间
       "dataSize": 1073741824, //数据大小B
    }
  ]
}
```

```json
{
  "msgType": "REPORT",
  "action": "RAW_DATA_REPORT",
  "timestamp": 1779181444,
  "requestId": "f0cc371f-238c-41a3-9cb6-cfad4fa1562b",
  "payload": {
    "diskStatus": "online",
    "diskMountPath": "/Volumes/My Passport",
    "dataDay": "20260429",
    "dataPath": "/Volumes/My Passport/deepway/raw-data/E2520_0038-0429",
    "carId": "E2520_0038",
    "carIdType": "NAME",
    "reportType": "full",
    "rawDatas": [
      {
        "dataType": "BAG",
        "device": "Master,Slave",
        "dataGroup": "E2520_0038_bag_2026_04_29-10_43",
        "startTime": "2026-04-29 10:43:49",
        "endTime": "2026-04-29 10:48:49",
        "dataSize": 36393366567
      },
      {
        "dataType": "LOG",
        "device": "master,slave",
        "dataGroup": "",
        "startTime": "2026-04-29 10:43:49",
        "endTime": "2026-04-29 10:48:49",
        "dataSize": 24406
      },
      {
        "dataType": "VIDEO",
        "device": "",
        "dataGroup": "",
        "startTime": "2026-04-29 10:43:49",
        "endTime": "2026-04-29 10:48:49",
        "dataSize": 44531255
      }
    ]
  }
}
```

**Agent 处理逻辑:**

1.  **查询触发**: 收到下行指令 → 按 `dataDay`/`carId` 过滤本地索引 → 构造上行消息上报
    
2.  **主动上报**: 启动时全量扫描上报(`reportType=full`)；~~运行期每5分钟增量上报(~~`~~reportType=incr~~`~~)~~
    
3.  ~~检测到文件删除时，在上报中标记~~ `~~delete=true~~`
    
4.  检测移动硬盘拔除， 修改状态 online/offline
    

#### 6.2.3 JOB\_DISPATCH — 作业下发

| 项目 | 说明 |
| --- | --- |
| **触发条件** | 云端主动推送作业 |
| **方向** | 下行 COMMAND + 上行 ACK |

**下行 COMMAND payload:**

```json
{
  "jobId": 121,
  "jobName": "xxxx任务问题时间切片",
  "jobtype": 70,
  "sceneType": 1,
  "status": 0,
  "jobStartTime": "2026-04-15 10:00:00",
  "jobEndTime": "2026-04-15 12:00:00",
  "locationType": "Edge",
  "locationEdge": "agentID:clientId",
  "location": "/20260415/VIN23412341231",
  "filter_topic_mode" :"algo/png/nn",
  "param": {
    "events": [
      {
        "eventId": 1112,
        "eventsStartTime": "2026-04-15 10:30:00",
        "eventsEndTime": "2026-04-15 10:35:00"
      }
    ]
  }
}

```

**上行 ACK payload:**

```json
{
  "status": "success",
  "code": "00000",
  "message": "",
  "data": {
    "jobId": 121
  }
}

```

**Agent 处理逻辑:**

1.  收到作业 → 检查本地是否已存在该 jobId（幂等防重）
    
2.  若已存在且已完成：直接返回 ACK + 已有结果
    
3.  若已存在且进行中：返回 ACK（不重复调度）
    
4.  若不存在：持久化到 SQLite → 返回 ACK → 加入作业队列等待调度
    
5.  作业队列按 FIFO 调度，受并发度限制（默认最大2个并行作业）
    

**异常处理:**

*   参数校验失败：返回 `code: "10001"`, `message: "Invalid job params"`
    
*   数据目录不存在：返回 `code: "10002"`, `message: "Data location not found"`
    

#### 6.2.4 JOB\_SCENE\_RESULT\_REPORT — 作业结果上报

| 项目 | 说明 |
| --- | --- |
| **触发条件** | (1) 切片/上传完成后主动上报 (2) 云端查询触发 |
| **方向** | 双向 |

**下行 COMMAND payload (云端查询):**

```json
{
  "jobId": 12,
  "sceneStatus": 0
}

```

**上行 REPORT payload:**

```json
{
  "jobId": 121,
  "sceneStatus": 4,
  "sceneDatas": [
    {
      "sceneReqId": "1112",
      "sceneName": "event_slice_1112",
      "dataStartTime": "2026-04-15 10:30:00",
      "dataEndTime": "2026-04-15 10:35:00",
      "dataName": "slice_1112.bag",
      "dataExt": ".bag",
      "dataMd5": "xyz789abc",
      "dataSize": 52428800,
      "dataType": "BAG"
    }
  ]
}

```
```json
{
  "msgType": "REPORT",
  "action": "JOB_SCENE_RESULT_REPORT",
  "timestamp": 1778830693,
  "requestId": "1c9342e1-eb9a-48ac-bfe2-cd1133810158",
  "payload": {
    "jobId": 17,
    "sceneStatus": 5,
    "sceneDatas": [
      {
        "sceneReqId": "evt-001",
        "sceneName": "",
        "dataStartTime": "2026-04-29 10:43:49",
        "dataEndTime": "2026-04-29 10:44:49",
        "dataName": "alg_E2520_0038_bag_2026_04_29-10_43_49_592_20260429104349_20260429104449",
        "dataExt": "",
        "dataMd5": "0c5619304b3174523b5b424315a3388c",
        "dataSize": 131072,
        "dataType": "BAG",
        "dataObjectKey": "bos:/autodrive-data-loop-online01/autodrive/tiaoshi/sc-lc-test/20260429/"
      },
      {
        "sceneReqId": "evt-002",
        "sceneName": "",
        "dataStartTime": "2026-04-29 10:47:49",
        "dataEndTime": "2026-04-29 10:48:49",
        "dataName": "alg_E2520_0038_bag_2026_04_29-10_43_49_592_20260429104749_20260429104849",
        "dataExt": "",
        "dataMd5": "62ea178dffeed7bc87d413804ed6cef3",
        "dataSize": 131072,
        "dataType": "BAG",
        "dataObjectKey": "bos:/autodrive-data-loop-online01/autodrive/tiaoshi/sc-lc-test/20260429/"
      }
    ]
  }
}
```

**Agent 处理逻辑:**

1.  **主动上报时机**: 切片完成(sceneStatus=1) → 上传开始(2) → 部分完成(3) → 全部完成(4) / 失败(5)
    
2.  **查询响应**: 收到查询 → 从本地读取作业状态和场景数据列表 → 上报当前状态
    
3.  每次状态变更均持久化到 SQLite 后再上报，确保断线恢复后能准确上报
    

### 6.3 交互时序图

#### 6.3.1 Agent 启动 → 连接 → 签到 → 心跳保活

```mermaid
sequenceDiagram
    participant Agent
    participant WS as 云端 WSS
    participant DB as SQLite

    Agent->>Agent: 加载 YAML 配置
    Agent->>DB: 初始化数据库表
    Agent->>WS: WebSocket Connect (X-Auth-Token)
    WS-->>Agent: 连接成功

    Agent->>WS: REPORT AGENT_SIGN_IN {agentID, agentName}
    WS-->>Agent: ACK (可忽略)

    loop 每60秒
        Agent->>WS: REPORT AGENT_SIGN_IN {agentID, agentName}
    end

    Agent->>Agent: 触发源数据全量扫描
    Agent->>Agent: 触发未完成作业恢复

```

#### 6.3.2 原始数据全量扫描上报

```mermaid
sequenceDiagram
    participant Scanner as RawDataScanner
    participant DB as SQLite
    participant Reporter as RawDataReporter
    participant WS as 云端

    Scanner->>Scanner: 遍历 /{day}/{carId}/ 目录
    Scanner->>Scanner: 解析文件元信息(名称/大小/MD5/类型)
    Scanner->>DB: 写入 raw_data_file 表

    Reporter->>DB: 读取全量索引(按 day 分组)
    loop 每个 day/carId 组合
        Reporter->>WS: REPORT RAW_DATA_REPORT<br/>reportType=full
    end

    Note over Scanner: 启动 inotify 增量监听
    loop 每5分钟
        Scanner->>Scanner: 获取增量变化
        Scanner->>DB: 更新 raw_data_file
        Reporter->>WS: REPORT RAW_DATA_REPORT<br/>reportType=incr
    end

```

#### 6.3.3 作业下发 → 切片 → 上传 → 结果上报

```mermaid
sequenceDiagram
    participant WS as 云端
    participant JM as JobManager
    participant DB as SQLite
    participant SE as SliceExecutor
    participant UM as UploadManager
    participant SR as StatusReporter

    WS->>JM: COMMAND JOB_DISPATCH
    JM->>DB: 持久化作业 status=1
    JM->>WS: ACK {jobId}

    JM->>SE: 调度切片
    SE->>SE: subprocess 执行 rosbag filter
    SE->>SE: 校验输出文件
    SE->>DB: 更新 sceneStatus=1, 写入 slice_data_file

    SR->>WS: REPORT JOB_SCENE_RESULT_REPORT<br/>sceneStatus=1, sceneDatas[...]

    JM->>UM: 调度上传
    UM->>UM: BOS 分片上传
    UM->>DB: 更新 upload_progress

    SR->>WS: REPORT sceneStatus=2 (上传中)

    alt 部分文件上传完成
        SR->>WS: REPORT sceneStatus=3, sceneDatas[已完成部分]
    end

    UM->>DB: 全部上传完成, sceneStatus=4
    SR->>WS: REPORT sceneStatus=4, sceneDatas[全部]
    JM->>DB: 更新 job status=2(成功)

```

#### 6.3.4 断线重连 → 作业恢复

```mermaid
sequenceDiagram
    participant Agent
    participant WS as 云端 WSS
    participant DB as SQLite

    Note over Agent,WS: 网络中断
    Agent->>Agent: 检测到连接断开

    loop 指数退避重连
        Agent->>WS: WebSocket Connect
        WS-->>Agent: 连接失败
        Agent->>Agent: wait(delay * 2^n + jitter)
    end

    Agent->>WS: WebSocket Connect
    WS-->>Agent: 连接成功

    Agent->>WS: REPORT AGENT_SIGN_IN
    Agent->>DB: 查询 status=1(处理中) 的作业

    loop 每个未完成作业
        alt sceneStatus < 1 (未切片)
            Agent->>Agent: 重新调度切片
        else sceneStatus=1 (待上传)
            Agent->>Agent: 触发上传
        else sceneStatus=2,3 (上传中/部分完成)
            Agent->>Agent: 断点续传
        end
        Agent->>WS: REPORT 当前 sceneStatus
    end

```

#### 6.3.5 云端查询作业状态 → Agent 响应

```mermaid
sequenceDiagram
    participant WS as 云端
    participant SR as StatusReporter
    participant DB as SQLite

    WS->>SR: COMMAND JOB_SCENE_RESULT_REPORT<br/>{jobId: 12, sceneStatus: 0}
    SR->>DB: 查询 job 和 slice_data_file
    alt 作业存在
        SR->>WS: REPORT {jobId, sceneStatus, sceneDatas[...]}
    else 作业不存在
        SR->>WS: ACK {code: "10003", message: "Job not found"}
    end

```

# 作业管理设计

### 7.1 作业状态机

#### 作业状态 (status)

```mermaid
stateDiagram-v2
    [*] --> PENDING: 收到 JOB_DISPATCH
    PENDING --> PROCESSING: 开始调度切片
    PROCESSING --> SUCCESS: sceneStatus=4 全部完成
    PROCESSING --> FAILED: 切片失败/上传全部失败
    PROCESSING --> PROCESSING: 断线恢复后继续

    PENDING --> CANCELLED: 收到取消指令(status=99)
    PROCESSING --> CANCELLED: 收到取消指令(status=99)

    FAILED --> PROCESSING: 重试

    SUCCESS --> [*]
    CANCELLED --> [*]
    FAILED --> [*]

```

| status 值 | 含义 | 说明 |
| --- | --- | --- |
| 0 | 待处理 (PENDING) | 已接收持久化，等待调度 |
| 1 | 处理中 (PROCESSING) | 正在切片或上传 |
| 2 | 成功 (SUCCESS) | 全部场景数据上传完成 |
| 3 | 失败 (FAILED) | 切片或上传失败且超过重试次数 |
| 99 | 取消 (CANCELLED) | 云端取消 |

#### 场景状态 (sceneStatus)

```mermaid
stateDiagram-v2
    [*] --> WAIT_SLICE: 作业接收 sceneStatus=0
    WAIT_SLICE --> SLICED: 切片完成 sceneStatus=1
    SLICED --> UPLOADING: 触发上传 sceneStatus=2
    UPLOADING --> PARTIAL_DONE: 部分上传完成 sceneStatus=3
    PARTIAL_DONE --> ALL_DONE: 全部上传完成 sceneStatus=4
    UPLOADING --> ALL_DONE: 全部上传完成 sceneStatus=4

    WAIT_SLICE --> SCENE_FAILED: 切片失败 sceneStatus=5
    UPLOADING --> SCENE_FAILED: 上传全部失败 sceneStatus=5
    PARTIAL_DONE --> ALL_DONE: 剩余上传完成

    ALL_DONE --> [*]
    SCENE_FAILED --> [*]

```

### 7.2 作业池设计

#### 作业持久化

所有作业在入队前必须先写入 SQLite `jobs` 表，确保断电不丢失。

#### 断电/重启恢复机制

1.  Agent 启动时调用 `JobManager.recover_jobs()`
    
2.  从 SQLite 查询 `status IN (0, 1)` 的未完成作业
    
3.  按 sceneStatus 判断恢复起点：
    
    *   `sceneStatus=0`: 重新调度切片
        
    *   `sceneStatus=1`: 跳过切片，直接调度上传
        
4.  恢复后立即向云端上报当前状态
    

#### 过期作业清理

*   定时任务每24小时执行一次
    
*   清理条件: `status IN (2, 3, 99)` 且 `updated_at < NOW - retention_days`
    
*   默认保留天数: 30天
    
*   清理内容: jobs 记录 + scene\_data\_index 记录 + 本地切片文件(可配)
    

### 7.3 切片执行

#### 子进程管理

使用 `os/exec` 包调度外部切片工具：

```go
ctx, cancel := context.WithTimeout(parentCtx, time.Duration(timeout)*time.Second)
defer cancel()

cmd := exec.CommandContext(ctx, "rosbag_filter", inputBag,
    outputBag,
    fmt.Sprintf("--start=%s", startTime),
    fmt.Sprintf("--end=%s", endTime),
)
cmd.Stdout = &stdoutBuf
cmd.Stderr = &stderrBuf
err := cmd.Run()

```

#### 输出文件校验

切片完成后执行以下校验：

1.  输出文件是否存在
    
2.  文件大小 > 0
    
3.  计算 MD5 摘要（用于上报和去重）
    
4.  记录文件元信息到 `slice_data_file`
    

#### 失败重试策略

| 参数 | 默认值 |
| --- | --- |
| 最大重试次数 | 3 |
| 重试间隔 | 30s |
| 可重试错误 | 进程超时、非零退出码 |
| 不可重试错误 | 输入文件不存在、参数错误 |

# 开发计划

*   开发：1周   5月9日前完成
    
*   联调：2周   5月9日到 5月15日
    
*   整体上线：5月15日
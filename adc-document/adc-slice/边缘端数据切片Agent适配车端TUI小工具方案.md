# 边缘端数据切片Agent适配车端TUI小工具方案

## 1. 背景与问题定义

### 1.1 业务现状

*   **自动化切片原链路**：路测平台创建测试任务问题（同步创建pingcode问题） →→ 下发切片作业 →→ 边缘端 Agent 执行切片 →→ 数据上云→→ 下载地址同步到pingcode问题
    
*   **新增链路**：车端测试人员使用 TUI 小工具 →→ 一键直连 Pingcode API 提交 Bug。
    

### 1.2 核心痛点

车端 TUI 工具极大提升了测试人员提交 Bug 的体验，但**绕过了路测平台**，导致路测平台无法感知这些新增的 Bug，进而无法生成测试问题和下发切片作业。最终导致**数据自动切片能力无法使用**。

![image.png](https://alidocs.oss-cn-zhangjiakou.aliyuncs.com/res/4EZlweZMv6XVLqxA/img/ed5cd438-fdf8-493f-a046-cde16f50da10.png)

### 1.3 设计目标

在**不改变 TUI 工具核心交互、不增加额外运维组件（不独立部署中间件）** 的前提下，以最小化改动恢复自动切片 Agent 的运转。

---

## 2. 总体架构设计

### 2.1 设计原则

1.  最小改动：不作大改，由路测平台承接 Pingcode 事件适配。
    
2.  恢复切片：让 TUI 提交的 Bug 能够自动触发边缘端 Agent 切片。
    
3.  数据闭环：切片数据上传 BOS 后，自动将下载地址回写至 Pingcode 原问题中。
    

### 2.2 系统架构图

以下红色部分(箭头，框)为新增链路

![image](https://alidocs.oss-cn-zhangjiakou.aliyuncs.com/a/pk2a9Dno8imlq2P4/ea44e1ef66c948ba8e53913f057628290706.png)

### 2.3 核心数据流说明

1.  TUI 提交：TUI 调用 Pingcode API 创建 Bug，强制携带 `source:tui` 标签及基础上下文（车辆、时间、日志路径）。
    
2.  事件推送：Pingcode 触发 Webhook（仅配置 `Issue Created`），将新 Bug 推送到路测平台。
    
3.  作业下发：路测平台解析 Webhook，内部补录“测试问题”，并向边缘端 Agent 下发切片作业。
    
4.  数据上传：边缘端 Agent 执行切片，并将切片后的数据直传至云端 BOS 对象存储。
    
5.  状态同步：BOS/数据平台将上传完成的元数据（包含 BOS 下载地址）同步给路测平台。
    
6.  闭环回写：路测平台调用 Pingcode API，将 BOS 数据下载地址回写到原 Pingcode Bug 中。
    

---

## 3. 详细设计（路测平台改造）

路测平台无需新增独立服务，只需在现有网关层或 API 层新增一个 **Webhook 接收 Controller** 及配套的**事件处理策略**。

### 3.1 防死循环与隔离机制 (核心难点)

由于路测平台**不再主动创建** Pingcode Bug，彻底消除了“创建死循环”的风险。但为了防止路测平台**回写更新** Bug 时触发 `Issue Updated` Webhook 导致无效处理，需做以下设计：

*   Webhook 事件过滤：在 Pingcode 后台配置 Webhook 时，仅勾选 `Issue Created`（问题创建）事件，绝不勾选 `Issue Updated`。
    
*   标签隔离：路测平台 Webhook 网关仅处理带有 `source:tui` 标签的事件，忽略其他来源（如网页端手动创建）的干扰。
    

**解决方案：基于 Tag 的双向隔离**

| 来源 | 动作 | 必须携带的 Pingcode Tag | 路测平台 Webhook 处理策略 |
| --- | --- | --- | --- |
| **车端 TUI** | 创建 Bug | `source:tui` |  |
| **路测平台** | 同步 Bug | `source:platform` |  |

### 3.2 幂等性设计

Webhook 机制在网络抖动时可能会重复推送。路测平台需保证同一个 Pingcode Bug 只会创建一个测试问题。

*   **数据库层**：在路测平台的 `test_issue` (测试问题表) 中，为 `pingcode_bug_id` 字段增加**唯一索引 (Unique Key)**。
    
*   **缓存层 (可选)**：使用 Redis 的 `SETNX` 进行前置拦截，降低数据库压力。
    
    *   Key: `lock:webhook:pingcode:{bug_id}`
        
    *   TTL: 24 小时
        
*   轮询pingcode(source:tui)的问题兜底
    

### 3.3 路测平台 Webhook 接收端伪代码

```python
from fastapi import FastAPI, Request, HTTPException, Header

app = FastAPI()

# 内部服务依赖
from internal_services import TestIssueService, SliceJobService, PingcodeClient

@app.post("/api/v1/webhook/pingcode")
async def handle_pingcode_webhook(request: Request, x_pingcode_signature: str = Header(None)):
    payload = await request.json()
    
    # 1. 签名校验 (确保请求来自 Pingcode)
    if not verify_signature(payload, x_pingcode_signature):
        raise HTTPException(status_code=401, detail="Invalid Signature")
        
    issue = payload.get("issue", {})
    bug_id = issue.get("id")
    tags = issue.get("tags", [])
    
    # 2. 标签过滤：只处理 TUI 提交的 Bug
    if "source:tui" not in tags:
        return {"code": 0, "msg": "Ignored non-tui source"}

    # 3. 幂等性校验 (Redis 防重)
    if not RedisClient.set_nx(f"webhook:processed:{bug_id}", "1", expire=86400):
        return {"code": 0, "msg": "Already processed"}

    try:
        # 4. 数据转换与内部补录
        custom_fields = issue.get("custom_fields", {})
        test_issue_dto = {
            "title": issue.get("title"),
            "vehicle_id": custom_fields.get("vehicle_id"),
            "log_path": custom_fields.get("log_path"),
            "time_range": custom_fields.get("timestamp_range"),
            "pingcode_bug_id": bug_id,  # 关键：绑定原 Bug ID，用于后续回写
            "source": "TUI"
        }
        
        # 调用路测平台内部逻辑创建测试问题
        new_issue = TestIssueService.create(test_issue_dto)
        
        # 触发切片作业下发给边缘端 Agent
        SliceJobService.dispatch(new_issue.id)
        
        return {"code": 0, "msg": "Success", "issue_id": new_issue.id}
        
    except Exception as e:
        RedisClient.delete(f"webhook:processed:{bug_id}") # 异常释放锁
        raise HTTPException(status_code=500, detail=str(e))


# ==========================================================
# 新增：接收数据平台/BOS 上传完成回调，并回写 Pingcode
# ==========================================================
@app.post("/api/v1/callback/data-upload-complete")
async def handle_data_upload_complete(request: Request):
    payload = await request.json()
    issue_id = payload.get("issue_id")
    bos_url = payload.get("bos_url")
    
    # 1. 查询内部测试问题，获取关联的 Pingcode Bug ID
    test_issue = TestIssueService.get_by_id(issue_id)
    if not test_issue or not test_issue.pingcode_bug_id:
        return {"code": 0, "msg": "No linked pingcode bug"}
        
    # 2. 调用 Pingcode API 更新原问题，追加数据下载地址
    update_payload = {
        "custom_fields": {
            "slice_data_url": bos_url  # 将 BOS 地址写入自定义字段
        },
        # 或者追加到描述中：
        # "description_append": f"\n\n---\n**Data URL**: [Download]({bos_url})"
    }
    
    PingcodeClient.update_issue(test_issue.pingcode_bug_id, update_payload)
    
    return {"code": 0, "msg": "Pingcode updated successfully"}
```
---

## 4. 车端 TUI 微调方案

TUI 工具的改动必须控制在**极小范围**，不影响现有 UI 交互和提交速度。

### 4.1 改动点

仅在 TUI 调用 Pingcode API 创建 Issue 的 Payload 中，追加 `tags` 字段和必要的 `custom_fields`。

### 4.2 代码改动示例 (Python)

```python
def submit_bug_via_tui(bug_info):
    payload = {
        "project_id": PINGCODE_PROJECT_ID,
        "title": bug_info['title'],
        "description": bug_info['desc'],
        "issue_type": "bug",
        # ================= 新增部分 =================
        "tags": ["source:tui"],  # 核心：打上TUI来源标签
        "custom_fields": {
            "vehicle_id": bug_info.get('vin'),
            "log_path": bug_info.get('bag_path'),
            "timestamp_range": bug_info.get('time_range')
        }
        # ============================================
    }
    # ... 发送请求 ...
```
---

## 5. 实施与发布计划

### 5.1 实施步骤

| **阶段** | **任务项** | **责任方** | **验收标准** |
| --- | --- | --- | --- |
| **Phase 1** | 路测平台数据库增加 `pingcode_bug_id` 字段及唯一索引 | 路测平台研发 | 索引创建成功，表结构更新 |
| **Phase 2** | 路测平台开发 Webhook 接收接口及 BOS URL 回写逻辑 | 路测平台研发 | 接口联调通过，Pingcode 回写成功 |
| **Phase 3** | TUI 工具增加 `source:tui` 标签及自定义字段 | 车端工具研发 | TUI 提交 Bug 后，Pingcode 可见对应标签 |
| **Phase 4** | Pingcode 后台配置 Webhook（仅勾选 Issue Created） | 运维/配置管理 | Pingcode 测试推送返回 200 OK |
| **Phase 5** | 数据平台/BOS 上传完成回调对接路测平台 | 数据平台研发 | 上传完成后路测平台能收到 BOS URL |

### 5.2 灰度与回滚策略

*   **灰度发布**：
    
    1.  先在 Pingcode 的**测试项目**中配置 Webhook，验证路测平台接收与切片下发全链路。
        
    2.  在**生产项目**配置 Webhook，但路测平台侧通过配置中心（如 Nacos/Apollo）设置 `webhook.enable = false`。
        
    3.  逐步开启 `webhook.enable = true`，观察日志与切片 Agent 负载。
        
*   **回滚方案**：
    
    *   **一键熔断**：路测平台配置中心关闭 Webhook 处理开关，接口直接返回 200 但不做业务处理。
        
    *   **TUI 无感**：TUI 工具无需回滚，即使路测平台不处理，TUI 依然能正常向 Pingcode 提交 Bug。
        

---

## 6. 风险评估与应对

| **风险项** | **风险等级** | **影响描述** | **应对措施** |
| --- | --- | --- | --- |
| **Pingcode 不支持 Webhook** | 无 | 无法实时接收事件推送 | **降级方案**：路测平台启动定时任务（Cron），每 5 分钟轮询 Pingcode OpenAPI，查询带有 `source:tui` 标签的新增 Bug。 |
| **BOS 上传失败导致无 URL 回写** | 中 | 切片完成但数据未上云，Pingcode 无下载地址 | 路测平台增加**超时告警机制**，若下发切片后 N 小时未收到上传完成回调，触发告警并标记该问题为“数据上传异常”。 |
| **Webhook 推送风暴** | 低 | 短时间内 TUI 提交大量 Bug，冲垮路测平台网关 | 路测平台 Webhook 接口接入限流组件（如 Sentinel），超限请求放入 MQ 削峰填谷。 |
| **Pingcode API 限流/封禁** | 低 | 回写 BOS URL 时调用过频被 Pingcode 拦截 | 路测平台对 Pingcode API 调用增加本地缓存与批量合并机制，控制 QPS 在 Pingcode 允许范围内。 |

## 7. 开发计划

| 事项 | 工时(人日) |  |
| --- | --- | --- |
| TUI小工具   $\color{#0089FF}{@刘超}$ <br>1.提交pingcode时，增加标识source=tui | 0.5 | 找 $\color{#0089FF}{@朱策策}$ |
| pingcode webhook配置   $\color{#0089FF}{@刘超}$ | 0.5 |  |
| 路测平台改造  $\color{#0089FF}{@郑海洋}$ <br>1.提供同步创建测试问题webhook api，<br>2.创建测试问题保证幂等  <br>3.回写切片地址到pingcode bug | 2 |  |
| 整体联调  @all | 2 |  |
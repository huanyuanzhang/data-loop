# trigger数据上云规范

# 1. trigger数据存储目录

reference**:**[《数据闭环bos数据存储规范》](https://alidocs.dingtalk.com/api/doc/transit?dentryUuid=o14dA3GK8gbGnZjxsKw4E6y6J9ekBD76&queryString=utm_medium%3Ddingdoc_doc_plugin_card%26utm_source%3Ddingdoc_doc)

| **数据大类** | **数据分类** | **bucket** | **数据目录** | **备注** |
| --- | --- | --- | --- | --- |
| 原始数据 | **原始采集数据** | adc-data-raw-test<br>adc-data-raw-prod | raw\_data/collect/{项目}/{日期}/{车id}/<br>> raw\_data/collect/l4/20260602/E2520\_0038/ | 项目分l2,l4 |
|  | **切片数据** |  | raw\_data/slice/{项目}/{日期}/{车id}/<br>> raw\_data/collect/l4/20260602/E2520\_0038/ |  |
|  | **打点数据** |  | raw\_data/point/{项目}/{日期}/{车id}/<br>> raw\_data/collect/l4/20260602/E2520\_0038/ |  |
| 量产车回传数据 | **trigger数据** | adc-data-back-test<br>adc-data-back-prod | back\_data/trigger\_data/l4/{日期}/{车id}/{eventId}/<br>> _back\_data/trigger\_data/l4/20260602/E2520\_0038/eventId/_ |  |

bcecmd  get

bos browser

# 2.trigger数据上云方案

## 2.1 一期（630 简化版）

目标：trigger数据先上云

*   **车端**：trigger引擎: trigger数据压缩成zip调用bos sdk （**ak,sk写死**）上传到bos back\_data/trigger\_data/{车id}/{日期}/{triggerId}/目录下
    
*   **云端**：云端平台暂不参与
    
*   **使用方式**：到bos指定目录获取数据
    

```mermaid
sequenceDiagram
    participant Vehicle as 车端 Trigger 引擎
    participant OSS as 对象存储（指定目录）
    participant MQTT as MQTT Broker
    participant Cloud as 云端（数据入湖服务）

    Vehicle->>OSS: 1. 上传trigger zip数据到指定目录
    OSS-->>Vehicle: 2. 上传成功确认
  
  

```

对车端trigger引擎要求：把相关元数据写到manifest.json文件中， 方便后续云端解析

## 2.2 二期

目标：trigger数据安全上云+ 数据平台可查看

*   **车端**：trigger引擎: trigger数据压缩成zip调用bos sdk通过**stsToken**上传到bos back\_data/trigger\_data/{车id}/{日期}/{triggerId}/目录下，**发送上传完成mqtt消息到云端平台**
    
*   **云端**：
    
    *   **数据平台：提供trigger上传stsToken API**
        
    *   **数据入湖服务记录上传完成状态，trigger数据入湖建立元数据**
        
    *   **数据平台：提供trigger数据查看列表**
        
*   **使用方式**：通过数据平台 trigger管理网页访问
    

```mermaid
sequenceDiagram
    participant Vehicle as 车端 Trigger 引擎
    participant OSS as 对象存储（指定目录）
    participant MQTT as MQTT Broker
    participant Cloud as 云端数据入湖服务

    Vehicle->>Cloud: 1. 请求上传凭证（携带设备身份认证）
    Cloud-->>Vehicle: 2. 返回 STS Token (临时 AK/SK + Token + 有效期)
    Vehicle->>OSS: 3. 使用 STS Token 上传数据到指定目录
    OSS-->>Vehicle: 4. 上传成功确认
    Vehicle->>MQTT: 5. 发布上传完成消息 (topic: upload/complete)
    MQTT->>Cloud: 6. 转发消息给云端元数据服务
    Cloud->>Cloud: 7. 记录元数据状态（并可选验证对象存储中的文件）
```
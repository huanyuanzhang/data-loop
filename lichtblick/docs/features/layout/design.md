# Layout 存储架构 — 产品思考

> 技术实现见 [README.md](./README.md)

## 为什么这样设计

### working/baseline 双版本模型

类似 Git 的 staging 概念：用户随时编辑 working 副本，只有显式"保存"才推进 baseline。这让"放弃修改"（revert）成为一个零成本操作，且远程同步始终基于 baseline，不会把未完成的编辑同步出去。

### 本地三层抽象

每层只做一件事：NamespacedLayoutStorage 隔离不同用户/workspace 的数据，WriteThroughCache 让读操作走内存不走 IndexedDB，IdbLayoutStorage 只管持久化。三层解耦让单元测试可以替换任意一层。

### 为什么 AppConfiguration 不远程同步

面板的 key-value 配置（如调试开关、显示偏好）高度个人化，不同设备之间未必希望一致。远程同步 Layout 结构（哪些面板、如何排列）是协作场景的需求，而面板内部的参数配置属于个人工作流。

## 局限与改进方向

- **冲突处理粗糙**：当前以远端为准，用户修改会被静默覆盖进 baseline（working 副本保留），没有 diff UI 让用户手动合并
- **无法离线新建共享布局**：共享布局的 `externalId` 依赖服务端首次 save 返回，离线时无法创建
- **AppConfiguration 无远程同步**：跨设备切换时面板参数需要手动重配
- **Desktop 端 Mutex 非真正跨进程**：多窗口并发写 settings.json 理论上存在竞争（目前 Electron 单窗口场景未触发）

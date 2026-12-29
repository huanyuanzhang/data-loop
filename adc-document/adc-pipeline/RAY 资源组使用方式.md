# RAY 资源组使用方式

# Deepway Ray 集群使用教程

面向公司内部 Ray 集群（Dashboard：[https://ray-ui.deepway-inc.com/](https://ray-ui.deepway-inc.com/)）的快速上手说明。本文以 **Job Submission**（推荐）为主，兼顾 Dashboard 监控与常见踩坑。

---

## 1. 集群概览（实况）

| 项 | 值 |
| --- | --- |
| Dashboard | https://ray-ui.deepway-inc.com/ |
| Ray 版本 | **2.55.1** |
| Python 版本 | **3.10.12** |
| 节点 | Head ×1（`headgroup`）+ Worker ×19（`ray-worker-group`） |
| 资源（存活节点合计） | CPU **160** / 内存约 **320 GiB** / Object Store 约 **93 GiB** |
| GPU | 当前 **无**（资源表中无 `GPU`） |
| 典型用法 | `pipeline-platform` 通过 Job Submission + `working_dir` 跑分片任务 |

> 节点数与资源会随扩缩容变化，以 Dashboard → **Overview / Cluster** 为准。

---

## 2. Dashboard 怎么用

打开 [https://ray-ui.deepway-inc.com/](https://ray-ui.deepway-inc.com/)，常用页面：

| 页面 | 用途 |
| --- | --- |
| **Overview** | 集群健康、资源总量/占用 |
| **Jobs** | 查看提交的 Job 状态、日志入口 |
| **Nodes** | 各节点 CPU/内存、Alive/Dead |
| **Actors / Tasks** | 排查卡死、调度失败 |
| **Logs** | 按 Job / Worker 拉 stdout、stderr |

建议习惯：

1.  提交 Job 前先看 Overview：是否有足够空闲 CPU。
    
2.  Job 失败时进 Jobs → 对应 `raysubmit_xxx` → 看 Driver/Worker 日志。
    
3.  Nodes 里出现大量 `DEAD` 且带 `SIGTERM`，多为正常缩容，不一定是故障。
    

---

## 3. 环境准备（本机客户端）

客户端只需能访问 Dashboard；**不必**与集群同网段装完整 Ray 服务端。

```bash
# 建议与集群版本对齐（或接近）
pip install -U "ray[default]==2.55.1"

# 指定 Job 提交地址（Dashboard URL 即可）
export RAY_ADDRESS="https://ray-ui.deepway-inc.com"

```

版本说明：

*   集群当前为 **Ray 2.55.1 / Python 3.10**。
    
*   本仓库 GPU 镜像 `Dockerfile.onnx-ray-gpu` 默认 `RAY_VERSION=2.44.1`，若要把该镜像作为 Job 运行环境，请把镜像内 Ray **升到与集群一致**，并保证 Python 主版本为 **3.10**，否则 `runtime_env` / 序列化容易踩坑。
    

---

## 4. 推荐方式：提交 Job（Job Submission）

### 4.1 最小示例（CLI）

在任意有 `ray` CLI 的机器上：

```bash
export RAY_ADDRESS="https://ray-ui.deepway-inc.com"

# 提交：在集群上执行一条命令
ray job submit --address "$RAY_ADDRESS" -- python3 -c 'print("hello from ray")'

# 列出最近 Job
ray job list --address "$RAY_ADDRESS"

# 查状态 / 日志（把 ID 换成返回的 raysubmit_xxx）
ray job status --address "$RAY_ADDRESS" raysubmit_xxxxxxxx
ray job logs  --address "$RAY_ADDRESS" raysubmit_xxxxxxxx

# 停止
ray job stop --address "$RAY_ADDRESS" raysubmit_xxxxxxxx

```

### 4.2 带工作目录（上传代码包）

集群上的业务 Job 普遍使用 `runtime_env.working_dir`：把本地目录打成 zip 上传到集群再跑入口命令。

```bash
export RAY_ADDRESS="https://ray-ui.deepway-inc.com"

# 假设当前目录是你的任务代码根目录（含 entry.py）
ray job submit \
  --address "$RAY_ADDRESS" \
  --working-dir . \
  -- python3 entry.py --arg1 value

```

等价 Python API：

```python
from ray.job_submission import JobSubmissionClient

client = JobSubmissionClient("https://ray-ui.deepway-inc.com")

job_id = client.submit_job(
    entrypoint="python3 entry.py --arg1 value",
    runtime_env={
        "working_dir": ".",  # 本地路径，会打包上传
        "env_vars": {
            "BOS_ENDPOINT": "https://bj.bcebos.com",
            # 密钥请用本机环境变量注入，不要写进仓库
            "BOS_ACCESS_KEY_ID": "...",
            "BOS_SECRET_ACCESS_KEY": "...",
        },
    },
    metadata={
        "owner": "your.name",
        "purpose": "onnx-replay",
    },
)
print(job_id)
print(client.get_job_status(job_id))
print(client.get_job_logs(job_id))

```

### 4.3 REST API（无 CLI 时）

```bash
# 提交
curl -sS -X POST "https://ray-ui.deepway-inc.com/api/jobs/" \
  -H "Content-Type: application/json" \
  -d '{"entrypoint":"python3 -c \"print(42)\""}'

# 查询（替换 submission_id）
curl -sS "https://ray-ui.deepway-inc.com/api/jobs/raysubmit\_xxx"

# 停止
curl -sS -X POST "https://ray-ui.deepway-inc.com/api/jobs/raysubmit\_xxx/stop"

```

成功提交会返回类似：

```json
{"job_id": "raysubmit_...", "submission_id": "raysubmit_..."}

```
---

## 5. 另一种方式：Driver 直连集群（少用）

```python
import ray

# 仅在你能访问 Ray Client / GCS 地址时使用；多数同事应优先用 Job Submission
ray.init(address="auto")  # 或公司内网提供的 ray:// / IP:port

```

对公司 Dashboard 暴露场景，**优先 Job Submission**：隔离更好、可查日志、不占用本机当 Driver 长连接。

---

## 6. 资源申请与并行

在任务代码里声明资源（集群当前主要是 CPU）：

```python
import ray

ray.init()  # Job 内通常已连上集群，可省略或用默认

@ray.remote(num_cpus=1)
def work(item):
    return item * 2

refs = [work.remote(i) for i in range(100)]
print(ray.get(refs))

```

Actor 示例：

```python
@ray.remote(num_cpus=2, memory=2 * 1024**3)
class Worker:
    def run(self, x):
        return x

actors = [Worker.remote() for _ in range(8)]
print(ray.get([a.run.remote(i) for i, a in enumerate(actors)]))

```

注意：

*   单 Worker 节点约 **8 CPU / 16 GiB** 量级；单任务不要申请超过单节点上限。
    
*   当前集群 **没有 GPU**；需要 GPU 推理请用本机 / 专用 GPU 机，或等集群挂上 GPU 节点后再 `num_gpus=1`。
    

---

## 7. 与本仓库（onnx-job）的关系

本仓库提供带 Ray 的 ONNX GPU 镜像，便于**将来**把回灌任务提交到集群：

```bash
# 构建（默认 Ray 2.44.1，上集群前建议改成 2.55.1）
./auto_onnx/docker/build_onnx_ray_gpu.sh

# 本地 GPU smoke（不提交集群）
./auto_onnx/docker/build_and_smoke_ray_gpu.sh

```

上集群时的推荐形态：

1.  把入口脚本（如 `scripts/run_onnx_only.py` / `run_bag_replay.py`）和依赖放进 `working_dir`，或做成镜像后在 `runtime_env` 里指定容器（若集群已开启 container runtime）。
    
2.  大数据走 **BOS**，不要塞进 `working_dir` zip。
    
3.  在 Dashboard Jobs 页跟踪 `raysubmit_xxx`。
    

当前集群 Job 形态（从现网任务可见）大致是：

```text
entrypoint: 下载 context → pipeline_sdk 跑 component → 写出 result
runtime_env: working_dir + env_vars（含 BOS 相关）
metadata: pipelineInstanceId / taskInstanceId / shardIndex ...

```

自定义任务可照此模式：小代码包 + 远端拉数 + 结果回写对象存储。

---

## 8. 常见问题

| 现象 | 处理 |
| --- | --- |
| `ray job` 连不上 | 确认能打开 Dashboard；地址用 `https://ray-ui.deepway-inc.com\`（不要加多余 path） |
| Job 一直 PENDING | Overview 看 CPU 是否打满；降低 `num_cpus` 或错峰 |
| ImportError / 缺包 | 用 `runtime_env.pip` 装依赖，或把依赖打进镜像/`working_dir` |
| Python 版本不匹配 | 客户端/镜像用 **3.10**，与集群一致 |
| Ray 版本差太大 | 客户端尽量用 **2.55.x**；镜像内 Ray 同步升级 |
| 日志里有密钥 | **禁止**把 AK/SK 写进仓库或文档；用本机环境变量或密钥服务注入 |
| 误提交测试 Job | `ray job stop` 或 Dashboard / REST `.../stop` |

---

## 9. 最小检查清单

提交正式任务前：

*   [ ] Dashboard 能打开，Overview 有空闲 CPU
    
*   [ ] 
    
*   [ ] 入口命令在干净环境可跑通（缺依赖已进 
    
*   [ ] 大数据路径指向 BOS/共享存储，而非本地绝对路径
    
*   [ ] 未把密钥提交进 git / 
    
*   [ ] 记下 
    

---

## 10. 参考

*   Dashboard：https://ray-ui.deepway-inc.com/
    
*   官方文档：[Ray Job Submission](https://docs.ray.io/en/latest/cluster/running-applications/job-submission/index.html)
    
*   本仓库镜像：`auto_onnx/docker/Dockerfile.onnx-ray-gpu`
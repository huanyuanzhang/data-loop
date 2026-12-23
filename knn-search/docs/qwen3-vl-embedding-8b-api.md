# Qwen3-VL-Embedding-8B 推理接口

在线服务名 `qwen3-vl-embedding-8b`。模型为 Qwen3-VL-Embedding-8B，默认输出 4096 维、L2 归一化的向量。三个接口都是 `POST`，请求体和响应体都是 JSON。

服务根地址：

```text
http://nlb-menvwinygx8x156gke.cn-wulanchabu.nlb.aliyuncsslb.com:8000/qwen3-vl-embedding-8b
```

| 接口 | 地址 | 图片来源 |
| --- | --- | --- |
| base64 图片 | `POST /embed/base64` | 纯 base64，或 `data:image/...;base64,...` |
| 网络图片 | `POST /embed/url` | `http://` 或 `https://` |
| 集群本地图片 | `POST /embed` | 集群上的文件路径，例如 CPFS |

base64 和网络图片会先落到这台机器的临时目录，向量写回调用方之后删除这次请求的临时文件。请求失败时同样删除。`/embed` 直接读调用方给出的路径，不会删除原图。

空闲大约 5 分钟后服务会让出显卡。下次请求会重新拉起模型，首包可能要等模型加载完成。

## 请求体

单张图片直接传 `image`：

```json
{
  "image": "<图片>",
  "text": "可选，和图片一起编码",
  "instruction": "Represent this image for retrieval.",
  "normalize": true,
  "dimension": 4096
}
```

多张图片放在 `inputs` 里。一次请求返回的向量顺序和 `inputs` 一致。

```json
{
  "inputs": [
    {"image": "<第一张>", "instruction": "Represent this image for retrieval."},
    {"image": "<第二张>", "text": "可选文本"}
  ],
  "normalize": true
}
```

| 字段 | 必填 | 说明 |
| --- | --- | --- |
| `image` | 图片请求必填 | 含义由接口决定，见下面三节 |
| `inputs` | 与顶层 `image` 二选一 | 非空数组，每项是一个对象 |
| `text` | 否 | 与图片一起送进模型 |
| `instruction` | 否 | 任务说明。检索场景建议写明用途 |
| `normalize` | 否 | 默认 `true`，对向量做 L2 归一化 |
| `dimension` | 否 | 截断到该维度后再归一化。取值 64 到模型输出宽度，默认不截断，为 4096 |
| `fps`、`max_frames`、`video` | 否 | 只在 `/embed` 生效 |

限制：

- 请求体最大 32MB。
- 单张图片解码或下载后最大 24MB。
- 网络图片下载超时 60 秒。

## base64 图片

```http
POST /qwen3-vl-embedding-8b/embed/base64
Content-Type: application/json
```

```json
{
  "image": "/9j/4AAQSkZJRgABAQAAAQABAAD...",
  "instruction": "Represent this image for retrieval.",
  "normalize": true
}
```

`image` 也可以带前缀：

```text
data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD...
```

支持 JPEG、PNG、GIF、WEBP。`http://`、`https://`、`oss://`、`file://` 和以 `/` 开头的路径会被拒绝，网络图片请走 `/embed/url`。

## 网络图片

```http
POST /qwen3-vl-embedding-8b/embed/url
Content-Type: application/json
```

```json
{
  "image": "https://example.com/frame.jpg",
  "instruction": "Represent this image for retrieval.",
  "normalize": true
}
```

只接受 `http://` 和 `https://`。跳转到其它协议会失败。服务会把图片下载到临时文件，返回结果后删除。

## 集群本地图片

```http
POST /qwen3-vl-embedding-8b/embed
Content-Type: application/json
```

```json
{
  "image": "/mnt/cpfs/bucket/training.od/autolabel_data/autolabel_rawdata_temp/E2507_2809_20260717_20260717093448583_20260717093518583_rawdata/front_wide_camera/1784252088648304674.jpg",
  "instruction": "Represent this front wide camera frame for retrieval.",
  "normalize": true
}
```

路径必须是推理进程所在机器能读到的路径。这个接口不会删除该文件。

## 响应

成功时 HTTP 200：

```json
{
  "embeddings": [[0.037109375, 0.0035858154]],
  "dimension": 4096
}
```

`embeddings` 的每一项对应一张输入图，长度等于 `dimension`。上面的向量只写出了前两个数，实际默认有 4096 个数。`normalize` 为 `true` 时向量已做 L2 归一化，适合用内积做余弦检索。

## 错误

响应体为 `{"error": "..."}`。模型尚未加载时，`detail` 里会带加载错误。

| HTTP | 含义 |
| --- | --- |
| 400 | JSON 不合法、图片无法解码、地址不是 http(s)、维度越界，或模型前向失败 |
| 404 | 路径不是上面三个接口 |
| 413 | 请求体超过 32MB |
| 503 | 模型还在加载或加载失败 |

`dimension` 必须在 64 和当前向量宽度之间。

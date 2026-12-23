#!/usr/bin/env python3
"""挖掘刷写管线的单一事实来源（Single Source of Truth）。

把原先散落在 4 个脚本里各自维护的契约收口到同一处：
1. 常量与检索引导语（与后端 DefaultSelectDbBootstrap / SearchApplicationService 严格一致）
2. Clip 编号解析（统一兼容 60 字符标准编号与 66 字符 _label 后缀）
3. BOS 全内存读取（不落本地 parquet/图片临时文件）与 SelectDB 连接/完整 SQL 转义
4. 进程互斥锁（fcntl.flock，杜绝 DUPLICATE KEY 表被并发双写）
5. 向量编码统一走 batch=1 + 并发信号量（与在线查询侧 100% 同口径）
6. VLM 结构化输出（vLLM json_schema 强约束 + 统一兜底解析 + 语义清洗白名单 + 落库门禁）
"""

from __future__ import annotations

import base64
import contextlib
import fcntl
import io
import json
import math
import os
import re
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Iterator

import pyarrow.parquet as pq
import pymysql
import requests
from baidubce.auth.bce_credentials import BceCredentials
from baidubce.bce_client_configuration import BceClientConfiguration
from baidubce.services.bos.bos_client import BosClient
from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parents[1]
load_dotenv(ROOT / ".env")

# ==================== 1. 全局契约常量 ====================

CST = timezone(timedelta(hours=8))
BUCKET = "adc-data-process-prod"
CAMERA_DIR = "front_wide_camera"
CAMERA_VIEW = "front_wide"
INTERVAL_NS = 2_000_000_000
DIM = 1024
EMBEDDING_VER = "qwen3-vl-emb-8b-1024d"

FRAME_TABLE = "dwd_mining_clip_frame_di"
CLIP_TABLE = "dwd_mining_clip_di"

NLB_BASE = os.environ.get(
    "MINING_MODEL_NLB",
    "http://nlb-menvwinygx8x156gke.cn-wulanchabu.nlb.aliyuncsslb.com:8000",
).rstrip("/")

CHAT_URL = f"{NLB_BASE}/qwen4-35b-a3b/v1/chat/completions"
CHAT_MODEL = "Qwen4-35B-A3B"

EMBED_BASE_URL = os.environ.get("EMBED_BASE", f"{NLB_BASE}/qwen3-vl-embedding-8b").rstrip("/")
IMAGE_EMBED_URL = f"{EMBED_BASE_URL}/embed/base64"
TEXT_EMBED_URL = f"{EMBED_BASE_URL}/embed"
EMBED_HEALTH_URL = f"{EMBED_BASE_URL}/health"

# 引导语单一事实来源（与后端注册值逐字一致）：
# - 帧图向量：Represent this front wide camera frame for retrieval.
# - 帧文向量：与后端查询侧 defaultTextInstruction 保持对称（实测两侧一致才有区分度）
# - 片段文向量：与后端 SearchApplicationService.searchClips 查询引导语成对
IMAGE_EMBED_INSTRUCTION = "Represent this front wide camera frame for retrieval."
FRAME_TEXT_INSTRUCTION = "Retrieve front wide driving camera frames matching this scene description."
CLIP_TEXT_INSTRUCTION = "Represent this driving clip behavior description for retrieval."

CAPTION_INFLIGHT = max(1, int(os.environ.get("CAPTION_INFLIGHT", "8")))
EMBED_INFLIGHT = max(1, int(os.environ.get("EMBED_INFLIGHT", "16")))
_caption_slots = threading.BoundedSemaphore(CAPTION_INFLIGHT)
_embed_slots = threading.BoundedSemaphore(EMBED_INFLIGHT)
_index_lock = threading.Lock()

CREDENTIALS = Path("/Users/deepway_1/backup/clipkit/clipkit/demo/bos-credentials.toml")
DEFAULT_LOCK_FILE = Path("/tmp/knn_mining_write.lock")

# 统一兼容标准 60 字符编号与带 _label 后缀的 66 字符编号
CLIP_NAME = re.compile(r"^clip_(.+)_(\d{8})_(\d{17})_(\d{17})(?:_label)?$")

SCENE_KEYS = ("weather", "lighting", "road_type", "ego_behavior")

# ==================== 2. VLM json_schema 强约束 ====================

FRAME_RESPONSE_FORMAT = {
    "type": "json_schema",
    "json_schema": {
        "name": "frame_caption",
        "strict": True,
        "schema": {
            "type": "object",
            "properties": {
                "caption_zh": {"type": "string"},
                "tags": {"type": "array", "items": {"type": "string"}},
            },
            "required": ["caption_zh", "tags"],
            "additionalProperties": False,
        },
    },
}

CLIP_RESPONSE_FORMAT = {
    "type": "json_schema",
    "json_schema": {
        "name": "clip_behavior",
        "strict": True,
        "schema": {
            "type": "object",
            "properties": {
                "caption_zh": {"type": "string"},
                "tags": {"type": "array", "items": {"type": "string"}},
                "scene": {
                    "type": "object",
                    "properties": {
                        "weather": {"type": "string"},
                        "lighting": {"type": "string"},
                        "road_type": {"type": "string"},
                        "ego_behavior": {"type": "string"},
                    },
                    "required": list(SCENE_KEYS),
                    "additionalProperties": False,
                },
            },
            "required": ["caption_zh", "tags", "scene"],
            "additionalProperties": False,
        },
    },
}

# ==================== 3. 坏行检测 SQL（无盲区） ====================

# 正常中文描述绝不应出现英文双引号、花括号、方括号或 JSON 键名
BAD_FRAME_CAPTION_SQL = (
    "caption_zh = '' "
    "OR caption_zh LIKE '%%无施工%%' OR caption_zh LIKE '%%无异常%%' "
    "OR caption_zh LIKE '%%无行人%%' OR caption_zh LIKE '%%未发现%%' "
    "OR caption_zh LIKE '%%caption_zh%%' OR caption_zh LIKE '%%{%%' "
    "OR caption_zh LIKE '%%}%%' OR caption_zh LIKE '%%[%%' "
    "OR caption_zh LIKE '%%]%%' OR caption_zh LIKE '%%\"%%' "
    'OR caption_zh LIKE \'%%"tags"%%\' OR caption_zh LIKE \'%%"scene"%%\''
)

EMPTY_CLIP_SCENE_SQL = "CAST(scene AS STRING) IN ('{}', '')"

# ==================== 4. 进程互斥锁 ====================


@contextlib.contextmanager
def acquire_write_lock(lock_path: Path = DEFAULT_LOCK_FILE, *, enabled: bool = True) -> Iterator[None]:
    """写库互斥锁，防止两个刷写/重刷进程同时写 DUPLICATE KEY 表产生重复帧。"""
    if not enabled:
        yield
        return
    lock_path.parent.mkdir(parents=True, exist_ok=True)
    handle = lock_path.open("a+", encoding="utf-8")
    try:
        try:
            fcntl.flock(handle.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError as exc:
            handle.seek(0)
            holder = handle.read().strip() or "unknown"
            raise RuntimeError(f"另一个刷写任务正在运行（锁文件 {lock_path}，持有者：{holder}），禁止并发双写") from exc
        handle.seek(0)
        handle.truncate()
        handle.write(f"pid={os.getpid()} started={datetime.now(CST):%Y-%m-%d %H:%M:%S}\n")
        handle.flush()
        yield
    finally:
        try:
            fcntl.flock(handle.fileno(), fcntl.LOCK_UN)
        finally:
            handle.close()


# ==================== 5. Clip 解析 & BOS 全内存读取 ====================


def parse_clip(clip_id: str) -> tuple[str, datetime, datetime]:
    match = CLIP_NAME.match(clip_id)
    if not match:
        raise ValueError(f"无法解析 clip 名称: {clip_id}")
    vehicle, _date, start, end = match.groups()

    def parse_ts(text: str) -> datetime:
        return datetime.strptime(text[:14], "%Y%m%d%H%M%S").replace(
            microsecond=int(text[14:]) * 1000,
            tzinfo=CST,
        )

    return vehicle, parse_ts(start), parse_ts(end)


def load_bos_env() -> None:
    if os.environ.get("BOS_ACCESS_KEY_ID") and os.environ.get("BOS_SECRET_ACCESS_KEY"):
        return
    vals: dict[str, str] = {}
    for line in CREDENTIALS.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if "=" not in line or line.startswith("#"):
            continue
        key, value = line.split("=", 1)
        key = key.strip()
        if key in ("access_key_id", "secret_access_key"):
            vals[key] = value.strip().strip('"').strip("'")
    os.environ["BOS_ACCESS_KEY_ID"] = vals["access_key_id"]
    os.environ["BOS_SECRET_ACCESS_KEY"] = vals["secret_access_key"]


def bos_client() -> BosClient:
    load_bos_env()
    return BosClient(
        BceClientConfiguration(
            credentials=BceCredentials(
                os.environ["BOS_ACCESS_KEY_ID"],
                os.environ["BOS_SECRET_ACCESS_KEY"],
            ),
            endpoint="bj.bcebos.com",
        )
    )


def parse_frame_uri(uri: str) -> tuple[str, str, str]:
    body = uri[len("bos://") :]
    bucket, rest = body.split("/", 1)
    tar_key, entry = rest.split("#", 1)
    frame_id = entry.rsplit("/", 1)[-1].rsplit(".", 1)[0]
    return bucket, tar_key, frame_id


def index_map(client: BosClient, cache: dict, tar_key: str) -> dict[str, tuple[int, int]]:
    """纯内存读取 index.parquet，不落本地临时文件。"""
    prefix = tar_key.rsplit("/", 1)[0] + "/"
    with _index_lock:
        cached = cache.get(prefix)
        if cached is not None:
            return cached
    resp = client.get_object(BUCKET, prefix + "index.parquet")
    table = pq.read_table(
        io.BytesIO(resp.data.read()),
        columns=["frame_id", "payload_offset", "payload_length"],
    ).to_pandas()
    mapping: dict[str, tuple[int, int]] = {}
    for row in table.itertuples(index=False):
        try:
            offset = float(row.payload_offset)
            length = float(row.payload_length)
        except (TypeError, ValueError):
            continue
        if not math.isfinite(offset) or not math.isfinite(length):
            continue
        mapping[str(row.frame_id)] = (int(offset), int(length))
    with _index_lock:
        cache[prefix] = mapping
    return mapping


def read_jpeg(client: BosClient, cache: dict, uri: str) -> bytes:
    _bucket, tar_key, frame_id = parse_frame_uri(uri)
    located = index_map(client, cache, tar_key).get(frame_id)
    if located is None:
        raise RuntimeError(f"{frame_id} missing from index.parquet")
    offset, length = located
    resp = client.get_object(BUCKET, tar_key, range=(offset, offset + length - 1))
    blob = resp.data.read()
    if blob[:2] != b"\xff\xd8":
        raise RuntimeError(f"{frame_id} is not a JPEG")
    return blob


# ==================== 6. SelectDB 连接与完整 SQL 转义 ====================


def connect(read_timeout: int = 180):
    last_error = None
    for attempt in range(5):
        try:
            return pymysql.connect(
                host=os.environ["SELECTDB_HOST"],
                port=int(os.environ.get("SELECTDB_PORT", "9030")),
                user=os.environ["SELECTDB_USER"],
                password=os.environ["SELECTDB_PASSWORD"],
                database=os.environ.get("SELECTDB_DATABASE", "test"),
                charset="utf8mb4",
                connect_timeout=60,
                read_timeout=read_timeout,
                autocommit=True,
            )
        except pymysql.err.OperationalError as exc:
            last_error = exc
            time.sleep(min(30, 2**attempt))
    raise last_error


def reconnect(conn, cur, read_timeout: int = 180):
    try:
        cur.close()
    except Exception:
        pass
    try:
        conn.close()
    except Exception:
        pass
    conn = connect(read_timeout=read_timeout)
    return conn, conn.cursor()


def run_sql(conn, cur, fn):
    """单次 SelectDB 调用遇到断连时自动重连重试。"""
    last_error = None
    for attempt in range(4):
        try:
            return conn, cur, fn(cur)
        except (pymysql.err.OperationalError, pymysql.err.InterfaceError) as exc:
            last_error = exc
            print(f"selectdb reconnect attempt={attempt + 1}: {exc}", flush=True)
            time.sleep(min(20, 2**attempt))
            conn, cur = reconnect(conn, cur)
    raise last_error


def sql_quote(value: str) -> str:
    """完整转义反斜杠与单引号，供所有入库/重刷脚本共用。"""
    return "'" + str(value).replace("\\", "\\\\").replace("'", "''") + "'"


def sql_bool(value) -> str:
    return "true" if value in (True, 1, "1", "true", "TRUE") else "false"


def sql_array(items: list[str]) -> str:
    return "[" + ",".join(sql_quote(item) for item in items) + "]"


def sql_vec(vec: list[float] | str) -> str:
    if isinstance(vec, str):
        text = vec.strip()
        if not text.startswith("["):
            raise RuntimeError(f"向量列不是数组字面量: {text[:60]}")
        return text
    return "[" + ",".join(f"{value:.8f}" for value in vec) + "]"


def fmt_dt(value: datetime | int) -> str:
    if isinstance(value, int):
        value = datetime.fromtimestamp(value / 1e9, tz=timezone.utc).astimezone(CST)
    return value.strftime("%Y-%m-%d %H:%M:%S.%f")[:-3]


# ==================== 7. 语义清洗、解析兜底与落库门禁 ====================

# 含「无」但属于智驾正常业务词的白名单（按长度降序，先替换再判否定）
SAFE_WU_TERMS = (
    "无人物流车",
    "无人配送车",
    "无保护左转",
    "无保护右转",
    "无障碍通道",
    "无人驾驶",
    "无信号灯",
    "无轨电车",
    "无人机",
    "无人车",
    "无保护",
    "无障碍",
    "无名路",
    "无牌车",
    "无牌",
    "无云",
)

NEGATION_MARKERS = ("无", "没有", "未发现", "未出现", "未见", "并未", "暂无")
SCENE_INVALID_MARKERS = NEGATION_MARKERS + ("未知", "不详")

JSON_OBJECT = re.compile(r"\{.*\}", re.S)
TAGS_BLOCK = re.compile(r'"tags"\s*:\s*\[(.*?)\]', re.S)
CAPTION_KEY = re.compile(r'"?caption_zh"?\s*[:：]\s*')
SCENE_NAMED_BLOCK = re.compile(r'"scene"\s*:\s*\{[^{}]*\}', re.S)
SCENE_DETACHED_BLOCK = re.compile(
    r'\{(?![^{}]*"caption_zh")[^{}]*"(?:weather|lighting|road_type|ego_behavior)"[^{}]*\}',
    re.S,
)
SCENE_KV = re.compile(r'"?(?:weather|lighting|road_type|ego_behavior)"?\s*[:：]\s*(?:"[^"]*"|[^",}\]。]*)')
ASCII_KEY = re.compile(r'"?[A-Za-z_][A-Za-z0-9_]*"?\s*[:：]\s*')
SENTENCE_END = ("。", "！", "？")
RESIDUE_TOKENS = ("{", "}", "[", "]", '"', "caption_zh", '"tags"', '"scene"')


def _strip_safe_wu(text: str) -> str:
    cleaned = text
    for term in SAFE_WU_TERMS:
        if term in cleaned:
            cleaned = cleaned.replace(term, "")
    return cleaned


def has_negation(text: str, *, extra_markers: tuple[str, ...] = ()) -> bool:
    """判断文本是否包含真正的否定表述，不误杀「无人机」「无信号灯」「无保护左转」「无云」等正常词。"""
    probe = _strip_safe_wu(text)
    markers = NEGATION_MARKERS + extra_markers
    return any(marker in probe for marker in markers)


def drop_negative_clauses(text: str) -> str:
    """去掉真正表示「不存在某物」的否定分句，同时保留同句内其他有效视觉信息。"""
    sentences = re.split(r"[；;。]", text)
    kept_sentences: list[str] = []
    for raw_sentence in sentences:
        sentence = raw_sentence.strip(" ，,")
        if not sentence:
            continue
        if not has_negation(sentence):
            kept_sentences.append(sentence)
            continue
        # 句内按逗号拆分，仅丢弃否定子句，不误删整句里的有效场景描述
        subclauses = [part.strip() for part in re.split(r"[，,]", sentence) if part.strip()]
        kept_subs: list[str] = []
        dropped_any = False
        for sub in subclauses:
            if has_negation(sub):
                dropped_any = True
                continue
            if dropped_any:
                sub = re.sub(r"^(?:且|并且|并|以及|同时|也)+", "", sub).strip()
            if sub:
                kept_subs.append(sub)
        if kept_subs:
            kept_sentences.append("，".join(kept_subs))
    if not kept_sentences:
        return ""
    return "。".join(kept_sentences) + "。"


def clean_tags(tags: list[str], *, max_count: int = 12) -> list[str]:
    """帧级与片段级共用同一套标签清洗：去引号、去重、统一过滤否定词（白名单免杀）。"""
    cleaned: list[str] = []
    for raw_tag in tags:
        tag = str(raw_tag).replace('"', "").replace("'", "").strip()
        if not tag or tag in cleaned:
            continue
        if has_negation(tag):
            continue
        cleaned.append(tag[:24])
        if len(cleaned) == max_count:
            break
    return cleaned


def clean_scene(raw_scene) -> dict[str, str]:
    if not isinstance(raw_scene, dict):
        return {}
    out: dict[str, str] = {}
    for key in SCENE_KEYS:
        val = str(raw_scene.get(key) or "").strip()
        if not val or has_negation(val, extra_markers=("未知", "不详")):
            continue
        out[key] = val[:40]
    return out


def salvage_scene(raw: str) -> dict[str, str]:
    """逐键抢救 scene，不依赖 weather 键或完整花括号结构。"""
    found: dict[str, str] = {}
    for key in SCENE_KEYS:
        match = re.search(rf'"?{key}"?\s*[:：]\s*"([^"\n\r}}]+)"', raw)
        if not match:
            match = re.search(rf'"?{key}"?\s*[:：]\s*([^",}}\]\s。]+)', raw)
        if match:
            found[key] = match.group(1).strip()
    return clean_scene(found)


def join_sentences(parts: list[str]) -> str:
    joined = "".join(p if p.endswith(SENTENCE_END) else p + "。" for p in parts)
    joined = re.sub(r"[；;]\s*。", "。", joined)
    joined = re.sub(r"\.\s*。", "。", joined)
    return re.sub(r"。{2,}", "。", joined)


def caption_from_value(value) -> str:
    """caption_zh 只接受字符串或全字符串数组；其余类型交给兜底或判失败。"""
    if isinstance(value, str):
        return value.strip()
    if isinstance(value, list) and value and all(isinstance(v, str) for v in value):
        parts = [v.strip() for v in value if v.strip()]
        if parts:
            return join_sentences(parts)
    return ""


def load_json_strict(candidate: str) -> tuple[dict, bool]:
    """检出重复键（json.loads 默认静默覆盖旧键）。"""
    duplicated = False

    def hook(pairs):
        nonlocal duplicated
        seen = {}
        for key, value in pairs:
            if key in seen:
                duplicated = True
            seen[key] = value
        return seen

    return json.loads(candidate, object_pairs_hook=hook), duplicated


def salvage_caption(raw: str) -> tuple[str, list[str]] | None:
    """兜底解析：处理并列字符串、重复键、tags 乱序等畸形输出。尾部截断直接判失败。"""
    tail = raw.rstrip()
    if tail and not tail.endswith(("}", "]", "。", "！", "？", '"')):
        return None
    tags_match = TAGS_BLOCK.search(raw)
    tags = re.findall(r'"([^"]*)"', tags_match.group(1)) if tags_match else []
    body = SCENE_NAMED_BLOCK.sub(" ", raw)
    body = SCENE_DETACHED_BLOCK.sub(" ", body)
    body = TAGS_BLOCK.sub(" ", body)
    body = SCENE_KV.sub(" ", body)
    body = CAPTION_KEY.sub(" ", body)
    body = ASCII_KEY.sub(" ", body)
    for ch in "{}[]":
        body = body.replace(ch, " ")
    sentences = []
    for piece in re.split(r'"\s*,\s*"', body):
        text = piece.replace('"', "").strip().strip(",").strip()
        if text:
            sentences.append(text)
    if not sentences:
        return None
    return join_sentences(sentences), [t.strip() for t in tags if t.strip()]


def validate_caption_output(caption: str, tags: list[str], scene: dict[str, str], *, require_scene: bool) -> None:
    """落库门禁：任何不满足契约的脏数据在入库前直接拦截。"""
    if not caption or not caption.strip():
        raise ValueError("caption_zh 为空")
    for token in RESIDUE_TOKENS:
        if token in caption:
            raise ValueError(f"caption_zh 残留非法字符 {token!r}: {caption[:120]}")
    if require_scene and not scene:
        raise ValueError("clip scene 解析后为空，拒绝静默写 {}")


def parse_caption_payload(
    text: str,
    *,
    require_scene: bool = False,
    max_caption_len: int = 900,
    max_tags: int = 12,
) -> dict:
    """帧级与片段级共用的解析、清洗与落库门禁入口。"""
    raw = (text or "").strip()
    if raw.startswith("```"):
        raw = raw.strip("`")
        raw = raw.removeprefix("json").strip()

    tags: list[str] = []
    scene: dict[str, str] = {}
    if "{" not in raw and '"' not in raw:
        caption = raw
    else:
        caption = ""
        match = JSON_OBJECT.search(raw)
        if match:
            try:
                body, duplicated = load_json_strict(match.group(0))
                if isinstance(body, dict) and not duplicated:
                    caption = caption_from_value(body.get("caption_zh"))
                    tags = [str(item).strip() for item in body.get("tags") or [] if str(item).strip()]
                    if require_scene:
                        scene = clean_scene(body.get("scene"))
            except json.JSONDecodeError:
                pass
        if not caption:
            salvaged = salvage_caption(raw)
            if salvaged is None:
                raise ValueError(f"caption 不是合法 JSON 且拼不回来：{raw[:120]}")
            caption, tags = salvaged
        if require_scene and not scene:
            scene = salvage_scene(raw)

    caption = drop_negative_clauses(caption.replace("\n", " ").strip())[:max_caption_len]
    cleaned_tags = clean_tags(tags, max_count=max_tags)
    validate_caption_output(caption, cleaned_tags, scene, require_scene=require_scene)

    result: dict = {"caption_zh": caption, "tags": cleaned_tags}
    if require_scene:
        result["scene"] = scene
    return result


# ==================== 8. 统一向量编码（batch=1 同口径 + 8 副本并发） ====================


def _validate_vector(vec: list[float]) -> list[float]:
    if len(vec) != DIM:
        raise RuntimeError(f"vector length {len(vec)} != {DIM}")
    norm = math.sqrt(sum(v * v for v in vec))
    if not (0.95 < norm < 1.05):
        raise RuntimeError(f"vector norm out of range: {norm:.6f}")
    return vec


def embed_ready() -> bool:
    try:
        resp = requests.get(EMBED_HEALTH_URL, timeout=10)
    except requests.RequestException:
        return False
    if resp.status_code != 200:
        return False
    body = resp.json()
    return bool(body.get("model_loaded")) and not body.get("draining") and not body.get("loading")


def wait_until_embed_ready(timeout_s: int = 900) -> None:
    deadline = time.time() + timeout_s
    announced = False
    while time.time() < deadline:
        if embed_ready():
            if announced:
                print("embedding service ready", flush=True)
            return
        if not announced:
            print("embedding service not ready, waiting", flush=True)
            announced = True
        time.sleep(10)
    raise RuntimeError("embedding service not ready")


def embed_image_one(image: bytes, instruction: str = IMAGE_EMBED_INSTRUCTION) -> list[float]:
    payload = {
        "inputs": [
            {
                "image": "data:image/jpeg;base64," + base64.b64encode(image).decode("ascii"),
                "instruction": instruction,
            }
        ],
        "normalize": True,
        "dimension": DIM,
    }
    last_error = None
    for attempt in range(8):
        try:
            with _embed_slots:
                resp = requests.post(IMAGE_EMBED_URL, json=payload, timeout=300)
        except requests.RequestException as exc:
            last_error = exc
            time.sleep(min(5 * (attempt + 1), 30))
            continue
        if resp.status_code in (404, 429, 500, 502, 503, 504):
            last_error = RuntimeError(f"image embed HTTP {resp.status_code}: {resp.text[:300]}")
            time.sleep(min(10 * (attempt + 1), 30))
            continue
        if resp.status_code != 200:
            raise RuntimeError(f"image embed HTTP {resp.status_code}: {resp.text[:500]}")
        body = resp.json()
        vectors = body.get("embeddings") or []
        if body.get("dimension") != DIM or len(vectors) != 1:
            raise RuntimeError(f"unexpected image embed response: dim={body.get('dimension')} n={len(vectors)}")
        return _validate_vector(vectors[0])
    raise RuntimeError(f"image embedding service unavailable: {last_error}")


def embed_images(images: list[bytes], instruction: str = IMAGE_EMBED_INSTRUCTION) -> list[list[float]]:
    if len(images) <= 1:
        return [embed_image_one(img, instruction) for img in images]
    workers = min(EMBED_INFLIGHT, len(images))
    with ThreadPoolExecutor(max_workers=workers) as pool:
        return list(pool.map(lambda img: embed_image_one(img, instruction), images))


def embed_text_one(text: str, instruction: str) -> list[float]:
    """严格单条（batch=1）发请求，与后端查询侧 Qwen3VlEmbeddingClient 逐位同口径。"""
    cleaned = text.strip()
    if not cleaned:
        raise ValueError("拒绝给空文本计算 text_vec")
    payload = {
        "inputs": [{"text": cleaned, "instruction": instruction}],
        "normalize": True,
        "dimension": DIM,
    }
    last_error = None
    for attempt in range(8):
        try:
            with _embed_slots:
                resp = requests.post(TEXT_EMBED_URL, json=payload, timeout=180)
        except requests.RequestException as exc:
            last_error = exc
            time.sleep(min(5 * (attempt + 1), 25))
            continue
        if resp.status_code in (404, 429, 500, 502, 503, 504):
            last_error = RuntimeError(f"text embed HTTP {resp.status_code}: {resp.text[:300]}")
            time.sleep(min(10 * (attempt + 1), 30))
            continue
        if resp.status_code != 200:
            raise RuntimeError(f"text embed HTTP {resp.status_code}: {resp.text[:500]}")
        body = resp.json()
        vectors = body.get("embeddings") or []
        if body.get("dimension") != DIM or len(vectors) != 1:
            raise RuntimeError(f"unexpected text embed response: dim={body.get('dimension')} n={len(vectors)}")
        return _validate_vector(vectors[0])
    raise RuntimeError(f"text embedding service unavailable: {last_error}")


def embed_texts(texts: list[str], instruction: str = FRAME_TEXT_INSTRUCTION) -> list[list[float]]:
    """逐条 batch=1 并发打到 8 个副本，既保证同口径又不丢吞吐。"""
    if len(texts) <= 1:
        return [embed_text_one(t, instruction) for t in texts]
    workers = min(EMBED_INFLIGHT, len(texts))
    with ThreadPoolExecutor(max_workers=workers) as pool:
        return list(pool.map(lambda t: embed_text_one(t, instruction), texts))


# ==================== 9. 统一 VLM 请求（json_schema + 解析失败自动重试） ====================


def call_vlm_structured(
    content: list[dict],
    *,
    response_format: dict,
    max_tokens: int,
    require_scene: bool,
    max_caption_len: int,
    max_tags: int,
    timeout: int = 180,
) -> dict:
    payload = {
        "model": CHAT_MODEL,
        "messages": [{"role": "user", "content": content}],
        "max_tokens": max_tokens,
        "temperature": 0.2,
        "chat_template_kwargs": {"enable_thinking": False},
        "response_format": response_format,
    }
    last_error: Exception | None = None
    parse_attempts = 0
    for attempt in range(6):
        try:
            with _caption_slots:
                resp = requests.post(CHAT_URL, json=payload, timeout=timeout)
        except requests.RequestException as exc:
            last_error = exc
            time.sleep(min(5 * (attempt + 1), 25))
            continue
        if resp.status_code in (429, 500, 502, 503, 504):
            last_error = RuntimeError(f"chat HTTP {resp.status_code}: {resp.text[:300]}")
            time.sleep(min(10 * (attempt + 1), 30))
            continue
        if resp.status_code != 200:
            raise RuntimeError(f"chat HTTP {resp.status_code}: {resp.text[:500]}")
        message = resp.json()["choices"][0]["message"]
        text = message.get("content") or message.get("reasoning") or ""
        try:
            return parse_caption_payload(
                text,
                require_scene=require_scene,
                max_caption_len=max_caption_len,
                max_tags=max_tags,
            )
        except ValueError as exc:
            parse_attempts += 1
            last_error = exc
            if parse_attempts >= 3:
                raise
            time.sleep(2 * parse_attempts)
    raise RuntimeError(f"VLM caption service unavailable: {last_error}")

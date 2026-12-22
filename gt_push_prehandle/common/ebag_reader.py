#!/usr/bin/env python3
"""
ebag_reader.py — Python 实现 of the C++ ebag reader (pavaro/recorder).

ebag 是基于 ROS bag v2.1 格式的自定义二进制容器, 用于存储 protobuf 消息。

文件格式布局:
  #ROSBAG V2.1\\n                      <- 版本行 (文本)
  [File Header Record]                <- op=0x03, index_pos, conn_count, chunk_count + 填充
  [Chunk 1]                           <- op=0x05 header + 压缩/原始数据
    [Message Data Records...]         <- op=0x02, conn_id, time, msg_len, msg_bytes
  [Chunk 1 Index Records]             <- op=0x04, 每个 connection 一个
  [Chunk 2] ...
  [Connection Records × conn_count]   <- op=0x07, topic, datatype, md5, def
  [Chunk Info Records × chunk_count]  <- op=0x06, pos, start_time, end_time, counts
"""

import bz2
import heapq
import logging
import struct
from collections import OrderedDict
from dataclasses import dataclass, field
from typing import BinaryIO, Dict, Iterator, List, Optional, Set, Tuple

logger = logging.getLogger(__name__)

# ─── 常量 (对应 ebag_structures.h) ───
VERSION = "2.1"
FILE_HEADER_LENGTH = 4 * 1024  # 4KB reserved for file header

# op codes
OP_MSG_DEF = 0x01
OP_MSG_DATA = 0x02
OP_FILE_HEADER = 0x03
OP_INDEX_DATA = 0x04
OP_CHUNK = 0x05
OP_CHUNK_INFO = 0x06
OP_CONNECTION = 0x07

COMPRESSION_NONE = "none"
COMPRESSION_BZ2 = "bz2"


# ─── 数据结构 ───
@dataclass
class Time:
    sec: int = 0
    nsec: int = 0

    def to_nsec(self) -> int:
        return self.sec * 1_000_000_000 + self.nsec

    def __lt__(self, other: "Time") -> bool:
        return self.to_nsec() < other.to_nsec()

    def __repr__(self):
        return f"Time({self.sec}.{self.nsec:09d})"

    @classmethod
    def from_packed(cls, val: int) -> "Time":
        """从 packed uint64 解码: low 32 bits = sec, high 32 bits = nsec"""
        sec = val & 0xFFFFFFFF
        nsec = (val >> 32) & 0xFFFFFFFF
        return cls(sec=sec, nsec=nsec)


@dataclass
class ConnectionInfo:
    id: int = 0
    topic: str = ""
    datatype: str = ""
    md5sum: str = ""
    msg_def: bytes = b""  # 原始字节 - protobuf FileDescriptorSet
    header: Dict[str, bytes] = field(default_factory=dict)


@dataclass
class ChunkInfo:
    start_time: Time = field(default_factory=Time)
    end_time: Time = field(default_factory=Time)
    pos: int = 0
    connection_counts: Dict[int, int] = field(default_factory=dict)


@dataclass
class ChunkHeader:
    compression: str = COMPRESSION_NONE
    compressed_size: int = 0
    uncompressed_size: int = 0


@dataclass
class IndexEntry:
    time: Time = field(default_factory=Time)
    chunk_pos: int = 0
    offset: int = 0


@dataclass
class MessageInstance:
    conn: ConnectionInfo = None
    index_entry: IndexEntry = None


# ─── Header 解析 (对应 Header::Parse) ───
def parse_header(buffer: bytes) -> Dict[str, bytes]:
    """解析 header: 连续的 [4-byte len][key=value] 条目。"""
    result = {}
    pos = 0
    while pos < len(buffer):
        if pos + 4 > len(buffer):
            break
        entry_len = struct.unpack_from("<I", buffer, pos)[0]
        pos += 4
        if entry_len > 2_000_000:
            logger.error("header entry len too long: %d", entry_len)
            break
        if pos + entry_len > len(buffer):
            break
        entry = buffer[pos : pos + entry_len]
        pos += entry_len

        eq_idx = entry.find(b"=")
        if eq_idx < 0:
            logger.error("header entry missing '='")
            continue
        key = entry[:eq_idx].decode("utf-8", "replace")
        value = entry[eq_idx + 1 :]
        result[key] = value
    return result


def header_get_uint(header: Dict[str, bytes], key: str, default: int = 0) -> int:
    """从 header 中读取一个整数值 (按字节 memcpy)。"""
    val = header.get(key)
    if val is None:
        return default
    if len(val) == 1:
        return struct.unpack("<B", val)[0]
    elif len(val) == 4:
        return struct.unpack("<I", val)[0]
    elif len(val) == 8:
        return struct.unpack("<Q", val)[0]
    else:
        # 尝试按最小合适类型解析
        if len(val) <= 8:
            padded = val + b"\x00" * (8 - len(val))
            return struct.unpack("<Q", padded)[0]
        return default


def header_get_string(header: Dict[str, bytes], key: str, default: str = "") -> str:
    val = header.get(key)
    if val is None:
        return default
    return val.decode("utf-8", "replace")


# ─── EBag Reader ───
class EBagReader:
    """
    Python 版本的 EBag 读取器, 对应 C++ EBag class 的 BAG_READ 模式。

    用法:
        bag = EBagReader()
        bag.open("xxx.ebag")
        for topic, count in bag.get_topic_counts().items():
            print(topic, count)
        for msg in bag.read_messages(topics=["/sensorparam"]):
            data = msg.data  # protobuf raw bytes
    """

    def __init__(self):
        self._file: Optional[BinaryIO] = None
        self._bag_revision: int = 0
        self._file_size: int = 0
        self._index_data_pos: int = 0
        self._connection_count: int = 0
        self._chunk_count: int = 0

        self._connections: Dict[int, ConnectionInfo] = {}
        self._topic_connection_ids: Dict[str, int] = {}
        self._chunks: List[ChunkInfo] = []
        self._connection_indexes: Dict[int, List[IndexEntry]] = {}

        # chunk 解压缓存 (小 LRU: heap 归并跨 chunk 交替读取时避免反复解压)
        self._chunk_cache: "OrderedDict[int, bytes]" = OrderedDict()

    # ─── 打开 / 关闭 ───
    def open(self, filename: str, quick: bool = False) -> bool:
        """
        打开 ebag 文件。

        Args:
            filename: ebag 文件路径
            quick: True 时只读取元数据(connections + chunk_infos),
                   跳过 chunk index 读取, 速度快得多。
                   之后需用 read_messages_sequential() 提取消息。
        """
        self._file = open(filename, "rb")
        self._file.seek(0, 2)
        self._file_size = self._file.tell()
        self._file.seek(0)
        self._quick_mode = quick

        return self._start_read()

    def close(self):
        if self._file:
            self._file.close()
            self._file = None
        self._connections.clear()
        self._topic_connection_ids.clear()
        self._chunks.clear()
        self._connection_indexes.clear()
        self._chunk_cache.clear()

    def __enter__(self):
        return self

    def __exit__(self, *args):
        self.close()

    # ─── 公开 API ───
    def get_topics(self) -> List[str]:
        """返回所有 topic 名称列表。"""
        return list(self._topic_connection_ids.keys())

    def get_topic_counts(self) -> Dict[str, int]:
        """返回 {topic: message_count}。"""
        counts: Dict[str, int] = {}
        for chunk in self._chunks:
            for conn_id, count in chunk.connection_counts.items():
                conn = self._connections.get(conn_id)
                if conn:
                    counts[conn.topic] = counts.get(conn.topic, 0) + count
        return counts

    def get_connections(self) -> Dict[int, ConnectionInfo]:
        return dict(self._connections)

    def get_bag_version(self) -> int:
        return self._bag_revision

    def get_start_end_time(self) -> Tuple[Optional[Time], Optional[Time]]:
        """返回 (start_time, end_time)。"""
        if not self._chunks:
            return None, None
        start = self._chunks[0].start_time
        end = self._chunks[0].end_time
        for c in self._chunks[1:]:
            if c.start_time < start:
                start = c.start_time
            if end < c.end_time:
                end = c.end_time
        return start, end

    def has_index(self) -> bool:
        """索引是否可用 (非 quick 模式且索引非空)。"""
        return bool(self._connection_indexes)

    def get_index_entry_count(self) -> int:
        """返回索引条目总数。"""
        return sum(len(v) for v in self._connection_indexes.values())

    def read_messages(
        self, topics: Optional[Set[str]] = None
    ) -> Iterator[MessageInstance]:
        """
        按时间顺序遍历所有消息 (heap 多路归并流式, 不物化全量索引)。

        Args:
            topics: 可选, 仅返回指定 topic 的消息

        Returns:
            按时间排序的 MessageInstance 迭代器
        """
        for conn, entry in self._iter_index_entries(topics=topics):
            yield MessageInstance(conn=conn, index_entry=entry)

    def read_messages_indexed(
        self,
        topics: Optional[Set[str]] = None,
        start_ns: int = 0,
        end_ns: int = 0,
        max_messages: int = 0,
    ) -> Iterator[Tuple[str, Time, bytes]]:
        """
        基于索引的流式消息读取 (heap 按记录时间归并)。

        相比 read_messages_sequential:
          - 只解压包含目标 topic 消息的 chunk, 跳过无关消息的 header 解析
          - 支持 [start_ns, end_ns] 时间窗口 (二分定位起点 + 到达终点提前终止)
          - 全局严格按记录时间有序

        Args:
            topics: 可选, 仅提取指定 topic 的消息
            start_ns: 起始时间 (纳秒), 0=不限
            end_ns: 结束时间 (纳秒), 0=不限 (窗口闭区间)
            max_messages: 0=不限制

        Yields:
            (topic, time, protobuf_bytes)
        """
        yielded = 0
        for conn, entry in self._iter_index_entries(topics, start_ns, end_ns):
            payload = self.read_message_data(entry)
            if not payload:
                continue
            yield (conn.topic, entry.time, payload)
            yielded += 1
            if 0 < max_messages <= yielded:
                logger.info("达到 %d 条消息限制, 停止读取", max_messages)
                return

    def _iter_index_entries(
        self,
        topics: Optional[Set[str]] = None,
        start_ns: int = 0,
        end_ns: int = 0,
    ) -> Iterator[Tuple[ConnectionInfo, IndexEntry]]:
        """heap 多路归并流式产出 (conn, IndexEntry), 全局按时间有序。

        起点用二分定位 (start_ns), 到达 end_ns 提前终止, 不物化全量列表。
        """
        if not self._connection_indexes:
            return

        target_conn_ids: Optional[Set[int]] = None
        if topics:
            target_conn_ids = set()
            for t in topics:
                cid = self._topic_connection_ids.get(t)
                if cid is not None:
                    target_conn_ids.add(cid)

        heap: List[Tuple[int, int, int]] = []  # (time_ns, conn_id, entry_idx)
        for conn_id, entries in self._connection_indexes.items():
            if target_conn_ids is not None and conn_id not in target_conn_ids:
                continue
            if self._connections.get(conn_id) is None or not entries:
                continue
            index = 0
            if start_ns > 0:
                lo, hi = 0, len(entries)
                while lo < hi:
                    mid = (lo + hi) // 2
                    if entries[mid].time.to_nsec() < start_ns:
                        lo = mid + 1
                    else:
                        hi = mid
                index = lo
            if index < len(entries):
                heapq.heappush(
                    heap, (entries[index].time.to_nsec(), conn_id, index))

        while heap:
            ts_ns, conn_id, index = heapq.heappop(heap)
            if end_ns > 0 and ts_ns > end_ns:
                break
            entries = self._connection_indexes[conn_id]
            yield self._connections[conn_id], entries[index]
            next_index = index + 1
            if next_index < len(entries):
                heapq.heappush(
                    heap, (entries[next_index].time.to_nsec(),
                           conn_id, next_index))

    def read_message_data(self, index_entry: IndexEntry) -> bytes:
        """
        根据 IndexEntry 读取消息的 protobuf 原始字节。

        对应 C++ EBag::ReadMessageDataIntoString
        """
        # 1. 解压 chunk 到内存
        chunk_buf = self._decompress_chunk(index_entry.chunk_pos)
        if chunk_buf is None:
            return b""

        # 2. 从 chunk buffer 中按 offset 定位 message data
        # index entry 的 offset 指向消息记录; 记录前可能紧邻
        # MSG_DEF/CONNECTION 记录, 需逐条跳过 (do-while: 至少读一次 header)
        offset = index_entry.offset
        message_offset = 0

        while True:
            header, data_size, bytes_read = self._read_msg_data_header_from_buffer(
                chunk_buf, offset
            )
            if header is None:
                logger.error(
                    "message header read failed (offset=%d, chunk_pos=%d)",
                    index_entry.offset, index_entry.chunk_pos)
                return b""
            offset += bytes_read
            message_offset += bytes_read
            op = header_get_uint(header, "op")
            if op == OP_MSG_DATA:
                break
            if op not in (OP_MSG_DEF, OP_CONNECTION):
                logger.error("MSG_DATA op not found, got op=0x%02x", op)
                return b""

        # revision > 200: 直接从 message_offset 开始读 data_size 字节
        # revision <= 200: 跳过 4 字节 (旧格式的额外长度前缀)
        if self._bag_revision > 200:
            start = index_entry.offset + message_offset
            expected = data_size
        else:
            start = index_entry.offset + message_offset + 4
            expected = data_size - 4
        payload = chunk_buf[start : start + expected]
        if len(payload) != expected:
            logger.error(
                "truncated message payload: got %d, expected %d (offset=%d)",
                len(payload), expected, index_entry.offset)
            return b""
        return payload

    # ─── 顺序读取消息 (quick 模式, 不需要 index) ───
    def read_messages_sequential(
        self,
        max_messages: int = 0,
        topics: Optional[Set[str]] = None,
    ) -> Iterator[Tuple[str, Time, bytes]]:
        """
        顺序遍历 chunks, 解压并提取消息。无需 index, 适合 quick 模式。

        Args:
            max_messages: 0 = 不限制, >0 = 达到后停止
            topics: 可选, 仅提取指定 topic 的消息

        Yields:
            (topic, time, protobuf_bytes)
        """
        if not self._chunks:
            return

        target_conn_ids: Optional[Set[int]] = None
        if topics:
            target_conn_ids = set()
            for t in topics:
                cid = self._topic_connection_ids.get(t)
                if cid is not None:
                    target_conn_ids.add(cid)

        yielded = 0
        total_chunks = len(self._chunks)

        for ci, chunk_info in enumerate(self._chunks):
            if ci % 200 == 0:
                logger.info("reading chunk %d/%d (yielded %d msgs)", ci, total_chunks, yielded)

            buf = self._decompress_chunk(chunk_info.pos)
            if buf is None:
                continue

            offset = 0
            while offset < len(buf):
                header, data_size, hdr_bytes = self._read_msg_data_header_from_buffer(buf, offset)
                if header is None:
                    break
                offset += hdr_bytes

                op = header_get_uint(header, "op")

                if op in (OP_MSG_DEF, OP_CONNECTION):
                    # 跳过 inline msg_def / connection
                    offset += data_size
                    continue

                if op != OP_MSG_DATA:
                    logger.debug("unexpected op in chunk: 0x%02x", op)
                    offset += data_size
                    continue

                # MSG_DATA
                conn_id = header_get_uint(header, "conn")
                if target_conn_ids is not None and conn_id not in target_conn_ids:
                    offset += data_size
                    continue

                conn = self._connections.get(conn_id)
                if conn is None:
                    offset += data_size
                    continue

                # 解析 time
                time_packed = header_get_uint(header, "time")
                msg_time = Time.from_packed(time_packed) if time_packed else Time()

                # 提取 protobuf 数据
                if self._bag_revision > 200:
                    msg_data = buf[offset : offset + data_size]
                else:
                    msg_data = buf[offset + 4 : offset + data_size - 4]
                offset += data_size

                yield (conn.topic, msg_time, msg_data)

                yielded += 1
                if 0 < max_messages <= yielded:
                    logger.info("达到 %d 条消息限制, 停止读取", max_messages)
                    return

    # ─── 内部: 读取流程 ───
    def _start_read(self) -> bool:
        """对应 EBag::StartRead"""
        # 1. 读版本行
        version_line = self._read_line()
        logger.debug("version line: %s", version_line)

        # 解析版本: #ROSBAG V2.1 或 #BAG V2.1
        parts = version_line.strip().split()
        if len(parts) >= 2:
            ver_str = parts[-1]  # "V2.1"
            if ver_str.startswith("V") or ver_str.startswith("v"):
                ver_str = ver_str[1:]
            try:
                major, minor = ver_str.split(".")
                self._bag_revision = int(major) * 100 + int(minor)
            except ValueError:
                logger.error("failed to parse version: %s", version_line)
                return False

        # 2. 读取整个 bag 结构
        return self._read_whole_bag()

    def _read_whole_bag(self) -> bool:
        """对应 EBag::ReadWholeBag"""
        # 读 file header
        if not self._read_file_header_record():
            return False

        # 跳到 index 区域
        self._seek(self._index_data_pos)

        # 读 connection records
        for _ in range(self._connection_count):
            if not self._read_connection_record():
                return False

        # 读 chunk info records
        for _ in range(self._chunk_count):
            if not self._read_chunk_info_record():
                return False

        # quick 模式: 跳过 chunk index 读取 (需要 seek 遍历全部 chunk, 非常慢)
        if getattr(self, '_quick_mode', False):
            logger.info("quick mode: 跳过 chunk index 读取, 使用 read_messages_sequential() 提取消息")
            return True

        # 读每个 chunk 的 connection index records
        for i, chunk_info in enumerate(self._chunks):
            if i % 1000 == 0 and i > 0:
                logger.info("reading chunk indexes: %d/%d", i, len(self._chunks))
            self._seek(chunk_info.pos)
            # 跳过 chunk 数据
            chunk_header = self._read_chunk_header()
            if chunk_header is None:
                return False
            self._seek(self._tell() + chunk_header.compressed_size)

            # 读 chunk 后的 index records
            for _ in range(len(chunk_info.connection_counts)):
                if not self._read_connection_index_record(chunk_info.pos):
                    return False

        # 跨 chunk 追加的索引需全局按时间排序 (heap 归并/二分定位的前提)
        for entries in self._connection_indexes.values():
            entries.sort(key=lambda e: e.time.to_nsec())

        return True

    # ─── 内部: Record 读取 ───
    def _read_file_header_record(self) -> bool:
        """对应 EBag::ReadFileHeaderRecord"""
        header = self._read_header()
        if header is None:
            return False

        data_size_bytes = self._read_bytes(4)
        data_size = struct.unpack("<I", data_size_bytes)[0] if data_size_bytes else 0

        op = header_get_uint(header, "op")
        if op != OP_FILE_HEADER:
            logger.error("FILE_HEADER not found, op=0x%02x", op)
            return False

        self._index_data_pos = header_get_uint(header, "index_pos")
        if self._index_data_pos == 0:
            logger.error("index_pos is 0")
            return False

        self._connection_count = header_get_uint(header, "conn_count")
        self._chunk_count = header_get_uint(header, "chunk_count")

        # 跳过填充
        self._seek(self._tell() + data_size)

        logger.debug(
            "file_header: index_pos=%d conn_count=%d chunk_count=%d",
            self._index_data_pos,
            self._connection_count,
            self._chunk_count,
        )
        return True

    def _read_connection_record(self) -> bool:
        """对应 EBag::ReadConnectionRecord"""
        header = self._read_header()
        if header is None:
            return False

        op = header_get_uint(header, "op")
        if op != OP_CONNECTION:
            logger.error("CONNECTION op not found, op=0x%02x", op)
            return False

        conn_id = header_get_uint(header, "conn")
        topic = header_get_string(header, "topic")

        # 读 connection 的 inner header (type, md5sum, message_definition)
        conn_header = self._read_header()
        if conn_header is None:
            return False

        if conn_id not in self._connections:
            info = ConnectionInfo(
                id=conn_id,
                topic=topic,
                datatype=header_get_string(conn_header, "type"),
                md5sum=header_get_string(conn_header, "md5sum"),
                msg_def=conn_header.get("message_definition", b""),
                header={k: v for k, v in conn_header.items()},
            )
            self._connections[conn_id] = info
            self._topic_connection_ids[topic] = conn_id
            logger.debug("connection: id=%d topic=%s type=%s", conn_id, topic, info.datatype)

        return True

    def _read_chunk_info_record(self) -> bool:
        """对应 EBag::ReadChunkInfoRecord"""
        header = self._read_header()
        if header is None:
            return False

        self._read_bytes(4)  # 消费 4 字节 data_size 字段 (返回值丢弃, 推进文件指针)

        op = header_get_uint(header, "op")
        if op != OP_CHUNK_INFO:
            logger.error("CHUNK_INFO op not found")
            return False

        chunk_info = ChunkInfo()
        chunk_info.pos = header_get_uint(header, "chunk_pos")

        start_packed = header_get_uint(header, "start_time")
        chunk_info.start_time = Time.from_packed(start_packed)

        end_packed = header_get_uint(header, "end_time")
        chunk_info.end_time = Time.from_packed(end_packed)

        chunk_connection_count = header_get_uint(header, "count")

        for _ in range(chunk_connection_count):
            raw = self._read_bytes(8)
            if len(raw) < 8:
                break
            cid, cnt = struct.unpack("<II", raw)
            chunk_info.connection_counts[cid] = cnt

        self._chunks.append(chunk_info)
        return True

    def _read_chunk_header(self) -> Optional[ChunkHeader]:
        """对应 EBag::ReadChunkHeader"""
        header = self._read_header()
        if header is None:
            return None

        compressed_size_bytes = self._read_bytes(4)
        compressed_size = (
            struct.unpack("<I", compressed_size_bytes)[0]
            if compressed_size_bytes
            else 0
        )

        op = header_get_uint(header, "op")
        if op != OP_CHUNK:
            logger.error("CHUNK op not found, op=0x%02x", op)
            return None

        ch = ChunkHeader(
            compression=header_get_string(header, "compression", COMPRESSION_NONE),
            compressed_size=compressed_size,
            uncompressed_size=header_get_uint(header, "size"),
        )
        return ch

    def _read_connection_index_record(self, chunk_pos: int) -> bool:
        """对应 EBag::ReadConnectionIndexRecord"""
        header = self._read_header()
        if header is None:
            return False

        self._read_bytes(4)  # 消费 4 字节 data_size 字段 (返回值丢弃, 推进文件指针)

        op = header_get_uint(header, "op")
        if op != OP_INDEX_DATA:
            logger.error("INDEX_DATA op not found")
            return False

        connection_id = header_get_uint(header, "conn")
        count = header_get_uint(header, "count")

        if connection_id not in self._connection_indexes:
            self._connection_indexes[connection_id] = []

        entries = self._connection_indexes[connection_id]
        for _ in range(count):
            raw = self._read_bytes(12)
            if len(raw) < 12:
                break
            sec, nsec, offset = struct.unpack("<III", raw)
            entries.append(
                IndexEntry(
                    time=Time(sec=sec, nsec=nsec),
                    chunk_pos=chunk_pos,
                    offset=offset,
                )
            )

        # 排序 (按时间)
        entries.sort(key=lambda e: e.time.to_nsec())
        return True

    # ─── 内部: Chunk 解压 ───
    # 最多缓存的解压 chunk 数 (heap 归并时相邻 2 个 chunk 交替读取较常见)
    _MAX_DECOMPRESSED_CHUNKS = 2

    def _decompress_chunk(self, chunk_pos: int) -> Optional[bytes]:
        """对应 EBag::DecompressChunk — 将 chunk 数据解压到内存 (LRU 缓存)。"""
        cached = self._chunk_cache.get(chunk_pos)
        if cached is not None:
            self._chunk_cache.move_to_end(chunk_pos)
            return cached

        self._seek(chunk_pos)
        chunk_header = self._read_chunk_header()
        if chunk_header is None:
            return None

        raw_data = self._read_bytes(chunk_header.compressed_size)

        if chunk_header.compression == COMPRESSION_NONE:
            buffer = raw_data
        elif chunk_header.compression == COMPRESSION_BZ2:
            try:
                buffer = bz2.decompress(raw_data)
            except Exception as e:
                logger.error("bz2 decompress failed: %s", e)
                return None
        else:
            logger.error("unknown compression: %s", chunk_header.compression)
            return None

        self._chunk_cache[chunk_pos] = buffer
        while len(self._chunk_cache) > self._MAX_DECOMPRESSED_CHUNKS:
            self._chunk_cache.popitem(last=False)
        return buffer

    @staticmethod
    def _read_msg_data_header_from_buffer(
        buffer: bytes, offset: int
    ) -> Tuple[Optional[Dict[str, bytes]], int, int]:
        """
        从 buffer 中读取 message data header。

        对应 EBag::ReadMessageDataHeaderFromBuffer

        Returns: (header_dict, data_size, bytes_read)
        """
        if offset + 4 > len(buffer):
            return None, 0, 0

        header_len = struct.unpack_from("<I", buffer, offset)[0]
        pos = offset + 4

        if pos + header_len > len(buffer):
            return None, 0, 0

        header = parse_header(buffer[pos : pos + header_len])
        pos += header_len

        if pos + 4 > len(buffer):
            return None, 0, 0

        data_size = struct.unpack_from("<I", buffer, pos)[0]
        pos += 4

        bytes_read = pos - offset
        return header, data_size, bytes_read

    # ─── 内部: 基础 I/O ───
    def _read_header(self) -> Optional[Dict[str, bytes]]:
        """读取一个 header: 4 字节长度 + header 内容。"""
        raw = self._read_bytes(4)
        if not raw or len(raw) < 4:
            return None
        header_len = struct.unpack("<I", raw)[0]
        if header_len > 1024 * 1024:
            logger.error("header too long: %d", header_len)
            return None
        header_bytes = self._read_bytes(header_len)
        if not header_bytes:
            return None
        return parse_header(header_bytes)

    def _read_line(self) -> str:
        """读取一行文本 (到 \\n)。"""
        line = self._file.readline(1024)
        return line.decode("utf-8", "replace")

    def _read_bytes(self, n: int) -> bytes:
        return self._file.read(n)

    def _seek(self, pos: int, whence: int = 0):
        self._file.seek(pos, whence)

    def _tell(self) -> int:
        return self._file.tell()

"""ebag_parser - protobuf FileDescriptorSet 工具。

从 ebag 的 msg_def 字段中提取 FileDescriptorProto，构建 FileDescriptorSet，
并据此动态生成 protobuf 消息类。仅依赖 Python 标准库 + protobuf。
"""

from typing import Any

# 模块级缓存: 避免重复创建 DescriptorPool
_msgclass_cache: dict = {}


def _read_varint(buf: bytes, pos: int) -> tuple:
    """读取 protobuf varint。"""
    result = 0
    shift = 0
    while pos < len(buf):
        byte = buf[pos]
        result |= (byte & 0x7F) << shift
        pos += 1
        if (byte & 0x80) == 0:
            break
        shift += 7
    return result, pos


def extract_descriptors(msg_def) -> list:
    """从 ebag 的 msg_def 中提取 FileDescriptorProto 列表。

    msg_def 使用自定义包装格式:
      field 1 (tag 0x0a, bytes): 序列化的 FileDescriptorProto
      field 2 (tag 0x12, bytes, repeated): 嵌套依赖
    """
    from google.protobuf.descriptor_pb2 import FileDescriptorProto

    if not msg_def:
        return []

    if isinstance(msg_def, str):
        data = msg_def.encode("latin-1")
    else:
        data = msg_def

    out = []

    def _extract(buf: bytes):
        pos = 0
        while pos < len(buf):
            if buf[pos] == 0x0a:
                pos += 1
                length, pos = _read_varint(buf, pos)
                if pos + length > len(buf):
                    break
                fdp = FileDescriptorProto()
                if fdp.ParseFromString(buf[pos:pos + length]):
                    out.append(fdp)
                pos += length
            elif buf[pos] == 0x12:
                pos += 1
                length, pos = _read_varint(buf, pos)
                if pos + length > len(buf):
                    break
                _extract(buf[pos:pos + length])
                pos += length
            else:
                break

    _extract(data)
    return out


def build_fds_data(fdps: list) -> bytes:
    """从 FileDescriptorProto 列表构建 FileDescriptorSet 二进制。"""
    from google.protobuf.descriptor_pb2 import FileDescriptorSet
    fds = FileDescriptorSet()
    for fdp in fdps:
        fds.file.append(fdp)
    return fds.SerializeToString()


def build_msgclass(fds_data: bytes, msg_type_name: str) -> Any:
    """根据 FileDescriptorSet 数据动态构建 protobuf 消息类。

    Args:
        fds_data: FileDescriptorSet 序列化的二进制
        msg_type_name: 完整消息类型名 (如 "package.MessageName")

    Returns:
        动态生成的 protobuf message class
    """
    cache_key = (hash(fds_data), msg_type_name)
    cached = _msgclass_cache.get(cache_key)
    if cached is not None:
        return cached

    from google.protobuf.descriptor_pb2 import FileDescriptorSet
    from google.protobuf.descriptor_pool import DescriptorPool
    from google.protobuf.message_factory import GetMessageClass

    fds = FileDescriptorSet()
    fds.ParseFromString(fds_data)
    pool = DescriptorPool()
    for fd in fds.file:
        pool.Add(fd)
    desc = pool.FindMessageTypeByName(msg_type_name)
    msg_class = GetMessageClass(desc)
    _msgclass_cache[cache_key] = msg_class
    return msg_class

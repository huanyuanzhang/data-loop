"""Lidar 点云组件 - PCD 读取 (PCD 原格式, 不再转 NPY)

为 video_handler / calib_handler / db3_parser 等下游点云消费方提供统一 PCD 读取接口
(保留全部点字段: xyz / intensity / 点时间戳等), 不再为 pcd -> npy 转换服务。

保留全部点字段 (xyz / intensity / 点时间戳等), 不得截断为 xyz。
典型 PCD FIELDS: x y z nsec_time sec_time intensity。
下游几何消费方已普遍使用 pts[:, :3]。

PCD 读取依赖:
    - 优先使用 pypcd4 (pip install pypcd4)
    - pypcd4 不可用时, 降级为纯 NumPy 实现 (支持 binary/binary_compressed/ascii)
"""

import os
import struct
from pathlib import Path

try:
    import numpy as np
except ImportError:
    np = None

try:
    import pypcd4
except ImportError:
    pypcd4 = None


# ---------------------------------------------------------------------------
# 纯 NumPy PCD 读取实现 (pypcd4 不可用时的降级方案)
# ---------------------------------------------------------------------------

def _parse_pcd_header(f):
    """解析 PCD 文件头, 返回 (header_dict, data_start_pos)

    健壮性增强:
      - 头长度上限 64 KB, 避免被错误的大量 binary 字节消耗
      - 限制最多读 200 行, 避免被异常文件打挂
      - DATA 行只接受 ascii/binary/binary_compressed, 其它值记录后兑底为 ascii
    """
    header = {}
    max_lines = 200
    max_header_bytes = 64 * 1024
    start_pos = f.tell()
    for _ in range(max_lines):
        pos = f.tell()
        if pos - start_pos > max_header_bytes:
            # header 过长, 跳出 (多为异常文件)
            break
        line = f.readline()
        if not line:
            break
        if isinstance(line, bytes):
            line = line.decode('ascii', errors='ignore').strip()
        else:
            line = line.strip()
        if not line:
            # 空行: 跳过
            # 若空行出现在 DATA 行之前且已积累足够 header 字段, 则认为是
            # header 结束 (被误记为完整); 跳出避免误吞数据
            if {'FIELDS', 'POINTS'}.issubset(header.keys()):
                break
            continue
        parts = line.split()
        if not parts:
            continue
        key = parts[0].upper()
        if key == 'DATA':
            # 仅接受标准 PCD DATA 值
            if len(parts) >= 2 and parts[1] in ('ascii', 'binary', 'binary_compressed'):
                header['DATA'] = parts[1]
            else:
                # DATA 行存在但值未知: 默认 ascii, 并跳出 (避免被错误数据污染)
                header['DATA'] = 'ascii'
            break
        header[key] = parts[1:]
    return header, f.tell()


def _build_dtype(header: dict):
    """根据 header 构造 numpy structured dtype"""
    fields = header.get('FIELDS', ['x', 'y', 'z'])
    sizes = [int(s) for s in header.get('SIZE', ['4'] * len(fields))]
    types = header.get('TYPE', ['F'] * len(fields))
    counts = [int(c) for c in header.get('COUNT', ['1'] * len(fields))]
    
    dtype_list = []
    for field, size, typ, count in zip(fields, sizes, types, counts):
        type_map = {
            ('F', 4): 'f4', ('F', 8): 'f8',
            ('U', 1): 'u1', ('U', 2): 'u2', ('U', 4): 'u4', ('U', 8): 'u8',
            ('I', 1): 'i1', ('I', 2): 'i2', ('I', 4): 'i4', ('I', 8): 'i8',
        }
        np_type = type_map.get((typ, size), f'f{size}')
        if count == 1:
            dtype_list.append((field, np_type))
        else:
            dtype_list.append((field, np_type, (count,)))
    return dtype_list, fields


def _probe_data_format(pcd_path: str, data_pos: int, expected_size: int) -> str:
    """启发式探测实际数据格式。

    在 header 之后读取一段样本字节, 统计 ASCII 字符比例,
    若非 ASCII 字节过多, 则强制当作 binary 处理, 避免
    np.loadtxt 在 binary 数据上报 UTF-8 错误。
    """
    try:
        with open(pcd_path, 'rb') as f:
            f.seek(data_pos)
            sample = f.read(min(8192, expected_size or 8192))
        if not sample:
            return 'ascii'
        # 统计非 ASCII 字节 (>= 0x80) 比例
        non_ascii = sum(1 for b in sample if b >= 0x80)
        return 'binary' if non_ascii / len(sample) > 0.05 else 'ascii'
    except OSError:
        return 'ascii'


def _read_pcd_numpy(pcd_path: str):
    """纯 NumPy 读取 PCD 文件, 返回 (array, fields)

    支持 binary / binary_compressed / ascii 格式。

    健壮性增强:
      - 启发式探测实际数据格式, 避免被错误标记为 ascii 的 binary 文件
        走 np.loadtxt 而报 UTF-8 错误
      - ASCII 分支用 np.genfromtxt(encoding="bytes") 代替 np.loadtxt,
        兑底 latin-1
      - 各分支独立 try/except, 失败返回 (None, ())
    """
    fields: list = []
    try:
        with open(pcd_path, 'rb') as f:
            header, data_pos = _parse_pcd_header(f)
            file_size = f.seek(0, 2)
            f.seek(data_pos)
            data_size = file_size - data_pos

        if not header:
            return None, ()

        dtype_list, fields = _build_dtype(header)
        if not fields:
            return None, ()
        dtype = np.dtype(dtype_list)

        data_type = header.get('DATA', 'ascii')

        # 启发式兑底: 期望字节数 = point_step * POINTS, 若实际字节数与之匹配
        # 且含非 ASCII 字符, 强制当作 binary (避免 ascii 标记下的 UTF-8 错误)
        try:
            n_points = int(header.get('POINTS', ['0'])[0])
            point_step = dtype.itemsize
            expected_size = n_points * point_step if n_points > 0 else 0
        except (ValueError, IndexError):
            n_points = 0
            expected_size = 0

        # 若被标记为 ascii 但实际数据看起来是 binary, 降级为 binary
        if data_type == 'ascii' and expected_size > 0 and data_size > 0:
            probed = _probe_data_format(pcd_path, data_pos, expected_size)
            if probed == 'binary':
                data_type = 'binary'

        if data_type == 'ascii':
            # ASCII 格式: 用 genfromtxt 代替 loadtxt, 避免 readline 报编码错误
            try:
                data = np.genfromtxt(
                    pcd_path, dtype=dtype, encoding='bytes',
                    invalid_raise=False,
                )
                if data.ndim == 0:
                    data = data.reshape(1)
                if data.size == 0:
                    return None, ()
            except (ValueError, TypeError, UnicodeDecodeError):
                # 兑底: latin-1 编码 (256 字节全合法, 不会报编码错误)
                try:
                    data = np.genfromtxt(
                        pcd_path, dtype=dtype, encoding='latin-1',
                        invalid_raise=False,
                    )
                    if data.ndim == 0:
                        data = data.reshape(1)
                    if data.size == 0:
                        return None, ()
                except Exception:
                    # 最终兑底: 尝试 binary 读取
                    data_type = 'binary'

        if data_type == 'binary':
            # binary 格式: 按 dtype 一次性解析
            try:
                with open(pcd_path, 'rb') as f:
                    f.seek(data_pos)
                    raw = f.read()
                data = np.frombuffer(raw, dtype=dtype)
                if data.size == 0:
                    return None, ()
            except (OSError, ValueError, TypeError):
                return None, ()
        elif data_type == 'binary_compressed':
            # binary_compressed 格式 (使用 lzf 压缩)
            try:
                import lzf
                with open(pcd_path, 'rb') as f:
                    f.seek(data_pos)
                    raw = f.read()
                if len(raw) < 8:
                    return None, ()
                compressed_size = struct.unpack('<I', raw[:4])[0]
                uncompressed_size = struct.unpack('<I', raw[4:8])[0]
                compressed_data = raw[8:8 + compressed_size]
                uncompressed = lzf.decompress(compressed_data, uncompressed_size)
                data = np.frombuffer(uncompressed, dtype=dtype)
            except ImportError:
                return None, ()
            except Exception:
                return None, ()

        if 'data' not in locals() or data is None or data.size == 0:
            return None, ()

        # 转为 (N, C) 数组
        if data.ndim == 0:
            data = data.reshape(1)
        try:
            result = np.column_stack([data[f].flatten() for f in fields])
        except (KeyError, ValueError, TypeError):
            return None, ()
        return result, tuple(fields)
    except Exception:
        return None, ()


# ---------------------------------------------------------------------------
# PCD 读取统一接口 (pypcd4 优先, NumPy 降级)
# ---------------------------------------------------------------------------

def _read_pcd(pcd_file: str):
    """读取 PCD 文件, 返回 (array, fields)

    优先使用 pypcd4, 不可用或失败时降级为纯 NumPy 实现。
    任一路径失败均返回 (None, ()) 而不向上抛异常, 调用方可安全处理。
    """
    if pypcd4 is not None:
        try:
            pc = pypcd4.PointCloud.from_path(pcd_file)
            fields = tuple(getattr(pc, "fields", ()) or ())
            arr = np.asarray(pc.numpy())
            if arr is None or arr.size == 0:
                return None, ()
            return arr, fields
        except Exception:
            # pypcd4 解析失败: 降级到纯 NumPy 实现
            try:
                return _read_pcd_numpy(pcd_file)
            except Exception:
                return None, ()
    try:
        return _read_pcd_numpy(pcd_file)
    except Exception:
        return None, ()


# ---------------------------------------------------------------------------
# PCD 坐标系变换: lidar 系 → 自车 (ego) 系
# ---------------------------------------------------------------------------

def _parse_pcd_header_simple(pcd_path: str):
    """解析 PCD 文件头, 返回 (header_dict, data_start_pos)

    header_dict 键: FIELDS/SIZE/TYPE/COUNT/POINTS/WIDTH/HEIGHT/VIEWPOINT/DATA
    值: 字符串列表 (header 行空格拆分后的剩余部分)
    """
    header = {}
    max_lines = 200
    max_header_bytes = 64 * 1024
    try:
        with open(pcd_path, 'rb') as f:
            start_pos = f.tell()
            for _ in range(max_lines):
                pos = f.tell()
                if pos - start_pos > max_header_bytes:
                    break
                line = f.readline()
                if not line:
                    break
                if isinstance(line, bytes):
                    line = line.decode('ascii', errors='ignore').strip()
                else:
                    line = line.strip()
                if not line:
                    if {'FIELDS', 'POINTS'}.issubset(header.keys()):
                        break
                    continue
                parts = line.split()
                if not parts:
                    continue
                key = parts[0].upper()
                if key == 'DATA':
                    if len(parts) >= 2 and parts[1] in (
                            'ascii', 'binary', 'binary_compressed'):
                        header['DATA'] = parts[1]
                    else:
                        header['DATA'] = 'ascii'
                    break
                header[key] = parts[1:]
            data_start_pos = f.tell()
    except OSError:
        return None, 0
    return header, data_start_pos


def _build_dtype_from_header(header: dict):
    """从 PCD header 构造 numpy structured dtype, 返回 (dtype, fields_list)"""
    fields = header.get('FIELDS', ['x', 'y', 'z'])
    sizes = [int(s) for s in header.get('SIZE', ['4'] * len(fields))]
    types = header.get('TYPE', ['F'] * len(fields))
    counts = [int(c) for c in header.get('COUNT', ['1'] * len(fields))]

    dtype_list = []
    for field, size, typ, count in zip(fields, sizes, types, counts):
        type_map = {
            ('F', 4): 'f4', ('F', 8): 'f8',
            ('U', 1): 'u1', ('U', 2): 'u2', ('U', 4): 'u4', ('U', 8): 'u8',
            ('I', 1): 'i1', ('I', 2): 'i2', ('I', 4): 'i4', ('I', 8): 'i8',
        }
        np_type = type_map.get((typ, size), f'f{size}')
        if count == 1:
            dtype_list.append((field, np_type))
        else:
            dtype_list.append((field, np_type, (count,)))
    return np.dtype(dtype_list), fields


def _read_pcd_binary_raw(pcd_path: str):
    """读取 binary PCD 文件, 返回 (raw_bytes, structured_array, header)

    失败返回 (None, None, None)
    """
    try:
        header, data_pos = _parse_pcd_header_simple(pcd_path)
        if not header or header.get('DATA') != 'binary':
            return None, None, None
        dtype, fields = _build_dtype_from_header(header)
        with open(pcd_path, 'rb') as f:
            f.seek(data_pos)
            raw = f.read()
        arr = np.frombuffer(raw, dtype=dtype)
        if arr.size == 0:
            return None, None, None
        return raw, arr, header
    except Exception:
        return None, None, None


def _write_pcd_binary(pcd_path: str, header: dict, data: np.ndarray) -> None:
    """将 structured array 写回 binary PCD 文件 (原子替换)"""
    tmp_path = pcd_path + ".tmp"
    fields = header.get('FIELDS', ['x', 'y', 'z'])
    sizes = header.get('SIZE', ['4'] * len(fields))
    types = header.get('TYPE', ['F'] * len(fields))
    counts = header.get('COUNT', ['1'] * len(fields))
    height = header.get('HEIGHT', ['1'])
    viewpoint = header.get('VIEWPOINT', ['0', '0', '0', '1', '0', '0', '0'])
    n_points = len(data)

    with open(tmp_path, 'wb') as f:
        lines = [
            "# .PCD v0.7 - Point Cloud Data (PCD) v0.7 format",
            "VERSION 0.7",
            "FIELDS " + " ".join(fields),
            "SIZE " + " ".join(sizes),
            "TYPE " + " ".join(types),
            "COUNT " + " ".join(counts),
            f"WIDTH {n_points}",
            f"HEIGHT {' '.join(height)}",
            "VIEWPOINT " + " ".join(viewpoint),
            f"POINTS {n_points}",
            "DATA binary",
        ]
        for line in lines:
            f.write((line + "\n").encode('ascii'))
        f.write(data.tobytes())
    os.replace(tmp_path, pcd_path)


def _transform_one_pcd_to_ego(pcd_path: str, T: np.ndarray) -> bool:
    """变换单个 PCD 文件坐标 (lidar→ego), 就地覆盖。成功返回 True"""
    raw, arr, header = _read_pcd_binary_raw(pcd_path)
    if arr is None:
        return False

    fields = header.get('FIELDS', [])
    try:
        xi = fields.index('x')
        yi = fields.index('y')
        zi = fields.index('z')
    except ValueError:
        return False

    R = T[:3, :3]
    t = T[:3, 3:4]

    # 提取 xyz → float64 计算 → 写回原 dtype
    orig_dt = arr.dtype[fields[xi]]
    xyz = np.column_stack([
        arr[fields[xi]].astype(np.float64),
        arr[fields[yi]].astype(np.float64),
        arr[fields[zi]].astype(np.float64),
    ]).T  # (3, N)
    xyz_ego = (R @ xyz + t).astype(np.float64)

    # 就地修改 structured array 的 xyz 字段
    arr = arr.copy()
    arr[fields[xi]] = xyz_ego[0].astype(orig_dt)
    arr[fields[yi]] = xyz_ego[1].astype(orig_dt)
    arr[fields[zi]] = xyz_ego[2].astype(orig_dt)

    _write_pcd_binary(pcd_path, header, arr)
    return True


def transform_clip_pcds_lidar_to_ego(clip_dir: str, meta: dict,
                                     tag: str = "") -> tuple:
    """将 clip 下所有 lidar PCD 从 lidar 坐标系变换到自车坐标系 (就地覆盖)。

    根据 meta.json 中 calibration.lidars 的外参, 对每个 lidar 目录下
    的 PCD 文件应用 lidar→ego 变换矩阵。

    :param clip_dir: clip 本地目录
    :param meta:     meta.json 内容 dict (需含 calibration.lidars)
    :param tag:      日志标签
    :return: (transformed_count, error)
    """
    import logging
    _logger = logging.getLogger(__name__)

    data_root = Path(clip_dir)
    calib = meta.get("calibration") or {}
    lidars = calib.get("lidars") or {}
    if not lidars:
        return 0, None

    total_transformed = 0
    total_errors = 0

    for lidar_name, lidar_entry in lidars.items():
        if not isinstance(lidar_entry, dict):
            continue
        ext = lidar_entry.get("extrinsic_param") or {}
        if "rotation" not in ext or "translation" not in ext:
            continue

        # 构造 lidar→ego 变换矩阵 (与 video_handler._pose_matrix_ypr 一致)
        try:
            from scipy.spatial.transform import Rotation as _R
            yaw, pitch, roll = np.asarray(
                ext["rotation"], dtype=np.float64).reshape(3,)
            trans = np.asarray(
                ext["translation"], dtype=np.float64).reshape(3,)
            R_mat = _R.from_euler(
                "ZYX", [yaw, pitch, roll], degrees=False
            ).as_matrix().astype(np.float64)
            T = np.eye(4, dtype=np.float64)
            T[:3, :3] = R_mat
            T[:3, 3] = trans
        except ImportError:
            _logger.warning(
                "[%s] scipy 不可用, 无法构造 lidar→ego 变换矩阵, "
                "跳过 PCD 坐标变换", tag)
            return 0, "scipy 不可用"

        # 定位 sensor 目录
        sensor_dir = data_root / lidar_name
        if not sensor_dir.is_dir() and lidar_name.endswith("_real"):
            sensor_dir = data_root / lidar_name[:-5]
        if not sensor_dir.is_dir():
            _logger.info("[%s] lidar 目录不存在, 跳过: %s", tag, sensor_dir)
            continue

        pcd_files = sorted(
            p for p in sensor_dir.glob("*.pcd")
            if not p.name.startswith("_"))
        if not pcd_files:
            _logger.info("[%s] lidar 目录无 PCD 文件, 跳过: %s",
                         tag, sensor_dir)
            continue

        n_ok = 0
        n_err = 0
        for pcd_file in pcd_files:
            try:
                if _transform_one_pcd_to_ego(str(pcd_file), T):
                    n_ok += 1
                else:
                    n_err += 1
            except Exception as e:
                _logger.warning("[%s] PCD 变换失败 %s: %s",
                                tag, pcd_file, e)
                n_err += 1

        _logger.info(
            "[%s] lidar→ego 变换: %s %d/%d 个 PCD",
            tag, lidar_name, n_ok, len(pcd_files))
        total_transformed += n_ok
        total_errors += n_err

    err_msg = None
    if total_errors > 0:
        err_msg = f"{total_errors} 个 PCD 变换失败"
    _logger.info(
        "[%s] PCD 坐标变换完成: %d 个成功, %s",
        tag, total_transformed, err_msg or "无错误")
    return total_transformed, err_msg

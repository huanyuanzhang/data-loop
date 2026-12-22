"""视频生成组件 - frames JSON -> 单个投影模式视频
(参考 gt_web_8769/script/dw_data_tools/_nn_video_impl.py 的投影模式)

核心逻辑:
    - 每个 clip 只生成一个视频: {数据根目录}/{数据根目录名}.mp4
    - 数据根目录存在 meta.json 标定时启用投影模式:
      * 相机图缩放到 640x360, 按标定把 ego 点云投影叠加 (JET 深度着色)
      * 按相机选择最匹配的 lidar, 避免多路异步点云叠加错位
      * 左侧追加 BEV 鸟瞰面板 (全量点云 + 距离环 + 自车)
    - 无 meta.json 标定时降级为纯相机宫格模式 (缺失涂黑)
    - cv2.VideoWriter + mp4v 编码; mp4v 打不开时降级 XVID .avi
    - is_valid_video: VideoCapture 能读到一帧即视为有效
    - 已存在有效视频时跳过 (断点续跑)
    - 生成后校验文件存在且 >=256 字节, 过小视为损坏
"""

import json
import logging
import os
from pathlib import Path

from gt_push_prehandle.common.clip_layout import resolve_data_root

logger = logging.getLogger(__name__)

try:
    import cv2
    import numpy as np
except ImportError:
    cv2 = None
    np = None

try:
    from scipy.spatial.transform import Rotation as R
except ImportError:
    R = None

try:
    import pypcd4
except ImportError:
    pypcd4 = None

# 导入 PCD 读取降级实现 (pypcd4 不可用时使用纯 NumPy)
from gt_push_prehandle.common.pcd_reader import _read_pcd

TARGET_CAMERA_SIZE = (640, 360)  # (w, h) 单相机画格尺寸
BEV_SIZE = (600, 300)            # (h, w) BEV 面板尺寸
GRID_COLS = 3                    # 宫格列数
MIN_VIDEO_SIZE = 256             # 小于该字节视为损坏
IMAGE_EXTS = (".jpg", ".jpeg", ".png")
MAX_PROJECT_POINTS = 20000       # 单相机最大投影点数
BEV_RANGE = {"front": 150.0, "back": 100.0, "left": 50.0, "right": 50.0}

# 相机画格布局顺序 (左前/前/右前, 左后/前广角/右后, 左短焦/前短焦/右短焦)
CAMERA_ORDER = [
    "leftfront_wide_camera", "front_long_camera", "rightfront_wide_camera",
    "leftrear_wide_camera", "front_wide_camera", "rightrear_wide_camera",
    "left_short_camera", "front_short_camera", "right_short_camera",
]

# 相机 -> 候选 lidar (按优先级), 投影时只取最匹配的一路点云
CAMERA_LIDAR_NAME_FALLBACKS = {
    "front_long_camera": ["front_long_lidar_real", "front_long_lidar"],
    "front_wide_camera": ["front_long_lidar_real", "front_long_lidar", "front_short_lidar_real"],
    "front_short_camera": ["front_long_lidar_real", "front_short_lidar_real", "front_long_lidar"],
    "leftfront_wide_camera": ["leftfront_lidar_real", "left_lidar_real", "left_lidar"],
    "rightfront_wide_camera": ["rightfront_lidar_real", "right_lidar_real", "right_lidar"],
    "leftrear_wide_camera": ["leftrear_lidar_real", "left_lidar_real", "left_lidar"],
    "rightrear_wide_camera": ["rightrear_lidar_real", "right_lidar_real", "right_lidar"],
    "left_short_camera": ["left_lidar_real", "left_lidar", "leftfront_lidar_real"],
    "right_short_camera": ["right_lidar_real", "right_lidar", "rightfront_lidar_real"],
}


def is_valid_video(path) -> bool:
    """文件存在且 VideoCapture 能读到一帧即视为有效视频"""
    if not path or not os.path.exists(path):
        return False
    try:
        cap = cv2.VideoCapture(str(path))
        ok, _ = cap.read()
        cap.release()
        return ok
    except Exception:
        return False


def _is_camera_key(key: str) -> bool:
    return "camera" in key.lower() and not key.startswith("_")


def _is_lidar_key(key: str) -> bool:
    return "lidar" in key.lower() and not key.startswith("_")


def _resolve_sensor_path(data_root: Path, sensor_key: str, filename: str,
                         exts=IMAGE_EXTS):
    """解析 sensors 值对应的文件路径: 优先 {sensor_key}/{filename},
    filename 含相对路径时直接拼数据根目录; 扩展名兜底替换
    """
    if not filename:
        return None
    candidates = [data_root / sensor_key / filename]
    if os.sep in filename or "/" in filename:
        candidates.append(data_root / filename)
    for p in candidates:
        if p.is_file():
            return p
    stem = os.path.splitext(filename)[0]
    for ext in exts:
        for base in (data_root / sensor_key, data_root):
            p = base / (stem + ext)
            if p.is_file():
                return p
    return None


def _make_black_image(size=TARGET_CAMERA_SIZE):
    return np.zeros((size[1], size[0], 3), dtype=np.uint8)


def _draw_cell(img, label: str):
    """画格左上角叠加相机名标签 (黑描边 + 黄字)"""
    org = (12, 40)
    cv2.putText(img, label, org, cv2.FONT_HERSHEY_SIMPLEX,
                0.7, (0, 0, 0), 4, cv2.LINE_AA)
    cv2.putText(img, label, org, cv2.FONT_HERSHEY_SIMPLEX,
                0.7, (0, 255, 255), 2, cv2.LINE_AA)
    return img


def _compose_grid(cells: list, n_cols: int = GRID_COLS):
    """将画格列表拼成 n_cols 列宫格, 不足补黑格"""
    rows = []
    for i in range(0, len(cells), n_cols):
        row = cells[i:i + n_cols]
        while len(row) < n_cols:
            row.append(_make_black_image())
        rows.append(np.hstack(row))
    return np.vstack(rows)


def _sort_cam_keys(cam_keys) -> list:
    """按 CAMERA_ORDER 布局顺序排序, 未知相机按字典序排在后面"""
    order_idx = {name: i for i, name in enumerate(CAMERA_ORDER)}
    return sorted(cam_keys, key=lambda k: (order_idx.get(k, len(CAMERA_ORDER)), k))


# ------------------------- 标定与坐标变换 -------------------------

def _pose_matrix_ypr(rotation, translation) -> "np.ndarray":
    """yaw-pitch-roll (弧度, 内禀 Z-Y-X) + 平移 -> 4x4 位姿矩阵"""
    yaw, pitch, roll = np.asarray(rotation, dtype=np.float32).reshape(3,)
    trans = np.asarray(translation, dtype=np.float32).reshape(3,)
    T = np.eye(4, dtype=np.float32)
    T[:3, :3] = R.from_euler("ZYX", [yaw, pitch, roll],
                             degrees=False).as_matrix().astype(np.float32)
    T[:3, 3] = trans
    return T


def _adaptive_distortion(dist, model: str) -> "np.ndarray":
    """按相机模型自适应截取畸变系数: 鱼眼取 4; pinhole/rational 按长度
    取 8/5/4, 避免硬编码截断丢失高阶项造成近场投影偏差
    """
    dist = np.asarray(dist, dtype=np.float64).reshape(-1)
    if model.upper() in ("EQUIDISTANT", "FISHEYE", "KANNALA_BRANDT"):
        if dist.size >= 4:
            return dist[:4]
        return np.zeros(4, dtype=np.float64)
    if dist.size >= 8:
        return dist[:8]
    if dist.size >= 5:
        return dist[:5]
    if dist.size >= 4:
        return dist[:4]
    return np.concatenate([dist, np.zeros(4 - dist.size, dtype=np.float64)])


def _load_meta_calibration(data_root: Path):
    """读取 meta.json 标定。返回 (cam_calibs, lidar_calibs, in_vehicle) 或 (None, None, False)

    优先数据根目录 meta.json, 兼容 calibration/meta.json 历史位置
    """
    meta_path = data_root / "meta.json"
    if not meta_path.is_file():
        legacy = data_root / "calibration" / "meta.json"
        if legacy.is_file():
            meta_path = legacy
        else:
            return None, None, False
    try:
        with open(meta_path, "r", encoding="utf-8") as f:
            meta = json.load(f)
        calib = meta.get("calibration") or {}
        if not (calib.get("multi_cameras") or calib.get("lidars")):
            return None, None, False
    except Exception as e:
        logger.warning("meta.json 读取失败, 降级纯相机模式: %s", e)
        return None, None, False

    in_vehicle = bool(meta.get("lidar_in_vehicle_frame", False))
    tw, th = TARGET_CAMERA_SIZE

    cam_calibs = {}
    for cam_name, cam in (calib.get("multi_cameras") or {}).items():
        try:
            intr = cam["intrinsic_param"]
            fx, fy, cx, cy = intr["camera_intrinsics"]
            orig_w, orig_h = float(intr["width"]), float(intr["height"])
            sx, sy = tw / orig_w, th / orig_h
            K = np.array([[fx * sx, 0.0, cx * sx],
                          [0.0, fy * sy, cy * sy],
                          [0.0, 0.0, 1.0]], dtype=np.float64)
            raw_dist = intr.get("distortion_coeffcients",
                                intr.get("distortion_coefficients", []))
            model = str(intr.get("camera_model", "PINHOLE"))
            dist = _adaptive_distortion(raw_dist, model)
            # meta 外参为 camera -> ego 位姿, 投影需要 ego -> camera
            T_cam_ego = _pose_matrix_ypr(cam["extrinsic_param"]["rotation"],
                                         cam["extrinsic_param"]["translation"])
            cam_calibs[cam_name] = {
                "name": cam_name,
                "K": K,
                "dist": dist,
                "model": model.upper(),
                "T_ego_cam": np.linalg.inv(T_cam_ego).astype(np.float32),
            }
        except Exception as e:
            logger.warning("相机标定解析失败, 跳过 %s: %s", cam_name, e)

    lidar_calibs = {}
    for lidar_name, lidar in (calib.get("lidars") or {}).items():
        try:
            ext = lidar["extrinsic_param"]
            lidar_calibs[lidar_name] = {
                "T_lidar_ego": _pose_matrix_ypr(ext["rotation"], ext["translation"]),
                "translation": ext["translation"],
            }
        except Exception as e:
            logger.warning("lidar 标定解析失败, 跳过 %s: %s", lidar_name, e)

    if not cam_calibs or not lidar_calibs:
        return None, None, False
    return cam_calibs, lidar_calibs, in_vehicle


# ------------------------- 点云加载与投影 -------------------------

def _load_lidar_points(path: Path):
    """读取点云为 Nx>=3 数组 (pcd 优先, npy 兑底), 失败返回 None

    鉴于本项目已去除 PCD->NPY 转换, 实际产线中 .npy 不再生成,
    这里 pcd 是主路径. 兑底 npy 仅为兼容历史数据/调试场景.
    """
    try:
        if path.suffix == ".pcd":
            # 使用统一接口 (pypcd4 优先, NumPy 降级)
            arr, _ = _read_pcd(str(path))
        elif path.suffix == ".npy":
            # 历史产线遗留或调试场景下兑底使用
            arr = np.load(str(path))
        else:
            return None
        arr = np.asarray(arr)
        if arr.ndim != 2 or arr.shape[1] < 3:
            return None
        return arr[:, :3].astype(np.float32)
    except Exception:
        return None


def _resolve_lidar_calib_name(sensor_name: str, lidar_calibs: dict):
    """frame sensors 的 lidar 名 -> 标定名 (优先同名, 兜底去掉 _real 后缀)"""
    if sensor_name in lidar_calibs:
        return sensor_name
    if sensor_name.endswith("_real") and sensor_name[:-5] in lidar_calibs:
        return sensor_name[:-5]
    return None


def _collect_lidar_points(sensors: dict, data_root: Path, lidar_calibs: dict,
                          in_vehicle: bool):
    """按 sensors 中各 lidar 条目读取点云并统一到 ego 坐标系。
    返回 (points_by_sensor, all_points_ego)
    """
    points_by_sensor = {}
    all_points = []
    for sensor_name, filename in sensors.items():
        if not _is_lidar_key(sensor_name):
            continue
        calib_name = _resolve_lidar_calib_name(sensor_name, lidar_calibs)
        if calib_name is None:
            continue
        path = _resolve_sensor_path(data_root, sensor_name, filename,
                                    exts=(".pcd", ".npy"))
        if path is None:
            continue
        pts = _load_lidar_points(path)
        if pts is None or len(pts) == 0:
            continue
        entry = lidar_calibs[calib_name]
        if in_vehicle:
            # 数据已在车体坐标系, 仅剔除位于安装位置/原点的无效填充点
            trans = np.asarray(entry["translation"],
                               dtype=np.float32).reshape(1, 3)
            invalid = (np.all(np.abs(pts - trans) < 0.01, axis=1) |
                       np.all(np.abs(pts) < 0.01, axis=1))
            pts_ego = pts[~invalid]
        else:
            T = entry["T_lidar_ego"]
            pts_ego = (T[:3, :3] @ pts.T + T[:3, 3:4]).T.astype(np.float32)
        if len(pts_ego) == 0:
            continue
        points_by_sensor[sensor_name] = pts_ego
        all_points.append(pts_ego)
    if all_points:
        return points_by_sensor, np.concatenate(all_points, axis=0)
    return points_by_sensor, np.zeros((0, 3), dtype=np.float32)


def _select_lidar_for_camera(points_by_sensor: dict, cam_name: str,
                             all_points):
    """按候选优先级为该相机选择一路 lidar 点云, 都没有时用全量点云"""
    for lidar_name in CAMERA_LIDAR_NAME_FALLBACKS.get(cam_name, []):
        pts = points_by_sensor.get(lidar_name)
        if pts is not None and len(pts) > 0:
            return pts
    return all_points


def _project_points_to_image(points_ego, cam_calib: dict, image_shape):
    """ego 点 -> 图像像素 (带畸变), 返回图像内的 (u, v, depth) 或 (None,)*3"""
    if points_ego is None or len(points_ego) == 0:
        return None, None, None
    ext = cam_calib["T_ego_cam"]
    cam_pts = (ext[:3, :3] @ points_ego.T + ext[:3, 3:4]).T
    z = cam_pts[:, 2]
    front_mask = z > 1e-3
    if not np.any(front_mask):
        return None, None, None
    cam_pts = cam_pts[front_mask].astype(np.float64)
    z = z[front_mask]

    K = cam_calib["K"]
    dist = cam_calib["dist"]
    zero_rvec = np.zeros((3, 1), dtype=np.float64)
    zero_tvec = np.zeros((3, 1), dtype=np.float64)
    try:
        if cam_calib["model"] in ("EQUIDISTANT", "FISHEYE", "KANNALA_BRANDT"):
            D = dist[:4].reshape(-1, 1)
            uv, _ = cv2.fisheye.projectPoints(
                cam_pts.reshape(-1, 1, 3), zero_rvec, zero_tvec, K, D)
        else:
            uv, _ = cv2.projectPoints(
                cam_pts.reshape(-1, 1, 3), zero_rvec, zero_tvec, K, dist)
    except cv2.error:
        # 畸变参数异常时退化为无畸变 pinhole 投影
        uvw = (K @ cam_pts.T).T
        uv = np.stack([uvw[:, 0] / uvw[:, 2], uvw[:, 1] / uvw[:, 2]], axis=1)
    uv = uv.reshape(-1, 2)
    u, v = uv[:, 0], uv[:, 1]

    h, w = image_shape[:2]
    img_mask = (u >= 0) & (u < w) & (v >= 0) & (v < h)
    if not np.any(img_mask):
        return None, None, None
    return u[img_mask], v[img_mask], z[img_mask]


def _overlay_lidar_points(image, points_ego, cam_calib: dict):
    """将点云按 JET 深度着色叠加到相机图"""
    if points_ego is None or len(points_ego) == 0:
        return image
    if len(points_ego) > MAX_PROJECT_POINTS:
        idx = np.random.choice(len(points_ego), size=MAX_PROJECT_POINTS,
                               replace=False)
        points_ego = points_ego[idx]
    u, v, depth = _project_points_to_image(points_ego, cam_calib, image.shape)
    if u is None or len(u) == 0:
        return image
    u = u.astype(np.int32)
    v = v.astype(np.int32)
    d_min = float(np.percentile(depth, 5))
    d_max = float(np.percentile(depth, 95))
    depth_norm = np.clip((depth - d_min) / max(d_max - d_min, 1e-6), 0.0, 1.0)
    lut = cv2.applyColorMap(np.arange(256, dtype=np.uint8),
                            cv2.COLORMAP_JET).reshape(-1, 3)
    image[v, u] = lut[(depth_norm * 255).astype(np.uint8)]
    return image


# ------------------------- BEV 鸟瞰面板 -------------------------

def _bev_xy_to_rc(x, y, front, back, left, right, H, W):
    """ego 平面坐标 (x 前, y 左) -> BEV 图像 (row, col), 车头朝上"""
    row = (front - x) / (front + back) * H
    col = (left - y) / (left + right) * W
    return row, col


def _draw_bev(points_ego, bev_range: dict):
    """黑底 BEV: 距离环 + 自车 + 点云 (白点, 轻微膨胀)"""
    front, back = bev_range["front"], bev_range["back"]
    left, right = bev_range["left"], bev_range["right"]
    H, W = BEV_SIZE
    img = np.zeros((H, W, 3), dtype=np.uint8)

    # 距离环: 20m~120m 每 10m 一圈
    theta = np.linspace(0.0, 2.0 * np.pi, 360, endpoint=False)
    for r_m in range(20, 121, 10):
        pts = []
        for x, y in zip(r_m * np.cos(theta), r_m * np.sin(theta)):
            row, col = _bev_xy_to_rc(float(x), float(y), front, back,
                                     left, right, H, W)
            pts.append((int(col), int(row)))
        cv2.polylines(img, [np.array(pts, dtype=np.int32).reshape(-1, 1, 2)],
                      isClosed=True, color=(100, 100, 100), thickness=1,
                      lineType=cv2.LINE_AA)

    # 点云
    if points_ego is not None and len(points_ego) > 0:
        x = points_ego[:, 0]
        y = points_ego[:, 1]
        mask = ((x >= -back) & (x <= front) & (y >= -right) & (y <= left))
        pts = points_ego[mask]
        if len(pts) > 0:
            row = ((front - pts[:, 0]) / (front + back) * H).astype(np.int32)
            col = ((left - pts[:, 1]) / (left + right) * W).astype(np.int32)
            valid = (row >= 0) & (row < H) & (col >= 0) & (col < W)
            mask_img = np.zeros((H, W), dtype=np.uint8)
            mask_img[row[valid], col[valid]] = 255
            kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (3, 3))
            img[cv2.dilate(mask_img, kernel) > 0] = (255, 255, 255)

    # 自车轮廓 (约 4.5m x 2.0m) + 前向箭头
    ego_l, ego_w = 4.5, 2.0
    ego_poly = []
    for ex, ey in [(ego_l / 2, ego_w / 2), (ego_l / 2, -ego_w / 2),
                   (-ego_l / 2, -ego_w / 2), (-ego_l / 2, ego_w / 2)]:
        er, ec = _bev_xy_to_rc(ex, ey, front, back, left, right, H, W)
        ego_poly.append([ec, er])
    cv2.polylines(img, [np.array(ego_poly, dtype=np.int32)], isClosed=True,
                  color=(0, 0, 255), thickness=2)
    cr, cc = _bev_xy_to_rc(0, 0, front, back, left, right, H, W)
    fr, fc = _bev_xy_to_rc(ego_l / 2, 0, front, back, left, right, H, W)
    cv2.arrowedLine(img, (int(cc), int(cr)), (int(fc), int(fr)),
                    (0, 0, 255), 2, tipLength=0.4)
    return img


def _compose_canvas_with_bev(bev, camera_images: list):
    """左侧 BEV + 右侧相机宫格; BEV 高度缩放到与相机区域一致"""
    n_cols = GRID_COLS
    rows = []
    for i in range(0, len(camera_images), n_cols):
        row = camera_images[i:i + n_cols]
        while len(row) < n_cols:
            row.append(_make_black_image())
        rows.append(np.hstack(row))
    right = np.vstack(rows)

    bev_h, bev_w = bev.shape[:2]
    target_h = right.shape[0]
    bev = cv2.resize(bev, (max(1, int(bev_w * target_h / bev_h)), target_h))
    return np.hstack([bev, right])


# ------------------------- 帧渲染 -------------------------

def _load_frame_sensors(frame_file: Path, tag: str):
    try:
        with open(frame_file, "r", encoding="utf-8") as f:
            return (json.load(f).get("sensors") or {})
    except Exception as e:
        logger.warning("[%s] frame JSON 读取失败: %s - %s",
                       tag, frame_file.name, e)
        return None


def _render_frame_cameras_only(data_root: Path, sensors: dict, cam_keys: list):
    """纯相机宫格画布。全部相机缺图时返回 None"""
    cells = []
    has_image = False
    for cam in cam_keys:
        filename = sensors.get(cam)
        img = None
        if filename:
            img_path = _resolve_sensor_path(data_root, cam, filename)
            if img_path is not None:
                img = cv2.imread(str(img_path))
        if img is None:
            img = _make_black_image()
        else:
            has_image = True
            img = cv2.resize(img, TARGET_CAMERA_SIZE)
        cells.append(_draw_cell(img, cam))
    if not has_image:
        return None
    return _compose_grid(cells)


def _render_frame_projection(data_root: Path, sensors: dict, cam_keys: list,
                             cam_calibs: dict, lidar_calibs: dict,
                             in_vehicle: bool):
    """投影模式画布: 相机图叠加点云 + 左侧 BEV。全部相机缺图时返回 None"""
    points_by_sensor, all_points = _collect_lidar_points(
        sensors, data_root, lidar_calibs, in_vehicle)

    cells = []
    has_image = False
    for cam in cam_keys:
        filename = sensors.get(cam)
        img = None
        if filename:
            img_path = _resolve_sensor_path(data_root, cam, filename)
            if img_path is not None:
                img = cv2.imread(str(img_path))
        if img is None:
            img = _make_black_image()
        else:
            has_image = True
            img = cv2.resize(img, TARGET_CAMERA_SIZE)
            if cam in cam_calibs:
                cam_pts = _select_lidar_for_camera(
                    points_by_sensor, cam, all_points)
                img = _overlay_lidar_points(img, cam_pts, cam_calibs[cam])
        cells.append(_draw_cell(img, cam))
    if not has_image:
        return None

    bev = _draw_bev(all_points, BEV_RANGE)
    return _compose_canvas_with_bev(bev, cells)


# ------------------------- 主入口 -------------------------

def generate_videos(clip_dir: str, tag: str = "", fps: int = 10,
                    projection: bool = True) -> tuple:
    """按 frames JSON 生成单个视频 (投影模式优先, 无标定降级纯相机宫格)。

    :param fps:        输出视频帧率
    :param projection: 允许投影模式 (还需数据根目录存在 meta.json 标定)
    :return: (video_paths, error)  video_paths 最多一个元素
    """
    if cv2 is None or np is None:
        return [], "缺少 opencv/numpy 依赖: pip install opencv-python numpy"
    if projection and R is None:
        logger.warning("[%s] 缺少 scipy, 投影模式不可用, 降级纯相机宫格 "
                       "(pip install scipy)", tag)
        projection = False

    data_root = resolve_data_root(clip_dir)
    frames_dir = data_root / "frames"
    if not frames_dir.is_dir():
        logger.info("[%s] Step 7: 未找到 frames/ 目录, 跳过视频生成", tag)
        return [], None

    frame_files = sorted(p for p in frames_dir.glob("*.json")
                         if not p.name.startswith("_"))
    if not frame_files:
        logger.info("[%s] Step 7: frames/ 下无 JSON, 跳过视频生成", tag)
        return [], None

    out_path = data_root / f"{data_root.name}.mp4"
    avi_path = out_path.with_suffix(".avi")
    if is_valid_video(out_path) or is_valid_video(avi_path):
        existing = out_path if is_valid_video(out_path) else avi_path
        logger.info("[%s] Step 7: 跳过视频生成 (已有有效视频: %s)",
                    tag, existing.name)
        return [str(existing)], None

    # 汇总全部 frame 的相机条目, 按布局顺序排序保证宫格稳定
    cam_keys = set()
    for jf in frame_files:
        sensors = _load_frame_sensors(jf, tag)
        if sensors:
            cam_keys.update(k for k in sensors if _is_camera_key(k))
    cam_keys = _sort_cam_keys(sorted(cam_keys))
    if not cam_keys:
        logger.info("[%s] Step 7: frames JSON 中无相机条目, 跳过视频生成", tag)
        return [], None

    # 投影模式需要 meta.json 标定; 缺失时降级纯相机宫格
    cam_calibs, lidar_calibs, in_vehicle = None, None, False
    if projection:
        cam_calibs, lidar_calibs, in_vehicle = _load_meta_calibration(data_root)
        if cam_calibs is None:
            logger.info("[%s] 未找到 meta.json 标定, 降级纯相机宫格模式", tag)
    use_projection = cam_calibs is not None

    mode = "投影模式 (点云投影 + BEV)" if use_projection else "纯相机宫格模式"
    logger.info("[%s] Step 7: 生成视频 [%s], %d 帧 x %d 相机 (fps=%d) -> %s",
                tag, mode, len(frame_files), len(cam_keys), fps, out_path.name)

    writer = None
    video_out_path = out_path
    written = 0
    skipped_no_image = 0

    for i, jf in enumerate(frame_files, 1):
        sensors = _load_frame_sensors(jf, tag)
        if sensors is None:
            skipped_no_image += 1
            continue
        if use_projection:
            canvas = _render_frame_projection(
                data_root, sensors, cam_keys,
                cam_calibs, lidar_calibs, in_vehicle)
        else:
            canvas = _render_frame_cameras_only(data_root, sensors, cam_keys)
        if canvas is None:
            skipped_no_image += 1
            continue
        if writer is None:
            canvas_size = (canvas.shape[1], canvas.shape[0])  # (w, h)
            writer = cv2.VideoWriter(
                str(out_path), cv2.VideoWriter_fourcc(*"mp4v"),
                fps, canvas_size)
            if not writer.isOpened():
                writer.release()
                writer = cv2.VideoWriter(
                    str(avi_path), cv2.VideoWriter_fourcc(*"XVID"),
                    fps, canvas_size)
                if writer.isOpened():
                    video_out_path = avi_path
                    logger.warning("[%s] mp4v 无法打开, 已改用 XVID: %s",
                                   tag, avi_path.name)
                else:
                    writer.release()
                    return [], (f"VideoWriter 无法打开 "
                                f"(检查 ffmpeg/mp4v、路径权限): {out_path}")
        writer.write(canvas)
        written += 1
        if i % 50 == 0 or i == len(frame_files):
            logger.info("[%s] 视频渲染进度: %d/%d", tag, i, len(frame_files))

    if writer is not None:
        writer.release()
    if written == 0:
        return [], f"无可写帧 (无图帧 {skipped_no_image}), 未生成视频"

    size = os.path.getsize(video_out_path)
    if size < MIN_VIDEO_SIZE:
        return [], f"视频文件过小可能损坏: {video_out_path} ({size} bytes)"

    logger.info("[%s] 视频完成: %s (%d 帧, %d bytes, 无图跳过 %d)",
                tag, video_out_path, written, size, skipped_no_image)
    return [str(video_out_path)], None

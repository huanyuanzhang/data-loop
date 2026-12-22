from __future__ import annotations

import math

import numpy as np


DEFAULT_OVERLAP_RATIO_THRESHOLD = 0.6
DEFAULT_POINT_DISTANCE_THRESHOLD_METERS = 1.2
DEFAULT_BBOX_MARGIN_METERS = 2.5
DEFAULT_DEDUP_DISTANCE_THRESHOLD_METERS = 0.4
DEFAULT_DIRECTION_COSINE_THRESHOLD = 0.95


def _lane_category_key(lane_line):
    return (
        int(lane_line.get('type', 0) or 0),
        bool(lane_line.get('is_road_boundary', False)),
    )


def _bbox_close(points_a: np.ndarray, points_b: np.ndarray, margin: float) -> bool:
    min_a = np.min(points_a[:, :2], axis=0)
    max_a = np.max(points_a[:, :2], axis=0)
    min_b = np.min(points_b[:, :2], axis=0)
    max_b = np.max(points_b[:, :2], axis=0)
    return not (
        max_a[0] + margin < min_b[0]
        or max_b[0] + margin < min_a[0]
        or max_a[1] + margin < min_b[1]
        or max_b[1] + margin < min_a[1]
    )


def _pairwise_xy_distances(points_a: np.ndarray, points_b: np.ndarray) -> np.ndarray:
    deltas = points_a[:, None, :2] - points_b[None, :, :2]
    return np.linalg.norm(deltas, axis=2)


def _containment_ratio(points_a: np.ndarray, points_b: np.ndarray, distance_threshold: float) -> float:
    if len(points_a) == 0 or len(points_b) == 0:
        return 0.0
    if len(points_a) > len(points_b):
        points_a, points_b = points_b, points_a
    distances = _pairwise_xy_distances(points_a, points_b)
    return float(np.mean(np.min(distances, axis=1) <= distance_threshold))


def _orientation_direction(points: np.ndarray) -> np.ndarray:
    if len(points) < 2:
        return np.array([1.0, 0.0], dtype=np.float64)
    direction = points[-1, :2] - points[0, :2]
    norm = np.linalg.norm(direction)
    if norm >= 1e-6:
        return direction / norm

    centered = points[:, :2] - np.mean(points[:, :2], axis=0, keepdims=True)
    _, _, vh = np.linalg.svd(centered, full_matrices=False)
    direction = vh[0]
    norm = np.linalg.norm(direction)
    if norm < 1e-6:
        return np.array([1.0, 0.0], dtype=np.float64)
    return direction / norm


def _orient_points(points: np.ndarray, reference_points: np.ndarray) -> np.ndarray:
    if len(points) < 2 or len(reference_points) < 2:
        return points

    forward_score = (
        np.linalg.norm(points[0, :2] - reference_points[0, :2])
        + np.linalg.norm(points[-1, :2] - reference_points[-1, :2])
    )
    reverse_score = (
        np.linalg.norm(points[-1, :2] - reference_points[0, :2])
        + np.linalg.norm(points[0, :2] - reference_points[-1, :2])
    )
    return points if forward_score <= reverse_score else points[::-1]


def _dedup_sorted_points(points: np.ndarray, distance_threshold: float) -> np.ndarray:
    if len(points) <= 1:
        return points

    kept = [points[0]]
    for point in points[1:]:
        if np.linalg.norm(point[:2] - kept[-1][:2]) >= distance_threshold:
            kept.append(point)
    if len(kept) == 1 and len(points) > 1:
        kept.append(points[-1])
    return np.asarray(kept, dtype=np.float64)


def _merge_points(points_a: np.ndarray, points_b: np.ndarray, dedup_distance_threshold: float) -> np.ndarray:
    points_b = _orient_points(points_b, points_a)
    merged = np.vstack([points_a, points_b])
    direction = _orientation_direction(points_a)
    projections = merged[:, :2] @ direction
    order = np.argsort(projections)
    merged = merged[order]
    return _dedup_sorted_points(merged, dedup_distance_threshold)


def _clip_overlap_points(source_a, source_b):
    """Return source points that lie in the shared longitudinal clip interval."""
    if source_a['clip_id'] == source_b['clip_id']:
        return None, None

    overlap_start = max(source_a['start_distance_meters'], source_b['start_distance_meters'])
    overlap_end = min(source_a['end_distance_meters'], source_b['end_distance_meters'])
    if overlap_end <= overlap_start:
        return None, None

    def points_in_overlap(source):
        local_points = source['local_points']
        local_start = overlap_start - source['center_distance_meters']
        local_end = overlap_end - source['center_distance_meters']
        mask = (local_points[:, 0] >= local_start) & (local_points[:, 0] <= local_end)
        return source['points'][mask]

    return points_in_overlap(source_a), points_in_overlap(source_b)


def _clip_sources_match(
    lane_a,
    lane_b,
    overlap_ratio_threshold: float,
    point_distance_threshold: float,
    bbox_margin: float,
    direction_cosine_threshold: float,
) -> bool:
    for source_a in lane_a['_clip_merge_sources']:
        for source_b in lane_b['_clip_merge_sources']:
            points_a, points_b = _clip_overlap_points(source_a, source_b)
            if points_a is None or len(points_a) == 0 or len(points_b) == 0:
                continue
            if not _bbox_close(points_a, points_b, bbox_margin):
                continue
            direction_a = _orientation_direction(points_a)
            direction_b = _orientation_direction(points_b)
            if abs(float(np.dot(direction_a, direction_b))) < direction_cosine_threshold:
                continue
            if _containment_ratio(points_a, points_b, point_distance_threshold) >= overlap_ratio_threshold:
                return True
    return False


def _should_merge(
    lane_a,
    lane_b,
    overlap_ratio_threshold: float,
    point_distance_threshold: float,
    bbox_margin: float,
    direction_cosine_threshold: float,
) -> bool:
    if _lane_category_key(lane_a) != _lane_category_key(lane_b):
        return False

    clip_sources_a = lane_a.get('_clip_merge_sources')
    clip_sources_b = lane_b.get('_clip_merge_sources')
    if clip_sources_a is not None and clip_sources_b is not None:
        return _clip_sources_match(
            lane_a,
            lane_b,
            overlap_ratio_threshold,
            point_distance_threshold,
            bbox_margin,
            direction_cosine_threshold,
        )

    points_a = lane_a['points']
    points_b = lane_b['points']
    if len(points_a) == 0 or len(points_b) == 0:
        return False
    if not _bbox_close(points_a, points_b, bbox_margin):
        return False

    containment_ratio = _containment_ratio(points_a, points_b, point_distance_threshold)
    return containment_ratio >= overlap_ratio_threshold


def merge_overlapping_lane_instances(
    lane_lines_world,
    overlap_ratio_threshold: float = DEFAULT_OVERLAP_RATIO_THRESHOLD,
    point_distance_threshold: float = DEFAULT_POINT_DISTANCE_THRESHOLD_METERS,
    bbox_margin: float = DEFAULT_BBOX_MARGIN_METERS,
    dedup_distance_threshold: float = DEFAULT_DEDUP_DISTANCE_THRESHOLD_METERS,
    direction_cosine_threshold: float = DEFAULT_DIRECTION_COSINE_THRESHOLD,
):
    working = []
    for lane_line in lane_lines_world:
        if lane_line is None:
            continue
        points = np.asarray(lane_line.get('points', []), dtype=np.float64)
        if points.ndim != 2 or points.shape[0] == 0 or points.shape[1] < 2:
            continue
        if points.shape[1] == 2:
            points = np.column_stack([points, np.zeros(len(points), dtype=np.float64)])
        item = {
            **lane_line,
            'points': points[:, :3],
            'render_mode': 'polyline',
            'source': 'dataset_gt',
        }
        if 'clip_merge_source' in lane_line:
            item['_clip_merge_sources'] = [lane_line['clip_merge_source']]
        working.append(item)

    merged_any = True
    while merged_any:
        merged_any = False
        next_working = []
        used = set()
        for index, lane_line in enumerate(working):
            if index in used:
                continue
            current = dict(lane_line)
            for candidate_index in range(index + 1, len(working)):
                if candidate_index in used:
                    continue
                candidate = working[candidate_index]
                if not _should_merge(
                    current,
                    candidate,
                    overlap_ratio_threshold=overlap_ratio_threshold,
                    point_distance_threshold=point_distance_threshold,
                    bbox_margin=bbox_margin,
                    direction_cosine_threshold=direction_cosine_threshold,
                ):
                    continue
                current['points'] = _merge_points(
                    current['points'],
                    candidate['points'],
                    dedup_distance_threshold=dedup_distance_threshold,
                )
                if '_clip_merge_sources' in current and '_clip_merge_sources' in candidate:
                    current['_clip_merge_sources'].extend(candidate['_clip_merge_sources'])
                used.add(candidate_index)
                merged_any = True
            used.add(index)
            next_working.append(current)
        working = next_working

    for instance_id, lane_line in enumerate(working, start=1):
        lane_line['instance_id'] = instance_id
        lane_line['points'] = np.asarray(lane_line['points'], dtype=np.float64)
        lane_line.pop('_clip_merge_sources', None)
        lane_line.pop('clip_merge_source', None)
    return working
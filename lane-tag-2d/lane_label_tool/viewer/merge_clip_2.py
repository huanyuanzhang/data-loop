#!/usr/bin/env python3
"""Merge lane annotations from clip directories into aligned-map polylines.

Two annotations are merged when they have the same category and either share at
least ``min_overlap_meters`` of geometry (a point is shared when its nearest
point on the other annotation is within ``point_distance_meters``) or pass the
endpoint-bridge fallback for nearly collinear lines separated by a short
endpoint gap. In the overlap region only the later clip's points are kept.
"""

from __future__ import annotations

import argparse
import json
import math
from pathlib import Path

import numpy as np


def pixel_points_to_aligned(points_image: np.ndarray, transform: dict) -> np.ndarray:
	"""Convert clip-image pixel points to global aligned-map XY coordinates."""
	meters_per_pixel = float(transform.get('meters_per_pixel', 0.1))
	u_min = float(transform.get('u_min', transform.get('x_min', 0.0)))
	v_max = float(transform.get('v_max', transform.get('y_max', 0.0)))
	local_xy = np.column_stack([
		u_min + points_image[:, 0] * meters_per_pixel,
		v_max - points_image[:, 1] * meters_per_pixel,
	])

	if 'origin_xy' not in transform or 'rotation' not in transform:
		return local_xy
	origin_xy = np.asarray(transform['origin_xy'], dtype=np.float64)
	rotation = np.asarray(transform['rotation'], dtype=np.float64)
	return local_xy @ rotation + origin_xy


def lane_category(lane: dict) -> tuple:
	"""Return the complete lane semantic key used for merge eligibility.

	New annotations use the documented ``class``, ``subclass``, ``color`` and
	``orientation`` fields. Historic annotations have only numeric ``type`` and
	``color``; they remain isolated in an explicit legacy category namespace.
	"""
	semantic_class = lane.get('class')
	semantic_subclass = lane.get('subclass')
	semantic_color = lane.get('color')
	semantic_orientation = lane.get('orientation', 'forward')
	if (
		semantic_class in {'dash', 'solid'}
		and semantic_subclass in {'deceleration', 'diversion', 'other'}
		and semantic_color in {'white', 'yellow', 'other'}
	):
		return 'semantic', int(lane.get('type', 0) or 0), semantic_class, semantic_subclass, semantic_color, semantic_orientation
	return 'legacy', int(lane.get('type', 0) or 0), int(lane.get('legacy_color', lane.get('color', 0)) or 0), semantic_orientation


VALID_GROUP_TYPES = {'double-line', 'split', 'merge'}


def normalize_input_groups(payload: dict, clip_id: int, kind: str) -> list[dict]:
	"""Convert a clip-local ``group``/``groups`` array to source lane keys."""
	if kind == 'lane':
		groups = payload.get('lane_group', payload.get('group', payload.get('groups', [])))
		instances = payload.get('lane_instances', [])
	else:
		groups = payload.get('curb_group', [])
		instances = payload.get('curb_instances', [])
	valid_ids = {int(lane.get('instance_id', 0) or 0) for lane in instances}
	result = []
	for index, group in enumerate(groups if isinstance(groups, list) else [], start=1):
		if not isinstance(group, dict):
			continue
		group_type = str(group.get('type', '')).strip().lower()
		line_ids = [int(line_id) for line_id in group.get('line_ids', [])]
		if (
			group_type not in VALID_GROUP_TYPES
			or not line_ids
			or len(set(line_ids)) != len(line_ids)
			or any(line_id not in valid_ids for line_id in line_ids)
		):
			continue
		local_group_id = int(group.get('group_id', index) or index)
		result.append({
			'source_group_id': f'{kind}:{clip_id}:{local_group_id}',
			'type': group_type,
			'source_lane_keys': [f'{kind}:{clip_id}:{line_id}' for line_id in line_ids],
		})
	return result


def merge_output_groups(input_groups: list[dict], source_to_instance_id: dict[str, int]) -> list[dict]:
	"""Rebuild Groups through merged-line provenance and coalesce equivalents.

	Groups from adjacent clips are considered the same relation only after every
	member resolves through the geometric lane merge to the same final members.
	"""
	by_signature: dict[tuple, dict] = {}
	for group in input_groups:
		line_ids = sorted({source_to_instance_id[key] for key in group['source_lane_keys'] if key in source_to_instance_id})
		if not line_ids:
			continue
		signature = group['type'], tuple(line_ids)
		entry = by_signature.setdefault(signature, {
			'type': group['type'],
			'line_ids': line_ids,
			'source_group_ids': [],
		})
		entry['source_group_ids'].append(group['source_group_id'])
	output = []
	for group_id, entry in enumerate(sorted(by_signature.values(), key=lambda item: (item['type'], item['line_ids'])), start=1):
		output.append({'group_id': group_id, **entry})
	return output


def line_direction(points: np.ndarray) -> np.ndarray:
	"""Return a stable unit direction for a polyline, independent of point order."""
	if len(points) < 2:
		return np.array([1.0, 0.0], dtype=np.float64)
	direction = points[-1, :2] - points[0, :2]
	norm = float(np.linalg.norm(direction))
	if norm >= 1e-6:
		return direction / norm

	centered = points[:, :2] - np.mean(points[:, :2], axis=0, keepdims=True)
	_, _, right_vectors = np.linalg.svd(centered, full_matrices=False)
	direction = right_vectors[0]
	norm = float(np.linalg.norm(direction))
	return direction / norm if norm >= 1e-6 else np.array([1.0, 0.0], dtype=np.float64)


def resample_polyline(points: np.ndarray, spacing_meters: float) -> np.ndarray:
	"""Linearly resample a polyline at a fixed spacing while keeping both endpoints."""
	if len(points) < 2:
		return points.copy()
	segment_lengths = np.linalg.norm(np.diff(points[:, :2], axis=0), axis=1)
	cumulative_lengths = np.concatenate([[0.0], np.cumsum(segment_lengths)])
	total_length = float(cumulative_lengths[-1])
	if total_length < 1e-6:
		return points[:1].copy()

	sample_distances = np.arange(0.0, total_length, spacing_meters)
	if len(sample_distances) == 0 or total_length - sample_distances[-1] > 1e-6:
		sample_distances = np.append(sample_distances, total_length)
	segment_indices = np.searchsorted(cumulative_lengths, sample_distances, side='right') - 1
	segment_indices = np.clip(segment_indices, 0, len(points) - 2)
	segment_starts = cumulative_lengths[segment_indices]
	safe_lengths = np.maximum(segment_lengths[segment_indices], 1e-12)
	fractions = ((sample_distances - segment_starts) / safe_lengths)[:, None]
	return points[segment_indices] * (1.0 - fractions) + points[segment_indices + 1] * fractions


def endpoint_directions(points: np.ndarray, endpoint_length_meters: float) -> tuple[np.ndarray, np.ndarray]:
	"""Estimate tangents from the first and last fixed-length polyline segments."""
	if len(points) < 2:
		direction = line_direction(points)
		return direction, direction

	segment_lengths = np.linalg.norm(np.diff(points[:, :2], axis=0), axis=1)
	cumulative_lengths = np.concatenate([[0.0], np.cumsum(segment_lengths)])
	total_length = float(cumulative_lengths[-1])
	if total_length < 1e-6:
		direction = line_direction(points)
		return direction, direction

	sample_length = min(float(endpoint_length_meters), total_length)
	start_index = min(int(np.searchsorted(cumulative_lengths, sample_length, side='left')), len(points) - 1)
	end_index = max(int(np.searchsorted(cumulative_lengths, total_length - sample_length, side='right')) - 1, 0)

	start_direction = points[start_index, :2] - points[0, :2]
	end_direction = points[-1, :2] - points[end_index, :2]
	fallback = line_direction(points)
	start_norm = float(np.linalg.norm(start_direction))
	end_norm = float(np.linalg.norm(end_direction))
	return (
		start_direction / start_norm if start_norm >= 1e-6 else fallback,
		end_direction / end_norm if end_norm >= 1e-6 else fallback,
	)


def endpoint_direction_cosine(points_a: np.ndarray, points_b: np.ndarray, endpoint_length_meters: float) -> float:
	"""Return the best absolute cosine across the two endpoint tangents of each line."""
	directions_a = endpoint_directions(points_a, endpoint_length_meters)
	directions_b = endpoint_directions(points_b, endpoint_length_meters)
	return max(abs(float(np.dot(direction_a, direction_b))) for direction_a in directions_a for direction_b in directions_b)


def cache_lane_geometry(lane: dict, endpoint_direction_meters: float) -> None:
	"""Cache geometry reused by the merge candidate tests."""
	points = lane['points']
	comparison_points = lane['comparison_points']
	lane['comparison_aabb'] = np.concatenate([
		np.min(comparison_points[:, :2], axis=0),
		np.max(comparison_points[:, :2], axis=0),
	])
	lane['endpoint_tangents'] = endpoint_directions(points, endpoint_direction_meters)
	lane['main_direction'] = line_direction(points)


def nearest_distances(points_a: np.ndarray, points_b: np.ndarray) -> np.ndarray:
	"""Return nearest XY distances in B for every XY point in A without a huge matrix."""
	nearest = np.full(len(points_a), np.inf, dtype=np.float64)
	chunk_size = 512
	for start in range(0, len(points_b), chunk_size):
		chunk = points_b[start:start + chunk_size]
		deltas = points_a[:, None, :2] - chunk[None, :, :2]
		nearest = np.minimum(nearest, np.min(np.linalg.norm(deltas, axis=2), axis=1))
	return nearest


def bounding_boxes_close(aabb_a: np.ndarray, aabb_b: np.ndarray, margin_meters: float) -> bool:
	"""Fast rejection when two polylines cannot contain points within the margin."""
	return not (
		aabb_a[2] + margin_meters < aabb_b[0]
		or aabb_b[2] + margin_meters < aabb_a[0]
		or aabb_a[3] + margin_meters < aabb_b[1]
		or aabb_b[3] + margin_meters < aabb_a[1]
	)


def shared_overlap_length(
	points_a: np.ndarray,
	points_b: np.ndarray,
	point_distance_meters: float,
) -> float:
	"""Measure the longitudinal span of A points that are close to B.

	The shorter polyline is sampled, so a dense annotation cannot artificially
	dominate a sparse one. The returned value is in meters.
	"""
	reference, other = (points_a, points_b) if len(points_a) <= len(points_b) else (points_b, points_a)
	close_points = reference[nearest_distances(reference, other) <= point_distance_meters]
	if len(close_points) < 2:
		return 0.0
	direction = line_direction(reference)
	projections = close_points[:, :2] @ direction
	return float(np.max(projections) - np.min(projections))


def endpoint_bridgeable(
	lane_a: dict,
	lane_b: dict,
	bridge_max_gap_meters: float,
	bridge_lateral_meters: float,
	bridge_direction_cosine: float,
) -> tuple[bool, float]:
	"""Check whether two nearly collinear lines can join across an endpoint gap.

	Used as a fallback when the close-point overlap is below
	``min_overlap_meters`` but the lines are the same physical line annotated in
	two clips with a short shared span (or a small gap). The junction endpoints
	must be laterally collinear with the main direction and their endpoint
	tangents must agree more strictly than the main merge threshold.

	Returns ``(bridgeable, gap)`` where ``gap`` is the longitudinal separation
	of the junction endpoints along the main direction (negative when the
	projected spans overlap).
	"""
	points_a = lane_a['points'][:, :2]
	points_b = lane_b['points'][:, :2]
	if len(points_a) < 2 or len(points_b) < 2:
		return False, math.inf

	direction = lane_a['main_direction']
	endpoints_a = np.array([points_a[0], points_a[-1]])
	endpoints_b = np.array([points_b[0], points_b[-1]])
	proj_a = endpoints_a @ direction
	proj_b = endpoints_b @ direction
	a_lo, a_hi = float(np.min(proj_a)), float(np.max(proj_a))
	b_lo, b_hi = float(np.min(proj_b)), float(np.max(proj_b))

	if a_lo <= b_lo:
		junction_a_index = int(np.argmax(proj_a))
		junction_b_index = int(np.argmin(proj_b))
		gap = b_lo - a_hi
	else:
		junction_a_index = int(np.argmin(proj_a))
		junction_b_index = int(np.argmax(proj_b))
		gap = a_lo - b_hi
	if gap > bridge_max_gap_meters:
		return False, gap

	point_a = endpoints_a[junction_a_index]
	point_b = endpoints_b[junction_b_index]

	start_tangent_a, end_tangent_a = lane_a['endpoint_tangents']
	outward_a = end_tangent_a if junction_a_index == 1 else -start_tangent_a
	start_tangent_b, end_tangent_b = lane_b['endpoint_tangents']
	inward_b = start_tangent_b if junction_b_index == 0 else -end_tangent_b

	if float(np.dot(outward_a, inward_b)) < bridge_direction_cosine:
		return False, gap

	delta = point_b - point_a
	lateral = abs(float(delta[0] * direction[1] - delta[1] * direction[0]))
	if lateral > bridge_lateral_meters:
		return False, gap

	if gap > 0.0:
		# Allow twice the lateral tolerance to absorb gentle curvature across the gap.
		extrapolated_a = point_a + outward_a * gap
		if float(np.linalg.norm(extrapolated_a - point_b)) > 2.0 * bridge_lateral_meters:
			return False, gap
		extrapolated_b = point_b - inward_b * gap
		if float(np.linalg.norm(extrapolated_b - point_a)) > 2.0 * bridge_lateral_meters:
			return False, gap
	return True, gap


def should_merge(
	lane_a: dict,
	lane_b: dict,
	min_overlap_meters: float,
	point_distance_meters: float,
	direction_cosine_threshold: float,
	endpoint_direction_meters: float,
	bridge_max_gap_meters: float = 0.0,
	bridge_lateral_meters: float = 0.0,
	bridge_direction_cosine: float = 0.98,
) -> bool:
	"""Check category, geometric direction, and minimum close-point overlap length.

	When the close-point overlap is below ``min_overlap_meters``, two lines can
	still merge through the endpoint-bridge fallback (enabled when
	``bridge_max_gap_meters`` > 0) if their junction endpoints are collinear and
	the gap between them is small.
	"""
	if lane_category(lane_a) != lane_category(lane_b):
		return False

	points_a = lane_a['comparison_points']
	points_b = lane_b['comparison_points']
	if len(points_a) < 2 or len(points_b) < 2:
		return False

	direction_cosine = max(
		abs(float(np.dot(direction_a, direction_b)))
		for direction_a in lane_a['endpoint_tangents']
		for direction_b in lane_b['endpoint_tangents']
	)
	if direction_cosine < direction_cosine_threshold:
		return False
	aabb_margin = point_distance_meters
	if bridge_max_gap_meters > 0:
		aabb_margin = max(aabb_margin, bridge_max_gap_meters + bridge_lateral_meters)
	if not bounding_boxes_close(lane_a['comparison_aabb'], lane_b['comparison_aabb'], aabb_margin):
		return False

	overlap_length = shared_overlap_length(points_a, points_b, point_distance_meters)
	if overlap_length >= min_overlap_meters:
		return True
	if bridge_max_gap_meters <= 0:
		return False
	bridgeable, _ = endpoint_bridgeable(
		lane_a,
		lane_b,
		bridge_max_gap_meters,
		bridge_lateral_meters,
		bridge_direction_cosine,
	)
	return bridgeable


def orient_like(points: np.ndarray, reference: np.ndarray) -> np.ndarray:
	"""Reverse a polyline when that makes its endpoints agree with reference."""
	forward = np.linalg.norm(points[0, :2] - reference[0, :2]) + np.linalg.norm(points[-1, :2] - reference[-1, :2])
	reverse = np.linalg.norm(points[-1, :2] - reference[0, :2]) + np.linalg.norm(points[0, :2] - reference[-1, :2])
	return points if forward <= reverse else points[::-1]


def merge_points(
	points_a: np.ndarray,
	points_b: np.ndarray,
	dedup_distance_meters: float,
	point_distance_meters: float = 0.0,
	direction: np.ndarray | None = None,
) -> np.ndarray:
	"""Join two matching polylines.

	Points from ``points_a`` that fall inside the overlap with ``points_b`` are
	discarded so the shared region keeps only the later clip's samples. This
	avoids interleaved points that would produce a zigzag in the overlap.
	"""
	points_b = orient_like(points_b, points_a)
	direction = line_direction(points_a) if direction is None else direction

	if len(points_a) > 0 and len(points_b) > 0 and point_distance_meters > 0:
		keep_a = nearest_distances(points_a, points_b) > point_distance_meters
		points_a = points_a[keep_a]

	if len(points_a) == 0:
		combined = points_b
	elif len(points_b) == 0:
		combined = points_a
	else:
		combined = np.vstack([points_a, points_b])
	combined = combined[np.argsort(combined[:, :2] @ direction)]

	kept = [combined[0]]
	for point in combined[1:]:
		if np.linalg.norm(point[:2] - kept[-1][:2]) >= dedup_distance_meters:
			kept.append(point)
	return np.asarray(kept, dtype=np.float64)


def expanded_aabb_cells(aabb: np.ndarray, margin_meters: float, cell_size_meters: float) -> list[tuple[int, int]]:
	"""Return all uniform-grid cells touched by an AABB expanded by the merge margin."""
	minimum = aabb[:2] - margin_meters
	maximum = aabb[2:] + margin_meters
	epsilon = 1e-9
	min_x = math.floor((minimum[0] - epsilon) / cell_size_meters)
	max_x = math.floor((maximum[0] + epsilon) / cell_size_meters)
	min_y = math.floor((minimum[1] - epsilon) / cell_size_meters)
	max_y = math.floor((maximum[1] + epsilon) / cell_size_meters)
	return [
		(cell_x, cell_y)
		for cell_x in range(min_x, max_x + 1)
		for cell_y in range(min_y, max_y + 1)
	]


def build_lane_grid(working: list[dict], point_distance_meters: float, cell_size_meters: float) -> dict[tuple[int, int], list[int]]:
	"""Index lane AABBs so only spatially possible pairs reach exact geometry tests."""
	grid: dict[tuple[int, int], list[int]] = {}
	for index, lane in enumerate(working):
		for cell in expanded_aabb_cells(lane['comparison_aabb'], point_distance_meters, cell_size_meters):
			grid.setdefault(cell, []).append(index)
	return grid


def grid_candidate_indices(
	lane: dict,
	grid: dict[tuple[int, int], list[int]],
	point_distance_meters: float,
	cell_size_meters: float,
) -> set[int]:
	"""Get all lane indices whose expanded AABB can overlap this lane's AABB."""
	return {
		index
		for cell in expanded_aabb_cells(lane['comparison_aabb'], point_distance_meters, cell_size_meters)
		for index in grid.get(cell, [])
	}


def source_clips(lane: dict) -> set[int]:
	"""Return the set of clip IDs represented by a lane's source keys."""
	clips = set()
	for key in lane.get('source_keys', []):
		if isinstance(key, str) and len(parts := key.split(':')) >= 2:
			try:
				clips.add(int(parts[1]))
			except ValueError:
				pass
	return clips


def merge_lane_group(
	lanes: list[dict],
	min_overlap_meters: float,
	point_distance_meters: float,
	direction_cosine_threshold: float,
	endpoint_direction_meters: float,
	dedup_distance_meters: float,
	comparison_spacing_meters: float,
	bridge_max_gap_meters: float = 0.0,
	bridge_lateral_meters: float = 0.0,
	bridge_direction_cosine: float = 0.98,
) -> list[dict]:
	"""Merge one type group using a conservative lane-level spatial grid.

	Only lanes from different source clips are allowed to merge, so fragments
	within the same clip are never combined.
	"""
	working = [dict(lane) for lane in lanes]
	grid_cell_size_meters = 20.0
	candidate_margin = point_distance_meters
	if bridge_max_gap_meters > 0:
		candidate_margin = max(candidate_margin, bridge_max_gap_meters + bridge_lateral_meters)
	changed = True
	while changed:
		changed = False
		grid = build_lane_grid(working, candidate_margin, grid_cell_size_meters)
		consumed: set[int] = set()
		next_lanes: list[dict] = []
		for index, lane in enumerate(working):
			if index in consumed:
				continue
			current = dict(lane)
			current_clips = source_clips(current)
			checked_candidates: set[int] = set()
			while True:
				candidate_indices = sorted(
					candidate_index
					for candidate_index in grid_candidate_indices(
						current, grid, candidate_margin, grid_cell_size_meters,
					)
					if candidate_index > index
					and candidate_index not in consumed
					and candidate_index not in checked_candidates
					and source_clips(working[candidate_index]).isdisjoint(current_clips)
				)
				if not candidate_indices:
					break
				best_score = 0.0
				best_index = None
				for candidate_index in candidate_indices:
					checked_candidates.add(candidate_index)
					candidate = working[candidate_index]
					if not source_clips(candidate).isdisjoint(current_clips):
						continue
					if not should_merge(
							current,
							candidate,
							min_overlap_meters,
							point_distance_meters,
							direction_cosine_threshold,
							endpoint_direction_meters,
							bridge_max_gap_meters,
							bridge_lateral_meters,
							bridge_direction_cosine,
						):
						continue
					overlap = shared_overlap_length(
						current['comparison_points'][:, :2],
						candidate['comparison_points'][:, :2],
						point_distance_meters,
					)
					if overlap >= min_overlap_meters:
						score = overlap
					else:
						# Endpoint-bridge candidates: keep scores below any genuine
						# overlap so overlap merges always win; smaller gap wins.
						_, gap = endpoint_bridgeable(
							current,
							candidate,
							bridge_max_gap_meters,
							bridge_lateral_meters,
							bridge_direction_cosine,
						)
						score = 1e-3 * max(0.0, bridge_max_gap_meters - gap)
					if score > best_score:
						best_score = score
						best_index = candidate_index
				if best_index is None:
					break
				candidate = working[best_index]
				current['points'] = merge_points(
					current['points'],
					candidate['points'],
					dedup_distance_meters,
					point_distance_meters,
					current['main_direction'],
				)
				current['comparison_points'] = resample_polyline(current['points'], comparison_spacing_meters)
				current['source_keys'] = set(current['source_keys']) | set(candidate['source_keys'])
				current_clips = source_clips(current)
				cache_lane_geometry(current, endpoint_direction_meters)
				consumed.add(best_index)
				changed = True
			consumed.add(index)
			next_lanes.append(current)
		working = next_lanes
	return working


def merge_lanes(
	lanes: list[dict],
	min_overlap_meters: float,
	point_distance_meters: float,
	direction_cosine_threshold: float,
	endpoint_direction_meters: float,
	dedup_distance_meters: float,
	comparison_spacing_meters: float,
	bridge_max_gap_meters: float = 0.0,
	bridge_lateral_meters: float = 0.0,
	bridge_direction_cosine: float = 0.98,
) -> list[dict]:
	"""Merge same-type lanes while skipping spatially impossible candidate pairs."""
	lanes_by_type: dict[tuple, list[dict]] = {}
	for source_index, source_lane in enumerate(lanes):
		lane = dict(source_lane)
		lane['_source_order'] = source_index
		cache_lane_geometry(lane, endpoint_direction_meters)
		lanes_by_type.setdefault(lane_category(lane), []).append(lane)

	working = []
	for type_lanes in lanes_by_type.values():
		working.extend(merge_lane_group(
			type_lanes,
			min_overlap_meters,
			point_distance_meters,
			direction_cosine_threshold,
			endpoint_direction_meters,
			dedup_distance_meters,
			comparison_spacing_meters,
			bridge_max_gap_meters,
			bridge_lateral_meters,
			bridge_direction_cosine,
		))
	working.sort(key=lambda lane: lane['_source_order'])

	for instance_id, lane in enumerate(working, start=1):
		lane['instance_id'] = instance_id
		for key in ('comparison_points', 'comparison_aabb', 'endpoint_tangents', 'main_direction', '_source_order'):
			lane.pop(key, None)
	return working


def build_global2ego_matrix(aligned_map_to_world: dict, source_frame: dict) -> np.ndarray:
	"""Build a column-vector homogeneous transform from aligned map to ego.

	The input metadata uses row-vector transforms:
	  world_xy = aligned_xy @ aligned_map_to_world.rotation + start_xy
	  ego_xyz = (world_xyz - world_translation) @ world_rotation
	The returned 4x4 matrix follows the conventional column-vector form:
	  ego_h = global2ego @ aligned_h
	"""
	start_xy = np.asarray(aligned_map_to_world['start_xy'], dtype=np.float64)
	aligned_to_world_rotation = np.asarray(aligned_map_to_world['rotation'], dtype=np.float64)
	world_rotation = np.asarray(source_frame['world_rotation'], dtype=np.float64)
	world_translation = np.asarray(source_frame['world_translation'], dtype=np.float64)

	world_from_aligned = np.eye(4, dtype=np.float64)
	world_from_aligned[:2, :2] = aligned_to_world_rotation.T
	world_from_aligned[:3, 3] = [start_xy[0], start_xy[1], 0.0]

	ego_from_world = np.eye(4, dtype=np.float64)
	ego_from_world[:3, :3] = world_rotation.T
	ego_from_world[:3, 3] = -world_rotation.T @ world_translation
	return ego_from_world @ world_from_aligned


def source_frame_key(source_frame: dict) -> tuple:
	"""Return a stable key because one source frame appears in neighboring clips."""
	if source_frame.get('selected_pose_index') is not None:
		return 'pose', int(source_frame['selected_pose_index'])
	if source_frame.get('frame_file'):
		return 'frame_file', str(source_frame['frame_file'])
	return 'timestamp', float(source_frame.get('ts', 0.0))


def build_frame_global2ego_records(source_frames: list[dict], aligned_map_to_world: dict | None) -> list[dict]:
	"""Deduplicate clip source frames and attach aligned-map-to-ego matrices."""
	if aligned_map_to_world is None:
		return []
	records = []
	seen = set()
	for source_frame in source_frames:
		key = source_frame_key(source_frame)
		if key in seen:
			continue
		if 'world_rotation' not in source_frame or 'world_translation' not in source_frame:
			continue
		seen.add(key)
		record = {
			'selected_pose_index': source_frame.get('selected_pose_index'),
			'sampled_traj_index': source_frame.get('sampled_traj_index'),
			'frame_file': source_frame.get('frame_file'),
			'camera_file': source_frame.get('camera_file'),
			'ts': source_frame.get('ts'),
			'global2ego': build_global2ego_matrix(aligned_map_to_world, source_frame).tolist(),
		}
		records.append(record)
	records.sort(key=lambda item: (
		item['selected_pose_index'] is None,
		item['selected_pose_index'] if item['selected_pose_index'] is not None else item['ts'],
	))
	return records


def load_lanes(clips_dir: Path, comparison_spacing_meters: float) -> tuple[list[dict], list[dict], list[dict], list[dict], dict | None, dict | None, list[dict], int]:
	"""Load lane/curb annotations from each clip and convert points to aligned-map coordinates."""
	manifest_path = clips_dir / 'clips_manifest.json'
	manifest = json.loads(manifest_path.read_text()) if manifest_path.exists() else None
	if manifest is None:
		lane_paths = sorted(clips_dir.glob('clip_*/lanes.json'))
	else:
		lane_paths = []
		for clip in manifest.get('clips', []):
			directory = Path(clip['directory'])
			lane_paths.append((directory if directory.is_absolute() else clips_dir / directory) / 'lanes.json')

	lanes: list[dict] = []
	curbs: list[dict] = []
	lane_input_groups: list[dict] = []
	curb_input_groups: list[dict] = []
	source_frames: list[dict] = []
	aligned_map_to_world = None
	used_clip_count = 0
	for lane_path in lane_paths:
		if not lane_path.exists():
			continue
		used_clip_count += 1
		payload = json.loads(lane_path.read_text())
		clip_id = int(payload.get('clip_id', lane_path.parent.name.removeprefix('clip_')))
		lane_input_groups.extend(normalize_input_groups(payload, clip_id, 'lane'))
		curb_input_groups.extend(normalize_input_groups(payload, clip_id, 'curb'))
		aligned_map_to_world = aligned_map_to_world or payload.get('aligned_map_to_world')
		source_frames.extend(payload.get('source_frames', []))
		transform = payload['clip_to_aligned_map']
		for source_lane in payload.get('lane_instances', []):
			pixels = np.asarray(source_lane.get('points_image', []), dtype=np.float64)
			if pixels.ndim != 2 or pixels.shape[0] < 2 or pixels.shape[1] < 2:
				continue
			points_xy = pixel_points_to_aligned(pixels[:, :2], transform)
			lanes.append({
				'instance_id': int(source_lane.get('instance_id', 0) or 0),
				'type': int(source_lane.get('type', 0) or 0),
				'class': source_lane.get('class'),
				'subclass': source_lane.get('subclass'),
				'color': source_lane.get('color'),
				'orientation': source_lane.get('orientation', 'forward'),
				'legacy_color': int(source_lane.get('legacy_color', source_lane.get('color', 0)) or 0) if not isinstance(source_lane.get('color'), str) or 'legacy_color' in source_lane else 0,
				'is_road_boundary': bool(source_lane.get('is_road_boundary', False)),
				'source_keys': {f"lane:{clip_id}:{int(source_lane.get('instance_id', 0) or 0)}"},
				'points': np.column_stack([points_xy, np.zeros(len(points_xy), dtype=np.float64)]),
			})
			lanes[-1]['comparison_points'] = resample_polyline(lanes[-1]['points'], comparison_spacing_meters)
		for source_lane in payload.get('curb_instances', []):
			pixels = np.asarray(source_lane.get('points_image', []), dtype=np.float64)
			if pixels.ndim != 2 or pixels.shape[0] < 2 or pixels.shape[1] < 2:
				continue
			points_xy = pixel_points_to_aligned(pixels[:, :2], transform)
			curbs.append({
				'instance_id': int(source_lane.get('instance_id', 0) or 0),
				'type': int(source_lane.get('type', 0) or 0),
				'class': source_lane.get('class'),
				'subclass': source_lane.get('subclass'),
				'color': source_lane.get('color'),
				'orientation': source_lane.get('orientation', 'forward'),
				'legacy_color': int(source_lane.get('legacy_color', source_lane.get('color', 0)) or 0) if not isinstance(source_lane.get('color'), str) or 'legacy_color' in source_lane else 0,
				'is_road_boundary': bool(source_lane.get('is_road_boundary', False)),
				'source_keys': {f"curb:{clip_id}:{int(source_lane.get('instance_id', 0) or 0)}"},
				'points': np.column_stack([points_xy, np.zeros(len(points_xy), dtype=np.float64)]),
			})
			curbs[-1]['comparison_points'] = resample_polyline(curbs[-1]['points'], comparison_spacing_meters)
	return lanes, curbs, lane_input_groups, curb_input_groups, manifest, aligned_map_to_world, source_frames, used_clip_count


def resolve_full_map_view(manifest: dict, render_target: str) -> dict | None:
	"""Resolve a full-map view from either dict or list manifest formats."""
	views = manifest.get('full_map_views')
	if views is None:
		return None
	if isinstance(views, dict):
		return views.get(render_target)
	if isinstance(views, list):
		if not views:
			return None
		# Prefer a view whose lane_source / source matches the render target.
		for view in views:
			if view.get('lane_source') == render_target or view.get('source') == render_target:
				return view
		# Fall back to the view matching the manifest-level lane_source.
		lane_source = manifest.get('lane_source')
		for view in views:
			if lane_source and view.get('lane_source') == lane_source:
				return view
		return views[0]
	return None


def normalize_full_map_view(view: dict) -> dict:
	"""Normalize legacy flat and nested ``georef`` full-map view metadata."""
	georef = view.get('georef', {})
	normalized = {**georef, **view}
	if 'y_max' not in normalized and 'y_min' in normalized and 'height' in normalized:
		normalized['y_max'] = float(normalized['y_min']) + float(normalized['height']) * float(normalized['meters_per_pixel'])
	return normalized


def aligned_to_pixels(points: np.ndarray, view: dict) -> np.ndarray:
	"""Convert aligned-map XY points to pixels on a full-map view."""
	view = normalize_full_map_view(view)
	meters_per_pixel = float(view['meters_per_pixel'])
	x_min = float(view.get('cropped_x_min', view.get('x_min', 0.0)))
	y_max = float(view.get('cropped_y_max', view.get('y_max', 0.0)))
	return np.column_stack([
		(points[:, 0] - x_min) / meters_per_pixel,
		(y_max - points[:, 1]) / meters_per_pixel,
	])


def main() -> None:
	parser = argparse.ArgumentParser(description='Standalone clip lane merger using 5 m geometric overlap in aligned-map coordinates.')
	parser.add_argument('--clips-dir', required=True, help='directory containing clip_xxxx folders and optionally clips_manifest.json')
	parser.add_argument('--out', required=True, help='merged JSON output path')
	parser.add_argument('--render-target', default='rgb_bev', help='full-map view used for optional output pixel coordinates')
	parser.add_argument('--min-overlap-meters', type=float, default=4.0, help='minimum close-point overlap length required to merge')
	parser.add_argument('--point-distance-meters', type=float, default=0.5, help='maximum nearest-point distance considered overlapping')
	parser.add_argument('--direction-cosine-threshold', type=float, default=0.95, help='minimum absolute direction cosine required to merge')
	parser.add_argument('--endpoint-direction-meters', type=float, default=10.0, help='endpoint length used to estimate local line directions')
	parser.add_argument('--dedup-distance-meters', type=float, default=0.2, help='minimum separation retained between output points')
	parser.add_argument('--comparison-spacing-meters', type=float, default=0.2, help='polyline resampling spacing used only for overlap comparison')
	parser.add_argument('--output-spacing-meters', type=float, default=0.3, help='fixed spacing used to resample output polylines')
	parser.add_argument('--bridge-max-gap-meters', type=float, default=5.0, help='maximum longitudinal endpoint gap allowed for endpoint-bridge merging')
	parser.add_argument('--bridge-lateral-meters', type=float, default=0.4, help='maximum lateral offset between junction endpoints for endpoint-bridge merging')
	parser.add_argument('--bridge-direction-cosine', type=float, default=0.98, help='minimum junction tangent cosine required for endpoint-bridge merging')
	parser.add_argument('--disable-endpoint-bridge', action='store_true', help='only merge on geometric overlap, never bridge endpoint gaps')
	args = parser.parse_args()

	bridge_max_gap_meters = 0.0 if args.disable_endpoint_bridge else args.bridge_max_gap_meters

	lanes, curbs, lane_input_groups, curb_input_groups, manifest, aligned_map_to_world, source_frames, clip_count = load_lanes(
		Path(args.clips_dir),
		args.comparison_spacing_meters,
	)
	merged_lanes = merge_lanes(
		lanes,
		args.min_overlap_meters,
		args.point_distance_meters,
		args.direction_cosine_threshold,
		args.endpoint_direction_meters,
		args.dedup_distance_meters,
		args.comparison_spacing_meters,
		bridge_max_gap_meters,
		args.bridge_lateral_meters,
		args.bridge_direction_cosine,
	)
	merged_curbs = merge_lanes(
		curbs,
		args.min_overlap_meters,
		args.point_distance_meters,
		args.direction_cosine_threshold,
		args.endpoint_direction_meters,
		args.dedup_distance_meters,
		args.comparison_spacing_meters,
		bridge_max_gap_meters,
		args.bridge_lateral_meters,
		args.bridge_direction_cosine,
	)

	full_map_view = None
	if manifest is not None:
		view = resolve_full_map_view(manifest, args.render_target)
		if view is not None:
			full_map_view = normalize_full_map_view(view)
	output_lanes = []
	output_curbs = []
	lane_source_to_instance_id = {}
	curb_source_to_instance_id = {}
	for lane in merged_lanes:
		points = resample_polyline(lane['points'], args.output_spacing_meters)
		for source_key in lane['source_keys']:
			lane_source_to_instance_id[source_key] = lane['instance_id']
		item = {
			'instance_id': lane['instance_id'],
			'type': lane['type'],
			'class': lane.get('class'),
			'subclass': lane.get('subclass'),
			'color': lane['color'],
			'orientation': lane.get('orientation', 'forward'),
			'legacy_color': lane.get('legacy_color', 0),
			'is_road_boundary': lane['is_road_boundary'],
			'point_count': len(points),
			'points_aligned': points[:, :2].tolist(),
		}
		if full_map_view is not None:
			item['points_pixels'] = aligned_to_pixels(points, full_map_view).tolist()
		output_lanes.append(item)
	for lane in merged_curbs:
		points = resample_polyline(lane['points'], args.output_spacing_meters)
		for source_key in lane['source_keys']:
			curb_source_to_instance_id[source_key] = lane['instance_id']
		item = {
			'instance_id': lane['instance_id'],
			'type': lane['type'],
			'class': lane.get('class'),
			'subclass': lane.get('subclass'),
			'color': lane['color'],
			'orientation': lane.get('orientation', 'forward'),
			'legacy_color': lane.get('legacy_color', 0),
			'is_road_boundary': lane['is_road_boundary'],
			'point_count': len(points),
			'points_aligned': points[:, :2].tolist(),
		}
		if full_map_view is not None:
			item['points_pixels'] = aligned_to_pixels(points, full_map_view).tolist()
		output_curbs.append(item)
	lane_output_groups = merge_output_groups(lane_input_groups, lane_source_to_instance_id)
	curb_output_groups = merge_output_groups(curb_input_groups, curb_source_to_instance_id)

	output = {
		'clip_count': clip_count,
		'input_lane_instance_count': len(lanes),
		'input_curb_instance_count': len(curbs),
		'lane_instance_count': len(output_lanes),
		'curb_instance_count': len(output_curbs),
		'lane_group_count': len(lane_output_groups),
		'curb_group_count': len(curb_output_groups),
		'annotation_schema_version': 2,
		'coordinate_system': 'aligned_map',
		'merge_parameters': {
			'min_overlap_meters': args.min_overlap_meters,
			'point_distance_meters': args.point_distance_meters,
			'direction_cosine_threshold': args.direction_cosine_threshold,
			'endpoint_direction_meters': args.endpoint_direction_meters,
			'dedup_distance_meters': args.dedup_distance_meters,
			'comparison_spacing_meters': args.comparison_spacing_meters,
		'output_spacing_meters': args.output_spacing_meters,
			'bridge_max_gap_meters': bridge_max_gap_meters,
			'bridge_lateral_meters': args.bridge_lateral_meters,
			'bridge_direction_cosine': args.bridge_direction_cosine,
		},
		'lanelines': output_lanes,
		'curblines': output_curbs,
		'lane_instances': output_lanes,
		'curb_instances': output_curbs,
		'lane_group': lane_output_groups,
		'curb_group': curb_output_groups,
	}
	if full_map_view is not None:
		output['render_target'] = args.render_target
		output['full_map_view'] = full_map_view
	if aligned_map_to_world is not None:
		output['aligned_map_to_world'] = aligned_map_to_world
	output['global2ego_convention'] = 'column_vector: ego_xyz_h = global2ego @ aligned_map_xyz_h'
	output['frame_global2ego'] = build_frame_global2ego_records(source_frames, aligned_map_to_world)

	output_path = Path(args.out)
	output_path.parent.mkdir(parents=True, exist_ok=True)
	output_path.write_text(json.dumps(output, ensure_ascii=False, indent=2))
	print(
		f'Saved {len(output_lanes)} merged lanes from {len(lanes)} lane inputs '
		f'and {len(output_curbs)} merged curbs from {len(curbs)} curb inputs to: {output_path}'
	)


if __name__ == '__main__':
	main()

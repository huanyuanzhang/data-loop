from __future__ import annotations

import json
import threading
import time
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path


PRESENCE_TTL_SECONDS = 90
PRESENCE_POLL_INTERVAL_SECONDS = 30

_lane_lock_guard = threading.Lock()
_lane_locks: dict[str, threading.RLock] = {}


@contextmanager
def lane_path_lock(lane_path: Path):
    key = str(lane_path.expanduser().resolve())
    with _lane_lock_guard:
        lock = _lane_locks.setdefault(key, threading.RLock())
    with lock:
        yield


def revision_from_payload(payload: dict) -> int:
    return int(payload.get('revision', 0) or 0)


def assert_revision_from_payload(payload: dict, expected_revision: int | None) -> int:
    current_revision = revision_from_payload(payload)
    if expected_revision is not None and int(expected_revision) != current_revision:
        raise ConflictError(
            f'revision conflict: expected {expected_revision}, current {current_revision}',
            expected_revision=expected_revision,
            current_revision=current_revision,
        )
    return current_revision


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace('+00:00', 'Z')


def normalize_dataset_root(dataset_root: str | Path) -> str:
    return str(Path(dataset_root).expanduser().resolve())


def read_lane_revision(lane_path: Path) -> int:
    if not lane_path.exists():
        return 0
    try:
        payload = json.loads(lane_path.read_text(encoding='utf-8'))
    except (json.JSONDecodeError, OSError):
        return 0
    return int(payload.get('revision', 0) or 0)


class ConflictError(Exception):
    def __init__(self, message: str, *, expected_revision: int | None = None, current_revision: int | None = None):
        super().__init__(message)
        self.expected_revision = expected_revision
        self.current_revision = current_revision


def assert_revision(lane_path: Path, expected_revision: int | None) -> int:
    current_revision = read_lane_revision(lane_path)
    if expected_revision is not None and int(expected_revision) != current_revision:
        raise ConflictError(
            f'revision conflict: expected {expected_revision}, current {current_revision}',
            expected_revision=expected_revision,
            current_revision=current_revision,
        )
    return current_revision


class PresenceStore:
    """Track who is currently viewing/editing a dataset package (in-memory, single server)."""

    def __init__(self):
        self._lock = threading.RLock()
        self._sessions: dict[str, dict] = {}

    def _purge_expired(self) -> None:
        now = time.time()
        expired = [
            session_id
            for session_id, item in self._sessions.items()
            if float(item.get('expires_at', 0) or 0) <= now
        ]
        for session_id in expired:
            self._sessions.pop(session_id, None)

    def heartbeat(self, dataset_root: str | Path, session_id: str, display_name: str = '') -> dict:
        session_id = str(session_id or '').strip()
        if not session_id:
            raise ValueError('session_id is required')
        dataset_root = normalize_dataset_root(dataset_root)
        now = time.time()
        with self._lock:
            self._purge_expired()
            self._sessions[session_id] = {
                'session_id': session_id,
                'dataset_root': dataset_root,
                'display_name': str(display_name or '').strip(),
                'expires_at': now + PRESENCE_TTL_SECONDS,
                'updated_at': utc_now_iso(),
            }
            return self._dataset_presence_locked(dataset_root)

    def leave(self, session_id: str) -> None:
        session_id = str(session_id or '').strip()
        if not session_id:
            return
        with self._lock:
            self._sessions.pop(session_id, None)

    def _dataset_presence_locked(self, dataset_root: str) -> dict:
        editors = []
        for item in self._sessions.values():
            if item.get('dataset_root') != dataset_root:
                continue
            name = str(item.get('display_name', '') or '').strip()
            editors.append({
                'session_id': item.get('session_id', ''),
                'display_name': name or '匿名',
                'updated_at': item.get('updated_at', ''),
            })
        editors.sort(key=lambda row: row.get('display_name', ''))
        return {
            'dataset_root': dataset_root,
            'editor_count': len(editors),
            'editors': editors,
        }

    def dataset_presence(self, dataset_root: str | Path) -> dict:
        dataset_root = normalize_dataset_root(dataset_root)
        with self._lock:
            self._purge_expired()
            return self._dataset_presence_locked(dataset_root)


PRESENCE = PresenceStore()

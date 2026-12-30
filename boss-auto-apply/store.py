"""去重库（SQLite）与投递日志（CSV）。"""
import csv
import sqlite3
from datetime import date
from pathlib import Path

DATA_DIR = Path(__file__).parent / "data"
DB_PATH = DATA_DIR / "applied.db"
CSV_PATH = DATA_DIR / "apply_log.csv"

CSV_FIELDS = ["ts", "job_id", "job_name", "company", "salary", "status", "detail", "url"]


def _conn() -> sqlite3.Connection:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(DB_PATH)
    conn.execute(
        """CREATE TABLE IF NOT EXISTS applied (
            job_id TEXT PRIMARY KEY,
            job_name TEXT, company TEXT, salary TEXT, url TEXT,
            status TEXT, ts TEXT
        )"""
    )
    return conn


def is_applied(job_id: str) -> bool:
    """已沟通过（含待回复）即视为已处理，避免重复打招呼。"""
    with _conn() as conn:
        row = conn.execute(
            "SELECT 1 FROM applied WHERE job_id=? AND status IN ('success','greeted')",
            (job_id,),
        ).fetchone()
    return row is not None


def get_job(job_id: str) -> dict | None:
    with _conn() as conn:
        row = conn.execute(
            "SELECT job_id, job_name, company, salary, url FROM applied WHERE job_id=?",
            (job_id,),
        ).fetchone()
    if not row:
        return None
    return dict(zip(("job_id", "job_name", "company", "salary", "url"), row))


def mark(job: dict, status: str, detail: str = "") -> None:
    from datetime import datetime

    ts = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    with _conn() as conn:
        conn.execute(
            "INSERT OR REPLACE INTO applied VALUES (?,?,?,?,?,?,?)",
            (job["job_id"], job["job_name"], job["company"], job["salary"],
             job["url"], status, ts),
        )
    new_file = not CSV_PATH.exists()
    with CSV_PATH.open("a", newline="", encoding="utf-8-sig") as f:
        w = csv.DictWriter(f, fieldnames=CSV_FIELDS)
        if new_file:
            w.writeheader()
        w.writerow({"ts": ts, "status": status, "detail": detail, **{k: job[k] for k in ("job_id", "job_name", "company", "salary", "url")}})


def today_success_count() -> int:
    with _conn() as conn:
        row = conn.execute(
            "SELECT COUNT(*) FROM applied WHERE status='success' AND ts LIKE ?",
            (date.today().isoformat() + "%",),
        ).fetchone()
    return row[0]


def today_contact_count() -> int:
    """今日已发起沟通的岗位数（success + greeted），用于每日上限。"""
    with _conn() as conn:
        row = conn.execute(
            "SELECT COUNT(*) FROM applied WHERE status IN ('success','greeted') AND ts LIKE ?",
            (date.today().isoformat() + "%",),
        ).fetchone()
    return row[0]


def recent_logs(n: int = 10) -> list[dict]:
    if not CSV_PATH.exists():
        return []
    with CSV_PATH.open(encoding="utf-8-sig") as f:
        rows = list(csv.DictReader(f))
    return rows[-n:]

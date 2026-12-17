"""Database layer for Funpaybot. Keeps the existing SQLite schema compatible."""
from __future__ import annotations

import os
import secrets
import sqlite3
from datetime import datetime, timezone
from pathlib import Path

from dotenv import load_dotenv

load_dotenv()
DB_PATH = os.getenv("DB_PATH", "giftdeal.sqlite3").strip() or "giftdeal.sqlite3"


def db_connect() -> sqlite3.Connection:
    path = Path(DB_PATH)
    path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(path), timeout=30)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    conn.execute("PRAGMA journal_mode = WAL")
    return conn


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def init_db() -> None:
    """Create missing tables without deleting or replacing existing deal data."""
    with db_connect() as conn:
        conn.execute("""
            CREATE TABLE IF NOT EXISTS deals (
                deal_id TEXT PRIMARY KEY,
                seller_id INTEGER NOT NULL,
                seller_name TEXT NOT NULL,
                description TEXT NOT NULL,
                price TEXT NOT NULL,
                buyer_id INTEGER,
                buyer_name TEXT,
                status TEXT NOT NULL,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            )
        """)
        conn.execute("""
            CREATE TABLE IF NOT EXISTS profiles (
                user_id INTEGER PRIMARY KEY,
                username TEXT,
                full_name TEXT NOT NULL,
                first_seen TEXT NOT NULL,
                last_seen TEXT NOT NULL
            )
        """)
        conn.execute("""
            CREATE TABLE IF NOT EXISTS reviews (
                review_id INTEGER PRIMARY KEY AUTOINCREMENT,
                deal_id TEXT NOT NULL,
                author_id INTEGER NOT NULL,
                target_id INTEGER NOT NULL,
                rating INTEGER NOT NULL CHECK(rating BETWEEN 1 AND 5),
                comment TEXT NOT NULL DEFAULT '',
                created_at TEXT NOT NULL,
                UNIQUE(deal_id, author_id)
            )
        """)
        conn.execute("""
            CREATE TABLE IF NOT EXISTS disputes (
                dispute_id INTEGER PRIMARY KEY AUTOINCREMENT,
                deal_id TEXT NOT NULL UNIQUE,
                opener_id INTEGER NOT NULL,
                reason TEXT NOT NULL,
                created_at TEXT NOT NULL,
                resolution TEXT,
                resolved_at TEXT
            )
        """)
        conn.execute("""
            CREATE TABLE IF NOT EXISTS support_tickets (
                ticket_id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER NOT NULL,
                username TEXT NOT NULL,
                message TEXT NOT NULL,
                status TEXT NOT NULL DEFAULT 'open',
                created_at TEXT NOT NULL
            )
        """)
        conn.execute("CREATE INDEX IF NOT EXISTS idx_deals_seller ON deals(seller_id, created_at DESC)")
        conn.execute("CREATE INDEX IF NOT EXISTS idx_deals_buyer ON deals(buyer_id, created_at DESC)")
        conn.execute("CREATE INDEX IF NOT EXISTS idx_reviews_target ON reviews(target_id, created_at DESC)")
        conn.commit()


def touch_user(user) -> None:
    if not user:
        return
    user_id = int(user.id)
    username = getattr(user, "username", None)
    full_name = getattr(user, "full_name", None) or "Пользователь Telegram"
    stamp = now_iso()
    with db_connect() as conn:
        conn.execute(
            "INSERT INTO profiles(user_id, username, full_name, first_seen, last_seen) VALUES (?, ?, ?, ?, ?) "
            "ON CONFLICT(user_id) DO UPDATE SET username=excluded.username, full_name=excluded.full_name, last_seen=excluded.last_seen",
            (user_id, username, full_name, stamp, stamp),
        )
        conn.commit()


def create_deal(seller_id: int, seller_name: str, description: str, price: str) -> str:
    for _ in range(20):
        deal_id = secrets.token_hex(3).upper()
        try:
            with db_connect() as conn:
                stamp = now_iso()
                conn.execute(
                    "INSERT INTO deals (deal_id, seller_id, seller_name, description, price, buyer_id, buyer_name, status, created_at, updated_at) "
                    "VALUES (?, ?, ?, ?, ?, NULL, NULL, 'waiting_buyer', ?, ?)",
                    (deal_id, int(seller_id), seller_name, description, price, stamp, stamp),
                )
                conn.commit()
            return deal_id
        except sqlite3.IntegrityError:
            continue
    raise RuntimeError("Не удалось сгенерировать уникальный номер сделки")


def get_deal(deal_id: str):
    with db_connect() as conn:
        return conn.execute("SELECT * FROM deals WHERE deal_id=?", (deal_id.upper(),)).fetchone()


def get_user_deals(user_id: int, limit: int = 30):
    with db_connect() as conn:
        return conn.execute(
            "SELECT * FROM deals WHERE seller_id=? OR buyer_id=? ORDER BY created_at DESC LIMIT ?",
            (int(user_id), int(user_id), int(limit)),
        ).fetchall()


def get_market_deals(query: str = "", limit: int = 60):
    sql = "SELECT * FROM deals WHERE status='waiting_buyer' AND buyer_id IS NULL"
    params: list[object] = []
    query = query.strip()
    if query:
        sql += " AND lower(description) LIKE ?"
        params.append("%" + query.lower() + "%")
    sql += " ORDER BY created_at DESC LIMIT ?"
    params.append(int(limit))
    with db_connect() as conn:
        return conn.execute(sql, params).fetchall()


def transition_deal(deal_id: str, expected_status: str, new_status: str,
                    buyer_id=None, buyer_name=None) -> bool:
    with db_connect() as conn:
        if buyer_id is not None:
            cur = conn.execute(
                "UPDATE deals SET buyer_id=?, buyer_name=?, status=?, updated_at=? "
                "WHERE deal_id=? AND buyer_id IS NULL AND status=?",
                (int(buyer_id), buyer_name, new_status, now_iso(), deal_id.upper(), expected_status),
            )
        else:
            cur = conn.execute(
                "UPDATE deals SET status=?, updated_at=? WHERE deal_id=? AND status=?",
                (new_status, now_iso(), deal_id.upper(), expected_status),
            )
        conn.commit()
        return cur.rowcount == 1


def user_label(user) -> str:
    username = getattr(user, "username", None)
    if username:
        return "@" + str(username)
    return getattr(user, "full_name", None) or f"ID {user.id}"


def profile_stats(user_id: int) -> dict:
    user_id = int(user_id)
    with db_connect() as conn:
        created = conn.execute("SELECT COUNT(*) FROM deals WHERE seller_id=?", (user_id,)).fetchone()[0]
        bought = conn.execute("SELECT COUNT(*) FROM deals WHERE buyer_id=?", (user_id,)).fetchone()[0]
        completed = conn.execute(
            "SELECT COUNT(*) FROM deals WHERE status='completed' AND (seller_id=? OR buyer_id=?)",
            (user_id, user_id),
        ).fetchone()[0]
        disputed = conn.execute(
            "SELECT COUNT(*) FROM deals WHERE status='disputed' AND (seller_id=? OR buyer_id=?)",
            (user_id, user_id),
        ).fetchone()[0]
        rating_row = conn.execute("SELECT AVG(rating), COUNT(*) FROM reviews WHERE target_id=?", (user_id,)).fetchone()
    return {
        "deals_created": int(created),
        "deals_bought": int(bought),
        "completed": int(completed),
        "open_disputes": int(disputed),
        "review_count": int(rating_row[1] or 0),
        "avg_rating": float(rating_row[0]) if rating_row[0] is not None else None,
    }


def add_dispute(deal_id: str, opener_id: int, reason: str) -> bool:
    try:
        with db_connect() as conn:
            conn.execute(
                "INSERT INTO disputes(deal_id, opener_id, reason, created_at) VALUES (?, ?, ?, ?)",
                (deal_id.upper(), int(opener_id), reason, now_iso()),
            )
            conn.commit()
        return True
    except sqlite3.IntegrityError:
        return False


def add_support_ticket(user_id: int, username: str, message: str) -> int:
    with db_connect() as conn:
        cur = conn.execute(
            "INSERT INTO support_tickets(user_id, username, message, created_at) VALUES (?, ?, ?, ?)",
            (int(user_id), username, message, now_iso()),
        )
        conn.commit()
        return int(cur.lastrowid)

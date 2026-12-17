"""FastAPI backend + static Mini App. All deal state changes happen through authenticated API calls."""
from __future__ import annotations

import asyncio
import hashlib
import hmac
import json
import logging
import os
import time
from contextlib import asynccontextmanager
from decimal import Decimal, InvalidOperation
from pathlib import Path
from urllib.parse import parse_qsl

from dotenv import load_dotenv
from fastapi import Depends, FastAPI, Header, HTTPException, Query
from fastapi.responses import FileResponse, JSONResponse
from pydantic import BaseModel, Field

import bot as bot_runtime
import deal_core as core

load_dotenv()
logging.basicConfig(level=os.getenv("LOG_LEVEL", "INFO").upper())
logger = logging.getLogger("funpaybot.api")
BASE_DIR = Path(__file__).resolve().parent
WEB_DIR = BASE_DIR / "webapp"
BOT_TOKEN = os.getenv("BOT_TOKEN", "").strip()
ADMIN_ID_RAW = os.getenv("ADMIN_ID", "").strip()
ADMIN_ID = int(ADMIN_ID_RAW) if ADMIN_ID_RAW.isdigit() else None


@asynccontextmanager
async def lifespan(app: FastAPI):
    core.init_db()
    task = asyncio.create_task(bot_runtime.run_bot(), name="telegram-polling")
    app.state.bot_task = task
    yield
    task.cancel()
    try:
        await task
    except asyncio.CancelledError:
        pass
    except Exception:
        logger.exception("Telegram polling task stopped with an error")


app = FastAPI(title="Funpaybot Mini App API", version="5.0.0", lifespan=lifespan)


class CreateDealPayload(BaseModel):
    gift_name: str = Field(min_length=1, max_length=80)
    description: str = Field(min_length=1, max_length=200)
    price: str = Field(min_length=1, max_length=24)


class DisputePayload(BaseModel):
    reason: str = Field(min_length=3, max_length=700)


class SupportPayload(BaseModel):
    message: str = Field(min_length=2, max_length=1000)


def validate_telegram_init_data(raw: str) -> dict:
    """Validate Telegram's signed initData; never trust initDataUnsafe from JS."""
    if not BOT_TOKEN:
        raise HTTPException(status_code=503, detail="На сервере не настроен BOT_TOKEN.")
    if not raw or len(raw) > 16_000:
        raise HTTPException(status_code=401, detail="Не найдено подтверждение Telegram. Открой Mini App из бота.")
    try:
        pairs = parse_qsl(raw, keep_blank_values=True, strict_parsing=True)
        fields = dict(pairs)
        received_hash = fields.pop("hash", None)
        auth_date_raw = fields.get("auth_date")
        user_raw = fields.get("user")
        if not received_hash or not auth_date_raw or not user_raw:
            raise ValueError("required init data missing")
        check_string = "\n".join(f"{key}={value}" for key, value in sorted(fields.items()))
        secret_key = hmac.new(b"WebAppData", BOT_TOKEN.encode("utf-8"), hashlib.sha256).digest()
        calculated_hash = hmac.new(secret_key, check_string.encode("utf-8"), hashlib.sha256).hexdigest()
        if not hmac.compare_digest(calculated_hash, received_hash):
            raise ValueError("hash mismatch")
        auth_date = int(auth_date_raw)
        if auth_date > int(time.time()) + 60 or int(time.time()) - auth_date > 86_400:
            raise ValueError("stale init data")
        user = json.loads(user_raw)
        if not isinstance(user, dict) or not isinstance(user.get("id"), int):
            raise ValueError("invalid user")
        first = str(user.get("first_name", "")).strip()
        last = str(user.get("last_name", "")).strip()
        full_name = " ".join(part for part in (first, last) if part) or "Пользователь Telegram"
        return {
            "id": int(user["id"]),
            "username": str(user.get("username") or "") or None,
            "full_name": full_name,
        }
    except HTTPException:
        raise
    except Exception:
        logger.info("Rejected invalid Telegram initData")
        raise HTTPException(status_code=401, detail="Не удалось подтвердить Telegram-профиль. Закрой и заново открой приложение.")


async def current_user(init_data: str = Header(default="", alias="X-Telegram-Init-Data")) -> dict:
    user = validate_telegram_init_data(init_data)
    core.touch_user(type("TelegramUser", (), user)())
    return user


def serialize_deal(deal, user_id: int) -> dict:
    if not deal:
        return {}
    status_labels = {
        "waiting_buyer": "Ожидает покупателя",
        "active": "Покупатель присоединился",
        "awaiting_confirmation": "Ожидает подтверждения получения",
        "completed": "Завершена",
        "disputed": "Открыт спор",
        "dispute_closed_seller": "Спор закрыт в пользу продавца",
        "dispute_closed_buyer": "Спор закрыт в пользу покупателя",
    }
    role = "seller" if int(deal["seller_id"]) == int(user_id) else ("buyer" if deal["buyer_id"] and int(deal["buyer_id"]) == int(user_id) else "viewer")
    return {
        "deal_id": str(deal["deal_id"]),
        "seller_id": int(deal["seller_id"]),
        "seller_name": str(deal["seller_name"]),
        "description": str(deal["description"]),
        "price": str(deal["price"]),
        "buyer_id": int(deal["buyer_id"]) if deal["buyer_id"] is not None else None,
        "buyer_name": deal["buyer_name"],
        "status": str(deal["status"]),
        "status_label": status_labels.get(str(deal["status"]), str(deal["status"])),
        "created_at": str(deal["created_at"]),
        "role": role,
    }


async def notify(user_id: int | None, text: str) -> None:
    if user_id:
        await bot_runtime.notify_user(int(user_id), text)


@app.get("/api/health")
async def health():
    return {"ok": True, "service": "funpaybot-miniapp", "version": "5.0.0"}


@app.get("/api/me")
async def get_me(user: dict = Depends(current_user)):
    stats = core.profile_stats(user["id"])
    return {
        "user": user,
        "stats": stats,
    }


@app.get("/api/market")
async def get_market(query: str = Query(default="", max_length=100), user: dict = Depends(current_user)):
    deals = core.get_market_deals(query=query, limit=60)
    return {"items": [serialize_deal(deal, user["id"]) for deal in deals], "count": len(deals)}


@app.get("/api/deals/mine")
async def get_my_deals(user: dict = Depends(current_user)):
    deals = core.get_user_deals(user["id"], limit=50)
    return {"items": [serialize_deal(deal, user["id"]) for deal in deals]}


@app.post("/api/deals")
async def create_listing(payload: CreateDealPayload, user: dict = Depends(current_user)):
    raw_price = payload.price.strip().replace(" ", "").replace(",", ".")
    try:
        price_value = Decimal(raw_price)
        if not price_value.is_finite() or price_value <= 0 or price_value > Decimal("99999999"):
            raise InvalidOperation
        price = format(price_value.normalize(), "f")
    except (InvalidOperation, ValueError):
        raise HTTPException(status_code=422, detail="Укажи корректную положительную цену.")
    gift_name = payload.gift_name.strip()
    details = payload.description.strip()
    description = gift_name if details.lower() == gift_name.lower() else f"{gift_name} — {details}"
    if not description or len(description) > 200:
        raise HTTPException(status_code=422, detail="Описание должно быть до 200 символов.")
    deal_id = core.create_deal(user["id"], ("@" + user["username"]) if user["username"] else user["full_name"], description, price)
    deal = core.get_deal(deal_id)
    return {"item": serialize_deal(deal, user["id"]), "message": "Объявление опубликовано."}


@app.post("/api/deals/{deal_id}/join")
async def join_listing(deal_id: str, user: dict = Depends(current_user)):
    deal = core.get_deal(deal_id)
    if not deal:
        raise HTTPException(status_code=404, detail="Объявление не найдено.")
    if int(deal["seller_id"]) == user["id"]:
        raise HTTPException(status_code=400, detail="Нельзя присоединиться к собственному объявлению.")
    if not core.transition_deal(deal_id, "waiting_buyer", "active", user["id"], ("@" + user["username"]) if user["username"] else user["full_name"]):
        raise HTTPException(status_code=409, detail="К объявлению уже присоединились или оно закрыто.")
    deal = core.get_deal(deal_id)
    await notify(int(deal["seller_id"]), f"❄ К предложению #{deal_id.upper()} присоединился покупатель {user['full_name']}. Открой Mini App, чтобы продолжить.")
    return {"item": serialize_deal(deal, user["id"]), "message": "Ты присоединился к сделке."}


@app.post("/api/deals/{deal_id}/handover")
async def mark_handover(deal_id: str, user: dict = Depends(current_user)):
    deal = core.get_deal(deal_id)
    if not deal:
        raise HTTPException(status_code=404, detail="Сделка не найдена.")
    if int(deal["seller_id"]) != user["id"]:
        raise HTTPException(status_code=403, detail="Отметить передачу может только продавец.")
    if not core.transition_deal(deal_id, "active", "awaiting_confirmation"):
        raise HTTPException(status_code=409, detail="Сделка уже изменила статус.")
    deal = core.get_deal(deal_id)
    await notify(int(deal["buyer_id"]), f"❄ Продавец отметил передачу по сделке #{deal_id.upper()}. Проверь всё в Mini App.")
    return {"item": serialize_deal(deal, user["id"]), "message": "Передача отмечена. Ожидается подтверждение покупателя."}


@app.post("/api/deals/{deal_id}/confirm")
async def confirm_received(deal_id: str, user: dict = Depends(current_user)):
    deal = core.get_deal(deal_id)
    if not deal:
        raise HTTPException(status_code=404, detail="Сделка не найдена.")
    if not deal["buyer_id"] or int(deal["buyer_id"]) != user["id"]:
        raise HTTPException(status_code=403, detail="Подтвердить получение может только покупатель.")
    if not core.transition_deal(deal_id, "awaiting_confirmation", "completed"):
        raise HTTPException(status_code=409, detail="Сделка уже изменила статус.")
    deal = core.get_deal(deal_id)
    await notify(int(deal["seller_id"]), f"✅ Покупатель подтвердил завершение сделки #{deal_id.upper()} в Mini App.")
    return {"item": serialize_deal(deal, user["id"]), "message": "Сделка отмечена завершённой."}


@app.post("/api/deals/{deal_id}/dispute")
async def open_dispute(deal_id: str, payload: DisputePayload, user: dict = Depends(current_user)):
    deal = core.get_deal(deal_id)
    if not deal:
        raise HTTPException(status_code=404, detail="Сделка не найдена.")
    if user["id"] not in (int(deal["seller_id"]), int(deal["buyer_id"] or -1)):
        raise HTTPException(status_code=403, detail="Открыть спор могут только участники сделки.")
    if deal["status"] not in ("active", "awaiting_confirmation"):
        raise HTTPException(status_code=409, detail="Для этой сделки сейчас нельзя открыть спор.")
    if not core.transition_deal(deal_id, deal["status"], "disputed"):
        raise HTTPException(status_code=409, detail="Статус сделки изменился. Обнови экран.")
    if not core.add_dispute(deal_id, user["id"], payload.reason.strip()):
        raise HTTPException(status_code=409, detail="Спор по этой сделке уже зарегистрирован.")
    deal = core.get_deal(deal_id)
    if ADMIN_ID:
        await notify(ADMIN_ID, f"⚠️ Новый спор по сделке #{deal_id.upper()}\nУчастник: {user['full_name']} (ID {user['id']})\nПричина: {payload.reason.strip()}")
    other_id = int(deal["buyer_id"] if user["id"] == int(deal["seller_id"]) else deal["seller_id"])
    await notify(other_id, f"⚠️ По сделке #{deal_id.upper()} открыт спор. Подробности доступны в Mini App.")
    return {"item": serialize_deal(deal, user["id"]), "message": "Спор зарегистрирован и передан администратору."}


@app.post("/api/support")
async def create_support_ticket(payload: SupportPayload, user: dict = Depends(current_user)):
    username = ("@" + user["username"]) if user["username"] else user["full_name"]
    ticket_id = core.add_support_ticket(user["id"], username, payload.message.strip())
    if ADMIN_ID:
        await notify(ADMIN_ID, f"🆘 Обращение #{ticket_id} от {username} (ID {user['id']})\n\n{payload.message.strip()}")
    return {"ticket_id": ticket_id, "message": "Обращение отправлено."}


@app.get("/")
async def index():
    return FileResponse(WEB_DIR / "index.html")


@app.get("/styles.css")
async def styles():
    return FileResponse(WEB_DIR / "styles.css", media_type="text/css")


@app.get("/app.js")
async def javascript():
    return FileResponse(WEB_DIR / "app.js", media_type="application/javascript")


@app.get("/favicon.ico")
async def favicon():
    return JSONResponse({"ok": True})

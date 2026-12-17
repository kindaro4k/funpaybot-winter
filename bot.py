"""Minimal Telegram launcher. All marketplace actions are handled in the Mini App API."""
from __future__ import annotations

import asyncio
import logging
import os

from dotenv import load_dotenv
from aiogram import Bot, Dispatcher, F
from aiogram.client.default import DefaultBotProperties
from aiogram.enums import ParseMode
from aiogram.filters import CommandStart
from aiogram.types import (
    BotCommand, InlineKeyboardButton, InlineKeyboardMarkup,
    MenuButtonWebApp, WebAppInfo,
)

from deal_core import init_db, touch_user

load_dotenv()
BOT_TOKEN = os.getenv("BOT_TOKEN", "").strip()
WEBAPP_URL = (os.getenv("WEBAPP_URL", "").strip() or os.getenv("RENDER_EXTERNAL_URL", "").strip()).rstrip("/")
logger = logging.getLogger("funpaybot.launcher")
bot_instance: Bot | None = None


def launch_keyboard() -> InlineKeyboardMarkup | None:
    if not WEBAPP_URL:
        return None
    return InlineKeyboardMarkup(inline_keyboard=[[
        InlineKeyboardButton(
            text="❄ Открыть Funpaybot",
            web_app=WebAppInfo(url=WEBAPP_URL),
        )
    ]])


async def run_bot() -> None:
    global bot_instance
    if not BOT_TOKEN:
        logger.error("BOT_TOKEN is not configured; Telegram polling is disabled.")
        return

    init_db()
    bot = Bot(BOT_TOKEN, default=DefaultBotProperties(parse_mode=ParseMode.HTML))
    bot_instance = bot
    dp = Dispatcher()

    await bot.set_my_commands([BotCommand(command="start", description="Открыть Funpaybot")])

    @dp.message(CommandStart())
    async def start_handler(message):
        touch_user(message.from_user)
        if WEBAPP_URL:
            try:
                await bot.set_chat_menu_button(
                    chat_id=message.chat.id,
                    menu_button=MenuButtonWebApp(
                        text="Открыть Funpaybot",
                        web_app=WebAppInfo(url=WEBAPP_URL),
                    ),
                )
            except Exception:
                logger.exception("Could not set Mini App menu button")
            await message.answer(
                "❄ <b>Funpaybot — зимний маркетплейс</b>\n\n"
                "Все действия с объявлениями и сделками доступны только внутри приложения.\n"
                "Открой Mini App кнопкой ниже или через кнопку меню рядом с полем ввода.\n\n"
                "Платежи и хранение денег не подключены.",
                reply_markup=launch_keyboard(),
            )
        else:
            await message.answer(
                "Mini App ещё не настроен. Администратору нужно задать публичный HTTPS-адрес приложения."
            )

    @dp.message(F.web_app_data)
    async def reject_legacy_webapp_data(message):
        await message.answer(
            "Эта версия Mini App устарела. Обнови приложение и выполняй действия через его интерфейс."
        )

    @dp.message()
    async def redirect_to_app(message):
        await message.answer(
            "Все сделки теперь оформляются только внутри Funpaybot Mini App. Открой приложение командой /start.",
            reply_markup=launch_keyboard(),
        )

    try:
        logger.info("Funpaybot launcher started; Mini App URL=%s", WEBAPP_URL or "not set")
        await dp.start_polling(bot)
    finally:
        bot_instance = None
        await bot.session.close()


async def notify_user(user_id: int, text: str) -> None:
    if bot_instance is None:
        return
    try:
        await bot_instance.send_message(int(user_id), text)
    except Exception:
        logger.exception("Could not send Telegram notification to user %s", user_id)

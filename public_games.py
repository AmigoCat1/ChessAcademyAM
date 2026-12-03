"""Import completed standard games from fixed public API endpoints."""
from __future__ import annotations

import json
import re
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

import chess.pgn
from core import games_from_pgn, serialize


def _json(url: str) -> dict:
    request = Request(url, headers={"Accept": "application/json", "User-Agent": "ChessAcademyAI/0.1 (local chess study)"})
    try:
        with urlopen(request, timeout=15) as response:
            raw = response.read(8_000_001)
    except HTTPError as exc:
        if exc.code == 429:
            raise ValueError("Сервис ограничил частоту запросов. Попробуйте позже.") from exc
        raise ValueError(f"Сервис вернул HTTP {exc.code}. Проверьте адрес и доступность партии.") from exc
    except (URLError, TimeoutError, OSError) as exc:
        raise ValueError("Не удалось подключиться к сервису. Можно импортировать PGN из файла.") from exc
    if len(raw) > 8_000_000:
        raise ValueError("Архив слишком большой. Загрузите отдельные партии через PGN.")
    try:
        data = json.loads(raw)
    except (UnicodeError, ValueError) as exc:
        raise ValueError("Сервис вернул некорректный ответ.") from exc
    if not isinstance(data, dict):
        raise ValueError("Некорректный формат ответа сервиса.")
    return data


def public_games(payload: dict) -> dict:
    if payload.get("source") == "lichess":
        raw_id = payload.get("id")
        match = re.fullmatch(r"(?:https://(?:www\.)?lichess\.org/)?([a-zA-Z0-9]{8})(?:[a-zA-Z0-9]{4})?(?:/(?:white|black))?(?:#\d+)?/?", str(raw_id).strip())
        if not match:
            raise ValueError("Введите ID или ссылку на завершённую партию Lichess.")
        game_id = match.group(1)
        data = _json(f"https://lichess.org/game/export/{game_id}?pgnInJson=true")
        if data.get("status") not in {"mate", "resign", "stalemate", "timeout", "draw", "outoftime", "cheat", "noStart", "variantEnd"}:
            raise ValueError("Для разбора нужна завершённая партия.")
        if data.get("variant") not in {"standard", "fromPosition"}:
            raise ValueError("Нужна партия по классическим правилам.")
        game = games_from_pgn(data.get("pgn", ""))[0]
        if not game.variations or game.headers["Result"] == "*":
            raise ValueError("В ответе нет завершённой партии с ходами.")
        return {"games": [{"pgn": serialize(game), "headers": dict(game.headers), "url": f"https://lichess.org/{game_id}"}]}
    if payload.get("source") == "chesscom":
        user = str(payload.get("username", "")).strip()
        month = str(payload.get("month", ""))
        if not re.fullmatch(r"[A-Za-z0-9_-]{1,50}", user) or not re.fullmatch(r"\d{4}-(?:0[1-9]|1[012])", month):
            raise ValueError("Введите имя пользователя Chess.com и месяц в формате ГГГГ-ММ.")
        data = _json(f"https://api.chess.com/pub/player/{user.lower()}/games/{month.replace('-', '/')}")
        result = []
        for record in data.get("games", []):
            if record.get("rules") == "chess" and record.get("end_time") and record.get("pgn"):
                game = games_from_pgn(record["pgn"])[0]
                if game.headers["Result"] != "*":
                    result.append({"pgn": serialize(game), "headers": dict(game.headers), "url": record.get("url")})
        return {"games": result}
    raise ValueError("Выберите Lichess или Chess.com.")

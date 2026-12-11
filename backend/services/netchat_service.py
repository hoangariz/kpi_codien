# -*- coding: utf-8 -*-
"""
NetChat Bot Integration Service (Mattermost v4 API)
- Base URL: https://bot-netchat.viettel.vn (qua BMS)
- Auth: Authorization: Bearer <BOT_TOKEN>
- Hỗ trợ SSL_VERIFY=false & IGNORE_SYSTEM_PROXY=true cho mạng nội bộ Viettel
- Rate Limit Guard: <= 8 requests / 60s, minimum 1.1s between requests, automatic retry on 429/5xx.
"""

import time
import threading
from collections import deque
from typing import Optional, List, Dict, Any, Tuple
try:
    import requests
except ImportError:
    requests = None

try:
    import urllib3
    # Tắt cảnh báo SSL khi chạy với SSL_VERIFY=false trong mạng nội bộ
    urllib3.disable_warnings(urllib3.exceptions.InsecureRequestWarning)
except Exception:
    pass

DEFAULT_NETCHAT_BASE_URL = "https://bot-netchat.viettel.vn"
DEFAULT_USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
)

_rate_lock = threading.Lock()
_request_timestamps: deque = deque()
_MAX_REQ_PER_MIN = 8  # Safe ceiling under Mattermost personal bot limit (10 req/min)
_MIN_INTERVAL_SEC = 1.1  # Burst max = 1


class NetChatError(Exception):
    def __init__(self, message: str, status_code: Optional[int] = None):
        super().__init__(message)
        self.status_code = status_code


def _wait_for_rate_limit():
    """Thread-safe sliding window rate limiter to prevent soft_suspended lockouts."""
    with _rate_lock:
        now = time.monotonic()
        while _request_timestamps and now - _request_timestamps[0] >= 60.0:
            _request_timestamps.popleft()

        if _request_timestamps:
            elapsed = now - _request_timestamps[-1]
            if elapsed < _MIN_INTERVAL_SEC:
                time.sleep(_MIN_INTERVAL_SEC - elapsed)
                now = time.monotonic()

        while len(_request_timestamps) >= _MAX_REQ_PER_MIN:
            oldest = _request_timestamps[0]
            sleep_for = 60.5 - (now - oldest)
            if sleep_for > 0:
                time.sleep(sleep_for)
            now = time.monotonic()
            while _request_timestamps and now - _request_timestamps[0] >= 60.0:
                _request_timestamps.popleft()

        _request_timestamps.append(time.monotonic())


def _normalize_base_url(base_url: Optional[str]) -> str:
    url = (base_url or DEFAULT_NETCHAT_BASE_URL).strip().rstrip("/")
    return url or DEFAULT_NETCHAT_BASE_URL


def _build_session(ignore_proxy: bool = True) -> Any:
    if requests is None:
        raise NetChatError(
            "Máy chủ chưa cài thư viện 'requests'. Vui lòng chạy: pip install -r requirements.txt",
            status_code=500,
        )
    session = requests.Session()
    session.trust_env = not ignore_proxy
    if ignore_proxy:
        session.proxies = {"http": None, "https": None}
    return session


def _request(
    method: str,
    base_url: str,
    token: str,
    path: str,
    json_body: Any = None,
    params: Optional[Dict[str, Any]] = None,
    files: Any = None,
    timeout: int = 25,
    max_retries: int = 2,
    verify_ssl: bool = False,
    ignore_proxy: bool = True,
) -> Any:
    if not token or not token.strip():
        raise NetChatError("Chưa cấu hình BOT_TOKEN của NetChat.", status_code=400)

    clean_base = _normalize_base_url(base_url)
    url = f"{clean_base}{path}"
    headers = {
        "Authorization": f"Bearer {token.strip()}",
        "User-Agent": DEFAULT_USER_AGENT,
        "Accept": "application/json",
    }
    if files is None:
        headers["Content-Type"] = "application/json"

    session = _build_session(ignore_proxy=ignore_proxy)
    last_err = None

    try:
        for attempt in range(max_retries + 1):
            _wait_for_rate_limit()
            try:
                resp = session.request(
                    method=method,
                    url=url,
                    headers=headers,
                    json=json_body,
                    params=params,
                    files=files,
                    timeout=timeout,
                    verify=verify_ssl,
                )
                if resp.status_code == 429:
                    retry_after = int(resp.headers.get("Retry-After", "10") or 10)
                    if attempt < max_retries:
                        time.sleep(min(retry_after, 30))
                        continue
                    raise NetChatError(
                        f"NetChat báo quá giới hạn tốc độ (HTTP 429). Vui lòng thử lại sau {retry_after}s.",
                        status_code=429,
                    )

                if resp.status_code >= 500 and attempt < max_retries:
                    time.sleep(2 * (attempt + 1))
                    continue

                if resp.status_code >= 400:
                    detail = resp.text
                    try:
                        err_json = resp.json()
                        detail = (
                            err_json.get("message")
                            or err_json.get("detailed_error")
                            or err_json.get("error")
                            or resp.text
                        )
                    except Exception:
                        pass
                    raise NetChatError(
                        f"NetChat API lỗi ({resp.status_code}): {detail}",
                        status_code=resp.status_code,
                    )

                if not resp.text:
                    return {}
                return resp.json()
            except NetChatError:
                raise
            except requests.RequestException as exc:
                last_err = exc
                if attempt < max_retries:
                    time.sleep(2 * (attempt + 1))
                    continue
                raise NetChatError(f"Không thể kết nối tới NetChat ({clean_base}): {exc}")
    finally:
        session.close()

    raise NetChatError(f"Lỗi gọi NetChat: {last_err}")


def get_bot_me(
    base_url: str,
    token: str,
    verify_ssl: bool = False,
    ignore_proxy: bool = True,
) -> Dict[str, Any]:
    """Lấy thông tin Bot hiện tại (GET /api/v4/users/me)."""
    return _request(
        "GET",
        base_url,
        token,
        "/api/v4/users/me",
        verify_ssl=verify_ssl,
        ignore_proxy=ignore_proxy,
    )


def get_bot_channels(
    base_url: str,
    token: str,
    bot_user_id: Optional[str] = None,
    verify_ssl: bool = False,
    ignore_proxy: bool = True,
) -> List[Dict[str, Any]]:
    """Lấy danh sách channel của bot (GET /api/v4/users/{user_id}/channels hoặc qua teams)."""
    uid = (bot_user_id or "").strip()
    if not uid:
        me = get_bot_me(base_url, token, verify_ssl=verify_ssl, ignore_proxy=ignore_proxy)
        uid = me.get("id", "")
    if not uid:
        raise NetChatError("Không xác định được BOT_USER_ID từ NetChat.")

    try:
        data = _request(
            "GET",
            base_url,
            token,
            f"/api/v4/users/{uid}/channels",
            verify_ssl=verify_ssl,
            ignore_proxy=ignore_proxy,
        )
        if isinstance(data, list) and len(data) > 0:
            return data
    except NetChatError:
        pass

    teams = _request(
        "GET",
        base_url,
        token,
        f"/api/v4/users/{uid}/teams",
        verify_ssl=verify_ssl,
        ignore_proxy=ignore_proxy,
    )
    all_channels: List[Dict[str, Any]] = []
    seen_ids = set()
    if isinstance(teams, list):
        for team in teams:
            tid = team.get("id")
            if not tid:
                continue
            try:
                chs = _request(
                    "GET",
                    base_url,
                    token,
                    f"/api/v4/users/{uid}/teams/{tid}/channels",
                    verify_ssl=verify_ssl,
                    ignore_proxy=ignore_proxy,
                )
                if isinstance(chs, list):
                    for ch in chs:
                        cid = ch.get("id")
                        if cid and cid not in seen_ids:
                            seen_ids.add(cid)
                            all_channels.append(ch)
            except NetChatError:
                continue
    return all_channels


def search_users(
    base_url: str,
    token: str,
    term: str,
    verify_ssl: bool = False,
    ignore_proxy: bool = True,
) -> List[Dict[str, Any]]:
    """Tìm user trên NetChat (POST /api/v4/users/search)."""
    data = _request(
        "POST",
        base_url,
        token,
        "/api/v4/users/search",
        json_body={"term": term.strip()},
        verify_ssl=verify_ssl,
        ignore_proxy=ignore_proxy,
    )
    return data if isinstance(data, list) else []


def get_user_by_username(
    base_url: str,
    token: str,
    username: str,
    verify_ssl: bool = False,
    ignore_proxy: bool = True,
) -> Dict[str, Any]:
    """Tra cứu user theo username (GET /api/v4/users/username/{username})."""
    return _request(
        "GET",
        base_url,
        token,
        f"/api/v4/users/username/{username.strip()}",
        verify_ssl=verify_ssl,
        ignore_proxy=ignore_proxy,
    )


def create_direct_channel(
    base_url: str,
    token: str,
    bot_user_id: str,
    target_user_id: str,
    verify_ssl: bool = False,
    ignore_proxy: bool = True,
) -> Dict[str, Any]:
    """Tạo/lấy kênh chat riêng DM (POST /api/v4/channels/direct)."""
    return _request(
        "POST",
        base_url,
        token,
        "/api/v4/channels/direct",
        json_body=[bot_user_id, target_user_id],
        verify_ssl=verify_ssl,
        ignore_proxy=ignore_proxy,
    )


def upload_file(
    base_url: str,
    token: str,
    channel_id: str,
    filename: str,
    file_bytes: bytes,
    content_type: str = "image/png",
    verify_ssl: bool = False,
    ignore_proxy: bool = True,
) -> str:
    """Upload file ảnh lên NetChat (POST /api/v4/files?channel_id=...) và trả về file_id."""
    res = _request(
        "POST",
        base_url,
        token,
        "/api/v4/files",
        params={"channel_id": channel_id.strip()},
        files={"files": (filename, file_bytes, content_type)},
        timeout=45,
        verify_ssl=verify_ssl,
        ignore_proxy=ignore_proxy,
    )
    infos = res.get("file_infos") or []
    if not infos or not infos[0].get("id"):
        raise NetChatError(f"Upload file '{filename}' không trả về file_id hợp lệ.")
    return infos[0]["id"]


def send_post(
    base_url: str,
    token: str,
    channel_id: str,
    message: str,
    file_ids: Optional[List[str]] = None,
    root_id: Optional[str] = None,
    verify_ssl: bool = False,
    ignore_proxy: bool = True,
) -> Dict[str, Any]:
    """Gửi tin nhắn lên NetChat (POST /api/v4/posts)."""
    payload: Dict[str, Any] = {
        "channel_id": channel_id.strip(),
        "message": message,
        "props": {},
    }
    if file_ids:
        payload["file_ids"] = file_ids
    if root_id and root_id.strip():
        payload["root_id"] = root_id.strip()
    return _request(
        "POST",
        base_url,
        token,
        "/api/v4/posts",
        json_body=payload,
        verify_ssl=verify_ssl,
        ignore_proxy=ignore_proxy,
    )


def send_report_with_images(
    base_url: str,
    token: str,
    channel_id: str,
    message: str,
    images: Optional[List[Tuple[str, bytes, str]]] = None,
    root_id: Optional[str] = None,
    verify_ssl: bool = False,
    ignore_proxy: bool = True,
) -> Dict[str, Any]:
    """Upload danh sách ảnh (nếu có) và gửi 1 bài post kèm các ảnh đó."""
    file_ids: List[str] = []
    for fname, raw_bytes, mime in (images or []):
        if raw_bytes:
            fid = upload_file(
                base_url,
                token,
                channel_id,
                fname,
                raw_bytes,
                mime or "image/png",
                verify_ssl=verify_ssl,
                ignore_proxy=ignore_proxy,
            )
            file_ids.append(fid)
    return send_post(
        base_url,
        token,
        channel_id,
        message,
        file_ids=file_ids,
        root_id=root_id,
        verify_ssl=verify_ssl,
        ignore_proxy=ignore_proxy,
    )

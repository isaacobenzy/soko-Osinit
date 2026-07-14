"""
app.py

Main FastAPI server for OSINT Investigation Platform.
Case-based investigation workflow with phone intelligence support.

Endpoints:
  POST /api/investigation/create       - Create investigation case
  POST /api/investigation/scan/{caseId}/{scanType}  - Run scan
  GET  /api/investigation/result/{caseId}         - Get results
  POST /api/phone/lookup               - Phone intelligence
  POST /api/phone/scan                 - Phone scan shortcut
  GET  /api/health                     - Health check
"""

from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from typing import Optional, Dict, Any, List
import asyncio
import os
import uuid
from dotenv import load_dotenv
import logging
import base64
import json
import re
import time
import hashlib

from sherlock_scan import light_scan
from deep_scan_service import deep_scan_service
from phone_intel import validate_and_analyze_phone
from database import db
import feedparser
import requests


# Load environment variables
load_dotenv(dotenv_path=os.path.join(os.path.dirname(__file__), ".env"))

# Configure logging
logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

# Initialize FastAPI app
app = FastAPI(
    title="OSINT Investigation Platform",
    description="Minimal, stable OSINT backend",
    version="1.0.0"
)

# ── CORS Configuration ──
# Frontend origins allowed to call the API.
# Set ALLOWED_ORIGINS in .env to the full comma-separated list (no paths, no trailing /).
# If unset/empty, built-in defaults below are used.
_DEFAULT_ALLOWED_ORIGINS = ",".join(
    [
        "http://localhost:3000",
        "http://127.0.0.1:3000",
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "https://soko-osinit.vercel.app",
        "https://conflict-osint-framework.vercel.app",
        "https://prod-sigtrackweb.sigtrackapp.com",
        "https://staging-sigtrackweb.sigtrackapp.com",
    ]
)


def _parse_cors_origins(raw: str) -> List[str]:
    origins: List[str] = []
    for part in raw.split(","):
        origin = part.strip().rstrip("/")
        if origin:
            origins.append(origin)
    return origins


_cors_env = (os.getenv("ALLOWED_ORIGINS") or "").strip()
ALLOWED_ORIGINS = _parse_cors_origins(_cors_env or _DEFAULT_ALLOWED_ORIGINS)
logger.info("CORS allow_origins=%s", ALLOWED_ORIGINS)

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# ── Request/Response Models ──
class CreateInvestigationRequest(BaseModel):
    """Create investigation request"""
    username: str = Field(..., min_length=2, max_length=100)
    email: Optional[str] = None
    phone: Optional[str] = None
    filters: Optional[dict] = None


class PhoneAnalysisRequest(BaseModel):
    """Phone analysis request"""
    phone_number: str = Field(..., min_length=7, max_length=20)
    country_code: Optional[str] = Field(None, min_length=2, max_length=2)
    scan_type: Optional[str] = Field("light", pattern="^(light|deep)$")

class AssistantMessage(BaseModel):
    role: str = Field(..., pattern="^(system|user|assistant)$")
    content: str = Field(..., min_length=1, max_length=8000)


class AssistantChatRequest(BaseModel):
    messages: List[AssistantMessage] = Field(..., min_length=1, max_length=20)
    current_path: Optional[str] = Field(None, max_length=200)
    case_id: Optional[str] = Field(None, max_length=200)


# ── Health Check ──
@app.get("/api/health")
async def health():
    """Health check endpoint"""
    return {
        "status": "healthy",
        "service": "OSINT Investigation Platform",
        "version": "1.0.0"
    }


# ── Debug Endpoints (for testing) ──
@app.get("/api/test/light-scan/{username}")
async def test_light_scan(username: str):
    """
    Simple test endpoint for light scan.
    Returns raw light scan results without investigation case.
    Use this to verify light_scan is working.
    
    Example: GET /api/test/light-scan/torvalds
    """
    try:
        logger.info(f"TEST: Running light scan for {username}")
        result = light_scan(username)
        
        logger.info(f"TEST: Light scan result: {result}")
        
        return {
            "status": "success",
            "endpoint": "test_light_scan",
            "username": username,
            "data": result.get("data"),
            "raw_result": result
        }
    except Exception as e:
        logger.error(f"TEST: Light scan error: {str(e)}")
        return {
            "status": "error",
            "endpoint": "test_light_scan",
            "error": str(e)
        }


# ── Utility Endpoints ──
@app.get("/api/username_suggestions")
async def username_suggestions(q: Optional[str] = None):
    """
    Username suggestions endpoint for autocomplete.
    Returns empty list for MVP (safe default).
    """
    if not q or len(q.strip()) < 2:
        return {
            "status": "success",
            "suggestions": []
        }
    return {
        "status": "success",
        "suggestions": []
    }

def _is_allowed_assistant_path(path: str) -> bool:
    if not path.startswith("/"):
        return False
    if path in {"/", "/investigations", "/new", "/live-tv", "/aviation", "/phone", "/ip", "/rss"}:
        return True
    if re.fullmatch(r"/case/[A-Za-z0-9_-]+", path):
        return True
    return False


def _extract_json_object(text: str) -> Optional[Dict[str, Any]]:
    if not text:
        return None
    start = text.find("{")
    end = text.rfind("}")
    if start == -1 or end == -1 or end <= start:
        return None
    candidate = text[start : end + 1]
    try:
        obj = json.loads(candidate)
    except Exception:
        return None
    if isinstance(obj, dict):
        return obj
    return None


def _openrouter_chat(messages: List[Dict[str, str]], model_override: Optional[str] = None) -> str:
    api_key = (os.getenv("OPENROUTER_API_KEY") or "").strip()
    model = (model_override or (os.getenv("OPENROUTER_MODEL") or "openai/gpt-5.2")).strip()
    site_url = (os.getenv("OPENROUTER_SITE_URL") or "").strip()
    app_name = (os.getenv("OPENROUTER_APP_NAME") or "").strip()
    if not api_key:
        raise RuntimeError("OpenRouter credentials missing")

    headers: Dict[str, str] = {
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json",
    }
    if site_url:
        headers["HTTP-Referer"] = site_url
    if app_name:
        headers["X-OpenRouter-Title"] = app_name

    def _call(m: str) -> requests.Response:
        return requests.post(
            "https://openrouter.ai/api/v1/chat/completions",
            headers=headers,
            json={
                "model": m,
                "messages": messages,
                "temperature": 0.2,
                "max_tokens": 500,
                "stream": False,
            },
            timeout=30,
        )

    resp = _call(model)

    body: Any = {}
    try:
        body = resp.json()
    except Exception:
        body = {}

    def _detail_from_body(b: Any) -> Optional[str]:
        if not isinstance(b, dict):
            return None
        err = b.get("error")
        if isinstance(err, dict):
            msg = err.get("message")
            if isinstance(msg, str) and msg.strip():
                return msg.strip()
        if isinstance(err, str) and err.strip():
            return err.strip()
        msg2 = b.get("message")
        if isinstance(msg2, str) and msg2.strip():
            return msg2.strip()
        return None

    if not resp.ok:
        status = int(resp.status_code)
        detail = _detail_from_body(body)
        fallback = (os.getenv("OPENROUTER_FALLBACK_MODEL") or "").strip()
        allow_fallback = bool(fallback) and fallback != model and status in {402, 429, 500, 502, 503, 504}
        if allow_fallback:
            try:
                resp2 = _call(fallback)
                body2: Any = {}
                try:
                    body2 = resp2.json()
                except Exception:
                    body2 = {}
                if resp2.ok:
                    body = body2
                    resp = resp2
                else:
                    detail2 = _detail_from_body(body2)
                    raise RuntimeError(f"OpenRouter error ({resp2.status_code}){': ' + detail2 if detail2 else ''}")
            except Exception as e:
                raise RuntimeError(f"OpenRouter error ({status}){': ' + detail if detail else ''}; fallback failed: {str(e)}")
        else:
            raise RuntimeError(f"OpenRouter error ({status}){': ' + detail if detail else ''}")

    choices = body.get("choices") if isinstance(body, dict) else None
    if isinstance(choices, list) and choices:
        msg = choices[0].get("message") or {}
        content = msg.get("content")
        if isinstance(content, str) and content.strip():
            return content

    raise RuntimeError("OpenRouter returned empty response")

_YT_HLS_CACHE: Dict[str, Dict[str, Any]] = {}

def _cache_get(cache: Dict[str, Dict[str, Any]], key: str) -> Optional[Dict[str, Any]]:
    item = cache.get(key)
    if not item:
        return None
    exp = item.get("expiresAt")
    if isinstance(exp, (int, float)) and exp > time.time():
        return item
    cache.pop(key, None)
    return None

def _cache_set(cache: Dict[str, Dict[str, Any]], key: str, value: Dict[str, Any], ttl_seconds: int) -> None:
    cache[key] = {"value": value, "expiresAt": time.time() + max(1, int(ttl_seconds))}

def _yt_dlp_extract_hls(video_url: str) -> Optional[str]:
    if not video_url:
        return None
    enabled = (os.getenv("YTDLP_ENABLE") or "").strip().lower() in {"1", "true", "yes", "on"}
    if not enabled:
        return None
    try:
        import yt_dlp  # type: ignore
    except Exception:
        return None

    ydl_opts: Dict[str, Any] = {
        "quiet": True,
        "no_warnings": True,
        "noplaylist": True,
        "skip_download": True,
        "format": "best",
    }
    cookiefile = (os.getenv("YTDLP_COOKIES_FILE") or "").strip()
    if cookiefile:
        ydl_opts["cookiefile"] = cookiefile
    ua = (os.getenv("YTDLP_USER_AGENT") or "").strip()
    if ua:
        ydl_opts["user_agent"] = ua

    try:
        with yt_dlp.YoutubeDL(ydl_opts) as ydl:
            info = ydl.extract_info(video_url, download=False)
    except Exception:
        return None

    if not isinstance(info, dict):
        return None

    for f in (info.get("formats") or []):
        if not isinstance(f, dict):
            continue
        u = f.get("url")
        if isinstance(u, str) and ".m3u8" in u:
            return u

    direct = info.get("url")
    if isinstance(direct, str) and ".m3u8" in direct:
        return direct
    return None

def _should_use_online(messages: List[Dict[str, str]]) -> bool:
    env = (os.getenv("OPENROUTER_USE_ONLINE") or "").strip().lower()
    if env in {"1", "true", "yes", "on"}:
        return True
    last = ""
    for m in reversed(messages):
        if m.get("role") == "user":
            last = str(m.get("content") or "")
            break
    q = last.lower()
    triggers = ["latest", "today", "current", "news", "search", "find", "lookup", "what happened", "who is", "where is", "when did"]
    return any(t in q for t in triggers)

def _openrouter_chat_with_optional_online(messages: List[Dict[str, str]]) -> str:
    model = (os.getenv("OPENROUTER_MODEL") or "openai/gpt-5.2").strip()
    if _should_use_online(messages) and ":online" not in model:
        return _openrouter_chat(messages, model_override=f"{model}:online")
    return _openrouter_chat(messages, model_override=model)

@app.get("/api/assistant/diagnostics")
async def assistant_diagnostics():
    api_key = (os.getenv("OPENROUTER_API_KEY") or "").strip()
    model = (os.getenv("OPENROUTER_MODEL") or "openai/gpt-5.2").strip()
    fallback = (os.getenv("OPENROUTER_FALLBACK_MODEL") or "").strip()
    site_url = (os.getenv("OPENROUTER_SITE_URL") or "").strip()
    app_name = (os.getenv("OPENROUTER_APP_NAME") or "").strip()
    online = (os.getenv("OPENROUTER_USE_ONLINE") or "").strip().lower()

    fingerprint = None
    if api_key:
        fingerprint = f"...{api_key[-6:]}" if len(api_key) >= 6 else "***"

    can_reach = False
    err = None
    if api_key:
        try:
            _openrouter_chat(
                [
                    {"role": "system", "content": "Return a single JSON object: {\"answer\":\"ok\",\"actions\":[]}"},
                    {"role": "user", "content": "ping"},
                ],
                model_override=model,
            )
            can_reach = True
        except Exception as e:
            err = str(e)

    return {
        "status": "ok",
        "data": {
            "openrouterConfigured": bool(api_key),
            "openrouterKeyFingerprint": fingerprint,
            "openrouterModel": model,
            "openrouterFallbackModel": fallback or None,
            "openrouterUseOnline": online or None,
            "openrouterSiteUrl": site_url or None,
            "openrouterAppName": app_name or None,
            "canReachOpenRouter": can_reach,
            "error": err,
        },
    }


@app.post("/api/assistant/chat")
async def assistant_chat(payload: AssistantChatRequest):
    routes = [
        {"label": "Dashboard", "path": "/"},
        {"label": "Investigations", "path": "/investigations"},
        {"label": "New Investigation", "path": "/new"},
        {"label": "Live TV", "path": "/live-tv"},
        {"label": "Aviation", "path": "/aviation"},
        {"label": "Phone Intel", "path": "/phone"},
        {"label": "IP Intel", "path": "/ip"},
        {"label": "RSS Feeds", "path": "/rss"},
        {"label": "Case Detail", "path": "/case/{id}"},
    ]

    system = (
        "You are an in-app assistant for an OSINT investigation web app.\n"
        "Your job: answer questions and optionally suggest navigation actions.\n"
        "You may use up-to-date public information when asked.\n"
        "If you cite public information, include short source URLs inside the answer text.\n"
        "Do not repeat the user's question back to them.\n"
        "You must respond with a single JSON object, no markdown.\n"
        'Schema: {"answer": string, "actions": [{"type":"navigate","path": string, "label": string}]}\n'
        "Only suggest paths that exist in this app.\n"
        f"Known routes: {json.dumps(routes)}\n"
        f"Current path: {payload.current_path or ''}\n"
        f"Active case id: {payload.case_id or ''}\n"
        "If you are unsure, provide an answer and return actions: []"
    )

    history: List[Dict[str, str]] = [{"role": "system", "content": system}]
    for m in payload.messages[-20:]:
        history.append({"role": m.role, "content": m.content})

    openrouter_key = (os.getenv("OPENROUTER_API_KEY") or "").strip()
    if not openrouter_key:
        return {
            "status": "ok",
            "data": {
                "answer": (
                    "AI assistant is not configured yet.\n"
                    "Set backend environment variables and restart the backend:\n"
                    "- OPENROUTER_API_KEY\n"
                    "- OPENROUTER_MODEL (optional, default: openai/gpt-5.2)\n"
                    "- OPENROUTER_SITE_URL (optional)\n"
                    "- OPENROUTER_APP_NAME (optional)\n"
                    "- OPENROUTER_USE_ONLINE (optional, true/false)\n"
                ),
                "actions": [],
            },
        }

    try:
        raw = _openrouter_chat_with_optional_online(history)
    except Exception as e:
        msg = str(e) if isinstance(e, Exception) else "Request failed"
        return {"status": "ok", "data": {"answer": f"AI assistant request failed: {msg}", "actions": []}}

    obj = _extract_json_object(raw)
    if not obj:
        return {"status": "ok", "data": {"answer": raw.strip(), "actions": []}}

    answer = obj.get("answer")
    if not isinstance(answer, str) or not answer.strip():
        answer = raw.strip()

    actions_in = obj.get("actions")
    actions_out: List[Dict[str, str]] = []
    if isinstance(actions_in, list):
        for a in actions_in[:3]:
            if not isinstance(a, dict):
                continue
            t = a.get("type")
            path = a.get("path")
            label = a.get("label")
            if t != "navigate":
                continue
            if not isinstance(path, str) or not _is_allowed_assistant_path(path):
                continue
            if not isinstance(label, str) or not label.strip():
                label = "Navigate"
            actions_out.append({"type": "navigate", "path": path, "label": label.strip()})

    return {"status": "ok", "data": {"answer": answer.strip(), "actions": actions_out}}


@app.get("/api/investigation/list")
async def list_investigations(page: int = 1, limit: int = 10):
    """
    List investigation cases.
    
    Response:
      {
        "status": "success",
        "data": [...],
        "pagination": {
          "page": 1,
          "limit": 10,
          "total": N
        }
      }
    """
    try:
        case_list = db.list_cases()
        total = len(case_list)
        
        # Paginate
        start = (page - 1) * limit
        end = start + limit
        paginated = case_list[start:end]
        
        return {
            "status": "success",
            "data": paginated,
            "pagination": {
                "page": page,
                "limit": limit,
                "total": total
            }
        }
    except Exception as e:
        logger.error(f"Error listing investigations: {str(e)}")
        return {
            "status": "error",
            "error": "Failed to list investigations"
        }


# ── Investigation Endpoints ──
@app.post("/api/investigation/create")
async def create_investigation(request: CreateInvestigationRequest):
    """
    Create a new investigation case with optional filters.
    
    Request:
      {
        "username": "target_username",
        "email": "optional@email.com",
        "phone": "+1234567890",
        "filters": {
          "platforms": ["twitter", "github"],
          "exclude_age": true,
          "scan_depth": "deep"
        }
      }
    
    Response:
      {
        "status": "success",
        "case_id": "uuid-string",
        "data": {
          "username": "target_username",
          ...
        }
      }
    """
    try:
        username = request.username.strip()
        
        if not username or len(username) < 2:
            return {
                "status": "error",
                "error": "Username must be at least 2 characters"
            }
        
        # Create case ID
        case_id = str(uuid.uuid4())
        
        # Store case data in database
        filters = request.filters or {}
        case = db.create_case(
            case_id=case_id,
            username=username,
            email=request.email,
            phone=request.phone,
            filters=filters
        )
        
        logger.info(f"Investigation case created: {case_id} for {username} with filters: {filters}")
        
        return {
            "status": "success",
            "case_id": case_id,
            "data": {
                "case_id": case_id,
                "username": username,
                "status": "created",
                "filters": filters
            }
        }
    
    except Exception as e:
        logger.error(f"Error creating investigation: {str(e)}")
        return {
            "status": "error",
            "error": "Failed to create investigation case"
        }


@app.post("/api/investigation/scan/{case_id}/{scan_type}")
async def start_scan(case_id: str, scan_type: str):
    """
    Run a scan on investigation case.
    Scan types: 'light' or 'deep'
    
    Response:
      {
        "status": "success",
        "case_id": "uuid",
        "data": {...scan results...},
        "graph": null
      }
    """
    try:
        case = db.get_case(case_id)
        if not case:
            return {
                "status": "error",
                "error": "Case not found"
            }
        
        username = case["username"]
        email = case.get("email")
        
        if scan_type not in ["light", "deep"]:
            return {
                "status": "error",
                "error": "Invalid scan type. Must be 'light' or 'deep'."
            }
        
        logger.info(f"Starting {scan_type} scan for case {case_id}")
        
        # Run appropriate scan
        if scan_type == "light":
            result = light_scan(username)
        else:  # deep
            # Use enhanced deep scan service
            result = deep_scan_service.deep_scan(username, email)
        
        if not result.get("success"):
            return {
                "status": "error",
                "error": result.get("error", "Scan failed"),
                "case_id": case_id
            }
        
        # Store result in database
        scan_data = result["data"]
        if scan_type == "light":
            db.set_light_scan_result(case_id, scan_data)
        else:
            db.set_deep_scan_result(case_id, scan_data)
        
        logger.info(f"Scan result for {case_id}: {scan_data}")
        
        return {
            "status": "success",
            "case_id": case_id,
            "data": scan_data,
            "graph": None  # Frontend expects this key
        }
    
    except Exception as e:
        logger.error(f"Scan error: {str(e)}")
        return {
            "status": "error",
            "error": "Scan failed. Please try again.",
            "case_id": case_id
        }


@app.get("/api/investigation/result/{case_id}")
async def get_investigation_result(case_id: str):
    """
    Get investigation result for a case.
    
    Response:
      {
        "status": "success",
        "case_id": "uuid",
        "data": {...},
        "graph": {...}
      }
    """
    try:
        case = db.get_case(case_id)
        if not case:
            return {
                "status": "error",
                "error": "Case not found"
            }
        
        # Return most recent scan result
        scan_result = case.get("deep_scan_result") or case.get("light_scan_result")
        
        if not scan_result:
            return {
                "status": "error",
                "error": "No scan results found for this case"
            }
        
        return {
            "status": "success",
            "case_id": case_id,
            "data": scan_result,
            "graph": None  # Frontend expects this
        }
    
    except Exception as e:
        logger.error(f"Error getting result: {str(e)}")
        return {
            "status": "error",
            "error": "Failed to retrieve result"
        }


@app.get("/api/investigation/status/{case_id}")
async def get_investigation_status(case_id: str):
    """
    Get investigation status for a case.
    
    Response:
      {
        "status": "success",
        "case_id": "uuid",
        "data": {
          "status": "created|light_complete|deep_complete",
          "scan_type": "light|deep",
          "username": "...",
          "profile_count": 5,
          "risk_score": 10,
          "risk_level": "low"
        }
      }
    """
    try:
        case = db.get_case(case_id)
        if not case:
            return {
                "status": "error",
                "error": "Case not found"
            }
        
        current_status = case.get("status", "created")
        
        # Get scan result if available
        scan_result = case.get("deep_scan_result") or case.get("light_scan_result")
        profile_count = scan_result.get("count", 0) if scan_result else 0
        risk_score = scan_result.get("threat_score", 10) if scan_result else 10
        
        # Determine risk level
        if risk_score >= 70:
            risk_level = "high"
        elif risk_score >= 40:
            risk_level = "medium"
        else:
            risk_level = "low"
        
        # Extract scan type from status
        scan_type = "deep" if "deep" in current_status else "light"
        
        return {
            "status": "success",
            "case_id": case_id,
            "data": {
                "status": current_status,
                "scan_type": scan_type,
                "username": case.get("username"),
                "profile_count": profile_count,
                "risk_score": risk_score,
                "risk_level": risk_level
            }
        }
    
    except Exception as e:
        logger.error(f"Error getting status: {str(e)}")
        return {
            "status": "error",
            "error": "Failed to retrieve status"
        }


@app.delete("/api/investigation/delete/{case_id}")
async def delete_investigation(case_id: str):
    """
    Delete an investigation case.
    
    Response:
      {
        "status": "success",
        "message": "Investigation deleted"
      }
    """
    try:
        case = db.get_case(case_id)
        if not case:
            return {
                "status": "error",
                "error": "Case not found"
            }
        
        db.delete_case(case_id)
        
        return {
            "status": "success",
            "message": "Investigation deleted"
        }
    
    except Exception as e:
        logger.error(f"Error deleting investigation: {str(e)}")
        return {
            "status": "error",
            "error": "Failed to delete investigation"
        }


# ── Graph Endpoints ──
@app.get("/api/graph/{case_id}")
async def get_graph(case_id: str):
    """
    Get graph data (nodes and edges) for a case.
    Constructs network graph from findings, emails, devices, and mentions.
    
    Response:
      {
        "status": "success",
        "graph": {
          "nodes": [...],
          "edges": [...],
          "statistics": {...}
        }
      }
    """
    try:
        case = db.get_case(case_id)
        if not case:
            return {
                "status": "error",
                "error": "Case not found",
                "graph": None
            }
        
        scan_result = case.get("deep_scan_result") or case.get("light_scan_result")
        
        if not scan_result:
            return {
                "status": "error",
                "error": "No scan results found",
                "graph": None
            }
        
        username = case.get("username", "unknown")
        nodes = []
        edges = []
        node_ids = set()
        
        # 1. Add target username as central node
        target_node_id = f"user_{username}"
        nodes.append({
            "id": target_node_id,
            "label": f"@{username}",
            "type": "profile",
            "size": 30,
            "title": f"Target: {username}",
            "color": "#ef4444"
        })
        node_ids.add(target_node_id)
        
        # 2. Add platform nodes from findings
        findings = scan_result.get("findings", [])
        for finding in findings:
            if finding.get("found"):
                platform = finding.get("platform", "unknown")
                platform_node_id = f"platform_{platform.lower()}"
                
                if platform_node_id not in node_ids:
                    nodes.append({
                        "id": platform_node_id,
                        "label": platform,
                        "type": "platform",
                        "size": 20,
                        "title": f"{platform}",
                        "color": "#06b6d4"
                    })
                    node_ids.add(platform_node_id)
                
                # Add edge from user to platform
                edges.append({
                    "from": target_node_id,
                    "to": platform_node_id,
                    "label": "found_on",
                    "type": "CONNECTED_TO",
                    "title": f"Profile found on {platform}",
                    "color": "#06b6d4"
                })
        
        # 3. Add email nodes
        emails = scan_result.get("emails", [])
        for email in emails:
            email_str = email if isinstance(email, str) else email.get("email", "")
            if email_str:
                email_node_id = f"email_{email_str.replace('@', '_').replace('.', '_')}"
                
                if email_node_id not in node_ids:
                    nodes.append({
                        "id": email_node_id,
                        "label": email_str,
                        "type": "email",
                        "size": 16,
                        "title": f"Email: {email_str}",
                        "color": "#f59e0b"
                    })
                    node_ids.add(email_node_id)
                
                # Add edge from user to email
                edges.append({
                    "from": target_node_id,
                    "to": email_node_id,
                    "label": "uses",
                    "type": "USES_EMAIL",
                    "title": f"Associated email",
                    "color": "#f59e0b"
                })
        
        # 4. Add device nodes (from Shodan/intelligence)
        devices = scan_result.get("devices", [])
        for device in devices:
            ip = device.get("ip_str", "unknown")
            port = device.get("port", "unknown")
            service = device.get("service", "unknown")
            
            device_node_id = f"device_{ip}_{port}"
            
            if device_node_id not in node_ids:
                nodes.append({
                    "id": device_node_id,
                    "label": f"{ip}:{port}",
                    "type": "server",
                    "size": 14,
                    "title": f"{service} on {ip}:{port}",
                    "color": "#a855f7"
                })
                node_ids.add(device_node_id)
            
            # Add edge from user to device
            edges.append({
                "from": target_node_id,
                "to": device_node_id,
                "label": "connected_to",
                "type": "CONNECTED_TO",
                "title": f"Device: {service}",
                "color": "#a855f7"
            })
        
        # 5. Add mention nodes (only if they have threat keywords)
        mentions = scan_result.get("mentions", [])
        mention_count = 0
        for i, mention in enumerate(mentions):
            if isinstance(mention, dict) and mention.get("keywords"):  # Only add if has threat keywords
                mention_text = mention.get("text", "mention")[:30]
                mention_node_id = f"mention_{i}"
                
                nodes.append({
                    "id": mention_node_id,
                    "label": mention_text,
                    "type": "mention",
                    "size": 14,
                    "title": mention.get("text", ""),
                    "color": "#3b82f6"
                })
                
                # Add edge from user to mention
                edges.append({
                    "from": target_node_id,
                    "to": mention_node_id,
                    "label": "mentioned_in",
                    "type": "MENTIONS",
                    "title": f"Found in: {mention.get('source', 'web')}",
                    "color": "#3b82f6"
                })
                mention_count += 1
        
        # 6. Add breach nodes if any
        breaches = scan_result.get("breaches", [])
        for i, breach in enumerate(breaches):
            breach_name = breach.get("Name", f"Breach_{i}")
            breach_node_id = f"breach_{breach_name.lower().replace(' ', '_')}"
            
            if breach_node_id not in node_ids:
                nodes.append({
                    "id": breach_node_id,
                    "label": breach_name,
                    "type": "breach",
                    "size": 14,
                    "title": f"Data Breach: {breach.get('Title', breach_name)}",
                    "color": "#dc2626"
                })
                node_ids.add(breach_node_id)
            
            # Add edge from user to breach
            edges.append({
                "from": target_node_id,
                "to": breach_node_id,
                "label": "breached_in",
                "type": "REPORTED_AS",
                "title": f"Involved in {breach_name}",
                "color": "#dc2626"
            })
        
        graph = {
            "nodes": nodes,
            "edges": edges,
            "statistics": {
                "total_nodes": len(nodes),
                "total_edges": len(edges),
                "node_types": {},
                "edge_types": {},
            }
        }
        
        # Count node and edge types
        for node in nodes:
            node_type = node.get("type", "unknown")
            graph["statistics"]["node_types"][node_type] = graph["statistics"]["node_types"].get(node_type, 0) + 1
        
        for edge in edges:
            edge_type = edge.get("type", "unknown")
            graph["statistics"]["edge_types"][edge_type] = graph["statistics"]["edge_types"].get(edge_type, 0) + 1
        
        return {
            "status": "success",
            "graph": graph
        }
    
    except Exception as e:
        logger.error(f"Error getting graph: {str(e)}")
        return {
            "status": "error",
            "error": "Failed to retrieve graph data",
            "graph": None
        }


@app.get("/api/graph/{case_id}/statistics")
async def get_graph_statistics(case_id: str):
    """
    Get graph statistics for a case.
    
    Response:
      {
        "status": "success",
        "statistics": {
          "total_nodes": N,
          "total_edges": M,
          "node_types": {...},
          "edge_types": {...},
          "density": float,
          "avg_degree": float
        }
      }
    """
    try:
        graph_response = await get_graph(case_id)
        
        if not graph_response.get("graph"):
            return {
                "status": "error",
                "error": "No graph data available",
                "statistics": None
            }
        
        graph = graph_response["graph"]
        nodes = graph.get("nodes", [])
        edges = graph.get("edges", [])
        
        total_nodes = len(nodes)
        total_edges = len(edges)
        
        # Calculate density (edges / max_possible_edges)
        max_edges = total_nodes * (total_nodes - 1) / 2 if total_nodes > 1 else 1
        density = total_edges / max_edges if max_edges > 0 else 0
        
        # Calculate average degree
        node_degrees = {}
        for edge in edges:
            from_id = edge.get("from")
            to_id = edge.get("to")
            node_degrees[from_id] = node_degrees.get(from_id, 0) + 1
            node_degrees[to_id] = node_degrees.get(to_id, 0) + 1
        
        avg_degree = sum(node_degrees.values()) / total_nodes if total_nodes > 0 else 0
        
        statistics = {
            "total_nodes": total_nodes,
            "total_edges": total_edges,
            "density": round(density, 4),
            "average_degree": round(avg_degree, 2),
            "node_types": graph.get("statistics", {}).get("node_types", {}),
            "edge_types": graph.get("statistics", {}).get("edge_types", {})
        }
        
        return {
            "status": "success",
            "statistics": statistics
        }
    
    except Exception as e:
        logger.error(f"Error getting graph statistics: {str(e)}")
        return {
            "status": "error",
            "error": "Failed to retrieve graph statistics",
            "statistics": None
        }


# ── Phone Intelligence Endpoints ──
@app.post("/api/phone/lookup")
async def phone_lookup(request: PhoneAnalysisRequest):
    """
    Phone intelligence lookup.
    
    Request:
      {
        "phone_number": "+233XXXXXXXXX",
        "country_code": "GH",
        "scan_type": "light"
      }
    
    Response:
      {
        "status": "success",
        "data": {
          "number": "+233XXXXXXXXX",
          "country": "Ghana",
          "carrier": "MTN",
          ...
        }
      }
    """
    try:
        phone = request.phone_number.strip()
        country_code = request.country_code.upper() if request.country_code else None
        
        if not phone or len(phone) < 7:
            return {
                "status": "error",
                "error": "Invalid phone number format"
            }
        
        logger.info(f"Phone lookup: {phone}")
        result = validate_and_analyze_phone(phone, country_code)
        
        if "error" in result:
            return {
                "status": "error",
                "error": result.get("error", "Phone analysis failed")
            }
        
        return {
            "status": "success",
            "data": result
        }
    
    except Exception as e:
        logger.error(f"Phone lookup error: {str(e)}")
        return {
            "status": "error",
            "error": "Phone analysis failed. Please verify the number and try again."
        }


@app.post("/api/phone/scan")
async def phone_scan(request: PhoneAnalysisRequest):
    """
    Simplified phone scan endpoint (same as lookup).
    """
    return await phone_lookup(request)

WORLD_MONITOR_REGION_GROUPS: Dict[str, List[str]] = {
    "ghana": ["joy-news-gh", "citi-tv-gh", "gtv-gh"],
    "africa": ["africanews", "channels-tv", "ktn-news", "enca", "sabc-news", "arise-news"],
    "na": ["bloomberg", "cnbc", "yahoo", "cnn", "fox-news", "newsmax", "abc-news", "cbs-news", "nbc-news", "cbc-news", "ctv-news", "reuters-tv", "nasa"],
    "eu": ["sky", "euronews", "dw", "france24", "bbc-news", "gb-news", "the-guardian", "france24-en", "phoenix", "rtp3", "welt", "rtve", "trt-haber", "ntv-turkey", "cnn-turk", "tv-rain", "rt", "tvp-info", "telewizja-republika", "tagesschau24", "euronews-fr", "euronews-gr", "skai-tv", "ert-news", "france24-fr", "france-info", "bfmtv", "tv5monde-info", "nrk1", "aljazeera-balkans"],
    "latam": ["cnn-brasil", "jovem-pan", "record-news", "band-jornalismo", "tn-argentina", "c5n", "milenio", "noticias-caracol", "ntn24", "t13", "dw-espanol", "rt-espanol", "cgtn-espanol"],
    "asia": ["tbs-news", "ann-news", "ntv-news", "cti-news", "cgtn", "wion", "ndtv", "cna-asia", "nhk-world", "arirang-news", "india-today", "abp-news"],
    "me": ["alarabiya", "aljazeera", "al-hadath", "sky-news-arabia", "trt-world", "iran-intl", "press-tv", "cgtn-arabic", "kan-11", "i24-news", "asharq-news", "aljazeera-arabic", "aljazeera-mubasher", "alarabiya-business", "al-qahera-news", "dw-arabic", "rt-arabic", "rudaw"],
    "oc": ["abc-news-au"],
}

WORLD_MONITOR_LIVE_CHANNELS: List[Dict[str, Any]] = [
    {"id": "aljazeera", "name": "AlJazeera", "handle": "@AlJazeeraEnglish", "fallbackVideoId": "gCNeDWCI0vo", "useFallbackOnly": True},
]


@app.get("/api/worldmonitor/sidebar")
async def worldmonitor_sidebar():
    id_to_region: Dict[str, str] = {}
    for region, ids in WORLD_MONITOR_REGION_GROUPS.items():
        for cid in ids:
            if cid not in id_to_region:
                id_to_region[cid] = region

    live_channels: List[Dict[str, Any]] = []
    for ch in WORLD_MONITOR_LIVE_CHANNELS:
        cid = str(ch.get("id") or "")
        handle = ch.get("handle")
        hls_url = ch.get("hlsUrl")
        url = ""
        if isinstance(hls_url, str) and hls_url:
            url = hls_url
        elif isinstance(handle, str) and handle:
            url = f"https://www.youtube.com/{handle}/live"

        if not url:
            continue

        live_channels.append(
            {
                "id": cid,
                "name": ch.get("name") or cid,
                "region": id_to_region.get(cid, "world"),
                "handle": handle,
                "url": url,
                "fallbackVideoId": ch.get("fallbackVideoId"),
                "hlsUrl": hls_url,
                "useFallbackOnly": bool(ch.get("useFallbackOnly")),
                "geoAvailability": ch.get("geoAvailability"),
            }
        )

    live_cams = [
        {"id": "jerusalem", "city": "Jerusalem", "country": "Israel", "region": "middle-east", "channelHandle": "@TheWesternWall", "fallbackVideoId": "UyduhBUpO7Q"},
        {"id": "tehran", "city": "Tehran", "country": "Iran", "region": "middle-east", "channelHandle": "@IranHDCams", "fallbackVideoId": "-zGuR1qVKrU"},
        {"id": "kyiv", "city": "Kyiv", "country": "Ukraine", "region": "europe", "channelHandle": "@DWNews", "fallbackVideoId": "-Q7FuPINDjA"},
        {"id": "london", "city": "London", "country": "UK", "region": "europe", "channelHandle": "@EarthCam", "fallbackVideoId": "Lxqcg1qt0XU"},
        {"id": "new-york", "city": "New York", "country": "USA", "region": "americas", "channelHandle": "@EarthCam", "fallbackVideoId": "4qyZLflp-sI"},
        {"id": "taipei", "city": "Taipei", "country": "Taiwan", "region": "asia", "channelHandle": "@JackyWuTaipei", "fallbackVideoId": "z_fY1pj1VBw"},
        {"id": "iss-earth", "city": "ISS Earth View", "country": "Space", "region": "space", "channelHandle": "@NASA", "fallbackVideoId": "vytmBNhc9ig"},
    ]

    rss_feeds = [
        {"id": "bbc-world", "name": "BBC World", "category": "News", "url": "https://feeds.bbci.co.uk/news/world/rss.xml"},
        {"id": "guardian-world", "name": "Guardian World", "category": "News", "url": "https://www.theguardian.com/world/rss"},
        {"id": "ap-news", "name": "AP News (via Google News)", "category": "News", "url": "https://news.google.com/rss/search?q=site:apnews.com&hl=en-US&gl=US&ceid=US:en"},
        {"id": "reuters-world", "name": "Reuters World (via Google News)", "category": "News", "url": "https://news.google.com/rss/search?q=site:reuters.com+world&hl=en-US&gl=US&ceid=US:en"},
        {"id": "cnn-world", "name": "CNN World (via Google News)", "category": "News", "url": "https://news.google.com/rss/search?q=site:cnn.com+world+news+when:1d&hl=en-US&gl=US&ceid=US:en"},
        {"id": "npr", "name": "NPR News", "category": "News", "url": "https://feeds.npr.org/1001/rss.xml"},
        {"id": "politico", "name": "Politico", "category": "News", "url": "https://rss.politico.com/politics-news.xml"},
        {"id": "axios", "name": "Axios", "category": "News", "url": "https://api.axios.com/feed/"},
        {"id": "bbc-africa", "name": "BBC Africa", "category": "Africa", "url": "https://feeds.bbci.co.uk/news/world/africa/rss.xml"},
        {"id": "aljazeera", "name": "Al Jazeera", "category": "Conflict", "url": "https://www.aljazeera.com/xml/rss/all.xml"},
        {"id": "un-news", "name": "UN News", "category": "Conflict", "url": "https://news.un.org/feed/subscribe/en/news/all/rss.xml"},
        {"id": "dw-news", "name": "DW News", "category": "News", "url": "https://rss.dw.com/rdf/rss-en-all"},
        {"id": "pulse-ghana", "name": "Pulse Ghana", "category": "Ghana", "url": "https://pulse.com.gh/rss"},
        {"id": "myjoyonline", "name": "MyJoyOnline", "category": "Ghana", "url": "https://www.myjoyonline.com/feed"},
        {"id": "ghheadlines", "name": "GhHeadlines", "category": "Ghana", "url": "https://ghheadlines.com/rss"},
        {"id": "ghanaian-times", "name": "Ghanaian Times", "category": "Ghana", "url": "https://ghanaiantimes.com.gh/feed"},
        {"id": "accra-mail", "name": "Accra Mail", "category": "Ghana", "url": "https://accramail.com/feed"},
        {"id": "herald-ghana", "name": "The Herald Ghana", "category": "Ghana", "url": "https://theheraldghana.com/feed"},
        {"id": "adomonline", "name": "AdomOnline", "category": "Ghana", "url": "https://www.adomonline.com/feed"},
        {"id": "ghanaian-standard", "name": "The Ghanaian Standard", "category": "Ghana", "url": "https://ghstandard.com/feed"},
        {"id": "jbklutse", "name": "JBKlutse", "category": "Ghana", "url": "https://jbklutse.com/feed"},
        {"id": "soccanews", "name": "SoccaNews", "category": "Ghana", "url": "https://soccanews.com/feed"},
        {"id": "akonnornews", "name": "AkonnorNews", "category": "Ghana", "url": "https://akonnornews.com/feed"},
        {"id": "mfidie", "name": "Mfidie", "category": "Ghana", "url": "https://mfidie.com/feed"},
    ]

    return {
        "status": "ok",
        "data": {
            "liveChannels": live_channels,
            "liveCams": live_cams,
            "rssFeeds": rss_feeds
        }
    }


def _strip_html(s: str) -> str:
    return re.sub(r"<[^>]+>", "", s or "").strip()


def _b64_id(s: str) -> str:
    raw = (s or "").encode("utf-8", errors="ignore")
    return hashlib.sha256(raw).hexdigest()[:24]


def _yt_oembed(video_id: str) -> Dict[str, Optional[str]]:
    try:
        resp = requests.get(
            "https://www.youtube.com/oembed",
            params={"url": f"https://www.youtube.com/watch?v={video_id}", "format": "json"},
            headers={"User-Agent": "Mozilla/5.0"},
            timeout=8,
        )
        if not resp.ok:
            return {"channelName": None, "title": None}
        data = resp.json()
        return {"channelName": data.get("author_name"), "title": data.get("title")}
    except Exception:
        return {"channelName": None, "title": None}


def _yt_scrape_live(handle: str) -> Dict[str, Any]:
    ch = handle.strip()
    if not ch:
        return {"videoId": None, "isLive": False, "channelExists": False, "channelName": None, "channelId": None, "hlsUrl": None}
    if not ch.startswith("@"):
        ch = f"@{ch}"

    try:
        headers = {
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36",
            "Accept-Language": "en-US,en;q=0.9",
            "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        }
        cookies = {"CONSENT": "YES+1"}

        resp = requests.get(f"https://www.youtube.com/{ch}/live", headers=headers, cookies=cookies, timeout=12, allow_redirects=True)
        if not resp.ok:
            return {"videoId": None, "isLive": False, "channelExists": False, "channelName": None, "channelId": None, "hlsUrl": None}
        html = resp.text

        channel_exists = ('"channelId"' in html) or ("og:url" in html)

        channel_id = None
        cm = re.search(r'"channelId"\s*:\s*"(UC[0-9A-Za-z_-]{20,})"', html)
        if cm:
            channel_id = cm.group(1)

        channel_name = None
        m = re.search(r'"ownerChannelName"\s*:\s*"([^"]+)"', html)
        if m:
            channel_name = m.group(1)
        else:
            m2 = re.search(r'"author"\s*:\s*"([^"]+)"', html)
            if m2:
                channel_name = m2.group(1)

        video_id = None
        is_live = False
        idx = html.find('"videoDetails"')
        if idx != -1:
            block = html[idx: idx + 6000]
            vm = re.search(r'"videoId"\s*:\s*"([A-Za-z0-9_-]{11})"', block)
            live_m = re.search(r'"isLive"\s*:\s*true', block)
            if vm and live_m:
                video_id = vm.group(1)
                is_live = True

        hls_url = None
        hm = re.search(r'"hlsManifestUrl"\s*:\s*"([^"]+)"', html)
        if hm and video_id and is_live:
            hls_url = hm.group(1).replace("\\u0026", "&")

        if not video_id:
            try:
                sresp = requests.get(f"https://www.youtube.com/{ch}/streams", headers=headers, cookies=cookies, timeout=12, allow_redirects=True)
                if sresp.ok:
                    streams_html = sresp.text
                    sm = re.search(r'"gridVideoRenderer"\s*:\s*\{[\s\S]{0,4000}?"videoId"\s*:\s*"([A-Za-z0-9_-]{11})"', streams_html)
                    if not sm:
                        sm = re.search(r'"videoRenderer"\s*:\s*\{[\s\S]{0,4000}?"videoId"\s*:\s*"([A-Za-z0-9_-]{11})"', streams_html)
                    if not sm:
                        sm = re.search(r'"videoId"\s*:\s*"([A-Za-z0-9_-]{11})"', streams_html)
                    if sm:
                        video_id = sm.group(1)
                    if not channel_id:
                        cm2 = re.search(r'"channelId"\s*:\s*"(UC[0-9A-Za-z_-]{20,})"', streams_html)
                        if cm2:
                            channel_id = cm2.group(1)
                    if not channel_name:
                        m3 = re.search(r'"ownerChannelName"\s*:\s*"([^"]+)"', streams_html)
                        if m3:
                            channel_name = m3.group(1)
            except Exception:
                pass

        if not video_id and channel_id:
            try:
                feed = requests.get(f"https://www.youtube.com/feeds/videos.xml?channel_id={channel_id}", headers=headers, timeout=12, allow_redirects=True)
                if feed.ok:
                    fm = re.search(r"<yt:videoId>([A-Za-z0-9_-]{11})</yt:videoId>", feed.text)
                    if fm:
                        video_id = fm.group(1)
            except Exception:
                pass

        if video_id:
            cache_key = f"yt-hls:{video_id}"
            cached = _cache_get(_YT_HLS_CACHE, cache_key)
            if cached:
                v = cached.get("value") or {}
                h = v.get("hlsUrl")
                if isinstance(h, str) and h:
                    hls_url = h
            else:
                hls = _yt_dlp_extract_hls(f"https://www.youtube.com/watch?v={video_id}")
                if isinstance(hls, str) and hls:
                    hls_url = hls
                    _cache_set(_YT_HLS_CACHE, cache_key, {"hlsUrl": hls}, 300)

        return {"videoId": video_id, "isLive": is_live, "channelExists": channel_exists, "channelName": channel_name, "channelId": channel_id, "hlsUrl": hls_url}
    except Exception:
        return {"videoId": None, "isLive": False, "channelExists": False, "channelName": None, "channelId": None, "hlsUrl": None}


@app.get("/api/youtube/live")
async def youtube_live(channel: Optional[str] = None, videoId: Optional[str] = None):
    if not channel and not videoId:
        return {"status": "error", "error": "Missing channel or videoId parameter"}

    if videoId:
        if not re.fullmatch(r"[A-Za-z0-9_-]{11}", videoId):
            return {"status": "error", "error": "Invalid videoId"}
        meta = _yt_oembed(videoId)
        return {"status": "ok", "data": {"videoId": videoId, "channelName": meta.get("channelName"), "title": meta.get("title")}}

    data = _yt_scrape_live(channel or "")
    return {"status": "ok", "data": data}


AVIATION_RSS_FEEDS = [
    {"url": "https://www.flightglobal.com/rss", "name": "FlightGlobal"},
    {"url": "https://simpleflying.com/feed/", "name": "Simple Flying"},
    {"url": "https://aerotime.aero/feed", "name": "AeroTime"},
    {"url": "https://thepointsguy.com/feed/", "name": "The Points Guy"},
    {"url": "https://airlinegeeks.com/feed/", "name": "Airline Geeks"},
    {"url": "https://onemileatatime.com/feed/", "name": "One Mile at a Time"},
    {"url": "https://viewfromthewing.com/feed/", "name": "View from the Wing"},
    {"url": "https://www.aviationpros.com/rss", "name": "Aviation Pros"},
    {"url": "https://www.aviationweek.com/rss", "name": "Aviation Week"},
]


@app.get("/api/worldmonitor/aviation/news")
async def worldmonitor_aviation_news(entities: Optional[str] = None, windowHours: int = 24, maxItems: int = 20):
    try:
        window_hours = max(1, min(int(windowHours), 168))
    except Exception:
        window_hours = 24
    try:
        max_items = max(1, min(int(maxItems), 50))
    except Exception:
        max_items = 20

    entity_list: List[str] = []
    if entities:
        entity_list = [e.strip() for e in entities.split(",") if e.strip()]

    now_ms = int(time.time() * 1000)
    cutoff_ms = now_ms - (window_hours * 60 * 60 * 1000)

    collected: List[Dict[str, Any]] = []
    for f in AVIATION_RSS_FEEDS:
        try:
            parsed = feedparser.parse(f["url"])
            for entry in (parsed.entries or [])[:30]:
                title = str(getattr(entry, "title", "") or "").strip()
                link = str(getattr(entry, "link", "") or "").strip()
                if not title or not link:
                    continue

                published_at = now_ms
                dt = getattr(entry, "published_parsed", None) or getattr(entry, "updated_parsed", None)
                if dt:
                    try:
                        published_at = int(time.mktime(dt) * 1000)
                    except Exception:
                        published_at = now_ms

                if published_at < cutoff_ms:
                    continue

                summary = str(getattr(entry, "summary", "") or getattr(entry, "description", "") or "")
                hay = f"{title} {summary}".lower()
                matched = [e for e in entity_list if e.lower() in hay] if entity_list else []
                if entity_list and not matched:
                    continue

                snippet = _strip_html(summary)[:200]
                collected.append({
                    "id": _b64_id(link),
                    "title": title,
                    "url": link,
                    "sourceName": f["name"],
                    "publishedAt": published_at,
                    "snippet": snippet,
                    "matchedEntities": matched,
                    "imageUrl": "",
                })
        except Exception:
            continue

    collected.sort(key=lambda x: int(x.get("publishedAt") or 0), reverse=True)
    return {"status": "ok", "data": {"items": collected[:max_items], "source": "rss", "updatedAt": now_ms}}


@app.get("/api/worldmonitor/aviation/aircraft")
async def worldmonitor_aviation_aircraft(
    lamin: float = -90,
    lomin: float = -180,
    lamax: float = 90,
    lomax: float = 180,
):
    """
    Live aircraft states proxy (OpenSky public API).
    """
    try:
        def _fetch_opensky() -> Any:
            return requests.get(
                "https://opensky-network.org/api/states/all",
                params={"lamin": lamin, "lomin": lomin, "lamax": lamax, "lomax": lomax},
                headers={"User-Agent": "Mozilla/5.0"},
                timeout=10,
            )

        resp = await asyncio.to_thread(_fetch_opensky)
        if not resp.ok:
            return {"status": "ok", "data": {"updatedAt": int(time.time() * 1000), "aircraft": []}}

        data = resp.json()
        states = data.get("states") or []
        aircraft: List[Dict[str, Any]] = []
        for s in states:
            try:
                icao24 = (s[0] or "").strip()
                callsign = (s[1] or "").strip()
                origin_country = s[2] or ""
                lon = s[5]
                lat = s[6]
                velocity = s[9]
                true_track = s[10]
                if lat is None or lon is None:
                    continue
                aircraft.append(
                    {
                        "icao24": icao24,
                        "callsign": callsign,
                        "originCountry": origin_country,
                        "lat": lat,
                        "lon": lon,
                        "velocity": velocity,
                        "trueTrack": true_track,
                    }
                )
            except Exception:
                continue

        return {"status": "ok", "data": {"updatedAt": int(time.time() * 1000), "aircraft": aircraft}}
    except Exception:
        return {"status": "ok", "data": {"updatedAt": int(time.time() * 1000), "aircraft": []}}


def _rss_fetch_sync(url: str, count: int) -> Dict[str, Any]:
    """Blocking RSS fetch/parse — run via asyncio.to_thread so the event loop stays free."""
    resp = requests.get(
        url,
        headers={
            "User-Agent": "Mozilla/5.0",
            "Accept": "application/rss+xml, application/xml, text/xml, */*",
        },
        timeout=12,
        allow_redirects=True,
    )
    if not resp.ok:
        return {"status": "error", "error": f"HTTP {resp.status_code}"}

    parsed = feedparser.parse(resp.text)

    if parsed.bozo and not parsed.entries:
        reason = str(parsed.bozo_exception) if parsed.bozo_exception else "Unknown parse error"
        return {"status": "error", "error": f"Could not parse feed: {reason}"}

    def get_thumbnail(entry):
        if hasattr(entry, "media_thumbnail") and entry.media_thumbnail:
            return entry.media_thumbnail[0].get("url")
        for enc in getattr(entry, "enclosures", []):
            if enc.get("type", "").startswith("image"):
                return enc.get("url")
        return None

    def get_author(entry):
        if hasattr(entry, "author"):
            return entry.author
        authors = getattr(entry, "authors", [])
        if authors:
            return authors[0].get("name", "")
        return ""

    def get_description(entry):
        if hasattr(entry, "summary"):
            return entry.summary
        if hasattr(entry, "content") and entry.content:
            return entry.content[0].get("value", "")
        return ""

    items = []
    for entry in parsed.entries[:count]:
        items.append({
            "title":       getattr(entry, "title", "(no title)"),
            "link":        getattr(entry, "link", "#"),
            "pubDate":     entry.get("published", entry.get("updated", "")),
            "author":      get_author(entry),
            "description": get_description(entry),
            "thumbnail":   get_thumbnail(entry),
        })

    feed_info = parsed.feed
    return {
        "status": "ok",
        "feed": {
            "title":       getattr(feed_info, "title", url),
            "link":        getattr(feed_info, "link", ""),
            "description": getattr(feed_info, "subtitle", ""),
        },
        "items": items,
    }


# ── RSS Feed Proxy ──
@app.get("/api/rss/fetch")
async def rss_fetch(url: str, count: int = 25):
    """
    Proxy and parse an RSS/Atom feed by URL.
    Uses feedparser for robust multi-format support.

    Response:
      {
        "status": "ok",
        "feed": { "title", "link", "description" },
        "items": [{ "title", "link", "pubDate", "author", "description", "thumbnail" }]
      }
    """
    if not url or not url.startswith("http"):
        return {"status": "error", "error": "Invalid feed URL"}

    try:
        return await asyncio.to_thread(_rss_fetch_sync, url, count)
    except Exception as e:
        logger.error(f"RSS fetch error for {url}: {str(e)}")
        return {"status": "error", "error": f"Failed to fetch feed: {str(e)}"}


# ── Root ──
@app.get("/")
async def root():
    """Root endpoint"""
    return {
        "message": "OSINT Investigation Platform API",
        "endpoints": [
            "POST /api/investigation/create",
            "POST /api/investigation/scan/{caseId}/{scanType}",
            "GET /api/investigation/result/{caseId}",
            "POST /api/phone/lookup",
            "POST /api/phone/scan",
            "GET /api/health"
        ]
    }


# ── Error Handlers ──
@app.exception_handler(HTTPException)
async def http_exception_handler(request: Request, exc: HTTPException):
    """Handle HTTP exceptions"""
    return {
        "status": "error",
        "error": exc.detail
    }


@app.exception_handler(Exception)
async def general_exception_handler(request: Request, exc: Exception):
    """Handle general exceptions without exposing stack traces"""
    logger.error(f"Unhandled exception: {str(exc)}")
    return {
        "status": "error",
        "error": "An error occurred. Please try again."
    }


if __name__ == "__main__":
    import uvicorn
    
    port = int(os.getenv("PORT", 5000))
    host = os.getenv("HOST", "0.0.0.0")
    
    uvicorn.run(
        app,
        host=host,
        port=port,
        log_level="info"
    )

"""Anonymous play-stats collector for MONSTER SHIP. POST /api/log (public, via nginx); GET /stats and /dash are for the home LAN only."""
import os, time, collections, hmac, hashlib, secrets, asyncio
import psycopg
from fastapi import FastAPI, Request, Response
from fastapi.responses import HTMLResponse, JSONResponse
import ipaddress, pathlib
from pydantic import BaseModel, Field, ValidationError

DSN = os.environ["DATABASE_URL"]
app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)

SCHEMA = """
CREATE TABLE IF NOT EXISTS plays (
  id BIGSERIAL PRIMARY KEY, ts TIMESTAMPTZ NOT NULL DEFAULT now(),
  pid TEXT NOT NULL, ev TEXT NOT NULL, mode TEXT NOT NULL, stage INT NOT NULL, diff TEXT NOT NULL,
  win BOOLEAN, t REAL, kills INT, acc INT, score INT, x REAL, z REAL);
CREATE INDEX IF NOT EXISTS plays_ts ON plays (ts);
"""
SCHEMA += """
CREATE TABLE IF NOT EXISTS maps (
  stage INT PRIMARY KEY, name TEXT NOT NULL, data JSONB NOT NULL, enabled BOOLEAN NOT NULL DEFAULT true, updated TIMESTAMPTZ NOT NULL DEFAULT now());
"""
with psycopg.connect(DSN, autocommit=True) as c:
    c.execute(SCHEMA)


class Ev(BaseModel):
    pid: str = Field(min_length=1, max_length=40, pattern=r"^[A-Za-z0-9]+$")
    ev: str = Field(pattern=r"^(start|end)$")
    mode: str = Field(pattern=r"^(3d|2d)$")
    stage: int = Field(ge=1, le=999)
    diff: str = Field(pattern=r"^(easy|normal|hard)$")
    win: bool | None = None
    t: float | None = Field(default=None, ge=0, le=86400)
    kills: int | None = Field(default=None, ge=0, le=100000)
    acc: int | None = Field(default=None, ge=0, le=100)
    score: int | None = Field(default=None, ge=0, le=100000000)
    x: float | None = Field(default=None, ge=-1000, le=1000)
    z: float | None = Field(default=None, ge=-1000, le=1000)


hits: dict[str, collections.deque] = {}


def limited(pid: str) -> bool:
    now = time.time(); q = hits.setdefault(pid, collections.deque())
    while q and now - q[0] > 60: q.popleft()
    if len(q) >= 30: return True
    q.append(now)
    if len(hits) > 5000: hits.clear()
    return False


@app.post("/api/log")
async def log(req: Request):
    raw = await req.body()
    if len(raw) > 600: return Response(status_code=413)
    try: e = Ev.model_validate_json(raw)
    except ValidationError: return Response(status_code=400)
    if limited(e.pid): return Response(status_code=429)
    with psycopg.connect(DSN, autocommit=True) as c:
        c.execute("INSERT INTO plays (pid,ev,mode,stage,diff,win,t,kills,acc,score,x,z) VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)",
                  (e.pid, e.ev, e.mode, e.stage, e.diff, e.win, e.t, e.kills, e.acc, e.score, e.x, e.z))
    return Response(status_code=204)


DASH = pathlib.Path(__file__).with_name("dash.html").read_text(encoding="utf-8")


def lan_only(req: Request):
    """/stats and /dash are never proxied by the public nginx; this is a second lock for requests that carry a forwarded address."""
    xf = req.headers.get("x-forwarded-for", "").split(",")[0].strip()
    host = xf or (req.client.host if req.client else "")
    try: return ipaddress.ip_address(host).is_private
    except ValueError: return False


@app.get("/dash", response_class=HTMLResponse)
def dash(req: Request):
    if not lan_only(req): return HTMLResponse("not found", status_code=404)
    return DASH


@app.get("/stats")
def stats(req: Request, days: int = 7):
    if not lan_only(req): return Response(status_code=404)
    days = max(1, min(days, 365))
    q = lambda c, s, *a: [list(r) for r in c.execute(s, a).fetchall()]
    with psycopg.connect(DSN) as c:
        w = "ts > now() - make_interval(days => %s)"
        return {
            "days": days,
            "players": q(c, f"SELECT count(DISTINCT pid) FROM plays WHERE {w}", days)[0][0],
            "runs_started": q(c, f"SELECT count(*) FROM plays WHERE ev='start' AND {w}", days)[0][0],
            "by_stage": [dict(zip(["mode", "stage", "diff", "started", "ended", "cleared", "died", "avg_sec_clear", "avg_sec_death"], r)) for r in q(c,
                f"""SELECT mode,stage,diff,
                    count(*) FILTER (WHERE ev='start'), count(*) FILTER (WHERE ev='end'),
                    count(*) FILTER (WHERE ev='end' AND win), count(*) FILTER (WHERE ev='end' AND NOT win),
                    round((avg(t) FILTER (WHERE ev='end' AND win))::numeric,1), round((avg(t) FILTER (WHERE ev='end' AND NOT win))::numeric,1)
                    FROM plays WHERE {w} GROUP BY 1,2,3 ORDER BY 1,2,3""", days)],
            "by_day": [dict(zip(["day", "players", "started", "cleared", "died"], [str(r[0])] + r[1:])) for r in q(c,
                f"""SELECT (ts AT TIME ZONE 'Asia/Tokyo')::date, count(DISTINCT pid), count(*) FILTER (WHERE ev='start'),
                    count(*) FILTER (WHERE ev='end' AND win), count(*) FILTER (WHERE ev='end' AND NOT win)
                    FROM plays WHERE {w} GROUP BY 1 ORDER BY 1""", days)],
            "death_spots": [dict(zip(["mode", "stage", "x", "z", "n"], r)) for r in q(c,
                f"""SELECT mode,stage,round(x::numeric/4)*4,round(z::numeric/4)*4,count(*) FROM plays
                    WHERE ev='end' AND NOT win AND x IS NOT NULL AND {w} GROUP BY 1,2,3,4 ORDER BY 5 DESC LIMIT 40""", days)],
        }


# ---- admin session (the public nginx asks /api/admin/check before it serves /admin/*, /fps2d.html and the stats pages) ----
ADMIN_USER = os.environ.get("ADMIN_USER", "")
ADMIN_HASH = os.environ.get("ADMIN_HASH", "")      # pbkdf2:iterations:salt_hex:hash_hex (no dollar signs: compose would expand them)
ADMIN_SECRET = os.environ.get("ADMIN_SECRET", "")  # signs the session cookie
COOKIE, TTL = "ms_admin", 7 * 86400
fails: dict[str, collections.deque] = {}


def _sig(p: str) -> str:
    return hmac.new(ADMIN_SECRET.encode(), p.encode(), hashlib.sha256).hexdigest()


def _pw_ok(user: str, pw: str) -> bool:
    ok_user = hmac.compare_digest(user.encode(), ADMIN_USER.encode())
    try:
        _, it, salt, h = ADMIN_HASH.split(":")
        got = hashlib.pbkdf2_hmac("sha256", pw.encode(), bytes.fromhex(salt), int(it)).hex()
        ok_pw = hmac.compare_digest(got, h)
    except Exception:
        ok_pw = False
    return bool(ADMIN_USER and ADMIN_SECRET and ok_user and ok_pw)


def _valid(tok: str | None) -> bool:
    if not tok or not ADMIN_SECRET: return False
    try:
        user, exp, sig = tok.rsplit(".", 2)
        return hmac.compare_digest(sig, _sig(f"{user}.{exp}")) and int(exp) > time.time() and user == ADMIN_USER
    except Exception:
        return False


class Login(BaseModel):
    user: str = Field(max_length=64)
    password: str = Field(max_length=256)


def _ip(req: Request) -> str:
    return (req.headers.get("x-forwarded-for", "").split(",")[0].strip() or (req.client.host if req.client else "?"))


@app.post("/api/admin/login")
async def admin_login(body: Login, req: Request):
    ip, now = _ip(req), time.time(); q = fails.setdefault(ip, collections.deque())
    while q and now - q[0] > 900: q.popleft()
    if len(q) >= 5: return JSONResponse({"ok": False, "error": "locked"}, status_code=429)
    if not _pw_ok(body.user, body.password):
        q.append(now); await asyncio.sleep(0.8)
        if len(fails) > 2000: fails.clear()
        return JSONResponse({"ok": False}, status_code=401)
    fails.pop(ip, None)
    exp = int(now) + TTL; p = f"{ADMIN_USER}.{exp}"
    r = JSONResponse({"ok": True})
    r.set_cookie(COOKIE, f"{p}.{_sig(p)}", max_age=TTL, httponly=True, samesite="strict", path="/", secure=req.headers.get("x-forwarded-proto") == "https")
    return r


@app.post("/api/admin/logout")
def admin_logout():
    r = JSONResponse({"ok": True}); r.delete_cookie(COOKIE, path="/"); return r


@app.get("/api/admin/check")
def admin_check(req: Request):
    return Response(status_code=204 if _valid(req.cookies.get(COOKIE)) else 401)


# ---- maps made in the editor and published into the campaign: stage number -> map.  Read is public (the game fetches it), write needs the admin session ----
import json
from fastapi import HTTPException


def check_map(m: dict) -> dict:
    """Refuse anything the game could not play: sizes, characters, key rooms, a door, and a way from the start to the door."""
    try:
        w, h = int(m["w"]), int(m["h"]); rows = m["rows"]
        assert 21 <= w <= 61 and 21 <= h <= 49 and w % 2 == 1 and h % 2 == 1
        assert isinstance(rows, list) and len(rows) == h and all(isinstance(r, str) and len(r) == w and set(r) <= set("#.D") for r in rows)
        R = {k: {a: int(m[k][a]) for a in ("x0", "z0", "x1", "z1")} for k in ("hall", "react", "spawn")}
        for r in R.values(): assert 1 <= r["x0"] <= r["x1"] <= w - 2 and 1 <= r["z0"] <= r["z1"] <= h - 2
        cx = (R["spawn"]["x0"] + R["spawn"]["x1"]) >> 1; dz = R["react"]["z1"] + 1
        assert rows[dz][cx] == "D" and sum(r.count("D") for r in rows) == 1
        sx, sz = cx, (R["spawn"]["z0"] + R["spawn"]["z1"]) >> 1
        seen = {(sx, sz)}; q = [(sx, sz)]
        for x, z in q:
            for a, b in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                n = (x + a, z + b)
                if 0 <= n[0] < w and 0 <= n[1] < h and n not in seen and rows[n[1]][n[0]] != "#": seen.add(n); q.append(n)
        assert (cx, dz) in seen, "door unreachable"
        return {"v": 1, "name": str(m.get("name", "MAP"))[:24], "w": w, "h": h, "rows": rows, **R,
                "theme": int(m.get("theme", -1)), "mid": int(m.get("mid", -1)), "boss": int(m.get("boss", -2)), "level": int(m.get("level", 1))}
    except HTTPException: raise
    except Exception as e:
        raise HTTPException(422, f"invalid map: {e}")


class Pub(BaseModel):
    stage: int = Field(ge=1, le=999)
    enabled: bool = True
    map: dict


def need_admin(req: Request):
    if not _valid(req.cookies.get(COOKIE)): raise HTTPException(401)


@app.get("/api/maps")
def maps_public():
    with psycopg.connect(DSN) as c:
        rows = c.execute("SELECT stage, name, data FROM maps WHERE enabled ORDER BY stage").fetchall()
    return JSONResponse([{"stage": r[0], "name": r[1], "map": r[2]} for r in rows], headers={"Cache-Control": "no-cache"})


@app.get("/api/admin/maps")
def maps_admin(req: Request):
    need_admin(req)
    with psycopg.connect(DSN) as c:
        rows = c.execute("SELECT stage, name, enabled, updated, data FROM maps ORDER BY stage").fetchall()
    return [{"stage": r[0], "name": r[1], "enabled": r[2], "updated": r[3].isoformat(), "map": r[4]} for r in rows]


@app.post("/api/admin/maps")
def maps_put(p: Pub, req: Request):
    need_admin(req); m = check_map(p.map); m["level"] = p.stage
    with psycopg.connect(DSN, autocommit=True) as c:
        c.execute("INSERT INTO maps (stage, name, data, enabled) VALUES (%s,%s,%s,%s) ON CONFLICT (stage) DO UPDATE SET name=EXCLUDED.name, data=EXCLUDED.data, enabled=EXCLUDED.enabled, updated=now()",
                  (p.stage, m["name"], json.dumps(m), p.enabled))
    return {"ok": True, "stage": p.stage}


@app.delete("/api/admin/maps/{stage}")
def maps_del(stage: int, req: Request):
    need_admin(req)
    with psycopg.connect(DSN, autocommit=True) as c: c.execute("DELETE FROM maps WHERE stage=%s", (stage,))
    return {"ok": True}


@app.post("/api/admin/maps/{stage}/enabled")
def maps_toggle(stage: int, req: Request, on: bool = True):
    need_admin(req)
    with psycopg.connect(DSN, autocommit=True) as c: c.execute("UPDATE maps SET enabled=%s, updated=now() WHERE stage=%s", (on, stage))
    return {"ok": True}

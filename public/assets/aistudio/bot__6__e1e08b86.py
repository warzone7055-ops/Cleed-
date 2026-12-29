"""
♕ SUPERX V0.1 — Premium Single-File Bot (based on SuperX V0.1)
CHANGES:
  - Renamed to SuperX, yellow theme -> purple theme
  - Premium key system: /redeem, /createkey, /listkey, /blockkey (admin = OWNER_ID)
  - New servers must redeem a key within 1 hour or the bot leaves
  - New purple Helpdesk (/help) with 3 dropdown levels, 5 commands per page
  - All previous SuperX features retained
bot.py FIXES v2 (security patch):
  - Animated-emoji webhook can no longer bypass Auto-Mod or ping @everyone
  - Welcome/leave text can no longer ping @everyone through a member name
  - Whitelist modules are now really checked; Rule Maker 24h limit is enforced
  - Stickey no longer skips Auto-Mod/Honeypot and no longer duplicates
  - Self-role panels survive restarts (fixed custom_id)
  - Raid lockdown is lifted when the raid timer ends; default-avatar kick only for NEW accounts
  - Bot-add ban only when Anti-Nuke is ON, and never for owner/whitelisted adders
  - Expired Discord CDN gif links replaced by local files (with expiry check)
bot.py FIXES:
  - SQLite no longer blocks the event loop (in-memory reads + background writer thread)
  - Util DB uses ONE shared aiosqlite connection instead of a new one per query
  - No more silent bare `except Exception:` blocks (errors are logged, CancelledError is no longer swallowed)
  - Audit-log lookup retries + larger window; permission health check on startup
  - Licenses load BEFORE the gateway connects and can never be wiped by a failed reload
SUPERX x NCC UPDATE:
  - NEW /setup verification (Unverified role + #verify-here, must join the verification server, thank-you DM)
  - /setup is now a group: /setup guide (old guide) + /setup verification
  - Help Desk: new category "SuperX x NCC" (Verification)
  - Night mode ONLY strips permissions now (no quarantine of anyone)
  - Joining users are never quarantined (anti-raid young-account quarantine removed)
"""
import os, re, json, time, random, asyncio, aiohttp, sqlite3, uuid, copy, functools, logging, secrets, threading, traceback
from datetime import datetime, timezone, timedelta
from collections import defaultdict, deque
from concurrent.futures import ThreadPoolExecutor
from contextvars import ContextVar
from logging.handlers import RotatingFileHandler
from typing import Optional, Union
import discord
from discord import app_commands
from discord.ext import commands, tasks
import aiosqlite
from dotenv import load_dotenv

load_dotenv()
TOKEN = os.getenv("DISCORD_TOKEN")
DATA_DIR = os.getenv("DATA_DIR") or os.path.dirname(os.path.abspath(__file__))
os.makedirs(DATA_DIR, exist_ok=True)
DB_PATH = os.getenv("DB_PATH") or os.path.join(DATA_DIR, "superx.db")
UTIL_DB = os.getenv("UTIL_DB") or os.path.join(DATA_DIR, "superx_util.db")
TEST_GUILD_ID = int(os.getenv("TEST_GUILD_ID", "0") or 0) or None
OWNER_ID = int(os.getenv("OWNER_ID", "0") or 0) or None
PERMANENT_TRUSTED = {int(x) for x in os.getenv("TRUSTED_IDS", "").split(",") if x.strip()}

BLACK = discord.Color.from_rgb(1, 1, 1)
PURPLE = discord.Color.from_rgb(138, 43, 226)
RED_C = discord.Color.red()
GREEN = discord.Color.green()
IST = timezone(timedelta(hours=5, minutes=30))
NO_PING = discord.AllowedMentions(everyone=False, roles=False, users=True, replied_user=False)

EMOJIS = {
    "security": "<:Security:1553254641704239165>",
    "scanning": "<a:Scanning:1553254651409858671>",
    "tick": "<:Tick:1553254644405379204>",
    "cross": "<:Cross:1553254646909505626>",
    "gun": "<a:GUN:1553243372162916472>",
    "setting": "<a:Setting:1553254284890472448>",
    "red": "<:1000765018:1565219783996211271>",
    "yt": "<a:Yt:1553254631696629760>",
    "blue": "<a:RED:1553244642756132895>",
    "bullet": "<a:1000777863:1571125270696566924>",
}
def get_emoji(n, d=""): return EMOJIS.get(n, d)
CROWN_EMOJI = "<:Crown:1553295198065533010>"
GW_META = "<a:1000747881:1553323377077526539>"
TIMELINE_EMOJI = "<a:1000747807:1553292384370958346>"
TOPIC_EMOJI = "<a:1000737372:1553254635362582618>"
BULLET_EMOJI = "<a:1000777863:1571125270696566924>"
INVITE_ANNOUNCE_EMOJI = "<:1000769368:1565219775045566527>"
GW_TITLE_EMOJI = "<a:1000747891:1553323384694374481>"
GW_PRICE_EMOJI = "<a:1000747885:1553323381997178910>"
GW_META_EMOJI = "<a:1000747881:1553323377077526539>"
GW_BTN_EMOJI = "<:1000694372:1553309227831922728>"
HELP_ARROW_EMOJI = "<a:1000737371:1553254639489781770>"

def build_header():
    return "```ansi\n╭" + "─"*38 + "╮\n│" + "♕ SuperX".center(38) + "│\n╰" + "─"*38 + "╯\n```"
def black_embed(d): return discord.Embed(description=d, color=BLACK)
def red_embed(d): return discord.Embed(description=d, color=RED_C)
def purple_embed(d): return discord.Embed(description=d, color=PURPLE)
def green_embed(d): return discord.Embed(description=d, color=GREEN)
def big(body): return discord.Embed(description=f"{build_header()}{body}\n\n{get_emoji('security')} **♕ SuperX V0.1**"[:4096], color=PURPLE)
def small(body): return discord.Embed(description=f"{get_emoji('security')} **__♕ SuperX__**\n{get_emoji('tick')} {body}"[:4096], color=PURPLE)

log = logging.getLogger("superx")
def setup_logging():
    fmt = logging.Formatter("%(asctime)s [%(levelname)s] %(name)s: %(message)s")
    r = logging.getLogger(); r.setLevel(logging.INFO)
    for h in (logging.StreamHandler(), RotatingFileHandler("superx.log", maxBytes=2_000_000, backupCount=3, encoding="utf-8")):
        h.setFormatter(fmt); r.addHandler(h)

def _swallow(e):
    """Replacement for silent `except Exception: pass`. Expected Discord API errors (missing perms,
    deleted objects ...) stay quiet; anything else is a real bug and is logged with its location."""
    if isinstance(e, discord.DiscordException):
        log.debug("Ignored Discord error: %r", e); return
    tb = traceback.extract_tb(e.__traceback__)
    where = f"{os.path.basename(tb[-1].filename)}:{tb[-1].lineno} in {tb[-1].name}" if tb else "?"
    log.warning("Suppressed %s at %s: %s", type(e).__name__, where, e)
    log.debug("Traceback of suppressed error", exc_info=(type(e), e, e.__traceback__))

DEF_USER = {"cc":[3,60,10],"cd":[2,60,25],"rc":[5,60,10],"rd":[5,60,15],"b":[3,60,25],"k":[5,60,25],
            "wc":[2,300,15],"wd":[3,300,12],"pe":[5,60,15],"np":[20,60,150],"pg":[5,60,12],"cm":[12,60,60]}
DEF_BOT = {"cc":[10,60,35],"cd":[10,60,25],"rc":[4,60,10],"rd":[6,60,15],"b":[5,60,25],"k":[9,60,25],
           "wc":[2,300,15],"wd":[2,300,12],"pe":[9,60,15],"np":[20,60,200],"pg":[5,60,12],"cm":[25,60,150]}

DEFAULT_CFG = {"owners": [], "q_role": None, "log": None,
    "an": {"on": False, "punish": "ban", "thr": [1, 10], "mod_punish": {}, "mod_thr": {}},
    "wl": {}, "hp": {"on": True, "chs": [], "wl": []},
    "ar": {"on": False, "thr": [10, 5], "age": 7, "active": False, "active_until": 0, "log_ch": None},
    "lock": {"on": False, "prev": {}},
    "night": {"on": False, "prev": {}, "auto": False,
              "schedule": {"enabled": False, "on_h": 23, "on_m": 0, "off_h": 7, "off_m": 0}},
    "am": {"on": False, "link": {"on": False, "punish": "timeout"}, "spam": {"on": False, "thr": [5, 5], "punish": "timeout"},
           "mention": {"on": False, "thr": [5, 10], "punish": "timeout"}, "caps": {"on": False, "pct": 70, "min": 10, "punish": "warn"},
           "bad": {"on": False, "words": [], "punish": "warn"}},
    "warn": {"on": False, "perm": {"users": [], "roles": []}, "sys": {"1": "none", "2": "timeout", "3": "kick"}, "data": {}},
    "rm": {"on": True, "punish": "quarantine", "user": copy.deepcopy(DEF_USER), "bot": copy.deepcopy(DEF_BOT)},
    "panic": {"on": False}, "alert": True}

def merge(b, n):
    for k, v in n.items():
        if isinstance(v, dict) and isinstance(b.get(k), dict): merge(b[k], v)
        else: b[k] = v
    return b

class Store:
    """Config store. Reads are served from memory; every write goes to ONE background thread
    (write-behind), so SQLite never blocks the Discord event loop."""
    def __init__(self, path):
        self.db = sqlite3.connect(path, check_same_thread=False)
        self._dbl = threading.Lock()                       # guards self.db
        self._ex = ThreadPoolExecutor(max_workers=1, thread_name_prefix="superx-db")
        self._dirty = {}; self._dl = threading.Lock(); self._flush_queued = False
        self._closed = False
        self.cache = {}; self._snaps = {}
        with self._dbl:
            self.db.execute("PRAGMA journal_mode=WAL"); self.db.execute("PRAGMA synchronous=NORMAL")
            self.db.execute("PRAGMA busy_timeout=5000")
            self.db.execute("CREATE TABLE IF NOT EXISTS cfg (gid INTEGER PRIMARY KEY, data TEXT NOT NULL)")
            self.db.execute("CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)")
            self.db.execute("CREATE TABLE IF NOT EXISTS snapshots (gid INTEGER, kind TEXT, data TEXT, created INTEGER, PRIMARY KEY (gid, kind))")
            self.db.execute("CREATE TABLE IF NOT EXISTS backups (id TEXT PRIMARY KEY, gid INTEGER, created INTEGER, cfg_schema INTEGER, label TEXT DEFAULT '', auto INTEGER DEFAULT 0, data TEXT)")
            self.db.commit()
            cfg_rows = self.db.execute("SELECT gid, data FROM cfg").fetchall()
            snap_rows = self.db.execute("SELECT gid, kind, data FROM snapshots").fetchall()
        for gid, raw in cfg_rows: self.cache[gid] = self._load_cfg(gid, raw)
        for gid, kind, raw in snap_rows:
            try: self._snaps[(gid, kind)] = json.loads(raw)
            except (json.JSONDecodeError, TypeError, ValueError):
                log.exception("Corrupt snapshot %s for guild %s - discarding", kind, gid)

    @staticmethod
    def _load_cfg(gid, raw):
        try:
            saved = json.loads(raw) if raw else {}
        except (json.JSONDecodeError, TypeError, ValueError):
            log.exception("Corrupt config JSON for guild %s - resetting to defaults", gid)
            saved = {}
        return merge(copy.deepcopy(DEFAULT_CFG), saved)

    # ---- background writer plumbing ----
    @staticmethod
    def _done(fut):
        if fut.cancelled(): return
        exc = fut.exception()
        if exc: log.error("Background DB write failed", exc_info=exc)

    def _submit(self, fn, *a):
        if self._closed:                                   # shutting down: just do it inline
            try: fn(*a)
            except Exception: log.exception("DB write failed after close")
            return
        self._ex.submit(fn, *a).add_done_callback(self._done)

    def _w(self, sql, params=()):
        with self._dbl:
            self.db.execute(sql, params); self.db.commit()

    def _flush(self):
        with self._dl:
            batch, self._dirty, self._flush_queued = self._dirty, {}, False
        if not batch: return
        try:
            with self._dbl:
                self.db.executemany("INSERT OR REPLACE INTO cfg (gid, data) VALUES (?, ?)", list(batch.items()))
                self.db.commit()
        except Exception:
            log.exception("Config write failed for %d guild(s) - will retry on next save", len(batch))
            with self._dl:
                for k, v in batch.items(): self._dirty.setdefault(k, v)

    async def _run(self, fn, *a):
        """Run a DB read on the writer thread (FIFO => it always sees earlier writes)."""
        if self._closed: return fn(*a)
        return await asyncio.get_running_loop().run_in_executor(self._ex, fn, *a)

    # ---- config ----
    def get(self, gid):
        c = self.cache.get(gid)
        if c is None: c = self.cache[gid] = merge(copy.deepcopy(DEFAULT_CFG), {})
        return c

    def save(self, gid):
        payload = json.dumps(self.cache[gid])
        with self._dl:
            self._dirty[gid] = payload
            if self._flush_queued: return                  # a flush is already queued, it will pick this up
            self._flush_queued = True
        self._submit(self._flush)

    # ---- snapshots (served from memory) ----
    def snap_get(self, gid, k):
        d = self._snaps.get((gid, k))
        return copy.deepcopy(d) if d is not None else None
    def snap_put(self, gid, k, d):
        raw = json.dumps(d); self._snaps[(gid, k)] = json.loads(raw)
        self._submit(self._w, "INSERT OR REPLACE INTO snapshots VALUES (?,?,?,?)", (gid, k, raw, int(time.time())))
    def snap_del(self, gid, k):
        self._snaps.pop((gid, k), None)
        self._submit(self._w, "DELETE FROM snapshots WHERE gid=? AND kind=?", (gid, k))

    # ---- backups ----
    def backup_add(self, gid, label, auto, cfg):
        bid = uuid.uuid4().hex[:8]
        p = {"guild_id": gid, "backup_id": bid, "created": int(time.time()), "schema": 1, "label": label, "auto": bool(auto), "config": cfg}
        self._submit(self._w, "INSERT INTO backups VALUES (?,?,?,?,?,?,?)", (bid, gid, p["created"], 1, label, int(bool(auto)), json.dumps(p)))
        return p
    def backup_prune_auto(self, gid, keep=10):
        self._submit(self._prune, gid, keep)
    def _prune(self, gid, keep):
        with self._dbl:
            rows = self.db.execute("SELECT id FROM backups WHERE gid=? AND auto=1 ORDER BY created DESC", (gid,)).fetchall()
            for bid in [r[0] for r in rows[keep:]]:
                self.db.execute("DELETE FROM backups WHERE gid=? AND id=?", (gid, bid))
            self.db.commit()
    def _q_list(self, gid):
        with self._dbl:
            return self.db.execute("SELECT id, created, cfg_schema, label, auto, LENGTH(data) FROM backups WHERE gid=? ORDER BY created DESC", (gid,)).fetchall()
    def _q_get(self, gid, bid):
        with self._dbl:
            r = self.db.execute("SELECT data FROM backups WHERE gid=? AND id=?", (gid, bid)).fetchone()
        if not r: return None
        try: return json.loads(r[0])
        except (json.JSONDecodeError, TypeError, ValueError):
            log.exception("Corrupt backup %s guild %s", bid, gid); return None
    def _q_del(self, gid, bid):
        with self._dbl:
            c = self.db.execute("DELETE FROM backups WHERE gid=? AND id=?", (gid, bid)); self.db.commit()
            return c.rowcount > 0
    def _q_count(self, gid):
        with self._dbl:
            return self.db.execute("SELECT COUNT(*) FROM backups WHERE gid=?", (gid,)).fetchone()[0]
    async def backup_list(self, gid): return await self._run(self._q_list, gid)
    async def backup_get(self, gid, bid): return await self._run(self._q_get, gid, bid)
    async def backup_del(self, gid, bid): return await self._run(self._q_del, gid, bid)
    async def backup_count(self, gid): return await self._run(self._q_count, gid)

    def close(self):
        """Flush everything still queued and close the database (call on shutdown)."""
        if self._closed: return
        try: self._submit(self._flush)
        except Exception: log.exception("final flush failed")
        self._closed = True
        self._ex.shutdown(wait=True)
        with self._dbl:
            try: self.db.close()
            except Exception: log.exception("closing config DB failed")

store = Store(DB_PATH)
def C(g): return store.get(g.id)
def S(g): store.save(g.id)

UTIL_SCHEMA = """
CREATE TABLE IF NOT EXISTS guild_config (guild_id INTEGER PRIMARY KEY, second_owner INTEGER, human_role INTEGER, stickey_enabled INTEGER DEFAULT 1, last_updated TEXT);
CREATE TABLE IF NOT EXISTS logging_config (guild_id INTEGER PRIMARY KEY, logging_enabled INTEGER DEFAULT 0, channel_logs INTEGER, role_logs INTEGER, member_logs INTEGER, vc_logs INTEGER, permission_logs INTEGER, timeline INTEGER, message_logs INTEGER, auto_create_category INTEGER, last_updated TEXT);
CREATE TABLE IF NOT EXISTS ticket_systems (id INTEGER PRIMARY KEY AUTOINCREMENT, guild_id INTEGER, system_channel INTEGER, panel_message_id INTEGER, helper_role INTEGER, category_id INTEGER, questions TEXT, created_at TEXT);
CREATE TABLE IF NOT EXISTS tickets (channel_id INTEGER PRIMARY KEY, guild_id INTEGER, user_id INTEGER, question TEXT, created_at TEXT);
CREATE TABLE IF NOT EXISTS jtc_systems (id INTEGER PRIMARY KEY AUTOINCREMENT, guild_id INTEGER, hub_vc INTEGER, panel_channel INTEGER, panel_message_id INTEGER, code TEXT, created_at TEXT);
CREATE TABLE IF NOT EXISTS jtc_channels (vc_id INTEGER PRIMARY KEY, guild_id INTEGER, owner_id INTEGER, locked INTEGER DEFAULT 0, hidden INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS giveaways (message_id INTEGER PRIMARY KEY, guild_id INTEGER, channel_id INTEGER, prize TEXT, winners INTEGER DEFAULT 1, ends_at REAL, host_id INTEGER, ping_role INTEGER, entries TEXT DEFAULT '[]', forced_winners TEXT DEFAULT '[]', ended INTEGER DEFAULT 0, created_at TEXT);
CREATE TABLE IF NOT EXISTS stickey_messages (id INTEGER PRIMARY KEY AUTOINCREMENT, guild_id INTEGER, channel_id INTEGER, message_id INTEGER, content TEXT, enabled INTEGER DEFAULT 1, created_at TEXT);
CREATE TABLE IF NOT EXISTS self_role_panels (id INTEGER PRIMARY KEY AUTOINCREMENT, guild_id INTEGER, channel_id INTEGER, panel_message_id INTEGER, upper_message TEXT, roles TEXT, created_at TEXT);
CREATE TABLE IF NOT EXISTS greeting_config (guild_id INTEGER PRIMARY KEY, welcome_enabled INTEGER DEFAULT 0, welcome_channel INTEGER, welcome_channel2 INTEGER, welcome_message TEXT, welcome_embed INTEGER DEFAULT 1, welcome_color INTEGER DEFAULT 9055202, welcome_image TEXT, welcome_fields TEXT DEFAULT '[]', dm_enabled INTEGER DEFAULT 0, dm_message TEXT, dm_embed INTEGER DEFAULT 1, dm_color INTEGER DEFAULT 9055202, dm_image TEXT, dm_fields TEXT DEFAULT '[]', leave_enabled INTEGER DEFAULT 0, leave_channel INTEGER, leave_message TEXT, leave_dm INTEGER DEFAULT 0, leave_image TEXT, leave_button_name TEXT, leave_button_link TEXT, leave_embed INTEGER DEFAULT 1, leave_color INTEGER DEFAULT 9055202, last_updated TEXT);
CREATE TABLE IF NOT EXISTS autoresponders (id INTEGER PRIMARY KEY AUTOINCREMENT, guild_id INTEGER, target TEXT, respond TEXT, enabled INTEGER DEFAULT 1, created_at TEXT);
CREATE TABLE IF NOT EXISTS autorespond_config (guild_id INTEGER PRIMARY KEY, enabled INTEGER DEFAULT 1, last_updated TEXT);
CREATE TABLE IF NOT EXISTS member_counters (id INTEGER PRIMARY KEY AUTOINCREMENT, guild_id INTEGER, type TEXT, channel_id INTEGER, format TEXT, enabled INTEGER DEFAULT 1, created_at TEXT);
CREATE TABLE IF NOT EXISTS counter_config (guild_id INTEGER PRIMARY KEY, enabled INTEGER DEFAULT 0, category_id INTEGER, last_update REAL, last_updated TEXT);
CREATE TABLE IF NOT EXISTS invites (code TEXT, guild_id INTEGER, inviter_id INTEGER, uses INTEGER DEFAULT 0, created_at TEXT, PRIMARY KEY (code, guild_id));
CREATE TABLE IF NOT EXISTS invite_joins (id INTEGER PRIMARY KEY AUTOINCREMENT, guild_id INTEGER, invitee_id INTEGER, inviter_id INTEGER, invite_code TEXT, joined_at TEXT, left_at TEXT, is_fake INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS invite_config (guild_id INTEGER PRIMARY KEY, enabled INTEGER DEFAULT 0, channel INTEGER, announce_enabled INTEGER DEFAULT 0, last_updated TEXT);
CREATE TABLE IF NOT EXISTS free_animated_config (guild_id INTEGER PRIMARY KEY, enabled INTEGER DEFAULT 0, last_updated TEXT);
CREATE TABLE IF NOT EXISTS animated_emoji_map (guild_id INTEGER, code TEXT, emoji_id INTEGER, emoji_name TEXT, animated INTEGER DEFAULT 1, PRIMARY KEY (guild_id, code));
CREATE TABLE IF NOT EXISTS animated_role_access (guild_id INTEGER, role_id INTEGER, PRIMARY KEY (guild_id, role_id));
CREATE TABLE IF NOT EXISTS license_keys (code TEXT PRIMARY KEY, days INTEGER NOT NULL, status TEXT DEFAULT 'unused', created_by INTEGER, created_at REAL, used_guild INTEGER, used_by INTEGER, redeemed_at REAL);
CREATE TABLE IF NOT EXISTS guild_license (guild_id INTEGER PRIMARY KEY, code TEXT, owner_id INTEGER, activated_at REAL, expires_at REAL);
CREATE TABLE IF NOT EXISTS pending_activation (guild_id INTEGER PRIMARY KEY, deadline REAL, reason TEXT);
CREATE TABLE IF NOT EXISTS verification_config (guild_id INTEGER PRIMARY KEY, enabled INTEGER DEFAULT 0, unverified_role INTEGER, verified_role INTEGER, verify_channel INTEGER, panel_message INTEGER, last_updated TEXT);
"""

_UDB = None; _UDB_LOCK = None

async def _udb_run(fn):
    """Run fn(db) on the ONE shared util-DB connection (opened lazily, calls serialized)."""
    global _UDB, _UDB_LOCK
    if _UDB_LOCK is None: _UDB_LOCK = asyncio.Lock()
    async with _UDB_LOCK:
        if _UDB is None:
            db = await aiosqlite.connect(UTIL_DB)
            db.row_factory = aiosqlite.Row
            await db.execute("PRAGMA journal_mode=WAL")
            await db.execute("PRAGMA busy_timeout=5000")
            _UDB = db
        try:
            return await fn(_UDB)
        except Exception:
            try: await _UDB.rollback()
            except Exception:                              # connection is broken -> reconnect on next call
                try: await _UDB.close()
                except Exception as _e: _swallow(_e)
                _UDB = None
            raise

async def close_util_db():
    global _UDB
    if _UDB is not None:
        try: await _UDB.close()
        except Exception: log.exception("closing util DB failed")
        _UDB = None

async def init_util_db():
    async def f(db): await db.executescript(UTIL_SCHEMA); await db.commit()
    await _udb_run(f)

async def _fetchone(q, p=()):
    async def f(db):
        c = await db.execute(q, p)
        try: r = await c.fetchone()
        finally: await c.close()
        return dict(r) if r else None
    return await _udb_run(f)

async def _fetchall(q, p=()):
    async def f(db):
        c = await db.execute(q, p)
        try: rows = await c.fetchall()
        finally: await c.close()
        return [dict(r) for r in rows]
    return await _udb_run(f)

async def _exec(q, p=()):
    async def f(db):
        c = await db.execute(q, p)
        try: await db.commit(); return c.lastrowid
        finally: await c.close()
    return await _udb_run(f)

def _j(raw, fb):
    if raw is None or raw == "": return fb
    try: return json.loads(raw)
    except Exception: return fb

def trusted(g, cfg, uid): return uid == g.owner_id or uid in cfg["owners"] or uid in PERMANENT_TRUSTED

async def is_authorized(i):
    if i.guild is None: return False
    if i.user.id == i.guild.owner_id or i.user.id in PERMANENT_TRUSTED: return True
    if i.user.id in C(i.guild).get("owners", []): return True
    try:
        r = await _fetchone("SELECT second_owner FROM guild_config WHERE guild_id=?", (i.guild.id,))
        if r and r.get("second_owner") == i.user.id: return True
    except Exception as _e: _swallow(_e)
    return False

async def deny(i): await i.response.send_message(embed=red_embed(f"{get_emoji('cross')} Not server owner."), ephemeral=True)

async def scan_then(i, e):
    await i.response.send_message(embed=black_embed(f"{get_emoji('scanning')} Checking...."))
    try: m = await i.original_response(); await asyncio.sleep(1); await m.delete()
    except Exception as _e: _swallow(_e)
    if i.channel:
        try: await i.channel.send(embed=e)
        except Exception as _e: _swallow(_e)

async def dm(u, e):
    try: await u.send(embed=e)
    except Exception as _e: _swallow(_e)

async def glog(g, e):
    ch = g.get_channel(C(g)["log"] or 0)
    if ch:
        try: await ch.send(embed=e)
        except Exception as _e: _swallow(_e)

def _actor(u): return f"{u.mention} (`{u.id}`)" if u else "Unknown"

async def find_audit_executor(guild, action, tid=None, age_max=20, tries=3):
    """Who did it? Audit entries can lag a moment behind the gateway event, so retry a few times."""
    me = guild.me
    if me is not None and not me.guild_permissions.view_audit_log: return None
    for n in range(tries):
        try:
            async for entry in guild.audit_logs(limit=25, action=action):
                if (datetime.now(timezone.utc) - entry.created_at).total_seconds() > age_max: break
                if tid is None or (entry.target and getattr(entry.target, "id", None) == tid): return entry.user
        except discord.HTTPException as e:                 # includes Forbidden
            log.debug("audit log lookup failed in %s: %r", guild.id, e); return None
        if n < tries - 1: await asyncio.sleep(0.7 * (n + 1))
    return None

def security_export(cfg: dict) -> dict:
    out = copy.deepcopy(cfg)
    out["warn"].pop("data", None)
    out["night"]["prev"] = {}
    out["night"]["auto"] = False
    out["lock"]["prev"] = {}
    out["ar"]["active"] = False
    out["ar"]["active_until"] = 0
    out.pop("panic", None)
    return out

def make_backup(g, label: str = "", auto: bool = False) -> dict:
    p = store.backup_add(g.id, label[:60], auto, security_export(C(g)))
    if auto: store.backup_prune_auto(g.id, keep=10)
    return p

def schedule_backup(g, reason: str):
    if g.id in AUTO_BACKUP_PENDING: return
    AUTO_BACKUP_PENDING.add(g.id)
    async def run():
        try:
            await asyncio.sleep(30)
            p = make_backup(g, f"auto: {reason}", auto=True)
            await sec_log(g, "Config backup (auto)", [f"ID: `{p['backup_id']}`", f"Reason: {reason}"])
        except Exception: log.exception("auto backup failed")
        finally: AUTO_BACKUP_PENDING.discard(g.id)
    t = asyncio.create_task(run())
    BG_TASKS.add(t); t.add_done_callback(BG_TASKS.discard)

def wl_text(mods) -> str:
    if not mods: return "none"
    return "Everything" if "all" in mods else ", ".join(MODULES[m][0] for m in mods if m in MODULES)

async def wl_audit(g, by, action: str, target_id: int, old, new):
    await sec_log(g, "Whitelist modified", [
        f"By: <@{by.id}>", f"Action: `{action}`", f"Target: <@{target_id}>",
        f"Before: {wl_text(old)}", f"After: {wl_text(new)}"
    ])

def backup_summary(payload: dict) -> list:
    c = payload["config"]
    an, ar, am, w, rm, hp = c["an"], c["ar"], c["am"], c["warn"], c["rm"], c["hp"]
    def f(x): return "ON" if x else "OFF"
    mods = [n for k, n in (("link","Anti-Link"),("spam","Anti-Spam"),("mention","Mention"),("caps","Caps"),("bad","Bad Word")) if am[k]["on"]]
    return [
        f"Anti-Nuke {f(an['on'])} - `{an['punish']}` / `{an['thr'][0]} in {an['thr'][1]}s`",
        f"Whitelist - `{len(c['wl'])}` entries",
        f"Rule Maker {f(rm['on'])} - break = `{rm['punish']}`",
        f"Honeypot {f(hp['on'])} - `{len(hp['chs'])}` channels, `{len(hp['wl'])}` wl",
        f"Anti-Raid {f(ar['on'])} - `{ar['thr'][0]} / {ar['thr'][1]}s`",
        f"Auto-Mod {f(am['on'])} - ON: {', '.join(mods) or 'none'}",
        f"Warn {f(w['on'])} - `{w['sys']['1']}` / `{w['sys']['2']}` / `{w['sys']['3']}`",
        f"Extra owners `{len(c['owners'])}` • quarantine {'set' if c['q_role'] else 'no'} • log {'set' if c['log'] else 'no'}",
    ]

HITS = defaultdict(deque); THR = defaultdict(deque); SPAM = defaultdict(deque)
MENT = defaultdict(deque); JOINS = defaultdict(deque); PUNISHED = {}
AM_COOL = {}; SELF_ROLE = {}; SEEN_ENTRIES = deque(maxlen=2000); SEEN_SET = set(); UNID = {}
ACTION_LOCKS = defaultdict(asyncio.Lock); PCTX = ContextVar("pctx", default=None)
AUTO_BACKUP_PENDING = set(); BG_TASKS = set(); ALERTS = defaultdict(deque)

class PunishGuard:
    def __init__(self, s, w=60.0, fw=30.0, lg=15.0): self.s, self.w, self.fw, self.lg = s, w, fw, lg
    def active(self, k, now):
        st = self.s.get(k)
        if not st: return False
        return now - st["ts"] < (self.fw if st["ok"] is False else self.w)
    def begin(self, k, now):
        if self.active(k, now): return False
        self.s[k] = {"ts": now, "ok": None, "held": 0, "last_log": 0.0}; return True
    def finish(self, k, ok):
        if k in self.s: self.s[k]["ok"] = ok
    def suppress(self, k, now):
        st = self.s.get(k)
        if not st: return False
        st["held"] += 1
        if now - st["last_log"] >= self.lg: st["last_log"] = now; return True
        return False
    def take_held(self, k):
        st = self.s.get(k)
        if not st: return 0
        n, st["held"] = st["held"], 0; return n
    def purge(self, now, ttl=300.0):
        for k in [k for k, v in self.s.items() if now - v["ts"] > ttl]: self.s.pop(k, None)

GUARD = PunishGuard(PUNISHED)

class Denied(app_commands.CheckFailure): pass

def safe(fn):
    @functools.wraps(fn)
    async def w(*a, **k):
        try: return await fn(*a, **k)
        except Exception: log.exception("%s failed", fn.__name__)
    return w

OPEN_COMMANDS = {"redeem", "createkey", "listkey", "blockkey"}

class SuperXTree(app_commands.CommandTree):
    async def interaction_check(self, i):
        top = i.command.qualified_name.split()[0] if i.command else ""
        if top in OPEN_COMMANDS: return True
        if i.guild is None: raise Denied("Use this command inside a server.")
        if is_licensed(i.guild.id): return True
        raise Denied("This server is not activated. Server owner: use `/redeem <key>`.")

intents = discord.Intents.all()
bot = commands.Bot(command_prefix="!", intents=intents, help_command=None, tree_cls=SuperXTree)
tree = bot.tree

async def owner_pred(i):
    if i.guild and (i.user.id == i.guild.owner_id or i.user.id in PERMANENT_TRUSTED): return True
    raise Denied("Only owner.")
owner_only = app_commands.check(owner_pred)

PROTECTED_MSG = "Protected target"

def punish_blocker(g, uid, p):
    need = {"ban": "ban_members", "kick": "kick_members", "timeout": "moderate_members", "strip": "manage_roles", "quarantine": "manage_roles"}.get(p)
    if need and not getattr(g.me.guild_permissions, need, False): return f"Missing `{need}`"
    m = g.get_member(uid)
    if m and p in ("ban","kick","timeout","strip","quarantine") and m.top_role >= g.me.top_role:
        return f"Hierarchy: bot < {m.top_role.name}"
    return ""

async def add_warning(g, m, reason, by=None):
    cfg = C(g); w = cfg["warn"]
    if not w["on"]: await dm(m, big(f"{get_emoji('tick')} **Warning**\n\n{reason}")); return 0
    lst = w["data"].setdefault(str(m.id), [])
    lst.append({"reason": reason[:200], "by": by.id if by else 0, "ts": int(time.time())})
    n = len(lst); step = w["sys"].get(str(min(n, 3)), "none")
    if n >= 3: w["data"][str(m.id)] = []
    S(g); await dm(m, big(f"{get_emoji('tick')} **Warning {min(n,3)}/3**\n\n{reason}"))
    if step != "none": await apply_punishment(g, m.id, m.bot, step, f"Warn ({n})")
    return n

async def apply_punishment_ex(g, uid, is_bot, p, reason):
    if uid == bot.user.id or uid == g.owner_id or uid in PERMANENT_TRUSTED: return False, PROTECTED_MSG
    cfg = C(g); eff = "ban" if p == "ban" else ("kick" if (p == "kick" or is_bot) else p)
    why = punish_blocker(g, uid, eff)
    if why: return False, why
    obj = discord.Object(id=uid)
    try:
        if eff == "ban": await g.ban(obj, reason=reason, delete_message_seconds=0)
        elif eff == "kick": await g.kick(obj, reason=reason)
        else:
            m = g.get_member(uid) or await g.fetch_member(uid)
            if eff in ("strip","quarantine"):
                roles = [r for r in m.roles if not r.is_default() and not r.managed and r < g.me.top_role]
                if roles: await m.remove_roles(*roles, reason=reason)
                if eff == "quarantine":
                    q = await ensure_quarantine(g, cfg)
                    if q: await m.add_roles(q, reason=reason)
            elif eff == "timeout": await m.timeout(timedelta(hours=1), reason=reason)
            elif eff == "warn": await add_warning(g, m, reason)
        return True, ""
    except discord.NotFound: return True, "gone"
    except discord.Forbidden as e: return False, f"403: {e.text}"
    except discord.HTTPException as e: return False, f"{e.status}: {e.text}"

async def apply_punishment(g, uid, b, p, r):
    ok, _ = await apply_punishment_ex(g, uid, b, p, r); return ok

async def alert_owner(g, body):
    cfg = C(g)
    if not cfg["alert"]: return
    now = time.time(); dq = ALERTS[g.id]
    while dq and now - dq[0] > 60: dq.popleft()
    if len(dq) >= 5: return
    dq.append(now)
    try:
        o = bot.get_user(g.owner_id) or await bot.fetch_user(g.owner_id)
        await o.send(embed=big(f"{get_emoji('red')} **Alert - {g.name}**\n\n{body}"))
    except Exception as _e: _swallow(_e)

async def sec_log(g, title, lines):
    await glog(g, big(f"{get_emoji('blue')} **{title}**\n\n" + "\n".join(f"{get_emoji('bullet')} {x}" for x in lines)))

async def note_repeat(g, uid, what):
    if GUARD.suppress((g.id, uid), time.time()):
        await sec_log(g, "Repeat suppressed", [f"Actor: <@{uid}>", f"Latest: `{what}`", f"Count: `{GUARD.take_held((g.id,uid))}`"])

async def punish(g, actor, p, reason, alert=True, action="", target=None):
    uid = actor.id; cfg = C(g); ctx = PCTX.get() or {}
    action = action or ctx.get("action", ""); target = target if target is not None else ctx.get("target")
    if uid == bot.user.id or trusted(g, cfg, uid): return
    now = time.time(); k = (g.id, uid)
    if not GUARD.begin(k, now): await note_repeat(g, uid, action or reason); return
    ok, why = await apply_punishment_ex(g, uid, getattr(actor, "bot", False), p, reason)
    GUARD.finish(k, ok)
    lines = [f"Attacker: <@{uid}>", f"Action: `{action or 'n/a'}`", f"Target: `{target}`" if target else "Target: n/a",
             f"Punish: `{p}`", f"Result: **{'APPLIED' if ok else 'FAILED'}**", f"Reason: {reason}"]
    if not ok: lines.append(f"Why: {why}")
    await sec_log(g, "Punishment" if ok else "Punishment FAILED", lines)
    if alert:
        tail = "\n⚠️ Fix hierarchy!" if not ok else ""
        await alert_owner(g, "\n".join(f"{get_emoji('bullet')} {x}" for x in lines) + tail)

DANGEROUS = ["administrator","manage_guild","manage_roles","manage_channels","manage_webhooks","ban_members","kick_members","mention_everyone"]
DANGEROUS_VALUE = discord.Permissions(**{p: True for p in DANGEROUS}).value
CH_DANGEROUS_VALUE = discord.Permissions(manage_channels=True, manage_roles=True, manage_webhooks=True, mention_everyone=True).value

# Night mode ONLY removes management/abuse perms from roles (no quarantine/punishment). PRESERVES:
#   - message perms: send_messages, send_messages_in_threads, embed_links, attach_files,
#     add_reactions, use_external_emojis, use_external_stickers, read_message_history
#   - VC basic: connect, speak, stream, use_voice_activation, use_soundboard,
#     use_external_sounds, send_voice_messages, request_to_speak
#   - view_channel, change_nickname, create_public_threads, create_private_threads
NIGHT_REMOVE = [
    "administrator", "manage_guild", "manage_roles", "manage_channels", "manage_webhooks",
    "ban_members", "kick_members", "mention_everyone",
    "manage_nicknames", "manage_messages", "moderate_members", "manage_threads",
    "manage_events", "manage_expressions", "manage_emojis_and_stickers", "view_audit_log",
    "priority_speaker", "mute_members", "deafen_members", "move_members",
    "create_instant_invite", "view_guild_insights",
]
_valid_flags = set(discord.Permissions.VALID_FLAGS.keys())
NIGHT_VALUE = discord.Permissions(**{p: True for p in NIGHT_REMOVE if p in _valid_flags}).value

LOCK_PERMS = ["send_messages","send_messages_in_threads","connect"]
LOCK_VALUE = discord.Permissions(**{n: True for n in LOCK_PERMS}).value

async def ensure_quarantine(g, cfg, overwrites=True):
    role = g.get_role(cfg["q_role"] or 0)
    if role: return role
    try: role = await g.create_role(name="Quarantine", permissions=discord.Permissions.none(), reason="SuperX")
    except Exception: return None
    cfg["q_role"] = role.id; S(g)
    if overwrites: asyncio.create_task(q_overwrites(g, role))
    return role

async def q_overwrites(g, role):
    for ch in g.channels:
        try: await ch.set_permissions(role, view_channel=False, send_messages=False, connect=False, add_reactions=False)
        except Exception as _e: _swallow(_e)

def apply_mask(c, s, m): return (c & ~m) | (s & m)
def action_lock(g, k): return ACTION_LOCKS[(g.id, k)]

async def lockdown_on(g, cfg):
    async with action_lock(g, "lock"):
        lk = cfg["lock"]; role = g.default_role
        if store.snap_get(g.id, "lock") is None:
            store.snap_put(g.id, "lock", {"value": role.permissions.value, "mask": LOCK_VALUE})
        lk["on"] = True; S(g)
        p = role.permissions; p.update(**{n: False for n in LOCK_PERMS})
        await role.edit(permissions=p, reason="Lockdown")

async def lockdown_off(g, cfg):
    async with action_lock(g, "lock"):
        lk = cfg["lock"]; role = g.default_role; snap = store.snap_get(g.id, "lock")
        lk["on"] = False; cfg["ar"]["active"] = False; cfg["ar"]["active_until"] = 0; S(g)
        if snap:
            t = apply_mask(role.permissions.value, snap["value"], snap["mask"])
            if t != role.permissions.value: await role.edit(permissions=discord.Permissions(t), reason="Lockdown off")
            store.snap_del(g.id, "lock")

async def night_on(g, cfg):
    async with action_lock(g, "night"):
        nm = cfg["night"]; snap = store.snap_get(g.id, "night") or {"roles": {}, "mask": NIGHT_VALUE}
        orig = snap["roles"]; targets = []
        for r in g.roles:
            if not r.permissions.value & NIGHT_VALUE: continue
            if r >= g.me.top_role or r.id == SELF_ROLE.get(g.id): continue
            orig.setdefault(str(r.id), r.permissions.value); targets.append(r)
        store.snap_put(g.id, "night", snap); nm["on"] = True; S(g)
        for r in targets:
            try: await r.edit(permissions=discord.Permissions(r.permissions.value & ~NIGHT_VALUE), reason="Night")
            except Exception as _e: _swallow(_e)

async def night_off(g, cfg):
    async with action_lock(g, "night"):
        nm = cfg["night"]; snap = store.snap_get(g.id, "night"); mask, restored, failed, left = NIGHT_VALUE, 0, [], {}
        if snap:
            mask = snap.get("mask", NIGHT_VALUE)
            for rid, o in snap["roles"].items():
                r = g.get_role(int(rid))
                if not r: continue
                t = apply_mask(r.permissions.value, o, mask)
                if t == r.permissions.value: continue
                try: await r.edit(permissions=discord.Permissions(t), reason="Night off"); restored += 1
                except Exception: failed.append(r.name); left[rid] = o
        nm["on"] = False; S(g)
        if left: store.snap_put(g.id, "night", {"roles": left, "mask": mask})
        elif snap: store.snap_del(g.id, "night")
        return restored, failed

MODULES = {"channel": ("Module Channel", []), "roles": ("Module Roles", []), "members": ("Module Members", []),
           "bots": ("Module Bots", []), "server": ("Module Server", []), "emojis": ("Module Emojis", []),
           "messages": ("Module Messages", []), "protect": ("Module Bot Protection", [])}
ACTIONS = {"cc": ("Channel create","001"), "cd": ("Channel delete","002"), "rc": ("Role create","003"),
           "rd": ("Role delete","004"), "b": ("Ban","005"), "k": ("Kick","006"), "wc": ("Webhook create","007"),
           "wd": ("Webhook delete","008"), "pe": ("Perms edit","009"), "np": ("Non-admin perm","010"),
           "pg": ("Ping everyone","011"), "cm": ("Cross Module","012")}
PUNISHMENTS = ["kick","ban","strip","quarantine","warn","timeout"]
PUN_CHOICES = [app_commands.Choice(name="Timeout 1hr" if p=="timeout" else p.capitalize(), value=p) for p in PUNISHMENTS]
PUN_CHOICES_MOD = PUN_CHOICES + [app_commands.Choice(name="Remove (use global)", value="remove")]
MOD_CHOICES = [app_commands.Choice(name=v[0], value=k) for k, v in MODULES.items()]

A = discord.AuditLogAction
SIMPLE = {A.channel_create: ("channel","cc"), A.channel_delete: ("channel","cd"), A.channel_update: ("channel",None),
          A.overwrite_create: ("channel",None), A.overwrite_update: ("channel",None), A.overwrite_delete: ("channel",None),
          A.role_create: ("roles","rc"), A.role_delete: ("roles","rd"), A.ban: ("members","b"), A.unban: ("members",None),
          A.kick: ("members","k"), A.member_prune: ("members",None), A.webhook_create: ("bots","wc"),
          A.webhook_delete: ("bots","wd"), A.webhook_update: ("bots",None), A.integration_create: ("bots",None),
          A.integration_update: ("bots",None), A.integration_delete: ("bots",None), A.guild_update: ("server",None),
          A.emoji_create: ("emojis",None), A.emoji_update: ("emojis",None), A.emoji_delete: ("emojis",None),
          A.sticker_create: ("emojis",None), A.sticker_update: ("emojis",None), A.sticker_delete: ("emojis",None),
          A.message_bulk_delete: ("messages",None)}
MASS = {A.channel_update, A.overwrite_create, A.overwrite_update, A.overwrite_delete, A.unban, A.webhook_update,
        A.integration_update, A.emoji_create, A.emoji_update, A.emoji_delete, A.sticker_create, A.sticker_update,
        A.sticker_delete, A.message_bulk_delete}
MASS_MIN = 5
TARGETED = {A.channel_create, A.channel_delete, A.role_create, A.role_delete, A.ban, A.kick, A.member_role_update, A.role_update, A.webhook_create, A.webhook_delete}
ENTRY_MAX_AGE = 90
HP_ACTIONS = {A.channel_update, A.overwrite_create, A.overwrite_update, A.overwrite_delete, A.channel_delete}
HP_OVERWRITE = {A.overwrite_create, A.overwrite_update, A.overwrite_delete}
LOGGING_TYPES = [("channel_logs","Channel Logs"),("role_logs","Role Logs"),("member_logs","Member Logs"),
                 ("vc_logs","VC Logs"),("permission_logs","Permission Logs"),("timeline","Timeline"),("message_logs","Message Logs")]

class Pager(discord.ui.View):
    def __init__(self, pages, uid):
        super().__init__(timeout=300); self.pages, self.idx, self.uid = pages, 0, uid; self._sync()
    def _sync(self):
        self.prv.disabled = self.idx == 0
        self.nxt.disabled = self.idx >= len(self.pages) - 1
        self.cnt.label = f"{self.idx + 1}/{len(self.pages)}"
    async def interaction_check(self, i):
        if i.user.id == self.uid: return True
        await i.response.send_message(embed=small("Not yours"), ephemeral=True); return False
    @discord.ui.button(label="◀", style=discord.ButtonStyle.secondary)
    async def prv(self, i, b): self.idx -= 1; self._sync(); await i.response.edit_message(embed=self.pages[self.idx], view=self)
    @discord.ui.button(label="1/1", style=discord.ButtonStyle.secondary, disabled=True)
    async def cnt(self, i, b): pass
    @discord.ui.button(label="▶", style=discord.ButtonStyle.secondary)
    async def nxt(self, i, b): self.idx += 1; self._sync(); await i.response.edit_message(embed=self.pages[self.idx], view=self)

class WLView(discord.ui.View):
    def __init__(self, member: discord.Member):
        super().__init__(timeout=180); self.member = member
        opts = [discord.SelectOption(label=v[0], value=k) for k, v in MODULES.items()]
        opts.append(discord.SelectOption(label="Everything", value="all"))
        self.sel = discord.ui.Select(placeholder="Select module(s)", min_values=1, max_values=len(opts), options=opts)
        self.sel.callback = self.done; self.add_item(self.sel)
    async def interaction_check(self, i):
        if i.user.id == i.guild.owner_id or i.user.id in PERMANENT_TRUSTED: return True
        await i.response.send_message(embed=small("Owner only"), ephemeral=True); return False
    async def done(self, i):
        vals = list(self.sel.values); mods = ["all"] if "all" in vals else vals
        cfg = C(i.guild); old = cfg["wl"].get(str(self.member.id))
        cfg["wl"][str(self.member.id)] = mods; S(i.guild)
        names = ["Everything"] if mods == ["all"] else [MODULES[m][0] for m in mods if m in MODULES]
        body = "\n".join(f"{get_emoji('bullet')} {n}" for n in names)
        await i.response.edit_message(embed=big(f"{get_emoji('blue')} {self.member.mention} whitelisted in:\n\n{body}"), view=None)
        await wl_audit(i.guild, i.user, "update" if old else "add", self.member.id, old, mods)
        schedule_backup(i.guild, "whitelist changed")

class HPCountModal(discord.ui.Modal, title="Number of channels"):
    num = discord.ui.TextInput(label="How many honeypot channels? (1-20)", placeholder="5", max_length=2)
    def __init__(self, view): super().__init__(); self.v = view
    async def on_submit(self, i):
        if not self.num.value.isdigit() or not 1 <= int(self.num.value) <= 20:
            return await i.response.send_message(embed=small("Enter 1-20"), ephemeral=True)
        self.v.count = int(self.num.value)
        await i.response.edit_message(embed=self.v.render(), view=self.v)

class HPNameModal(discord.ui.Modal, title="Channel name"):
    name = discord.ui.TextInput(label="Honeypot channel name", placeholder="🍯-honeypot", max_length=50)
    def __init__(self, view): super().__init__(); self.v = view
    async def on_submit(self, i):
        self.v.name = self.name.value.strip() or "🍯-honeypot"
        await i.response.edit_message(embed=self.v.render(), view=self.v)

class HPSetup(discord.ui.View):
    def __init__(self):
        super().__init__(timeout=300); self.count, self.name = 5, "🍯-honeypot"
    def render(self):
        return big(f"{get_emoji('gun')} {self.count} random honeypot channels\n\nName: `{self.name}`")
    async def interaction_check(self, i):
        if i.user.id == i.guild.owner_id or i.user.id in PERMANENT_TRUSTED: return True
        await i.response.send_message(embed=small("Owner only"), ephemeral=True); return False
    @discord.ui.button(label="Number", style=discord.ButtonStyle.secondary)
    async def b_count(self, i, b): await i.response.send_modal(HPCountModal(self))
    @discord.ui.button(label="Channel name", style=discord.ButtonStyle.secondary)
    async def b_name(self, i, b): await i.response.send_modal(HPNameModal(self))
    @discord.ui.button(label="Create", style=discord.ButtonStyle.success)
    async def b_create(self, i, b):
        await i.response.defer(); g = i.guild; cfg = C(g)
        cats = list(g.categories); random.shuffle(cats); made = []
        for n in range(self.count):
            cat = cats[n % len(cats)] if cats else None
            try:
                ch = await g.create_text_channel(self.name, category=cat, reason="SuperX honeypot",
                    overwrites={g.default_role: discord.PermissionOverwrite(view_channel=False, send_messages=False)})
            except discord.HTTPException: continue
            cfg["hp"]["chs"].append(ch.id); made.append(ch)
        S(g); self.stop()
        body = "\n".join(f"{get_emoji('bullet')} {c.mention}" for c in made) or "Failed"
        await i.edit_original_response(embed=big(f"{get_emoji('red')} Honeypot created:\n\n{body}"), view=None)

class RuleModal(discord.ui.Modal):
    def __init__(self, group: str, keys: list):
        super().__init__(title="Set Rule - " + ("Bots" if group == "bot" else "Users"))
        self.group, self.keys = group, keys
        self.amt = discord.ui.TextInput(label="Actions allowed (Amt)", placeholder="3", max_length=4)
        self.tf = discord.ui.TextInput(label="Timeframe (10s / 1m / 1h)", placeholder="1m", max_length=6)
        self.day = discord.ui.TextInput(label="Actions in 24h", placeholder="10", max_length=5)
        for x in (self.amt, self.tf, self.day): self.add_item(x)
    async def on_submit(self, i):
        tf = parse_tf(self.tf.value)
        if not (self.amt.value.isdigit() and self.day.value.isdigit() and tf):
            return await i.response.send_message(embed=small("Invalid. Timeframe: `30s`, `1m`, `2h`"), ephemeral=True)
        amt, day = int(self.amt.value), int(self.day.value)
        if amt < 1 or day < amt: return await i.response.send_message(embed=small("Amt >=1, 24h amt >= Amt"), ephemeral=True)
        cfg = C(i.guild)
        for k in self.keys: cfg["rm"][self.group][k] = [amt, tf, day]
        cfg["rm"]["on"] = True; S(i.guild)
        schedule_backup(i.guild, "Rule Maker changed")
        await i.response.send_message(embed=rules_embed(cfg, self.group))

class PanelView(discord.ui.View):
    def __init__(self, group: str):
        super().__init__(timeout=600); self.group = group
        self.sel = discord.ui.Select(placeholder="Select action(s)", min_values=1, max_values=len(ACTIONS),
                                     options=[discord.SelectOption(label=f"{n} ({k})"[:100], value=k, description=f"Code {c}")
                                              for k, (n, c) in ACTIONS.items()])
        self.sel.callback = self.on_select; self.add_item(self.sel)
    async def interaction_check(self, i):
        if i.user.id == i.guild.owner_id or i.user.id in PERMANENT_TRUSTED: return True
        await i.response.send_message(embed=small("Owner only"), ephemeral=True); return False
    async def on_select(self, i): await i.response.send_modal(RuleModal(self.group, list(self.sel.values)))
    @discord.ui.button(label="Reset all", style=discord.ButtonStyle.danger, row=1)
    async def reset(self, i, b):
        cfg = C(i.guild)
        cfg["rm"][self.group] = copy.deepcopy(DEF_BOT if self.group == "bot" else DEF_USER); S(i.guild)
        await i.response.send_message(embed=rules_embed(cfg, self.group))
    @discord.ui.button(label="Disable Antibypass", style=discord.ButtonStyle.secondary, row=1)
    async def disable(self, i, b):
        cfg = C(i.guild); cfg["rm"]["on"] = False; S(i.guild)
        await i.response.send_message(embed=big(rm_status(cfg)))

def tf_text(sec: int) -> str:
    if sec % 3600 == 0: return f"{sec // 3600}h"
    if sec % 60 == 0: return f"{sec // 60}m"
    return f"{sec}s"

def parse_tf(s: str):
    m = re.fullmatch(r"\s*(\d+)\s*([smh]?)\s*", s.lower())
    return int(m[1]) * {"s": 1, "m": 60, "h": 3600}[m[2] or "s"] if m else None

def parse_time(s: str):
    m = re.fullmatch(r"\s*(\d{1,2}):(\d{2})\s*", str(s).strip())
    if not m: return None
    h, mi = int(m[1]), int(m[2])
    if not (0 <= h < 24 and 0 <= mi < 60): return None
    return (h, mi)

def rules_text(cfg, group) -> str:
    out = []
    for k, (name, _) in ACTIONS.items():
        a, t, d = cfg["rm"][group][k]
        out.append(f"{get_emoji('bullet')} **{name}** ({k}): `{a}` in `{tf_text(t)}`, `{d}` / 24h")
    return "\n".join(out)

def rm_status(cfg) -> str:
    return f"Antibypass: **{'ENABLED' if cfg['rm']['on'] else 'DISABLED'}**"

def rules_embed(cfg, group):
    who = "Bots" if group == "bot" else "Whitelist Users"
    return big(f"{rm_status(cfg)}\n\n{get_emoji('setting')} **Rules for {who}**\n\n{rules_text(cfg, group)}")

def st_icon(on: bool) -> str: return get_emoji('tick') if on else get_emoji('cross')

def am_pages(cfg):
    am = cfg["am"]
    names = {"link":"Anti-Link", "spam":"Anti-Spam", "mention":"Mention", "caps":"Caps", "bad":"Bad Word"}
    mods = "\n".join(f"{get_emoji('bullet')} {n} ({st_icon(am[k]['on'])})" for k, n in names.items())
    pages = [big(f"{get_emoji('setting')} **Auto-Mod {'ENABLED' if am['on'] else 'DISABLED'}**\n\n{mods}")]
    for k, n in names.items():
        m = am[k]
        if k == "bad":
            pages.append(big(f"{get_emoji('setting')} **{n}** ({st_icon(m['on'])})\n\n"
                             f"{get_emoji('bullet')} Words: `{len(m['words'])}`\n{get_emoji('bullet')} Punishment: `{m['punish']}`"))
            continue
        thr = "Every link & invite" if k == "link" else (f"{m['pct']}% caps (min {m['min']})" if k == "caps" else f"{m['thr'][0]} in {m['thr'][1]}s")
        pages.append(big(f"{get_emoji('setting')} **{n}** ({st_icon(m['on'])})\n\n"
                         f"{get_emoji('bullet')} Punishment: `{m['punish']}`\n{get_emoji('bullet')} Threshold: `{thr}`"))
    return pages

def an_pages_master(cfg, g):
    an = cfg["an"]
    mods = "\n".join(f"{get_emoji('bullet')} {v[0]}" for v in MODULES.values())
    wl = "\n".join(f"{get_emoji('bullet')} <@{u}>" for u in list(cfg["wl"])[:40]) or "None"
    return big(f"{get_emoji('gun')} **Anti-Nuke** {st_icon(an['on'])}\n\n{mods}\n\n"
               f"Punishment `{an['punish']}` • Threshold `{an['thr'][0]} in {an['thr'][1]}s`\n\n**Whitelist:**\n{wl}")

antinuke = app_commands.Group(name="antinuke", description="Anti-Nuke", guild_only=True)
an_set = app_commands.Group(name="set", description="Settings", parent=antinuke)
an_wl = app_commands.Group(name="whitelist", description="Whitelist", parent=antinuke)
an_hp = app_commands.Group(name="honeypot", description="Honeypot", parent=antinuke)
antiraid = app_commands.Group(name="antiraid", description="Anti-Raid", guild_only=True)
night = app_commands.Group(name="night", description="Night mode", guild_only=True)
night_mode = app_commands.Group(name="mode", description="Mode", parent=night)
night_schedule = app_commands.Group(name="schedule", description="Night schedule (IST)", parent=night)
lockdown = app_commands.Group(name="lockdown", description="Lockdown", guild_only=True)
panic = app_commands.Group(name="panic", description="Panic", guild_only=True)
automod = app_commands.Group(name="automod", description="Auto-Mod", guild_only=True)
warn = app_commands.Group(name="warn", description="Warn system", guild_only=True)
rulemaker = app_commands.Group(name="rulemaker", description="Rule Maker", guild_only=True)
antibypass = app_commands.Group(name="antibypass", description="Antibypass", guild_only=True)
rulebreak = app_commands.Group(name="rulebreak", description="Rule break punishment", guild_only=True)
config = app_commands.Group(name="config", description="Config", guild_only=True)
backup = app_commands.Group(name="backup", description="Backups", guild_only=True)
logging_grp = app_commands.Group(name="logging", description="Logging", guild_only=True)
greeting_grp = app_commands.Group(name="welcome", description="Welcome", guild_only=True)
autorespond_grp = app_commands.Group(name="autorespond", description="Auto respond", guild_only=True)
ticket_grp = app_commands.Group(name="ticket", description="Ticket", guild_only=True)
jtc_grp = app_commands.Group(name="jtc", description="JTC", guild_only=True)
stickey_grp = app_commands.Group(name="stickey", description="Stickey", guild_only=True)
selfrole_grp = app_commands.Group(name="selfrole", description="Self Role", guild_only=True)
counter_grp = app_commands.Group(name="counter", description="Counter", guild_only=True)
invites_grp = app_commands.Group(name="invites", description="Invites", guild_only=True)
emoji_grp = app_commands.Group(name="emoji", description="Emoji", guild_only=True)
freeanim_grp = app_commands.Group(name="freeanimated", description="Free Animated", guild_only=True)
animated_grp = app_commands.Group(name="animated", description="Animated codes", guild_only=True)

@antinuke.command(name="enable")
@owner_only
async def an_en(i):
    cfg = C(i.guild); cfg["an"]["on"] = True
    if cfg["an"]["thr"] == [3, 10]: cfg["an"]["thr"] = [1, 10]
    S(i.guild); schedule_backup(i.guild, "Anti-Nuke enabled")
    await scan_then(i, small("Anti-Nuke ENABLED"))

@antinuke.command(name="disable")
@owner_only
async def an_dis(i):
    C(i.guild)["an"]["on"] = False; S(i.guild); schedule_backup(i.guild, "Anti-Nuke disabled")
    await scan_then(i, small("Anti-Nuke DISABLED"))

@antinuke.command(name="panel")
@owner_only
async def an_p(i):
    cfg = C(i.guild)
    pages = an_pages_master(cfg, i.guild), big(f"{get_emoji('blue')} **Whitelist**\n\n" + ("\n".join(f"{get_emoji('bullet')} <@{u}>" for u in list(cfg["wl"])[:40]) or "Empty"))
    v = Pager(list(pages), i.user.id)
    await i.response.send_message(embed=pages[0], view=v)

@an_set.command(name="punishment")
@app_commands.choices(punishment=PUN_CHOICES)
@owner_only
async def an_sp(i, punishment: app_commands.Choice[str]):
    C(i.guild)["an"]["punish"] = punishment.value; S(i.guild)
    schedule_backup(i.guild, "Punishment changed")
    await scan_then(i, small(f"Punishment: `{punishment.value}`"))

@an_set.command(name="threshold")
@owner_only
async def an_st(i, actions: app_commands.Range[int, 1, 100], seconds: app_commands.Range[int, 1, 3600]):
    C(i.guild)["an"]["thr"] = [actions, seconds]; S(i.guild)
    schedule_backup(i.guild, "Threshold changed")
    await scan_then(i, small(f"`{actions} in {seconds}s`"))

@an_set.command(name="module-punishment")
@app_commands.choices(module=MOD_CHOICES, punishment=PUN_CHOICES_MOD)
@owner_only
async def an_smp(i, module: app_commands.Choice[str], punishment: app_commands.Choice[str]):
    cfg = C(i.guild)
    if punishment.value == "remove": cfg["an"]["mod_punish"].pop(module.value, None)
    else: cfg["an"]["mod_punish"][module.value] = punishment.value
    S(i.guild); schedule_backup(i.guild, "Module punishment changed")
    await scan_then(i, small(f"`{module.name}` → `{punishment.value}`"))

@an_set.command(name="module-threshold")
@app_commands.choices(module=MOD_CHOICES)
@owner_only
async def an_smt(i, module: app_commands.Choice[str], actions: app_commands.Range[int, 0, 100], seconds: app_commands.Range[int, 1, 3600]):
    cfg = C(i.guild)
    if actions == 0: cfg["an"]["mod_thr"].pop(module.value, None)
    else: cfg["an"]["mod_thr"][module.value] = [actions, seconds]
    S(i.guild); schedule_backup(i.guild, "Module threshold changed")
    await scan_then(i, small(f"`{module.name}`: `{actions} in {seconds}s`"))

@an_wl.command(name="add")
@owner_only
async def wl_add(i, member: discord.Member):
    if member.id == i.guild.owner_id: return await i.response.send_message(embed=small("Owner never needs WL"), ephemeral=True)
    await i.response.send_message(embed=big(f"{get_emoji('red')} Add whitelist for {member.mention}"), view=WLView(member))

@an_wl.command(name="list")
@owner_only
async def wl_l(i):
    b = "\n".join(f"{get_emoji('bullet')} <@{u}> — {wl_text(C(i.guild)['wl'][u])}" for u in list(C(i.guild)["wl"])[:60]) or "Empty"
    await i.response.send_message(embed=big(f"{get_emoji('blue')} **Whitelist**\n\n{b}"))

@an_wl.command(name="remove")
@owner_only
async def wl_rm(i, member: discord.Member):
    cfg = C(i.guild); old = cfg["wl"].pop(str(member.id), None); S(i.guild)
    await scan_then(i, small(f"Removed {member.mention}"))
    if old is not None:
        await wl_audit(i.guild, i.user, "remove", member.id, old, None)
        schedule_backup(i.guild, "whitelist changed")

@an_wl.command(name="check")
@owner_only
async def wl_ck(i, member: discord.Member):
    mods = C(i.guild)["wl"].get(str(member.id))
    if not mods: body = "Not whitelisted."
    elif "all" in mods: body = f"{get_emoji('bullet')} Everything"
    else: body = "\n".join(f"{get_emoji('bullet')} {MODULES[m][0]}" for m in mods if m in MODULES)
    await i.response.send_message(embed=big(f"{get_emoji('blue')} {member.mention}\n\n{body}"))

@an_hp.command(name="set")
@owner_only
async def hp_s(i, channel: discord.TextChannel):
    cfg = C(i.guild)
    if channel.id not in cfg["hp"]["chs"]: cfg["hp"]["chs"].append(channel.id); S(i.guild)
    await scan_then(i, small(f"Honeypot: {channel.mention}"))

@an_hp.command(name="list")
@owner_only
async def hp_l(i):
    chs = C(i.guild)["hp"]["chs"]
    body = "\n".join(f"{get_emoji('bullet')} <#{c}>" for c in chs[:60]) or "No honeypot."
    await i.response.send_message(embed=big(f"{get_emoji('gun')} **Honeypot Channels**\n\n{body}"))

@an_hp.command(name="remove")
@owner_only
async def hp_rm(i, channel: discord.TextChannel):
    cfg = C(i.guild)
    if channel.id in cfg["hp"]["chs"]: cfg["hp"]["chs"].remove(channel.id); S(i.guild)
    await scan_then(i, small(f"Removed {channel.mention}"))

@an_hp.command(name="setup")
@owner_only
async def hp_su(i):
    v = HPSetup()
    await i.response.send_message(embed=v.render(), view=v)

@an_hp.command(name="enable")
@owner_only
async def hp_en(i): C(i.guild)["hp"]["on"] = True; S(i.guild); await scan_then(i, small("Honeypot ENABLED"))

@an_hp.command(name="disable")
@owner_only
async def hp_dis(i): C(i.guild)["hp"]["on"] = False; S(i.guild); await scan_then(i, small("Honeypot DISABLED"))

@an_hp.command(name="whitelist")
@owner_only
async def hp_wl(i, member: discord.Member):
    cfg = C(i.guild)
    if member.id not in cfg["hp"]["wl"]: cfg["hp"]["wl"].append(member.id); S(i.guild)
    for cid in cfg["hp"]["chs"]:
        ch = i.guild.get_channel(cid)
        if ch:
            try: await ch.set_permissions(member, view_channel=True, send_messages=True)
            except Exception as _e: _swallow(_e)
    await scan_then(i, small(f"Honeypot WL: {member.mention}"))
    await sec_log(i.guild, "Honeypot WL", [f"By: <@{i.user.id}>", "Action: `add`", f"Target: <@{member.id}>"])

@an_hp.command(name="wl-remove")
@owner_only
async def hp_wlr(i, member: discord.Member):
    cfg = C(i.guild)
    if member.id in cfg["hp"]["wl"]: cfg["hp"]["wl"].remove(member.id); S(i.guild)
    for cid in cfg["hp"]["chs"]:
        ch = i.guild.get_channel(cid)
        if ch:
            try: await ch.set_permissions(member, overwrite=None)
            except Exception as _e: _swallow(_e)
    await scan_then(i, small(f"Removed: {member.mention}"))

@an_hp.command(name="wl-list")
@owner_only
async def hp_wll(i):
    body = "\n".join(f"{get_emoji('bullet')} <@{u}>" for u in C(i.guild)["hp"]["wl"][:60]) or "None"
    await i.response.send_message(embed=big(f"{get_emoji('blue')} **Honeypot Whitelist**\n\n{body}"))

@antiraid.command(name="enable")
@owner_only
async def ar_en(i): C(i.guild)["ar"]["on"] = True; S(i.guild); await scan_then(i, small("Anti-Raid ENABLED"))

@antiraid.command(name="disable")
@owner_only
async def ar_dis(i):
    cfg = C(i.guild); cfg["ar"]["on"] = False; cfg["ar"]["active"] = False; cfg["ar"]["active_until"] = 0; S(i.guild)
    await scan_then(i, small("Anti-Raid DISABLED"))

@antiraid.command(name="threshold")
@owner_only
async def ar_thr(i, joins: app_commands.Range[int, 2, 200], seconds: app_commands.Range[int, 1, 600], min_age: Optional[app_commands.Range[int, 0, 365]] = None):
    cfg = C(i.guild); cfg["ar"]["thr"] = [joins, seconds]
    if min_age is not None: cfg["ar"]["age"] = min_age
    S(i.guild); await scan_then(i, small(f"`{joins} joins / {seconds}s` min age `{cfg['ar']['age']}d`"))

@night_mode.command(name="enable")
@owner_only
async def ne(i):
    await i.response.defer()
    cfg = C(i.guild)
    await night_on(i.guild, cfg)
    cfg["night"]["auto"] = False
    S(i.guild)
    await i.followup.send(embed=small("Night ENABLED (manual)"))

@night_mode.command(name="disable")
@owner_only
async def nd(i):
    await i.response.defer()
    cfg = C(i.guild)
    r, f = await night_off(i.guild, cfg)
    cfg["night"]["auto"] = False
    S(i.guild)
    await i.followup.send(embed=small(f"Night DISABLED. Restored: `{r}`" + (f" Failed: {len(f)}" if f else "")))

@night_schedule.command(name="set")
@owner_only
async def ns_set(i, on_time: str, off_time: str):
    on = parse_time(on_time); off = parse_time(off_time)
    if not on or not off:
        return await i.response.send_message(embed=red_embed("Format: `HH:MM` (24h) — e.g. `23:00 07:00`"), ephemeral=True)
    sch = C(i.guild)["night"]["schedule"]
    sch["on_h"], sch["on_m"] = on
    sch["off_h"], sch["off_m"] = off
    S(i.guild)
    await scan_then(i, small(f"Schedule: ON `{on_time}` → OFF `{off_time}` IST"))

@night_schedule.command(name="enable")
@owner_only
async def ns_en(i):
    cfg = C(i.guild)
    sch = cfg["night"]["schedule"]
    if sch["on_h"] == sch["off_h"] and sch["on_m"] == sch["off_m"]:
        return await i.response.send_message(embed=red_embed("Set times first: `/night schedule set on_time:23:00 off_time:07:00`"), ephemeral=True)
    sch["enabled"] = True
    cfg["night"]["auto"] = True
    S(i.guild)
    await scan_then(i, small("Night schedule ENABLED (auto)"))

@night_schedule.command(name="disable")
@owner_only
async def ns_dis(i):
    cfg = C(i.guild)
    cfg["night"]["schedule"]["enabled"] = False
    cfg["night"]["auto"] = False
    S(i.guild)
    await scan_then(i, small("Night schedule DISABLED"))

@night_schedule.command(name="status")
@owner_only
async def ns_status(i):
    cfg = C(i.guild); sch = cfg["night"]["schedule"]
    now = datetime.now(IST)
    cur = now.hour * 60 + now.minute
    on_m = sch["on_h"] * 60 + sch["on_m"]; off_m = sch["off_h"] * 60 + sch["off_m"]
    if on_m < off_m: in_window = on_m <= cur < off_m
    else: in_window = cur >= on_m or cur < off_m
    body = (f"Schedule: **{'ENABLED' if sch['enabled'] else 'DISABLED'}**\n"
            f"ON: `{sch['on_h']:02d}:{sch['on_m']:02d}` • OFF: `{sch['off_h']:02d}:{sch['off_m']:02d}` (IST)\n"
            f"Now: `{now.strftime('%H:%M')}` — {'within' if in_window else 'outside'} window\n"
            f"Night: **{'ON' if cfg['night']['on'] else 'OFF'}** "
            f"({'auto' if cfg['night']['auto'] else 'manual'})")
    await i.response.send_message(embed=big(f"{get_emoji('setting')} **Night Schedule**\n\n{body}"), ephemeral=True)

@lockdown.command(name="enable")
@owner_only
async def le(i): await i.response.defer(); await lockdown_on(i.guild, C(i.guild)); await i.followup.send(embed=small("Lockdown ENABLED"))

@lockdown.command(name="disable")
@owner_only
async def ld(i): await i.response.defer(); await lockdown_off(i.guild, C(i.guild)); await i.followup.send(embed=small("Lockdown DISABLED"))

@panic.command(name="enable")
@owner_only
async def pe(i):
    cfg = C(i.guild)
    if cfg["panic"]["on"]: return await i.response.send_message(embed=small("Already ON"), ephemeral=True)
    await i.response.defer(); cfg["panic"]["on"] = True; S(i.guild)
    try: await lockdown_on(i.guild, cfg)
    except Exception as _e: _swallow(_e)
    await night_on(i.guild, cfg)
    try:
        for inv in await i.guild.invites():
            try: await inv.delete(reason="Panic")
            except Exception as _e: _swallow(_e)
    except Exception as _e: _swallow(_e)
    await i.followup.send(embed=small("🚨 PANIC ENABLED"))

@panic.command(name="disable")
@owner_only
async def pd(i):
    cfg = C(i.guild); await i.response.defer(); cfg["panic"]["on"] = False; S(i.guild)
    try: await lockdown_off(i.guild, cfg)
    except Exception as _e: _swallow(_e)
    await night_off(i.guild, cfg); await i.followup.send(embed=small("Panic DISABLED"))

@automod.command(name="enable")
@owner_only
async def am_en(i): C(i.guild)["am"]["on"] = True; S(i.guild); await scan_then(i, small("Auto-Mod ENABLED"))

@automod.command(name="disable")
@owner_only
async def am_dis(i): C(i.guild)["am"]["on"] = False; S(i.guild); await scan_then(i, small("Auto-Mod DISABLED"))

@automod.command(name="panel")
@owner_only
async def am_panel(i):
    pages = am_pages(C(i.guild))
    await i.response.send_message(embed=pages[0], view=Pager(pages, i.user.id))

def am_grp(cmd, key, label):
    g = app_commands.Group(name=cmd, description=label, parent=automod)
    @g.command(name="enable")
    @owner_only
    async def _e(i): C(i.guild)["am"][key]["on"] = True; S(i.guild); await scan_then(i, small(f"{label} ENABLED"))
    @g.command(name="disable")
    @owner_only
    async def _d(i): C(i.guild)["am"][key]["on"] = False; S(i.guild); await scan_then(i, small(f"{label} DISABLED"))
    @g.command(name="punishment")
    @app_commands.choices(punishment=PUN_CHOICES)
    @owner_only
    async def _p(i, punishment: app_commands.Choice[str]):
        C(i.guild)["am"][key]["punish"] = punishment.value; S(i.guild); await scan_then(i, small(f"Punish: `{punishment.value}`"))
    return g

am_link = am_grp("antilink", "link", "Anti-Link")
am_spam = am_grp("antispam", "spam", "Anti-Spam")
am_ment = am_grp("mention", "mention", "Mention")
am_caps = am_grp("caps", "caps", "Caps")
am_bad = am_grp("badword", "bad", "Bad Word")

@am_spam.command(name="threshold")
@owner_only
async def am_spam_thr(i, messages: app_commands.Range[int, 2, 50], seconds: app_commands.Range[int, 1, 120]):
    C(i.guild)["am"]["spam"]["thr"] = [messages, seconds]; S(i.guild); await scan_then(i, small(f"Spam: `{messages} in {seconds}s`"))

@am_ment.command(name="threshold")
@owner_only
async def am_ment_thr(i, mentions: app_commands.Range[int, 1, 50], seconds: app_commands.Range[int, 1, 120]):
    C(i.guild)["am"]["mention"]["thr"] = [mentions, seconds]; S(i.guild); await scan_then(i, small(f"Mention: `{mentions} in {seconds}s`"))

@am_caps.command(name="threshold")
@owner_only
async def am_caps_thr(i, percent: app_commands.Range[int, 10, 100], min_length: app_commands.Range[int, 1, 200] = 10):
    cfg = C(i.guild); cfg["am"]["caps"]["pct"] = percent; cfg["am"]["caps"]["min"] = min_length; S(i.guild)
    await scan_then(i, small(f"Caps: `{percent}%` min `{min_length}`"))

@am_bad.command(name="add")
@owner_only
async def am_bad_add(i, words: str):
    lst = C(i.guild)["am"]["bad"]["words"]; added = 0
    for w in (x.strip().lower() for x in words.split(",") if x.strip()):
        if w not in lst and len(w) <= 50 and len(lst) < 500: lst.append(w); added += 1
    S(i.guild)
    await i.response.send_message(embed=small(f"Added `{added}` words (total `{len(lst)}`)"), ephemeral=True)

@am_bad.command(name="remove")
@owner_only
async def am_bad_rm(i, words: str):
    lst = C(i.guild)["am"]["bad"]["words"]; removed = 0
    for w in (x.strip().lower() for x in words.split(",")):
        if w in lst: lst.remove(w); removed += 1
    S(i.guild)
    await i.response.send_message(embed=small(f"Removed `{removed}` words"), ephemeral=True)

@am_bad.command(name="list")
@owner_only
async def am_bad_l(i):
    words = ", ".join(f"`{w}`" for w in C(i.guild)["am"]["bad"]["words"]) or "None"
    await i.response.send_message(embed=big(f"{get_emoji('setting')} **Bad words**\n\n{words}"[:3900]), ephemeral=True)

WARN_STEPS = [app_commands.Choice(name=n, value=v) for n, v in
              [("None","none"),("Timeout 1hr","timeout"),("Kick","kick"),("Ban","ban"),("Quarantine","quarantine"),("Strip","strip")]]

async def can_warn(i):
    cfg = C(i.guild)
    if trusted(i.guild, cfg, i.user.id): return True
    p = cfg["warn"]["perm"]
    if i.user.id in p["users"] or any(r.id in p["roles"] for r in getattr(i.user, "roles", [])): return True
    raise Denied("No warn permission")

@warn.command(name="enable")
@owner_only
async def w_en(i): C(i.guild)["warn"]["on"] = True; S(i.guild); await scan_then(i, small("Warn ENABLED"))

@warn.command(name="disable")
@owner_only
async def w_dis(i): C(i.guild)["warn"]["on"] = False; S(i.guild); await scan_then(i, small("Warn DISABLED"))

@warn.command(name="permission")
@owner_only
async def w_perm(i, target: Union[discord.Member, discord.Role]):
    p = C(i.guild)["warn"]["perm"]; lst = p["roles"] if isinstance(target, discord.Role) else p["users"]
    if target.id in lst: lst.remove(target.id); txt = "removed from"
    else: lst.append(target.id); txt = "added to"
    S(i.guild); await scan_then(i, small(f"{target.mention} {txt} warn permission"))

@warn.command(name="system")
@app_commands.choices(warn1=WARN_STEPS, warn2=WARN_STEPS, warn3=WARN_STEPS)
@owner_only
async def w_sys(i, warn1: Optional[app_commands.Choice[str]] = None, warn2: Optional[app_commands.Choice[str]] = None, warn3: Optional[app_commands.Choice[str]] = None):
    w = C(i.guild)["warn"]
    for n, c in (("1",warn1),("2",warn2),("3",warn3)):
        if c: w["sys"][n] = c.value
    S(i.guild)
    b = "\n".join(f"{get_emoji('bullet')} Warn {n}: `{w['sys'][n]}`" for n in ("1","2","3"))
    await i.response.send_message(embed=big(f"{get_emoji('setting')} **Warn system**\n\n{b}"))

@warn.command(name="user")
@app_commands.check(can_warn)
async def w_u(i, member: discord.Member, reason: str = "No reason"):
    cfg = C(i.guild)
    if not cfg["warn"]["on"]: return await i.response.send_message(embed=small("Warn disabled"), ephemeral=True)
    if member.bot or trusted(i.guild, cfg, member.id): return await i.response.send_message(embed=small("Can't warn"), ephemeral=True)
    await i.response.defer(); n = await add_warning(i.guild, member, reason, by=i.user)
    await i.followup.send(embed=small(f"{member.mention} warned ({min(n,3)}/3)"))

@warn.command(name="list")
@app_commands.check(can_warn)
async def w_l(i, member: discord.Member):
    lst = C(i.guild)["warn"]["data"].get(str(member.id), [])
    b = "\n".join(f"{get_emoji('bullet')} <t:{x['ts']}:R> - {x['reason']}" for x in lst) or "None"
    await i.response.send_message(embed=big(f"{get_emoji('setting')} **{member.mention}**\n\n{b}"))

@warn.command(name="clear")
@app_commands.check(can_warn)
async def w_c(i, member: discord.Member):
    C(i.guild)["warn"]["data"].pop(str(member.id), None); S(i.guild); await scan_then(i, small(f"Cleared {member.mention}"))

@rulemaker.command(name="panel")
@app_commands.choices(target=[app_commands.Choice(name="Whitelist users", value="user"), app_commands.Choice(name="Bots", value="bot")])
@owner_only
async def rm_panel(i, target: app_commands.Choice[str]):
    cfg = C(i.guild); who = "Bot" if target.value == "bot" else "Whitelist user"
    lines = "\n".join(f"{get_emoji('bullet')} {n} ({k}) — code {c}" for k, (n, c) in ACTIONS.items())
    await i.response.send_message(embed=big(f"{get_emoji('blue')} **Rule Maker for {who}**\n\n{lines}\n\nSelect action(s), fill form.\n\n{rm_status(cfg)}"), view=PanelView(target.value))

@rulemaker.command(name="check")
@owner_only
async def rm_ck(i, member: discord.Member):
    cfg = C(i.guild)
    if trusted(i.guild, cfg, member.id): return await i.response.send_message(embed=big(f"{member.mention} — Owner/Extra, no rules."))
    if str(member.id) not in cfg["wl"]: return await i.response.send_message(embed=big(f"{member.mention} not whitelisted."))
    grp = "bot" if member.bot else "user"
    await i.response.send_message(embed=rules_embed(cfg, grp))

@antibypass.command(name="enable")
@owner_only
async def ab_en(i): C(i.guild)["rm"]["on"] = True; S(i.guild); await scan_then(i, small("Antibypass ENABLED"))

@antibypass.command(name="disable")
@owner_only
async def ab_dis(i): C(i.guild)["rm"]["on"] = False; S(i.guild); await scan_then(i, small("Antibypass DISABLED"))

@rulebreak.command(name="punishment")
@app_commands.choices(punishment=PUN_CHOICES)
@owner_only
async def rb_p(i, punishment: app_commands.Choice[str]):
    C(i.guild)["rm"]["punish"] = punishment.value; S(i.guild); await scan_then(i, small(f"Rule break: `{punishment.value}`"))

@config.command(name="addowner")
@owner_only
async def cf_ao(i, member: discord.Member):
    cfg = C(i.guild)
    if member.id not in cfg["owners"] and member.id != i.guild.owner_id: cfg["owners"].append(member.id); S(i.guild)
    await scan_then(i, small(f"Extra owner: {member.mention}"))

@config.command(name="removeowner")
@owner_only
async def cf_ro(i, member: discord.Member):
    if member.id in C(i.guild)["owners"]: C(i.guild)["owners"].remove(member.id); S(i.guild)
    await scan_then(i, small(f"Removed: {member.mention}"))

@config.command(name="quarantine")
@owner_only
async def cf_q(i):
    await i.response.defer(); cfg = C(i.guild)
    role = await ensure_quarantine(i.guild, cfg, overwrites=False)
    if not role: return await i.followup.send(embed=small("Failed"))
    await q_overwrites(i.guild, role); await i.followup.send(embed=small(f"Quarantine: {role.mention}"))

@config.command(name="log")
@owner_only
async def cf_log(i, channel: Optional[discord.TextChannel] = None):
    C(i.guild)["log"] = channel.id if channel else None; S(i.guild)
    await scan_then(i, small(f"Log: {channel.mention if channel else 'removed'}"))

@config.command(name="alert")
@owner_only
async def cf_al(i, enabled: bool):
    C(i.guild)["alert"] = enabled; S(i.guild); await scan_then(i, small(f"Alert: {'ON' if enabled else 'OFF'}"))

@backup.command(name="create")
@owner_only
async def bk_cr(i, label: str = ""):
    g = i.guild
    if await store.backup_count(g.id) >= 50: return await i.response.send_message(embed=small("Limit 50"), ephemeral=True)
    p = make_backup(g, label)
    await i.response.send_message(embed=small(f"Created `{p['backup_id']}`"), ephemeral=True)

@backup.command(name="list")
@owner_only
async def bk_ls(i):
    rows = await store.backup_list(i.guild.id)
    b = "\n".join(f"{get_emoji('bullet')} `{r[0]}` — <t:{r[1]}:f> — {r[5]} B" for r in rows[:20]) or "None"
    await i.response.send_message(embed=big(f"{get_emoji('blue')} **Backups ({len(rows)})**\n\n{b}"), ephemeral=True)

@backup.command(name="info")
@owner_only
async def bk_in(i, backup_id: str):
    bid = backup_id.strip().lower()
    p = await store.backup_get(i.guild.id, bid)
    if not p: return await i.response.send_message(embed=small("Not found"), ephemeral=True)
    lines = "\n".join(f"{get_emoji('bullet')} {x}" for x in backup_summary(p))
    await i.response.send_message(embed=big(f"{get_emoji('blue')} **Backup `{bid}`**\n\n"
        f"{get_emoji('bullet')} Created: <t:{p['created']}:f>\n{get_emoji('bullet')} Label: {p['label'] or 'none'}\n\n**Contains:**\n{lines}"), ephemeral=True)

@backup.command(name="delete")
@owner_only
async def bk_del(i, backup_id: str):
    if not await store.backup_del(i.guild.id, backup_id.strip().lower()): return await i.response.send_message(embed=small("Not found"), ephemeral=True)
    await i.response.send_message(embed=small(f"Deleted `{backup_id}`"), ephemeral=True)

async def get_log_cfg(gid):
    r = await _fetchone("SELECT * FROM logging_config WHERE guild_id=?", (gid,))
    if not r:
        await _exec("INSERT INTO logging_config (guild_id, last_updated) VALUES (?, ?)", (gid, datetime.now(timezone.utc).isoformat()))
        r = await _fetchone("SELECT * FROM logging_config WHERE guild_id=?", (gid,))
    return r

async def update_log_cfg(gid, **kw):
    if not kw: return
    kw["last_updated"] = datetime.now(timezone.utc).isoformat()
    cols = ", ".join(f"{k}=?" for k in kw); vals = list(kw.values()) + [gid]
    await _exec(f"UPDATE logging_config SET {cols} WHERE guild_id=?", vals)

async def send_log(guild, log_type, embed):
    try:
        cfg = await get_log_cfg(guild.id)
        if not cfg.get("logging_enabled") or not cfg.get(log_type): return
        ch = guild.get_channel(int(cfg[log_type]))
        if ch: await ch.send(embed=embed)
    except Exception as _e: _swallow(_e)

async def send_timeline(guild, summary):
    try:
        cfg = await get_log_cfg(guild.id)
        if not cfg.get("logging_enabled") or not cfg.get("timeline"): return
        ch = guild.get_channel(int(cfg["timeline"]))
        if not ch: return
        t = datetime.now().strftime("%H:%M:%S")
        await ch.send(embed=black_embed(f"{TIMELINE_EMOJI} {summary} `[ {t} ]`"))
    except Exception as _e: _swallow(_e)

class LoggingPanelView(discord.ui.View):
    def __init__(self): super().__init__(timeout=None)
    @discord.ui.button(label="AUTO CREATE", style=discord.ButtonStyle.success, custom_id="superx_logs_auto")
    async def auto_c(self, i, b):
        if not await is_authorized(i): return await i.response.send_message(embed=red_embed("No"), ephemeral=True)
        await i.response.defer(ephemeral=True); guild = i.guild
        try:
            ow = {guild.default_role: discord.PermissionOverwrite(read_messages=False),
                  guild.me: discord.PermissionOverwrite(read_messages=True, send_messages=True, manage_channels=True)}
            cat = await guild.create_category("♕ SUPERX • LOGS", overwrites=ow)
            created = {"logging_enabled": 1, "auto_create_category": cat.id}
            for k, l in LOGGING_TYPES:
                ch = await guild.create_text_channel(l.lower().replace(" ","-"), category=cat, overwrites=ow)
                created[k] = ch.id
            await update_log_cfg(guild.id, **created)
            await i.followup.send(embed=black_embed(f"Logging enabled + {len(LOGGING_TYPES)} channels"), ephemeral=True)
        except Exception as ex:
            await i.followup.send(embed=red_embed(f"`{ex}`"), ephemeral=True)

@logging_grp.command(name="panel")
async def lg_p(i):
    if not await is_authorized(i): return await deny(i)
    cfg = await get_log_cfg(i.guild.id)
    lines = "\n".join(f"{get_emoji('yt')} {l} — {f'<#{cfg.get(k)}>' if cfg.get(k) else '`Not set`'}" for k, l in LOGGING_TYPES)
    await i.response.send_message(embed=purple_embed(f"{build_header()}\n\nSTATUS — **{'ON' if cfg.get('logging_enabled') else 'OFF'}**\n\n{lines}"), view=LoggingPanelView())

@logging_grp.command(name="enable")
async def lg_e(i):
    if not await is_authorized(i): return await deny(i)
    await update_log_cfg(i.guild.id, logging_enabled=1); await scan_then(i, black_embed("Logging ENABLED"))

@logging_grp.command(name="disable")
async def lg_d(i):
    if not await is_authorized(i): return await deny(i)
    await update_log_cfg(i.guild.id, logging_enabled=0); await scan_then(i, black_embed("Logging DISABLED"))

async def save_greet(gid, **kw):
    if not await _fetchone("SELECT guild_id FROM greeting_config WHERE guild_id=?", (gid,)):
        await _exec("INSERT INTO greeting_config (guild_id, last_updated) VALUES (?, ?)", (gid, datetime.now(timezone.utc).isoformat()))
    if kw:
        kw["last_updated"] = datetime.now(timezone.utc).isoformat()
        cols = ", ".join(f"{k}=?" for k in kw); vals = list(kw.values()) + [gid]
        await _exec(f"UPDATE greeting_config SET {cols} WHERE guild_id=?", vals)

async def render_greet(guild, member, tmpl, fields, img, embed, color):
    if not tmpl: return None
    count = guild.member_count
    vm = {"{guild}": guild.name, "{server}": guild.name, "{member}": member.display_name, "{user}": member.display_name,
          "{mention}": member.mention, "{total_member}": str(count), "{count}": str(count),
          "{account_age}": f"<t:{int(member.created_at.timestamp())}:R>", "{name}": member.name, "{id}": str(member.id)}
    msg = tmpl
    for k, v in vm.items(): msg = msg.replace(f"`{k}`", v).replace(k, v)
    fl = []
    for f in fields:
        ch = guild.get_channel(int(f["channel"])) if f.get("channel") else None
        fl.append(f"{GW_META} {f['name']} {ch.mention if ch else '`deleted`'}")
    body = msg + ("\n\n" + "\n".join(fl) if fl else "")
    if embed:
        e = discord.Embed(description=body, color=discord.Color(color))
        try: e.set_author(name=member.display_name, icon_url=member.display_avatar.url)
        except Exception as _e: _swallow(_e)
        if img: e.set_image(url=img)
        return {"embed": e, "content": None}
    return {"content": body + (f"\n{img}" if img else ""), "embed": None}

@tree.command(name="setwelcome")
async def setwelcome(i, channel: discord.TextChannel, message: str, channel2: discord.TextChannel = None,
                     image: discord.Attachment = None, embedded: bool = True, color: str = "FFD700"):
    if not await is_authorized(i): return await deny(i)
    try: c = int(color.replace("#",""), 16)
    except Exception: c = 9055202
    await save_greet(i.guild.id, welcome_enabled=1, welcome_channel=channel.id,
                     welcome_channel2=channel2.id if channel2 else None, welcome_message=message,
                     welcome_embed=1 if embedded else 0, welcome_color=c, welcome_image=image.url if image else None, welcome_fields="[]")
    await scan_then(i, black_embed(f"Welcome set to {channel.mention}"))

@tree.command(name="setleave")
async def setleave(i, message: str, image: discord.Attachment = None, button: str = None, link: str = None,
                   embedded: bool = True, color: str = "FFD700", dm: bool = False):
    if not await is_authorized(i): return await deny(i)
    try: c = int(color.replace("#",""), 16)
    except Exception: c = 9055202
    await save_greet(i.guild.id, leave_enabled=1, leave_channel=i.channel.id, leave_message=message,
                     leave_dm=1 if dm else 0, leave_embed=1 if embedded else 0, leave_color=c,
                     leave_image=image.url if image else None, leave_button_name=button, leave_button_link=link)
    await scan_then(i, black_embed("Leave set"))

@tree.command(name="deletewelcome")
async def delwelcome(i):
    if not await is_authorized(i): return await deny(i)
    await _exec("UPDATE greeting_config SET welcome_enabled=0, welcome_channel=NULL, welcome_message=NULL WHERE guild_id=?", (i.guild.id,))
    await scan_then(i, black_embed("Welcome deleted"))

@tree.command(name="deleteleave")
async def delleave(i):
    if not await is_authorized(i): return await deny(i)
    await _exec("UPDATE greeting_config SET leave_enabled=0, leave_message=NULL WHERE guild_id=?", (i.guild.id,))
    await scan_then(i, black_embed("Leave deleted"))

@autorespond_grp.command(name="add")
async def ar_add(i, target: str, respond: str):
    if not await is_authorized(i): return await deny(i)
    await _exec("INSERT INTO autoresponders (guild_id, target, respond, enabled, created_at) VALUES (?,?,?,1,?)",
                (i.guild.id, target, respond, datetime.now(timezone.utc).isoformat()))
    await scan_then(i, black_embed(f"Added `{target}`"))

@autorespond_grp.command(name="enable")
async def ar_en2(i):
    if not await is_authorized(i): return await deny(i)
    await _exec("INSERT OR REPLACE INTO autorespond_config VALUES (?,1,?)", (i.guild.id, datetime.now(timezone.utc).isoformat()))
    await scan_then(i, black_embed("AutoRespond ENABLED"))

@autorespond_grp.command(name="disable")
async def ar_di2(i):
    if not await is_authorized(i): return await deny(i)
    await _exec("INSERT OR REPLACE INTO autorespond_config VALUES (?,0,?)", (i.guild.id, datetime.now(timezone.utc).isoformat()))
    await scan_then(i, black_embed("AutoRespond DISABLED"))

_ticket_sel = {}

class TicketControlView(discord.ui.View):
    def __init__(self): super().__init__(timeout=None)
    @discord.ui.button(label="Close", style=discord.ButtonStyle.danger, emoji="🔒", custom_id="t_close")
    async def c(self, i, b):
        t = await _fetchone("SELECT * FROM tickets WHERE channel_id=?", (i.channel.id,))
        if not (i.user.id == i.guild.owner_id or i.channel.permissions_for(i.user).manage_messages or (t and t["user_id"] == i.user.id)):
            return await i.response.send_message(embed=red_embed("Not allowed"), ephemeral=True)
        await i.response.send_message(embed=black_embed("Closing..."))
        await asyncio.sleep(2)
        try: await _exec("DELETE FROM tickets WHERE channel_id=?", (i.channel.id,))
        except Exception as _e: _swallow(_e)
        try: await i.channel.delete(reason="Ticket closed")
        except Exception as _e: _swallow(_e)
    @discord.ui.button(label="Ping Helper", style=discord.ButtonStyle.success, emoji="🔔", custom_id="t_ping")
    async def p(self, i, b): await i.response.send_message(f"{i.user.mention} pinged helpers")

class TicketQSel(discord.ui.Select):
    def __init__(self, sid, qs):
        super().__init__(placeholder="Select query...", options=[discord.SelectOption(label=q[:100], value=str(i)) for i, q in enumerate(qs[:25])], custom_id=f"tq_{sid}")
        self.sid, self.qs = sid, qs
    async def callback(self, i):
        _ticket_sel[i.user.id] = (self.sid, self.qs[int(self.values[0])], time.time())
        await i.response.send_message(embed=purple_embed(f"Query: {self.qs[int(self.values[0])]}\n\nClick Create Ticket"), ephemeral=True)

class TicketCreateBtn(discord.ui.Button):
    def __init__(self, sid): super().__init__(style=discord.ButtonStyle.success, label="Create Ticket", custom_id=f"tc_{sid}"); self.sid = sid
    async def callback(self, i):
        sel = _ticket_sel.get(i.user.id)
        if not sel or sel[0] != self.sid or (time.time() - sel[2]) > 600:
            _ticket_sel.pop(i.user.id, None)
            return await i.response.send_message(embed=red_embed("Select query first"), ephemeral=True)
        _, q = sel[0], sel[1]
        sys = await _fetchone("SELECT * FROM ticket_systems WHERE id=?", (self.sid,))
        if not sys: return
        for ch in i.guild.text_channels:
            t = await _fetchone("SELECT * FROM tickets WHERE channel_id=?", (ch.id,))
            if t and t["user_id"] == i.user.id: return await i.response.send_message(embed=red_embed(f"Open: {ch.mention}"), ephemeral=True)
        cat = i.guild.get_channel(int(sys["category_id"])) if sys.get("category_id") else None
        hr = i.guild.get_role(int(sys["helper_role"])) if sys.get("helper_role") else None
        ow = {i.guild.default_role: discord.PermissionOverwrite(view_channel=False),
              i.user: discord.PermissionOverwrite(view_channel=True, send_messages=True),
              i.guild.me: discord.PermissionOverwrite(view_channel=True, send_messages=True, manage_channels=True)}
        if hr: ow[hr] = discord.PermissionOverwrite(view_channel=True, send_messages=True)
        try: ch = await i.guild.create_text_channel(f"ticket-{i.user.name}"[:95], category=cat, overwrites=ow)
        except Exception as ex: return await i.response.send_message(embed=red_embed(f"Failed: {ex}"), ephemeral=True)
        await _exec("INSERT INTO tickets VALUES (?,?,?,?,?)", (ch.id, i.guild.id, i.user.id, q, datetime.now(timezone.utc).isoformat()))
        _ticket_sel.pop(i.user.id, None)
        await ch.send(f"Hello {i.user.mention}" + (f" {hr.mention}" if hr else ""))
        await ch.send(embed=purple_embed(f"{CROWN_EMOJI} **{q}**\n\n{TOPIC_EMOJI} USER: {i.user.mention}\n\n{get_emoji('red')} **Created** <t:{int(time.time())}:F>"), view=TicketControlView())
        await i.response.send_message(embed=black_embed(f"Ticket: {ch.mention}"), ephemeral=True)

class TicketPanelView(discord.ui.View):
    def __init__(self, sid, qs): super().__init__(timeout=None); self.add_item(TicketQSel(sid, qs)); self.add_item(TicketCreateBtn(sid))

@tree.command(name="addticket")
async def addticket(i, system_channel: discord.TextChannel, helper_role: discord.Role, category: discord.CategoryChannel,
                    question1: str, question2: str = None, question3: str = None):
    if not await is_authorized(i): return await deny(i)
    qs = [q for q in [question1, question2, question3] if q]
    sid = await _exec("INSERT INTO ticket_systems (guild_id, system_channel, helper_role, category_id, questions, created_at) VALUES (?,?,?,?,?,?)",
                      (i.guild.id, system_channel.id, helper_role.id, category.id, json.dumps(qs), datetime.now(timezone.utc).isoformat()))
    try:
        msg = await system_channel.send(embed=purple_embed(f"{CROWN_EMOJI} **HELP DESK**\n\nSelect query → Create ticket"), view=TicketPanelView(sid, qs))
        await _exec("UPDATE ticket_systems SET panel_message_id=? WHERE id=?", (msg.id, sid))
    except Exception as ex: return await i.response.send_message(embed=red_embed(f"{ex}"), ephemeral=True)
    await scan_then(i, black_embed("Ticket system created"))

class JTCNameModal(discord.ui.Modal, title="Rename VC"):
    n = discord.ui.TextInput(label="New name", max_length=90)
    def __init__(self, vc): super().__init__(); self.vc = vc
    async def on_submit(self, i):
        try: await self.vc.edit(name=str(self.n)); await i.response.send_message(embed=black_embed("Renamed"), ephemeral=True)
        except Exception as ex: await i.response.send_message(embed=red_embed(f"{ex}"), ephemeral=True)

class JTCLimitModal(discord.ui.Modal, title="Set Limit"):
    l = discord.ui.TextInput(label="0=unlimited", max_length=3)
    def __init__(self, vc): super().__init__(); self.vc = vc
    async def on_submit(self, i):
        try:
            n = max(0, min(99, int(str(self.l)))); await self.vc.edit(user_limit=n)
            await i.response.send_message(embed=black_embed(f"Limit: {n}"), ephemeral=True)
        except Exception as ex: await i.response.send_message(embed=red_embed(f"{ex}"), ephemeral=True)

class JTCPanelView(discord.ui.View):
    def __init__(self): super().__init__(timeout=None)
    async def _vc(self, i):
        if not i.user.voice or not i.user.voice.channel: return None, "Join your VC first"
        vc = i.user.voice.channel
        info = await _fetchone("SELECT * FROM jtc_channels WHERE vc_id=?", (vc.id,))
        if not info: return None, "Not a JTC"
        if info["owner_id"] != i.user.id and i.user.id != i.guild.owner_id: return None, "Not owner"
        return vc, None
    @discord.ui.button(emoji="✏️", label="Name", style=discord.ButtonStyle.secondary, custom_id="jtc_name")
    async def bn(self, i, b):
        vc, err = await self._vc(i)
        if not vc: return await i.response.send_message(embed=red_embed(err), ephemeral=True)
        await i.response.send_modal(JTCNameModal(vc))
    @discord.ui.button(emoji="👥", label="Limit", style=discord.ButtonStyle.secondary, custom_id="jtc_limit")
    async def bl(self, i, b):
        vc, err = await self._vc(i)
        if not vc: return await i.response.send_message(embed=red_embed(err), ephemeral=True)
        await i.response.send_modal(JTCLimitModal(vc))
    @discord.ui.button(emoji="🔒", label="Lock", style=discord.ButtonStyle.secondary, custom_id="jtc_lock")
    async def bk(self, i, b):
        vc, err = await self._vc(i)
        if not vc: return await i.response.send_message(embed=red_embed(err), ephemeral=True)
        await i.response.defer(ephemeral=True)
        info = await _fetchone("SELECT * FROM jtc_channels WHERE vc_id=?", (vc.id,))
        if info["locked"]:
            await vc.set_permissions(i.guild.default_role, connect=None)
            await _exec("UPDATE jtc_channels SET locked=0 WHERE vc_id=?", (vc.id,))
            await i.followup.send(embed=black_embed("Unlocked"), ephemeral=True)
        else:
            await vc.set_permissions(i.guild.default_role, connect=False)
            await _exec("UPDATE jtc_channels SET locked=1 WHERE vc_id=?", (vc.id,))
            await i.followup.send(embed=black_embed("Locked"), ephemeral=True)

@tree.command(name="addjtc")
async def addjtc(i, vc: discord.VoiceChannel, panel_channel: discord.TextChannel):
    if not await is_authorized(i): return await deny(i)
    r = await _fetchone("SELECT COUNT(*) as c FROM jtc_systems WHERE guild_id=?", (i.guild.id,))
    code = f"{(r['c'] if r else 0) + 1:03d}"
    sid = await _exec("INSERT INTO jtc_systems (guild_id, hub_vc, panel_channel, code, created_at) VALUES (?,?,?,?,?)",
                      (i.guild.id, vc.id, panel_channel.id, code, datetime.now(timezone.utc).isoformat()))
    msg = await panel_channel.send(embed=purple_embed(f"{CROWN_EMOJI} **JTC PANEL**\n\nHub: {vc.mention}"), view=JTCPanelView())
    await _exec("UPDATE jtc_systems SET panel_message_id=? WHERE id=?", (msg.id, sid))
    await scan_then(i, black_embed(f"JTC `{code}` created"))

def parse_dur(s):
    m = re.match(r"^(\d+)\s*(s|sec|m|min|h|hr|d|day)s?$", str(s).strip().lower())
    if not m: return None
    n, u = int(m.group(1)), m.group(2)[0]
    return n * {"s":1,"m":60,"h":3600,"d":86400}[u]

def gw_embed(prize, winners, participants, ends_at, duration_seconds):
    mins = max(1, duration_seconds // 60)
    return purple_embed(
        f"{GW_TITLE_EMOJI} **New Giveway**\n\n"
        f"{GW_PRICE_EMOJI} **PRICE** — {prize}\n"
        f"{GW_META_EMOJI} **WINNERS** — {winners}\n"
        f"{GW_META_EMOJI} **DURATION** — {mins} min\n\n"
        f"``` TOTAL PARTICIPATE - {participants} ```\n\n"
        f"**ENDS IN** — <t:{int(ends_at)}:R>"
    )

class GWJoinView(discord.ui.View):
    def __init__(self): super().__init__(timeout=None)
    @discord.ui.button(label="Participate", style=discord.ButtonStyle.success, emoji=GW_BTN_EMOJI, custom_id="gw_join")
    async def j(self, i, b):
        mid = i.message.id
        gw = await _fetchone("SELECT * FROM giveaways WHERE message_id=?", (mid,))
        if not gw or gw["ended"]: return await i.response.send_message(embed=red_embed("Ended"), ephemeral=True)
        entries = json.loads(gw["entries"] or "[]")
        if i.user.id in entries: entries.remove(i.user.id); msg = "Left"
        else: entries.append(i.user.id); msg = "Joined 🎉"
        await _exec("UPDATE giveaways SET entries=? WHERE message_id=?", (json.dumps(entries), mid))
        try:
            created_ts = datetime.fromisoformat(gw["created_at"]).timestamp()
        except Exception:
            created_ts = gw["ends_at"] - 60
        dur_sec = max(60, gw["ends_at"] - created_ts)
        try:
            await i.message.edit(embed=gw_embed(gw["prize"], gw["winners"], len(entries), gw["ends_at"], dur_sec))
        except Exception as _e: _swallow(_e)
        await i.response.send_message(embed=black_embed(msg), ephemeral=True)

async def end_gw(mid):
    gw = await _fetchone("SELECT * FROM giveaways WHERE message_id=?", (mid,))
    if not gw or gw["ended"]: return
    entries = json.loads(gw["entries"] or "[]"); forced = json.loads(gw["forced_winners"] or "[]")
    winners = [u for u in forced][:gw["winners"]]
    pool = [e for e in entries if e not in winners]; random.shuffle(pool)
    while len(winners) < gw["winners"] and pool: winners.append(pool.pop())
    await _exec("UPDATE giveaways SET ended=1 WHERE message_id=?", (mid,))
    ch = bot.get_channel(int(gw["channel_id"]))
    if not ch: return
    if not winners: return await ch.send(embed=red_embed(f"No entries. Prize: {gw['prize']}"))
    await ch.send(embed=purple_embed(f"🎉 **GIVEAWAY ENDED**\n\nPrize: **{gw['prize']}**\nWinners: " + " ".join(f"<@{w}>" for w in winners)))

@tree.command(name="creategiveway")
async def cgw(i, winners: int, channel: discord.TextChannel, price: str, ping: discord.Role, duration: str):
    if not await is_authorized(i): return await deny(i)
    secs = parse_dur(duration)
    if not secs: return await i.response.send_message(embed=red_embed("Bad duration"), ephemeral=True)
    if not 1 <= winners <= 50: return await i.response.send_message(embed=red_embed("Winners 1-50"), ephemeral=True)
    ends = time.time() + secs
    try: await channel.send(f"<@&{ping.id}>")
    except Exception as _e: _swallow(_e)
    msg = await channel.send(embed=gw_embed(price, winners, 0, ends, secs), view=GWJoinView())
    await _exec("INSERT INTO giveaways VALUES (?,?,?,?,?,?,?,?,?,?,0,?)",
                (msg.id, i.guild.id, channel.id, price, winners, ends, i.user.id, ping.id, "[]", "[]", datetime.now(timezone.utc).isoformat()))
    await scan_then(i, black_embed(f"Giveaway ID `{msg.id}`"))

@tree.command(name="addstickey")
async def addstickey(i, channel: discord.TextChannel, message: str):
    if not await is_authorized(i): return await deny(i)
    msg = await channel.send(message)
    await _exec("INSERT INTO stickey_messages (guild_id, channel_id, message_id, content, enabled, created_at) VALUES (?,?,?,?,1,?)",
                (i.guild.id, channel.id, msg.id, message, datetime.now(timezone.utc).isoformat()))
    await scan_then(i, black_embed(f"Stickey added in {channel.mention}"))

@stickey_grp.command(name="disable")
async def st_dis(i):
    if not await is_authorized(i): return await deny(i)
    await _exec("UPDATE stickey_messages SET enabled=0 WHERE guild_id=?", (i.guild.id,))
    await scan_then(i, black_embed("Stickey DISABLED"))

class SelfRoleSelect(discord.ui.Select):
    def __init__(self, entries, panel_id=0):
        super().__init__(placeholder="Select roles...", custom_id=f"selfrole:{panel_id}", min_values=1, max_values=min(len(entries), 25),
                         options=[discord.SelectOption(label=e["name"][:100], value=str(e["role_id"])) for e in entries[:25]])
    async def callback(self, i):
        add, rem = [], []
        for v in self.values:
            r = i.guild.get_role(int(v))
            if not r: continue
            if r in i.user.roles:
                try: await i.user.remove_roles(r); rem.append(r.name)
                except Exception as _e: _swallow(_e)
            else:
                try: await i.user.add_roles(r); add.append(r.name)
                except Exception as _e: _swallow(_e)
        parts = []
        if add: parts.append(f"+ {', '.join(add)}")
        if rem: parts.append(f"- {', '.join(rem)}")
        await i.response.send_message(embed=black_embed("\n".join(parts) or "No change"), ephemeral=True)

class SelfRolePanelView(discord.ui.View):
    def __init__(self, entries, panel_id=0): super().__init__(timeout=None); self.add_item(SelfRoleSelect(entries, panel_id))

@tree.command(name="addselfrole")
async def addselfrole(i, channel: discord.TextChannel, upper_message: str,
                      name1: str, role1: discord.Role, name2: str = None, role2: discord.Role = None,
                      name3: str = None, role3: discord.Role = None):
    if not await is_authorized(i): return await deny(i)
    entries = [{"name": n, "role_id": r.id} for n, r in [(name1,role1),(name2,role2),(name3,role3)] if n and r]
    if not entries: return await i.response.send_message(embed=red_embed("Need 1+ role"), ephemeral=True)
    pid = await _exec("INSERT INTO self_role_panels (guild_id, channel_id, panel_message_id, upper_message, roles, created_at) VALUES (?,?,?,?,?,?)",
                      (i.guild.id, channel.id, 0, upper_message, json.dumps(entries), datetime.now(timezone.utc).isoformat()))
    try:
        msg = await channel.send(embed=purple_embed(f"{CROWN_EMOJI} **SELF ROLE**\n\n{upper_message}"), view=SelfRolePanelView(entries, pid))
    except discord.HTTPException as ex:
        await _exec("DELETE FROM self_role_panels WHERE id=?", (pid,))
        return await i.response.send_message(embed=red_embed(f"Failed: {ex}"), ephemeral=True)
    await _exec("UPDATE self_role_panels SET panel_message_id=? WHERE id=?", (msg.id, pid))
    await scan_then(i, black_embed("Self role created"))

@counter_grp.command(name="setup")
async def cnt_setup(i):
    if not await is_authorized(i): return await deny(i)
    await i.response.defer(ephemeral=True); guild = i.guild
    try:
        try:
            async for _m in guild.fetch_members(limit=None): pass
        except Exception as _e: _swallow(_e)
        ow = {guild.default_role: discord.PermissionOverwrite(connect=False, view_channel=True)}
        cat = await guild.create_category("📊 SERVER STATS", overwrites=ow)
        await _exec("INSERT OR REPLACE INTO counter_config (guild_id, enabled, category_id, last_update, last_updated) VALUES (?,1,?,0,?)",
                    (guild.id, cat.id, datetime.now(timezone.utc).isoformat()))
        total = guild.member_count or len(guild.members)
        online = sum(1 for m in guild.members if m.status != discord.Status.offline)
        bots = sum(1 for m in guild.members if m.bot)
        defs = [("members","📊 Members: {count}"),("online","📈 Online: {count}"),("bots","🤖 Bots: {count}"),("voice","🎮 VC: {count}"),("boosters","👑 Boosts: {count}")]
        initial = {"members": total, "online": online, "bots": bots, "voice": 0, "boosters": guild.premium_subscription_count or 0}
        c = 0
        for t, fmt in defs:
            try:
                n = fmt.replace("{count}", f"{initial.get(t,0):,}")[:100]
                vc = await guild.create_voice_channel(n, category=cat, overwrites=ow)
                await _exec("INSERT INTO member_counters (guild_id, type, channel_id, format, enabled, created_at) VALUES (?,?,?,?,1,?)",
                            (guild.id, t, vc.id, fmt, datetime.now(timezone.utc).isoformat())); c += 1
            except Exception as _e: _swallow(_e)
        await i.followup.send(embed=black_embed(f"Created {c} counters"), ephemeral=True)
    except Exception as ex:
        await i.followup.send(embed=red_embed(f"Failed: {ex}"), ephemeral=True)

@counter_grp.command(name="refresh")
async def cnt_rf(i):
    if not await is_authorized(i): return await deny(i)
    await i.response.defer(ephemeral=True)
    await _exec("UPDATE counter_config SET last_update=0 WHERE guild_id=?", (i.guild.id,))
    await i.followup.send(embed=black_embed("Refresh queued"), ephemeral=True)

@invites_grp.command(name="enable")
async def inv_en(i):
    if not await is_authorized(i): return await deny(i)
    if not i.guild.me.guild_permissions.manage_guild:
        return await i.response.send_message(
            embed=red_embed("❌ Bot ko **Manage Server** permission chahiye invite tracking ke liye!\nGrant karke retry karo."),
            ephemeral=True)
    await _exec("INSERT OR REPLACE INTO invite_config (guild_id, enabled, last_updated) VALUES (?,1,?)",
                (i.guild.id, datetime.now(timezone.utc).isoformat()))
    try:
        for inv in await i.guild.invites():
            await _exec("INSERT OR REPLACE INTO invites VALUES (?,?,?,?,?)",
                        (inv.code, i.guild.id, inv.inviter.id if inv.inviter else 0, inv.uses, datetime.now(timezone.utc).isoformat()))
    except Exception as _e: _swallow(_e)
    await scan_then(i, black_embed("Invites ENABLED"))

@invites_grp.command(name="disable")
async def inv_dis(i):
    if not await is_authorized(i): return await deny(i)
    await _exec("UPDATE invite_config SET enabled=0 WHERE guild_id=?", (i.guild.id,))
    await scan_then(i, black_embed("Invites DISABLED"))

@invites_grp.command(name="setchannel")
async def inv_setch(i, channel: Optional[discord.TextChannel] = None):
    if not await is_authorized(i): return await deny(i)
    if not await _fetchone("SELECT guild_id FROM invite_config WHERE guild_id=?", (i.guild.id,)):
        await _exec("INSERT INTO invite_config (guild_id, last_updated) VALUES (?,?)",
                    (i.guild.id, datetime.now(timezone.utc).isoformat()))
    if channel is None:
        await _exec("UPDATE invite_config SET channel=NULL, announce_enabled=0 WHERE guild_id=?", (i.guild.id,))
        return await scan_then(i, black_embed("Invite announcements DISABLED"))
    await _exec("UPDATE invite_config SET channel=?, announce_enabled=1 WHERE guild_id=?", (channel.id, i.guild.id))
    await scan_then(i, black_embed(f"Invite announcements → {channel.mention}"))

@invites_grp.command(name="leaderboard")
async def inv_lb(i):
    rows = await _fetchall("SELECT inviter_id, COUNT(*) as c FROM invite_joins WHERE guild_id=? GROUP BY inviter_id ORDER BY c DESC LIMIT 10", (i.guild.id,))
    if not rows: return await i.response.send_message(embed=red_embed("No data"))
    medals = ["🥇","🥈","🥉"]
    lines = [f"{medals[idx] if idx < 3 else f'{idx+1}️⃣'} <@{r['inviter_id']}> — **{r['c']}**" for idx, r in enumerate(rows)]
    await i.response.send_message(embed=purple_embed(f"{build_header()}\n\n" + "\n".join(lines)))

@invites_grp.command(name="myinvites")
async def inv_me(i, member: discord.Member = None):
    target = member or i.user
    total_rows = await _fetchall("SELECT COUNT(*) as c FROM invite_joins WHERE guild_id=? AND inviter_id=?", (i.guild.id, target.id))
    active_rows = await _fetchall("SELECT COUNT(*) as c FROM invite_joins WHERE guild_id=? AND inviter_id=? AND left_at IS NULL", (i.guild.id, target.id))
    total = total_rows[0]["c"] if total_rows else 0
    active = active_rows[0]["c"] if active_rows else 0
    await i.response.send_message(embed=purple_embed(
        f"{build_header()}\n\n{get_emoji('blue')} **{target.mention}**\n\n"
        f"{get_emoji('bullet')} Total: **{total}**\n"
        f"{get_emoji('bullet')} Active: **{active}**\n"
        f"{get_emoji('bullet')} Left: **{total - active}**"))

@tree.command(name="addinvite", description="Manually add invite count to a user (owner only)")
@app_commands.describe(member="User to add invites to", amount="Number of invites to add")
async def addinvite_cmd(i, member: discord.Member, amount: app_commands.Range[int, 1, 10000]):
    if not await is_authorized(i): return await deny(i)
    await i.response.defer(ephemeral=True)
    now_iso = datetime.now(timezone.utc).isoformat()
    for _ in range(amount):
        await _exec(
            "INSERT INTO invite_joins (guild_id, invitee_id, inviter_id, invite_code, joined_at, is_fake) VALUES (?,?,?,?,?,1)",
            (i.guild.id, 0, member.id, "manual", now_iso))
    rows = await _fetchall(
        "SELECT COUNT(*) as c FROM invite_joins WHERE guild_id=? AND inviter_id=?",
        (i.guild.id, member.id))
    total = rows[0]["c"] if rows else 0
    await i.followup.send(embed=black_embed(
        f"✅ Added **{amount}** invite(s) to {member.mention}\n"
        f"Total now: **{total}**"), ephemeral=True)

@tree.command(name="resetallinvite", description="Reset ALL invite data in this server (owner only)")
async def resetallinvite_cmd(i):
    if not await is_authorized(i): return await deny(i)
    await i.response.defer(ephemeral=True)
    await _exec("DELETE FROM invite_joins WHERE guild_id=?", (i.guild.id,))
    await _exec("DELETE FROM invites WHERE guild_id=?", (i.guild.id,))
    re_cached = 0
    try:
        for inv in await i.guild.invites():
            await _exec("INSERT OR REPLACE INTO invites VALUES (?,?,?,?,?)",
                        (inv.code, i.guild.id, inv.inviter.id if inv.inviter else 0,
                         inv.uses, datetime.now(timezone.utc).isoformat()))
            re_cached += 1
    except Exception as _e: _swallow(_e)
    await i.followup.send(embed=black_embed(
        f"✅ **All invite data reset**\n\n"
        f"{get_emoji('bullet')} Deleted: all joins + invites\n"
        f"{get_emoji('bullet')} Re-cached: `{re_cached}` live invites\n"
        f"{get_emoji('bullet')} Leaderboard ab fresh start se shuru hoga"), ephemeral=True)

@emoji_grp.command(name="add")
async def em_add(i, name: str, url: str = None, image: discord.Attachment = None):
    if not await is_authorized(i): return await deny(i)
    src = image.url if image else url
    if not src: return await i.response.send_message(embed=red_embed("URL or attachment"), ephemeral=True)
    try:
        async with aiohttp.ClientSession() as s:
            async with s.get(src) as r: data = await r.read()
        e = await i.guild.create_custom_emoji(name=name[:32], image=data)
        await scan_then(i, black_embed(f"Added {e}"))
    except Exception as ex: await i.response.send_message(embed=red_embed(f"{ex}"), ephemeral=True)

@emoji_grp.command(name="remove")
async def em_rm(i, name: str):
    if not await is_authorized(i): return await deny(i)
    e = discord.utils.get(i.guild.emojis, name=name)
    if not e: return await i.response.send_message(embed=red_embed("Not found"), ephemeral=True)
    await e.delete(); await scan_then(i, black_embed(f"Removed `{name}`"))

@emoji_grp.command(name="list")
async def em_ls(i):
    if not await is_authorized(i): return await deny(i)
    if not i.guild.emojis: return await i.response.send_message(embed=red_embed("No emojis"))
    lines = [f"{get_emoji('bullet')} `:{e.name}:` → `<{'a' if e.animated else ''}:{e.name}:{e.id}>`" for e in i.guild.emojis[:50]]
    await i.response.send_message(embed=purple_embed(f"{build_header()}\n\n" + "\n".join(lines)))

async def sync_anim(gid):
    g = bot.get_guild(gid)
    if not g: return (0, 0)
    existing = await _fetchall("SELECT * FROM animated_emoji_map WHERE guild_id=?", (gid,))
    ex_ids = {r["emoji_id"]: r for r in existing}; cur_ids = {e.id for e in g.emojis if e.animated}
    removed = 0
    for r in existing:
        if r["emoji_id"] not in cur_ids:
            await _exec("DELETE FROM animated_emoji_map WHERE guild_id=? AND code=?", (gid, r["code"])); removed += 1
    used = set()
    for r in existing:
        if r["emoji_id"] in cur_ids and r["code"].startswith("e") and r["code"][1:].isdigit(): used.add(int(r["code"][1:]))
    added, n = 0, 1
    for e in g.emojis:
        if not e.animated or (e.id in ex_ids and e.id in cur_ids): continue
        while n in used: n += 1
        await _exec("INSERT OR REPLACE INTO animated_emoji_map VALUES (?,?,?,?,1)", (gid, f"e{n}", e.id, e.name))
        used.add(n); added += 1; n += 1
    return (added, removed)

@freeanim_grp.command(name="enable")
async def fa_en(i):
    if not await is_authorized(i): return await deny(i)
    await i.response.defer(); a, r = await sync_anim(i.guild.id)
    await _exec("INSERT OR REPLACE INTO free_animated_config VALUES (?,1,?)", (i.guild.id, datetime.now(timezone.utc).isoformat()))
    await i.followup.send(embed=black_embed(f"Free Animated ENABLED\n+{a} -{r}"))

@freeanim_grp.command(name="disable")
async def fa_dis(i):
    if not await is_authorized(i): return await deny(i)
    await _exec("INSERT OR REPLACE INTO free_animated_config VALUES (?,0,?)", (i.guild.id, datetime.now(timezone.utc).isoformat()))
    await scan_then(i, black_embed("Free Animated DISABLED"))

@animated_grp.command(name="list")
async def an_ls(i):
    if not await is_authorized(i): return await deny(i)
    await i.response.defer(); await sync_anim(i.guild.id)
    rows = await _fetchall("SELECT * FROM animated_emoji_map WHERE guild_id=?", (i.guild.id,))
    if not rows: return await i.followup.send(embed=red_embed("No animated emojis"))
    rows.sort(key=lambda r: int(r["code"][1:]) if r["code"][1:].isdigit() else 9999)
    CHUNK = 7
    total = (len(rows) + CHUNK - 1) // CHUNK
    pages = []
    for idx in range(total):
        chunk = rows[idx*CHUNK:(idx+1)*CHUNK]
        lines = [f"{get_emoji('bullet')} <a:{r['emoji_name']}:{r['emoji_id']}> → `:{r['code']}:`" for r in chunk]
        pages.append(purple_embed(
            f"{build_header()}\n\n{get_emoji('setting')} **Animated Codes** — Page {idx+1}/{total}\n\n"
            + "\n".join(lines)))
    v = Pager(pages, i.user.id)
    await i.followup.send(embed=pages[0], view=v)

@animated_grp.command(name="use")
async def an_use(i, role: discord.Role):
    if not await is_authorized(i): return await deny(i)
    await _exec("INSERT OR REPLACE INTO animated_role_access VALUES (?,?)", (i.guild.id, role.id))
    await scan_then(i, black_embed(f"{role.mention} can use animated codes"))

@tree.command(name="humanrole")
async def humanrole(i, role: discord.Role = None):
    if not await is_authorized(i): return await deny(i)
    if role and (role >= i.guild.me.top_role or role.is_default() or role.managed):
        return await i.response.send_message(embed=red_embed("Invalid role"), ephemeral=True)
    if not await _fetchone("SELECT guild_id FROM guild_config WHERE guild_id=?", (i.guild.id,)):
        await _exec("INSERT INTO guild_config (guild_id, last_updated) VALUES (?,?)", (i.guild.id, datetime.now(timezone.utc).isoformat()))
    await _exec("UPDATE guild_config SET human_role=? WHERE guild_id=?", (role.id if role else None, i.guild.id))
    await scan_then(i, black_embed(f"Human role: {role.mention if role else 'disabled'}"))

SETUP_STEPS = [
    ("Step 1 - Bot Preparation", [
        "Developer Portal > Bot > Server Members Intent ON + Message Content Intent ON.",
        "Give bot Administrator (or Manage Roles, Channels, Server, Kick, Ban, View Audit Log).",
        "Drag bot's role above all roles it must punish.",
        "Keep DMs open for owner alerts."]),
    ("Step 2 - Basics", [
        "`/config quarantine` - create Quarantine role.",
        "`/config log #channel` - punishment log channel.",
        "`/config alert enabled:True` - DM alerts on.",
        "Or press ⚡ Auto Setup to do all automatically."]),
    ("Step 3 - Extra Owners", [
        "`/config addowner @user` - fully trusted, no rules apply.",
        "Add only people you trust 100%."]),
    ("Step 4 - Whitelist", [
        "`/antinuke whitelist add @user` > select modules.",
        "Whitelisted user works only in selected modules.",
        "`/antinuke whitelist check @user` to verify.",
        "⚠️ Whitelist staff & bots BEFORE enabling Anti-Nuke."]),
    ("Step 5 - Rule Maker", [
        "`/rulemaker panel target:Whitelist users` (then Bots).",
        "Select actions > fill amount, timeframe, 24h limit.",
        "**Cross Module** = total limit. Crossing = punishment.",
        "`/rulebreak punishment` - what happens on break."]),
    ("Step 6 - Anti-Nuke", [
        "`/antinuke set punishment` - global.",
        "`/antinuke set threshold actions:1 seconds:10`.",
        "`/antinuke enable` - start."]),
    ("Step 7 - Honeypot", [
        "`/antinuke honeypot setup` > Create (hidden traps).",
        "Anyone writing = instant ban.",
        "`/antinuke honeypot whitelist @user` to allow specific users."]),
    ("Step 8 - Anti-Raid", [
        "`/antiraid enable`.",
        "`/antiraid threshold joins:10 seconds:5 min_age:7`."]),
    ("Step 9 - Auto-Mod", [
        "`/automod enable` then individual modules.",
        "`/automod panel` to check status.",
        "`/automod badword add word1,word2`."]),
    ("Step 10 - Warn", [
        "`/warn enable`.",
        "`/warn permission @role` - who may warn.",
        "`/warn system warn1:None warn2:Timeout warn3:Kick`."]),
    ("Step 11 - Night Schedule", [
        "`/night schedule set on_time:23:00 off_time:07:00` (IST).",
        "`/night schedule enable` - auto on/off daily.",
        "Strips all dangerous perms at night, restores in morning.",
        "Message + VC perms never touched.",
        "Night mode only strips perms - it never quarantines anyone."]),
    ("Step 12 - Panic", [
        "`/panic enable` - lockdown + night + invite delete + join kick.",
        "`/panic disable` - restore."]),
    ("Step 13 - Verification (SuperX x NCC)", [
        "`/setup verification` - new members get Unverified, see only #verify-here.",
        "They join the verification server > auto verified + thank-you DM.",
        "`role:` = role given after verifying (default: /humanrole).",
        "`/setup verification action:Disable` - turn off, everyone released."]),
]

def setup_pages(g):
    cfg = C(g)
    first = "\n".join(f"{get_emoji('bullet')} {t}" for t, _ in SETUP_STEPS)
    pages = [big(f"{get_emoji('gun')} **SuperX Setup Guide**\n\nFollow steps in order. Press ▶ to continue.\n\n{first}")]
    for title, lines in SETUP_STEPS:
        pages.append(big(f"{get_emoji('blue')} **{title}**\n\n" + "\n".join(f"{get_emoji('bullet')} {x}" for x in lines)))
    chk = [("Quarantine role", bool(g.get_role(cfg["q_role"] or 0))), ("Log channel", bool(g.get_channel(cfg["log"] or 0))),
           ("Owner alerts", cfg["alert"]), ("Whitelist", bool(cfg["wl"])), ("Rule Maker", cfg["rm"]["on"]),
           ("Anti-Nuke", cfg["an"]["on"]), ("Honeypot", bool(cfg["hp"]["chs"])),
           ("Anti-Raid", cfg["ar"]["on"]), ("Auto-Mod", cfg["am"]["on"]), ("Warn", cfg["warn"]["on"])]
    body = "\n".join(f"{'✅' if ok else '❌'} {n}" for n, ok in chk)
    pages.append(big(f"{get_emoji('gun')} **Final Check**\n\n{body}\n\nOpen `/masterpanel` anytime."))
    return pages

class SetupView(Pager):
    def __init__(self, g):
        super().__init__(setup_pages(g), g.owner_id); self.g = g
    @discord.ui.button(label="⚡ Auto Setup", style=discord.ButtonStyle.success, row=1)
    async def auto(self, i, b):
        await i.response.defer(ephemeral=True)
        g = self.g; cfg = C(g); done = []
        q = await ensure_quarantine(g, cfg, overwrites=False)
        if q:
            await q_overwrites(g, q); done.append(f"{get_emoji('bullet')} Quarantine {q.mention}")
        if not g.get_channel(cfg["log"] or 0):
            try:
                ow = {g.default_role: discord.PermissionOverwrite(view_channel=False),
                      g.me: discord.PermissionOverwrite(view_channel=True, send_messages=True)}
                ch = await g.create_text_channel("superx-logs", overwrites=ow, reason="SuperX log")
                cfg["log"] = ch.id; done.append(f"{get_emoji('bullet')} Log {ch.mention}")
            except Exception as _e: _swallow(_e)
        cfg["alert"] = True; S(g)
        done.append(f"{get_emoji('bullet')} Owner alerts ON")
        self.pages = setup_pages(g); self._sync()
        try: await i.message.edit(embed=self.pages[self.idx], view=self)
        except Exception as _e: _swallow(_e)
        await i.followup.send(embed=big(f"{get_emoji('tick')} **Auto Setup done**\n\n" + "\n".join(done) +
                                        f"\n\nNext: whitelist staff, then `/antinuke enable`."), ephemeral=True)

def master_pages(g):
    cfg = C(g); an, ar, am, w, rm = cfg["an"], cfg["ar"], cfg["am"], cfg["warn"], cfg["rm"]
    q = g.get_role(cfg["q_role"] or 0); lg = g.get_channel(cfg["log"] or 0)
    sub = " ".join(f"{n} {st_icon(am[k]['on'])}" for k, n in (("link","Link"),("spam","Spam"),("mention","Mention"),("caps","Caps"),("bad","Badword")))
    raid = " 🚨 **ACTIVE**" if ar["active"] else ""
    sch = cfg["night"]["schedule"]
    sch_txt = f" • Schedule `{sch['on_h']:02d}:{sch['on_m']:02d}→{sch['off_h']:02d}:{sch['off_m']:02d}` {'ON' if sch['enabled'] else 'OFF'}" if sch['enabled'] else ""
    overview = big("\n".join([
        f"{get_emoji('gun')} **MASTER PANEL**", "",
        f"{get_emoji('setting')} **Security**",
        f"{get_emoji('bullet')} Anti-Nuke {st_icon(an['on'])} - `{an['punish']}` `{an['thr'][0]} in {an['thr'][1]}s`",
        f"{get_emoji('bullet')} Rule Maker {st_icon(rm['on'])} - break = `{rm['punish']}`",
        f"{get_emoji('bullet')} Honeypot {st_icon(cfg['hp']['on'])} - `{len(cfg['hp']['chs'])}` channels",
        f"{get_emoji('bullet')} Anti-Raid {st_icon(ar['on'])} - `{ar['thr'][0]} / {ar['thr'][1]}s`{raid}", "",
        f"{get_emoji('setting')} **Mods**",
        f"{get_emoji('bullet')} Night {st_icon(cfg['night']['on'])}{sch_txt} • Lockdown {st_icon(cfg['lock']['on'])} • Panic {st_icon(cfg['panic']['on'])}",
        f"{get_emoji('bullet')} Auto-Mod {st_icon(am['on'])} - {sub}",
        f"{get_emoji('bullet')} Warn {st_icon(w['on'])}", "",
        f"{get_emoji('setting')} **Setup**",
        f"{get_emoji('bullet')} Quarantine - {q.mention if q else '❌ `/config quarantine`'}",
        f"{get_emoji('bullet')} Log - {lg.mention if lg else '❌ `/config log`'}",
        f"{get_emoji('bullet')} Owner alerts {st_icon(cfg['alert'])}",
        f"{get_emoji('bullet')} Whitelist `{len(cfg['wl'])}` • Extra owners `{len(cfg['owners'])}`", "",
        f"New here? Run `/setup guide`."]))
    raid_page = big(f"{get_emoji('gun')} **Anti-Raid** {st_icon(ar['on'])}{raid}\n\n"
                    f"{get_emoji('bullet')} Join limit `{ar['thr'][0]} / {ar['thr'][1]}s`\n"
                    f"{get_emoji('bullet')} Min age `{ar['age']}d`\n\n"
                    f"Commands: `/antiraid enable|disable|threshold`")
    mods_page = big(f"{get_emoji('setting')} **Mods**\n\n"
                    f"{get_emoji('bullet')} Night {st_icon(cfg['night']['on'])}{sch_txt}\n"
                    f"{get_emoji('bullet')} Lockdown {st_icon(cfg['lock']['on'])}\n"
                    f"{get_emoji('bullet')} Panic {st_icon(cfg['panic']['on'])}\n\n"
                    f"`/night mode enable|disable` • `/night schedule set|enable|disable|status`\n"
                    f"`/lockdown enable|disable` • `/panic enable|disable`")
    pu = ", ".join(f"<@{u}>" for u in w["perm"]["users"][:10]) or "none"
    pr = ", ".join(f"<@&{r}>" for r in w["perm"]["roles"][:10]) or "none"
    steps = " → ".join(f"{n}: `{w['sys'][n]}`" for n in ("1","2","3"))
    warn_page = big(f"{get_emoji('setting')} **Warn** {st_icon(w['on'])}\n\n"
                    f"{get_emoji('bullet')} Steps {steps}\n"
                    f"{get_emoji('bullet')} Users: {pu}\n"
                    f"{get_emoji('bullet')} Roles: {pr}\n\n"
                    f"`/warn enable|disable|system|permission|user`")
    own = ", ".join(f"<@{u}>" for u in cfg["owners"][:15]) or "none"
    perm = ", ".join(f"<@{u}>" for u in sorted(PERMANENT_TRUSTED)[:15]) or "none"
    cfg_page = big(f"{get_emoji('setting')} **Config**\n\n"
                   f"{get_emoji('bullet')} Owner: <@{g.owner_id}>\n"
                   f"{get_emoji('bullet')} Extra owners: {own}\n"
                   f"{get_emoji('bullet')} Permanent trusted: {perm}\n"
                   f"{get_emoji('bullet')} Quarantine: {q.mention if q else 'not set'}\n"
                   f"{get_emoji('bullet')} Log: {lg.mention if lg else 'not set'}\n"
                   f"{get_emoji('bullet')} Alerts {st_icon(cfg['alert'])}\n\n"
                   f"`/config addowner|removeowner|quarantine|log|alert`")
    guards = ["Administrator given = giver + receiver banned",
              "Dangerous perms only owner/extra-owner trusted freely",
              "Dangerous perms to @everyone = perm removed + giver banned",
              "New bot added = bot + adder punished",
              "Cross Module rule = total action limit",
              "Honeypot touch = instant ban",
              "Owner DM alert on every punishment",
              "Night schedule = auto lock/unlock daily",
              "Panic mode = one-command lock"]
    guard_page = big(f"{get_emoji('gun')} **Built-in Guards** (Anti-Nuke {st_icon(an['on'])})\n\n" + "\n".join(f"{get_emoji('bullet')} {x}" for x in guards))
    return {"Overview": [overview], "Anti-Nuke": [an_pages_master(cfg, g)], "Rule Maker": [rules_embed(cfg, "user"), rules_embed(cfg, "bot")],
            "Anti-Raid": [raid_page], "Mods": [mods_page], "Auto-Mod": am_pages(cfg), "Warn": [warn_page],
            "Config": [cfg_page], "Guards": [guard_page]}

class MasterView(discord.ui.View):
    def __init__(self, g):
        super().__init__(timeout=600); self.g = g; self.pages = master_pages(g)
        self.cat, self.idx = "Overview", 0
        self.sel = discord.ui.Select(placeholder="Select category", row=0, options=[discord.SelectOption(label=c) for c in self.pages])
        self.sel.callback = self.pick; self.add_item(self.sel); self._sync()
    def _sync(self):
        n = len(self.pages[self.cat])
        self.prv.disabled = self.idx == 0; self.nxt.disabled = self.idx >= n - 1
        self.cnt.label = f"{self.idx + 1}/{n}"
    async def interaction_check(self, i):
        if i.user.id == self.g.owner_id or i.user.id in PERMANENT_TRUSTED: return True
        await i.response.send_message(embed=small("Owner only"), ephemeral=True); return False
    async def pick(self, i):
        self.cat, self.idx = self.sel.values[0], 0; self._sync()
        await i.response.edit_message(embed=self.pages[self.cat][self.idx], view=self)
    @discord.ui.button(label="◀", style=discord.ButtonStyle.secondary, row=1)
    async def prv(self, i, b): self.idx -= 1; self._sync(); await i.response.edit_message(embed=self.pages[self.cat][self.idx], view=self)
    @discord.ui.button(label="1/1", style=discord.ButtonStyle.secondary, disabled=True, row=1)
    async def cnt(self, i, b): pass
    @discord.ui.button(label="▶", style=discord.ButtonStyle.secondary, row=1)
    async def nxt(self, i, b): self.idx += 1; self._sync(); await i.response.edit_message(embed=self.pages[self.cat][self.idx], view=self)
    @discord.ui.button(label="🔄 Refresh", style=discord.ButtonStyle.success, row=1)
    async def refresh(self, i, b):
        self.pages = master_pages(self.g); self.idx = min(self.idx, len(self.pages[self.cat]) - 1); self._sync()
        await i.response.edit_message(embed=self.pages[self.cat][self.idx], view=self)

setup_grp = app_commands.Group(name="setup", description="SuperX setup", guild_only=True)

@setup_grp.command(name="guide", description="Step-by-step setup guide")
async def setup_cmd(i):
    if i.user.id != i.guild.owner_id and i.user.id not in PERMANENT_TRUSTED: return await deny(i)
    v = SetupView(i.guild)
    await i.response.send_message(embed=v.pages[0], view=v)

@tree.command(name="masterpanel", description="Master Panel")
async def master_cmd(i):
    if i.user.id != i.guild.owner_id and i.user.id not in PERMANENT_TRUSTED: return await deny(i)
    v = MasterView(i.guild)
    await i.response.send_message(embed=v.pages[v.cat][v.idx], view=v)

# ═════════════════════════ HELPDESK ═════════════════════════
HD_TITLE = "<a:1000777875:1571125186437320704>"
HD_SECTION = "<a:1000777876:1571125178132602910>"
HD_CMD = "<:1000747612:1557759039281299458>"
HD_PER_PAGE = 5

HD_MODULES = {
    "antinuke": {"name": "AntiNuke", "title": "AntiNuke", "desc": "Nuke protection, whitelist, honeypot", "cmds": [
        ("/antinuke enable", "Turn Anti-Nuke ON"),
        ("/antinuke disable", "Turn Anti-Nuke OFF"),
        ("/antinuke panel", "View Anti-Nuke status panel"),
        ("/antinuke set punishment", "Set global punishment"),
        ("/antinuke set threshold", "Set global action limit"),
        ("/antinuke set module-punishment", "Set punishment per module"),
        ("/antinuke set module-threshold", "Set limit per module"),
        ("/antinuke whitelist add @user", "Whitelist a user with modules"),
        ("/antinuke whitelist remove @user", "Remove user from whitelist"),
        ("/antinuke whitelist list", "Show whitelisted users"),
        ("/antinuke whitelist check @user", "Check a user's whitelist"),
        ("/antinuke honeypot setup", "Auto-create honeypot channels"),
        ("/antinuke honeypot set #channel", "Mark a channel as honeypot"),
        ("/antinuke honeypot remove #channel", "Remove a honeypot channel"),
        ("/antinuke honeypot list", "List honeypot channels"),
        ("/antinuke honeypot enable", "Enable honeypot"),
        ("/antinuke honeypot disable", "Disable honeypot"),
        ("/antinuke honeypot whitelist @user", "Allow a user in honeypots"),
        ("/antinuke honeypot wl-remove @user", "Remove honeypot access"),
        ("/antinuke honeypot wl-list", "List honeypot whitelist")]},
    "rulemaker": {"name": "Rule Maker", "title": "Rule Maker", "desc": "Per-user / per-bot action limits", "cmds": [
        ("/rulemaker panel target:user|bot", "Set action limits using a modal"),
        ("/rulemaker check @user", "View rules for a member"),
        ("/rulebreak punishment", "Set rule-break punishment"),
        ("/antibypass enable", "Enable Antibypass"),
        ("/antibypass disable", "Disable Antibypass")]},
    "warn": {"name": "Warn System", "title": "Warn", "desc": "Warnings with auto escalation", "cmds": [
        ("/warn enable", "Enable the warn system"),
        ("/warn disable", "Disable the warn system"),
        ("/warn permission @role", "Choose who can warn"),
        ("/warn system", "Set punishment for warn 1 / 2 / 3"),
        ("/warn user @member", "Warn a member"),
        ("/warn list @member", "View a member's warnings"),
        ("/warn clear @member", "Clear a member's warnings")]},
    "automod": {"name": "Auto Mod", "title": "Auto Mod", "desc": "Links, spam, mentions, caps, bad words", "cmds": [
        ("/automod enable | disable", "Turn Auto-Mod ON or OFF"),
        ("/automod panel", "View Auto-Mod status panel"),
        ("/automod antilink enable | disable", "Block links"),
        ("/automod antilink punishment", "Punishment for links"),
        ("/automod antispam enable | disable", "Block spam"),
        ("/automod antispam punishment", "Punishment for spam"),
        ("/automod antispam threshold", "Messages allowed in X seconds"),
        ("/automod mention enable | disable", "Block mass mentions"),
        ("/automod mention punishment", "Punishment for mass mentions"),
        ("/automod mention threshold", "Mentions allowed in X seconds"),
        ("/automod caps enable | disable", "Block excessive caps"),
        ("/automod caps punishment", "Punishment for caps"),
        ("/automod caps threshold", "Caps percent and min length"),
        ("/automod badword enable | disable", "Bad word filter"),
        ("/automod badword punishment", "Punishment for bad words"),
        ("/automod badword add", "Add bad words"),
        ("/automod badword remove", "Remove bad words"),
        ("/automod badword list", "List bad words")]},
    "antiraid": {"name": "Anti Raid", "title": "Anti Raid", "desc": "Raid, Night mode, Lockdown, Panic", "cmds": [
        ("/antiraid enable", "Enable Anti-Raid"),
        ("/antiraid disable", "Disable Anti-Raid"),
        ("/antiraid threshold", "Set join threshold and min account age"),
        ("/night mode enable", "Night ON, strips dangerous perms"),
        ("/night mode disable", "Night OFF, restores perms"),
        ("/night schedule set", "Set daily ON / OFF time (IST)"),
        ("/night schedule enable", "Enable the auto schedule"),
        ("/night schedule disable", "Disable the auto schedule"),
        ("/night schedule status", "Check schedule status"),
        ("/lockdown enable", "Lock the server channels"),
        ("/lockdown disable", "Unlock the server channels"),
        ("/panic enable", "Full emergency lock"),
        ("/panic disable", "Disable panic mode")]},
    "logging": {"name": "Logging", "title": "Logging", "desc": "Channel, role, member, VC, message logs", "cmds": [
        ("/logging panel", "Open the logging panel"),
        ("/logging enable", "Enable logging"),
        ("/logging disable", "Disable logging")]},
    "welcome": {"name": "Welcome", "title": "Welcome", "desc": "Welcome, leave and DM greetings", "cmds": [
        ("/setwelcome", "Set the welcome message"),
        ("/setleave", "Set the leave message"),
        ("/deletewelcome", "Delete the welcome setup"),
        ("/deleteleave", "Delete the leave setup")]},
    "stickey": {"name": "Stickey", "title": "Stickey", "desc": "Messages that stay at the bottom", "cmds": [
        ("/addstickey", "Add a stickey message"),
        ("/stickey disable", "Disable all stickey messages")]},
    "jtc": {"name": "Join To Create", "title": "Join To Create", "desc": "Temporary voice channels", "cmds": [
        ("/addjtc", "Add a Join To Create hub")]},
    "humanrole": {"name": "Human Role", "title": "Human Role", "desc": "Auto role for new members", "cmds": [
        ("/humanrole @role", "Set the auto role given on join")]},
    "invites": {"name": "Invite Tracker", "title": "Invite Tracker", "desc": "Track invites and announce joins", "cmds": [
        ("/invites enable", "Enable invite tracking"),
        ("/invites disable", "Disable invite tracking"),
        ("/invites setchannel #channel", "Set invite announce channel"),
        ("/invites leaderboard", "Top inviters"),
        ("/invites myinvites", "Your invite stats"),
        ("/addinvite @user 50", "Add invites to a user (owner)"),
        ("/resetallinvite", "Wipe all invite data (owner)"),
        ("©myinvite", "Show your invite count (anyone)"),
        ("©myinvite @user", "Show another user's invites (anyone)")]},
    "ticket": {"name": "Ticket System", "title": "Ticket", "desc": "Support tickets with questions", "cmds": [
        ("/addticket", "Create a ticket system")]},
    "giveaway": {"name": "Giveway", "title": "Giveway", "desc": "Host giveaways, force win", "cmds": [
        ("/creategiveway", "Create a giveaway"),
        ("©hackwin @user #msgid", "Force a user to win (owner only)"),
        ("©hackwin", "List active giveaways (owner only)")]},
    "selfrole": {"name": "Self Role", "title": "Self Role", "desc": "Role picker panel", "cmds": [
        ("/addselfrole", "Create a self-role panel")]},
    "freeanimated": {"name": "Free Animated", "title": "Free Animated", "desc": "Free animated emoji codes", "cmds": [
        ("/freeanimated enable", "Enable Free Animated"),
        ("/freeanimated disable", "Disable Free Animated"),
        ("/animated list", "List animated codes (7 per page)"),
        ("/animated use @role", "Give a role access to codes")]},
    "counter": {"name": "Counter", "title": "Counter", "desc": "Member count voice channels", "cmds": [
        ("/counter setup", "Auto-create counter channels"),
        ("/counter refresh", "Force refresh the counters")]},
    "autorespond": {"name": "Auto Responder", "title": "Auto Responder", "desc": "Automatic replies to keywords", "cmds": [
        ("/autorespond add", "Add an auto response"),
        ("/autorespond enable", "Enable auto responder"),
        ("/autorespond disable", "Disable auto responder")]},
    "emoji": {"name": "Emoji Manager", "title": "Emoji Manager", "desc": "Add, remove, list server emojis", "cmds": [
        ("/emoji add", "Add an emoji"),
        ("/emoji remove", "Remove an emoji"),
        ("/emoji list", "List server emojis")]},
    "config": {"name": "Config", "title": "Config", "desc": "Extra owners, quarantine, log channel", "cmds": [
        ("/config addowner @user", "Add an extra owner"),
        ("/config removeowner @user", "Remove an extra owner"),
        ("/config quarantine", "Setup the quarantine role"),
        ("/config log #channel", "Set the security log channel"),
        ("/config alert enabled", "Toggle owner alerts")]},
    "backup": {"name": "Backup", "title": "Backup", "desc": "Save and restore your config", "cmds": [
        ("/backup create", "Create a config backup"),
        ("/backup list", "List backups"),
        ("/backup info <id>", "View backup details"),
        ("/backup delete <id>", "Delete a backup")]},
    "setup": {"name": "Setup & Panels", "title": "Setup", "desc": "Setup guide, master panel, activation", "cmds": [
        ("/setup guide", "Step-by-step guide and Auto Setup"),
        ("/masterpanel", "All modules and their status"),
        ("/help", "Open this Helpdesk"),
        ("/redeem <key>", "Activate or renew SuperX")]},
    "verification": {"name": "Verification", "title": "Verification", "desc": "Unverified role + verify channel for new members", "cmds": [
        ("/setup verification", "Turn ON: new members get Unverified + #verify-here"),
        ("/setup verification role:@role", "Role given after verifying (default: Human Role)"),
        ("/setup verification action:Status", "See verification status"),
        ("/setup verification action:Disable", "Turn OFF and release waiting members")]},
}

HD_CATS = {
    "security": {"label": "Security", "desc": "Antinuke, Rule Maker, Warn, Auto Mod, Raid, Logs",
                 "modules": ["antinuke", "rulemaker", "warn", "automod", "antiraid", "logging"]},
    "community": {"label": "Community", "desc": "Welcome, Stickey, JTC, Invites, Tickets, Giveway",
                  "modules": ["welcome", "stickey", "jtc", "humanrole", "invites", "ticket", "giveaway"]},
    "advance": {"label": "Advance", "desc": "Self Role, Animated, Counter, Responder and more",
                "modules": ["selfrole", "freeanimated", "counter", "autorespond", "emoji", "config", "backup", "setup"]},
    "ncc": {"label": "SuperX × NCC", "desc": "Verification and more", "modules": ["verification"]},
}

def hd_main_embed():
    def row(names): return " , ".join(f"`` ᥢ   {n} ``" for n in names)
    d = (f"{HD_TITLE} **__SuperX  Helpdesk__**\n\n"
         f"{HD_SECTION} Security\n{row(['Antinuke', 'RuleMaker', 'WarnSystem', 'AutoMod', 'AntiRaid', 'Logging'])}\n\n"
         f"{HD_SECTION} Community \n{row(['Welcome', 'Stickey', 'Join To Create', 'Human Role', 'Invite Tracker', 'Ticket System', 'Giveway'])}\n\n"
         f"{HD_SECTION} Advance \n{row(['Self Role', 'Free Animated', 'Counter', 'Auto Responder'])}\n\n"
         f"{HD_SECTION} SuperX × NCC\n{row(['Verification'])}")
    e = discord.Embed(description=d, color=PURPLE)
    e.set_footer(text="Select a category from the dropdown below")
    return e

def hd_cat_embed(cat):
    c = HD_CATS[cat]
    lines = "\n".join(f"{HELP_ARROW_EMOJI} `` {HD_MODULES[m]['name']} ``" for m in c["modules"])
    e = discord.Embed(description=f"{get_emoji('security')} **{c['label']}**\n\n{lines}", color=PURPLE)
    e.set_footer(text="Select a module from the dropdown below to see its commands")
    return e

def hd_pages(mod): return max(1, -(-len(HD_MODULES[mod]["cmds"]) // HD_PER_PAGE))

def hd_mod_embed(mod, page):
    m = HD_MODULES[mod]
    total = hd_pages(mod); page = max(0, min(page, total - 1))
    chunk = m["cmds"][page * HD_PER_PAGE:(page + 1) * HD_PER_PAGE]
    body = "\n\n".join(f"{HD_CMD} `{c}`\n{get_emoji('yt')} {d}" for c, d in chunk)
    e = discord.Embed(description=f"{CROWN_EMOJI} **__SuperX {m['title']} System__**\n\n{body}", color=PURPLE)
    e.set_footer(text=f"Page {page + 1}/{total}")
    return e

class HDCatSelect(discord.ui.Select):
    def __init__(self, current=None):
        opts = [discord.SelectOption(label=c["label"], value=k, description=c["desc"][:100], default=(k == current),
                                     emoji=discord.PartialEmoji.from_str(get_emoji("security"))) for k, c in HD_CATS.items()]
        super().__init__(placeholder="Select a category...", options=opts)
    async def callback(self, i):
        v = self.view; v.cat, v.mod, v.page = self.values[0], None, 0
        v.build(); await i.response.edit_message(embed=v.make_embed(), view=v)

class HDModSelect(discord.ui.Select):
    def __init__(self, cat, current=None):
        opts = [discord.SelectOption(label=HD_MODULES[m]["name"], value=m, description=HD_MODULES[m]["desc"][:100],
                                     default=(m == current)) for m in HD_CATS[cat]["modules"]]
        super().__init__(placeholder="Select a module...", options=opts)
    async def callback(self, i):
        v = self.view; v.mod, v.page = self.values[0], 0
        v.build(); await i.response.edit_message(embed=v.make_embed(), view=v)

class HelpDeskView(discord.ui.View):
    def __init__(self, uid, cat=None, mod=None, page=0):
        super().__init__(timeout=300)
        self.uid, self.cat, self.mod, self.page = uid, cat, mod, page
        self.build()
    async def interaction_check(self, i):
        if i.user.id == self.uid: return True
        await i.response.send_message(embed=small("This Helpdesk is not yours. Use `/help` to open your own."), ephemeral=True)
        return False
    def make_embed(self):
        if self.mod: return hd_mod_embed(self.mod, self.page)
        if self.cat: return hd_cat_embed(self.cat)
        return hd_main_embed()
    def _btn(self, label, style, cb=None, disabled=False):
        b = discord.ui.Button(label=label, style=style, disabled=disabled)
        if cb: b.callback = cb
        self.add_item(b)
    def build(self):
        self.clear_items()
        if not self.cat:
            self.add_item(HDCatSelect()); return
        self.add_item(HDModSelect(self.cat, self.mod))
        if self.mod:
            total = hd_pages(self.mod); self.page = max(0, min(self.page, total - 1))
            self._btn("◀", discord.ButtonStyle.secondary, self._prev, disabled=self.page == 0)
            self._btn(f"{self.page + 1}/{total}", discord.ButtonStyle.secondary, disabled=True)
            self._btn("▶", discord.ButtonStyle.secondary, self._next, disabled=self.page >= total - 1)
            self._btn("Back", discord.ButtonStyle.secondary, self._back)
        self._btn("🏠 Home", discord.ButtonStyle.primary, self._home)
    async def _refresh(self, i):
        self.build(); await i.response.edit_message(embed=self.make_embed(), view=self)
    async def _prev(self, i): self.page -= 1; await self._refresh(i)
    async def _next(self, i): self.page += 1; await self._refresh(i)
    async def _back(self, i): self.mod, self.page = None, 0; await self._refresh(i)
    async def _home(self, i): self.cat, self.mod, self.page = None, None, 0; await self._refresh(i)

@tree.command(name="help", description="♕ SuperX Helpdesk")
async def help_cmd(i):
    await i.response.send_message(embed=hd_main_embed(), view=HelpDeskView(i.user.id))

# ═════════════════════════ PREMIUM KEY SYSTEM ═════════════════════════
KEY_DURATIONS = (3, 7, 15, 30)
ACTIVATION_GRACE = 3600          # 1 hour to redeem a key, else the bot leaves
GET_KEY_URL = "https://discord.gg/u2ktbAf8tv"
BANNER_GIF = os.getenv("SUPERX_BANNER_GIF", "https://cdn.discordapp.com/attachments/1571017513326739546/1571089666495484097/bot_banner_1360x480_1.gif?ex=6b04ab85&is=6b035a05&hm=bf6be2678279fa487f23a18f427d3a6a2dd0397e4f46c7193adfea8b4fccd9f6&")
BANNER_GIF_FILE = os.getenv("SUPERX_BANNER_GIF_FILE", "superx_banner.gif")
ACTIVATION_GIF = os.getenv("SUPERX_ACTIVATION_GIF", "https://cdn.discordapp.com/attachments/1571017513326739546/1571089665988100226/superx_activation_loop_v3.gif?ex=6b04ab85&is=6b035a05&hm=2b68e30a7198f01cdc6034ce781abf326310cecfcfa04636c3fe8a327467de41&")
ACTIVATION_GIF_FILE = os.getenv("SUPERX_ACTIVATION_GIF_FILE", "superx_activation.gif")
INFO_EMOJI = "<:1000777866:1571125248949231759>"
ACT_EMOJI = "<a:1000777875:1571125186437320704>"
GETKEY_EMOJI = "<:1000652567:1571699326080651305>"

LICENSED: dict = {}      # guild_id -> expires_at (unix)
VERIFY_GID = int(os.getenv("VERIFY_GUILD_ID", "0") or 0) or None   # verification server (auto-resolved from the invite)

def is_admin(uid): return bool(OWNER_ID) and uid == OWNER_ID

def is_licensed(gid):
    return (VERIFY_GID is not None and gid == VERIFY_GID) or LICENSED.get(gid, 0) > time.time()   # verification server needs no key

def unlicensed(g):
    gid = getattr(g, "id", None)
    return gid is not None and not is_licensed(gid)

def gen_key():
    a = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
    return "SUPERX-" + "-".join("".join(secrets.choice(a) for _ in range(4)) for _ in range(3))

async def _exec_rc(q, p=()):
    async def f(db):
        c = await db.execute(q, p)
        try: await db.commit(); return c.rowcount
        finally: await c.close()
    return await _udb_run(f)

LICENSES_READY = False

async def load_licenses():
    """Reload licenses from the DB. The in-memory table is only swapped once the whole read worked,
    so a DB hiccup can never wipe it (which would lock every server and start the 1-hour leave timer)."""
    global LICENSES_READY
    try:
        fresh = {r["guild_id"]: r["expires_at"] for r in await _fetchall("SELECT guild_id, expires_at FROM guild_license")}
    except Exception:
        log.exception("load_licenses failed - keeping the previous license table")
        return False
    LICENSED.clear(); LICENSED.update(fresh)               # no await between -> atomic
    LICENSES_READY = True
    return True

# ---- License backup: keys survive a re-host even if the host wipes the .db files ----
import io
LICENSE_BACKUP_CH = int(os.getenv("LICENSE_BACKUP_CHANNEL_ID", "0") or 0) or None   # optional private channel
LIC_BACKUP_NAME = "superx_licenses.json"
_LIC_DIRTY = False
_LIC_LAST = None
FRESH_DB = False          # True = no keys at all after startup (wiped host, no backup found)

def mark_lic_dirty():
    global _LIC_DIRTY
    _LIC_DIRTY = True

async def _backup_target():
    if LICENSE_BACKUP_CH: return await bot.fetch_channel(LICENSE_BACKUP_CH)
    if OWNER_ID: return await (await bot.fetch_user(OWNER_ID)).create_dm()
    return None

async def backup_licenses():
    global _LIC_DIRTY, _LIC_LAST
    try:
        keys = await _fetchall("SELECT * FROM license_keys")
        lic = await _fetchall("SELECT * FROM guild_license")
        if not keys and not lic: return False              # never replace a good backup with an empty one
        state = json.dumps([keys, lic], sort_keys=True)
        if state == _LIC_LAST: _LIC_DIRTY = False; return True
        target = await _backup_target()
        if target is None:
            log.warning("License backup skipped: set OWNER_ID (DM backup) or LICENSE_BACKUP_CHANNEL_ID in .env"); return False
        payload = json.dumps({"v": 1, "saved": time.time(), "license_keys": keys, "guild_license": lic}, indent=1)
        await target.send(content="🔐 **SuperX license backup** (automatic) — keep this private.",
                          file=discord.File(io.BytesIO(payload.encode("utf-8")), filename=LIC_BACKUP_NAME))
        _LIC_LAST = state; _LIC_DIRTY = False
        log.info("License backup sent (%d keys, %d server licenses)", len(keys), len(lic))
        return True
    except Exception:
        log.exception("license backup failed"); return False

async def restore_licenses_if_empty():
    """If the DB has no keys at all (new host / wiped disk), pull the newest backup from Discord."""
    global FRESH_DB
    try:
        n = await _fetchone("SELECT (SELECT COUNT(*) FROM license_keys) AS a, (SELECT COUNT(*) FROM guild_license) AS b")
        if n["a"] or n["b"]: return False
        FRESH_DB = True
        target = await _backup_target()
        if target is None: return False
        async for m in target.history(limit=100):
            if m.author.id != bot.user.id: continue
            att = next((a for a in m.attachments if a.filename == LIC_BACKUP_NAME), None)
            if not att: continue
            data = json.loads((await att.read()).decode("utf-8"))
            for r in data.get("license_keys", []):
                await _exec("INSERT OR IGNORE INTO license_keys (code, days, status, created_by, created_at, used_guild, used_by, redeemed_at) VALUES (?,?,?,?,?,?,?,?)",
                            (r["code"], r["days"], r.get("status", "unused"), r.get("created_by"), r.get("created_at"),
                             r.get("used_guild"), r.get("used_by"), r.get("redeemed_at")))
            for r in data.get("guild_license", []):
                await _exec("INSERT OR REPLACE INTO guild_license VALUES (?,?,?,?,?)",
                            (r["guild_id"], r["code"], r.get("owner_id"), r.get("activated_at"), r["expires_at"]))
            FRESH_DB = False
            log.warning("RESTORED %d keys and %d server licenses from the Discord backup",
                        len(data.get("license_keys", [])), len(data.get("guild_license", [])))
            return True
        log.error("DB has no licenses and NO backup was found - copy your old superx_util.db into DATA_DIR!")
    except Exception:
        log.exception("license restore failed")
    return False

async def _setup_hook():
    # runs BEFORE the gateway connects, so licenses are in memory before the first event arrives
    await init_util_db()
    await resolve_verify_guild()
    await restore_licenses_if_empty()
    await load_licenses()
    mark_lic_dirty()                                       # first run after update -> make a backup right away
bot.setup_hook = _setup_hook

ACTIVATION_BODY = (
    "# SUPERX — PREMIUM SECURITY SYSTEM\n\n"
    f"{INFO_EMOJI} SuperX is an advanced Discord security bot designed to protect and manage your community with two powerful security modes, advanced moderation tools, and an intelligent AI Data System. Built for servers that demand better protection, smarter management, and reliable security.\n\n"
    f"{ACT_EMOJI} **ACTIVATION REQUIRED**\n\n"
    "To unlock SuperX features, activate your server using:\n\n"
    "`/redeem <key>`\n\n"
    "**__SUPERX — Secure. Intelligent. Powerful.__**"
)

def activation_embed(guild, reason="new"):
    notes = {"expired": f"{get_emoji('cross')} **Your SuperX license has expired.**\n\n",
             "revoked": f"{get_emoji('cross')} **Your SuperX key was revoked.**\n\n"}
    e = discord.Embed(description=notes.get(reason, "") + ACTIVATION_BODY, color=PURPLE)
    e.set_footer(text=f"{guild.name} • Activate within 1 hour or SuperX will leave the server")
    return e

class GetKeyView(discord.ui.View):
    def __init__(self):
        super().__init__(timeout=None)
        self.add_item(discord.ui.Button(label="GET KEY", url=GET_KEY_URL, style=discord.ButtonStyle.link,
                                        emoji=discord.PartialEmoji.from_str(GETKEY_EMOJI)))

async def _owner_of(guild):
    try: return guild.owner or await bot.fetch_user(guild.owner_id)
    except Exception: return None

async def start_pending(guild, reason="new"):
    await _exec("INSERT OR REPLACE INTO pending_activation VALUES (?,?,?)", (guild.id, time.time() + ACTIVATION_GRACE, reason))
    emb, view = activation_embed(guild, reason), GetKeyView()
    owner = await _owner_of(guild)
    try:
        if not owner: raise RuntimeError("owner not found")
        await owner.send(embed=emb, view=view)
    except Exception:
        log.warning("Could not DM owner of guild %s — posting in channel", guild.id)
        ch = guild.system_channel or next((c for c in guild.text_channels if c.permissions_for(guild.me).send_messages), None)
        if ch:
            try: await ch.send(content=f"<@{guild.owner_id}>", embed=emb, view=view)
            except Exception as _e: _swallow(_e)

def _cdn_expired(url):
    m = re.search(r"[?&]ex=([0-9a-fA-F]+)", url or "")
    return bool(m) and int(m.group(1), 16) < time.time()

def _find_local(name):
    if not name: return None
    for p in (name, os.path.join(DATA_DIR, name), os.path.join(os.path.dirname(os.path.abspath(__file__)), name)):
        if os.path.isfile(p): return p
    return None

async def send_gif(user, local_name, url):
    """Local file first (never expires), then the URL if its Discord CDN token is still valid.
    Returns True (sent) / None (nothing available). A closed DM raises discord.HTTPException."""
    path = _find_local(local_name); e = discord.Embed(color=PURPLE)
    if path:
        fn = os.path.basename(path); e.set_image(url=f"attachment://{fn}")
        await user.send(embed=e, file=discord.File(path, filename=fn)); return True
    if url and not _cdn_expired(url):
        e.set_image(url=url); await user.send(embed=e); return True
    log.warning("No usable gif for %r - put the file next to bot.py (CDN links expire)", local_name)
    return None

async def send_activation_gifs(user):
    try:
        await send_gif(user, BANNER_GIF_FILE, BANNER_GIF)
        await send_gif(user, ACTIVATION_GIF_FILE, ACTIVATION_GIF)
        return True
    except discord.HTTPException:
        return False

def _admin_only_embed(): return purple_embed(f"{get_emoji('cross')} Admin only.")

@tree.command(name="redeem", description="Activate SuperX in this server with a premium key")
@app_commands.guild_only()
@app_commands.describe(key="Your SuperX premium key")
async def redeem_cmd(i, key: str):
    g = i.guild
    if not (i.user.id == g.owner_id or i.user.id in PERMANENT_TRUSTED or is_admin(i.user.id)):
        return await i.response.send_message(embed=purple_embed(f"{get_emoji('cross')} Only the **server owner** can redeem a key."), ephemeral=True)
    await i.response.defer(ephemeral=True)
    code = key.strip().upper()
    row = await _fetchone("SELECT * FROM license_keys WHERE code=?", (code,))
    if not row:
        return await i.followup.send(embed=purple_embed(f"{get_emoji('cross')} Invalid key."), ephemeral=True)
    if row["status"] == "blocked":
        return await i.followup.send(embed=purple_embed(f"{get_emoji('cross')} This key has been blocked."), ephemeral=True)
    if row["status"] != "unused":
        return await i.followup.send(embed=purple_embed(f"{get_emoji('cross')} This key is already used."), ephemeral=True)
    now = time.time()
    rc = await _exec_rc("UPDATE license_keys SET status='used', used_guild=?, used_by=?, redeemed_at=? WHERE code=? AND status='unused'",
                        (g.id, i.user.id, now, code))
    if rc == 0:
        return await i.followup.send(embed=purple_embed(f"{get_emoji('cross')} This key is already used."), ephemeral=True)
    current = LICENSED.get(g.id, 0)
    base = current if current > now else now            # renewing adds on top of remaining time
    exp = base + row["days"] * 86400
    await _exec("INSERT OR REPLACE INTO guild_license VALUES (?,?,?,?,?)", (g.id, code, i.user.id, now, exp))
    await _exec("DELETE FROM pending_activation WHERE guild_id=?", (g.id,))
    LICENSED[g.id] = exp; mark_lic_dirty()
    ok = await send_activation_gifs(i.user)
    note = "" if ok else "\n\n*Your DMs are closed, so the activation banner could not be sent.*"
    await i.followup.send(embed=purple_embed(
        f"{get_emoji('tick')} **SuperX activated!**\n\nPlan: **{row['days']} days**\nExpires: <t:{int(exp)}:F> (<t:{int(exp)}:R>){note}"), ephemeral=True)

@tree.command(name="createkey", description="[Admin] Create a premium key")
@app_commands.describe(duration="How long the key stays valid after redeeming")
@app_commands.choices(duration=[app_commands.Choice(name=f"{d} days", value=d) for d in KEY_DURATIONS])
async def createkey_cmd(i, duration: int):
    if not is_admin(i.user.id): return await i.response.send_message(embed=_admin_only_embed(), ephemeral=True)
    try: days = int(duration)
    except (TypeError, ValueError): days = 0
    if days not in KEY_DURATIONS: return await i.response.send_message(embed=purple_embed(f"{get_emoji('cross')} Duration must be one of: " + ", ".join(str(d) for d in KEY_DURATIONS) + " days"), ephemeral=True)
    for _ in range(10):
        code = gen_key()
        if not await _fetchone("SELECT 1 FROM license_keys WHERE code=?", (code,)): break
    await _exec("INSERT INTO license_keys (code, days, status, created_by, created_at) VALUES (?,?, 'unused', ?, ?)",
                (code, days, i.user.id, time.time())); mark_lic_dirty()
    await i.response.send_message(embed=purple_embed(
        f"{get_emoji('tick')} **Key created**\n\n`{code}`\nDuration: **{days} days**\n\nShare it with the server owner. They run `/redeem {code}`"), ephemeral=True)

@tree.command(name="listkey", description="[Admin] List all premium keys")
async def listkey_cmd(i):
    if not is_admin(i.user.id): return await i.response.send_message(embed=_admin_only_embed(), ephemeral=True)
    rows = await _fetchall("SELECT * FROM license_keys ORDER BY created_at DESC")
    if not rows: return await i.response.send_message(embed=purple_embed("No keys created yet."), ephemeral=True)
    lic = {r["guild_id"]: r for r in await _fetchall("SELECT * FROM guild_license")}
    lines = []
    for r in rows:
        if r["status"] == "unused": s = f"{get_emoji('tick')} Unused"
        elif r["status"] == "blocked": s = f"{get_emoji('cross')} Blocked"
        else:
            gd = bot.get_guild(r["used_guild"]); name = gd.name if gd else "Unknown server"
            L = lic.get(r["used_guild"])
            end = f" • ends <t:{int(L['expires_at'])}:R>" if L else " • ended"
            s = f"{get_emoji('gun')} Used: **{name}** (`{r['used_guild']}`){end}"
        lines.append(f"`{r['code']}` • **{r['days']}d**\n{s}")
    per = 6
    chunks = [lines[n:n + per] for n in range(0, len(lines), per)]
    pages = [purple_embed(f"{CROWN_EMOJI} **SuperX Keys** • {len(rows)} total • Page {n + 1}/{len(chunks)}\n\n" + "\n\n".join(c))
             for n, c in enumerate(chunks)]
    await i.response.send_message(embed=pages[0], view=Pager(pages, i.user.id), ephemeral=True)

@tree.command(name="blockkey", description="[Admin] Block a key (revokes the server using it)")
@app_commands.describe(key="The key to block")
async def blockkey_cmd(i, key: str):
    if not is_admin(i.user.id): return await i.response.send_message(embed=_admin_only_embed(), ephemeral=True)
    code = key.strip().upper()
    row = await _fetchone("SELECT * FROM license_keys WHERE code=?", (code,))
    if not row: return await i.response.send_message(embed=purple_embed(f"{get_emoji('cross')} Key not found."), ephemeral=True)
    if row["status"] == "blocked": return await i.response.send_message(embed=purple_embed("Key is already blocked."), ephemeral=True)
    await i.response.defer(ephemeral=True)
    await _exec("UPDATE license_keys SET status='blocked' WHERE code=?", (code,)); mark_lic_dirty()
    extra = ""
    gid = row.get("used_guild")
    if gid:
        L = await _fetchone("SELECT * FROM guild_license WHERE guild_id=?", (gid,))
        if L and L["code"] == code:
            LICENSED.pop(gid, None)
            await _exec("DELETE FROM guild_license WHERE guild_id=?", (gid,))
            gd = bot.get_guild(gid)
            if gd:
                await start_pending(gd, "revoked"); extra = f"\nServer **{gd.name}** was locked and given 1 hour before SuperX leaves."
    await i.followup.send(embed=purple_embed(f"{get_emoji('tick')} Key `{code}` blocked.{extra}"), ephemeral=True)

@tasks.loop(minutes=1)
async def license_loop():
    try:
        if not LICENSES_READY and not await load_licenses(): return   # never act on an unloaded license table
        if _LIC_DIRTY: await backup_licenses()
        now = time.time()
        for gid, exp in list(LICENSED.items()):
            if exp <= now:
                LICENSED.pop(gid, None)
                await _exec("DELETE FROM guild_license WHERE guild_id=?", (gid,)); mark_lic_dirty()
                gd = bot.get_guild(gid)
                if gd: await start_pending(gd, "expired")
        for r in await _fetchall("SELECT * FROM pending_activation WHERE deadline<=?", (now,)):
            gid = r["guild_id"]; gd = bot.get_guild(gid)
            await _exec("DELETE FROM pending_activation WHERE guild_id=?", (gid,))
            if gd and not is_licensed(gid):
                owner = await _owner_of(gd)
                if owner:
                    try: await owner.send(embed=purple_embed(f"{get_emoji('cross')} **SuperX left {gd.name}** because no key was redeemed in time.\nAdd the bot again and use `/redeem <key>`."), view=GetKeyView())
                    except Exception as _e: _swallow(_e)
                try: await gd.leave()
                except Exception: log.exception("leave failed for %s", gid)
    except Exception:
        log.exception("license_loop failed")

@bot.event
async def on_guild_remove(guild):
    try: await _exec("DELETE FROM pending_activation WHERE guild_id=?", (guild.id,))
    except Exception as _e: _swallow(_e)

# ═════════════════════════ VERIFICATION (SuperX × NCC) ═════════════════════════
# /setup verification  -> every NEW member gets the "Unverified" role (sees only #verify-here).
# They must join the verification server (VERIFY_INVITE). The moment they do, SuperX removes
# Unverified, gives the verified/onboarding role (default: /humanrole) and DMs the thank-you note.
VERIFY_INVITE = os.getenv("SUPERX_VERIFY_INVITE", "https://discord.gg/WQy5FdxARv")
# Discord CDN links EXPIRE. Best: put superx_verified_loop.gif next to bot.py - it is then sent as a real file.
VERIFIED_GIF_FILE = os.getenv("SUPERX_VERIFIED_GIF_FILE", "superx_verified_loop.gif")
VERIFIED_GIF_URL = os.getenv("SUPERX_VERIFIED_GIF", "https://cdn.discordapp.com/attachments/1571017513326739546/1572453152270327929/superx_verified_loop.gif?ex=6b05041e&is=6b03b29e&hm=17b0cd3bee403b730a8e4bcbc7cc936af2cfa4cc2a61cb51de4418425e62e506&")
_VERIFYING = set()          # (guild_id, user_id) currently being verified -> no double DM

async def resolve_verify_guild():
    # Finds the verification server's ID from the invite (no need to be inside it). VERIFY_GUILD_ID in .env overrides.
    global VERIFY_GID
    if VERIFY_GID: return
    try:
        inv = await bot.fetch_invite(VERIFY_INVITE, with_counts=False)
        gid = getattr(inv.guild, "id", None)
        if gid: VERIFY_GID = int(gid); log.info("Verification server resolved: %s", VERIFY_GID)
        else: log.error("Verification invite %s has no guild", VERIFY_INVITE)
    except Exception:
        log.exception("Could not resolve verification invite %s - set VERIFY_GUILD_ID in .env", VERIFY_INVITE)

async def get_vcfg(gid): return await _fetchone("SELECT * FROM verification_config WHERE guild_id=?", (gid,))

def verified_note(g):
    n = g.name
    return ("<a:1000777875:1571125186437320704> **Thank You for Verifying with SuperX!**\n\n"
            "Your verification is complete. Welcome to our community! <a:1000777872:1571125215344201878>\n\n"
            "<a:1000777876:1571125178132602910> Explore, connect with amazing people, participate in events, and enjoy your SuperX experience.\n\n"
            "<a:1000777876:1571125178132602910> Need help? Our staff team is always here for you!\n\n"
            f"Grow • Connect • Enjoy — **{n}** !💜")

async def send_verified_dm(user, g):
    # DM 1 = the verified GIF, DM 2 = the thank-you note (with the name of the server they verified for)
    try:
        await send_gif(user, VERIFIED_GIF_FILE, VERIFIED_GIF_URL)
        await user.send(embed=purple_embed(verified_note(g)))
        return True
    except discord.HTTPException as e:                       # DMs closed etc.
        log.debug("verified DM to %s failed: %r", getattr(user, "id", "?"), e); return False

async def verified_role_for(g, vc):
    # role given after verification: the one chosen in /setup verification, else the /humanrole one
    rid = vc.get("verified_role")
    if not rid:
        r = await _fetchone("SELECT human_role FROM guild_config WHERE guild_id=?", (g.id,))
        rid = r.get("human_role") if r else None
    role = g.get_role(int(rid)) if rid else None
    if role and (role >= g.me.top_role or role.is_default() or role.managed): return None
    return role

async def in_verify_guild(uid):
    # True / False, or None when the verification server cannot be checked at all
    vg = bot.get_guild(VERIFY_GID) if VERIFY_GID else None
    if not vg: return None
    if vg.get_member(uid): return True
    try: await vg.fetch_member(uid); return True
    except discord.NotFound: return False
    except discord.HTTPException as e:
        log.warning("verification server member lookup failed: %r", e); return False

async def complete_verification(g, member, vc):
    key = (g.id, member.id)
    if key in _VERIFYING: return True                        # already being done by the other path
    _VERIFYING.add(key)
    try:
        unv = g.get_role(int(vc.get("unverified_role") or 0))
        role = await verified_role_for(g, vc)
        try:
            if role and role not in member.roles:
                await member.add_roles(role, reason="SuperX verification passed")
            if unv and unv in member.roles:
                await member.remove_roles(unv, reason="SuperX verification passed")
        except discord.HTTPException as e:
            log.warning("verification role change failed for %s in %s: %r", member.id, g.id, e)
            await sec_log(g, "Verification FAILED", [f"User: {member.mention}", f"Why: `{e}`", "Check: bot role must be ABOVE Unverified and the verified role"])
            return False
        await send_verified_dm(member, g)
        try: await send_log(g, "member_logs", purple_embed(f"{CROWN_EMOJI} **VERIFIED** {member.mention}"))
        except Exception as _e: _swallow(_e)
        return True
    finally:
        _VERIFYING.discard(key)

async def verify_everywhere(uid):
    # user just joined the verification server -> verify them in every server where they are still Unverified
    for vc in await _fetchall("SELECT * FROM verification_config WHERE enabled=1"):
        g = bot.get_guild(vc["guild_id"])
        if not g or g.id == VERIFY_GID or unlicensed(g): continue
        m = g.get_member(uid)
        unv = g.get_role(int(vc.get("unverified_role") or 0))
        if m and not m.bot and unv and unv in m.roles:
            await complete_verification(g, m, vc)

async def gate_new_member(member):
    # Returns True when verification handled the new member (so the normal human-role step is skipped).
    g = member.guild
    if member.bot or g.id == VERIFY_GID: return False
    vc = await get_vcfg(g.id)
    if not vc or not vc.get("enabled"): return False
    unv = g.get_role(int(vc.get("unverified_role") or 0))
    if not unv or not (bot.get_guild(VERIFY_GID) if VERIFY_GID else None):
        log.warning("Guild %s: verification is ON but the Unverified role or the verification server is missing - not gating %s", g.id, member.id)
        return False                                          # never lock people out by mistake
    if await in_verify_guild(member.id):
        return await complete_verification(g, member, vc)    # already in the verification server -> verified at once
    if unv >= g.me.top_role:
        await sec_log(g, "Verification problem", ["Unverified role is ABOVE the bot role - drag the bot role higher"]); return False
    try:
        await member.add_roles(unv, reason="SuperX verification: new member")
        return True
    except discord.HTTPException as e:
        log.warning("could not give Unverified to %s in %s: %r", member.id, g.id, e)
        await sec_log(g, "Verification problem", [f"Could not give Unverified to {member.mention}", f"Why: `{e}`"]); return False

def verify_panel_embed(g):
    return purple_embed("<:1000777870:1571125234516365332>  **Ready to Get Verified?**\n\n"
                        "<:1000777866:1571125248949231759> Click the button below to verify your account!\n\n"
                        "<:1000777866:1571125248949231759> Don't worry — we will never ask for your tokens, passwords, or any personal information. It's just a simple and secure verification step.\n\n"
                        "<:1000777866:1571125248949231759> Simply click the **Verify Now** button below and join server.\n\n"
                        f"<a:1000777876:1571125178132602910>  Welcome to **{g.name}** <a:1000777864:1571125267735384085>")

def join_view():
    v = discord.ui.View(timeout=300)
    v.add_item(discord.ui.Button(label="Join Server", url=VERIFY_INVITE, style=discord.ButtonStyle.link))
    return v

class VerifyPanelView(discord.ui.View):
    def __init__(self):
        super().__init__(timeout=None)
        self.add_item(discord.ui.Button(label="Join Server", url=VERIFY_INVITE, style=discord.ButtonStyle.link))
        b = discord.ui.Button(label="Verify Me", style=discord.ButtonStyle.success, custom_id="superx:verify", emoji=discord.PartialEmoji.from_str("<:1000652567:1571699326080651305>"))
        b.callback = self.verify; self.add_item(b)
    async def verify(self, i):
        g, m = i.guild, i.user
        if g is None or not isinstance(m, discord.Member) or not is_licensed(g.id):
            return await i.response.send_message(embed=small("This server is not activated."), ephemeral=True)
        vc = await get_vcfg(g.id)
        if not vc or not vc.get("enabled"):
            return await i.response.send_message(embed=small("Verification is OFF."), ephemeral=True)
        unv = g.get_role(int(vc.get("unverified_role") or 0))
        if not unv or unv not in m.roles:
            return await i.response.send_message(embed=small("You are already verified."), ephemeral=True)
        inside = await in_verify_guild(m.id)
        if inside is None:
            return await i.response.send_message(embed=small("Verification server is unavailable right now. Contact staff."), ephemeral=True)
        if not inside:
            return await i.response.send_message(embed=purple_embed(f"{get_emoji('cross')} **Not verified yet**\n\nJoin our server first. You are verified automatically as soon as you join."), view=join_view(), ephemeral=True)
        await i.response.defer(ephemeral=True)
        ok = await complete_verification(g, m, vc)
        await i.followup.send(embed=purple_embed(f"{get_emoji('tick')} **Verified!** Check your DMs." if ok else f"{get_emoji('cross')} Verification failed. Ask staff for help."), ephemeral=True)

@setup_grp.command(name="verification", description="SuperX × NCC: Unverified role + verify channel for every new member")
@app_commands.describe(action="Enable (default), Disable or Status", role="Role given after verifying (default: Human Role)")
@app_commands.choices(action=[app_commands.Choice(name="Enable", value="enable"),
                              app_commands.Choice(name="Disable", value="disable"),
                              app_commands.Choice(name="Status", value="status")])
async def setup_verification(i, action: str = "enable", role: discord.Role = None):
    if not await is_authorized(i): return await deny(i)
    g = i.guild; me = g.me; act = action if action in ("enable", "disable", "status") else "enable"
    await i.response.defer(ephemeral=True)
    vc = await get_vcfg(g.id)
    on = bool(vc and vc.get("enabled"))

    if act == "status":
        if not on:
            return await i.followup.send(embed=big(f"{get_emoji('cross')} **Verification is OFF**\n\nRun `/setup verification` to turn it on."), ephemeral=True)
        unv = g.get_role(int(vc.get("unverified_role") or 0)); ch = g.get_channel(int(vc.get("verify_channel") or 0))
        vr = await verified_role_for(g, vc); vg = bot.get_guild(VERIFY_GID) if VERIFY_GID else None
        lines = [f"Status: **ON**", f"Unverified role: {unv.mention if unv else '`missing`'} ({len(unv.members) if unv else 0} waiting)",
                 f"Verify channel: {ch.mention if ch else '`missing`'}", f"Role after verify: {vr.mention if vr else '`none`'}",
                 f"Verification server: **{vg.name if vg else 'SuperX is NOT in it'}**"]
        return await i.followup.send(embed=big(f"{get_emoji('security')} **Verification**\n\n" + "\n".join(f"{get_emoji('bullet')} {x}" for x in lines)), ephemeral=True)

    if act == "disable":
        if not on:
            return await i.followup.send(embed=red_embed(f"{get_emoji('cross')} Verification is not enabled."), ephemeral=True)
        unv = g.get_role(int(vc.get("unverified_role") or 0)); vr = await verified_role_for(g, vc); released = 0
        if unv:
            for m in list(unv.members):                      # nobody stays stuck behind the gate
                try:
                    if vr and vr not in m.roles: await m.add_roles(vr, reason="SuperX verification disabled")
                    await m.remove_roles(unv, reason="SuperX verification disabled"); released += 1
                except discord.HTTPException as e: log.warning("release of %s failed: %r", m.id, e)
        await _exec("DELETE FROM verification_config WHERE guild_id=?", (g.id,))
        for obj in (g.get_channel(int(vc.get("verify_channel") or 0)), unv):
            if obj:
                try: await obj.delete(reason="SuperX verification disabled")
                except discord.HTTPException as e: log.warning("delete %s failed: %r", getattr(obj, "id", "?"), e)
        return await i.followup.send(embed=big(f"{get_emoji('tick')} **Verification OFF**\n\nReleased `{released}` waiting member(s). Role and channel removed."), ephemeral=True)

    # ---- enable ----
    if g.id == VERIFY_GID:
        return await i.followup.send(embed=red_embed(f"{get_emoji('cross')} This is the verification server itself."), ephemeral=True)
    if not (bot.get_guild(VERIFY_GID) if VERIFY_GID else None):
        return await i.followup.send(embed=red_embed(f"{get_emoji('cross')} SuperX is not inside the verification server ({VERIFY_INVITE}) or its invite could not be read. Add SuperX there first (or set `VERIFY_GUILD_ID`)."), ephemeral=True)
    need = [p for p in ("manage_roles", "manage_channels") if not getattr(me.guild_permissions, p, False)]
    if need:
        return await i.followup.send(embed=red_embed(f"{get_emoji('cross')} SuperX needs: " + ", ".join(f"`{p}`" for p in need)), ephemeral=True)
    if role and (role >= me.top_role or role.is_default() or role.managed):
        return await i.followup.send(embed=red_embed(f"{get_emoji('cross')} Invalid role (must be below the SuperX role, not @everyone, not a bot role)."), ephemeral=True)
    try:
        unv = g.get_role(int(vc.get("unverified_role") or 0)) if vc else None
        if not unv:
            unv = await g.create_role(name="Unverified", permissions=discord.Permissions.none(), reason="SuperX verification")
        ow = {g.default_role: discord.PermissionOverwrite(view_channel=False),
              unv: discord.PermissionOverwrite(view_channel=True, read_message_history=True, send_messages=False, add_reactions=False),
              me: discord.PermissionOverwrite(view_channel=True, send_messages=True, embed_links=True, read_message_history=True)}
        ch = g.get_channel(int(vc.get("verify_channel") or 0)) if vc else None
        if ch: await ch.edit(overwrites=ow, reason="SuperX verification")
        else:
            ch = await g.create_text_channel("verify-here", overwrites=ow, topic="Join our server to get verified.", reason="SuperX verification")
            try: await ch.edit(position=0)
            except discord.HTTPException as _e: _swallow(_e)
    except discord.HTTPException as e:
        log.warning("verification setup failed in %s: %r", g.id, e)
        return await i.followup.send(embed=red_embed(f"{get_emoji('cross')} Setup failed: `{e}`"), ephemeral=True)
    locked = failed = 0                                     # Unverified cannot see any other channel
    for c in list(g.channels):
        if c.id == ch.id: continue
        try:
            o = c.overwrites_for(unv)
            if o.view_channel is False: continue
            o.view_channel = False
            await c.set_permissions(unv, overwrite=o, reason="SuperX verification"); locked += 1
        except discord.HTTPException as e:
            failed += 1; log.debug("verification overwrite failed on %s: %r", c.id, e)
    vid = role.id if role else (vc.get("verified_role") if vc else None)
    await _exec("INSERT OR REPLACE INTO verification_config (guild_id, enabled, unverified_role, verified_role, verify_channel, panel_message, last_updated) VALUES (?,?,?,?,?,?,?)",
                (g.id, 1, unv.id, vid, ch.id, vc.get("panel_message") if vc else None, datetime.now(timezone.utc).isoformat()))
    msg = None; pm = vc.get("panel_message") if vc else None
    if pm:
        try: msg = await ch.fetch_message(int(pm)); await msg.edit(embed=verify_panel_embed(g), view=VerifyPanelView())
        except discord.HTTPException: msg = None
    if not msg: msg = await ch.send(embed=verify_panel_embed(g), view=VerifyPanelView())
    await _exec("UPDATE verification_config SET panel_message=? WHERE guild_id=?", (msg.id, g.id))
    after = await verified_role_for(g, {"verified_role": vid})
    lines = [f"Unverified role: {unv.mention}", f"Verify channel: {ch.mention}",
             f"Role after verify: {after.mention if after else '`none` (set one with the `role` option or /humanrole)'}",
             f"Channels hidden from Unverified: `{locked}`" + (f" • failed `{failed}`" if failed else ""),
             "Only NEW members are affected. Existing members are untouched."]
    await i.followup.send(embed=big(f"{get_emoji('tick')} **Verification ON**\n\n" + "\n".join(f"{get_emoji('bullet')} {x}" for x in lines)), ephemeral=True)

async def check_emojis():
    # Emojis render only if they are (a) APPLICATION emojis of THIS bot (Developer Portal > Emojis) or
    # (b) emojis of a server SuperX is in. Log the hardcoded ones that are neither.
    try:
        src = open(__file__, encoding="utf-8").read()
        ids = {}
        for m in re.finditer(r"<a?:(\w+):(\d{15,})>", src): ids.setdefault(int(m.group(2)), m.group(1))
        app_ids = set()
        try: app_ids = {e.id for e in await bot.fetch_application_emojis()}
        except Exception as e: log.warning("could not read application emojis: %r", e)
        miss = [f"{n}:{i}" for i, n in ids.items() if i not in app_ids and bot.get_emoji(i) is None]
        log.info("Emoji check: %d hardcoded, %d are this bot's application emojis", len(ids), sum(1 for i in ids if i in app_ids))
        if miss: log.warning("%d emojis are NOT usable by this bot (not its application emojis, not in a shared server) - upload them in the Developer Portal of THIS bot (token in .env) and update the IDs: %s%s",
                             len(miss), ", ".join(miss[:12]), " ..." if len(miss) > 12 else "")
    except Exception: log.exception("emoji check failed")

# ═════════════════════════ PREFIX COMMANDS ═════════════════════════
@bot.command(name="sync")
async def sync_prefix(ctx):
    if ctx.author.id != (OWNER_ID or 0): return
    try:
        synced = await bot.tree.sync()
        await ctx.reply(embed=black_embed(f"✅ Synced `{len(synced)}` commands globally"))
    except Exception as e:
        await ctx.reply(embed=red_embed(f"Failed: `{e}`"))

def _parse_hackwin_args(text: str):
    text = text.strip()
    user_id = None; message_id = None
    m = re.search(r"<@!?(\d{15,20})>", text)
    if m:
        user_id = int(m.group(1)); text = text[:m.start()] + " " + text[m.end():]
    m = re.search(r"#(\d{15,20})", text)
    if m:
        message_id = int(m.group(1)); text = text[:m.start()] + " " + text[m.end():]
    ids = [int(x) for x in re.findall(r"\b\d{15,20}\b", text)]
    if user_id is None and message_id is None:
        if len(ids) >= 2: user_id, message_id = ids[0], ids[1]
        elif len(ids) == 1: user_id = ids[0]
    elif user_id is None and ids: user_id = ids[0]
    elif message_id is None and ids: message_id = ids[0]
    return user_id, message_id

async def handle_hackwin(msg, args):
    g = msg.guild
    if not args:
        if g is None:
            return await msg.reply(embed=purple_embed(
                f"{build_header()}\n\n🎯 **©hackwin**\n\n"
                f"**Usage:** `©hackwin @user #messageID`\n\n"
                f"{get_emoji('bullet')} Guild: user mention + message ID\n"
                f"{get_emoji('bullet')} DM: user ID + message ID\n\n"
                f"**Example:** `©hackwin 123456789012345678 987654321098765432`"), mention_author=False)
        rows = await _fetchall("SELECT * FROM giveaways WHERE guild_id=? AND ended=0 ORDER BY created_at DESC LIMIT 10", (g.id,))
        if not rows:
            return await msg.reply(embed=red_embed("Koi active giveaway nahi mila.\n\nUse: `©hackwin @user #msgid`"), mention_author=False)
        lines = []
        for r in rows:
            forced = json.loads(r["forced_winners"] or "[]")
            ftxt = f" | forced: {', '.join(f'<@{u}>' for u in forced)}" if forced else ""
            lines.append(f"{get_emoji('bullet')} `{r['message_id']}` — **{r['prize']}** (winners: `{r['winners']}`){ftxt}")
        return await msg.reply(embed=purple_embed(
            f"{build_header()}\n\n🎯 **Active Giveaways** ({len(rows)})\n\n" + "\n".join(lines) +
            f"\n\n**Usage:** `©hackwin @user #msgid`"), mention_author=False)
    user_id, message_id = _parse_hackwin_args(" ".join(args))
    if not user_id or not message_id:
        return await msg.reply(embed=red_embed("Format: `©hackwin @user #messageID`\nYa: `©hackwin <user_id> <message_id>`"), mention_author=False)
    gw = await _fetchone("SELECT * FROM giveaways WHERE message_id=?", (message_id,))
    if not gw: return await msg.reply(embed=red_embed(f"Giveaway `{message_id}` nahi mila"), mention_author=False)
    if gw["ended"]: return await msg.reply(embed=red_embed("Ye giveaway khatam ho chuka hai"), mention_author=False)
    if g is not None and gw["guild_id"] != g.id: return await msg.reply(embed=red_embed("Ye giveaway kisi doosre guild ka hai"), mention_author=False)
    target_guild = bot.get_guild(gw["guild_id"])
    target_member = target_guild.get_member(user_id) if target_guild else None
    if not target_member:
        try: await bot.fetch_user(user_id)
        except Exception: return await msg.reply(embed=red_embed(f"User `{user_id}` nahi mila (invalid ID?)"), mention_author=False)
    forced = json.loads(gw["forced_winners"] or "[]")
    if user_id in forced:
        forced.remove(user_id); txt = f"❌ <@{user_id}> removed from forced winners of **{gw['prize']}**"
    else:
        if len(forced) >= gw["winners"]:
            return await msg.reply(embed=red_embed(f"Max `{gw['winners']}` forced winners allowed. Pehle kisi ko remove karo."), mention_author=False)
        forced.append(user_id); txt = f"✅ <@{user_id}> will WIN **{gw['prize']}**"
    await _exec("UPDATE giveaways SET forced_winners=? WHERE message_id=?", (json.dumps(forced), message_id))
    await msg.reply(embed=black_embed(txt), mention_author=False)

async def handle_my_invite(message, args):
    if message.guild is None:
        return await message.reply(embed=red_embed("Ye command sirf server mein kaam karega"))
    g = message.guild
    target = message.author
    if args:
        m = re.search(r"<@!?(\d{15,20})>", args[0])
        if m:
            target = g.get_member(int(m.group(1)))
            if not target:
                return await message.reply(embed=red_embed("User not found"))
    total_rows = await _fetchall(
        "SELECT COUNT(*) as c FROM invite_joins WHERE guild_id=? AND inviter_id=?",
        (g.id, target.id))
    active_rows = await _fetchall(
        "SELECT COUNT(*) as c FROM invite_joins WHERE guild_id=? AND inviter_id=? AND left_at IS NULL",
        (g.id, target.id))
    total = total_rows[0]["c"] if total_rows else 0
    active = active_rows[0]["c"] if active_rows else 0
    await message.reply(embed=purple_embed(
        f"{build_header()}\n\n"
        f"{INVITE_ANNOUNCE_EMOJI} **{target.mention}** invite stats\n\n"
        f"{get_emoji('bullet')} Total: **{total}**\n"
        f"{get_emoji('bullet')} Active: **{active}**\n"
        f"{get_emoji('bullet')} Left: **{total - active}**"
    ))

async def handle_owner_cmd(msg):
    parts = msg.content[1:].strip().split()
    if not parts: return
    cmd, args = parts[0].lower(), parts[1:]
    if cmd == "hackwin": return await handle_hackwin(msg, args)

def classify(entry):
    a, g = entry.action, entry.guild
    tid = getattr(entry.target, "id", None)
    if a in (A.role_delete, A.role_update) and tid is not None and tid == SELF_ROLE.get(g.id): return ("protect", None, True)
    if a == A.role_update:
        b = getattr(entry.before, "permissions", None); af = getattr(entry.after, "permissions", None)
        if af is not None and b is not None:
            added = af.value & ~b.value
            if added & DANGEROUS_VALUE: return ("roles", "pe", True)
            if added: return ("roles", "np", False)
        if hasattr(entry.after, "position"): return ("roles", None, "mass")
        return None
    if a == A.member_role_update:
        roles = getattr(entry.after, "roles", None) or []
        for r in roles:
            role = g.get_role(r.id)
            if role and role.permissions.value & DANGEROUS_VALUE: return ("roles", "pe", True)
        return ("roles", "np", False) if roles else None
    if a == A.member_update:
        if tid == (entry.user.id if entry.user else None): return None
        if hasattr(entry.after, "timed_out_until") or hasattr(entry.after, "nick"): return ("members", None, "mass")
        return None
    if a in (A.overwrite_create, A.overwrite_update):
        af = getattr(entry.after, "allow", None); b = getattr(entry.before, "allow", None)
        if af is not None and (af.value & ~(b.value if b else 0)) & CH_DANGEROUS_VALUE: return ("channel", "pe", True)
        return ("channel", None, "mass")
    if a in SIMPLE:
        m, k = SIMPLE[a]; return (m, k, "mass" if a in MASS else True)
    return None

def admin_grant(entry):
    g, a = entry.guild, entry.action
    if a == A.member_role_update:
        tid = getattr(entry.target, "id", None)
        if not tid: return None
        for r in getattr(entry.after, "roles", None) or []:
            role = g.get_role(r.id)
            if role and not role.is_default() and role.permissions.administrator: return [tid]
        return None
    if a == A.role_update:
        b = getattr(entry.before, "permissions", None); af = getattr(entry.after, "permissions", None)
        if af is None or b is None or b.administrator or not af.administrator: return None
        role = g.get_role(getattr(entry.target, "id", 0))
        if role is None or role.is_default(): return []
        return [m.id for m in role.members if not any(r.id != role.id and r.permissions.administrator for r in m.roles)][:50]
    return None

def entry_seen(eid):
    if eid in SEEN_SET: return True
    if len(SEEN_ENTRIES) == SEEN_ENTRIES.maxlen: SEEN_SET.discard(SEEN_ENTRIES[0])
    SEEN_ENTRIES.append(eid); SEEN_SET.add(eid); return False

async def unidentified(entry, why):
    g = entry.guild; now = time.time(); k = (g.id, entry.action.name)
    if now - UNID.get(k, 0) < 30: return
    UNID[k] = now
    tid = getattr(entry.target, "id", None)
    await sec_log(g, "Actor unidentified", [f"Action: `{entry.action.name}`", f"Target: `{tid}`" if tid else "n/a", why, "Result: **no punishment**"])

@bot.event
@safe
async def on_audit_log_entry_create(entry):
    if unlicensed(entry.guild): return
    g, actor, a = entry.guild, entry.user, entry.action
    if entry_seen(entry.id): return
    age = (discord.utils.utcnow() - entry.created_at).total_seconds()
    if age > ENTRY_MAX_AGE: return
    cfg = C(g); tid = getattr(entry.target, "id", None)
    PCTX.set({"action": a.name, "target": tid})
    if actor is None:
        cls = classify(entry)
        if a == A.bot_add or (cls and (cls[1] or cls[2] is True)): await unidentified(entry, "No user in entry")
        return
    if actor.id == bot.user.id or actor.id == g.owner_id: return
    owner_like = actor.id in cfg["owners"] or actor.id in PERMANENT_TRUSTED
    if not owner_like:
        if a in TARGETED and tid is None: await unidentified(entry, "No target id"); return
        if GUARD.active((g.id, actor.id), time.time()): await note_repeat(g, actor.id, a.name); return
    if cfg["hp"]["on"] and a in HP_ACTIONS and not owner_like and actor.id not in cfg["hp"]["wl"]:
        if a in HP_OVERWRITE:
            ch = getattr(entry.extra, "channel", None)
            hp_id = getattr(ch, "id", None) if ch else None
        else:
            hp_id = tid
        if hp_id and hp_id in cfg["hp"]["chs"]:
            await punish(g, actor, "ban", "Honeypot channel tampered"); return
    if not cfg["an"]["on"]: return                      # Night mode never punishes anyone
    if a == A.bot_add and tid:
        if owner_like: return                           # owner / extra owners may add bots
        _wm = cfg["wl"].get(str(actor.id))
        if _wm and ("all" in _wm or "bots" in _wm): return
        try: await g.ban(discord.Object(id=tid), reason="Bot add not allowed", delete_message_seconds=0)
        except Exception as _e: _swallow(_e)
        await punish(g, actor, "ban", "Added a bot"); return
    if owner_like: return
    if cfg["an"]["on"] and a == A.role_update and tid == g.default_role.id:
        b = getattr(entry.before, "permissions", None); af = getattr(entry.after, "permissions", None)
        added = (af.value & ~b.value & DANGEROUS_VALUE) if (af is not None and b is not None) else 0
        if added:
            try: await g.default_role.edit(permissions=discord.Permissions(g.default_role.permissions.value & ~added), reason="Dangerous perms removed")
            except Exception as _e: _swallow(_e)
            await punish(g, actor, "ban", "Dangerous perms to @everyone"); return
    if cfg["an"]["on"]:
        receivers = admin_grant(entry)
        if receivers is not None:
            await punish(g, actor, "ban", "Gave Administrator")
            for uid in receivers:
                if uid == bot.user.id or trusted(g, cfg, uid): continue
                await punish(g, discord.Object(id=uid), "ban", f"Received Admin from <@{actor.id}>")
            return
    cls = classify(entry)
    if not cls: return
    module, key, severe = cls
    # Night mode ONLY strips permissions (night_on/night_off). It never punishes or quarantines anyone.
    if not cfg["an"]["on"]: return
    _wl = cfg["wl"].get(str(actor.id))
    if _wl and ("all" in _wl or module in _wl):         # whitelist now respects the chosen modules
        if cfg["rm"]["on"]:
            if key:
                grp = "bot" if actor.bot else "user"
                amt, tf, day = cfg["rm"][grp][key]
                dq = HITS[(g.id, actor.id, key)]; now = time.time(); dq.append(now)
                while dq and now - dq[0] > 86400: dq.popleft()
                if sum(1 for t in dq if now - t < tf) > amt or len(dq) > day: await punish(g, actor, cfg["rm"]["punish"], f"Rule: {ACTIONS[key][0]}")
            if severe:
                grp = "bot" if actor.bot else "user"
                amt, tf, day = cfg["rm"][grp]["cm"]
                dq = HITS[(g.id, actor.id, "cm")]; now = time.time(); dq.append(now)
                while dq and now - dq[0] > 86400: dq.popleft()
                if sum(1 for t in dq if now - t < tf) > amt or len(dq) > day: await punish(g, actor, cfg["rm"]["punish"], "Rule: cm")
        return
    if severe:
        override = cfg["an"]["mod_thr"].get(module); amt, sec = override or cfg["an"]["thr"]
        if severe == "mass" and not override: amt = max(amt, MASS_MIN)
        now = time.time(); dq = THR[(g.id, actor.id, module)]; dq.append(now)
        while dq and now - dq[0] > sec: dq.popleft()
        if len(dq) >= amt:
            p = cfg["an"]["mod_punish"].get(module) or cfg["an"]["punish"]
            await punish(g, actor, p, f"{MODULES[module][0]}: {a.name}")

LINK_RE = re.compile(r"(?i)(?:https?://|www\.)\S+|\b(?:discord(?:app)?\.(?:gg|com/invite)|dsc\.gg)/\S+")

STICKY_LOCKS = defaultdict(asyncio.Lock); STICKY_PENDING = set()

async def _do_sticky(message):
    """Re-post the sticky message ONCE after a burst of messages (debounced, locked per channel)."""
    cid = message.channel.id
    if cid in STICKY_PENDING: return
    q = "SELECT * FROM stickey_messages WHERE guild_id=? AND channel_id=? AND enabled=1 LIMIT 1"
    try:
        if not await _fetchone(q, (message.guild.id, cid)): return
        STICKY_PENDING.add(cid)
        await asyncio.sleep(3)
        async with STICKY_LOCKS[cid]:
            row = await _fetchone(q, (message.guild.id, cid))
            if not row: return
            if row["message_id"]:
                try: await message.channel.get_partial_message(int(row["message_id"])).delete()
                except discord.HTTPException as _e: _swallow(_e)
            msg = await message.channel.send(row["content"])
            await _exec("UPDATE stickey_messages SET message_id=? WHERE id=?", (msg.id, row["id"]))
    except Exception as _e: _swallow(_e)
    finally: STICKY_PENDING.discard(cid)

async def _do_animated(message, content):
    """Free-animated emoji codes. Runs only AFTER moderation passed; mentions are restricted."""
    try:
        fa = await _fetchone("SELECT * FROM free_animated_config WHERE guild_id=?", (message.guild.id,))
        if not (fa and fa.get("enabled")): return False
        m = re.findall(r"`?:(e\d+):`?", content)
        if not m: return False
        emap = {r["code"]: r for r in await _fetchall("SELECT * FROM animated_emoji_map WHERE guild_id=?", (message.guild.id,))}
        nc = content
        for code in m:
            row = emap.get(code)
            if row:
                e_str = f"<a:{row['emoji_name']}:{row['emoji_id']}>"
                nc = nc.replace(f"`:{code}:`", e_str).replace(f":{code}:", e_str)
        if nc == content: return False
        wh = None
        for w in await message.channel.webhooks():
            if w.name == "SuperX" and w.user and w.user.id == message.guild.me.id: wh = w; break
        if not wh: wh = await message.channel.create_webhook(name="SuperX")
        await wh.send(content=nc, username=message.author.display_name[:80],
                      avatar_url=message.author.display_avatar.url, allowed_mentions=NO_PING)
        await message.delete()
        return True
    except Exception as _e: _swallow(_e)
    return False

async def _moderate(message, content):
    """Honeypot + Auto-Mod + @everyone rule. Returns True when the message was removed/punished."""
    cfg = C(message.guild)
    if cfg["hp"]["on"] and message.channel.id in cfg["hp"]["chs"]:
        if not trusted(message.guild, cfg, message.author.id) and message.author.id not in cfg["hp"]["wl"]:
            try: await message.delete()
            except Exception as _e: _swallow(_e)
            await punish(message.guild, message.author, "ban", "Honeypot triggered"); return True
    if trusted(message.guild, cfg, message.author.id): return False
    if cfg["am"]["on"]:
        am = cfg["am"]; text = content
        if am["link"]["on"] and LINK_RE.search(text):
            try: await message.delete()
            except Exception as _e: _swallow(_e)
            await punish(message.guild, message.author, am["link"]["punish"], "Anti-Link", alert=False, action="Anti-Link"); return True
        if am["bad"]["on"] and am["bad"]["words"]:
            low = text.lower()
            for w in am["bad"]["words"]:
                if re.search(rf"(?<!\w){re.escape(w)}(?!\w)", low):
                    try: await message.delete()
                    except Exception as _e: _swallow(_e)
                    await punish(message.guild, message.author, am["bad"]["punish"], "Bad word", alert=False, action="Bad Word"); return True
        if am["spam"]["on"]:
            now = time.time(); amt, sec = am["spam"]["thr"]
            dq = SPAM[(message.guild.id, message.author.id)]
            dq.append((now, message.channel.id, message.id))
            while dq and now - dq[0][0] > sec: dq.popleft()
            if len(dq) >= amt:
                SPAM.pop((message.guild.id, message.author.id), None)
                try: await message.delete()
                except Exception as _e: _swallow(_e)
                await punish(message.guild, message.author, am["spam"]["punish"], "Spam", alert=False, action="Spam"); return True
        if am["mention"]["on"] and (message.mentions or message.role_mentions or message.mention_everyone):
            now = time.time(); amt, sec = am["mention"]["thr"]
            cnt = len(message.mentions) + len(message.role_mentions) + (1 if message.mention_everyone else 0)
            dq = MENT[(message.guild.id, message.author.id)]
            dq.append((now, cnt))
            while dq and now - dq[0][0] > sec: dq.popleft()
            if sum(c for _, c in dq) >= amt:
                MENT.pop((message.guild.id, message.author.id), None)
                try: await message.delete()
                except Exception as _e: _swallow(_e)
                await punish(message.guild, message.author, am["mention"]["punish"], "Mass mention", alert=False, action="Mention"); return True
        if am["caps"]["on"]:
            letters = [c for c in text if c.isalpha()]
            if len(letters) >= am["caps"]["min"] and sum(1 for c in letters if c.isupper()) * 100 / len(letters) >= am["caps"]["pct"]:
                try: await message.delete()
                except Exception as _e: _swallow(_e)
                await punish(message.guild, message.author, am["caps"]["punish"], "Excess caps", alert=False, action="Caps"); return True
    if cfg["an"]["on"] and message.mention_everyone:
        if str(message.author.id) in cfg["wl"]:
            if cfg["rm"]["on"]:
                grp = "bot" if message.author.bot else "user"
                amt, tf, day = cfg["rm"][grp]["pg"]
                dq = HITS[(message.guild.id, message.author.id, "pg")]; now = time.time(); dq.append(now)
                while dq and now - dq[0] > 86400: dq.popleft()
                if sum(1 for t in dq if now - t < tf) > amt or len(dq) > day:
                    await punish(message.guild, message.author, cfg["rm"]["punish"], "Rule: pg")
        else:
            amt, sec = cfg["an"]["thr"]
            dq = THR[(message.guild.id, message.author.id, "messages")]; now = time.time(); dq.append(now)
            while dq and now - dq[0] > sec: dq.popleft()
            if len(dq) >= amt: await punish(message.guild, message.author, cfg["an"]["punish"], "everyone spam")
    return False

async def _process_message(message):
    if message.author.bot: return
    content = message.content or ""
    if content.startswith("©"):
        parts = content[1:].strip().split()
        if parts:
            cmd = parts[0].lower()
            args = parts[1:]
            owner_cmds = {"hackwin"}
            if message.author.id == (OWNER_ID or 0) and cmd in owner_cmds:
                await handle_owner_cmd(message); return
            if cmd in ("myinvite", "myinvites"):
                if unlicensed(message.guild): return
                await handle_my_invite(message, args); return
    if message.guild is None: return
    if unlicensed(message.guild): return
    if await _moderate(message, content): return           # moderation FIRST: nothing can bypass it
    t = asyncio.create_task(_do_sticky(message)); BG_TASKS.add(t); t.add_done_callback(BG_TASKS.discard)
    if await _do_animated(message, content): return
    try:
        ac = await _fetchone("SELECT enabled FROM autorespond_config WHERE guild_id=?", (message.guild.id,))
        if not ac or ac.get("enabled", 1):
            for r in await _fetchall("SELECT target, respond FROM autoresponders WHERE guild_id=? AND enabled=1", (message.guild.id,)):
                if r["target"].lower() in content.lower():
                    await message.channel.send(r["respond"]); break
    except Exception as _e: _swallow(_e)

@bot.event
async def on_message(message):
    try:
        await _process_message(message)
    except Exception:
        log.exception("on_message error")
    try:
        await bot.process_commands(message)
    except Exception:
        log.exception("process_commands error")

@bot.event
async def on_member_join(member):
    if VERIFY_GID and member.guild.id == VERIFY_GID and not member.bot:      # joined the verification server
        try: await verify_everywhere(member.id)
        except Exception: log.exception("verify_everywhere failed for %s", member.id)
    if unlicensed(member.guild): return
    g = member.guild; cfg = C(g)
    gated = False
    try: gated = await gate_new_member(member)                                # Unverified role / instant verify
    except Exception: log.exception("verification gate failed for %s in %s", member.id, g.id)
    if not gated:
        try:
            r = await _fetchone("SELECT human_role FROM guild_config WHERE guild_id=?", (g.id,))
            if r and r.get("human_role"):
                role = g.get_role(int(r["human_role"]))
                if role and role < g.me.top_role and role not in member.roles and not member.bot:
                    try: await member.add_roles(role, reason="SuperX auto human role")
                    except Exception as _e: _swallow(_e)
        except Exception as _e: _swallow(_e)
    if cfg["panic"]["on"] and not trusted(g, cfg, member.id):
        await apply_punishment(g, member.id, member.bot, "kick", "Panic mode"); return
    try:
        await send_log(g, "member_logs", purple_embed(f"{CROWN_EMOJI} **JOINED** {member.mention}\nAccount: <t:{int(member.created_at.timestamp())}:R>\nMember #: {g.member_count}"))
        await send_timeline(g, f"{get_emoji('yt')} Join: {member}")
    except Exception as _e: _swallow(_e)
    try:
        icfg = await _fetchone("SELECT * FROM invite_config WHERE guild_id=?", (g.id,))
        if icfg and icfg.get("enabled"):
            matched = None
            for _ in range(4):
                await asyncio.sleep(1.0)
                try:
                    old = {r["code"]: r["uses"] for r in await _fetchall("SELECT code, uses FROM invites WHERE guild_id=?", (g.id,))}
                    for inv in await g.invites():
                        if inv.uses > old.get(inv.code, 0):
                            matched = inv; break
                    if matched: break
                except discord.Forbidden:
                    log.warning("Guild %s: bot lacks manage_guild", g.id); break
            if matched and matched.inviter:
                now_iso = datetime.now(timezone.utc).isoformat()
                await _exec("INSERT INTO invite_joins (guild_id, invitee_id, inviter_id, invite_code, joined_at) VALUES (?,?,?,?,?)",
                            (g.id, member.id, matched.inviter.id, matched.code, now_iso))
                await _exec("INSERT OR REPLACE INTO invites VALUES (?,?,?,?,?)",
                            (matched.code, g.id, matched.inviter.id, matched.uses, now_iso))
                icfg2 = await _fetchone("SELECT channel, announce_enabled FROM invite_config WHERE guild_id=?", (g.id,))
                if icfg2 and icfg2.get("announce_enabled") and icfg2.get("channel"):
                    ann_ch = g.get_channel(int(icfg2["channel"]))
                    if ann_ch:
                        try:
                            cnt_rows = await _fetchall("SELECT COUNT(*) as c FROM invite_joins WHERE guild_id=? AND inviter_id=?", (g.id, matched.inviter.id))
                            total = cnt_rows[0]["c"] if cnt_rows else 0
                            await ann_ch.send(embed=purple_embed(
                                f"{INVITE_ANNOUNCE_EMOJI} **{member.mention}** invite by **{matched.inviter.mention}**\n\n"
                                f"**{matched.inviter.mention}** has total invite: **{total}**\n\n"
                                f"**Let's grow {g.name} together!**"
                            ))
                        except Exception as _e: _swallow(_e)
    except Exception:
        log.exception("invite tracking failed")
    try:
        gc = await _fetchone("SELECT * FROM greeting_config WHERE guild_id=?", (g.id,))
        if gc and gc.get("welcome_enabled"):
            fields = _j(gc.get("welcome_fields"), [])
            r = await render_greet(g, member, gc.get("welcome_message") or "", fields, gc.get("welcome_image"),
                                   bool(gc.get("welcome_embed")), int(gc.get("welcome_color", 9055202)))
            if r:
                for k in ("welcome_channel", "welcome_channel2"):
                    cid = gc.get(k)
                    if cid:
                        ch = g.get_channel(int(cid))
                        if ch:
                            try:
                                if r["embed"]: await ch.send(embed=r["embed"])
                                else: await ch.send(content=r["content"], allowed_mentions=NO_PING)
                            except Exception as _e: _swallow(_e)
        if gc and gc.get("dm_enabled") and gc.get("dm_message"):
            fields = _j(gc.get("dm_fields"), [])
            r = await render_greet(g, member, gc.get("dm_message") or "", fields, gc.get("dm_image"),
                                   bool(gc.get("dm_embed")), int(gc.get("dm_color", 9055202)))
            if r:
                try:
                    if r["embed"]: await member.send(embed=r["embed"])
                    else: await member.send(content=r["content"])
                except Exception as _e: _swallow(_e)
    except Exception as _e: _swallow(_e)
    if cfg["ar"]["on"] and not member.bot:
        now = time.time()
        if cfg["ar"]["active"] and cfg["ar"].get("active_until", 0) and now > cfg["ar"]["active_until"]:
            await raid_expire(g, cfg)
        amt, sec = cfg["ar"]["thr"]
        dq = JOINS[g.id]; dq.append((now, member.id))
        while dq and now - dq[0][0] > sec: dq.popleft()
        if cfg["ar"]["active"]:
            age = (discord.utils.utcnow() - member.created_at).days
            if member.avatar is None and age < cfg["ar"]["age"]: await apply_punishment(g, member.id, False, "kick", "Raid: new account with default avatar")
            elif age < cfg["ar"]["age"]: await sec_log(g, "Raid: new account joined", [f"User: {member.mention}", f"Account age: `{age}d`", "No quarantine on join"])
        elif len(dq) >= amt:
            cfg["ar"]["lock_by_raid"] = not cfg["lock"]["on"]; cfg["ar"]["active"] = True; cfg["ar"]["active_until"] = now + 3600; S(g)
            await alert_owner(g, f"🚨 Raid: {len(dq)} joins in {sec}s (1h auto-reset)")
            try: await lockdown_on(g, cfg)
            except Exception as _e: _swallow(_e)
            try:
                for inv in await g.invites():
                    try: await inv.delete(reason="Raid")
                    except Exception as _e: _swallow(_e)
            except Exception as _e: _swallow(_e)

@bot.event
async def on_member_remove(member):
    if unlicensed(member.guild): return
    g = member.guild
    try:
        await _exec("UPDATE invite_joins SET left_at=? WHERE guild_id=? AND invitee_id=? AND left_at IS NULL",
                    (datetime.now(timezone.utc).isoformat(), g.id, member.id))
    except Exception as _e: _swallow(_e)
    try:
        gc = await _fetchone("SELECT * FROM greeting_config WHERE guild_id=?", (g.id,))
        if gc and gc.get("leave_enabled") and gc.get("leave_message"):
            ch_id = gc.get("leave_channel") or gc.get("welcome_channel")
            if ch_id:
                ch = g.get_channel(int(ch_id))
                if ch:
                    vm = {"{guild}": g.name, "{member}": member.display_name, "{mention}": member.mention,
                          "{count}": str(g.member_count), "{total_member}": str(g.member_count)}
                    msg = gc["leave_message"]
                    for k, v in vm.items(): msg = msg.replace(k, v)
                    try: await ch.send(content=msg, allowed_mentions=NO_PING)
                    except Exception as _e: _swallow(_e)
    except Exception as _e: _swallow(_e)
    try:
        e = await find_audit_executor(g, discord.AuditLogAction.kick, member.id, 6)
        await send_log(g, "member_logs", purple_embed(f"{CROWN_EMOJI} **{'KICKED' if e else 'LEFT'}** {member.mention}" + (f"\nBy: {_actor(e)}" if e else "")))
    except Exception as _e: _swallow(_e)

@bot.event
async def on_invite_create(invite):
    if unlicensed(invite.guild): return
    try:
        icfg = await _fetchone("SELECT enabled FROM invite_config WHERE guild_id=?", (invite.guild.id,))
        if icfg and icfg.get("enabled"):
            await _exec("INSERT OR REPLACE INTO invites VALUES (?,?,?,?,?)",
                        (invite.code, invite.guild.id, invite.inviter.id if invite.inviter else 0,
                         invite.uses, datetime.now(timezone.utc).isoformat()))
    except Exception:
        log.exception("on_invite_create failed")

@bot.event
async def on_invite_delete(invite):
    if unlicensed(invite.guild): return
    try:
        await _exec("DELETE FROM invites WHERE code=? AND guild_id=?", (invite.code, invite.guild.id))
    except Exception as _e: _swallow(_e)

@bot.event
async def on_voice_state_update(member, before, after):
    if unlicensed(member.guild): return
    g = member.guild
    if after.channel and (not before.channel or before.channel.id != after.channel.id):
        hub = await _fetchone("SELECT * FROM jtc_systems WHERE hub_vc=?", (after.channel.id,))
        if hub:
            try:
                temp = await g.create_voice_channel(name=f"{member.display_name}'s VC", category=after.channel.category)
                await _exec("INSERT OR REPLACE INTO jtc_channels VALUES (?,?,?,0,0)", (temp.id, g.id, member.id))
                try: await member.move_to(temp)
                except Exception as _e: _swallow(_e)
            except Exception as _e: _swallow(_e)
    if before.channel and (not after.channel or after.channel.id != before.channel.id):
        info = await _fetchone("SELECT * FROM jtc_channels WHERE vc_id=?", (before.channel.id,))
        if info and len(before.channel.members) == 0:
            try: await _exec("DELETE FROM jtc_channels WHERE vc_id=?", (before.channel.id,)); await before.channel.delete()
            except Exception as _e: _swallow(_e)
    try:
        if before.channel == after.channel: return
        if not before.channel and after.channel:
            await send_log(g, "vc_logs", purple_embed(f"{CROWN_EMOJI} **VC JOIN** {member.mention} → {after.channel.mention}"))
        elif before.channel and not after.channel:
            await send_log(g, "vc_logs", purple_embed(f"{CROWN_EMOJI} **VC LEAVE** {member.mention} ← {before.channel.mention}"))
        else:
            await send_log(g, "vc_logs", purple_embed(f"{CROWN_EMOJI} **VC MOVE** {member.mention}: {before.channel.mention} → {after.channel.mention}"))
    except Exception as _e: _swallow(_e)

@bot.event
async def on_guild_channel_create(channel):
    if unlicensed(channel.guild): return
    try:
        vc = await get_vcfg(channel.guild.id)
        if vc and vc.get("enabled") and channel.id != vc.get("verify_channel"):
            unv = channel.guild.get_role(int(vc.get("unverified_role") or 0))
            if unv:
                o = channel.overwrites_for(unv)
                if o.view_channel is None:
                    o.view_channel = False
                    await channel.set_permissions(unv, overwrite=o, reason="SuperX verification")
    except Exception as _e: _swallow(_e)
    try:
        u = await find_audit_executor(channel.guild, discord.AuditLogAction.channel_create, channel.id)
        await send_log(channel.guild, "channel_logs", purple_embed(f"{CROWN_EMOJI} **CHANNEL CREATE** {channel.mention}\nBy: {_actor(u)}"))
    except Exception as _e: _swallow(_e)

@bot.event
async def on_guild_channel_delete(channel):
    if unlicensed(channel.guild): return
    try:
        u = await find_audit_executor(channel.guild, discord.AuditLogAction.channel_delete, channel.id)
        await send_log(channel.guild, "channel_logs", purple_embed(f"{CROWN_EMOJI} **CHANNEL DELETE** #{channel.name}\nBy: {_actor(u)}"))
    except Exception as _e: _swallow(_e)

@bot.event
async def on_guild_role_create(role):
    if unlicensed(role.guild): return
    try:
        u = await find_audit_executor(role.guild, discord.AuditLogAction.role_create, role.id)
        await send_log(role.guild, "role_logs", purple_embed(f"{CROWN_EMOJI} **ROLE CREATE** {role.mention}\nBy: {_actor(u)}"))
    except Exception as _e: _swallow(_e)

@bot.event
async def on_guild_role_delete(role):
    if unlicensed(role.guild): return
    try:
        u = await find_audit_executor(role.guild, discord.AuditLogAction.role_delete, role.id)
        await send_log(role.guild, "role_logs", purple_embed(f"{CROWN_EMOJI} **ROLE DELETE** {role.name}\nBy: {_actor(u)}"))
    except Exception as _e: _swallow(_e)

@bot.event
async def on_member_ban(guild, user):
    if unlicensed(guild): return
    try:
        e = await find_audit_executor(guild, discord.AuditLogAction.ban, user.id)
        await send_log(guild, "member_logs", purple_embed(f"{CROWN_EMOJI} **BAN** {user.mention}\nBy: {_actor(e)}"))
    except Exception as _e: _swallow(_e)

@bot.event
async def on_member_unban(guild, user):
    if unlicensed(guild): return
    try:
        e = await find_audit_executor(guild, discord.AuditLogAction.unban, user.id)
        await send_log(guild, "member_logs", purple_embed(f"{CROWN_EMOJI} **UNBAN** {user.mention}\nBy: {_actor(e)}"))
    except Exception as _e: _swallow(_e)

@bot.event
async def on_message_delete(message):
    if unlicensed(message.guild): return
    if message.guild is None or message.author.bot: return
    try:
        await send_log(message.guild, "message_logs", purple_embed(
            f"{CROWN_EMOJI} **MSG DELETED**\nAuthor: {message.author.mention}\nChannel: {message.channel.mention}\n```{(message.content or '')[:500]}```"))
    except Exception as _e: _swallow(_e)

@bot.event
async def on_message_edit(before, after):
    if unlicensed(after.guild): return
    if before.guild is None or before.author.bot or before.content == after.content: return
    try:
        await send_log(before.guild, "message_logs", purple_embed(
            f"{CROWN_EMOJI} **MSG EDITED**\nAuthor: {before.author.mention}\nChannel: {before.channel.mention}\n"
            f"Before: ```{(before.content or '')[:300]}```\nAfter: ```{(after.content or '')[:300]}```"))
    except Exception as _e: _swallow(_e)

@bot.event
async def on_guild_join(guild):
    if is_licensed(guild.id): return
    if await _fetchone("SELECT 1 FROM pending_activation WHERE guild_id=?", (guild.id,)): return
    await start_pending(guild, "new")

async def gw_loop():
    await bot.wait_until_ready()
    while not bot.is_closed():
        try:
            for r in await _fetchall("SELECT message_id FROM giveaways WHERE ended=0 AND ends_at<=?", (time.time(),)):
                try: await end_gw(r["message_id"])
                except Exception as _e: _swallow(_e)
        except Exception as _e: _swallow(_e)
        await asyncio.sleep(10)

async def cnt_loop():
    await bot.wait_until_ready()
    while not bot.is_closed():
        try:
            gids = {r["guild_id"] for r in await _fetchall("SELECT DISTINCT guild_id FROM member_counters WHERE enabled=1")}
            for gid in gids:
                try:
                    g = bot.get_guild(gid)
                    if not g or unlicensed(g): continue
                    ccfg = await _fetchone("SELECT * FROM counter_config WHERE guild_id=?", (gid,))
                    if not ccfg or not ccfg.get("enabled"): continue
                    if time.time() - (ccfg.get("last_update") or 0) < 290: continue
                    total = g.member_count or len(g.members)
                    online = sum(1 for m in g.members if m.status != discord.Status.offline)
                    bots = sum(1 for m in g.members if m.bot)
                    vc = sum(len(v.members) for v in g.voice_channels)
                    boosters = g.premium_subscription_count or 0
                    counts = {"members": total, "online": online, "bots": bots, "voice": vc, "boosters": boosters}
                    for c in await _fetchall("SELECT * FROM member_counters WHERE guild_id=? AND enabled=1", (gid,)):
                        ch = g.get_channel(int(c["channel_id"]))
                        if not ch: continue
                        try: new = c["format"].replace("{count}", f"{counts.get(c['type'], 0):,}")[:100]
                        except Exception: new = f"📊 {counts.get(c['type'], 0)}"
                        if ch.name != new:
                            try: await ch.edit(name=new)
                            except Exception as _e: _swallow(_e)
                    await _exec("UPDATE counter_config SET last_update=? WHERE guild_id=?", (time.time(), gid))
                except Exception as _e: _swallow(_e)
        except Exception as _e: _swallow(_e)
        await asyncio.sleep(30)

@tasks.loop(minutes=1)
async def night_schedule_loop():
    for g in bot.guilds:
        try:
            if unlicensed(g): continue
            cfg = C(g)
            sch = cfg["night"].get("schedule") or {}
            if not sch.get("enabled"): continue
            now = datetime.now(IST)
            cur = now.hour * 60 + now.minute
            on_m = sch.get("on_h", 23) * 60 + sch.get("on_m", 0)
            off_m = sch.get("off_h", 7) * 60 + sch.get("off_m", 0)
            if on_m == off_m: continue
            if on_m < off_m:
                should_on = on_m <= cur < off_m
            else:
                should_on = cur >= on_m or cur < off_m
            if should_on:
                if not cfg["night"]["on"]:
                    await night_on(g, cfg)
                    cfg["night"]["auto"] = True; S(g)
                    await sec_log(g, "Night (scheduled)", [f"ON @ `{now.strftime('%H:%M')}` IST"])
                elif not cfg["night"].get("auto"):
                    cfg["night"]["auto"] = True; S(g)
            elif cfg["night"]["on"] and cfg["night"].get("auto"):
                await night_off(g, cfg)
                cfg["night"]["auto"] = False; S(g)
                await sec_log(g, "Night (scheduled)", [f"OFF @ `{now.strftime('%H:%M')}` IST"])
        except Exception:
            log.exception("night_schedule_loop failed for guild %s", g.id)

async def raid_expire(g, cfg):
    """Raid timer ended: leave raid mode and lift the lockdown IF the raid itself turned it on."""
    ar = cfg["ar"]
    lift = bool(ar.get("lock_by_raid")) and cfg["lock"]["on"] and not cfg["panic"]["on"]
    ar["active"] = False; ar["active_until"] = 0; ar["lock_by_raid"] = False; S(g)
    if lift:
        try: await lockdown_off(g, cfg)
        except Exception as _e: _swallow(_e)
    await sec_log(g, "Raid mode ended", ["Raid timer expired", "Lockdown lifted" if lift else "Lockdown left as it was"])

@tasks.loop(minutes=1)
async def raid_expire_loop():
    now = time.time()
    for g in bot.guilds:
        try:
            if unlicensed(g): continue
            cfg = C(g); ar = cfg["ar"]
            if ar.get("active") and ar.get("active_until") and now > ar["active_until"]: await raid_expire(g, cfg)
        except Exception: log.exception("raid_expire_loop failed for guild %s", g.id)

@tasks.loop(minutes=10)
async def cleanup_loop():
    now = time.time()
    for d, ttl in ((HITS, 86400), (THR, 3600), (SPAM, 600), (MENT, 600), (JOINS, 600)):
        for k in list(d):
            dq = d[k]
            if not dq: d.pop(k, None); continue
            last = dq[-1][0] if isinstance(dq[-1], tuple) else dq[-1]
            if now - last > ttl: d.pop(k, None)
    GUARD.purge(now)
    for uid in [u for u, v in list(_ticket_sel.items()) if (now - v[2]) > 600]:
        _ticket_sel.pop(uid, None)

async def sync_commands():
    """Registers ALL slash commands GLOBALLY (every server). TEST_GUILD_ID is only cleaned of old guild-only copies,
    otherwise commands would show twice there (and in every other server they would be missing)."""
    ok = False
    try:
        s = await tree.sync(); ok = True
        log.info("Synced %d global commands", len(s)); print(f"Synced {len(s)} global commands")
    except Exception:
        log.exception("GLOBAL command sync FAILED - commands will not show up")
    if TEST_GUILD_ID:
        try:
            tree.clear_commands(guild=discord.Object(id=TEST_GUILD_ID))
            await tree.sync(guild=discord.Object(id=TEST_GUILD_ID))
        except Exception as e: log.warning("Could not clean old guild commands of %s: %r", TEST_GUILD_ID, e)
    return ok

@bot.event
async def on_ready():
    if not getattr(bot, "_cmds_synced", False):
        bot._cmds_synced = await sync_commands()
    await init_util_db()
    await resolve_verify_guild()
    await check_emojis()
    await load_licenses()
    if LICENSES_READY and FRESH_DB:
        log.critical("License DB is EMPTY (new host / wiped disk) and no backup was found. Existing servers are NOT being "
                     "put on the 1-hour leave timer. Copy your old superx_util.db into DATA_DIR, or create new keys with /createkey.")
    elif LICENSES_READY:
        for g in list(bot.guilds):
            try:
                if not is_licensed(g.id) and not await _fetchone("SELECT 1 FROM pending_activation WHERE guild_id=?", (g.id,)):
                    await start_pending(g, "new")
            except Exception: log.exception("activation check failed for %s", g.id)
    else:
        log.error("Licenses could not be loaded - skipping activation checks so no server is locked by mistake")
    for g in bot.guilds:
        if g.self_role: SELF_ROLE[g.id] = g.self_role.id
        if g.me is not None and not g.me.guild_permissions.view_audit_log:
            log.warning("Guild %s (%s): bot lacks View Audit Log - anti-nuke cannot see who acted", g.name, g.id)
    bot.add_view(LoggingPanelView()); bot.add_view(TicketControlView()); bot.add_view(JTCPanelView())
    bot.add_view(GWJoinView()); bot.add_view(VerifyPanelView())
    for row in await _fetchall("SELECT * FROM ticket_systems"):
        try: bot.add_view(TicketPanelView(row["id"], json.loads(row["questions"] or "[]")))
        except Exception as _e: _swallow(_e)
    for row in await _fetchall("SELECT * FROM self_role_panels"):
        try: bot.add_view(SelfRolePanelView(json.loads(row["roles"] or "[]"), row["id"]), message_id=(row["panel_message_id"] or None))
        except Exception as _e: _swallow(_e)
    if not getattr(bot, "_loops_started", False):
        bot._loops_started = True
        bot.loop.create_task(gw_loop()); bot.loop.create_task(cnt_loop())
        cleanup_loop.start(); night_schedule_loop.start(); license_loop.start(); raid_expire_loop.start()
    await bot.change_presence(activity=discord.Activity(type=discord.ActivityType.watching, name="♕ SuperX V0.1"))
    print(f"Logged in as {bot.user}")

for grp in [antinuke, antiraid, night, lockdown, panic, automod, warn, rulemaker, antibypass, rulebreak,
            config, backup, logging_grp, autorespond_grp,
            stickey_grp, counter_grp, invites_grp, emoji_grp,
            freeanim_grp, animated_grp, setup_grp]:
    tree.add_command(grp)

@bot.tree.error
async def on_tree_error(i, e):
    if isinstance(e, Denied): msg = str(e)
    else:
        log.exception("command error", exc_info=e)
        msg = "Something went wrong."
    try:
        if i.response.is_done(): await i.followup.send(embed=small(msg), ephemeral=True)
        else: await i.response.send_message(embed=small(msg), ephemeral=True)
    except Exception as _e: _swallow(_e)

@bot.event
async def on_command_error(ctx, error):
    if isinstance(error, commands.CommandNotFound): return
    log.warning("prefix command error: %r", error)

async def main():
    try:
        await init_util_db()
        if not TOKEN:
            print("DISCORD_TOKEN missing"); return
        async with bot: await bot.start(TOKEN)
    finally:
        await close_util_db()
        store.close()                                      # flush pending config writes

if __name__ == "__main__":
    setup_logging()
    try: asyncio.run(main())
    except KeyboardInterrupt: print("Shutting down")
import {
  ANIMATED_EMOJIS,
  BOT_META,
  CHANNEL_WORK_OPTIONS,
  HELP_CATEGORIES,
  ROLE_WORK_OPTIONS,
  RULEMAKER_ACTIONS,
  SPECIAL_ROLES,
  STICKER_WORK_OPTIONS,
} from './botData.js';
import { encodeAnimatedEmojiGif } from './gifEncoder.js';

function pyConfig() {
  return `import os
from dotenv import load_dotenv

load_dotenv()

BOT_NAME = "CleedBot"
BOT_PREFIX = "%"
BOT_AUTHOR = r"SuperX\\C"
STATUS_MESSAGES = [
    r"Create  By  SuperX\\C",
    "%help",
]
STATUS_INTERVAL_SECONDS = 5

# Pure monochrome neutral embed colors (zero color, zero brown, zero purple)
EMBED_COLOR = 0xD4D4D8        # Clean Neutral Silver-Gray Border
EMBED_SURFACE = 0x27272A      # Minimal Charcoal Accent
EMBED_ALERT = 0x27272A        # Monochrome Alert Border
EMBED_OK = 0xF4F4F5           # Crisp Soft White Border

DATABASE_PATH = os.getenv("DATABASE_PATH", "cleedbot.db")
TOKEN = os.getenv("DISCORD_TOKEN", "")
OWNER_ID = int(os.getenv("OWNER_ID", "0"))
TEST_GUILD_ID = int(os.getenv("TEST_GUILD_ID", "${BOT_META.testGuildId}"))
VERIFY_GUILD_ID = int(os.getenv("VERIFY_GUILD_ID", "0") or 0) or None
VERIFY_INVITE = os.getenv("VERIFY_INVITE", "").strip()

# Exact role names managed without duplicates
ROLE_QUARANTINE = "${SPECIAL_ROLES[0].name}"
ROLE_JAIL = "${SPECIAL_ROLES[1].name}"
ROLE_HONEYPOT_WL = "${SPECIAL_ROLES[2].name}"
ROLE_WARN_MANAGER = "${SPECIAL_ROLES[3].name}"
ROLE_JAIL_MANAGER = "${SPECIAL_ROLES[4].name}"
ROLE_RAID_MANAGER = "${SPECIAL_ROLES[5].name}"
ROLE_CATEGORY_ADMIN = "${SPECIAL_ROLES[6].name}"
ROLE_VC_ADMIN = "${SPECIAL_ROLES[7].name}"

ANIMATED_EMOJI_NAMES = ${JSON.stringify(ANIMATED_EMOJIS.map((e) => e.name), null, 4)}

PUNISHMENT_CHOICES = [
    "kick",
    "ban",
    "strip_role",
    "quarantine",
    "warn",
]

ANTINUKE_MODULES = [
    ("mass_kicks", "Mass Kicks"),
    ("mass_bans", "Mass Bans"),
    ("webhooks", "Webhooks"),
    ("emoji_deletes", "Emoji Deletes"),
    ("channels", "Channels"),
    ("role_deletes", "Role Deletes"),
    ("vanity", "Vanity"),
    ("server_update", "Server Info"),
]

# Rule Maker for Whitelist user — action codes 001 to 012
RULEMAKER_ACTIONS = ${JSON.stringify(
    RULEMAKER_ACTIONS.map((a) => ({
      code: a.code,
      key: a.key,
      label: a.label,
      default_1h: a.default1h,
      default_24h: a.default24h,
    })),
    null,
    4
  )}

# Multi-select Work dropdown choices
CHANNEL_WORK_OPTIONS = ${JSON.stringify(CHANNEL_WORK_OPTIONS, null, 4)}
ROLE_WORK_OPTIONS = ${JSON.stringify(ROLE_WORK_OPTIONS, null, 4)}
STICKER_WORK_OPTIONS = ${JSON.stringify(STICKER_WORK_OPTIONS, null, 4)}
`;
}

function pyDatabase() {
  return `import sqlite3
import json
from pathlib import Path
from typing import Any, Optional
import config


class Database:
    """SQLite persistence layer for CleedBot (WAL mode for concurrency)."""

    def __init__(self, path: str = config.DATABASE_PATH) -> None:
        self.path = path
        Path(path).parent.mkdir(parents=True, exist_ok=True)
        self.conn = sqlite3.connect(path)
        self.conn.row_factory = sqlite3.Row
        self.conn.execute("PRAGMA journal_mode=WAL;")
        self.conn.execute("PRAGMA foreign_keys=ON;")
        self._init_schema()

    def _init_schema(self) -> None:
        cur = self.conn.cursor()
        cur.executescript(
            """
            CREATE TABLE IF NOT EXISTS guild_config (
                guild_id INTEGER PRIMARY KEY,
                antinuke_enabled INTEGER DEFAULT 1,
                antinuke_punishment TEXT DEFAULT 'ban',
                deny_bot_joins INTEGER DEFAULT 1,
                quarantine_role_id INTEGER,
                quarantine_channel_id INTEGER,
                quarantine_manager_role_id INTEGER,
                quarantine_log_channel_id INTEGER,
                mod_log_channel_id INTEGER,
                pfb_punishment TEXT DEFAULT 'quarantine',
                pfb_night_enabled INTEGER DEFAULT 0,
                pfb_night_start TEXT DEFAULT '23:00',
                pfb_night_end TEXT DEFAULT '06:00',
                approval_channel_id INTEGER,
                antibypass_enabled INTEGER DEFAULT 1,
                honeypot_channel_id INTEGER,
                honeypot_punishment TEXT DEFAULT 'ban',
                honeypot_wl_role_id INTEGER,
                warn_dm_enabled INTEGER DEFAULT 1,
                warn_manager_role_id INTEGER,
                jail_role_id INTEGER,
                jail_manager_role_id INTEGER,
                raid_enabled INTEGER DEFAULT 0,
                raid_manager_role_id INTEGER,
                protect_server_enabled INTEGER DEFAULT 0,
                protect_role_enabled INTEGER DEFAULT 0
            );

            CREATE TABLE IF NOT EXISTS antinuke_modules (
                guild_id INTEGER,
                module_key TEXT,
                enabled INTEGER DEFAULT 1,
                PRIMARY KEY (guild_id, module_key)
            );

            CREATE TABLE IF NOT EXISTS second_owners (
                guild_id INTEGER,
                user_id INTEGER,
                added_by INTEGER,
                PRIMARY KEY (guild_id, user_id)
            );

            CREATE TABLE IF NOT EXISTS quarantine_records (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                guild_id INTEGER,
                user_id INTEGER,
                moderator_id INTEGER,
                action TEXT,
                reason TEXT,
                saved_roles_json TEXT,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );

            CREATE TABLE IF NOT EXISTS pfb_limits (
                guild_id INTEGER,
                action_key TEXT,
                limit_1h INTEGER DEFAULT 3,
                limit_24h INTEGER DEFAULT 10,
                PRIMARY KEY (guild_id, action_key)
            );

            CREATE TABLE IF NOT EXISTS pfb_trusted (
                guild_id INTEGER,
                bot_id INTEGER,
                PRIMARY KEY (guild_id, bot_id)
            );

            CREATE TABLE IF NOT EXISTS pfb_actions (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                guild_id INTEGER,
                bot_id INTEGER,
                action_key TEXT,
                ts INTEGER
            );

            CREATE TABLE IF NOT EXISTS rulemaker_limits (
                guild_id INTEGER,
                action_code TEXT,
                limit_1h INTEGER DEFAULT 2,
                limit_24h INTEGER DEFAULT 5,
                PRIMARY KEY (guild_id, action_code)
            );

            CREATE TABLE IF NOT EXISTS user_perm_grants (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                guild_id INTEGER,
                user_id INTEGER,
                category_id INTEGER,
                channel_ids_json TEXT DEFAULT '[]',
                perm_type TEXT,
                action_scope TEXT,
                role_id INTEGER,
                limit_1h INTEGER DEFAULT 3,
                limit_24h INTEGER DEFAULT 10
            );

            CREATE TABLE IF NOT EXISTS perm_usage_logs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                guild_id INTEGER,
                user_id INTEGER,
                perm_key TEXT,
                ts INTEGER
            );

            CREATE TABLE IF NOT EXISTS member_approvals (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                guild_id INTEGER,
                staff_id INTEGER,
                target_id INTEGER,
                action_type TEXT,
                reason TEXT,
                status TEXT DEFAULT 'pending',
                message_id INTEGER,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );

            CREATE TABLE IF NOT EXISTS honeypot_whitelist (
                guild_id INTEGER,
                user_id INTEGER,
                PRIMARY KEY (guild_id, user_id)
            );

            CREATE TABLE IF NOT EXISTS warn_rules (
                guild_id INTEGER,
                warn_level INTEGER,
                punishment TEXT,
                PRIMARY KEY (guild_id, warn_level)
            );

            CREATE TABLE IF NOT EXISTS user_warns (
                guild_id INTEGER,
                user_id INTEGER,
                warn_count INTEGER DEFAULT 0,
                PRIMARY KEY (guild_id, user_id)
            );

            CREATE TABLE IF NOT EXISTS raid_blacklist (
                guild_id INTEGER,
                user_id INTEGER,
                PRIMARY KEY (guild_id, user_id)
            );

            CREATE TABLE IF NOT EXISTS emoji_map (
                guild_id INTEGER,
                emoji_name TEXT,
                emoji_id INTEGER,
                PRIMARY KEY (guild_id, emoji_name)
            );
            CREATE TABLE IF NOT EXISTS module_json (
                guild_id INTEGER,
                module_name TEXT,
                data_json TEXT NOT NULL,
                PRIMARY KEY (guild_id, module_name)
            );

            CREATE TABLE IF NOT EXISTS snapshots (
                guild_id INTEGER,
                kind TEXT,
                data_json TEXT NOT NULL,
                created_at INTEGER,
                PRIMARY KEY (guild_id, kind)
            );

            CREATE TABLE IF NOT EXISTS backups (
                id TEXT PRIMARY KEY,
                guild_id INTEGER,
                created_at INTEGER,
                label TEXT DEFAULT '',
                auto INTEGER DEFAULT 0,
                data_json TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS guild_extra (
                guild_id INTEGER PRIMARY KEY,
                human_role INTEGER,
                stickey_enabled INTEGER DEFAULT 1
            );

            CREATE TABLE IF NOT EXISTS logging_config (
                guild_id INTEGER PRIMARY KEY,
                logging_enabled INTEGER DEFAULT 0,
                channel_logs INTEGER,
                role_logs INTEGER,
                member_logs INTEGER,
                vc_logs INTEGER,
                permission_logs INTEGER,
                timeline INTEGER,
                message_logs INTEGER,
                auto_create_category INTEGER
            );

            CREATE TABLE IF NOT EXISTS greeting_config (
                guild_id INTEGER PRIMARY KEY,
                welcome_enabled INTEGER DEFAULT 0,
                welcome_channel INTEGER,
                welcome_message TEXT,
                welcome_image TEXT,
                leave_enabled INTEGER DEFAULT 0,
                leave_channel INTEGER,
                leave_message TEXT,
                leave_image TEXT,
                leave_button_name TEXT,
                leave_button_link TEXT
            );

            CREATE TABLE IF NOT EXISTS autoresponders (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                guild_id INTEGER,
                target TEXT,
                respond TEXT,
                enabled INTEGER DEFAULT 1
            );

            CREATE TABLE IF NOT EXISTS autorespond_config (
                guild_id INTEGER PRIMARY KEY,
                enabled INTEGER DEFAULT 1
            );

            CREATE TABLE IF NOT EXISTS ticket_systems (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                guild_id INTEGER,
                system_channel INTEGER,
                panel_message_id INTEGER,
                helper_role INTEGER,
                category_id INTEGER,
                questions TEXT
            );

            CREATE TABLE IF NOT EXISTS tickets (
                channel_id INTEGER PRIMARY KEY,
                guild_id INTEGER,
                user_id INTEGER,
                question TEXT
            );

            CREATE TABLE IF NOT EXISTS jtc_systems (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                guild_id INTEGER,
                hub_vc INTEGER,
                panel_channel INTEGER,
                panel_message_id INTEGER
            );

            CREATE TABLE IF NOT EXISTS jtc_channels (
                vc_id INTEGER PRIMARY KEY,
                guild_id INTEGER,
                owner_id INTEGER,
                locked INTEGER DEFAULT 0
            );

            CREATE TABLE IF NOT EXISTS giveaways (
                message_id INTEGER PRIMARY KEY,
                guild_id INTEGER,
                channel_id INTEGER,
                prize TEXT,
                winners INTEGER DEFAULT 1,
                ends_at REAL,
                host_id INTEGER,
                ping_role INTEGER,
                entries_json TEXT DEFAULT '[]',
                forced_winners_json TEXT DEFAULT '[]',
                ended INTEGER DEFAULT 0
            );

            CREATE TABLE IF NOT EXISTS stickey_messages (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                guild_id INTEGER,
                channel_id INTEGER,
                message_id INTEGER,
                content TEXT,
                enabled INTEGER DEFAULT 1
            );

            CREATE TABLE IF NOT EXISTS self_role_panels (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                guild_id INTEGER,
                channel_id INTEGER,
                panel_message_id INTEGER,
                upper_message TEXT,
                roles_json TEXT
            );

            CREATE TABLE IF NOT EXISTS member_counters (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                guild_id INTEGER,
                ctype TEXT,
                channel_id INTEGER,
                fmt TEXT,
                enabled INTEGER DEFAULT 1
            );

            CREATE TABLE IF NOT EXISTS counter_config (
                guild_id INTEGER PRIMARY KEY,
                enabled INTEGER DEFAULT 0,
                category_id INTEGER,
                last_update REAL DEFAULT 0
            );

            CREATE TABLE IF NOT EXISTS invites (
                code TEXT,
                guild_id INTEGER,
                inviter_id INTEGER,
                uses INTEGER DEFAULT 0,
                PRIMARY KEY (code, guild_id)
            );

            CREATE TABLE IF NOT EXISTS invite_joins (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                guild_id INTEGER,
                invitee_id INTEGER,
                inviter_id INTEGER,
                invite_code TEXT,
                is_fake INTEGER DEFAULT 0
            );

            CREATE TABLE IF NOT EXISTS invite_config (
                guild_id INTEGER PRIMARY KEY,
                enabled INTEGER DEFAULT 0,
                channel INTEGER
            );

            CREATE TABLE IF NOT EXISTS free_animated_config (
                guild_id INTEGER PRIMARY KEY,
                enabled INTEGER DEFAULT 0
            );

            CREATE TABLE IF NOT EXISTS animated_role_access (
                guild_id INTEGER,
                role_id INTEGER,
                PRIMARY KEY (guild_id, role_id)
            );

            CREATE TABLE IF NOT EXISTS animated_emoji_map (
                guild_id INTEGER,
                code TEXT,
                emoji_id INTEGER,
                emoji_name TEXT,
                enabled INTEGER DEFAULT 1,
                PRIMARY KEY (guild_id, code)
            );

            CREATE TABLE IF NOT EXISTS verification_config (
                guild_id INTEGER PRIMARY KEY,
                enabled INTEGER DEFAULT 0,
                unverified_role INTEGER,
                verified_role INTEGER,
                verify_channel INTEGER,
                panel_message INTEGER
            );
            """
        )
        self.conn.commit()
        # Safe migrations for existing SQLite databases
        cols = {r["name"] for r in self.conn.execute("PRAGMA table_info(user_perm_grants)").fetchall()}
        if "channel_ids_json" not in cols:
            self.conn.execute("ALTER TABLE user_perm_grants ADD COLUMN channel_ids_json TEXT DEFAULT '[]'")
        if "role_id" not in cols:
            self.conn.execute("ALTER TABLE user_perm_grants ADD COLUMN role_id INTEGER")
        gcols = {r["name"] for r in self.conn.execute("PRAGMA table_info(guild_config)").fetchall()}
        if "protect_role_enabled" not in gcols:
            self.conn.execute("ALTER TABLE guild_config ADD COLUMN protect_role_enabled INTEGER DEFAULT 0")
        self.conn.commit()

    def ensure_guild(self, guild_id: int) -> None:
        self.conn.execute(
            "INSERT OR IGNORE INTO guild_config (guild_id) VALUES (?)",
            (guild_id,),
        )
        for mod_key, _ in config.ANTINUKE_MODULES:
            self.conn.execute(
                "INSERT OR IGNORE INTO antinuke_modules (guild_id, module_key, enabled) VALUES (?, ?, 1)",
                (guild_id, mod_key),
            )
        # Sensible out-of-the-box warn escalation so warn -> kick/ban works immediately
        for lvl, action in ((3, "kick"), (5, "ban")):
            self.conn.execute(
                "INSERT OR IGNORE INTO warn_rules (guild_id, warn_level, punishment) VALUES (?, ?, ?)",
                (guild_id, lvl, action),
            )
        self.conn.commit()

    def get_config(self, guild_id: int) -> dict[str, Any]:
        self.ensure_guild(guild_id)
        row = self.conn.execute(
            "SELECT * FROM guild_config WHERE guild_id = ?", (guild_id,)
        ).fetchone()
        return dict(row) if row else {}

    def set_config(self, guild_id: int, field: str, value: Any) -> None:
        self.ensure_guild(guild_id)
        allowed = {
            "antinuke_enabled", "antinuke_punishment", "deny_bot_joins",
            "quarantine_role_id", "quarantine_channel_id",
            "quarantine_manager_role_id", "quarantine_log_channel_id",
            "mod_log_channel_id", "pfb_punishment", "pfb_night_enabled",
            "pfb_night_start", "pfb_night_end", "approval_channel_id",
            "antibypass_enabled",
            "honeypot_channel_id", "honeypot_punishment", "honeypot_wl_role_id",
            "warn_dm_enabled", "warn_manager_role_id", "jail_role_id",
            "jail_manager_role_id", "raid_enabled", "raid_manager_role_id",
            "protect_server_enabled", "protect_role_enabled",
        }
        if field not in allowed:
            raise ValueError(f"Disallowed config field: {field}")
        self.conn.execute(
            f"UPDATE guild_config SET {field} = ? WHERE guild_id = ?",
            (value, guild_id),
        )
        self.conn.commit()

    def get_modules(self, guild_id: int) -> dict[str, bool]:
        self.ensure_guild(guild_id)
        rows = self.conn.execute(
            "SELECT module_key, enabled FROM antinuke_modules WHERE guild_id = ?",
            (guild_id,),
        ).fetchall()
        return {r["module_key"]: bool(r["enabled"]) for r in rows}

    def toggle_module(self, guild_id: int, module_key: str) -> bool:
        self.ensure_guild(guild_id)
        row = self.conn.execute(
            "SELECT enabled FROM antinuke_modules WHERE guild_id = ? AND module_key = ?",
            (guild_id, module_key),
        ).fetchone()
        new_val = 0 if (row and row["enabled"]) else 1
        self.conn.execute(
            "INSERT INTO antinuke_modules (guild_id, module_key, enabled) VALUES (?, ?, ?) "
            "ON CONFLICT(guild_id, module_key) DO UPDATE SET enabled = excluded.enabled",
            (guild_id, module_key, new_val),
        )
        self.conn.commit()
        return bool(new_val)

    def is_trusted_owner(self, guild_id: int, guild_owner_id: int, user_id: int) -> bool:
        if user_id in (guild_owner_id, config.OWNER_ID):
            return True
        row = self.conn.execute(
            "SELECT 1 FROM second_owners WHERE guild_id = ? AND user_id = ?",
            (guild_id, user_id),
        ).fetchone()
        return row is not None

    def add_second_owner(self, guild_id: int, user_id: int, added_by: int) -> None:
        self.conn.execute(
            "INSERT OR REPLACE INTO second_owners (guild_id, user_id, added_by) VALUES (?, ?, ?)",
            (guild_id, user_id, added_by),
        )
        self.conn.commit()

    def remove_second_owner(self, guild_id: int, user_id: int) -> bool:
        cur = self.conn.execute(
            "DELETE FROM second_owners WHERE guild_id = ? AND user_id = ?",
            (guild_id, user_id),
        )
        self.conn.commit()
        return cur.rowcount > 0

    def list_second_owners(self, guild_id: int) -> list[int]:
        rows = self.conn.execute(
            "SELECT user_id FROM second_owners WHERE guild_id = ?", (guild_id,)
        ).fetchall()
        return [r["user_id"] for r in rows]

    def get_warn_rules(self, guild_id: int) -> list[tuple[int, str]]:
        self.ensure_guild(guild_id)
        rows = self.conn.execute(
            "SELECT warn_level, punishment FROM warn_rules WHERE guild_id = ? ORDER BY warn_level ASC",
            (guild_id,),
        ).fetchall()
        return [(int(r["warn_level"]), str(r["punishment"])) for r in rows]

    def get_warn_rule(self, guild_id: int, warn_level: int) -> Optional[str]:
        self.ensure_guild(guild_id)
        row = self.conn.execute(
            "SELECT punishment FROM warn_rules WHERE guild_id = ? AND warn_level = ?",
            (guild_id, warn_level),
        ).fetchone()
        return str(row["punishment"]) if row else None

    def set_warn_rule(self, guild_id: int, warn_level: int, punishment: str) -> None:
        self.ensure_guild(guild_id)
        self.conn.execute(
            "INSERT INTO warn_rules (guild_id, warn_level, punishment) VALUES (?, ?, ?) "
            "ON CONFLICT(guild_id, warn_level) DO UPDATE SET punishment = excluded.punishment",
            (guild_id, warn_level, punishment),
        )
        self.conn.commit()

    def remove_pfb_trusted(self, guild_id: int, bot_id: int) -> bool:
        cur = self.conn.execute(
            "DELETE FROM pfb_trusted WHERE guild_id = ? AND bot_id = ?",
            (guild_id, bot_id),
        )
        self.conn.commit()
        return cur.rowcount > 0

    def remove_honeypot_wl(self, guild_id: int, user_id: int) -> bool:
        cur = self.conn.execute(
            "DELETE FROM honeypot_whitelist WHERE guild_id = ? AND user_id = ?",
            (guild_id, user_id),
        )
        self.conn.commit()
        return cur.rowcount > 0

    def remove_raid_blacklist(self, guild_id: int, user_id: int) -> bool:
        cur = self.conn.execute(
            "DELETE FROM raid_blacklist WHERE guild_id = ? AND user_id = ?",
            (guild_id, user_id),
        )
        self.conn.commit()
        return cur.rowcount > 0

    def save_emoji_id(self, guild_id: int, name: str, emoji_id: int) -> None:
        self.conn.execute(
            "INSERT INTO emoji_map (guild_id, emoji_name, emoji_id) VALUES (?, ?, ?) "
            "ON CONFLICT(guild_id, emoji_name) DO UPDATE SET emoji_id = excluded.emoji_id",
            (guild_id, name, emoji_id),
        )
        self.conn.commit()

    def get_emoji_str(self, guild_id: Optional[int], name: str, fallback: str = "•") -> str:
        if not guild_id:
            return fallback
        row = self.conn.execute(
            "SELECT emoji_id FROM emoji_map WHERE guild_id = ? AND emoji_name = ?",
            (guild_id, name),
        ).fetchone()
        if row:
            return f"<a:{name}:{row['emoji_id']}>"
        return fallback

    def log_quarantine(
        self, guild_id: int, user_id: int, moderator_id: int,
        action: str, reason: str, saved_roles: list[int] | None = None
    ) -> None:
        self.conn.execute(
            "INSERT INTO quarantine_records (guild_id, user_id, moderator_id, action, reason, saved_roles_json) "
            "VALUES (?, ?, ?, ?, ?, ?)",
            (guild_id, user_id, moderator_id, action, reason, json.dumps(saved_roles or [])),
        )
        self.conn.commit()

    def get_rulemaker_limits(self, guild_id: int) -> dict[str, tuple[int, int]]:
        self.ensure_guild(guild_id)
        rows = self.conn.execute(
            "SELECT action_code, limit_1h, limit_24h FROM rulemaker_limits WHERE guild_id = ?",
            (guild_id,),
        ).fetchall()
        out = {a["code"]: (a["default_1h"], a["default_24h"]) for a in config.RULEMAKER_ACTIONS}
        for r in rows:
            out[r["action_code"]] = (r["limit_1h"], r["limit_24h"])
        return out

    def set_rulemaker_limit(self, guild_id: int, action_code: str, limit_1h: int, limit_24h: int) -> None:
        self.ensure_guild(guild_id)
        self.conn.execute(
            "INSERT INTO rulemaker_limits (guild_id, action_code, limit_1h, limit_24h) VALUES (?, ?, ?, ?) "
            "ON CONFLICT(guild_id, action_code) DO UPDATE SET limit_1h = excluded.limit_1h, limit_24h = excluded.limit_24h",
            (guild_id, action_code, max(0, limit_1h), max(0, limit_24h)),
        )
        self.conn.commit()

    def reset_rulemaker_limits(self, guild_id: int) -> None:
        self.conn.execute("DELETE FROM rulemaker_limits WHERE guild_id = ?", (guild_id,))
        self.conn.execute("DELETE FROM perm_usage_logs WHERE guild_id = ?", (guild_id,))
        self.conn.commit()

    def check_and_log_perm_use(
        self, guild_id: int, user_id: int, perm_key: str,
        limit_1h: int, limit_24h: int, now_ts: int
    ) -> tuple[bool, str]:
        """Enforces sliding-window 1-hour and 24-hour usage caps."""
        used_1h = self.conn.execute(
            "SELECT COUNT(*) AS c FROM perm_usage_logs WHERE guild_id = ? AND user_id = ? AND perm_key = ? AND ts >= ?",
            (guild_id, user_id, perm_key, now_ts - 3600),
        ).fetchone()["c"]
        if used_1h >= limit_1h:
            return False, f"1-hour limit reached ({used_1h}/{limit_1h}). Try again later."
        used_24h = self.conn.execute(
            "SELECT COUNT(*) AS c FROM perm_usage_logs WHERE guild_id = ? AND user_id = ? AND perm_key = ? AND ts >= ?",
            (guild_id, user_id, perm_key, now_ts - 86400),
        ).fetchone()["c"]
        if used_24h >= limit_24h:
            return False, f"24-hour limit reached ({used_24h}/{limit_24h}). Try again tomorrow."
        self.conn.execute(
            "INSERT INTO perm_usage_logs (guild_id, user_id, perm_key, ts) VALUES (?, ?, ?, ?)",
            (guild_id, user_id, perm_key, now_ts),
        )
        self.conn.commit()
        return True, f"Allowed ({used_1h + 1}/{limit_1h} in 1h • {used_24h + 1}/{limit_24h} in 24h)"

    def save_perm_grant(
        self,
        guild_id: int,
        user_id: int,
        perm_type: str,
        actions: list[str],
        channel_ids: list[int],
        limit_1h: int,
        limit_24h: int,
        category_id: int | None = None,
        role_id: int | None = None,
    ) -> None:
        safe_channels = [int(cid) for cid in channel_ids if str(cid).isdigit()]
        scope = json.dumps(actions) if isinstance(actions, list) else json.dumps([str(actions)])
        self.conn.execute(
            "INSERT INTO user_perm_grants (guild_id, user_id, category_id, channel_ids_json, perm_type, action_scope, role_id, limit_1h, limit_24h) "
            "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
            (guild_id, user_id, category_id, json.dumps(safe_channels), perm_type, scope, role_id, max(0, limit_1h), max(0, limit_24h)),
        )
        self.conn.commit()

    def get_user_perm_grants(self, guild_id: int, user_id: int, now_ts: int) -> list[dict[str, Any]]:
        rows = self.conn.execute(
            "SELECT * FROM user_perm_grants WHERE guild_id = ? AND user_id = ? ORDER BY id DESC",
            (guild_id, user_id),
        ).fetchall()
        grants: list[dict[str, Any]] = []
        for r in rows:
            item = dict(r)
            try:
                parsed_actions = json.loads(item["action_scope"])
                if not isinstance(parsed_actions, list):
                    parsed_actions = [str(parsed_actions)]
            except (TypeError, ValueError):
                parsed_actions = [str(item["action_scope"])]
            try:
                parsed_ch = [int(x) for x in json.loads(item.get("channel_ids_json") or "[]") if str(x).isdigit()]
            except (TypeError, ValueError):
                parsed_ch = []
            if not parsed_ch and item.get("category_id"):
                parsed_ch = [int(item["category_id"])]
            used_1h = self.conn.execute(
                "SELECT COUNT(*) AS c FROM perm_usage_logs WHERE guild_id = ? AND user_id = ? AND perm_key = ? AND ts >= ?",
                (guild_id, user_id, item["perm_type"], now_ts - 3600),
            ).fetchone()["c"]
            used_24h = self.conn.execute(
                "SELECT COUNT(*) AS c FROM perm_usage_logs WHERE guild_id = ? AND user_id = ? AND perm_key = ? AND ts >= ?",
                (guild_id, user_id, item["perm_type"], now_ts - 86400),
            ).fetchone()["c"]
            item["actions"] = parsed_actions
            item["channel_ids"] = parsed_ch
            item["used_1h"] = used_1h
            item["used_24h"] = used_24h
            grants.append(item)
        return grants

    # ---- Generic JSON config & snapshot helpers for ported modules ----
    def get_json_cfg(self, guild_id: int, module_name: str, default: dict[str, Any]) -> dict[str, Any]:
        row = self.conn.execute(
            "SELECT data_json FROM module_json WHERE guild_id = ? AND module_name = ?",
            (guild_id, module_name),
        ).fetchone()
        if not row:
            return json.loads(json.dumps(default))
        try:
            saved = json.loads(row["data_json"])
            base = json.loads(json.dumps(default))
            for k, v in saved.items():
                if isinstance(v, dict) and isinstance(base.get(k), dict):
                    base[k].update(v)
                else:
                    base[k] = v
            return base
        except (TypeError, ValueError):
            return json.loads(json.dumps(default))

    def set_json_cfg(self, guild_id: int, module_name: str, data: dict[str, Any]) -> None:
        self.conn.execute(
            "INSERT INTO module_json (guild_id, module_name, data_json) VALUES (?, ?, ?) "
            "ON CONFLICT(guild_id, module_name) DO UPDATE SET data_json = excluded.data_json",
            (guild_id, module_name, json.dumps(data)),
        )
        self.conn.commit()

    def snap_get(self, guild_id: int, kind: str) -> Optional[dict[str, Any]]:
        row = self.conn.execute(
            "SELECT data_json FROM snapshots WHERE guild_id = ? AND kind = ?",
            (guild_id, kind),
        ).fetchone()
        if not row:
            return None
        try:
            return json.loads(row["data_json"])
        except (TypeError, ValueError):
            return None

    def snap_put(self, guild_id: int, kind: str, data: dict[str, Any], ts: int) -> None:
        self.conn.execute(
            "INSERT OR REPLACE INTO snapshots (guild_id, kind, data_json, created_at) VALUES (?, ?, ?, ?)",
            (guild_id, kind, json.dumps(data), ts),
        )
        self.conn.commit()

    def snap_del(self, guild_id: int, kind: str) -> None:
        self.conn.execute(
            "DELETE FROM snapshots WHERE guild_id = ? AND kind = ?",
            (guild_id, kind),
        )
        self.conn.commit()

    def backup_add(self, bid: str, guild_id: int, created_at: int, label: str, auto: bool, payload: dict[str, Any]) -> None:
        self.conn.execute(
            "INSERT INTO backups (id, guild_id, created_at, label, auto, data_json) VALUES (?, ?, ?, ?, ?, ?)",
            (bid, guild_id, created_at, label[:60], int(auto), json.dumps(payload)),
        )
        self.conn.commit()

    def backup_list(self, guild_id: int) -> list[dict[str, Any]]:
        rows = self.conn.execute(
            "SELECT id, created_at, label, auto, LENGTH(data_json) AS size_bytes FROM backups WHERE guild_id = ? ORDER BY created_at DESC",
            (guild_id,),
        ).fetchall()
        return [dict(r) for r in rows]

    def backup_get(self, guild_id: int, bid: str) -> Optional[dict[str, Any]]:
        row = self.conn.execute(
            "SELECT data_json FROM backups WHERE guild_id = ? AND id = ?",
            (guild_id, bid),
        ).fetchone()
        if not row:
            return None
        try:
            return json.loads(row["data_json"])
        except (TypeError, ValueError):
            return None

    def backup_del(self, guild_id: int, bid: str) -> bool:
        cur = self.conn.execute(
            "DELETE FROM backups WHERE guild_id = ? AND id = ?",
            (guild_id, bid),
        )
        self.conn.commit()
        return cur.rowcount > 0
`;
}

function pyEmbeds() {
  return `import asyncio
from datetime import datetime, timedelta, timezone
import discord
import config

IST = timezone(timedelta(hours=5, minutes=30))
NO_PING = discord.AllowedMentions(everyone=False, roles=False, users=True, replied_user=False)

FALLBACK_GLYPHS = {
    "cleed_shield": "🛡️",
    "cleed_crown": "👑",
    "cleed_lock": "🔒",
    "cleed_unlock": "🔓",
    "cleed_warn": "⚠️",
    "cleed_ban": "🔨",
    "cleed_kick": "👢",
    "cleed_quarantine": "🛑",
    "cleed_bot": "🤖",
    "cleed_staff": "⭐",
    "cleed_check": "🟢",
    "cleed_cross": "⚪",
    "cleed_arrow": "›",
    "cleed_dot": "•",
    "cleed_honey": "🍯",
    "cleed_owl": "🦉",
    "cleed_jail": "🧱",
    "cleed_raid": "📡",
    "cleed_night": "🌙",
    "cleed_panic": "🚨",
    "cleed_vc": "🎙️",
    "cleed_role": "🏷️",
    "cleed_channel": "#",
    "cleed_sparkle": "✦",
    "cleed_loading": "⏳",
}


def em(bot, guild_id: int | None, name: str) -> str:
    """Returns animated custom emoji <a:name:id> when uploaded, else crisp fallback."""
    return bot.db.get_emoji_str(guild_id, name, FALLBACK_GLYPHS.get(name, "•"))


def status_dot(enabled: bool) -> str:
    return "🟢" if enabled else "⚪"


def bleed_kv(label: str, value: str) -> str:
    return f"**{label}**\\n{value}"


def cleed_embed(
    title: str,
    description: str = "",
    color: int = config.EMBED_COLOR,
    bot_user: discord.ClientUser | None = None,
    author_label: str | None = None,
) -> discord.Embed:
    """Creates a clean, minimal bleed-style embed with neutral framing."""
    embed = discord.Embed(title=title, description=description, color=color)
    if bot_user and bot_user.display_avatar:
        embed.set_thumbnail(url=bot_user.display_avatar.url)
        if author_label:
            embed.set_author(name=author_label, icon_url=bot_user.display_avatar.url)
    elif author_label:
        embed.set_author(name=author_label)
    embed.set_footer(text=f"{config.BOT_NAME} • {config.BOT_PREFIX} • By {config.BOT_AUTHOR}")
    return embed


async def get_or_create_role(
    guild: discord.Guild,
    role_name: str,
    color: discord.Color | None = None,
    hoist: bool = False,
    reason: str = "CleedBot automatic role setup",
) -> discord.Role:
    """Ensures CleedBot never creates duplicate special roles."""
    existing = discord.utils.get(guild.roles, name=role_name)
    if existing:
        return existing
    kwargs = {"name": role_name, "hoist": hoist, "reason": reason}
    if color is not None:
        kwargs["color"] = color
    return await guild.create_role(**kwargs)


async def find_audit_executor(
    guild: discord.Guild,
    action: discord.AuditLogAction,
    target_id: int | None = None,
    age_max: int = 25,
    tries: int = 3,
):
    """Audit log entries can lag behind gateway events; retry briefly."""
    me = guild.me
    if me is not None and not me.guild_permissions.view_audit_log:
        return None
    for n in range(tries):
        try:
            async for entry in guild.audit_logs(limit=25, action=action):
                if (datetime.now(timezone.utc) - entry.created_at).total_seconds() > age_max:
                    break
                if target_id is None or (entry.target and getattr(entry.target, "id", None) == target_id):
                    return entry.user
        except discord.HTTPException:
            return None
        if n < tries - 1:
            await asyncio.sleep(0.65 * (n + 1))
    return None
`;
}

function pyBot() {
  return `import asyncio
import logging
import discord
from discord.ext import commands, tasks
import discord.gateway

import config
from database import Database

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
log = logging.getLogger("CleedBot")


# Patch Discord gateway IDENTIFY payload so the bot displays the green VR headset online icon
# (Matches the Meta Quest / Discord VR status badge on the bot profile).
_original_identify = discord.gateway.DiscordWebSocket.identify


async def _vr_status_identify(self):
    payload = {
        "op": self.IDENTIFY,
        "d": {
            "token": self.token,
            "properties": {
                "os": "linux",
                "browser": "Discord VR",
                "device": "Discord VR",
            },
            "compress": True,
            "large_threshold": 250,
            "intents": self._connection._intents.value,
            "presence": {
                "status": "online",
                "afk": False,
                "activities": [
                    {
                        "name": config.STATUS_MESSAGES[0],
                        "type": 2,  # Listening to
                    }
                ],
            },
        },
    }
    if self.shard_id is not None and self.shard_count is not None:
        payload["d"]["shard"] = [self.shard_id, self.shard_count]
    await self.send_as_json(payload)


discord.gateway.DiscordWebSocket.identify = _vr_status_identify


class CleedBot(commands.Bot):
    def __init__(self) -> None:
        intents = discord.Intents.all()
        super().__init__(
            command_prefix=config.BOT_PREFIX,
            intents=intents,
            help_command=None,
            status=discord.Status.online,
        )
        self.db = Database(config.DATABASE_PATH)
        self._status_index = 0

    async def setup_hook(self) -> None:
        extensions = [
            "cogs.emojis_setup",
            "cogs.help_cog",
            "cogs.antinuke",
            "cogs.protect_role",
            "cogs.automod",
            "cogs.night_lock",
            "cogs.quarantine",
            "cogs.pfb",
            "cogs.rulemaker",
            "cogs.honeypot",
            "cogs.warn_jail",
            "cogs.raid",
            "cogs.logging_backup",
            "cogs.greetings_tickets",
            "cogs.community",
            "cogs.music",
            "cogs.bleed_utils",
        ]
        for ext in extensions:
            await self.load_extension(ext)
            log.info("Loaded extension: %s", ext)

        # Instant slash command sync to the configured test server so updates appear right away
        if config.TEST_GUILD_ID:
            try:
                test_guild = discord.Object(id=config.TEST_GUILD_ID)
                self.tree.copy_global_to(guild=test_guild)
                synced_test = await self.tree.sync(guild=test_guild)
                log.info("Synced %d slash commands to test server %s.", len(synced_test), config.TEST_GUILD_ID)
            except discord.HTTPException as exc:
                log.warning("Could not sync test guild %s yet: %s", config.TEST_GUILD_ID, exc)

        synced = await self.tree.sync()
        log.info("Synced %d global slash commands.", len(synced))

        async def _on_tree_error(interaction: discord.Interaction, error: discord.app_commands.AppCommandError) -> None:
            log.error("Slash command error in %s: %s", interaction.command, error)
            msg = f"Command failed: {error}"
            try:
                if interaction.response.is_done():
                    await interaction.followup.send(msg, ephemeral=True)
                else:
                    await interaction.response.send_message(msg, ephemeral=True)
            except discord.HTTPException:
                pass

        self.tree.on_error = _on_tree_error
        self.rotate_status.start()

    @tasks.loop(seconds=config.STATUS_INTERVAL_SECONDS)
    async def rotate_status(self) -> None:
        await self.wait_until_ready()
        text = config.STATUS_MESSAGES[self._status_index % len(config.STATUS_MESSAGES)]
        self._status_index += 1
        activity = discord.Activity(type=discord.ActivityType.listening, name=text)
        await self.change_presence(status=discord.Status.online, activity=activity)

    async def on_ready(self) -> None:
        log.info("CleedBot online as %s (ID: %s) | Prefix: %s", self.user, self.user.id, config.BOT_PREFIX)
        for guild in self.guilds:
            self.db.ensure_guild(guild.id)

    @commands.command(name="sync")
    async def sync_prefix(self, ctx: commands.Context) -> None:
        if not ctx.guild or not self.db.is_trusted_owner(ctx.guild.id, ctx.guild.owner_id, ctx.author.id):
            return
        msg = await ctx.send("Syncing slash commands...")
        try:
            self.tree.copy_global_to(guild=ctx.guild)
            synced = await self.tree.sync(guild=ctx.guild)
            await msg.edit(content=f"Synced **{len(synced)}** slash commands to **{ctx.guild.name}**.")
        except discord.HTTPException as exc:
            await msg.edit(content=f"Sync failed: \`{exc}\`")


def main() -> None:
    if not config.TOKEN:
        raise RuntimeError("Missing DISCORD_TOKEN in .env file.")
    bot = CleedBot()
    bot.run(config.TOKEN)


if __name__ == "__main__":
    main()
`;
}

function pyEmojisSetup() {
  return `import logging
from pathlib import Path
import discord
from discord import app_commands
from discord.ext import commands
import config
from utils.embeds import cleed_embed, em

log = logging.getLogger("CleedBot.Emojis")
EMOJI_DIR = Path(__file__).resolve().parent.parent / "emojis"


class EmojisSetupCog(commands.Cog):
    """Automatically uploads all 25 HD 128x128 animated monochrome GIF emojis to your server."""

    def __init__(self, bot: commands.Bot) -> None:
        self.bot = bot

    async def upload_all_emojis(self, guild: discord.Guild) -> tuple[int, int]:
        uploaded = 0
        skipped = 0
        existing_map = {e.name: e for e in guild.emojis}
        for name in config.ANIMATED_EMOJI_NAMES:
            if name in existing_map:
                self.bot.db.save_emoji_id(guild.id, name, existing_map[name].id)
                skipped += 1
                continue
            gif_path = EMOJI_DIR / f"{name}.gif"
            if not gif_path.exists():
                continue
            try:
                data = gif_path.read_bytes()
                emoji = await guild.create_custom_emoji(
                    name=name,
                    image=data,
                    reason="CleedBot HD animated monochrome emoji pack",
                )
                self.bot.db.save_emoji_id(guild.id, name, emoji.id)
                uploaded += 1
            except discord.HTTPException as exc:
                log.warning("Could not upload emoji %s in %s: %s", name, guild.name, exc)
                break
        return uploaded, skipped

    @commands.Cog.listener()
    async def on_guild_join(self, guild: discord.Guild) -> None:
        self.bot.db.ensure_guild(guild.id)
        await self.upload_all_emojis(guild)

    @app_commands.command(name="setupemojis", description="Upload all 25 HD animated monochrome CleedBot emojis.")
    @app_commands.default_permissions(manage_expressions=True)
    async def setupemojis(self, interaction: discord.Interaction) -> None:
        if not interaction.guild:
            return
        await interaction.response.defer(thinking=True)
        uploaded, skipped = await self.upload_all_emojis(interaction.guild)
        e_check = em(self.bot, interaction.guild.id, "cleed_check")
        e_spark = em(self.bot, interaction.guild.id, "cleed_sparkle")
        embed = cleed_embed(
            f"{e_spark} HD Emoji Setup",
            f"{e_check} Uploaded **{uploaded}** new HD animated emojis.\\n"
            f"Linked **{skipped}** existing emojis in SQLite.",
            bot_user=self.bot.user,
        )
        await interaction.followup.send(embed=embed)


async def setup(bot: commands.Bot) -> None:
    await bot.add_cog(EmojisSetupCog(bot))
`;
}

function pyHelpCog() {
  const pyCategories = JSON.stringify(
    HELP_CATEGORIES.map((cat) => ({
      id: cat.id,
      name: cat.name,
      emoji: cat.emoji,
      description: cat.description,
      subcategories: cat.subcategories.map((sc) => ({
        id: sc.id,
        name: sc.name,
        emoji: sc.emoji,
        description: sc.description,
        commands: sc.commands,
      })),
    })),
    null,
    4
  );
  return `import math
import discord
from discord import app_commands
from discord.ext import commands
import config
from utils.embeds import cleed_embed, em

HD_CATS = ${pyCategories}
HD_PER_PAGE = 5


def _cat_by_id(cat_id: str) -> dict | None:
    return next((c for c in HD_CATS if c["id"] == cat_id), None)


def _mod_by_id(cat: dict, mod_id: str) -> dict | None:
    return next((m for m in cat["subcategories"] if m["id"] == mod_id), None)


class HDCatSelect(discord.ui.Select):
    def __init__(self, current: str | None = None) -> None:
        opts = [
            discord.SelectOption(
                label=c["name"],
                value=c["id"],
                description=c["description"][:100],
                default=(c["id"] == current),
            )
            for c in HD_CATS
        ]
        super().__init__(placeholder="Select a category...", options=opts)

    async def callback(self, interaction: discord.Interaction) -> None:
        v: HelpDeskView = self.view  # type: ignore[assignment]
        v.cat_id, v.mod_id, v.page = self.values[0], None, 0
        v.rebuild()
        await interaction.response.edit_message(embed=v.make_embed(), view=v)


class HDModSelect(discord.ui.Select):
    def __init__(self, cat: dict, current: str | None = None) -> None:
        opts = [
            discord.SelectOption(
                label=m["name"],
                value=m["id"],
                description=m["description"][:100],
                default=(m["id"] == current),
            )
            for m in cat["subcategories"][:25]
        ]
        super().__init__(placeholder="Select a module...", options=opts)

    async def callback(self, interaction: discord.Interaction) -> None:
        v: HelpDeskView = self.view  # type: ignore[assignment]
        v.mod_id, v.page = self.values[0], 0
        v.rebuild()
        await interaction.response.edit_message(embed=v.make_embed(), view=v)


class HelpDeskView(discord.ui.View):
    """3-level monochrome Helpdesk: Home -> Category -> Module (5 commands per page)."""

    def __init__(self, bot: commands.Bot, guild_id: int | None, author_id: int) -> None:
        super().__init__(timeout=300)
        self.bot = bot
        self.guild_id = guild_id
        self.author_id = author_id
        self.cat_id: str | None = None
        self.mod_id: str | None = None
        self.page = 0
        self.rebuild()

    async def interaction_check(self, interaction: discord.Interaction) -> bool:
        if interaction.user.id == self.author_id:
            return True
        await interaction.response.send_message(
            embed=cleed_embed("Helpdesk", "This Helpdesk is not yours. Use \`/help\` to open your own."),
            ephemeral=True,
        )
        return False

    def _btn(self, label: str, style: discord.ButtonStyle, cb=None, disabled: bool = False) -> None:
        b = discord.ui.Button(label=label, style=style, disabled=disabled)
        if cb:
            b.callback = cb
        self.add_item(b)

    def _total_pages(self, mod: dict) -> int:
        return max(1, math.ceil(len(mod["commands"]) / HD_PER_PAGE))

    def make_embed(self) -> discord.Embed:
        arrow = em(self.bot, self.guild_id, "cleed_arrow") if self.guild_id else "›"
        if not self.cat_id:
            sections = []
            for c in HD_CATS:
                pills = " , ".join(f"\`\` {m['name']} \`\`" for m in c["subcategories"])
                sections.append(f"{arrow} **{c['name']}**\\n{pills}")
            embed = cleed_embed(
                title=f"{config.BOT_NAME} Helpdesk",
                description="\\n\\n".join(sections),
                bot_user=self.bot.user,
                author_label=f"{config.BOT_NAME} • Prefix {config.BOT_PREFIX}",
            )
            embed.set_footer(text="Select a category from the dropdown below")
            return embed

        cat = _cat_by_id(self.cat_id) or HD_CATS[0]
        if not self.mod_id:
            lines = "\\n".join(f"{arrow} \`\` {m['name']} \`\`" for m in cat["subcategories"])
            embed = cleed_embed(
                title=f"{cat['name']}",
                description=lines,
                bot_user=self.bot.user,
                author_label=f"{config.BOT_NAME} Helpdesk",
            )
            embed.set_footer(text="Select a module from the dropdown below to see its commands")
            return embed

        mod = _mod_by_id(cat, self.mod_id) or cat["subcategories"][0]
        total = self._total_pages(mod)
        self.page = max(0, min(self.page, total - 1))
        chunk = mod["commands"][self.page * HD_PER_PAGE : (self.page + 1) * HD_PER_PAGE]
        body = "\\n\\n".join(f"{arrow} \`{item['cmd']}\`\\n{item['desc']}" for item in chunk)
        embed = cleed_embed(
            title=f"{config.BOT_NAME} {mod['name']} System",
            description=body,
            bot_user=self.bot.user,
            author_label=f"{config.BOT_NAME} Helpdesk • {cat['name']}",
        )
        embed.set_footer(text=f"Page {self.page + 1}/{total}")
        return embed

    def rebuild(self) -> None:
        self.clear_items()
        if not self.cat_id:
            self.add_item(HDCatSelect())
            return
        cat = _cat_by_id(self.cat_id) or HD_CATS[0]
        self.add_item(HDModSelect(cat, self.mod_id))
        if self.mod_id:
            mod = _mod_by_id(cat, self.mod_id) or cat["subcategories"][0]
            total = self._total_pages(mod)
            self.page = max(0, min(self.page, total - 1))
            self._btn("◀", discord.ButtonStyle.secondary, self._prev, disabled=(self.page == 0))
            self._btn(f"{self.page + 1}/{total}", discord.ButtonStyle.secondary, disabled=True)
            self._btn("▶", discord.ButtonStyle.secondary, self._next, disabled=(self.page >= total - 1))
            self._btn("Back", discord.ButtonStyle.secondary, self._back)
        self._btn("Home", discord.ButtonStyle.secondary, self._home)

    async def _refresh(self, interaction: discord.Interaction) -> None:
        self.rebuild()
        await interaction.response.edit_message(embed=self.make_embed(), view=self)

    async def _prev(self, interaction: discord.Interaction) -> None:
        self.page -= 1
        await self._refresh(interaction)

    async def _next(self, interaction: discord.Interaction) -> None:
        self.page += 1
        await self._refresh(interaction)

    async def _back(self, interaction: discord.Interaction) -> None:
        self.mod_id, self.page = None, 0
        await self._refresh(interaction)

    async def _home(self, interaction: discord.Interaction) -> None:
        self.cat_id, self.mod_id, self.page = None, None, 0
        await self._refresh(interaction)


class HelpCog(commands.Cog):
    def __init__(self, bot: commands.Bot) -> None:
        self.bot = bot

    @app_commands.command(name="help", description="Open the CleedBot 3-level Helpdesk.")
    async def slash_help(self, interaction: discord.Interaction) -> None:
        view = HelpDeskView(self.bot, interaction.guild_id, interaction.user.id)
        await interaction.response.send_message(embed=view.make_embed(), view=view)

    @commands.command(name="help")
    async def prefix_help(self, ctx: commands.Context) -> None:
        view = HelpDeskView(self.bot, ctx.guild.id if ctx.guild else None, ctx.author.id)
        await ctx.send(embed=view.make_embed(), view=view)


async def setup(bot: commands.Bot) -> None:
    await bot.add_cog(HelpCog(bot))
`;
}

function pyAntinuke() {
  return `import discord
from discord import app_commands
from discord.ext import commands
import config
from utils.embeds import cleed_embed, em, get_or_create_role


DANGEROUS_PERMS = (
    "administrator",
    "manage_guild",
    "manage_roles",
    "manage_channels",
    "ban_members",
    "kick_members",
    "manage_webhooks",
    "mention_everyone",
)


class AntinukeConfigView(discord.ui.View):
    """Clean bleed-inspired interactive Antinuke configuration panel."""

    def __init__(self, bot: commands.Bot, guild_id: int, author_id: int) -> None:
        super().__init__(timeout=240)
        self.bot = bot
        self.guild_id = guild_id
        self.author_id = author_id

        options = [
            discord.SelectOption(label=label, value=key, description=f"Toggle {label} protection")
            for key, label in config.ANTINUKE_MODULES
        ]
        self.module_select = discord.ui.Select(placeholder="Edit a module", options=options, row=0)
        self.module_select.callback = self._toggle_module
        self.add_item(self.module_select)

    def build_embed(self) -> discord.Embed:
        cfg = self.bot.db.get_config(self.guild_id)
        mods = self.bot.db.get_modules(self.guild_id)
        owners = self.bot.db.list_second_owners(self.guild_id)

        mod_lines = "  ".join(
            f"{'🟢' if mods.get(k, True) else '⚪'} **{label}**"
            for k, label in config.ANTINUKE_MODULES
        )
        desc = (
            f"**Modules**\\n{mod_lines}\\n\\n"
            f"**Deny Bot Joins**\\n{'🟢 Enabled — Rule 1 bans bot + inviter' if cfg['deny_bot_joins'] else '⚪ Disabled'}\\n\\n"
            f"**Punishment**\\n\`{cfg['antinuke_punishment']}\`\\n\\n"
            f"**Watched Permissions**\\nAdmin, Manage Roles, Channels, Webhooks, Ban/Kick\\n\\n"
            f"**Whitelist**\\n{len(owners)} trusted user(s)  •  **Mod Log:** {'Configured' if cfg['mod_log_channel_id'] else 'Not Set'}"
        )
        return cleed_embed(
            "Antinuke",
            desc,
            bot_user=self.bot.user,
            author_label=f"{config.BOT_NAME} Security",
        )

    async def interaction_check(self, interaction: discord.Interaction) -> bool:
        return interaction.guild and self.bot.db.is_trusted_owner(
            interaction.guild.id, interaction.guild.owner_id, interaction.user.id
        )

    async def _toggle_module(self, interaction: discord.Interaction) -> None:
        key = self.module_select.values[0]
        self.bot.db.toggle_module(self.guild_id, key)
        await interaction.response.edit_message(embed=self.build_embed(), view=self)

    @discord.ui.button(label="Toggle Deny Bot Joins", style=discord.ButtonStyle.secondary, row=1)
    async def toggle_bots(self, interaction: discord.Interaction, button: discord.ui.Button) -> None:
        cfg = self.bot.db.get_config(self.guild_id)
        self.bot.db.set_config(self.guild_id, "deny_bot_joins", 0 if cfg["deny_bot_joins"] else 1)
        await interaction.response.edit_message(embed=self.build_embed(), view=self)

    @discord.ui.button(label="View Whitelist", style=discord.ButtonStyle.secondary, row=1)
    async def view_whitelist(self, interaction: discord.Interaction, button: discord.ui.Button) -> None:
        owners = self.bot.db.list_second_owners(self.guild_id)
        body = "\\n".join(f"• <@{uid}>" for uid in owners) if owners else "No second owners added yet."
        await interaction.response.send_message(embed=cleed_embed("Antinuke Whitelist", body), ephemeral=True)


class PunishmentSelectView(discord.ui.View):
    def __init__(self, bot: commands.Bot, guild_id: int) -> None:
        super().__init__(timeout=120)
        self.bot = bot
        self.guild_id = guild_id
        self.sel = discord.ui.Select(
            placeholder="Choose punishment action",
            options=[discord.SelectOption(label=p.replace("_", " ").title(), value=p) for p in config.PUNISHMENT_CHOICES],
        )
        self.sel.callback = self._on_pick
        self.add_item(self.sel)

    async def _on_pick(self, interaction: discord.Interaction) -> None:
        val = self.sel.values[0]
        self.bot.db.set_config(self.guild_id, "antinuke_punishment", val)
        e_ok = em(self.bot, self.guild_id, "cleed_check")
        await interaction.response.edit_message(
            embed=cleed_embed("Antinuke Punishment Updated", f"{e_ok} Active punishment set to \`{val}\`."),
            view=None,
        )


class AntinukeCog(commands.Cog):
    """Strict 8-trigger + 4-rule Antinuke enforcement engine."""

    antinuke_group = app_commands.Group(name="antinuke", description="CleedBot Antinuke controls")
    whitelist_group = app_commands.Group(name="whitelist", description="Manage Antinuke trusted whitelist")

    def __init__(self, bot: commands.Bot) -> None:
        self.bot = bot

    def _is_exempt(self, guild: discord.Guild, user_id: int) -> bool:
        if user_id == self.bot.user.id:
            return True
        return self.bot.db.is_trusted_owner(guild.id, guild.owner_id, user_id)

    async def punish(self, guild: discord.Guild, user_id: int, reason: str, force: str | None = None) -> None:
        if self._is_exempt(guild, user_id):
            return
        cfg = self.bot.db.get_config(guild.id)
        action = force or cfg["antinuke_punishment"]
        member = guild.get_member(user_id)
        try:
            if action == "ban":
                await guild.ban(discord.Object(id=user_id), reason=f"CleedBot Antinuke: {reason}")
            elif action == "kick" and member:
                await member.kick(reason=f"CleedBot Antinuke: {reason}")
            elif action == "strip_role" and member:
                to_remove = [r for r in member.roles if r != guild.default_role and any(getattr(r.permissions, p) for p in DANGEROUS_PERMS)]
                if to_remove:
                    await member.remove_roles(*to_remove, reason=f"CleedBot Antinuke: {reason}")
            elif action == "quarantine" and member:
                q_cog = self.bot.get_cog("QuarantineCog")
                if q_cog:
                    await q_cog.apply_quarantine(guild, member, self.bot.user, reason)
            elif action == "warn" and member:
                await member.send(f"Warning in **{guild.name}**: {reason}")
        except discord.HTTPException:
            pass

    async def _audit_actor(self, guild: discord.Guild, action: discord.AuditLogAction) -> int | None:
        async for entry in guild.audit_logs(limit=3, action=action):
            return entry.user.id if entry.user else None
        return None

    # Rule 1: Instant ban bot + inviter when any bot joins
    @commands.Cog.listener()
    async def on_member_join(self, member: discord.Member) -> None:
        if not member.bot:
            return
        cfg = self.bot.db.get_config(member.guild.id)
        if not cfg["antinuke_enabled"] or not cfg["deny_bot_joins"]:
            return
        inviter_id = await self._audit_actor(member.guild, discord.AuditLogAction.bot_add)
        if inviter_id and self._is_exempt(member.guild, inviter_id):
            return
        try:
            await member.ban(reason="CleedBot Rule 1: Unauthorized bot added")
        except discord.HTTPException:
            pass
        if inviter_id:
            await self.punish(member.guild, inviter_id, "Added an unauthorized bot", force="ban")

    # Rule 2 + Role edit detection
    @commands.Cog.listener()
    async def on_guild_role_update(self, before: discord.Role, after: discord.Role) -> None:
        cfg = self.bot.db.get_config(after.guild.id)
        if not cfg["antinuke_enabled"]:
            return
        actor_id = await self._audit_actor(after.guild, discord.AuditLogAction.role_update)
        if not actor_id or self._is_exempt(after.guild, actor_id):
            return
        gained_danger = any(
            getattr(after.permissions, p) and not getattr(before.permissions, p)
            for p in DANGEROUS_PERMS
        )
        if gained_danger:
            try:
                await after.edit(permissions=before.permissions, reason="CleedBot Rule 2: Stripped dangerous permission grant")
            except discord.HTTPException:
                pass
            await self.punish(after.guild, actor_id, "Granted dangerous role permissions", force="kick")
        else:
            await self.punish(after.guild, actor_id, "Manual role edit detected")

    @commands.Cog.listener()
    async def on_guild_channel_create(self, channel: discord.abc.GuildChannel) -> None:
        cfg = self.bot.db.get_config(channel.guild.id)
        if not cfg["antinuke_enabled"]:
            return
        actor_id = await self._audit_actor(channel.guild, discord.AuditLogAction.channel_create)
        if actor_id:
            await self.punish(channel.guild, actor_id, "Manual channel create")

    @commands.Cog.listener()
    async def on_guild_channel_delete(self, channel: discord.abc.GuildChannel) -> None:
        cfg = self.bot.db.get_config(channel.guild.id)
        if not cfg["antinuke_enabled"]:
            return
        actor_id = await self._audit_actor(channel.guild, discord.AuditLogAction.channel_delete)
        if actor_id:
            await self.punish(channel.guild, actor_id, "Manual channel delete")

    @commands.Cog.listener()
    async def on_webhooks_update(self, channel: discord.abc.GuildChannel) -> None:
        cfg = self.bot.db.get_config(channel.guild.id)
        if not cfg["antinuke_enabled"]:
            return
        actor_id = await self._audit_actor(channel.guild, discord.AuditLogAction.webhook_create)
        if actor_id:
            await self.punish(channel.guild, actor_id, "Manual webhook modification")

    @commands.Cog.listener()
    async def on_guild_update(self, before: discord.Guild, after: discord.Guild) -> None:
        cfg = self.bot.db.get_config(after.id)
        if not cfg["antinuke_enabled"]:
            return
        actor_id = await self._audit_actor(after, discord.AuditLogAction.guild_update)
        if actor_id:
            reason = "Vanity URL edit" if before.vanity_url_code != after.vanity_url_code else "Server info update"
            await self.punish(after, actor_id, reason)

    @commands.Cog.listener()
    async def on_member_ban(self, guild: discord.Guild, user: discord.User) -> None:
        cfg = self.bot.db.get_config(guild.id)
        if not cfg["antinuke_enabled"]:
            return
        actor_id = await self._audit_actor(guild, discord.AuditLogAction.ban)
        if actor_id:
            await self.punish(guild, actor_id, "Manual member ban")

    @commands.Cog.listener()
    async def on_member_remove(self, member: discord.Member) -> None:
        cfg = self.bot.db.get_config(member.guild.id)
        if not cfg["antinuke_enabled"]:
            return
        actor_id = await self._audit_actor(member.guild, discord.AuditLogAction.kick)
        if actor_id:
            await self.punish(member.guild, actor_id, "Manual member kick")

    @commands.Cog.listener()
    async def on_guild_emojis_update(self, guild: discord.Guild, before, after) -> None:
        cfg = self.bot.db.get_config(guild.id)
        if not cfg["antinuke_enabled"]:
            return
        action = discord.AuditLogAction.emoji_create if len(after) > len(before) else discord.AuditLogAction.emoji_delete
        actor_id = await self._audit_actor(guild, action)
        if actor_id:
            await self.punish(guild, actor_id, "Manual emoji modification")

    @antinuke_group.command(name="enable", description="Enable strict Antinuke protection.")
    async def enable_cmd(self, interaction: discord.Interaction) -> None:
        if not interaction.guild or not self.bot.db.is_trusted_owner(interaction.guild.id, interaction.guild.owner_id, interaction.user.id):
            return await interaction.response.send_message("Owner only.", ephemeral=True)
        self.bot.db.set_config(interaction.guild.id, "antinuke_enabled", 1)
        await interaction.response.send_message(embed=cleed_embed("Antinuke Enabled", f"{em(self.bot, interaction.guild.id, 'cleed_check')} All 8 triggers and 4 rules are active."))

    @antinuke_group.command(name="disable", description="Disable Antinuke protection.")
    async def disable_cmd(self, interaction: discord.Interaction) -> None:
        if not interaction.guild or not self.bot.db.is_trusted_owner(interaction.guild.id, interaction.guild.owner_id, interaction.user.id):
            return await interaction.response.send_message("Owner only.", ephemeral=True)
        self.bot.db.set_config(interaction.guild.id, "antinuke_enabled", 0)
        await interaction.response.send_message(embed=cleed_embed("Antinuke Disabled", f"{em(self.bot, interaction.guild.id, 'cleed_cross')} Antinuke is paused."))

    @antinuke_group.command(name="config", description="Open the interactive Antinuke configuration panel.")
    async def config_cmd(self, interaction: discord.Interaction) -> None:
        if not interaction.guild:
            return
        view = AntinukeConfigView(self.bot, interaction.guild.id, interaction.user.id)
        await interaction.response.send_message(embed=view.build_embed(), view=view)

    @antinuke_group.command(name="punishment", description="Set antinuke punishment using a dropdown menu.")
    async def punishment_cmd(self, interaction: discord.Interaction) -> None:
        if not interaction.guild:
            return
        view = PunishmentSelectView(self.bot, interaction.guild.id)
        await interaction.response.send_message(embed=cleed_embed("Select Antinuke Punishment", "Choose the instant punishment for manual violations."), view=view)

    @app_commands.command(name="antinukepunish", description="Shortcut to set antinuke punishment.")
    @app_commands.choices(punishment=[app_commands.Choice(name=p, value=p) for p in config.PUNISHMENT_CHOICES])
    async def antinukepunish_cmd(self, interaction: discord.Interaction, punishment: app_commands.Choice[str]) -> None:
        if not interaction.guild:
            return
        self.bot.db.set_config(interaction.guild.id, "antinuke_punishment", punishment.value)
        await interaction.response.send_message(embed=cleed_embed("Punishment Saved", f"Set to \`{punishment.value}\`."))

    @antinuke_group.command(name="second_owner_add", description="Add a trusted second owner.")
    async def second_owner_add(self, interaction: discord.Interaction, user: discord.Member) -> None:
        if not interaction.guild or interaction.user.id != interaction.guild.owner_id:
            return await interaction.response.send_message("Server owner only.", ephemeral=True)
        self.bot.db.add_second_owner(interaction.guild.id, user.id, interaction.user.id)
        await interaction.response.send_message(embed=cleed_embed("Second Owner Added", f"🟢 {user.mention} is now trusted and exempt from antinuke."))

    @antinuke_group.command(name="second_owner_remove", description="Remove a trusted second owner from whitelist.")
    async def second_owner_remove(self, interaction: discord.Interaction, user: discord.Member) -> None:
        if not interaction.guild or interaction.user.id != interaction.guild.owner_id:
            return await interaction.response.send_message("Server owner only.", ephemeral=True)
        removed = self.bot.db.remove_second_owner(interaction.guild.id, user.id)
        msg = f"Removed {user.mention} from trusted second owners." if removed else f"{user.mention} was not on the second owner whitelist."
        await interaction.response.send_message(embed=cleed_embed("Second Owner Updated", msg))

    @whitelist_group.command(name="add", description="Add a user to the Antinuke whitelist.")
    async def wl_add(self, interaction: discord.Interaction, user: discord.Member) -> None:
        if not interaction.guild or interaction.user.id != interaction.guild.owner_id:
            return await interaction.response.send_message("Server owner only.", ephemeral=True)
        self.bot.db.add_second_owner(interaction.guild.id, user.id, interaction.user.id)
        await interaction.response.send_message(embed=cleed_embed("Whitelist Updated", f"🟢 Added {user.mention} to the Antinuke whitelist."))

    @whitelist_group.command(name="remove", description="Remove a user from the Antinuke whitelist.")
    async def wl_remove(self, interaction: discord.Interaction, user: discord.Member) -> None:
        if not interaction.guild or interaction.user.id != interaction.guild.owner_id:
            return await interaction.response.send_message("Server owner only.", ephemeral=True)
        removed = self.bot.db.remove_second_owner(interaction.guild.id, user.id)
        msg = f"⚪ Removed {user.mention} from the Antinuke whitelist." if removed else f"{user.mention} is not currently whitelisted."
        await interaction.response.send_message(embed=cleed_embed("Whitelist Updated", msg))

    @whitelist_group.command(name="list", description="View all users on the Antinuke whitelist.")
    async def wl_list(self, interaction: discord.Interaction) -> None:
        if not interaction.guild:
            return
        owners = self.bot.db.list_second_owners(interaction.guild.id)
        body = "\\n".join(f"› <@{uid}>" for uid in owners) if owners else "No users whitelisted yet."
        await interaction.response.send_message(embed=cleed_embed("Antinuke Whitelist", body))

    @antinuke_group.command(name="quarantine_setup", description="Create the top Quarantine role.")
    async def quarantine_setup(self, interaction: discord.Interaction) -> None:
        if not interaction.guild:
            return
        role = await get_or_create_role(interaction.guild, config.ROLE_QUARANTINE, color=discord.Color(0x3F434A), hoist=True)
        self.bot.db.set_config(interaction.guild.id, "quarantine_role_id", role.id)
        for ch in interaction.guild.channels:
            try:
                await ch.set_permissions(role, view_channel=False, send_messages=False, connect=False)
            except discord.HTTPException:
                pass
        await interaction.response.send_message(
            embed=cleed_embed(
                "Quarantine Role Ready",
                f"Created {role.mention}.\\nPlease drag it **directly under CleedBot's highest role** in Server Settings → Roles.",
                bot_user=self.bot.user,
            )
        )

    @antinuke_group.command(name="quarantine_channel", description="Set the single channel visible to quarantined users.")
    async def quarantine_channel(self, interaction: discord.Interaction, channel: discord.TextChannel) -> None:
        if not interaction.guild:
            return
        cfg = self.bot.db.get_config(interaction.guild.id)
        role = interaction.guild.get_role(cfg["quarantine_role_id"]) if cfg["quarantine_role_id"] else None
        if role:
            await channel.set_permissions(role, view_channel=True, send_messages=True, read_message_history=True)
        self.bot.db.set_config(interaction.guild.id, "quarantine_channel_id", channel.id)
        await interaction.response.send_message(embed=cleed_embed("Quarantine Channel Set", f"Quarantined users can only view {channel.mention}."))


async def setup(bot: commands.Bot) -> None:
    await bot.add_cog(AntinukeCog(bot))
`;
}

function pyQuarantine() {
  return `import discord
from discord import app_commands
from discord.ext import commands
import config
from utils.embeds import cleed_embed, em, get_or_create_role


class QuarantineCog(commands.Cog):
    """Strict quarantine rules with role stripping, dual owner/user DM, and unauthorized removal protection."""

    q_group = app_commands.Group(name="quarantine", description="Quarantine management commands")

    def __init__(self, bot: commands.Bot) -> None:
        self.bot = bot

    def _is_manager(self, guild: discord.Guild, member: discord.Member) -> bool:
        if self.bot.db.is_trusted_owner(guild.id, guild.owner_id, member.id):
            return True
        cfg = self.bot.db.get_config(guild.id)
        mgr_id = cfg["quarantine_manager_role_id"]
        return bool(mgr_id and any(r.id == mgr_id for r in member.roles))

    async def apply_quarantine(self, guild: discord.Guild, target: discord.Member, actor, reason: str) -> None:
        cfg = self.bot.db.get_config(guild.id)
        q_role = guild.get_role(cfg["quarantine_role_id"]) if cfg["quarantine_role_id"] else None
        if not q_role:
            q_role = await get_or_create_role(guild, config.ROLE_QUARANTINE, color=discord.Color(0x3F434A), hoist=True)
            self.bot.db.set_config(guild.id, "quarantine_role_id", q_role.id)

        # Rule 1: Assign Quarantine role FIRST, then strip all roles with permissions
        await target.add_roles(q_role, reason=f"Quarantined by {actor}: {reason}")
        perm_roles = [r for r in target.roles if r != guild.default_role and r != q_role and r.permissions.value != 0]
        if perm_roles:
            await target.remove_roles(*perm_roles, reason=f"Stripped during quarantine: {reason}")
        self.bot.db.log_quarantine(guild.id, target.id, actor.id, "quarantine", reason, [r.id for r in perm_roles])

        log_ch = guild.get_channel(cfg["quarantine_log_channel_id"]) if cfg["quarantine_log_channel_id"] else None
        if log_ch:
            await log_ch.send(embed=cleed_embed("Member Quarantined", f"**User:** {target.mention}\\n**By:** {actor}\\n**Reason:** {reason}"))

    @commands.Cog.listener()
    async def on_member_update(self, before: discord.Member, after: discord.Member) -> None:
        cfg = self.bot.db.get_config(after.guild.id)
        q_id = cfg["quarantine_role_id"]
        if not q_id:
            return
        had_q = any(r.id == q_id for r in before.roles)
        has_q = any(r.id == q_id for r in after.roles)
        if had_q and not has_q:
            async for entry in after.guild.audit_logs(limit=2, action=discord.AuditLogAction.member_role_update):
                actor = after.guild.get_member(entry.user.id)
                if not actor or actor.id == self.bot.user.id:
                    return
                if actor.id == after.guild.owner_id:
                    # Rule 2: Owner removed quarantine -> professional DM to both owner & user
                    msg = f"Hello, the quarantine role has been removed from **{after.display_name}** in **{after.guild.name}** by the server owner."
                    for person in (after, actor):
                        try:
                            await person.send(msg)
                        except discord.HTTPException:
                            pass
                elif not self._is_manager(after.guild, actor):
                    # Rule 4: Unauthorized removal -> quarantine the remover too
                    await self.apply_quarantine(after.guild, actor, self.bot.user, "Unauthorized quarantine role removal")
                break

    @q_group.command(name="managers", description="Set the role permitted to quarantine/unquarantine users.")
    async def set_manager(self, interaction: discord.Interaction, role: discord.Role) -> None:
        if not interaction.guild or not self.bot.db.is_trusted_owner(interaction.guild.id, interaction.guild.owner_id, interaction.user.id):
            return await interaction.response.send_message("Owner only.", ephemeral=True)
        self.bot.db.set_config(interaction.guild.id, "quarantine_manager_role_id", role.id)
        await interaction.response.send_message(embed=cleed_embed("Quarantine Manager Set", f"🟢 {role.mention} can now manage quarantine actions."))

    @q_group.command(name="managers_remove", description="Remove the Quarantine Manager role from a user.")
    async def remove_manager_user(self, interaction: discord.Interaction, user: discord.Member) -> None:
        if not interaction.guild or not self.bot.db.is_trusted_owner(interaction.guild.id, interaction.guild.owner_id, interaction.user.id):
            return await interaction.response.send_message("Owner only.", ephemeral=True)
        cfg = self.bot.db.get_config(interaction.guild.id)
        role = interaction.guild.get_role(cfg["quarantine_manager_role_id"]) if cfg["quarantine_manager_role_id"] else None
        if not role or role not in user.roles:
            return await interaction.response.send_message(embed=cleed_embed("No Change", f"{user.mention} does not hold the Quarantine Manager role."), ephemeral=True)
        await user.remove_roles(role, reason=f"Quarantine Manager removed by {interaction.user}")
        await interaction.response.send_message(embed=cleed_embed("Quarantine Manager Removed", f"⚪ Removed {role.mention} from {user.mention}."))

    @q_group.command(name="managers_clear", description="Unset the configured Quarantine Manager role.")
    async def clear_manager_role(self, interaction: discord.Interaction) -> None:
        if not interaction.guild or not self.bot.db.is_trusted_owner(interaction.guild.id, interaction.guild.owner_id, interaction.user.id):
            return await interaction.response.send_message("Owner only.", ephemeral=True)
        self.bot.db.set_config(interaction.guild.id, "quarantine_manager_role_id", None)
        await interaction.response.send_message(embed=cleed_embed("Quarantine Manager Cleared", "⚪ Only the Owner and Second Owners can manage quarantine now."))

    @commands.command(name="rmquarantinemanager")
    async def rm_q_manager_prefix(self, ctx: commands.Context, member: discord.Member) -> None:
        if not ctx.guild or not self.bot.db.is_trusted_owner(ctx.guild.id, ctx.guild.owner_id, ctx.author.id):
            return await ctx.send("Owner only.")
        cfg = self.bot.db.get_config(ctx.guild.id)
        role = ctx.guild.get_role(cfg["quarantine_manager_role_id"]) if cfg["quarantine_manager_role_id"] else None
        if role and role in member.roles:
            await member.remove_roles(role, reason=f"Quarantine Manager removed by {ctx.author}")
            await ctx.send(embed=cleed_embed("Quarantine Manager Removed", f"⚪ Removed {role.mention} from {member.mention}."))
        else:
            await ctx.send(embed=cleed_embed("No Change", f"{member.mention} does not hold the Quarantine Manager role."))

    @q_group.command(name="log", description="Set the quarantine audit log channel.")
    async def set_log(self, interaction: discord.Interaction, channel: discord.TextChannel) -> None:
        if not interaction.guild:
            return
        self.bot.db.set_config(interaction.guild.id, "quarantine_log_channel_id", channel.id)
        await interaction.response.send_message(embed=cleed_embed("Quarantine Log Channel Set", f"Logs will post in {channel.mention}."))

    @q_group.command(name="add", description="Quarantine a member with a reason.")
    async def add_q(self, interaction: discord.Interaction, user: discord.Member, reason: str) -> None:
        if not interaction.guild or not self._is_manager(interaction.guild, interaction.user):
            return await interaction.response.send_message("Quarantine Manager or Owner required.", ephemeral=True)
        await self.apply_quarantine(interaction.guild, user, interaction.user, reason)
        await interaction.response.send_message(embed=cleed_embed("Quarantine Applied", f"{user.mention} quarantined. Reason: {reason}"))

    @q_group.command(name="remove", description="Remove quarantine from a member (reason required).")
    async def remove_q(self, interaction: discord.Interaction, user: discord.Member, reason: str) -> None:
        if not interaction.guild or not self._is_manager(interaction.guild, interaction.user):
            return await interaction.response.send_message("Quarantine Manager or Owner required.", ephemeral=True)
        cfg = self.bot.db.get_config(interaction.guild.id)
        q_role = interaction.guild.get_role(cfg["quarantine_role_id"]) if cfg["quarantine_role_id"] else None
        if q_role and q_role in user.roles:
            await user.remove_roles(q_role, reason=f"Unquarantined by {interaction.user}: {reason}")
        self.bot.db.log_quarantine(interaction.guild.id, user.id, interaction.user.id, "unquarantine", reason)
        await interaction.response.send_message(embed=cleed_embed("Quarantine Removed", f"{user.mention} released. Reason: {reason}"))

    @app_commands.command(name="setuprole", description="Pre-create all special CleedBot roles without duplicates.")
    async def setuprole(self, interaction: discord.Interaction) -> None:
        if not interaction.guild or not self.bot.db.is_trusted_owner(interaction.guild.id, interaction.guild.owner_id, interaction.user.id):
            return await interaction.response.send_message("Owner only.", ephemeral=True)
        await interaction.response.defer(thinking=True)
        role_defs = [
            ("quarantine_role_id", config.ROLE_QUARANTINE),
            ("jail_role_id", config.ROLE_JAIL),
            ("honeypot_wl_role_id", config.ROLE_HONEYPOT_WL),
            ("warn_manager_role_id", config.ROLE_WARN_MANAGER),
            ("jail_manager_role_id", config.ROLE_JAIL_MANAGER),
            ("raid_manager_role_id", config.ROLE_RAID_MANAGER),
        ]
        created = []
        for field, rname in role_defs:
            r = await get_or_create_role(interaction.guild, rname, color=discord.Color(0x3F434A))
            self.bot.db.set_config(interaction.guild.id, field, r.id)
            created.append(r.mention)
        for extra in (config.ROLE_CATEGORY_ADMIN, config.ROLE_VC_ADMIN):
            r = await get_or_create_role(interaction.guild, extra, color=discord.Color(0x5B6472))
            created.append(r.mention)
        e_check = em(self.bot, interaction.guild.id, "cleed_check")
        await interaction.followup.send(embed=cleed_embed("All Special Roles Ready", f"{e_check} Verified without duplicates:\\n" + "\\n".join(created)))


async def setup(bot: commands.Bot) -> None:
    await bot.add_cog(QuarantineCog(bot))
`;
}

function pyPfb() {
  return `import datetime
import discord
from discord import app_commands
from discord.ext import commands, tasks
import config
from utils.embeds import cleed_embed, em


class PfbCog(commands.Cog):
    """Panel For Bots (PFB): 1h/24h bot quotas, Night Protect schedule, Trusted bots, and Brutal Panic."""

    pfb_group = app_commands.Group(name="pfb", description="Panel For Bots management")

    def __init__(self, bot: commands.Bot) -> None:
        self.bot = bot
        self.night_watch.start()

    def cog_unload(self) -> None:
        self.night_watch.cancel()

    def _is_trusted_bot(self, guild_id: int, bot_id: int) -> bool:
        row = self.bot.db.conn.execute(
            "SELECT 1 FROM pfb_trusted WHERE guild_id = ? AND bot_id = ?",
            (guild_id, bot_id),
        ).fetchone()
        return row is not None

    @tasks.loop(minutes=1)
    async def night_watch(self) -> None:
        await self.bot.wait_until_ready()
        now_hm = datetime.datetime.now().strftime("%H:%M")
        for guild in self.bot.guilds:
            cfg = self.bot.db.get_config(guild.id)
            if not cfg["pfb_night_enabled"]:
                continue
            if now_hm == cfg["pfb_night_start"]:
                for m in guild.members:
                    if m.bot and m.id != self.bot.user.id and not self._is_trusted_bot(guild.id, m.id):
                        q_cog = self.bot.get_cog("QuarantineCog")
                        if q_cog:
                            await q_cog.apply_quarantine(guild, m, self.bot.user, "PFB Night Protect active")

    @pfb_group.command(name="panel", description="Open Panel For Bots dashboard.")
    async def panel(self, interaction: discord.Interaction) -> None:
        if not interaction.guild:
            return
        cfg = self.bot.db.get_config(interaction.guild.id)
        e_bot = em(self.bot, interaction.guild.id, "cleed_bot")
        e_night = em(self.bot, interaction.guild.id, "cleed_night")
        desc = (
            f"{e_bot} **Bot Rate Limits (1h / 24h)**\\n"
            f"• Channels: \`3 / 10\` • Roles: \`3 / 10\` • Kicks/Bans: \`2 / 6\`\\n"
            f"• Active Punishment: \`{cfg['pfb_punishment']}\`\\n\\n"
            f"{e_night} **Night Protect:** {'Enabled' if cfg['pfb_night_enabled'] else 'Disabled'} "
            f"(\`{cfg['pfb_night_start']}\` → \`{cfg['pfb_night_end']}\`)"
        )
        await interaction.response.send_message(embed=cleed_embed("Panel For Bots (PFB)", desc, bot_user=self.bot.user))

    @pfb_group.command(name="punishment", description="Set punishment for bots exceeding quota.")
    @app_commands.choices(action=[app_commands.Choice(name=p, value=p) for p in config.PUNISHMENT_CHOICES])
    async def punishment(self, interaction: discord.Interaction, action: app_commands.Choice[str]) -> None:
        if not interaction.guild:
            return
        self.bot.db.set_config(interaction.guild.id, "pfb_punishment", action.value)
        await interaction.response.send_message(embed=cleed_embed("PFB Punishment Updated", f"Set to \`{action.value}\`."))

    @pfb_group.command(name="night_protect", description="Enable or disable Night Protect for bots.")
    @app_commands.choices(state=[app_commands.Choice(name="Enable", value="1"), app_commands.Choice(name="Disable", value="0")])
    async def night_protect(self, interaction: discord.Interaction, state: app_commands.Choice[str]) -> None:
        if not interaction.guild:
            return
        self.bot.db.set_config(interaction.guild.id, "pfb_night_enabled", int(state.value))
        await interaction.response.send_message(embed=cleed_embed("Night Protect Updated", f"Night Protect is now **{'Enabled' if state.value == '1' else 'Disabled'}**."))

    @pfb_group.command(name="settime", description="Set automatic Night Protect window (HH:MM).")
    async def settime(self, interaction: discord.Interaction, start_hhmm: str, end_hhmm: str) -> None:
        if not interaction.guild:
            return
        self.bot.db.set_config(interaction.guild.id, "pfb_night_start", start_hhmm)
        self.bot.db.set_config(interaction.guild.id, "pfb_night_end", end_hhmm)
        await interaction.response.send_message(embed=cleed_embed("Night Schedule Saved", f"Active window: \`{start_hhmm}\` → \`{end_hhmm}\`."))

    @pfb_group.command(name="trusted", description="Add a trusted bot exempt from Night Protect.")
    async def trusted(self, interaction: discord.Interaction, bot_user: discord.Member) -> None:
        if not interaction.guild or not bot_user.bot:
            return await interaction.response.send_message("Please select a bot member.", ephemeral=True)
        self.bot.db.conn.execute(
            "INSERT OR IGNORE INTO pfb_trusted (guild_id, bot_id) VALUES (?, ?)",
            (interaction.guild.id, bot_user.id),
        )
        self.bot.db.conn.commit()
        await interaction.response.send_message(embed=cleed_embed("Trusted Bot Added", f"🟢 {bot_user.mention} will be spared during Night Protect & Brutal Panic."))

    @pfb_group.command(name="untrust", description="Remove a bot from the PFB trusted list.")
    async def untrust(self, interaction: discord.Interaction, bot_user: discord.Member) -> None:
        if not interaction.guild or not self.bot.db.is_trusted_owner(interaction.guild.id, interaction.guild.owner_id, interaction.user.id):
            return await interaction.response.send_message("Owner only.", ephemeral=True)
        removed = self.bot.db.remove_pfb_trusted(interaction.guild.id, bot_user.id)
        msg = f"⚪ Removed {bot_user.mention} from trusted bots." if removed else f"{bot_user.mention} was not in the trusted bot list."
        await interaction.response.send_message(embed=cleed_embed("Trusted Bot Removed", msg))

    @pfb_group.command(name="trusted_list", description="List all trusted bots exempt from Night Protect.")
    async def trusted_list(self, interaction: discord.Interaction) -> None:
        if not interaction.guild:
            return
        rows = self.bot.db.conn.execute(
            "SELECT bot_id FROM pfb_trusted WHERE guild_id = ?", (interaction.guild.id,)
        ).fetchall()
        body = "\\n".join(f"› <@{r['bot_id']}>" for r in rows) if rows else "No trusted bots added yet."
        await interaction.response.send_message(embed=cleed_embed("Trusted Bots", body))

    @pfb_group.command(name="brutal_panic", description="Emergency: kick all non-trusted bots immediately.")
    async def brutal_panic(self, interaction: discord.Interaction) -> None:
        if not interaction.guild or not self.bot.db.is_trusted_owner(interaction.guild.id, interaction.guild.owner_id, interaction.user.id):
            return await interaction.response.send_message("Owner only.", ephemeral=True)
        kicked = 0
        for m in list(interaction.guild.members):
            if m.bot and m.id != self.bot.user.id and not self._is_trusted_bot(interaction.guild.id, m.id):
                try:
                    await m.kick(reason="CleedBot PFB Brutal Panic")
                    kicked += 1
                except discord.HTTPException:
                    pass
        e_panic = em(self.bot, interaction.guild.id, "cleed_panic")
        await interaction.response.send_message(embed=cleed_embed(f"{e_panic} Brutal Panic Executed", f"Kicked **{kicked}** non-trusted bots."))


async def setup(bot: commands.Bot) -> None:
    await bot.add_cog(PfbCog(bot))
`;
}

function pyRuleMaker() {
  return `import datetime
import json
import time
import discord
from discord import app_commands
from discord.ext import commands
import config
from utils.embeds import cleed_embed, em, get_or_create_role


def _format_channels_safe(guild: discord.Guild, channel_ids: list[int]) -> str:
    """Safely formats valid guild channel Snowflakes without raising invalid channel ID errors."""
    if not channel_ids:
        return "Whole Server (All Channels)"
    labels: list[str] = []
    for cid in channel_ids:
        ch = guild.get_channel(int(cid))
        if ch is not None:
            labels.append(ch.mention if hasattr(ch, "mention") else f"**{ch.name}**")
        else:
            labels.append(f"\`#{cid}\`")
    return ", ".join(labels[:8]) + (f" (+{len(labels) - 8} more)" if len(labels) > 8 else "")


class RuleLimitModal(discord.ui.Modal):
    """Form popup to configure in1hr and in24hr amounts for 1 or multiple Rule Maker action codes."""

    def __init__(self, bot: commands.Bot, guild_id: int, actions: list[dict], view: "RuleMakerView") -> None:
        codes = ", ".join(a["code"] for a in actions)
        title = f"Rule {codes}" if len(actions) == 1 else f"Edit {len(actions)} Rules ({codes})"
        super().__init__(title=title[:45])
        self.bot = bot
        self.guild_id = guild_id
        self.actions = actions
        self.view = view

        limits = bot.db.get_rulemaker_limits(guild_id)
        first = actions[0]
        cur_1h, cur_24h = limits.get(first["code"], (first["default_1h"], first["default_24h"]))

        self.in1hr = discord.ui.TextInput(
            label="Limit in 1 hour (in1hr)",
            placeholder="e.g. 2",
            default=str(cur_1h),
            max_length=4,
        )
        self.in24hr = discord.ui.TextInput(
            label="Limit in 24 hours (in24hr)",
            placeholder="e.g. 6",
            default=str(cur_24h),
            max_length=5,
        )
        self.add_item(self.in1hr)
        self.add_item(self.in24hr)

    async def on_submit(self, interaction: discord.Interaction) -> None:
        try:
            lim_1h = max(0, int(str(self.in1hr.value).strip()))
            lim_24h = max(lim_1h, int(str(self.in24hr.value).strip()))
        except ValueError:
            return await interaction.response.send_message("Please enter valid whole numbers.", ephemeral=True)

        for action in self.actions:
            self.bot.db.set_rulemaker_limit(self.guild_id, action["code"], lim_1h, lim_24h)
        await interaction.response.edit_message(embed=self.view.build_embed(), view=self.view)


class RuleMakerView(discord.ui.View):
    """Clean monochrome Rule Maker for Whitelist user panel (multi-select codes 001–012)."""

    def __init__(self, bot: commands.Bot, guild_id: int, owner_id: int) -> None:
        super().__init__(timeout=300)
        self.bot = bot
        self.guild_id = guild_id
        self.owner_id = owner_id

        options = [
            discord.SelectOption(
                label=f"{a['label']} — code {a['code']}",
                value=a["code"],
                description=f"Edit in1hr / in24hr cap for code {a['code']}",
            )
            for a in config.RULEMAKER_ACTIONS
        ]
        self.action_select = discord.ui.Select(
            placeholder="Select action(s) — multi-select enabled",
            options=options,
            min_values=1,
            max_values=len(options),
            row=0,
        )
        self.action_select.callback = self._on_select
        self.add_item(self.action_select)

    def _sync_antibypass_label(self) -> None:
        cfg = self.bot.db.get_config(self.guild_id)
        for child in self.children:
            if isinstance(child, discord.ui.Button) and child.custom_id == "rm_antibypass":
                child.label = "Disable Antibypass" if cfg["antibypass_enabled"] else "Enable Antibypass"

    def build_embed(self) -> discord.Embed:
        self._sync_antibypass_label()
        cfg = self.bot.db.get_config(self.guild_id)
        limits = self.bot.db.get_rulemaker_limits(self.guild_id)
        arrow = em(self.bot, self.guild_id, "cleed_arrow")
        shield = em(self.bot, self.guild_id, "cleed_shield")
        crown = em(self.bot, self.guild_id, "cleed_crown")

        lines = []
        for a in config.RULEMAKER_ACTIONS:
            l1, l24 = limits.get(a["code"], (a["default_1h"], a["default_24h"]))
            lines.append(f"{arrow} {a['label']} — code {a['code']}  (\`{l1}/1h\` • \`{l24}/24h\`)")

        ab_text = "ENABLED" if cfg["antibypass_enabled"] else "DISABLED"
        desc = (
            "\\n".join(lines)
            + f"\\n\\nSelect one or multiple action(s), fill form.\\n\\n**Antibypass:** **{ab_text}**\\n{shield} {crown} **CleedBot**"
        )
        return cleed_embed("Rule Maker for Whitelist user", desc, bot_user=self.bot.user)

    async def interaction_check(self, interaction: discord.Interaction) -> bool:
        return bool(
            interaction.guild
            and self.bot.db.is_trusted_owner(interaction.guild.id, self.owner_id, interaction.user.id)
        )

    async def _on_select(self, interaction: discord.Interaction) -> None:
        selected_codes = set(self.action_select.values)
        actions = [a for a in config.RULEMAKER_ACTIONS if a["code"] in selected_codes]
        if actions:
            await interaction.response.send_modal(RuleLimitModal(self.bot, self.guild_id, actions, self))

    @discord.ui.button(label="Reset all", style=discord.ButtonStyle.danger, row=1, custom_id="rm_reset")
    async def reset_all(self, interaction: discord.Interaction, button: discord.ui.Button) -> None:
        self.bot.db.reset_rulemaker_limits(self.guild_id)
        await interaction.response.edit_message(embed=self.build_embed(), view=self)

    @discord.ui.button(label="Disable Antibypass", style=discord.ButtonStyle.secondary, row=1, custom_id="rm_antibypass")
    async def toggle_antibypass(self, interaction: discord.Interaction, button: discord.ui.Button) -> None:
        cfg = self.bot.db.get_config(self.guild_id)
        self.bot.db.set_config(self.guild_id, "antibypass_enabled", 0 if cfg["antibypass_enabled"] else 1)
        await interaction.response.edit_message(embed=self.build_embed(), view=self)


class PermGrantBuilderView(discord.ui.View):
    """Interactive multi-select Work + native ChannelSelect view (fixes 'A specified channel ID is invalid')."""

    def __init__(
        self,
        bot: commands.Bot,
        guild: discord.Guild,
        owner_id: int,
        target: discord.Member,
        perm_type: str,
        title: str,
        work_options: list[dict] | None,
        limit_1h: int,
        limit_24h: int,
        channel_types: list[discord.ChannelType] | None = None,
        allow_whole_server: bool = True,
        role: discord.Role | None = None,
        assign_role_name: str | None = None,
    ) -> None:
        super().__init__(timeout=300)
        self.bot = bot
        self.guild = guild
        self.owner_id = owner_id
        self.target = target
        self.perm_type = perm_type
        self.title = title
        self.limit_1h = max(0, limit_1h)
        self.limit_24h = max(self.limit_1h, limit_24h)
        self.role = role
        self.assign_role_name = assign_role_name
        self.selected_works: list[str] = ["all"] if not work_options else []
        self.selected_channel_ids: list[int] = []
        self.whole_server = allow_whole_server and channel_types is None

        next_row = 0
        if work_options:
            opts = [
                discord.SelectOption(
                    label=o["label"],
                    value=o["value"],
                    description=o.get("desc", "")[:100],
                )
                for o in work_options
            ]
            self.work_select = discord.ui.Select(
                placeholder="Select work(s) — multi-select enabled",
                options=opts,
                min_values=1,
                max_values=len(opts),
                row=next_row,
            )
            self.work_select.callback = self._on_work
            self.add_item(self.work_select)
            next_row += 1

        if channel_types is not None:
            self.channel_select = discord.ui.ChannelSelect(
                placeholder="Select channel(s) / category — multi-select",
                channel_types=channel_types,
                min_values=1,
                max_values=25,
                row=next_row,
            )
            self.channel_select.callback = self._on_channels
            self.add_item(self.channel_select)
            next_row += 1

        if allow_whole_server and channel_types is not None:
            ws_btn = discord.ui.Button(
                label="Toggle Whole Server",
                style=discord.ButtonStyle.secondary,
                row=next_row,
                custom_id="grant_whole_server",
            )
            ws_btn.callback = self._on_whole_server
            self.add_item(ws_btn)

        save_btn = discord.ui.Button(
            label="Save Perms Grant",
            style=discord.ButtonStyle.success,
            row=next_row,
            custom_id="grant_save",
        )
        save_btn.callback = self._on_save
        self.add_item(save_btn)

    def build_embed(self) -> discord.Embed:
        works_text = ", ".join(f"\`{w}\`" for w in self.selected_works) if self.selected_works else "*None selected yet*"
        ch_text = "Whole Server (All Channels)" if self.whole_server else (
            _format_channels_safe(self.guild, self.selected_channel_ids) if self.selected_channel_ids else "*Select channel(s) below or click Whole Server*"
        )
        role_line = f"\\n**Role:** {self.role.mention}" if self.role else ""
        desc = (
            f"**User:** {self.target.mention}{role_line}\\n"
            f"**Selected Work(s):** {works_text}\\n"
            f"**Channels / Categories:** {ch_text}\\n"
            f"**Limits:** \`{self.limit_1h}/1h\` • \`{self.limit_24h}/24h\`\\n\\n"
            "Pick one or more options from the dropdown(s), then tap **Save Perms Grant**."
        )
        return cleed_embed(self.title, desc, bot_user=self.bot.user)

    async def interaction_check(self, interaction: discord.Interaction) -> bool:
        if interaction.guild and self.bot.db.is_trusted_owner(interaction.guild.id, self.owner_id, interaction.user.id):
            return True
        await interaction.response.send_message("Owner only.", ephemeral=True)
        return False

    async def _on_work(self, interaction: discord.Interaction) -> None:
        self.selected_works = list(self.work_select.values)
        await interaction.response.edit_message(embed=self.build_embed(), view=self)

    async def _on_channels(self, interaction: discord.Interaction) -> None:
        # Resolve safely from Discord's native ChannelSelect values (guaranteed valid Snowflakes)
        self.selected_channel_ids = [int(ch.id) for ch in self.channel_select.values if getattr(ch, "id", None)]
        self.whole_server = False
        await interaction.response.edit_message(embed=self.build_embed(), view=self)

    async def _on_whole_server(self, interaction: discord.Interaction) -> None:
        self.whole_server = not self.whole_server
        if self.whole_server:
            self.selected_channel_ids = []
        await interaction.response.edit_message(embed=self.build_embed(), view=self)

    async def _on_save(self, interaction: discord.Interaction) -> None:
        if not self.selected_works:
            return await interaction.response.send_message("Please select at least 1 work permission first.", ephemeral=True)
        ch_ids = [] if self.whole_server else self.selected_channel_ids
        if self.perm_type in ("cat_admin", "vc_admin") and not self.whole_server and not ch_ids:
            return await interaction.response.send_message("Select at least 1 channel/category or toggle Whole Server.", ephemeral=True)

        if self.assign_role_name:
            role_obj = await get_or_create_role(self.guild, self.assign_role_name, color=discord.Color(0x8B5E3C))
            try:
                await self.target.add_roles(role_obj, reason=f"Granted via {self.title}")
            except discord.HTTPException:
                pass

        self.bot.db.save_perm_grant(
            guild_id=self.guild.id,
            user_id=self.target.id,
            perm_type=self.perm_type,
            actions=self.selected_works,
            channel_ids=ch_ids,
            limit_1h=self.limit_1h,
            limit_24h=self.limit_24h,
            category_id=ch_ids[0] if len(ch_ids) == 1 else None,
            role_id=self.role.id if self.role else None,
        )
        works_str = ", ".join(f"\`{w}\`" for w in self.selected_works)
        ch_str = _format_channels_safe(self.guild, ch_ids)
        await interaction.response.edit_message(
            embed=cleed_embed(
                f"{self.title} Saved",
                f"**User:** {self.target.mention}\\n**Work(s):** {works_str}\\n**Channels:** {ch_str}\\n**Quota:** \`{self.limit_1h}/1h\` • \`{self.limit_24h}/24h\`\\n\\nUser can run \`/myperms\` or \`%myperms\` to view their active permissions.",
                bot_user=self.bot.user,
            ),
            view=None,
        )


class ApprovalView(discord.ui.View):
    """Owner approval card for Kick/Ban requests (24h timeout applied first)."""

    def __init__(self, bot: commands.Bot, target_id: int, action: str, owner_id: int) -> None:
        super().__init__(timeout=86400)
        self.bot = bot
        self.target_id = target_id
        self.action = action
        self.owner_id = owner_id

    @discord.ui.button(label="Approve", style=discord.ButtonStyle.danger)
    async def approve(self, interaction: discord.Interaction, button: discord.ui.Button) -> None:
        if not interaction.guild or not self.bot.db.is_trusted_owner(interaction.guild.id, self.owner_id, interaction.user.id):
            return await interaction.response.send_message("Owner approval required.", ephemeral=True)
        target = interaction.guild.get_member(self.target_id)
        if target:
            if self.action == "ban":
                await target.ban(reason="Owner Approved Ban")
            else:
                await target.kick(reason="Owner Approved Kick")
        await interaction.response.edit_message(embed=cleed_embed("Request Approved", f"Action \`{self.action}\` executed on <@{self.target_id}>."), view=None)

    @discord.ui.button(label="Deny (Keep 24h Timeout)", style=discord.ButtonStyle.secondary)
    async def deny(self, interaction: discord.Interaction, button: discord.ui.Button) -> None:
        if not interaction.guild or not self.bot.db.is_trusted_owner(interaction.guild.id, self.owner_id, interaction.user.id):
            return await interaction.response.send_message("Owner only.", ephemeral=True)
        await interaction.response.edit_message(embed=cleed_embed("Request Denied", f"<@{self.target_id}> stays on 24h timeout only."), view=None)


class RuleMakerCog(commands.Cog):
    """Rule Maker for Whitelist users with multi-select Work/Channel pickers, /myperms, and Kick/Ban owner approval."""

    rm_group = app_commands.Group(name="rulemaker", description="Rule Maker for Whitelist users (codes 001–012)")

    def __init__(self, bot: commands.Bot) -> None:
        self.bot = bot

    def _check_grant_limit(self, guild_id: int, user_id: int, perm_type: str, category_id: int | None = None) -> tuple[bool, str]:
        rows = self.bot.db.conn.execute(
            "SELECT * FROM user_perm_grants WHERE guild_id = ? AND user_id = ? AND perm_type = ? ORDER BY id DESC",
            (guild_id, user_id, perm_type),
        ).fetchall()
        matched = None
        for r in rows:
            try:
                ch_ids = [int(x) for x in json.loads(r["channel_ids_json"] or "[]") if str(x).isdigit()]
            except (TypeError, ValueError):
                ch_ids = []
            if not ch_ids and not r["category_id"]:
                matched = r
                break
            if category_id is not None and (category_id in ch_ids or r["category_id"] == category_id):
                matched = r
                break
        if not matched:
            return False, "No active permission grant found for this action/channel. Run /myperms to check."
        return self.bot.db.check_and_log_perm_use(
            guild_id, user_id, perm_type, matched["limit_1h"], matched["limit_24h"], int(time.time())
        )

    def _build_myperms_embed(self, guild: discord.Guild, member: discord.Member) -> discord.Embed:
        grants = self.bot.db.get_user_perm_grants(guild.id, member.id, int(time.time()))
        if not grants:
            return cleed_embed(
                f"My Perms • {member.display_name}",
                "You do not have any CleedBot proxy permissions granted yet.\\nAsk the server owner to assign perms via \`/permschannel\`, \`/role\`, \`/sticker\`, \`/categoryadmin\`, or \`/vcadmin\`.",
                bot_user=self.bot.user,
            )
        lines: list[str] = []
        type_labels = {
            "channel": "Channel Perms",
            "role": "Role Perms",
            "sticker": "Sticker Perms",
            "cat_admin": "© category admin",
            "vc_admin": "© vc admin",
        }
        arrow = em(self.bot, guild.id, "cleed_arrow")
        for g in grants[:12]:
            label = type_labels.get(g["perm_type"], g["perm_type"])
            actions = ", ".join(f"\`{a}\`" for a in g["actions"])
            chs = _format_channels_safe(guild, g["channel_ids"])
            rem1 = max(0, g["limit_1h"] - g["used_1h"])
            rem24 = max(0, g["limit_24h"] - g["used_24h"])
            lines.append(
                f"{arrow} **{label}**\\n"
                f"   Work(s): {actions}\\n"
                f"   Channels: {chs}\\n"
                f"   1h: \`{g['used_1h']}/{g['limit_1h']}\` ({rem1} left) • 24h: \`{g['used_24h']}/{g['limit_24h']}\` ({rem24} left)"
            )
        return cleed_embed(f"My Perms • {member.display_name}", "\\n\\n".join(lines), bot_user=self.bot.user)

    @rm_group.command(name="panel", description="Open Rule Maker for Whitelist user panel (multi-select).")
    async def panel(self, interaction: discord.Interaction) -> None:
        if not interaction.guild:
            return
        view = RuleMakerView(self.bot, interaction.guild.id, interaction.guild.owner_id)
        await interaction.response.send_message(embed=view.build_embed(), view=view)

    @rm_group.command(name="approval_channel", description="Set the channel for Kick/Ban owner approval tags.")
    async def approval_channel(self, interaction: discord.Interaction, channel: discord.TextChannel) -> None:
        if not interaction.guild:
            return
        self.bot.db.set_config(interaction.guild.id, "approval_channel_id", channel.id)
        await interaction.response.send_message(embed=cleed_embed("Approval Channel Set", f"Kick/Ban approvals will tag the owner in {channel.mention}."))

    @app_commands.command(name="myperms", description="View your active granted permissions and 1h/24h remaining limits.")
    async def myperms_slash(self, interaction: discord.Interaction, user: discord.Member | None = None) -> None:
        if not interaction.guild:
            return
        target = user or interaction.user
        if user and user.id != interaction.user.id and not self.bot.db.is_trusted_owner(interaction.guild.id, interaction.guild.owner_id, interaction.user.id):
            return await interaction.response.send_message("Only the owner can inspect another user's permissions.", ephemeral=True)
        await interaction.response.send_message(embed=self._build_myperms_embed(interaction.guild, target), ephemeral=True)

    @commands.command(name="myperms", aliases=["myperm"])
    async def myperms_prefix(self, ctx: commands.Context, user: discord.Member | None = None) -> None:
        if not ctx.guild:
            return
        target = user or ctx.author
        if user and user.id != ctx.author.id and not self.bot.db.is_trusted_owner(ctx.guild.id, ctx.guild.owner_id, ctx.author.id):
            return await ctx.send("Only the owner can inspect another user's permissions.")
        await ctx.send(embed=self._build_myperms_embed(ctx.guild, target))

    @app_commands.command(name="permschannel", description="Grant channel proxy perms via multi-select Work + live Channel picker.")
    async def permschannel(
        self, interaction: discord.Interaction, user: discord.Member,
        in1hr: int, in24hr: int,
    ) -> None:
        if not interaction.guild or not self.bot.db.is_trusted_owner(interaction.guild.id, interaction.guild.owner_id, interaction.user.id):
            return await interaction.response.send_message("Owner only.", ephemeral=True)
        view = PermGrantBuilderView(
            bot=self.bot,
            guild=interaction.guild,
            owner_id=interaction.guild.owner_id,
            target=user,
            perm_type="channel",
            title="Channel Perms Grant",
            work_options=config.CHANNEL_WORK_OPTIONS,
            limit_1h=in1hr,
            limit_24h=in24hr,
            channel_types=[
                discord.ChannelType.text,
                discord.ChannelType.voice,
                discord.ChannelType.category,
                discord.ChannelType.forum,
                discord.ChannelType.stage_voice,
            ],
            allow_whole_server=True,
        )
        await interaction.response.send_message(embed=view.build_embed(), view=view, ephemeral=True)

    @app_commands.command(name="role", description="Grant role proxy perms via multi-select Work + optional Channel picker.")
    async def role_grant(
        self, interaction: discord.Interaction, user: discord.Member, role: discord.Role,
        in1hr: int, in24hr: int,
    ) -> None:
        if not interaction.guild or not self.bot.db.is_trusted_owner(interaction.guild.id, interaction.guild.owner_id, interaction.user.id):
            return await interaction.response.send_message("Owner only.", ephemeral=True)
        view = PermGrantBuilderView(
            bot=self.bot,
            guild=interaction.guild,
            owner_id=interaction.guild.owner_id,
            target=user,
            perm_type="role",
            title="Role Proxy Perms Grant",
            work_options=config.ROLE_WORK_OPTIONS,
            limit_1h=in1hr,
            limit_24h=in24hr,
            channel_types=[
                discord.ChannelType.text,
                discord.ChannelType.category,
            ],
            allow_whole_server=True,
            role=role,
        )
        await interaction.response.send_message(embed=view.build_embed(), view=view, ephemeral=True)

    @app_commands.command(name="member", description="Kick/Ban request (24h timeout pending owner approval) with 1h/24h limits.")
    @app_commands.choices(work=[app_commands.Choice(name="kick", value="kick"), app_commands.Choice(name="ban", value="ban")])
    async def member_action(
        self, interaction: discord.Interaction, work: app_commands.Choice[str],
        user: discord.Member, in1hr: int = 2, in24hr: int = 5, reason: str = "Staff request",
    ) -> None:
        if not interaction.guild:
            return
        allowed, msg = self.bot.db.check_and_log_perm_use(
            interaction.guild.id, interaction.user.id, f"member_{work.value}", in1hr, in24hr, int(time.time())
        )
        if not allowed:
            return await interaction.response.send_message(embed=cleed_embed("Limit Reached", f"{em(self.bot, interaction.guild.id, 'cleed_warn')} {msg}"), ephemeral=True)
        until = discord.utils.utcnow() + datetime.timedelta(hours=24)
        try:
            await user.timeout(until, reason=f"Pending owner approval for {work.value}: {reason}")
        except discord.HTTPException:
            pass
        cfg = self.bot.db.get_config(interaction.guild.id)
        center = interaction.guild.get_channel(cfg["approval_channel_id"]) if cfg["approval_channel_id"] else interaction.channel
        view = ApprovalView(self.bot, user.id, work.value, interaction.guild.owner_id)
        await center.send(
            content=f"<@{interaction.guild.owner_id}>",
            embed=cleed_embed("Owner Approval Required", f"**Staff:** {interaction.user.mention}\\n**Target:** {user.mention}\\n**Action:** \`{work.value}\`\\n**Quota:** \`{msg}\`\\n**Reason:** {reason}\\n*24h timeout already applied.*"),
            view=view,
        )
        await interaction.response.send_message(f"Applied 24h timeout to {user.mention} and requested owner approval.", ephemeral=True)

    @app_commands.command(name="sticker", description="Grant sticker perms via multi-select Work dropdown with 1h/24h limits.")
    async def sticker_grant(
        self, interaction: discord.Interaction, user: discord.Member, in1hr: int, in24hr: int,
    ) -> None:
        if not interaction.guild or not self.bot.db.is_trusted_owner(interaction.guild.id, interaction.guild.owner_id, interaction.user.id):
            return await interaction.response.send_message("Owner only.", ephemeral=True)
        view = PermGrantBuilderView(
            bot=self.bot,
            guild=interaction.guild,
            owner_id=interaction.guild.owner_id,
            target=user,
            perm_type="sticker",
            title="Sticker Perms Grant",
            work_options=config.STICKER_WORK_OPTIONS,
            limit_1h=in1hr,
            limit_24h=in24hr,
            channel_types=None,
            allow_whole_server=True,
        )
        await interaction.response.send_message(embed=view.build_embed(), view=view, ephemeral=True)

    @app_commands.command(name="roleadd", description="Assign an allowed role to a user via CleedBot.")
    async def roleadd(self, interaction: discord.Interaction, user: discord.Member, role: discord.Role) -> None:
        if not interaction.guild:
            return
        ok, msg = self._check_grant_limit(interaction.guild.id, interaction.user.id, "role")
        if not ok:
            return await interaction.response.send_message(msg, ephemeral=True)
        await user.add_roles(role, reason=f"RuleMaker roleadd by {interaction.user}")
        await interaction.response.send_message(embed=cleed_embed("Role Added", f"Added {role.mention} to {user.mention}. ({msg})"))

    @app_commands.command(name="roleremove", description="Remove an allowed role from a user via CleedBot.")
    async def roleremove(self, interaction: discord.Interaction, user: discord.Member, role: discord.Role) -> None:
        if not interaction.guild:
            return
        ok, msg = self._check_grant_limit(interaction.guild.id, interaction.user.id, "role")
        if not ok:
            return await interaction.response.send_message(msg, ephemeral=True)
        await user.remove_roles(role, reason=f"RuleMaker roleremove by {interaction.user}")
        await interaction.response.send_message(embed=cleed_embed("Role Removed", f"Removed {role.mention} from {user.mention}. ({msg})"))

    @app_commands.command(name="roleaddtochannel", description="Attach a role to a channel as announcer or visitor.")
    @app_commands.choices(type=[app_commands.Choice(name="announcer", value="announcer"), app_commands.Choice(name="visitor", value="visitor")])
    async def roleaddtochannel(self, interaction: discord.Interaction, role: discord.Role, channel: discord.TextChannel, type: app_commands.Choice[str]) -> None:
        if not interaction.guild:
            return
        can_send = type.value == "announcer"
        await channel.set_permissions(role, view_channel=True, send_messages=can_send)
        await interaction.response.send_message(embed=cleed_embed("Channel Role Updated", f"{role.mention} added to {channel.mention} as **{type.value}**."))

    @app_commands.command(name="roleping", description="Ping a role with your avatar and banner embed.")
    async def roleping(self, interaction: discord.Interaction, role: discord.Role) -> None:
        if not interaction.guild:
            return
        user = await self.bot.fetch_user(interaction.user.id)
        embed = cleed_embed(f"Announcement • {role.name}", f"Sent by {interaction.user.mention}")
        embed.set_author(name=interaction.user.display_name, icon_url=interaction.user.display_avatar.url)
        if user.banner:
            embed.set_image(url=user.banner.url)
        await interaction.response.send_message(content=role.mention, embed=embed)

    @app_commands.command(name="categoryadmin", description="Grant © category admin via multi-select Channel/Category picker with 1h/24h limits.")
    async def categoryadmin(
        self, interaction: discord.Interaction, user: discord.Member,
        in1hr: int, in24hr: int,
    ) -> None:
        if not interaction.guild or not self.bot.db.is_trusted_owner(interaction.guild.id, interaction.guild.owner_id, interaction.user.id):
            return await interaction.response.send_message("Owner only.", ephemeral=True)
        view = PermGrantBuilderView(
            bot=self.bot,
            guild=interaction.guild,
            owner_id=interaction.guild.owner_id,
            target=user,
            perm_type="cat_admin",
            title="Category Admin Grant",
            work_options=config.CHANNEL_WORK_OPTIONS,
            limit_1h=in1hr,
            limit_24h=in24hr,
            channel_types=[discord.ChannelType.category, discord.ChannelType.text],
            allow_whole_server=True,
            assign_role_name=config.ROLE_CATEGORY_ADMIN,
        )
        await interaction.response.send_message(embed=view.build_embed(), view=view, ephemeral=True)

    @app_commands.command(name="vcadmin", description="Grant © vc admin via multi-select VC/Category picker with 1h/24h limits.")
    async def vcadmin(
        self, interaction: discord.Interaction, user: discord.Member,
        in1hr: int, in24hr: int,
    ) -> None:
        if not interaction.guild or not self.bot.db.is_trusted_owner(interaction.guild.id, interaction.guild.owner_id, interaction.user.id):
            return await interaction.response.send_message("Owner only.", ephemeral=True)
        view = PermGrantBuilderView(
            bot=self.bot,
            guild=interaction.guild,
            owner_id=interaction.guild.owner_id,
            target=user,
            perm_type="vc_admin",
            title="VC Admin Grant",
            work_options=[
                {"value": "mute", "label": "Mute / Unmute", "desc": "Mute or unmute VC members"},
                {"value": "deafen", "label": "Deafen / Undeafen", "desc": "Deafen or undeafen VC members"},
                {"value": "disconnect", "label": "Disconnect", "desc": "Disconnect users from VC"},
                {"value": "moveall", "label": "Move All", "desc": "Move everyone between VCs"},
                {"value": "lock_vc", "label": "Lock / Unlock VC", "desc": "Toggle VC connect permissions"},
                {"value": "limit_vc", "label": "Limit / Hide VC", "desc": "Set member limit or hide name"},
            ],
            limit_1h=in1hr,
            limit_24h=in24hr,
            channel_types=[discord.ChannelType.voice, discord.ChannelType.stage_voice, discord.ChannelType.category],
            allow_whole_server=True,
            assign_role_name=config.ROLE_VC_ADMIN,
        )
        await interaction.response.send_message(embed=view.build_embed(), view=view, ephemeral=True)

    # Prefix commands for Category Admin (respects in1hr/in24hr limit)
    @commands.command(name="lock")
    async def lock_ch(self, ctx: commands.Context) -> None:
        ok, msg = self._check_grant_limit(ctx.guild.id, ctx.author.id, "cat_admin", ctx.channel.category_id)
        if not ok:
            return await ctx.send(embed=cleed_embed("Limit Reached", msg))
        await ctx.channel.set_permissions(ctx.guild.default_role, send_messages=False)
        await ctx.send(embed=cleed_embed("Channel Locked", f"{em(self.bot, ctx.guild.id, 'cleed_lock')} {ctx.channel.mention} is now locked."))

    @commands.command(name="unlock")
    async def unlock_ch(self, ctx: commands.Context) -> None:
        ok, msg = self._check_grant_limit(ctx.guild.id, ctx.author.id, "cat_admin", ctx.channel.category_id)
        if not ok:
            return await ctx.send(embed=cleed_embed("Limit Reached", msg))
        await ctx.channel.set_permissions(ctx.guild.default_role, send_messages=True)
        await ctx.send(embed=cleed_embed("Channel Unlocked", f"{em(self.bot, ctx.guild.id, 'cleed_unlock')} {ctx.channel.mention} is now unlocked."))

    @commands.command(name="purge", aliases=["clear"])
    async def purge_msgs(self, ctx: commands.Context, amount: int = 10) -> None:
        ok, msg = self._check_grant_limit(ctx.guild.id, ctx.author.id, "cat_admin", ctx.channel.category_id)
        if not ok:
            return await ctx.send(embed=cleed_embed("Limit Reached", msg))
        deleted = await ctx.channel.purge(limit=min(amount, 100) + 1)
        await ctx.send(embed=cleed_embed("Messages Cleared", f"Removed **{len(deleted) - 1}** messages."), delete_after=4)

    @commands.command(name="slowmod")
    async def slowmod(self, ctx: commands.Context, seconds: int = 5) -> None:
        ok, msg = self._check_grant_limit(ctx.guild.id, ctx.author.id, "cat_admin", ctx.channel.category_id)
        if not ok:
            return await ctx.send(embed=cleed_embed("Limit Reached", msg))
        await ctx.channel.edit(slowmode_delay=seconds)
        await ctx.send(embed=cleed_embed("Slowmode Set", f"Delay set to \`{seconds}s\`."))

    @commands.command(name="unslowmod")
    async def unslowmod(self, ctx: commands.Context) -> None:
        ok, msg = self._check_grant_limit(ctx.guild.id, ctx.author.id, "cat_admin", ctx.channel.category_id)
        if not ok:
            return await ctx.send(embed=cleed_embed("Limit Reached", msg))
        await ctx.channel.edit(slowmode_delay=0)
        await ctx.send(embed=cleed_embed("Slowmode Removed", "Delay cleared."))

    antibypass_group = app_commands.Group(name="antibypass", description="Toggle Antibypass rule protection.")
    rulebreak_group = app_commands.Group(name="rulebreak", description="Configure rule-break punishment.")

    @rm_group.command(name="check", description="Inspect active rules and granted perms for a member.")
    async def rm_check(self, interaction: discord.Interaction, member: discord.Member) -> None:
        if not interaction.guild:
            return
        rows = self.bot.db.conn.execute(
            "SELECT perm_type, actions_json, limit_1h, limit_24h FROM user_perm_grants WHERE guild_id = ? AND user_id = ?",
            (interaction.guild.id, member.id),
        ).fetchall()
        cfg = self.bot.db.get_config(interaction.guild.id)
        rb = self.bot.db.get_json_cfg(interaction.guild.id, "rulebreak", {"punish": "quarantine"})
        lines = [
            f"• **{r['perm_type']}** — \`{r['limit_1h']}/1h\`, \`{r['limit_24h']}/24h\` ({r['actions_json']})"
            for r in rows
        ] or ["No custom per-user perm grants recorded."]
        embed = cleed_embed(
            f"Rule Check — {member.display_name}",
            f"**Antibypass:** \`{'ENABLED' if cfg.get('antibypass_enabled') else 'DISABLED'}\`\\n"
            f"**Rule-Break Punishment:** \`{rb.get('punish', 'quarantine')}\`\\n\\n" + "\\n".join(lines),
            bot_user=self.bot.user,
        )
        await interaction.response.send_message(embed=embed, ephemeral=True)

    @antibypass_group.command(name="enable", description="Enable Antibypass protection.")
    async def ab_enable(self, interaction: discord.Interaction) -> None:
        if not interaction.guild or not self.bot.db.is_trusted_owner(interaction.guild.id, interaction.guild.owner_id, interaction.user.id):
            return await interaction.response.send_message("Owner only.", ephemeral=True)
        self.bot.db.set_config(interaction.guild.id, "antibypass_enabled", 1)
        await interaction.response.send_message(embed=cleed_embed("Antibypass Enabled", "Antibypass is now **ON**."))

    @antibypass_group.command(name="disable", description="Disable Antibypass protection.")
    async def ab_disable(self, interaction: discord.Interaction) -> None:
        if not interaction.guild or not self.bot.db.is_trusted_owner(interaction.guild.id, interaction.guild.owner_id, interaction.user.id):
            return await interaction.response.send_message("Owner only.", ephemeral=True)
        self.bot.db.set_config(interaction.guild.id, "antibypass_enabled", 0)
        await interaction.response.send_message(embed=cleed_embed("Antibypass Disabled", "Antibypass is now **OFF**."))

    @rulebreak_group.command(name="punishment", description="Set punishment for breaking Rule Maker limits.")
    @app_commands.choices(punishment=[
        app_commands.Choice(name="Kick", value="kick"),
        app_commands.Choice(name="Ban", value="ban"),
        app_commands.Choice(name="Quarantine", value="quarantine"),
        app_commands.Choice(name="Strip Role", value="strip_role"),
        app_commands.Choice(name="Warn", value="warn"),
    ])
    async def rb_punishment(self, interaction: discord.Interaction, punishment: app_commands.Choice[str]) -> None:
        if not interaction.guild or not self.bot.db.is_trusted_owner(interaction.guild.id, interaction.guild.owner_id, interaction.user.id):
            return await interaction.response.send_message("Owner only.", ephemeral=True)
        self.bot.db.set_json_cfg(interaction.guild.id, "rulebreak", {"punish": punishment.value})
        await interaction.response.send_message(embed=cleed_embed("Rule-Break Punishment", f"Set to \`{punishment.value}\`."))


async def setup(bot: commands.Bot) -> None:
    await bot.add_cog(RuleMakerCog(bot))
`;
}

function pyHoneypot() {
  return `import discord
from discord import app_commands
from discord.ext import commands
import config
from utils.embeds import cleed_embed, em, get_or_create_role


class HoneypotCog(commands.Cog):
    """Trap channel that instantly punishes non-whitelisted users."""

    def __init__(self, bot: commands.Bot) -> None:
        self.bot = bot

    def _is_wl(self, guild_id: int, user_id: int) -> bool:
        row = self.bot.db.conn.execute(
            "SELECT 1 FROM honeypot_whitelist WHERE guild_id = ? AND user_id = ?",
            (guild_id, user_id),
        ).fetchone()
        return row is not None

    @commands.Cog.listener()
    async def on_message(self, message: discord.Message) -> None:
        if not message.guild or message.author.bot:
            return
        cfg = self.bot.db.get_config(message.guild.id)
        if not cfg["honeypot_channel_id"] or message.channel.id != cfg["honeypot_channel_id"]:
            return
        if self.bot.db.is_trusted_owner(message.guild.id, message.guild.owner_id, message.author.id):
            return
        if self._is_wl(message.guild.id, message.author.id):
            return
        try:
            await message.delete()
        except discord.HTTPException:
            pass
        an = self.bot.get_cog("AntinukeCog")
        if an:
            await an.punish(message.guild, message.author.id, "Triggered Honeypot trap channel", force=cfg["honeypot_punishment"])

    @app_commands.command(name="sethoneypot", description="Set a honeypot trap channel.")
    async def sethoneypot(self, interaction: discord.Interaction, channel: discord.TextChannel) -> None:
        if not interaction.guild:
            return
        self.bot.db.set_config(interaction.guild.id, "honeypot_channel_id", channel.id)
        e_h = em(self.bot, interaction.guild.id, "cleed_honey")
        await interaction.response.send_message(embed=cleed_embed(f"{e_h} Honeypot Active", f"{channel.mention} is now a trap channel."))

    @app_commands.command(name="wlhoneypot", description="Whitelist a user for the honeypot (assigns single 🍯 role).")
    async def wlhoneypot(self, interaction: discord.Interaction, user: discord.Member) -> None:
        if not interaction.guild:
            return
        self.bot.db.conn.execute(
            "INSERT OR IGNORE INTO honeypot_whitelist (guild_id, user_id) VALUES (?, ?)",
            (interaction.guild.id, user.id),
        )
        self.bot.db.conn.commit()
        role = await get_or_create_role(interaction.guild, config.ROLE_HONEYPOT_WL, color=discord.Color(0xD99A38))
        await user.add_roles(role, reason="Honeypot whitelist")
        await interaction.response.send_message(embed=cleed_embed("Honeypot Whitelist Updated", f"🟢 {user.mention} received {role.mention}."))

    @app_commands.command(name="wlhoneypot_remove", description="Remove a user from the honeypot whitelist.")
    async def wlhoneypot_remove(self, interaction: discord.Interaction, user: discord.Member) -> None:
        if not interaction.guild or not self.bot.db.is_trusted_owner(interaction.guild.id, interaction.guild.owner_id, interaction.user.id):
            return await interaction.response.send_message("Owner only.", ephemeral=True)
        removed = self.bot.db.remove_honeypot_wl(interaction.guild.id, user.id)
        cfg = self.bot.db.get_config(interaction.guild.id)
        role = interaction.guild.get_role(cfg["honeypot_wl_role_id"]) if cfg["honeypot_wl_role_id"] else discord.utils.get(interaction.guild.roles, name=config.ROLE_HONEYPOT_WL)
        if role and role in user.roles:
            try:
                await user.remove_roles(role, reason=f"Removed from Honeypot whitelist by {interaction.user}")
            except discord.HTTPException:
                pass
        msg = f"⚪ Removed {user.mention} from the honeypot whitelist and revoked {role.mention if role else 'role'}." if removed else f"{user.mention} was not on the honeypot whitelist."
        await interaction.response.send_message(embed=cleed_embed("Honeypot Whitelist Updated", msg))

    @app_commands.command(name="wlhoneypot_list", description="List users whitelisted from the honeypot.")
    async def wlhoneypot_list(self, interaction: discord.Interaction) -> None:
        if not interaction.guild:
            return
        rows = self.bot.db.conn.execute(
            "SELECT user_id FROM honeypot_whitelist WHERE guild_id = ?", (interaction.guild.id,)
        ).fetchall()
        body = "\\n".join(f"› <@{r['user_id']}>" for r in rows) if rows else "No users whitelisted yet."
        await interaction.response.send_message(embed=cleed_embed("Honeypot Whitelist", body))

    @app_commands.command(name="wlsetpunishment", description="Set punishment for honeypot triggers.")
    @app_commands.choices(punishment=[app_commands.Choice(name=p, value=p) for p in config.PUNISHMENT_CHOICES])
    async def wlsetpunishment(self, interaction: discord.Interaction, punishment: app_commands.Choice[str]) -> None:
        if not interaction.guild:
            return
        self.bot.db.set_config(interaction.guild.id, "honeypot_punishment", punishment.value)
        await interaction.response.send_message(embed=cleed_embed("Honeypot Punishment Set", f"Set to \`{punishment.value}\`."))


async def setup(bot: commands.Bot) -> None:
    await bot.add_cog(HoneypotCog(bot))
`;
}

function pyWarnJail() {
  return `import discord
from discord import app_commands
from discord.ext import commands
import config
from utils.embeds import cleed_embed, em, get_or_create_role


class WarnJailCog(commands.Cog):
    """Warn System (up to 10 escalating levels with auto kick/ban/quarantine) + View-only Jail system."""

    def __init__(self, bot: commands.Bot) -> None:
        self.bot = bot

    def _is_warn_manager(self, guild: discord.Guild, member: discord.Member) -> bool:
        if self.bot.db.is_trusted_owner(guild.id, guild.owner_id, member.id):
            return True
        cfg = self.bot.db.get_config(guild.id)
        role_id = cfg["warn_manager_role_id"]
        return bool(role_id and any(r.id == role_id for r in member.roles))

    def _is_jail_manager(self, guild: discord.Guild, member: discord.Member) -> bool:
        if self.bot.db.is_trusted_owner(guild.id, guild.owner_id, member.id):
            return True
        cfg = self.bot.db.get_config(guild.id)
        role_id = cfg["jail_manager_role_id"]
        return bool(role_id and any(r.id == role_id for r in member.roles))

    async def _execute_warn_punishment(
        self,
        guild: discord.Guild,
        member: discord.Member,
        count: int,
        reason: str,
    ) -> str:
        """Looks up warn_rules for the exact warning count and executes kick/ban/strip_role/quarantine."""
        action = self.bot.db.get_warn_rule(guild.id, count)
        if not action or action == "warn":
            return "No escalation punishment triggered."
        if member.id == guild.owner_id:
            return "Skipped (target is server owner)."
        if guild.me.top_role <= member.top_role and action in ("kick", "ban", "strip_role"):
            return f"Failed to **{action}**: drag CleedBot's role above {member.mention}'s highest role."

        try:
            if action == "kick":
                if not guild.me.guild_permissions.kick_members:
                    return "Failed to **kick**: missing Kick Members permission."
                await member.kick(reason=f"CleedBot Warn #{count}: {reason}")
                return f"Kicked automatically (reached Warn **#{count}**)."
            if action == "ban":
                if not guild.me.guild_permissions.ban_members:
                    return "Failed to **ban**: missing Ban Members permission."
                await guild.ban(member, reason=f"CleedBot Warn #{count}: {reason}")
                return f"Banned automatically (reached Warn **#{count}**)."
            if action == "strip_role":
                to_remove = [r for r in member.roles if r != guild.default_role and r.permissions.value != 0]
                if to_remove:
                    await member.remove_roles(*to_remove, reason=f"CleedBot Warn #{count}: {reason}")
                return f"Stripped **{len(to_remove)}** permission role(s) (Warn **#{count}**)."
            if action == "quarantine":
                q_cog = self.bot.get_cog("QuarantineCog")
                if q_cog:
                    await q_cog.apply_quarantine(guild, member, self.bot.user, f"Warn #{count}: {reason}")
                    return f"Quarantined automatically (reached Warn **#{count}**)."
                return "Quarantine module unavailable."
        except discord.Forbidden:
            return f"Failed to **{action}**: Discord denied permission (check role hierarchy)."
        except discord.HTTPException as exc:
            return f"Failed to **{action}**: {exc}"
        return f"Configured action: \`{action}\`."

    async def _issue_warn(self, guild: discord.Guild, member: discord.Member, reason: str) -> discord.Embed:
        self.bot.db.conn.execute(
            "INSERT INTO user_warns (guild_id, user_id, warn_count) VALUES (?, ?, 1) "
            "ON CONFLICT(guild_id, user_id) DO UPDATE SET warn_count = warn_count + 1",
            (guild.id, member.id),
        )
        self.bot.db.conn.commit()
        count = self.bot.db.conn.execute(
            "SELECT warn_count FROM user_warns WHERE guild_id = ? AND user_id = ?",
            (guild.id, member.id),
        ).fetchone()["warn_count"]

        cfg = self.bot.db.get_config(guild.id)
        if cfg["warn_dm_enabled"]:
            try:
                await member.send(f"You received warning **#{count}** in **{guild.name}**: {reason}")
            except discord.HTTPException:
                pass

        outcome = await self._execute_warn_punishment(guild, member, count, reason)
        desc = (
            f"**Member**\\n{member.mention}  •  Total Warnings: **{count}**\\n\\n"
            f"**Reason**\\n{reason}\\n\\n"
            f"**Action Taken**\\n{outcome}"
        )
        return cleed_embed(
            f"Warning #{count}",
            desc,
            color=config.EMBED_ALERT if "Kicked" in outcome or "Banned" in outcome else config.EMBED_COLOR,
            bot_user=self.bot.user,
            author_label=f"{config.BOT_NAME} Warn System",
        )

    @app_commands.command(name="warn_system", description="Set punishment threshold for Warn level (1 to 10).")
    @app_commands.choices(punishment=[app_commands.Choice(name=p, value=p) for p in config.PUNISHMENT_CHOICES])
    async def warn_system(self, interaction: discord.Interaction, warn_level: app_commands.Range[int, 1, 10], punishment: app_commands.Choice[str]) -> None:
        if not interaction.guild or not self.bot.db.is_trusted_owner(interaction.guild.id, interaction.guild.owner_id, interaction.user.id):
            return await interaction.response.send_message("Owner only.", ephemeral=True)
        self.bot.db.set_warn_rule(interaction.guild.id, warn_level, punishment.value)
        await interaction.response.send_message(embed=cleed_embed("Warn Rule Saved", f"🟢 Warn **#{warn_level}** → \`{punishment.value}\`."))

    @app_commands.command(name="warn_list", description="View active Warn escalation thresholds.")
    async def warn_list(self, interaction: discord.Interaction) -> None:
        if not interaction.guild:
            return
        rules = self.bot.db.get_warn_rules(interaction.guild.id)
        body = "\\n".join(f"› Warn **#{lvl}** → \`{act}\`" for lvl, act in rules) if rules else "No rules configured."
        await interaction.response.send_message(embed=cleed_embed("Warn Escalation Rules", body))

    @app_commands.command(name="warn", description="Warn a member (auto-triggers kick/ban/quarantine rules).")
    async def warn_slash(self, interaction: discord.Interaction, user: discord.Member, reason: str = "No reason provided") -> None:
        if not interaction.guild or not self._is_warn_manager(interaction.guild, interaction.user):
            return await interaction.response.send_message("Warn Manager or Owner required.", ephemeral=True)
        await interaction.response.defer()
        embed = await self._issue_warn(interaction.guild, user, reason)
        await interaction.followup.send(embed=embed)

    @app_commands.command(name="warn_remove", description="Remove warnings from a member.")
    async def warn_remove_slash(self, interaction: discord.Interaction, user: discord.Member, amount: app_commands.Range[int, 1, 50] = 1) -> None:
        if not interaction.guild or not self._is_warn_manager(interaction.guild, interaction.user):
            return await interaction.response.send_message("Warn Manager or Owner required.", ephemeral=True)
        row = self.bot.db.conn.execute(
            "SELECT warn_count FROM user_warns WHERE guild_id = ? AND user_id = ?",
            (interaction.guild.id, user.id),
        ).fetchone()
        new_count = max(0, (row["warn_count"] if row else 0) - amount)
        self.bot.db.conn.execute(
            "INSERT INTO user_warns (guild_id, user_id, warn_count) VALUES (?, ?, ?) "
            "ON CONFLICT(guild_id, user_id) DO UPDATE SET warn_count = excluded.warn_count",
            (interaction.guild.id, user.id, new_count),
        )
        self.bot.db.conn.commit()
        await interaction.response.send_message(embed=cleed_embed("Warnings Updated", f"{user.mention} now has **{new_count}** warning(s)."))

    @app_commands.command(name="warn_reset", description="Reset all warnings for a member to 0.")
    async def warn_reset_slash(self, interaction: discord.Interaction, user: discord.Member) -> None:
        if not interaction.guild or not self._is_warn_manager(interaction.guild, interaction.user):
            return await interaction.response.send_message("Warn Manager or Owner required.", ephemeral=True)
        self.bot.db.conn.execute(
            "DELETE FROM user_warns WHERE guild_id = ? AND user_id = ?",
            (interaction.guild.id, user.id),
        )
        self.bot.db.conn.commit()
        await interaction.response.send_message(embed=cleed_embed("Warnings Reset", f"⚪ Cleared all warnings for {user.mention}."))

    @app_commands.command(name="warn_dm", description="Enable or disable DM notifications for warnings.")
    @app_commands.choices(state=[app_commands.Choice(name="Enable", value="1"), app_commands.Choice(name="Disable", value="0")])
    async def warn_dm(self, interaction: discord.Interaction, state: app_commands.Choice[str]) -> None:
        if not interaction.guild:
            return
        self.bot.db.set_config(interaction.guild.id, "warn_dm_enabled", int(state.value))
        await interaction.response.send_message(embed=cleed_embed("Warn DM Setting", f"Warn DMs are now **{'Enabled' if state.value == '1' else 'Disabled'}**."))

    @app_commands.command(name="warn_manager", description="Grant the shared 🦉 Warn Manager role to a user.")
    async def warn_manager(self, interaction: discord.Interaction, user: discord.Member) -> None:
        if not interaction.guild or not self.bot.db.is_trusted_owner(interaction.guild.id, interaction.guild.owner_id, interaction.user.id):
            return await interaction.response.send_message("Owner only.", ephemeral=True)
        role = await get_or_create_role(interaction.guild, config.ROLE_WARN_MANAGER, color=discord.Color(0x4E5663))
        self.bot.db.set_config(interaction.guild.id, "warn_manager_role_id", role.id)
        await user.add_roles(role, reason="Assigned Warn Manager")
        await interaction.response.send_message(embed=cleed_embed("Warn Manager Assigned", f"🟢 {user.mention} received {role.mention}."))

    @app_commands.command(name="warn_manager_remove", description="Remove the 🦉 Warn Manager role from a user.")
    async def warn_manager_remove(self, interaction: discord.Interaction, user: discord.Member) -> None:
        if not interaction.guild or not self.bot.db.is_trusted_owner(interaction.guild.id, interaction.guild.owner_id, interaction.user.id):
            return await interaction.response.send_message("Owner only.", ephemeral=True)
        cfg = self.bot.db.get_config(interaction.guild.id)
        role = interaction.guild.get_role(cfg["warn_manager_role_id"]) if cfg["warn_manager_role_id"] else discord.utils.get(interaction.guild.roles, name=config.ROLE_WARN_MANAGER)
        if not role or role not in user.roles:
            return await interaction.response.send_message(embed=cleed_embed("No Change", f"{user.mention} is not a Warn Manager."), ephemeral=True)
        await user.remove_roles(role, reason=f"Warn Manager removed by {interaction.user}")
        await interaction.response.send_message(embed=cleed_embed("Warn Manager Removed", f"⚪ Removed {role.mention} from {user.mention}."))

    @commands.command(name="warn")
    async def warn_prefix(self, ctx: commands.Context, member: discord.Member, *, reason: str = "No reason provided") -> None:
        if not ctx.guild or not self._is_warn_manager(ctx.guild, ctx.author):
            return await ctx.send("Warn Manager or Owner required.")
        embed = await self._issue_warn(ctx.guild, member, reason)
        await ctx.send(embed=embed)

    @commands.command(name="removewarn")
    async def removewarn_prefix(self, ctx: commands.Context, member: discord.Member, amount: int = 1) -> None:
        if not ctx.guild or not self._is_warn_manager(ctx.guild, ctx.author):
            return await ctx.send("Warn Manager or Owner required.")
        row = self.bot.db.conn.execute(
            "SELECT warn_count FROM user_warns WHERE guild_id = ? AND user_id = ?",
            (ctx.guild.id, member.id),
        ).fetchone()
        new_count = max(0, (row["warn_count"] if row else 0) - max(1, amount))
        self.bot.db.conn.execute(
            "INSERT INTO user_warns (guild_id, user_id, warn_count) VALUES (?, ?, ?) "
            "ON CONFLICT(guild_id, user_id) DO UPDATE SET warn_count = excluded.warn_count",
            (ctx.guild.id, member.id, new_count),
        )
        self.bot.db.conn.commit()
        await ctx.send(embed=cleed_embed("Warnings Updated", f"{member.mention} now has **{new_count}** warning(s)."))

    @commands.command(name="warnreset")
    async def warnreset_prefix(self, ctx: commands.Context, member: discord.Member) -> None:
        if not ctx.guild or not self._is_warn_manager(ctx.guild, ctx.author):
            return await ctx.send("Warn Manager or Owner required.")
        self.bot.db.conn.execute(
            "DELETE FROM user_warns WHERE guild_id = ? AND user_id = ?",
            (ctx.guild.id, member.id),
        )
        self.bot.db.conn.commit()
        await ctx.send(embed=cleed_embed("Warnings Reset", f"⚪ Cleared all warnings for {member.mention}."))

    @commands.command(name="rmwarnmanager")
    async def rmwarnmanager_prefix(self, ctx: commands.Context, member: discord.Member) -> None:
        if not ctx.guild or not self.bot.db.is_trusted_owner(ctx.guild.id, ctx.guild.owner_id, ctx.author.id):
            return await ctx.send("Owner only.")
        cfg = self.bot.db.get_config(ctx.guild.id)
        role = ctx.guild.get_role(cfg["warn_manager_role_id"]) if cfg["warn_manager_role_id"] else discord.utils.get(ctx.guild.roles, name=config.ROLE_WARN_MANAGER)
        if role and role in member.roles:
            await member.remove_roles(role, reason=f"Warn Manager removed by {ctx.author}")
            await ctx.send(embed=cleed_embed("Warn Manager Removed", f"⚪ Removed {role.mention} from {member.mention}."))
        else:
            await ctx.send(embed=cleed_embed("No Change", f"{member.mention} is not a Warn Manager."))

    async def _ensure_jail_role_strict(self, guild: discord.Guild) -> discord.Role:
        """Creates/positions Jail strictly just below Quarantine and denies ALL chat/react/thread/VC perms."""
        cfg = self.bot.db.get_config(guild.id)
        role = guild.get_role(cfg["jail_role_id"]) if cfg.get("jail_role_id") else None
        if not role:
            role = await get_or_create_role(guild, config.ROLE_JAIL, color=discord.Color(0x3F3F46), hoist=True)
        self.bot.db.set_config(guild.id, "jail_role_id", role.id)

        # Keep ONLY view_channel + read_message_history on the base role permissions
        try:
            view_only_perms = discord.Permissions(view_channel=True, read_message_history=True)
            await role.edit(permissions=view_only_perms, hoist=True, reason="CleedBot Jail view-only lock")
        except discord.HTTPException:
            pass

        # Position Jail strictly JUST BELOW Quarantine (or right below bot top role if Quarantine missing)
        q_role = guild.get_role(cfg["quarantine_role_id"]) if cfg.get("quarantine_role_id") else discord.utils.get(guild.roles, name=config.ROLE_QUARANTINE)
        try:
            if q_role and q_role.position > 1:
                target_pos = min(guild.me.top_role.position - 1, max(1, q_role.position - 1))
            else:
                target_pos = max(1, guild.me.top_role.position - 1)
            if role.position != target_pos and target_pos < guild.me.top_role.position:
                await role.edit(position=target_pos, reason="Position Jail just below Quarantine")
        except discord.HTTPException:
            pass

        # Strip EVERY send/message/thread/react/media/VC/command permission across ALL channels
        jail_ow = discord.PermissionOverwrite(
            view_channel=True,
            read_message_history=True,
            send_messages=False,
            send_messages_in_threads=False,
            create_public_threads=False,
            create_private_threads=False,
            add_reactions=False,
            attach_files=False,
            embed_links=False,
            use_external_emojis=False,
            use_external_stickers=False,
            use_application_commands=False,
            send_voice_messages=False,
            connect=False,
            speak=False,
            stream=False,
        )
        for ch in guild.channels:
            try:
                await ch.set_permissions(role, overwrite=jail_ow, reason="CleedBot Jail strict channel lock")
            except discord.HTTPException:
                pass
        return role

    @commands.Cog.listener()
    async def on_guild_channel_create(self, channel: discord.abc.GuildChannel) -> None:
        cfg = self.bot.db.get_config(channel.guild.id)
        role = channel.guild.get_role(cfg["jail_role_id"]) if cfg.get("jail_role_id") else discord.utils.get(channel.guild.roles, name=config.ROLE_JAIL)
        if not role:
            return
        jail_ow = discord.PermissionOverwrite(
            view_channel=True,
            read_message_history=True,
            send_messages=False,
            send_messages_in_threads=False,
            create_public_threads=False,
            create_private_threads=False,
            add_reactions=False,
            attach_files=False,
            embed_links=False,
            use_application_commands=False,
            send_voice_messages=False,
            connect=False,
            speak=False,
            stream=False,
        )
        try:
            await channel.set_permissions(role, overwrite=jail_ow, reason="Auto-lock new channel for Jail role")
        except discord.HTTPException:
            pass

    async def apply_jail(self, guild: discord.Guild, member: discord.Member, actor: discord.abc.User) -> tuple[discord.Role, int]:
        """Saves & strips all other removable roles so no role overrides message denies, then keeps Jail."""
        role = await self._ensure_jail_role_strict(guild)
        removable = [
            r for r in member.roles
            if r != guild.default_role and r != role and not r.managed and r < guild.me.top_role
        ]
        if removable:
            self.bot.db.snap_put(guild.id, f"jail_roles:{member.id}", [r.id for r in removable])
        if role not in member.roles:
            await member.add_roles(role, reason=f"Jailed by {actor}")
        if removable:
            try:
                await member.remove_roles(*removable, reason=f"Stripped roles while jailed by {actor}")
            except discord.HTTPException:
                pass
        return role, len(removable)

    async def release_jail(self, guild: discord.Guild, member: discord.Member, actor: discord.abc.User) -> int:
        cfg = self.bot.db.get_config(guild.id)
        role = guild.get_role(cfg["jail_role_id"]) if cfg.get("jail_role_id") else discord.utils.get(guild.roles, name=config.ROLE_JAIL)
        if role and role in member.roles:
            await member.remove_roles(role, reason=f"Released from jail by {actor}")
        saved_ids = self.bot.db.snap_get(guild.id, f"jail_roles:{member.id}") or []
        restored = 0
        if saved_ids:
            to_restore = [
                r for rid in saved_ids
                if (r := guild.get_role(int(rid))) and not r.managed and r < guild.me.top_role and r not in member.roles
            ]
            if to_restore:
                try:
                    await member.add_roles(*to_restore, reason=f"Restored roles on release by {actor}")
                    restored = len(to_restore)
                except discord.HTTPException:
                    pass
            self.bot.db.snap_del(guild.id, f"jail_roles:{member.id}")
        return restored

    @app_commands.command(name="setupjail", description="Create Jail just below Quarantine and strip ALL message perms across all channels.")
    async def setupjail(self, interaction: discord.Interaction) -> None:
        if not interaction.guild or not self.bot.db.is_trusted_owner(interaction.guild.id, interaction.guild.owner_id, interaction.user.id):
            return await interaction.response.send_message("Owner only.", ephemeral=True)
        await interaction.response.defer(ephemeral=True)
        role = await self._ensure_jail_role_strict(interaction.guild)
        await interaction.followup.send(
            embed=cleed_embed(
                "Jail Role Ready",
                f"Configured {role.mention} **just below Quarantine** with view-only access.\\nAll send message, thread, reaction, media, command & VC permissions removed in every channel.",
            ),
            ephemeral=True,
        )

    @app_commands.command(name="jail", description="Jail a member (strips roles & blocks ALL message permissions).")
    async def jail_slash(self, interaction: discord.Interaction, user: discord.Member) -> None:
        if not interaction.guild or not self._is_jail_manager(interaction.guild, interaction.user):
            return await interaction.response.send_message("Jail Manager or Owner required.", ephemeral=True)
        await interaction.response.defer()
        role, stripped = await self.apply_jail(interaction.guild, user, interaction.user)
        await interaction.followup.send(
            embed=cleed_embed("Member Jailed", f"{user.mention} placed in {role.mention}.\\nStripped **{stripped}** role(s) and locked all message permissions.")
        )

    @app_commands.command(name="rfjail", description="Release a member from Jail and restore saved roles.")
    async def rfjail_slash(self, interaction: discord.Interaction, user: discord.Member) -> None:
        if not interaction.guild or not self._is_jail_manager(interaction.guild, interaction.user):
            return await interaction.response.send_message("Jail Manager or Owner required.", ephemeral=True)
        await interaction.response.defer()
        restored = await self.release_jail(interaction.guild, user, interaction.user)
        await interaction.followup.send(
            embed=cleed_embed("Released From Jail", f"{user.mention} released. Restored **{restored}** role(s).")
        )

    @app_commands.command(name="jail_manager", description="Grant the shared 🧑‍✈️ Jail Manager role to a user.")
    async def jail_manager(self, interaction: discord.Interaction, user: discord.Member) -> None:
        if not interaction.guild or not self.bot.db.is_trusted_owner(interaction.guild.id, interaction.guild.owner_id, interaction.user.id):
            return await interaction.response.send_message("Owner only.", ephemeral=True)
        role = await get_or_create_role(interaction.guild, config.ROLE_JAIL_MANAGER, color=discord.Color(0x52525B))
        self.bot.db.set_config(interaction.guild.id, "jail_manager_role_id", role.id)
        await user.add_roles(role, reason="Assigned Jail Manager")
        await interaction.response.send_message(embed=cleed_embed("Jail Manager Assigned", f"{user.mention} received {role.mention}."))

    @app_commands.command(name="jail_manager_remove", description="Remove the 🧑‍✈️ Jail Manager role from a user.")
    async def jail_manager_remove(self, interaction: discord.Interaction, user: discord.Member) -> None:
        if not interaction.guild or not self.bot.db.is_trusted_owner(interaction.guild.id, interaction.guild.owner_id, interaction.user.id):
            return await interaction.response.send_message("Owner only.", ephemeral=True)
        cfg = self.bot.db.get_config(interaction.guild.id)
        role = interaction.guild.get_role(cfg["jail_manager_role_id"]) if cfg["jail_manager_role_id"] else discord.utils.get(interaction.guild.roles, name=config.ROLE_JAIL_MANAGER)
        if not role or role not in user.roles:
            return await interaction.response.send_message(embed=cleed_embed("No Change", f"{user.mention} is not a Jail Manager."), ephemeral=True)
        await user.remove_roles(role, reason=f"Jail Manager removed by {interaction.user}")
        await interaction.response.send_message(embed=cleed_embed("Jail Manager Removed", f"Removed {role.mention} from {user.mention}."))

    @commands.command(name="rmjailmanager")
    async def rmjailmanager_prefix(self, ctx: commands.Context, member: discord.Member) -> None:
        if not ctx.guild or not self.bot.db.is_trusted_owner(ctx.guild.id, ctx.guild.owner_id, ctx.author.id):
            return await ctx.send("Owner only.")
        cfg = self.bot.db.get_config(ctx.guild.id)
        role = ctx.guild.get_role(cfg["jail_manager_role_id"]) if cfg["jail_manager_role_id"] else discord.utils.get(ctx.guild.roles, name=config.ROLE_JAIL_MANAGER)
        if role and role in member.roles:
            await member.remove_roles(role, reason=f"Jail Manager removed by {ctx.author}")
            await ctx.send(embed=cleed_embed("Jail Manager Removed", f"Removed {role.mention} from {member.mention}."))
        else:
            await ctx.send(embed=cleed_embed("No Change", f"{member.mention} is not a Jail Manager."))

    @commands.command(name="jail")
    async def jail_prefix(self, ctx: commands.Context, member: discord.Member) -> None:
        if not ctx.guild or not self._is_jail_manager(ctx.guild, ctx.author):
            return await ctx.send("Jail Manager or Owner required.")
        role, stripped = await self.apply_jail(ctx.guild, member, ctx.author)
        await ctx.send(embed=cleed_embed("Member Jailed", f"{member.mention} placed in {role.mention}.\\nStripped **{stripped}** role(s) and blocked all message permissions."))

    @commands.command(name="rfjail")
    async def rfjail_prefix(self, ctx: commands.Context, member: discord.Member) -> None:
        if not ctx.guild or not self._is_jail_manager(ctx.guild, ctx.author):
            return await ctx.send("Jail Manager or Owner required.")
        restored = await self.release_jail(ctx.guild, member, ctx.author)
        await ctx.send(embed=cleed_embed("Released From Jail", f"{member.mention} released. Restored **{restored}** role(s)."))


async def setup(bot: commands.Bot) -> None:
    await bot.add_cog(WarnJailCog(bot))
`;
}

function pyRaid() {
  return `import discord
from discord import app_commands
from discord.ext import commands
import config
from utils.embeds import cleed_embed, em, get_or_create_role


class RaidCog(commands.Cog):
    """Raid Protection: Apply-to-join lockdown, bulk triage, inviter blacklist, and full server shield."""

    def __init__(self, bot: commands.Bot) -> None:
        self.bot = bot

    @app_commands.command(name="raid_protection", description="Enable or disable Apply-to-Join raid protection.")
    @app_commands.choices(state=[app_commands.Choice(name="Enable", value="1"), app_commands.Choice(name="Disable", value="0")])
    async def raid_protection(self, interaction: discord.Interaction, state: app_commands.Choice[str]) -> None:
        if not interaction.guild:
            return
        self.bot.db.set_config(interaction.guild.id, "raid_enabled", int(state.value))
        e_raid = em(self.bot, interaction.guild.id, "cleed_raid")
        await interaction.response.send_message(
            embed=cleed_embed(f"{e_raid} Raid Protection", f"Apply-to-Join screening is now **{'Enabled' if state.value == '1' else 'Disabled'}**.")
        )

    @app_commands.command(name="blacklist", description="Blacklist a user so inviting anyone bans them immediately.")
    async def blacklist(self, interaction: discord.Interaction, user_inv: discord.Member) -> None:
        if not interaction.guild:
            return
        self.bot.db.conn.execute(
            "INSERT OR IGNORE INTO raid_blacklist (guild_id, user_id) VALUES (?, ?)",
            (interaction.guild.id, user_inv.id),
        )
        self.bot.db.conn.commit()
        await interaction.response.send_message(embed=cleed_embed("Inviter Blacklisted", f"{user_inv.mention} will be banned if they invite anyone."))

    @app_commands.command(name="unblacklist", description="Remove a user from the inviter raid blacklist.")
    async def unblacklist(self, interaction: discord.Interaction, user_inv: discord.Member) -> None:
        if not interaction.guild or not self.bot.db.is_trusted_owner(interaction.guild.id, interaction.guild.owner_id, interaction.user.id):
            return await interaction.response.send_message("Owner only.", ephemeral=True)
        removed = self.bot.db.remove_raid_blacklist(interaction.guild.id, user_inv.id)
        msg = f"⚪ Removed {user_inv.mention} from the inviter blacklist." if removed else f"{user_inv.mention} was not blacklisted."
        await interaction.response.send_message(embed=cleed_embed("Blacklist Updated", msg))

    @app_commands.command(name="raidmanager", description="Assign the shared ☢️ Raid Manager role.")
    async def raidmanager(self, interaction: discord.Interaction, user: discord.Member) -> None:
        if not interaction.guild or not self.bot.db.is_trusted_owner(interaction.guild.id, interaction.guild.owner_id, interaction.user.id):
            return await interaction.response.send_message("Owner only.", ephemeral=True)
        role = await get_or_create_role(interaction.guild, config.ROLE_RAID_MANAGER, color=discord.Color(0xDA373C))
        self.bot.db.set_config(interaction.guild.id, "raid_manager_role_id", role.id)
        await user.add_roles(role, reason="Assigned Raid Manager")
        await interaction.response.send_message(embed=cleed_embed("Raid Manager Assigned", f"🟢 {user.mention} received {role.mention}."))

    @app_commands.command(name="raidmanager_remove", description="Remove the ☢️ Raid Manager role from a user.")
    async def raidmanager_remove(self, interaction: discord.Interaction, user: discord.Member) -> None:
        if not interaction.guild or not self.bot.db.is_trusted_owner(interaction.guild.id, interaction.guild.owner_id, interaction.user.id):
            return await interaction.response.send_message("Owner only.", ephemeral=True)
        cfg = self.bot.db.get_config(interaction.guild.id)
        role = interaction.guild.get_role(cfg["raid_manager_role_id"]) if cfg["raid_manager_role_id"] else discord.utils.get(interaction.guild.roles, name=config.ROLE_RAID_MANAGER)
        if not role or role not in user.roles:
            return await interaction.response.send_message(embed=cleed_embed("No Change", f"{user.mention} is not a Raid Manager."), ephemeral=True)
        await user.remove_roles(role, reason=f"Raid Manager removed by {interaction.user}")
        await interaction.response.send_message(embed=cleed_embed("Raid Manager Removed", f"⚪ Removed {role.mention} from {user.mention}."))

    @commands.command(name="rmraidmanager")
    async def rmraidmanager_prefix(self, ctx: commands.Context, member: discord.Member) -> None:
        if not ctx.guild or not self.bot.db.is_trusted_owner(ctx.guild.id, ctx.guild.owner_id, ctx.author.id):
            return await ctx.send("Owner only.")
        cfg = self.bot.db.get_config(ctx.guild.id)
        role = ctx.guild.get_role(cfg["raid_manager_role_id"]) if cfg["raid_manager_role_id"] else discord.utils.get(ctx.guild.roles, name=config.ROLE_RAID_MANAGER)
        if role and role in member.roles:
            await member.remove_roles(role, reason=f"Raid Manager removed by {ctx.author}")
            await ctx.send(embed=cleed_embed("Raid Manager Removed", f"⚪ Removed {role.mention} from {member.mention}."))
        else:
            await ctx.send(embed=cleed_embed("No Change", f"{member.mention} is not a Raid Manager."))

    @app_commands.command(name="muteall", description="Server-mute everyone in a voice channel.")
    async def muteall(self, interaction: discord.Interaction, vc: discord.VoiceChannel) -> None:
        if not interaction.guild:
            return
        count = 0
        for m in vc.members:
            try:
                await m.edit(mute=True, reason="Raid protection muteall")
                count += 1
            except discord.HTTPException:
                pass
        await interaction.response.send_message(embed=cleed_embed("Voice Channel Muted", f"Muted **{count}** members in {vc.mention}."))

    @app_commands.command(name="protect_server", description="Toggle full server lockdown (Apply-to-Join + block chat/VC).")
    @app_commands.choices(state=[app_commands.Choice(name="Enable", value="1"), app_commands.Choice(name="Disable", value="0")])
    async def protect_server(self, interaction: discord.Interaction, state: app_commands.Choice[str]) -> None:
        if not interaction.guild:
            return
        enabled = state.value == "1"
        self.bot.db.set_config(interaction.guild.id, "protect_server_enabled", int(enabled))
        for ch in interaction.guild.channels:
            try:
                await ch.set_permissions(
                    interaction.guild.default_role,
                    send_messages=None if not enabled else False,
                    connect=None if not enabled else False,
                )
            except discord.HTTPException:
                pass
        await interaction.response.send_message(
            embed=cleed_embed("Server Protection Lockdown", f"Global lockdown is now **{'Active' if enabled else 'Lifted'}**.")
        )

    antiraid_group = app_commands.Group(name="antiraid", description="Anti-Raid join-burst detection & thresholds.")

    @antiraid_group.command(name="enable", description="Enable Anti-Raid join-burst protection.")
    async def ar_enable(self, interaction: discord.Interaction) -> None:
        if not interaction.guild or not self.bot.db.is_trusted_owner(interaction.guild.id, interaction.guild.owner_id, interaction.user.id):
            return await interaction.response.send_message("Owner only.", ephemeral=True)
        cfg = self.bot.db.get_json_cfg(interaction.guild.id, "antiraid", {"on": False, "joins": 6, "seconds": 10, "min_age": 7})
        cfg["on"] = True
        self.bot.db.set_json_cfg(interaction.guild.id, "antiraid", cfg)
        await interaction.response.send_message(embed=cleed_embed("Anti-Raid Enabled", f"Watching for **{cfg['joins']} joins / {cfg['seconds']}s** (min age \`{cfg['min_age']}d\`)."))

    @antiraid_group.command(name="disable", description="Disable Anti-Raid join-burst protection.")
    async def ar_disable(self, interaction: discord.Interaction) -> None:
        if not interaction.guild or not self.bot.db.is_trusted_owner(interaction.guild.id, interaction.guild.owner_id, interaction.user.id):
            return await interaction.response.send_message("Owner only.", ephemeral=True)
        cfg = self.bot.db.get_json_cfg(interaction.guild.id, "antiraid", {"on": False, "joins": 6, "seconds": 10, "min_age": 7})
        cfg["on"] = False
        self.bot.db.set_json_cfg(interaction.guild.id, "antiraid", cfg)
        await interaction.response.send_message(embed=cleed_embed("Anti-Raid Disabled", "Join-burst detection paused."))

    @antiraid_group.command(name="threshold", description="Set Anti-Raid join count, time window, and min account age.")
    async def ar_threshold(
        self,
        interaction: discord.Interaction,
        joins: app_commands.Range[int, 2, 200],
        seconds: app_commands.Range[int, 1, 600],
        min_age: app_commands.Range[int, 0, 365] = 7,
    ) -> None:
        if not interaction.guild or not self.bot.db.is_trusted_owner(interaction.guild.id, interaction.guild.owner_id, interaction.user.id):
            return await interaction.response.send_message("Owner only.", ephemeral=True)
        cfg = self.bot.db.get_json_cfg(interaction.guild.id, "antiraid", {"on": False, "joins": 6, "seconds": 10, "min_age": 7})
        cfg.update({"joins": joins, "seconds": seconds, "min_age": min_age})
        self.bot.db.set_json_cfg(interaction.guild.id, "antiraid", cfg)
        await interaction.response.send_message(embed=cleed_embed("Anti-Raid Threshold Updated", f"Limit: **{joins} joins in {seconds}s** • Min age: **{min_age}d**."))


async def setup(bot: commands.Bot) -> None:
    await bot.add_cog(RaidCog(bot))
`;
}

function pyProtectRole() {
  return `import logging
import discord
from discord import app_commands
from discord.ext import commands
import config
from utils.embeds import cleed_embed, em, find_audit_executor

log = logging.getLogger("CleedBot.ProtectRole")


class ProtectRoleCog(commands.Cog):
    """Standalone Protect Role guard: granting ANY permission bit to ANY role triggers instant revert + kick."""

    protectrole_group = app_commands.Group(
        name="protectrole",
        description="Block any unauthorized permission grant to any role (instant kick + revert).",
    )

    def __init__(self, bot: commands.Bot) -> None:
        self.bot = bot
        self._recent_blocks: dict[int, list[str]] = {}

    def _is_owner(self, interaction: discord.Interaction) -> bool:
        return bool(
            interaction.guild
            and self.bot.db.is_trusted_owner(
                interaction.guild.id, interaction.guild.owner_id, interaction.user.id
            )
        )

    @protectrole_group.command(name="enable", description="Enable Protect Role (any perm added to a role = instant kick + revert).")
    async def pr_enable(self, interaction: discord.Interaction) -> None:
        if not self._is_owner(interaction):
            return await interaction.response.send_message("Owner or Second Owner only.", ephemeral=True)
        self.bot.db.set_config(interaction.guild.id, "protect_role_enabled", 1)
        e_role = em(self.bot, interaction.guild.id, "cleed_role")
        await interaction.response.send_message(
            embed=cleed_embed(
                f"{e_role} Protect Role Enabled",
                "🟢 **Active** — works independently of Antinuke.\\n\\n"
                "If any non-owner grants **any** permission to **any** role:\\n"
                "• The role permissions are **reverted immediately**.\\n"
                "• The actor is **kicked instantly** and logged to Mod Log / Owner DM.",
                color=config.EMBED_OK,
                bot_user=self.bot.user,
            )
        )

    @protectrole_group.command(name="disable", description="Disable Protect Role permission-grant guard.")
    async def pr_disable(self, interaction: discord.Interaction) -> None:
        if not self._is_owner(interaction):
            return await interaction.response.send_message("Owner or Second Owner only.", ephemeral=True)
        self.bot.db.set_config(interaction.guild.id, "protect_role_enabled", 0)
        await interaction.response.send_message(
            embed=cleed_embed(
                "Protect Role Disabled",
                "⚪ Role permission grants are no longer blocked by Protect Role.",
                bot_user=self.bot.user,
            )
        )

    @protectrole_group.command(name="status", description="Check Protect Role status and recent blocked attempts.")
    async def pr_status(self, interaction: discord.Interaction) -> None:
        if not interaction.guild:
            return
        cfg = self.bot.db.get_config(interaction.guild.id)
        enabled = bool(cfg.get("protect_role_enabled", 0))
        recent = self._recent_blocks.get(interaction.guild.id, [])[-5:]
        history = "\\n".join(f"• {line}" for line in recent) if recent else "No blocked permission grants recorded yet."
        await interaction.response.send_message(
            embed=cleed_embed(
                "Protect Role Status",
                f"**Status**\\n{'🟢 Enabled' if enabled else '⚪ Disabled'}\\n\\n"
                f"**Mode**\\nZero-tolerance (any added permission bit triggers revert + kick)\\n\\n"
                f"**Recent Blocks**\\n{history}",
                bot_user=self.bot.user,
            )
        )

    @commands.Cog.listener()
    async def on_guild_role_update(self, before: discord.Role, after: discord.Role) -> None:
        guild = after.guild
        cfg = self.bot.db.get_config(guild.id)
        if not cfg.get("protect_role_enabled", 0):
            return

        added_perms = after.permissions.value & ~before.permissions.value
        if added_perms == 0:
            return

        actor = await find_audit_executor(guild, discord.AuditLogAction.role_update, target_id=after.id)
        if actor is None or (self.bot.user and actor.id == self.bot.user.id):
            return
        if self.bot.db.is_trusted_owner(guild.id, guild.owner_id, actor.id):
            return

        added_names = [
            name.replace("_", " ").title()
            for name, val in discord.Permissions(added_perms)
            if val
        ]
        perm_list = ", ".join(added_names[:10]) or hex(added_perms)
        if len(added_names) > 10:
            perm_list += f" (+{len(added_names) - 10} more)"

        reverted = False
        revert_err = ""
        try:
            await after.edit(
                permissions=before.permissions,
                reason="CleedBot Protect Role: unauthorized permission grant",
            )
            reverted = True
        except discord.HTTPException as exc:
            revert_err = str(exc)

        kicked = False
        kick_err = ""
        member = guild.get_member(actor.id)
        if member is None:
            try:
                member = await guild.fetch_member(actor.id)
            except discord.HTTPException:
                member = None

        if member is not None:
            try:
                await member.kick(
                    reason=f"CleedBot Protect Role: granted permissions to @{after.name} ({perm_list[:120]})"
                )
                kicked = True
            except discord.Forbidden:
                kick_err = "Missing kick_members permission or bot role is below the actor."
            except discord.HTTPException as exc:
                kick_err = str(exc)
        else:
            kick_err = "Actor is no longer in the server."

        summary = f"<@{actor.id}> on @{after.name} ({perm_list[:48]}) — kick:{'ok' if kicked else 'fail'}"
        self._recent_blocks.setdefault(guild.id, []).append(summary)

        alert = cleed_embed(
            "Protect Role Triggered",
            f"**Actor**\\n<@{actor.id}> (\`{actor.id}\`)\\n\\n"
            f"**Role**\\n{after.mention} (\`{after.id}\`)\\n\\n"
            f"**Added Permissions**\\n{perm_list}\\n\\n"
            f"**Role Reverted**\\n{'🟢 Yes' if reverted else f'🔴 Failed ({revert_err})'}\\n\\n"
            f"**Actor Kicked**\\n{'🟢 Kicked immediately' if kicked else f'🔴 Failed ({kick_err})'}",
            color=config.EMBED_ALERT,
            bot_user=self.bot.user,
        )

        mod_log_id = cfg.get("mod_log_channel_id")
        if mod_log_id:
            ch = guild.get_channel(int(mod_log_id))
            if ch:
                try:
                    await ch.send(embed=alert)
                except discord.HTTPException:
                    pass
        if guild.owner:
            try:
                await guild.owner.send(embed=alert)
            except discord.HTTPException:
                pass
        log.warning("Protect Role blocked %s editing %s in %s (reverted=%s kicked=%s)", actor.id, after.id, guild.id, reverted, kicked)


async def setup(bot: commands.Bot) -> None:
    await bot.add_cog(ProtectRoleCog(bot))
`;
}

function pyAutomod() {
  return `import re
import time
from collections import defaultdict, deque
from datetime import timedelta
import discord
from discord import app_commands
from discord.ext import commands
import config
from utils.embeds import cleed_embed, NO_PING

LINK_RE = re.compile(r"(https?://|discord\\.gg/|discord\\.com/invite/)\\S+", re.I)
DEFAULT_AM = {
    "on": False,
    "link": {"on": False, "punish": "timeout"},
    "spam": {"on": False, "thr": [5, 5], "punish": "timeout"},
    "mention": {"on": False, "thr": [5, 10], "punish": "timeout"},
    "caps": {"on": False, "pct": 70, "min": 10, "punish": "warn"},
    "bad": {"on": False, "words": [], "punish": "warn"},
}
AM_PUNISH = [
    app_commands.Choice(name="Warn", value="warn"),
    app_commands.Choice(name="Timeout 10m", value="timeout"),
    app_commands.Choice(name="Kick", value="kick"),
    app_commands.Choice(name="Ban", value="ban"),
]


class AutomodCog(commands.Cog):
    automod_group = app_commands.Group(name="automod", description="Automated chat moderation filters.")
    antilink_group = app_commands.Group(name="antilink", description="Anti-link settings.", parent=automod_group)
    antispam_group = app_commands.Group(name="antispam", description="Anti-spam settings.", parent=automod_group)
    mention_group = app_commands.Group(name="mention", description="Mass-mention filter.", parent=automod_group)
    caps_group = app_commands.Group(name="caps", description="Excessive caps filter.", parent=automod_group)
    badword_group = app_commands.Group(name="badword", description="Blocked word filter.", parent=automod_group)

    def __init__(self, bot: commands.Bot) -> None:
        self.bot = bot
        self._spam: dict[tuple[int, int], deque[float]] = defaultdict(deque)
        self._ment: dict[tuple[int, int], deque[float]] = defaultdict(deque)

    def _cfg(self, guild_id: int) -> dict:
        return self.bot.db.get_json_cfg(guild_id, "automod", DEFAULT_AM)

    def _save(self, guild_id: int, data: dict) -> None:
        self.bot.db.set_json_cfg(guild_id, "automod", data)

    def _is_owner(self, interaction: discord.Interaction) -> bool:
        return bool(
            interaction.guild
            and self.bot.db.is_trusted_owner(
                interaction.guild.id, interaction.guild.owner_id, interaction.user.id
            )
        )

    @automod_group.command(name="enable", description="Enable Auto-Mod.")
    async def am_enable(self, interaction: discord.Interaction) -> None:
        if not self._is_owner(interaction):
            return await interaction.response.send_message("Owner only.", ephemeral=True)
        cfg = self._cfg(interaction.guild.id)
        cfg["on"] = True
        self._save(interaction.guild.id, cfg)
        await interaction.response.send_message(embed=cleed_embed("Auto-Mod Enabled", "🟢 Auto-Mod protection is now active.", color=config.EMBED_OK))

    @automod_group.command(name="disable", description="Disable Auto-Mod.")
    async def am_disable(self, interaction: discord.Interaction) -> None:
        if not self._is_owner(interaction):
            return await interaction.response.send_message("Owner only.", ephemeral=True)
        cfg = self._cfg(interaction.guild.id)
        cfg["on"] = False
        self._save(interaction.guild.id, cfg)
        await interaction.response.send_message(embed=cleed_embed("Auto-Mod Disabled", "⚪ Auto-Mod has been paused."))

    @automod_group.command(name="panel", description="View all Auto-Mod filters, thresholds, and punishments.")
    async def am_panel(self, interaction: discord.Interaction) -> None:
        if not interaction.guild:
            return
        cfg = self._cfg(interaction.guild.id)
        def dot(flag: bool) -> str:
            return "🟢" if flag else "⚪"
        desc = (
            f"**Engine:** {dot(cfg['on'])} **{'ON' if cfg['on'] else 'OFF'}**\\n\\n"
            f"{dot(cfg['link']['on'])} **Anti-Link** — punish: \`{cfg['link']['punish']}\`\\n"
            f"{dot(cfg['spam']['on'])} **Anti-Spam** — \`{cfg['spam']['thr'][0]} msgs / {cfg['spam']['thr'][1]}s\` • \`{cfg['spam']['punish']}\`\\n"
            f"{dot(cfg['mention']['on'])} **Mass Mention** — \`{cfg['mention']['thr'][0]} / {cfg['mention']['thr'][1]}s\` • \`{cfg['mention']['punish']}\`\\n"
            f"{dot(cfg['caps']['on'])} **Caps** — \`{cfg['caps']['pct']}% (min {cfg['caps']['min']})\` • \`{cfg['caps']['punish']}\`\\n"
            f"{dot(cfg['bad']['on'])} **Bad Words** — \`{len(cfg['bad']['words'])}\` word(s) • \`{cfg['bad']['punish']}\`"
        )
        await interaction.response.send_message(embed=cleed_embed("Auto-Mod Panel", desc, bot_user=self.bot.user))

    @antilink_group.command(name="toggle", description="Toggle Anti-Link filter.")
    @app_commands.choices(punishment=AM_PUNISH)
    async def am_link(self, interaction: discord.Interaction, enabled: bool, punishment: app_commands.Choice[str] | None = None) -> None:
        if not self._is_owner(interaction):
            return await interaction.response.send_message("Owner only.", ephemeral=True)
        cfg = self._cfg(interaction.guild.id)
        cfg["link"]["on"] = enabled
        if punishment:
            cfg["link"]["punish"] = punishment.value
        self._save(interaction.guild.id, cfg)
        await interaction.response.send_message(embed=cleed_embed("Anti-Link Updated", f"{'🟢 Enabled' if enabled else '⚪ Disabled'} • Punish: \`{cfg['link']['punish']}\`"))

    @antispam_group.command(name="threshold", description="Configure Anti-Spam message limit and punishment.")
    @app_commands.choices(punishment=AM_PUNISH)
    async def am_spam(self, interaction: discord.Interaction, messages: app_commands.Range[int, 2, 50], seconds: app_commands.Range[int, 1, 120], enabled: bool = True, punishment: app_commands.Choice[str] | None = None) -> None:
        if not self._is_owner(interaction):
            return await interaction.response.send_message("Owner only.", ephemeral=True)
        cfg = self._cfg(interaction.guild.id)
        cfg["spam"]["on"] = enabled
        cfg["spam"]["thr"] = [messages, seconds]
        if punishment:
            cfg["spam"]["punish"] = punishment.value
        self._save(interaction.guild.id, cfg)
        await interaction.response.send_message(embed=cleed_embed("Anti-Spam Updated", f"{'🟢' if enabled else '⚪'} \`{messages} msgs / {seconds}s\` • Punish: \`{cfg['spam']['punish']}\`"))

    @mention_group.command(name="threshold", description="Configure Mass Mention filter.")
    @app_commands.choices(punishment=AM_PUNISH)
    async def am_mention(self, interaction: discord.Interaction, mentions: app_commands.Range[int, 1, 50], seconds: app_commands.Range[int, 1, 120], enabled: bool = True, punishment: app_commands.Choice[str] | None = None) -> None:
        if not self._is_owner(interaction):
            return await interaction.response.send_message("Owner only.", ephemeral=True)
        cfg = self._cfg(interaction.guild.id)
        cfg["mention"]["on"] = enabled
        cfg["mention"]["thr"] = [mentions, seconds]
        if punishment:
            cfg["mention"]["punish"] = punishment.value
        self._save(interaction.guild.id, cfg)
        await interaction.response.send_message(embed=cleed_embed("Mention Filter Updated", f"{'🟢' if enabled else '⚪'} \`{mentions} / {seconds}s\` • Punish: \`{cfg['mention']['punish']}\`"))

    @caps_group.command(name="threshold", description="Configure Caps filter percent and min length.")
    @app_commands.choices(punishment=AM_PUNISH)
    async def am_caps(self, interaction: discord.Interaction, percent: app_commands.Range[int, 10, 100], min_length: app_commands.Range[int, 4, 200] = 10, enabled: bool = True, punishment: app_commands.Choice[str] | None = None) -> None:
        if not self._is_owner(interaction):
            return await interaction.response.send_message("Owner only.", ephemeral=True)
        cfg = self._cfg(interaction.guild.id)
        cfg["caps"]["on"] = enabled
        cfg["caps"]["pct"] = percent
        cfg["caps"]["min"] = min_length
        if punishment:
            cfg["caps"]["punish"] = punishment.value
        self._save(interaction.guild.id, cfg)
        await interaction.response.send_message(embed=cleed_embed("Caps Filter Updated", f"{'🟢' if enabled else '⚪'} \`{percent}%\` (min \`{min_length}\`) • Punish: \`{cfg['caps']['punish']}\`"))

    @badword_group.command(name="add", description="Add comma-separated blocked words.")
    async def am_bad_add(self, interaction: discord.Interaction, words: str) -> None:
        if not self._is_owner(interaction):
            return await interaction.response.send_message("Owner only.", ephemeral=True)
        cfg = self._cfg(interaction.guild.id)
        added = [w.strip().lower() for w in words.split(",") if w.strip()]
        existing = set(cfg["bad"]["words"])
        for w in added:
            existing.add(w)
        cfg["bad"]["words"] = sorted(existing)
        cfg["bad"]["on"] = True
        self._save(interaction.guild.id, cfg)
        await interaction.response.send_message(embed=cleed_embed("Bad Words Updated", f"Added **{len(added)}** word(s). Total blocked: **{len(cfg['bad']['words'])}**."))

    @badword_group.command(name="remove", description="Remove comma-separated blocked words.")
    async def am_bad_rm(self, interaction: discord.Interaction, words: str) -> None:
        if not self._is_owner(interaction):
            return await interaction.response.send_message("Owner only.", ephemeral=True)
        cfg = self._cfg(interaction.guild.id)
        rm = {w.strip().lower() for w in words.split(",") if w.strip()}
        cfg["bad"]["words"] = [w for w in cfg["bad"]["words"] if w not in rm]
        self._save(interaction.guild.id, cfg)
        await interaction.response.send_message(embed=cleed_embed("Bad Words Updated", f"Remaining blocked words: **{len(cfg['bad']['words'])}**."))

    @badword_group.command(name="list", description="List blocked words.")
    async def am_bad_list(self, interaction: discord.Interaction) -> None:
        if not interaction.guild:
            return
        words = self._cfg(interaction.guild.id)["bad"]["words"]
        body = ", ".join(f"\`{w}\`" for w in words[:50]) if words else "No blocked words configured."
        await interaction.response.send_message(embed=cleed_embed("Blocked Words", body), ephemeral=True)

    async def _punish_member(self, message: discord.Message, punish: str, reason: str) -> None:
        try:
            await message.delete()
        except discord.HTTPException:
            pass
        m = message.author
        if not isinstance(m, discord.Member):
            return
        try:
            if punish == "timeout":
                await m.timeout(timedelta(minutes=10), reason=f"CleedBot Auto-Mod: {reason}")
            elif punish == "kick":
                await m.kick(reason=f"CleedBot Auto-Mod: {reason}")
            elif punish == "ban":
                await m.ban(reason=f"CleedBot Auto-Mod: {reason}", delete_message_seconds=0)
            await message.channel.send(
                embed=cleed_embed("Auto-Mod Action", f"{m.mention} flagged for **{reason}** • Action: \`{punish}\`", color=config.EMBED_ALERT),
                delete_after=6,
                allowed_mentions=NO_PING,
            )
        except discord.HTTPException:
            pass

    @commands.Cog.listener()
    async def on_message(self, message: discord.Message) -> None:
        if not message.guild or message.author.bot:
            return
        if self.bot.db.is_trusted_owner(message.guild.id, message.guild.owner_id, message.author.id):
            return
        cfg = self._cfg(message.guild.id)
        if not cfg.get("on"):
            return
        content = message.content or ""
        now = time.time()
        key = (message.guild.id, message.author.id)

        if cfg["link"]["on"] and LINK_RE.search(content):
            return await self._punish_member(message, cfg["link"]["punish"], "Anti-Link")

        if cfg["bad"]["on"] and cfg["bad"]["words"]:
            low = content.lower()
            for w in cfg["bad"]["words"]:
                if w and w in low:
                    return await self._punish_member(message, cfg["bad"]["punish"], f"Bad Word (\`{w}\`)")

        if cfg["spam"]["on"]:
            limit, window = cfg["spam"]["thr"]
            dq = self._spam[key]
            dq.append(now)
            while dq and now - dq[0] > window:
                dq.popleft()
            if len(dq) >= limit:
                dq.clear()
                return await self._punish_member(message, cfg["spam"]["punish"], "Anti-Spam")

        if cfg["mention"]["on"] and message.mentions:
            limit, window = cfg["mention"]["thr"]
            dq = self._ment[key]
            for _ in message.mentions:
                dq.append(now)
            while dq and now - dq[0] > window:
                dq.popleft()
            if len(dq) >= limit:
                dq.clear()
                return await self._punish_member(message, cfg["mention"]["punish"], "Mass Mention")

        if cfg["caps"]["on"]:
            letters = [c for c in content if c.isalpha()]
            if len(letters) >= cfg["caps"]["min"]:
                upper = sum(1 for c in letters if c.isupper())
                if (upper * 100 / len(letters)) >= cfg["caps"]["pct"]:
                    return await self._punish_member(message, cfg["caps"]["punish"], "Excessive Caps")


async def setup(bot: commands.Bot) -> None:
    await bot.add_cog(AutomodCog(bot))
`;
}

function pyNightLock() {
  return `import time
from datetime import datetime
import discord
from discord import app_commands
from discord.ext import commands, tasks
import config
from utils.embeds import cleed_embed, IST

NIGHT_REMOVE = [
    "administrator", "manage_guild", "manage_roles", "manage_channels", "manage_webhooks",
    "ban_members", "kick_members", "mention_everyone", "manage_nicknames", "manage_messages",
    "moderate_members", "manage_threads", "manage_events", "manage_expressions",
    "view_audit_log", "priority_speaker", "mute_members", "deafen_members", "move_members",
    "create_instant_invite", "view_guild_insights",
]
_VALID = set(discord.Permissions.VALID_FLAGS.keys())
NIGHT_VALUE = discord.Permissions(**{p: True for p in NIGHT_REMOVE if p in _VALID}).value
LOCK_PERMS = ("send_messages", "send_messages_in_threads", "connect")
LOCK_VALUE = discord.Permissions(**{n: True for n in LOCK_PERMS}).value

DEFAULT_NIGHT = {"on": False, "auto": False, "schedule": {"enabled": False, "on_h": 23, "on_m": 0, "off_h": 7, "off_m": 0}}
DEFAULT_LOCK = {"on": False}
DEFAULT_PANIC = {"on": False}


def _apply_mask(curr: int, saved: int, mask: int) -> int:
    return (curr & ~mask) | (saved & mask)


class NightLockCog(commands.Cog):
    night_group = app_commands.Group(name="night", description="Night Mode & IST schedule (strips management perms only, zero quarantine).")
    night_mode = app_commands.Group(name="mode", description="Manually enable or disable Night Mode.", parent=night_group)
    night_schedule = app_commands.Group(name="schedule", description="Daily IST Night Mode schedule.", parent=night_group)
    lockdown_group = app_commands.Group(name="lockdown", description="Lock or unlock @everyone messaging and VC connect.")
    panic_group = app_commands.Group(name="panic", description="Emergency Panic Mode (lockdown + night strip + delete invites).")

    def __init__(self, bot: commands.Bot) -> None:
        self.bot = bot
        self.night_loop.start()

    def cog_unload(self) -> None:
        self.night_loop.cancel()

    def _is_owner(self, interaction: discord.Interaction) -> bool:
        return bool(
            interaction.guild
            and self.bot.db.is_trusted_owner(
                interaction.guild.id, interaction.guild.owner_id, interaction.user.id
            )
        )

    async def enable_night(self, guild: discord.Guild) -> int:
        snap = self.bot.db.snap_get(guild.id, "night") or {"roles": {}, "mask": NIGHT_VALUE}
        orig = snap["roles"]
        changed = 0
        for r in guild.roles:
            if not (r.permissions.value & NIGHT_VALUE) or r >= guild.me.top_role:
                continue
            orig.setdefault(str(r.id), r.permissions.value)
            try:
                await r.edit(permissions=discord.Permissions(r.permissions.value & ~NIGHT_VALUE), reason="CleedBot Night Mode")
                changed += 1
            except discord.HTTPException:
                pass
        self.bot.db.snap_put(guild.id, "night", snap, int(time.time()))
        nm = self.bot.db.get_json_cfg(guild.id, "night", DEFAULT_NIGHT)
        nm["on"] = True
        self.bot.db.set_json_cfg(guild.id, "night", nm)
        return changed

    async def disable_night(self, guild: discord.Guild) -> int:
        snap = self.bot.db.snap_get(guild.id, "night")
        restored = 0
        if snap:
            mask = snap.get("mask", NIGHT_VALUE)
            for rid, val in snap.get("roles", {}).items():
                r = guild.get_role(int(rid))
                if not r:
                    continue
                target = _apply_mask(r.permissions.value, int(val), mask)
                if target == r.permissions.value:
                    continue
                try:
                    await r.edit(permissions=discord.Permissions(target), reason="CleedBot Night Mode Off")
                    restored += 1
                except discord.HTTPException:
                    pass
            self.bot.db.snap_del(guild.id, "night")
        nm = self.bot.db.get_json_cfg(guild.id, "night", DEFAULT_NIGHT)
        nm["on"] = False
        nm["auto"] = False
        self.bot.db.set_json_cfg(guild.id, "night", nm)
        return restored

    async def set_lockdown(self, guild: discord.Guild, enable: bool) -> None:
        role = guild.default_role
        if enable:
            if self.bot.db.snap_get(guild.id, "lock") is None:
                self.bot.db.snap_put(guild.id, "lock", {"value": role.permissions.value, "mask": LOCK_VALUE}, int(time.time()))
            p = role.permissions
            p.update(**{n: False for n in LOCK_PERMS})
            await role.edit(permissions=p, reason="CleedBot Lockdown")
        else:
            snap = self.bot.db.snap_get(guild.id, "lock")
            if snap:
                target = _apply_mask(role.permissions.value, snap["value"], snap["mask"])
                if target != role.permissions.value:
                    await role.edit(permissions=discord.Permissions(target), reason="CleedBot Lockdown Off")
                self.bot.db.snap_del(guild.id, "lock")
        self.bot.db.set_json_cfg(guild.id, "lock", {"on": enable})

    @night_mode.command(name="enable", description="Strip management perms while preserving chat & VC (zero quarantine).")
    async def nm_on(self, interaction: discord.Interaction) -> None:
        if not self._is_owner(interaction):
            return await interaction.response.send_message("Owner only.", ephemeral=True)
        await interaction.response.defer()
        n = await self.enable_night(interaction.guild)
        await interaction.followup.send(embed=cleed_embed("Night Mode Enabled", f"🟢 Stripped management perms from **{n}** role(s). Chat & VC remain open. Snapshot saved."))

    @night_mode.command(name="disable", description="Restore role permissions saved before Night Mode.")
    async def nm_off(self, interaction: discord.Interaction) -> None:
        if not self._is_owner(interaction):
            return await interaction.response.send_message("Owner only.", ephemeral=True)
        await interaction.response.defer()
        n = await self.disable_night(interaction.guild)
        await interaction.followup.send(embed=cleed_embed("Night Mode Disabled", f"⚪ Restored permissions on **{n}** role(s)."))

    @night_schedule.command(name="set", description="Set daily IST Night Mode window (24h HH:MM).")
    async def ns_set(self, interaction: discord.Interaction, on_time: str, off_time: str) -> None:
        if not self._is_owner(interaction):
            return await interaction.response.send_message("Owner only.", ephemeral=True)
        try:
            on_h, on_m = [int(x) for x in on_time.strip().split(":")]
            off_h, off_m = [int(x) for x in off_time.strip().split(":")]
            assert 0 <= on_h <= 23 and 0 <= on_m <= 59 and 0 <= off_h <= 23 and 0 <= off_m <= 59
        except (ValueError, AssertionError):
            return await interaction.response.send_message("Use 24h HH:MM format, e.g. \`23:00\` and \`07:00\`.", ephemeral=True)
        nm = self.bot.db.get_json_cfg(interaction.guild.id, "night", DEFAULT_NIGHT)
        nm["schedule"].update({"on_h": on_h, "on_m": on_m, "off_h": off_h, "off_m": off_m, "enabled": True})
        self.bot.db.set_json_cfg(interaction.guild.id, "night", nm)
        await interaction.response.send_message(embed=cleed_embed("Night Schedule Set", f"🟢 Daily IST window: \`{on_h:02d}:{on_m:02d}\` → \`{off_h:02d}:{off_m:02d}\`."))

    @night_schedule.command(name="enable", description="Enable daily IST Night Mode schedule.")
    async def ns_enable(self, interaction: discord.Interaction) -> None:
        if not self._is_owner(interaction):
            return await interaction.response.send_message("Owner only.", ephemeral=True)
        nm = self.bot.db.get_json_cfg(interaction.guild.id, "night", DEFAULT_NIGHT)
        nm["schedule"]["enabled"] = True
        self.bot.db.set_json_cfg(interaction.guild.id, "night", nm)
        await interaction.response.send_message(embed=cleed_embed("Night Schedule Enabled", "🟢 Auto Night Mode scheduler is ON (IST)."))

    @night_schedule.command(name="disable", description="Disable daily IST Night Mode schedule.")
    async def ns_disable(self, interaction: discord.Interaction) -> None:
        if not self._is_owner(interaction):
            return await interaction.response.send_message("Owner only.", ephemeral=True)
        nm = self.bot.db.get_json_cfg(interaction.guild.id, "night", DEFAULT_NIGHT)
        nm["schedule"]["enabled"] = False
        self.bot.db.set_json_cfg(interaction.guild.id, "night", nm)
        await interaction.response.send_message(embed=cleed_embed("Night Schedule Disabled", "⚪ Auto Night Mode scheduler is OFF."))

    @night_schedule.command(name="status", description="Show Night Mode status and IST schedule.")
    async def ns_status(self, interaction: discord.Interaction) -> None:
        if not interaction.guild:
            return
        nm = self.bot.db.get_json_cfg(interaction.guild.id, "night", DEFAULT_NIGHT)
        sch = nm["schedule"]
        await interaction.response.send_message(
            embed=cleed_embed(
                "Night Mode Status",
                f"**Mode:** {'🟢 ON' if nm['on'] else '⚪ OFF'}\\n"
                f"**Schedule:** {'🟢 ON' if sch['enabled'] else '⚪ OFF'} (\`{sch['on_h']:02d}:{sch['on_m']:02d}\` → \`{sch['off_h']:02d}:{sch['off_m']:02d}\` IST)",
            )
        )

    @lockdown_group.command(name="enable", description="Disable send_messages, thread send & VC connect for @everyone.")
    async def lk_on(self, interaction: discord.Interaction) -> None:
        if not self._is_owner(interaction):
            return await interaction.response.send_message("Owner only.", ephemeral=True)
        await interaction.response.defer()
        await self.set_lockdown(interaction.guild, True)
        await interaction.followup.send(embed=cleed_embed("Lockdown Enabled", "🟢 Server chat & VC locked via snapshot.", color=config.EMBED_ALERT))

    @lockdown_group.command(name="disable", description="Lift server lockdown and restore @everyone perms.")
    async def lk_off(self, interaction: discord.Interaction) -> None:
        if not self._is_owner(interaction):
            return await interaction.response.send_message("Owner only.", ephemeral=True)
        await interaction.response.defer()
        await self.set_lockdown(interaction.guild, False)
        await interaction.followup.send(embed=cleed_embed("Lockdown Lifted", "⚪ Restored @everyone permissions."))

    @panic_group.command(name="enable", description="Emergency Panic: Lockdown + Night strip + revoke invites + kick new joins.")
    async def pn_on(self, interaction: discord.Interaction) -> None:
        if not self._is_owner(interaction):
            return await interaction.response.send_message("Owner only.", ephemeral=True)
        await interaction.response.defer()
        await self.set_lockdown(interaction.guild, True)
        await self.enable_night(interaction.guild)
        deleted = 0
        try:
            for inv in await interaction.guild.invites():
                try:
                    await inv.delete(reason="CleedBot Panic Mode")
                    deleted += 1
                except discord.HTTPException:
                    pass
        except discord.HTTPException:
            pass
        self.bot.db.set_json_cfg(interaction.guild.id, "panic", {"on": True})
        await interaction.followup.send(embed=cleed_embed("Panic Mode ACTIVE", f"🔴 Lockdown + Night strip enabled.\\nRevoked **{deleted}** invite(s). Unauthorized joins will be kicked.", color=config.EMBED_ALERT))

    @panic_group.command(name="disable", description="Disable Panic Mode and restore saved snapshots.")
    async def pn_off(self, interaction: discord.Interaction) -> None:
        if not self._is_owner(interaction):
            return await interaction.response.send_message("Owner only.", ephemeral=True)
        await interaction.response.defer()
        self.bot.db.set_json_cfg(interaction.guild.id, "panic", {"on": False})
        await self.set_lockdown(interaction.guild, False)
        await self.disable_night(interaction.guild)
        await interaction.followup.send(embed=cleed_embed("Panic Mode Lifted", "⚪ Restored lockdown & night permission snapshots."))

    @commands.Cog.listener()
    async def on_member_join(self, member: discord.Member) -> None:
        if member.bot:
            return
        panic = self.bot.db.get_json_cfg(member.guild.id, "panic", DEFAULT_PANIC)
        if panic.get("on"):
            try:
                await member.kick(reason="CleedBot Panic Mode: unauthorized join")
            except discord.HTTPException:
                pass

    @tasks.loop(minutes=1)
    async def night_loop(self) -> None:
        await self.bot.wait_until_ready()
        now_ist = datetime.now(IST)
        cur = now_ist.hour * 60 + now_ist.minute
        for guild in self.bot.guilds:
            nm = self.bot.db.get_json_cfg(guild.id, "night", DEFAULT_NIGHT)
            sch = nm.get("schedule", {})
            if not sch.get("enabled"):
                continue
            start = sch["on_h"] * 60 + sch["on_m"]
            end = sch["off_h"] * 60 + sch["off_m"]
            in_window = (start <= cur < end) if start < end else (cur >= start or cur < end)
            if in_window and not nm.get("on"):
                await self.enable_night(guild)
                nm = self.bot.db.get_json_cfg(guild.id, "night", DEFAULT_NIGHT)
                nm["auto"] = True
                self.bot.db.set_json_cfg(guild.id, "night", nm)
            elif not in_window and nm.get("on") and nm.get("auto"):
                await self.disable_night(guild)


async def setup(bot: commands.Bot) -> None:
    await bot.add_cog(NightLockCog(bot))
`;
}

function pyLoggingBackup() {
  return `import json
import time
import uuid
import discord
from discord import app_commands
from discord.ext import commands
import config
from utils.embeds import cleed_embed

LOGGING_TYPES = [
    ("channel_logs", "channel-logs"),
    ("role_logs", "role-logs"),
    ("member_logs", "member-logs"),
    ("vc_logs", "vc-logs"),
    ("permission_logs", "permission-logs"),
    ("timeline", "timeline"),
    ("message_logs", "message-logs"),
]


class LoggingPanelView(discord.ui.View):
    def __init__(self, bot: commands.Bot) -> None:
        super().__init__(timeout=None)
        self.bot = bot

    @discord.ui.button(label="AUTO CREATE (7 Channels)", style=discord.ButtonStyle.success, custom_id="cleed:logging_auto_create")
    async def auto_create(self, interaction: discord.Interaction, button: discord.ui.Button) -> None:
        if not interaction.guild or not self.bot.db.is_trusted_owner(interaction.guild.id, interaction.guild.owner_id, interaction.user.id):
            return await interaction.response.send_message("Owner only.", ephemeral=True)
        await interaction.response.defer(ephemeral=True)
        g = interaction.guild
        ow = {
            g.default_role: discord.PermissionOverwrite(view_channel=False),
            g.me: discord.PermissionOverwrite(view_channel=True, send_messages=True, embed_links=True),
        }
        cat = await g.create_category("CLEEDBOT • LOGS", overwrites=ow, reason="CleedBot Auto Logging Setup")
        ids: dict[str, int] = {"auto_create_category": cat.id, "logging_enabled": 1}
        for col, name in LOGGING_TYPES:
            ch = await g.create_text_channel(name, category=cat, overwrites=ow, reason="CleedBot Logging")
            ids[col] = ch.id
        self.bot.db.conn.execute(
            "INSERT OR REPLACE INTO logging_config (guild_id, logging_enabled, channel_logs, role_logs, member_logs, vc_logs, permission_logs, timeline, message_logs, auto_create_category) "
            "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            (
                g.id, 1, ids["channel_logs"], ids["role_logs"], ids["member_logs"],
                ids["vc_logs"], ids["permission_logs"], ids["timeline"], ids["message_logs"], cat.id,
            ),
        )
        self.bot.db.conn.commit()
        await interaction.followup.send(
            embed=cleed_embed("Logging Category Created", f"🟢 Created **{cat.name}** with all 7 log channels and enabled logging.", color=config.EMBED_OK),
            ephemeral=True,
        )


class VerifyPanelView(discord.ui.View):
    def __init__(self, bot: commands.Bot, invite_url: str = "") -> None:
        super().__init__(timeout=None)
        self.bot = bot
        if invite_url:
            self.add_item(discord.ui.Button(label="Join Server", url=invite_url, style=discord.ButtonStyle.link))

    @discord.ui.button(label="Verify Me", style=discord.ButtonStyle.success, custom_id="cleed:verify_me")
    async def verify_btn(self, interaction: discord.Interaction, button: discord.ui.Button) -> None:
        g = interaction.guild
        m = interaction.user
        if not g or not isinstance(m, discord.Member):
            return
        row = self.bot.db.conn.execute("SELECT * FROM verification_config WHERE guild_id = ?", (g.id,)).fetchone()
        if not row or not row["enabled"]:
            return await interaction.response.send_message("Verification is OFF.", ephemeral=True)
        unv = g.get_role(int(row["unverified_role"] or 0))
        vr = g.get_role(int(row["verified_role"] or 0))
        if config.VERIFY_GUILD_ID:
            vg = self.bot.get_guild(config.VERIFY_GUILD_ID)
            if vg:
                try:
                    await vg.fetch_member(m.id)
                except discord.NotFound:
                    return await interaction.response.send_message("Please join the verification server first, then click Verify Me.", ephemeral=True)
                except discord.HTTPException:
                    pass
        if unv and unv in m.roles:
            try:
                await m.remove_roles(unv, reason="CleedBot verification passed")
            except discord.HTTPException:
                pass
        if vr and vr not in m.roles:
            try:
                await m.add_roles(vr, reason="CleedBot verification passed")
            except discord.HTTPException:
                pass
        try:
            await m.send(embed=cleed_embed(f"Welcome to {g.name}!", "🟢 Your verification is complete. Enjoy the server!", color=config.EMBED_OK))
        except discord.HTTPException:
            pass
        await interaction.response.send_message("🟢 Verified! Welcome to the server.", ephemeral=True)


class MasterView(discord.ui.View):
    def __init__(self, cog: "LoggingBackupCog", guild: discord.Guild) -> None:
        super().__init__(timeout=180)
        self.cog = cog
        self.guild = guild
        sel = discord.ui.Select(
            placeholder="Select a module view...",
            options=[
                discord.SelectOption(label="Overview", value="overview", description="All live security & setup states"),
                discord.SelectOption(label="Protect Role", value="protectrole", description="Role permission guard status"),
                discord.SelectOption(label="Anti-Raid", value="antiraid", description="Join-rate protection state"),
                discord.SelectOption(label="Control Modes", value="modes", description="Night, Lockdown & Panic"),
                discord.SelectOption(label="Auto-Mod", value="automod", description="Spam, link, caps & bad words"),
                discord.SelectOption(label="Config", value="config", description="Owners, Quarantine & Log channels"),
            ],
        )
        sel.callback = self._on_pick
        self.add_item(sel)

    async def _on_pick(self, interaction: discord.Interaction) -> None:
        val = interaction.data["values"][0]
        await interaction.response.edit_message(embed=self.cog._build_master_embed(self.guild, val), view=self)


class SetupView(discord.ui.View):
    def __init__(self, cog: "LoggingBackupCog", guild: discord.Guild) -> None:
        super().__init__(timeout=180)
        self.cog = cog
        self.guild = guild

    @discord.ui.button(label="Auto Setup (Logs + Roles)", style=discord.ButtonStyle.secondary, custom_id="cleed:setup_auto")
    async def auto_setup(self, interaction: discord.Interaction, button: discord.ui.Button) -> None:
        if not self.cog._is_owner(interaction):
            return await interaction.response.send_message("Owner only.", ephemeral=True)
        await interaction.response.defer(ephemeral=True)
        g = interaction.guild
        q_role = discord.utils.get(g.roles, name=config.ROLE_QUARANTINE)
        if not q_role:
            q_role = await g.create_role(name=config.ROLE_QUARANTINE, permissions=discord.Permissions.none(), reason="CleedBot Auto Setup")
        j_role = discord.utils.get(g.roles, name=config.ROLE_JAIL)
        if not j_role:
            j_role = await g.create_role(name=config.ROLE_JAIL, permissions=discord.Permissions.none(), reason="CleedBot Auto Setup")
        self.cog.bot.db.update_config(g.id, quarantine_role_id=q_role.id, jail_role_id=j_role.id)
        await interaction.followup.send(
            embed=cleed_embed("Auto Setup Complete", f"Quarantine: {q_role.mention}\\nJail: {j_role.mention}\\nNext: run \`/setupemojis\` & \`/logging panel\`.", bot_user=self.cog.bot.user),
            ephemeral=True,
        )


class LoggingBackupCog(commands.Cog):
    logging_group = app_commands.Group(name="logging", description="7-channel audit logging system.")
    backup_group = app_commands.Group(name="backup", description="SQLite configuration backups.")
    setup_group = app_commands.Group(name="setup", description="Interactive setup guide and verification gate.")
    config_group = app_commands.Group(name="config", description="Core owner, quarantine & log channel configuration.")

    def __init__(self, bot: commands.Bot) -> None:
        self.bot = bot

    async def cog_load(self) -> None:
        self.bot.add_view(LoggingPanelView(self.bot))
        self.bot.add_view(VerifyPanelView(self.bot, config.VERIFY_INVITE))

    def _is_owner(self, interaction: discord.Interaction) -> bool:
        return bool(
            interaction.guild
            and self.bot.db.is_trusted_owner(
                interaction.guild.id, interaction.guild.owner_id, interaction.user.id
            )
        )

    async def _send_log(self, guild: discord.Guild, log_type: str, embed: discord.Embed) -> None:
        row = self.bot.db.conn.execute("SELECT * FROM logging_config WHERE guild_id = ?", (guild.id,)).fetchone()
        if not row or not row["logging_enabled"]:
            return
        cid = row[log_type]
        if cid:
            ch = guild.get_channel(int(cid))
            if ch:
                try:
                    await ch.send(embed=embed)
                except discord.HTTPException:
                    pass

    @logging_group.command(name="panel", description="Open the logging panel with one-click AUTO CREATE.")
    async def log_panel(self, interaction: discord.Interaction) -> None:
        if not self._is_owner(interaction):
            return await interaction.response.send_message("Owner only.", ephemeral=True)
        row = self.bot.db.conn.execute("SELECT * FROM logging_config WHERE guild_id = ?", (interaction.guild.id,)).fetchone()
        enabled = bool(row and row["logging_enabled"])
        lines = []
        for col, name in LOGGING_TYPES:
            cid = row[col] if row else None
            lines.append(f"{'🟢' if cid else '⚪'} **{name}** — {f'<#{cid}>' if cid else 'Not set'}")
        embed = cleed_embed(
            "Logging Panel",
            f"**Status:** {'🟢 Enabled' if enabled else '⚪ Disabled'}\\n\\n" + "\\n".join(lines),
            bot_user=self.bot.user,
        )
        await interaction.response.send_message(embed=embed, view=LoggingPanelView(self.bot))

    @logging_group.command(name="enable", description="Enable logging.")
    async def log_enable(self, interaction: discord.Interaction) -> None:
        if not self._is_owner(interaction):
            return await interaction.response.send_message("Owner only.", ephemeral=True)
        self.bot.db.conn.execute(
            "INSERT INTO logging_config (guild_id, logging_enabled) VALUES (?, 1) "
            "ON CONFLICT(guild_id) DO UPDATE SET logging_enabled = 1",
            (interaction.guild.id,),
        )
        self.bot.db.conn.commit()
        await interaction.response.send_message(embed=cleed_embed("Logging Enabled", "🟢 All configured log channels are now active."))

    @logging_group.command(name="disable", description="Disable logging.")
    async def log_disable(self, interaction: discord.Interaction) -> None:
        if not self._is_owner(interaction):
            return await interaction.response.send_message("Owner only.", ephemeral=True)
        self.bot.db.conn.execute(
            "INSERT INTO logging_config (guild_id, logging_enabled) VALUES (?, 0) "
            "ON CONFLICT(guild_id) DO UPDATE SET logging_enabled = 0",
            (interaction.guild.id,),
        )
        self.bot.db.conn.commit()
        await interaction.response.send_message(embed=cleed_embed("Logging Disabled", "⚪ Audit logging has been paused."))

    # ---- Backups ----
    @backup_group.command(name="create", description="Create a JSON config snapshot in SQLite.")
    async def bk_create(self, interaction: discord.Interaction, label: str = "") -> None:
        if not self._is_owner(interaction):
            return await interaction.response.send_message("Owner only.", ephemeral=True)
        bid = uuid.uuid4().hex[:8]
        cfg = self.bot.db.get_config(interaction.guild.id)
        payload = {"backup_id": bid, "guild_id": interaction.guild.id, "label": label[:60], "created_at": int(time.time()), "config": cfg}
        self.bot.db.backup_add(bid, interaction.guild.id, payload["created_at"], label, False, payload)
        await interaction.response.send_message(embed=cleed_embed("Backup Created", f"ID: \`{bid}\` • Label: **{label or 'manual'}**", color=config.EMBED_OK))

    @backup_group.command(name="list", description="List saved backups for this server.")
    async def bk_list(self, interaction: discord.Interaction) -> None:
        if not self._is_owner(interaction):
            return await interaction.response.send_message("Owner only.", ephemeral=True)
        rows = self.bot.db.backup_list(interaction.guild.id)
        body = "\\n".join(f"• \`{r['id']}\` — {r['label'] or 'manual'} ({r['size_bytes']} B)" for r in rows[:15]) if rows else "No backups saved yet."
        await interaction.response.send_message(embed=cleed_embed("Saved Backups", body), ephemeral=True)

    @backup_group.command(name="info", description="Inspect a backup snapshot by ID.")
    async def bk_info(self, interaction: discord.Interaction, backup_id: str) -> None:
        if not self._is_owner(interaction):
            return await interaction.response.send_message("Owner only.", ephemeral=True)
        data = self.bot.db.backup_get(interaction.guild.id, backup_id.strip())
        if not data:
            return await interaction.response.send_message("Backup ID not found.", ephemeral=True)
        c = data.get("config", {})
        await interaction.response.send_message(
            embed=cleed_embed(
                f"Backup \`{backup_id}\`",
                f"Label: **{data.get('label') or 'manual'}**\\n"
                f"Antinuke: \`{bool(c.get('antinuke_enabled'))}\` • Protect Role: \`{bool(c.get('protect_role_enabled'))}\`\\n"
                f"Punishment: \`{c.get('antinuke_punishment', 'ban')}\`",
            ),
            ephemeral=True,
        )

    @backup_group.command(name="delete", description="Delete a backup snapshot by ID.")
    async def bk_delete(self, interaction: discord.Interaction, backup_id: str) -> None:
        if not self._is_owner(interaction):
            return await interaction.response.send_message("Owner only.", ephemeral=True)
        ok = self.bot.db.backup_del(interaction.guild.id, backup_id.strip())
        await interaction.response.send_message("🟢 Backup deleted." if ok else "Backup ID not found.", ephemeral=True)

    # ---- Config Group ----
    @config_group.command(name="addowner", description="Add a trusted second owner (Primary/Trusted Owner only).")
    async def cfg_addowner(self, interaction: discord.Interaction, user: discord.User) -> None:
        if not self._is_owner(interaction):
            return await interaction.response.send_message("Owner only.", ephemeral=True)
        self.bot.db.add_second_owner(interaction.guild.id, user.id, interaction.user.id)
        await interaction.response.send_message(embed=cleed_embed("Owner Added", f"Added {user.mention} as a trusted owner.", bot_user=self.bot.user), ephemeral=True)

    @config_group.command(name="removeowner", description="Remove a trusted second owner.")
    async def cfg_removeowner(self, interaction: discord.Interaction, user: discord.User) -> None:
        if not self._is_owner(interaction):
            return await interaction.response.send_message("Owner only.", ephemeral=True)
        ok = self.bot.db.remove_second_owner(interaction.guild.id, user.id)
        await interaction.response.send_message(embed=cleed_embed("Owner Removed" if ok else "Not Found", f"{user.mention} {'removed' if ok else 'is not in trusted owners'}.", bot_user=self.bot.user), ephemeral=True)

    @config_group.command(name="quarantine", description="Set the quarantine role & optional holding channel.")
    async def cfg_quarantine(self, interaction: discord.Interaction, role: discord.Role, channel: discord.TextChannel | None = None) -> None:
        if not self._is_owner(interaction):
            return await interaction.response.send_message("Owner only.", ephemeral=True)
        updates = {"quarantine_role_id": role.id}
        if channel:
            updates["quarantine_channel_id"] = channel.id
        self.bot.db.update_config(interaction.guild.id, **updates)
        extra = f"\\nChannel: {channel.mention}" if channel else ""
        await interaction.response.send_message(embed=cleed_embed("Quarantine Configured", f"Role: {role.mention}{extra}", bot_user=self.bot.user), ephemeral=True)

    @config_group.command(name="log", description="Set the primary log channel.")
    async def cfg_log(self, interaction: discord.Interaction, channel: discord.TextChannel) -> None:
        if not self._is_owner(interaction):
            return await interaction.response.send_message("Owner only.", ephemeral=True)
        self.bot.db.update_config(interaction.guild.id, log_channel_id=channel.id)
        await interaction.response.send_message(embed=cleed_embed("Log Channel Set", f"Logs routed to {channel.mention}.", bot_user=self.bot.user), ephemeral=True)

    @config_group.command(name="alert", description="Set the security alert channel.")
    async def cfg_alert(self, interaction: discord.Interaction, channel: discord.TextChannel) -> None:
        if not self._is_owner(interaction):
            return await interaction.response.send_message("Owner only.", ephemeral=True)
        self.bot.db.conn.execute(
            "INSERT INTO logging_config (guild_id, logging_enabled, timeline) VALUES (?, 1, ?) "
            "ON CONFLICT(guild_id) DO UPDATE SET timeline=excluded.timeline",
            (interaction.guild.id, channel.id),
        )
        self.bot.db.conn.commit()
        await interaction.response.send_message(embed=cleed_embed("Alert Channel Set", f"Alerts routed to {channel.mention}.", bot_user=self.bot.user), ephemeral=True)

    # ---- Master Panel & Setup ----
    def _build_master_embed(self, g: discord.Guild, section: str = "overview") -> discord.Embed:
        cfg = self.bot.db.get_config(g.id)
        am = self.bot.db.get_json_cfg(g.id, "automod", {"on": False})
        nm = self.bot.db.get_json_cfg(g.id, "night", {"on": False})
        lk = self.bot.db.get_json_cfg(g.id, "lock", {"on": False})
        pn = self.bot.db.get_json_cfg(g.id, "panic", {"on": False})
        lg = self.bot.db.conn.execute("SELECT logging_enabled, timeline FROM logging_config WHERE guild_id = ?", (g.id,)).fetchone()
        vc = self.bot.db.conn.execute("SELECT enabled FROM verification_config WHERE guild_id = ?", (g.id,)).fetchone()
        def s(v: bool) -> str:
            return "ON" if v else "OFF"
        if section == "protectrole":
            return cleed_embed("Master Panel · Protect Role", f"Status: **{s(bool(cfg.get('protect_role_enabled')))}**\\nReverts any role permission edit & kicks the actor immediately.", bot_user=self.bot.user)
        if section == "antiraid":
            return cleed_embed("Master Panel · Anti-Raid", f"Status: **{s(bool(cfg.get('raid_enabled')))}**\\nJoins Threshold: \`{cfg.get('raid_joins', 5)} / {cfg.get('raid_seconds', 10)}s\`", bot_user=self.bot.user)
        if section == "modes":
            return cleed_embed("Master Panel · Control Modes", f"• Night Mode: **{s(bool(nm.get('on')))}**\\n• Lockdown: **{s(bool(lk.get('on')))}**\\n• Panic Mode: **{s(bool(pn.get('on')))}**", bot_user=self.bot.user)
        if section == "automod":
            return cleed_embed("Master Panel · Auto-Mod", f"Status: **{s(bool(am.get('on')))}**\\nModules: Anti-Link, Anti-Spam, Mass Mention, Caps, Bad Words", bot_user=self.bot.user)
        if section == "config":
            q_id = cfg.get("quarantine_role_id")
            l_id = cfg.get("log_channel_id")
            a_id = lg["timeline"] if lg else None
            return cleed_embed(
                "Master Panel · Core Config",
                f"• Quarantine Role: {f'<@&{q_id}>' if q_id else 'Unset'}\\n"
                f"• Log Channel: {f'<#{l_id}>' if l_id else 'Unset'}\\n"
                f"• Alert Channel: {f'<#{a_id}>' if a_id else 'Unset'}\\n"
                f"• Antinuke Punishment: \`{cfg.get('antinuke_punishment', 'ban')}\`",
                bot_user=self.bot.user,
            )
        desc = (
            f"**Security**\\n"
            f"• Antinuke: **{s(bool(cfg.get('antinuke_enabled')))}** (\`{cfg.get('antinuke_punishment')}\`)\\n"
            f"• Protect Role: **{s(bool(cfg.get('protect_role_enabled')))}** (instant kick + revert)\\n"
            f"• Auto-Mod: **{s(bool(am.get('on')))}**\\n"
            f"• Raid Shield: **{s(bool(cfg.get('raid_enabled')))}**\\n\\n"
            f"**Control Modes**\\n"
            f"• Night: **{s(bool(nm.get('on')))}** • Lockdown: **{s(bool(lk.get('on')))}** • Panic: **{s(bool(pn.get('on')))}**\\n\\n"
            f"**Setup**\\n"
            f"• Logging: **{s(bool(lg and lg['logging_enabled']))}** • Verification: **{s(bool(vc and vc['enabled']))}**"
        )
        return cleed_embed("CleedBot Master Panel", desc, bot_user=self.bot.user)

    @app_commands.command(name="masterpanel", description="Open the unified CleedBot status dashboard.")
    async def masterpanel(self, interaction: discord.Interaction) -> None:
        if not interaction.guild:
            return
        await interaction.response.send_message(embed=self._build_master_embed(interaction.guild, "overview"), view=MasterView(self, interaction.guild))

    @setup_group.command(name="guide", description="Show the CleedBot step-by-step setup guide.")
    async def setup_guide(self, interaction: discord.Interaction) -> None:
        steps = (
            "1. Drag **CleedBot** role to the top of Server Settings → Roles.\\n"
            "2. Run \`/setupemojis\` to upload all 25 HD animated monochrome emojis.\\n"
            "3. Run \`/setuprole\` (or click **Auto Setup** below) to create Quarantine & Jail roles.\\n"
            "4. Run \`/logging panel\` and click **AUTO CREATE (7 Channels)**.\\n"
            "5. Run \`/protectrole enable\` and \`/antinuke config\`.\\n"
            "6. Run \`/masterpanel\` anytime for a live status overview."
        )
        await interaction.response.send_message(embed=cleed_embed("CleedBot Setup Guide", steps, bot_user=self.bot.user), view=SetupView(self, interaction.guild))

    @setup_group.command(name="verification", description="Configure Unverified role + #verify-here gate for new members.")
    @app_commands.choices(action=[
        app_commands.Choice(name="Enable", value="enable"),
        app_commands.Choice(name="Disable", value="disable"),
        app_commands.Choice(name="Status", value="status"),
    ])
    async def setup_verification(self, interaction: discord.Interaction, action: app_commands.Choice[str], role: discord.Role | None = None) -> None:
        if not self._is_owner(interaction):
            return await interaction.response.send_message("Owner only.", ephemeral=True)
        await interaction.response.defer(ephemeral=True)
        g = interaction.guild
        row = self.bot.db.conn.execute("SELECT * FROM verification_config WHERE guild_id = ?", (g.id,)).fetchone()
        if action.value == "status":
            on = bool(row and row["enabled"])
            return await interaction.followup.send(
                embed=cleed_embed("Verification Status", f"Status: **{'🟢 ON' if on else '⚪ OFF'}**"),
                ephemeral=True,
            )
        if action.value == "disable":
            if row:
                unv = g.get_role(int(row["unverified_role"] or 0))
                if unv:
                    for m in list(unv.members):
                        try:
                            await m.remove_roles(unv, reason="Verification disabled")
                        except discord.HTTPException:
                            pass
            self.bot.db.conn.execute("DELETE FROM verification_config WHERE guild_id = ?", (g.id,))
            self.bot.db.conn.commit()
            return await interaction.followup.send(embed=cleed_embed("Verification Disabled", "⚪ Gate turned off and waiting members released."), ephemeral=True)

        unv = await g.create_role(name="Unverified", permissions=discord.Permissions.none(), reason="CleedBot Verification")
        ow = {
            g.default_role: discord.PermissionOverwrite(view_channel=False),
            unv: discord.PermissionOverwrite(view_channel=True, read_message_history=True, send_messages=False),
            g.me: discord.PermissionOverwrite(view_channel=True, send_messages=True, embed_links=True),
        }
        ch = await g.create_text_channel("verify-here", overwrites=ow, reason="CleedBot Verification")
        for c in g.channels:
            if c.id != ch.id:
                try:
                    await c.set_permissions(unv, view_channel=False, reason="CleedBot Verification")
                except discord.HTTPException:
                    pass
        msg = await ch.send(
            embed=cleed_embed(f"Verify in {g.name}", "Click **Verify Me** below to unlock access to the server."),
            view=VerifyPanelView(self.bot, config.VERIFY_INVITE),
        )
        self.bot.db.conn.execute(
            "INSERT OR REPLACE INTO verification_config (guild_id, enabled, unverified_role, verified_role, verify_channel, panel_message) VALUES (?, 1, ?, ?, ?, ?)",
            (g.id, unv.id, role.id if role else None, ch.id, msg.id),
        )
        self.bot.db.conn.commit()
        await interaction.followup.send(embed=cleed_embed("Verification Enabled", f"🟢 Gate ready in {ch.mention} with role {unv.mention}."), ephemeral=True)

    # ---- Log event listeners ----
    @commands.Cog.listener()
    async def on_guild_channel_create(self, channel: discord.abc.GuildChannel) -> None:
        await self._send_log(channel.guild, "channel_logs", cleed_embed("Channel Created", f"#{channel.name} (\`{channel.id}\`)"))

    @commands.Cog.listener()
    async def on_guild_channel_delete(self, channel: discord.abc.GuildChannel) -> None:
        await self._send_log(channel.guild, "channel_logs", cleed_embed("Channel Deleted", f"#{channel.name} (\`{channel.id}\`)"))

    @commands.Cog.listener()
    async def on_guild_role_create(self, role: discord.Role) -> None:
        await self._send_log(role.guild, "role_logs", cleed_embed("Role Created", f"{role.mention} (\`{role.id}\`)"))

    @commands.Cog.listener()
    async def on_guild_role_delete(self, role: discord.Role) -> None:
        await self._send_log(role.guild, "role_logs", cleed_embed("Role Deleted", f"@{role.name} (\`{role.id}\`)"))

    @commands.Cog.listener()
    async def on_member_ban(self, guild: discord.Guild, user: discord.User) -> None:
        await self._send_log(guild, "member_logs", cleed_embed("Member Banned", f"{user} (\`{user.id}\`)", color=config.EMBED_ALERT))

    @commands.Cog.listener()
    async def on_member_unban(self, guild: discord.Guild, user: discord.User) -> None:
        await self._send_log(guild, "member_logs", cleed_embed("Member Unbanned", f"{user} (\`{user.id}\`)"))

    @commands.Cog.listener()
    async def on_message_delete(self, message: discord.Message) -> None:
        if message.guild and not message.author.bot:
            await self._send_log(message.guild, "message_logs", cleed_embed("Message Deleted", f"**{message.author}** in {message.channel.mention}:\\n{(message.content or '[no text]')[:800]}"))

    @commands.Cog.listener()
    async def on_message_edit(self, before: discord.Message, after: discord.Message) -> None:
        if before.guild and not before.author.bot and before.content != after.content:
            await self._send_log(before.guild, "message_logs", cleed_embed("Message Edited", f"**{before.author}** in {before.channel.mention}\\n**Before:** {(before.content or '')[:400]}\\n**After:** {(after.content or '')[:400]}"))

    @commands.Cog.listener()
    async def on_voice_state_update(self, member: discord.Member, before: discord.VoiceState, after: discord.VoiceState) -> None:
        if before.channel != after.channel:
            await self._send_log(member.guild, "vc_logs", cleed_embed("Voice Update", f"{member.mention}: \`{before.channel}\` → \`{after.channel}\`"))


async def setup(bot: commands.Bot) -> None:
    await bot.add_cog(LoggingBackupCog(bot))
`;
}

function pyGreetingsTickets() {
  return `import json
import discord
from discord import app_commands
from discord.ext import commands
import config
from utils.embeds import cleed_embed, NO_PING


class TicketControlView(discord.ui.View):
    def __init__(self, bot: commands.Bot) -> None:
        super().__init__(timeout=None)
        self.bot = bot

    @discord.ui.button(label="Close Ticket", style=discord.ButtonStyle.danger, custom_id="cleed:ticket_close")
    async def close_ticket(self, interaction: discord.Interaction, button: discord.ui.Button) -> None:
        if not interaction.guild or not isinstance(interaction.channel, discord.TextChannel):
            return
        self.bot.db.conn.execute("DELETE FROM tickets WHERE channel_id = ?", (interaction.channel.id,))
        self.bot.db.conn.commit()
        await interaction.response.send_message("Closing ticket in 3 seconds...")
        try:
            await interaction.channel.delete(reason=f"Ticket closed by {interaction.user}")
        except discord.HTTPException:
            pass

    @discord.ui.button(label="Ping Helper", style=discord.ButtonStyle.secondary, custom_id="cleed:ticket_ping")
    async def ping_helper(self, interaction: discord.Interaction, button: discord.ui.Button) -> None:
        if not interaction.guild:
            return
        sys_row = self.bot.db.conn.execute("SELECT helper_role FROM ticket_systems WHERE guild_id = ? LIMIT 1", (interaction.guild.id,)).fetchone()
        mention = f"<@&{sys_row['helper_role']}>" if (sys_row and sys_row["helper_role"]) else "Staff"
        await interaction.response.send_message(f"Assistance requested — {mention} ({interaction.user.mention})")


class TicketPanelView(discord.ui.View):
    def __init__(self, bot: commands.Bot, questions: list[str] | None = None) -> None:
        super().__init__(timeout=None)
        self.bot = bot
        self.selected_topic = (questions[0] if questions else "General Support")

    @discord.ui.button(label="Create Ticket", style=discord.ButtonStyle.success, custom_id="cleed:ticket_create")
    async def create_ticket(self, interaction: discord.Interaction, button: discord.ui.Button) -> None:
        g = interaction.guild
        if not g:
            return
        sys_row = self.bot.db.conn.execute("SELECT * FROM ticket_systems WHERE guild_id = ? ORDER BY id DESC LIMIT 1", (g.id,)).fetchone()
        if not sys_row:
            return await interaction.response.send_message("Ticket system is not configured.", ephemeral=True)
        cat = g.get_channel(int(sys_row["category_id"] or 0))
        helper = g.get_role(int(sys_row["helper_role"] or 0))
        ow = {
            g.default_role: discord.PermissionOverwrite(view_channel=False),
            interaction.user: discord.PermissionOverwrite(view_channel=True, send_messages=True, read_message_history=True),
            g.me: discord.PermissionOverwrite(view_channel=True, send_messages=True, manage_channels=True),
        }
        if helper:
            ow[helper] = discord.PermissionOverwrite(view_channel=True, send_messages=True, read_message_history=True)
        ch = await g.create_text_channel(f"ticket-{interaction.user.name[:16]}", category=cat if isinstance(cat, discord.CategoryChannel) else None, overwrites=ow)
        self.bot.db.conn.execute("INSERT OR REPLACE INTO tickets (channel_id, guild_id, user_id, question) VALUES (?, ?, ?, ?)", (ch.id, g.id, interaction.user.id, self.selected_topic))
        self.bot.db.conn.commit()
        await ch.send(
            content=interaction.user.mention,
            embed=cleed_embed("Support Ticket Opened", f"**Member:** {interaction.user.mention}\\n**Topic:** {self.selected_topic}"),
            view=TicketControlView(self.bot),
        )
        await interaction.response.send_message(f"🟢 Ticket created: {ch.mention}", ephemeral=True)


class JTCNameModal(discord.ui.Modal, title="Rename Voice Channel"):
    vc_name = discord.ui.TextInput(label="New VC Name", max_length=60)

    async def on_submit(self, interaction: discord.Interaction) -> None:
        if interaction.user.voice and interaction.user.voice.channel:
            await interaction.user.voice.channel.edit(name=self.vc_name.value.strip() or "Temp VC")
            await interaction.response.send_message("🟢 Voice channel renamed.", ephemeral=True)
        else:
            await interaction.response.send_message("Join your temp voice channel first.", ephemeral=True)


class JTCLimitModal(discord.ui.Modal, title="Set VC User Limit"):
    vc_limit = discord.ui.TextInput(label="User limit (0 for unlimited, max 99)", max_length=2)

    async def on_submit(self, interaction: discord.Interaction) -> None:
        if interaction.user.voice and interaction.user.voice.channel and self.vc_limit.value.isdigit():
            await interaction.user.voice.channel.edit(user_limit=min(99, int(self.vc_limit.value)))
            await interaction.response.send_message("🟢 User limit updated.", ephemeral=True)
        else:
            await interaction.response.send_message("Enter a valid number while inside your temp VC.", ephemeral=True)


class JTCPanelView(discord.ui.View):
    def __init__(self, bot: commands.Bot) -> None:
        super().__init__(timeout=None)
        self.bot = bot

    @discord.ui.button(label="Rename", style=discord.ButtonStyle.secondary, custom_id="cleed:jtc_rename")
    async def rename(self, interaction: discord.Interaction, button: discord.ui.Button) -> None:
        await interaction.response.send_modal(JTCNameModal())

    @discord.ui.button(label="Limit", style=discord.ButtonStyle.secondary, custom_id="cleed:jtc_limit")
    async def limit(self, interaction: discord.Interaction, button: discord.ui.Button) -> None:
        await interaction.response.send_modal(JTCLimitModal())

    @discord.ui.button(label="Lock / Unlock", style=discord.ButtonStyle.primary, custom_id="cleed:jtc_lock")
    async def toggle_lock(self, interaction: discord.Interaction, button: discord.ui.Button) -> None:
        if not interaction.guild or not interaction.user.voice or not interaction.user.voice.channel:
            return await interaction.response.send_message("Join your temp VC first.", ephemeral=True)
        vc = interaction.user.voice.channel
        row = self.bot.db.conn.execute("SELECT owner_id, locked FROM jtc_channels WHERE vc_id = ?", (vc.id,)).fetchone()
        if not row or row["owner_id"] != interaction.user.id:
            return await interaction.response.send_message("You do not own this temporary VC.", ephemeral=True)
        new_lock = 0 if row["locked"] else 1
        await vc.set_permissions(interaction.guild.default_role, connect=False if new_lock else None)
        self.bot.db.conn.execute("UPDATE jtc_channels SET locked = ? WHERE vc_id = ?", (new_lock, vc.id))
        self.bot.db.conn.commit()
        await interaction.response.send_message("🔒 VC locked." if new_lock else "🔓 VC unlocked.", ephemeral=True)


class GreetingsTicketsCog(commands.Cog):
    autorespond_group = app_commands.Group(name="autorespond", description="Keyword auto-responder commands.")

    def __init__(self, bot: commands.Bot) -> None:
        self.bot = bot

    async def cog_load(self) -> None:
        self.bot.add_view(TicketPanelView(self.bot))
        self.bot.add_view(TicketControlView(self.bot))
        self.bot.add_view(JTCPanelView(self.bot))

    def _is_owner(self, interaction: discord.Interaction) -> bool:
        return bool(
            interaction.guild
            and self.bot.db.is_trusted_owner(
                interaction.guild.id, interaction.guild.owner_id, interaction.user.id
            )
        )

    def _fmt(self, tmpl: str, member: discord.Member) -> str:
        age_days = (discord.utils.utcnow() - member.created_at).days
        return (
            tmpl.replace("{guild}", member.guild.name)
            .replace("{member}", member.display_name)
            .replace("{mention}", member.mention)
            .replace("{count}", str(member.guild.member_count or 0))
            .replace("{account_age}", f"{age_days}d")
        )

    @app_commands.command(name="setwelcome", description="Configure welcome message ({guild}, {member}, {mention}, {count}, {account_age}).")
    async def setwelcome(self, interaction: discord.Interaction, channel: discord.TextChannel, message: str, image_url: str = "") -> None:
        if not self._is_owner(interaction):
            return await interaction.response.send_message("Owner only.", ephemeral=True)
        self.bot.db.conn.execute(
            "INSERT INTO greeting_config (guild_id, welcome_enabled, welcome_channel, welcome_message, welcome_image) VALUES (?, 1, ?, ?, ?) "
            "ON CONFLICT(guild_id) DO UPDATE SET welcome_enabled=1, welcome_channel=excluded.welcome_channel, welcome_message=excluded.welcome_message, welcome_image=excluded.welcome_image",
            (interaction.guild.id, channel.id, message, image_url),
        )
        self.bot.db.conn.commit()
        await interaction.response.send_message(embed=cleed_embed("Welcome Configured", f"🟢 Posting to {channel.mention} with safe NO_PING mentions."))

    @app_commands.command(name="setleave", description="Configure leave message embed.")
    async def setleave(self, interaction: discord.Interaction, channel: discord.TextChannel, message: str, image_url: str = "") -> None:
        if not self._is_owner(interaction):
            return await interaction.response.send_message("Owner only.", ephemeral=True)
        self.bot.db.conn.execute(
            "INSERT INTO greeting_config (guild_id, leave_enabled, leave_channel, leave_message, leave_image) VALUES (?, 1, ?, ?, ?) "
            "ON CONFLICT(guild_id) DO UPDATE SET leave_enabled=1, leave_channel=excluded.leave_channel, leave_message=excluded.leave_message, leave_image=excluded.leave_image",
            (interaction.guild.id, channel.id, message, image_url),
        )
        self.bot.db.conn.commit()
        await interaction.response.send_message(embed=cleed_embed("Leave Configured", f"🟢 Leave messages will post in {channel.mention}."))

    @app_commands.command(name="deletewelcome", description="Disable and clear welcome messages.")
    async def deletewelcome(self, interaction: discord.Interaction) -> None:
        if not self._is_owner(interaction):
            return await interaction.response.send_message("Owner only.", ephemeral=True)
        self.bot.db.conn.execute("UPDATE greeting_config SET welcome_enabled=0, welcome_channel=NULL WHERE guild_id=?", (interaction.guild.id,))
        self.bot.db.conn.commit()
        await interaction.response.send_message("⚪ Welcome messages disabled.")

    @app_commands.command(name="deleteleave", description="Disable and clear leave messages.")
    async def deleteleave(self, interaction: discord.Interaction) -> None:
        if not self._is_owner(interaction):
            return await interaction.response.send_message("Owner only.", ephemeral=True)
        self.bot.db.conn.execute("UPDATE greeting_config SET leave_enabled=0, leave_channel=NULL WHERE guild_id=?", (interaction.guild.id,))
        self.bot.db.conn.commit()
        await interaction.response.send_message("⚪ Leave messages disabled.")

    @app_commands.command(name="humanrole", description="Set the auto-role assigned to new human members.")
    async def humanrole(self, interaction: discord.Interaction, role: discord.Role | None = None) -> None:
        if not self._is_owner(interaction):
            return await interaction.response.send_message("Owner only.", ephemeral=True)
        self.bot.db.conn.execute(
            "INSERT INTO guild_extra (guild_id, human_role) VALUES (?, ?) "
            "ON CONFLICT(guild_id) DO UPDATE SET human_role = excluded.human_role",
            (interaction.guild.id, role.id if role else None),
        )
        self.bot.db.conn.commit()
        await interaction.response.send_message(f"Human role set to {role.mention}." if role else "Human role cleared.")

    @autorespond_group.command(name="add", description="Add an automatic keyword reply.")
    async def ar_add(self, interaction: discord.Interaction, target: str, respond: str) -> None:
        if not self._is_owner(interaction):
            return await interaction.response.send_message("Owner only.", ephemeral=True)
        self.bot.db.conn.execute(
            "INSERT INTO autoresponders (guild_id, target, respond, enabled) VALUES (?, ?, ?, 1)",
            (interaction.guild.id, target.strip().lower(), respond),
        )
        self.bot.db.conn.commit()
        await interaction.response.send_message(f"🟢 Auto-responder added for \`{target}\`.")

    @autorespond_group.command(name="enable", description="Enable auto-responders.")
    async def ar_enable(self, interaction: discord.Interaction) -> None:
        if not self._is_owner(interaction):
            return await interaction.response.send_message("Owner only.", ephemeral=True)
        self.bot.db.conn.execute("INSERT OR REPLACE INTO autorespond_config (guild_id, enabled) VALUES (?, 1)", (interaction.guild.id,))
        self.bot.db.conn.commit()
        await interaction.response.send_message("🟢 Auto-responders enabled.")

    @autorespond_group.command(name="disable", description="Disable auto-responders.")
    async def ar_disable(self, interaction: discord.Interaction) -> None:
        if not self._is_owner(interaction):
            return await interaction.response.send_message("Owner only.", ephemeral=True)
        self.bot.db.conn.execute("INSERT OR REPLACE INTO autorespond_config (guild_id, enabled) VALUES (?, 0)", (interaction.guild.id,))
        self.bot.db.conn.commit()
        await interaction.response.send_message("⚪ Auto-responders disabled.")

    @app_commands.command(name="addticket", description="Deploy a persistent ticket creation panel.")
    async def addticket(self, interaction: discord.Interaction, system_channel: discord.TextChannel, helper_role: discord.Role, category: discord.CategoryChannel, question1: str = "General Support") -> None:
        if not self._is_owner(interaction):
            return await interaction.response.send_message("Owner only.", ephemeral=True)
        msg = await system_channel.send(
            embed=cleed_embed("Support Tickets", "Click **Create Ticket** below to reach the staff team."),
            view=TicketPanelView(self.bot, [question1]),
        )
        self.bot.db.conn.execute(
            "INSERT INTO ticket_systems (guild_id, system_channel, panel_message_id, helper_role, category_id, questions) VALUES (?, ?, ?, ?, ?, ?)",
            (interaction.guild.id, system_channel.id, msg.id, helper_role.id, category.id, json.dumps([question1])),
        )
        self.bot.db.conn.commit()
        await interaction.response.send_message(f"🟢 Ticket panel posted in {system_channel.mention}.", ephemeral=True)

    @app_commands.command(name="addjtc", description="Set up Join-to-Create temporary voice channels.")
    async def addjtc(self, interaction: discord.Interaction, vc: discord.VoiceChannel, panel_channel: discord.TextChannel) -> None:
        if not self._is_owner(interaction):
            return await interaction.response.send_message("Owner only.", ephemeral=True)
        msg = await panel_channel.send(
            embed=cleed_embed("Voice Controls (JTC)", "Join the hub VC to create your own room. Use the buttons below to manage it."),
            view=JTCPanelView(self.bot),
        )
        self.bot.db.conn.execute(
            "INSERT INTO jtc_systems (guild_id, hub_vc, panel_channel, panel_message_id) VALUES (?, ?, ?, ?)",
            (interaction.guild.id, vc.id, panel_channel.id, msg.id),
        )
        self.bot.db.conn.commit()
        await interaction.response.send_message(f"🟢 JTC configured on {vc.mention} with panel in {panel_channel.mention}.", ephemeral=True)

    @commands.Cog.listener()
    async def on_member_join(self, member: discord.Member) -> None:
        if member.bot:
            return
        g = member.guild
        # Verification gate takes priority over human role
        vrow = self.bot.db.conn.execute("SELECT enabled, unverified_role FROM verification_config WHERE guild_id = ?", (g.id,)).fetchone()
        if vrow and vrow["enabled"] and vrow["unverified_role"]:
            unv = g.get_role(int(vrow["unverified_role"]))
            if unv:
                try:
                    await member.add_roles(unv, reason="CleedBot Verification Gate")
                except discord.HTTPException:
                    pass
        else:
            erow = self.bot.db.conn.execute("SELECT human_role FROM guild_extra WHERE guild_id = ?", (g.id,)).fetchone()
            if erow and erow["human_role"]:
                role = g.get_role(int(erow["human_role"]))
                if role:
                    try:
                        await member.add_roles(role, reason="CleedBot Human Role")
                    except discord.HTTPException:
                        pass

        grow = self.bot.db.conn.execute("SELECT * FROM greeting_config WHERE guild_id = ?", (g.id,)).fetchone()
        if grow and grow["welcome_enabled"] and grow["welcome_channel"]:
            ch = g.get_channel(int(grow["welcome_channel"]))
            if ch:
                embed = cleed_embed(f"Welcome to {g.name}", self._fmt(grow["welcome_message"] or "Welcome {mention}!", member))
                if grow["welcome_image"]:
                    embed.set_image(url=grow["welcome_image"])
                try:
                    await ch.send(embed=embed, allowed_mentions=NO_PING)
                except discord.HTTPException:
                    pass

    @commands.Cog.listener()
    async def on_member_remove(self, member: discord.Member) -> None:
        g = member.guild
        grow = self.bot.db.conn.execute("SELECT * FROM greeting_config WHERE guild_id = ?", (g.id,)).fetchone()
        if grow and grow["leave_enabled"] and grow["leave_channel"]:
            ch = g.get_channel(int(grow["leave_channel"]))
            if ch:
                embed = cleed_embed("Member Left", self._fmt(grow["leave_message"] or "{member} left {guild}.", member))
                if grow["leave_image"]:
                    embed.set_image(url=grow["leave_image"])
                try:
                    await ch.send(embed=embed, allowed_mentions=NO_PING)
                except discord.HTTPException:
                    pass

    @commands.Cog.listener()
    async def on_message(self, message: discord.Message) -> None:
        if not message.guild or message.author.bot:
            return
        cfg = self.bot.db.conn.execute("SELECT enabled FROM autorespond_config WHERE guild_id = ?", (message.guild.id,)).fetchone()
        if cfg and not cfg["enabled"]:
            return
        low = (message.content or "").strip().lower()
        rows = self.bot.db.conn.execute("SELECT target, respond FROM autoresponders WHERE guild_id = ? AND enabled = 1", (message.guild.id,)).fetchall()
        for r in rows:
            if r["target"] == low:
                try:
                    await message.channel.send(r["respond"], allowed_mentions=NO_PING)
                except discord.HTTPException:
                    pass
                break

    @commands.Cog.listener()
    async def on_voice_state_update(self, member: discord.Member, before: discord.VoiceState, after: discord.VoiceState) -> None:
        g = member.guild
        if after.channel:
            sys_row = self.bot.db.conn.execute("SELECT hub_vc FROM jtc_systems WHERE guild_id = ? AND hub_vc = ?", (g.id, after.channel.id)).fetchone()
            if sys_row:
                temp = await g.create_voice_channel(f"{member.display_name}'s VC", category=after.channel.category)
                self.bot.db.conn.execute("INSERT OR REPLACE INTO jtc_channels (vc_id, guild_id, owner_id, locked) VALUES (?, ?, ?, 0)", (temp.id, g.id, member.id))
                self.bot.db.conn.commit()
                try:
                    await member.move_to(temp)
                except discord.HTTPException:
                    pass
        if before.channel and len(before.channel.members) == 0:
            row = self.bot.db.conn.execute("SELECT vc_id FROM jtc_channels WHERE vc_id = ?", (before.channel.id,)).fetchone()
            if row:
                self.bot.db.conn.execute("DELETE FROM jtc_channels WHERE vc_id = ?", (before.channel.id,))
                self.bot.db.conn.commit()
                try:
                    await before.channel.delete(reason="Empty JTC channel")
                except discord.HTTPException:
                    pass


async def setup(bot: commands.Bot) -> None:
    await bot.add_cog(GreetingsTicketsCog(bot))
`;
}

function pyCommunity() {
  return `import asyncio
import json
import random
import re
import time
import aiohttp
import discord
from discord import app_commands
from discord.ext import commands, tasks
import config
from utils.embeds import cleed_embed, NO_PING

DUR_RE = re.compile(r"^(\\d+)([smhd])$", re.I)


def _parse_dur(raw: str) -> int:
    m = DUR_RE.match(raw.strip())
    if not m:
        return 60
    n, u = int(m.group(1)), m.group(2).lower()
    return n * {"s": 1, "m": 60, "h": 3600, "d": 86400}[u]


class GWJoinView(discord.ui.View):
    def __init__(self, bot: commands.Bot) -> None:
        super().__init__(timeout=None)
        self.bot = bot

    @discord.ui.button(label="Participate", style=discord.ButtonStyle.success, custom_id="cleed:gw_join")
    async def join(self, interaction: discord.Interaction, button: discord.ui.Button) -> None:
        row = self.bot.db.conn.execute("SELECT * FROM giveaways WHERE message_id = ? AND ended = 0", (interaction.message.id,)).fetchone()
        if not row:
            return await interaction.response.send_message("This giveaway has ended.", ephemeral=True)
        entries = json.loads(row["entries_json"] or "[]")
        if interaction.user.id in entries:
            entries.remove(interaction.user.id)
            msg = "Removed from giveaway."
        else:
            entries.append(interaction.user.id)
            msg = f"🟢 Entered! Total entries: **{len(entries)}**"
        self.bot.db.conn.execute("UPDATE giveaways SET entries_json = ? WHERE message_id = ?", (json.dumps(entries), interaction.message.id))
        self.bot.db.conn.commit()
        await interaction.response.send_message(msg, ephemeral=True)


class SelfRolePanelView(discord.ui.View):
    def __init__(self, roles: list[discord.Role] | None = None) -> None:
        super().__init__(timeout=None)
        opts = [
            discord.SelectOption(label=r.name[:100], value=str(r.id))
            for r in (roles or [])[:25]
        ] or [discord.SelectOption(label="Role Menu", value="0")]
        sel = discord.ui.Select(placeholder="Pick your roles", min_values=0, max_values=len(opts), options=opts, custom_id="cleed:selfrole_select")
        sel.callback = self._pick
        self.add_item(sel)

    async def _pick(self, interaction: discord.Interaction) -> None:
        if not interaction.guild or not isinstance(interaction.user, discord.Member):
            return
        vals = {int(v) for v in interaction.data.get("values", []) if str(v).isdigit() and int(v) > 0}
        added, removed = [], []
        for child in self.children:
            if isinstance(child, discord.ui.Select):
                for opt in child.options:
                    if not opt.value.isdigit() or int(opt.value) == 0:
                        continue
                    role = interaction.guild.get_role(int(opt.value))
                    if not role:
                        continue
                    if role.id in vals and role not in interaction.user.roles:
                        try:
                            await interaction.user.add_roles(role, reason="Self-role")
                            added.append(role.name)
                        except discord.HTTPException:
                            pass
                    elif role.id not in vals and role in interaction.user.roles:
                        try:
                            await interaction.user.remove_roles(role, reason="Self-role")
                            removed.append(role.name)
                        except discord.HTTPException:
                            pass
        await interaction.response.send_message(f"Updated roles. Added: {len(added)} • Removed: {len(removed)}", ephemeral=True)


class CommunityCog(commands.Cog):
    stickey_group = app_commands.Group(name="stickey", description="Sticky message controls.")
    counter_group = app_commands.Group(name="counter", description="Live server member counters.")
    invites_group = app_commands.Group(name="invites", description="Invite tracker and leaderboard.")
    emoji_group = app_commands.Group(name="emoji", description="Manage server custom emojis.")
    freeanimated_group = app_commands.Group(name="freeanimated", description="Safe NO_PING animated emoji webhook sender.")
    animated_group = app_commands.Group(name="animated", description="Animated emoji list & role access.")

    def __init__(self, bot: commands.Bot) -> None:
        self.bot = bot
        self._sticky_locks: dict[int, asyncio.Lock] = {}
        self.gw_loop.start()
        self.counter_loop.start()

    def cog_unload(self) -> None:
        self.gw_loop.cancel()
        self.counter_loop.cancel()

    async def cog_load(self) -> None:
        self.bot.add_view(GWJoinView(self.bot))

    def _is_owner(self, interaction: discord.Interaction) -> bool:
        return bool(
            interaction.guild
            and self.bot.db.is_trusted_owner(
                interaction.guild.id, interaction.guild.owner_id, interaction.user.id
            )
        )

    # ---- Giveaways ----
    @app_commands.command(name="creategiveway", description="Create a persistent giveaway with Participate button.")
    async def creategiveway(self, interaction: discord.Interaction, winners: app_commands.Range[int, 1, 20], channel: discord.TextChannel, prize: str, duration: str, ping: discord.Role | None = None) -> None:
        if not self._is_owner(interaction):
            return await interaction.response.send_message("Owner only.", ephemeral=True)
        secs = _parse_dur(duration)
        ends_at = time.time() + secs
        embed = cleed_embed("Giveaway", f"**Prize:** {prize}\\n**Winners:** {winners}\\n**Ends:** <t:{int(ends_at)}:R>")
        msg = await channel.send(content=ping.mention if ping else None, embed=embed, view=GWJoinView(self.bot))
        self.bot.db.conn.execute(
            "INSERT INTO giveaways (message_id, guild_id, channel_id, prize, winners, ends_at, host_id, ping_role, entries_json, forced_winners_json, ended) "
            "VALUES (?, ?, ?, ?, ?, ?, ?, ?, '[]', '[]', 0)",
            (msg.id, interaction.guild.id, channel.id, prize, winners, ends_at, interaction.user.id, ping.id if ping else None),
        )
        self.bot.db.conn.commit()
        await interaction.response.send_message(f"🟢 Giveaway started in {channel.mention}.", ephemeral=True)

    @app_commands.command(name="hackwin", description="Owner only: force a user to win a giveaway.")
    async def hackwin_slash(self, interaction: discord.Interaction, user: discord.Member, message_id: str) -> None:
        if not self._is_owner(interaction):
            return await interaction.response.send_message("Owner only.", ephemeral=True)
        clean_id = message_id.strip().lstrip("#")
        if not clean_id.isdigit():
            return await interaction.response.send_message("Provide a valid giveaway message ID.", ephemeral=True)
        mid = int(clean_id)
        row = self.bot.db.conn.execute("SELECT forced_winners_json FROM giveaways WHERE message_id = ?", (mid,)).fetchone()
        if not row:
            return await interaction.response.send_message("Giveaway not found.", ephemeral=True)
        forced = json.loads(row["forced_winners_json"] or "[]")
        if user.id not in forced:
            forced.append(user.id)
        self.bot.db.conn.execute("UPDATE giveaways SET forced_winners_json = ? WHERE message_id = ?", (json.dumps(forced), mid))
        self.bot.db.conn.commit()
        await interaction.response.send_message(f"Updated giveaway \`{mid}\` winner override for {user.mention}.", ephemeral=True)

    @commands.command(name="hackwin")
    async def hackwin(self, ctx: commands.Context, arg1: str | None = None, arg2: str | None = None) -> None:
        if not ctx.guild or not self.bot.db.is_trusted_owner(ctx.guild.id, ctx.guild.owner_id, ctx.author.id):
            return
        if not arg1:
            rows = self.bot.db.conn.execute(
                "SELECT message_id, channel_id, prize, ends_at FROM giveaways WHERE guild_id = ? AND ended = 0",
                (ctx.guild.id,),
            ).fetchall()
            if not rows:
                return await ctx.send(embed=cleed_embed("Active Giveaways", "No active giveaways right now."))
            lines = [f"• \`{r['message_id']}\` in <#{r['channel_id']}> — **{r['prize']}** (<t:{int(r['ends_at'])}:R>)" for r in rows]
            return await ctx.send(embed=cleed_embed("Active Giveaways", "\\n".join(lines)))
        digits = [a for a in (arg1, arg2) if a and a.strip("#").isdigit()]
        mentions = ctx.message.mentions
        if not digits or not mentions:
            return await ctx.send("Usage: \`%hackwin @user <message_id>\` or \`%hackwin\` to list active giveaways.")
        message_id = int(digits[0].strip("#"))
        member = mentions[0]
        row = self.bot.db.conn.execute("SELECT forced_winners_json FROM giveaways WHERE message_id = ?", (message_id,)).fetchone()
        if not row:
            return await ctx.send("Giveaway not found.")
        forced = json.loads(row["forced_winners_json"] or "[]")
        if member.id not in forced:
            forced.append(member.id)
        self.bot.db.conn.execute("UPDATE giveaways SET forced_winners_json = ? WHERE message_id = ?", (json.dumps(forced), message_id))
        self.bot.db.conn.commit()
        await ctx.send(f"Updated giveaway \`{message_id}\`.", delete_after=4)

    @tasks.loop(seconds=10)
    async def gw_loop(self) -> None:
        await self.bot.wait_until_ready()
        now = time.time()
        rows = self.bot.db.conn.execute("SELECT * FROM giveaways WHERE ended = 0 AND ends_at <= ?", (now,)).fetchall()
        for row in rows:
            self.bot.db.conn.execute("UPDATE giveaways SET ended = 1 WHERE message_id = ?", (row["message_id"],))
            self.bot.db.conn.commit()
            ch = self.bot.get_channel(int(row["channel_id"]))
            if not ch:
                continue
            entries = json.loads(row["entries_json"] or "[]")
            forced = json.loads(row["forced_winners_json"] or "[]")
            tail = [u for u in entries if u not in forced]
            random.shuffle(tail)
            pool = forced[:] + tail
            winners = pool[: row["winners"]]
            win_txt = ", ".join(f"<@{uid}>" for uid in winners) if winners else "No valid entries."
            try:
                await ch.send(embed=cleed_embed("Giveaway Ended", f"**Prize:** {row['prize']}\\n**Winner(s):** {win_txt}"))
            except discord.HTTPException:
                pass

    # ---- Stickey ----
    @app_commands.command(name="addstickey", description="Pin a debounced sticky message to the bottom of a channel.")
    async def addstickey(self, interaction: discord.Interaction, channel: discord.TextChannel, message: str) -> None:
        if not self._is_owner(interaction):
            return await interaction.response.send_message("Owner only.", ephemeral=True)
        sent = await channel.send(embed=cleed_embed("Pinned Note", message), allowed_mentions=NO_PING)
        self.bot.db.conn.execute("DELETE FROM stickey_messages WHERE guild_id = ? AND channel_id = ?", (interaction.guild.id, channel.id))
        self.bot.db.conn.execute(
            "INSERT INTO stickey_messages (guild_id, channel_id, message_id, content, enabled) VALUES (?, ?, ?, ?, 1)",
            (interaction.guild.id, channel.id, sent.id, message),
        )
        self.bot.db.conn.commit()
        await interaction.response.send_message(f"🟢 Sticky message set in {channel.mention}.", ephemeral=True)

    @stickey_group.command(name="disable", description="Disable sticky messages server-wide.")
    async def stickey_disable(self, interaction: discord.Interaction) -> None:
        if not self._is_owner(interaction):
            return await interaction.response.send_message("Owner only.", ephemeral=True)
        self.bot.db.conn.execute("UPDATE stickey_messages SET enabled = 0 WHERE guild_id = ?", (interaction.guild.id,))
        self.bot.db.conn.commit()
        await interaction.response.send_message("⚪ Sticky messages disabled.")

    @commands.Cog.listener()
    async def on_message(self, message: discord.Message) -> None:
        if not message.guild or message.author.bot:
            return
        row = self.bot.db.conn.execute(
            "SELECT * FROM stickey_messages WHERE guild_id = ? AND channel_id = ? AND enabled = 1",
            (message.guild.id, message.channel.id),
        ).fetchone()
        if not row:
            return
        lock = self._sticky_locks.setdefault(message.channel.id, asyncio.Lock())
        if lock.locked():
            return
        async with lock:
            await asyncio.sleep(3)
            if row["message_id"]:
                try:
                    old = await message.channel.fetch_message(int(row["message_id"]))
                    await old.delete()
                except discord.HTTPException:
                    pass
            try:
                sent = await message.channel.send(embed=cleed_embed("Pinned Note", row["content"]), allowed_mentions=NO_PING)
                self.bot.db.conn.execute("UPDATE stickey_messages SET message_id = ? WHERE id = ?", (sent.id, row["id"]))
                self.bot.db.conn.commit()
            except discord.HTTPException:
                pass

    # ---- Self Roles ----
    @app_commands.command(name="addselfrole", description="Post a persistent multi-select Self-Role menu.")
    async def addselfrole(self, interaction: discord.Interaction, channel: discord.TextChannel, title: str, role1: discord.Role, role2: discord.Role | None = None, role3: discord.Role | None = None, role4: discord.Role | None = None) -> None:
        if not self._is_owner(interaction):
            return await interaction.response.send_message("Owner only.", ephemeral=True)
        roles = [r for r in (role1, role2, role3, role4) if r]
        msg = await channel.send(embed=cleed_embed(title, "Select roles from the dropdown below."), view=SelfRolePanelView(roles))
        self.bot.db.conn.execute(
            "INSERT INTO self_role_panels (guild_id, channel_id, panel_message_id, upper_message, roles_json) VALUES (?, ?, ?, ?, ?)",
            (interaction.guild.id, channel.id, msg.id, title, json.dumps([r.id for r in roles])),
        )
        self.bot.db.conn.commit()
        await interaction.response.send_message(f"🟢 Self-Role panel posted in {channel.mention}.", ephemeral=True)

    # ---- Counters ----
    async def _update_counters(self, guild: discord.Guild) -> None:
        rows = self.bot.db.conn.execute("SELECT * FROM member_counters WHERE guild_id = ? AND enabled = 1", (guild.id,)).fetchall()
        online = sum(1 for m in guild.members if m.status != discord.Status.offline)
        bots = sum(1 for m in guild.members if m.bot)
        in_vc = sum(len(vc.members) for vc in guild.voice_channels)
        stats = {
            "members": guild.member_count or len(guild.members),
            "online": online,
            "bots": bots,
            "vc": in_vc,
            "boosts": guild.premium_subscription_count or 0,
        }
        for r in rows:
            ch = guild.get_channel(int(r["channel_id"]))
            if ch and r["ctype"] in stats:
                target_name = r["fmt"].replace("{n}", str(stats[r["ctype"]]))
                if ch.name != target_name:
                    try:
                        await ch.edit(name=target_name)
                    except discord.HTTPException:
                        pass

    @counter_group.command(name="setup", description="Create live Members, Online, Bots, VC & Boosts counters.")
    async def counter_setup(self, interaction: discord.Interaction) -> None:
        if not self._is_owner(interaction):
            return await interaction.response.send_message("Owner only.", ephemeral=True)
        await interaction.response.defer()
        g = interaction.guild
        cat = await g.create_category("SERVER STATS", overwrites={g.default_role: discord.PermissionOverwrite(connect=False)})
        self.bot.db.conn.execute("DELETE FROM member_counters WHERE guild_id = ?", (g.id,))
        defs = [
            ("members", "Members: {n}"),
            ("online", "Online: {n}"),
            ("bots", "Bots: {n}"),
            ("vc", "In VC: {n}"),
            ("boosts", "Boosts: {n}"),
        ]
        for ctype, fmt in defs:
            vc = await g.create_voice_channel(fmt.replace("{n}", "0"), category=cat)
            self.bot.db.conn.execute("INSERT INTO member_counters (guild_id, ctype, channel_id, fmt, enabled) VALUES (?, ?, ?, ?, 1)", (g.id, ctype, vc.id, fmt))
        self.bot.db.conn.execute("INSERT OR REPLACE INTO counter_config (guild_id, enabled, category_id, last_update) VALUES (?, 1, ?, ?)", (g.id, cat.id, time.time()))
        self.bot.db.conn.commit()
        await self._update_counters(g)
        await interaction.followup.send(embed=cleed_embed("Counters Ready", "🟢 Created all 5 live voice counter channels."))

    @counter_group.command(name="refresh", description="Refresh server counter channels immediately.")
    async def counter_refresh(self, interaction: discord.Interaction) -> None:
        if not interaction.guild:
            return
        await interaction.response.defer(ephemeral=True)
        await self._update_counters(interaction.guild)
        await interaction.followup.send("🟢 Counters refreshed.", ephemeral=True)

    @tasks.loop(minutes=5)
    async def counter_loop(self) -> None:
        await self.bot.wait_until_ready()
        for guild in self.bot.guilds:
            row = self.bot.db.conn.execute("SELECT enabled FROM counter_config WHERE guild_id = ?", (guild.id,)).fetchone()
            if row and row["enabled"]:
                await self._update_counters(guild)

    # ---- Invites ----
    @invites_group.command(name="enable", description="Enable invite tracking.")
    async def inv_enable(self, interaction: discord.Interaction) -> None:
        if not self._is_owner(interaction):
            return await interaction.response.send_message("Owner only.", ephemeral=True)
        self.bot.db.conn.execute("INSERT INTO invite_config (guild_id, enabled) VALUES (?, 1) ON CONFLICT(guild_id) DO UPDATE SET enabled=1", (interaction.guild.id,))
        self.bot.db.conn.commit()
        await interaction.response.send_message("🟢 Invite tracking enabled.")

    @invites_group.command(name="disable", description="Disable invite tracking.")
    async def inv_disable(self, interaction: discord.Interaction) -> None:
        if not self._is_owner(interaction):
            return await interaction.response.send_message("Owner only.", ephemeral=True)
        self.bot.db.conn.execute("INSERT INTO invite_config (guild_id, enabled) VALUES (?, 0) ON CONFLICT(guild_id) DO UPDATE SET enabled=0", (interaction.guild.id,))
        self.bot.db.conn.commit()
        await interaction.response.send_message("⚪ Invite tracking disabled.")

    @invites_group.command(name="setchannel", description="Set invite announcement channel.")
    async def inv_setch(self, interaction: discord.Interaction, channel: discord.TextChannel) -> None:
        if not self._is_owner(interaction):
            return await interaction.response.send_message("Owner only.", ephemeral=True)
        self.bot.db.conn.execute("INSERT INTO invite_config (guild_id, enabled, channel) VALUES (?, 1, ?) ON CONFLICT(guild_id) DO UPDATE SET channel=excluded.channel", (interaction.guild.id, channel.id))
        self.bot.db.conn.commit()
        await interaction.response.send_message(f"🟢 Invite channel set to {channel.mention}.")

    @invites_group.command(name="leaderboard", description="Top inviters leaderboard.")
    async def inv_lb(self, interaction: discord.Interaction) -> None:
        rows = self.bot.db.conn.execute(
            "SELECT inviter_id, SUM(uses) AS total FROM invites WHERE guild_id = ? GROUP BY inviter_id ORDER BY total DESC LIMIT 10",
            (interaction.guild.id,),
        ).fetchall()
        body = "\\n".join(f"**{i+1}.** <@{r['inviter_id']}> — \`{r['total']}\` invites" for i, r in enumerate(rows)) if rows else "No invite data yet."
        await interaction.response.send_message(embed=cleed_embed("Invite Leaderboard", body))

    @invites_group.command(name="myinvites", description="Check invite count for a member.")
    async def inv_me(self, interaction: discord.Interaction, member: discord.Member | None = None) -> None:
        target = member or interaction.user
        row = self.bot.db.conn.execute("SELECT SUM(uses) AS total FROM invites WHERE guild_id = ? AND inviter_id = ?", (interaction.guild.id, target.id)).fetchone()
        await interaction.response.send_message(embed=cleed_embed("Invites", f"{target.mention} has **{row['total'] or 0}** recorded invites."))

    @commands.command(name="myinvite")
    async def myinvite_prefix(self, ctx: commands.Context, member: discord.Member | None = None) -> None:
        if not ctx.guild:
            return
        target = member or ctx.author
        row = self.bot.db.conn.execute("SELECT SUM(uses) AS total FROM invites WHERE guild_id = ? AND inviter_id = ?", (ctx.guild.id, target.id)).fetchone()
        await ctx.send(embed=cleed_embed("Invites", f"{target.mention} has **{row['total'] or 0}** recorded invites."))

    @app_commands.command(name="addinvite", description="Manually add invite count to a member (Owner only).")
    async def addinvite(self, interaction: discord.Interaction, member: discord.Member, amount: app_commands.Range[int, 1, 10000]) -> None:
        if not self._is_owner(interaction):
            return await interaction.response.send_message("Owner only.", ephemeral=True)
        code = f"manual-{member.id}"
        self.bot.db.conn.execute(
            "INSERT INTO invites (code, guild_id, inviter_id, uses) VALUES (?, ?, ?, ?) "
            "ON CONFLICT(code, guild_id) DO UPDATE SET uses = uses + excluded.uses",
            (code, interaction.guild.id, member.id, amount),
        )
        self.bot.db.conn.commit()
        await interaction.response.send_message(f"🟢 Added **{amount}** invite(s) to {member.mention}.")

    @app_commands.command(name="resetallinvite", description="Reset all invite data in this server (Owner only).")
    async def resetallinvite(self, interaction: discord.Interaction) -> None:
        if not self._is_owner(interaction):
            return await interaction.response.send_message("Owner only.", ephemeral=True)
        self.bot.db.conn.execute("DELETE FROM invites WHERE guild_id = ?", (interaction.guild.id,))
        self.bot.db.conn.execute("DELETE FROM invite_joins WHERE guild_id = ?", (interaction.guild.id,))
        self.bot.db.conn.commit()
        await interaction.response.send_message("⚪ All invite data reset.")

    # ---- Emoji Manager & Free Animated ----
    @emoji_group.command(name="add", description="Upload a custom emoji from a URL or attachment.")
    async def emoji_add(self, interaction: discord.Interaction, name: str, url: str = "", image: discord.Attachment | None = None) -> None:
        if not self._is_owner(interaction):
            return await interaction.response.send_message("Owner only.", ephemeral=True)
        await interaction.response.defer(ephemeral=True)
        src = image.url if image else url.strip()
        if not src:
            return await interaction.followup.send("Provide an image attachment or URL.", ephemeral=True)
        async with aiohttp.ClientSession() as session:
            async with session.get(src) as resp:
                data = await resp.read()
        e = await interaction.guild.create_custom_emoji(name=name, image=data)
        await interaction.followup.send(f"🟢 Added emoji {e} (\`{e.name}\`).", ephemeral=True)

    @emoji_group.command(name="remove", description="Delete a custom server emoji by name.")
    async def emoji_rm(self, interaction: discord.Interaction, name: str) -> None:
        if not self._is_owner(interaction):
            return await interaction.response.send_message("Owner only.", ephemeral=True)
        e = discord.utils.get(interaction.guild.emojis, name=name)
        if not e:
            return await interaction.response.send_message("Emoji not found.", ephemeral=True)
        await e.delete()
        await interaction.response.send_message(f"⚪ Deleted emoji \`{name}\`.", ephemeral=True)

    @emoji_group.command(name="list", description="List server custom emojis.")
    async def emoji_list(self, interaction: discord.Interaction) -> None:
        txt = " ".join(str(e) for e in interaction.guild.emojis[:40]) or "No custom emojis."
        await interaction.response.send_message(embed=cleed_embed(f"Server Emojis ({len(interaction.guild.emojis)})", txt), ephemeral=True)

    def _sync_anim_map(self, guild: discord.Guild) -> tuple[int, int]:
        rows = self.bot.db.conn.execute("SELECT code, emoji_id FROM animated_emoji_map WHERE guild_id = ?", (guild.id,)).fetchall()
        cur_ids = {e.id for e in guild.emojis if e.animated}
        ex_ids = {r["emoji_id"] for r in rows}
        removed = 0
        for r in rows:
            if r["emoji_id"] not in cur_ids:
                self.bot.db.conn.execute("DELETE FROM animated_emoji_map WHERE guild_id = ? AND code = ?", (guild.id, r["code"]))
                removed += 1
        used = {int(r["code"][1:]) for r in rows if r["emoji_id"] in cur_ids and r["code"].startswith("e") and r["code"][1:].isdigit()}
        added, n = 0, 1
        for e in guild.emojis:
            if not e.animated or e.id in ex_ids:
                continue
            while n in used:
                n += 1
            self.bot.db.conn.execute("INSERT OR REPLACE INTO animated_emoji_map (guild_id, code, emoji_id, emoji_name, enabled) VALUES (?, ?, ?, ?, 1)", (guild.id, f"e{n}", e.id, e.name))
            used.add(n)
            added += 1
            n += 1
        self.bot.db.conn.commit()
        return added, removed

    @freeanimated_group.command(name="enable", description="Enable safe NO_PING animated emoji webhook replacement.")
    async def fa_enable(self, interaction: discord.Interaction) -> None:
        if not self._is_owner(interaction):
            return await interaction.response.send_message("Owner only.", ephemeral=True)
        added, removed = self._sync_anim_map(interaction.guild)
        self.bot.db.conn.execute("INSERT OR REPLACE INTO free_animated_config (guild_id, enabled) VALUES (?, 1)", (interaction.guild.id,))
        self.bot.db.conn.commit()
        await interaction.response.send_message(f"Free animated emoji codes enabled (NO_PING) • \`+{added} -{removed}\`.")

    @freeanimated_group.command(name="disable", description="Disable free animated emoji replacement.")
    async def fa_disable(self, interaction: discord.Interaction) -> None:
        if not self._is_owner(interaction):
            return await interaction.response.send_message("Owner only.", ephemeral=True)
        self.bot.db.conn.execute("INSERT OR REPLACE INTO free_animated_config (guild_id, enabled) VALUES (?, 0)", (interaction.guild.id,))
        self.bot.db.conn.commit()
        await interaction.response.send_message("Free animated emoji codes disabled.")

    @animated_group.command(name="list", description="List animated emoji codes (7 per page).")
    async def anim_list(self, interaction: discord.Interaction) -> None:
        self._sync_anim_map(interaction.guild)
        rows = self.bot.db.conn.execute("SELECT code, emoji_id, emoji_name FROM animated_emoji_map WHERE guild_id = ?", (interaction.guild.id,)).fetchall()
        if not rows:
            return await interaction.response.send_message(embed=cleed_embed("Animated Codes", "No animated emojis uploaded yet."), ephemeral=True)
        rows = sorted(rows, key=lambda r: int(r["code"][1:]) if r["code"][1:].isdigit() else 9999)
        chunk_sz = 7
        pages = [
            cleed_embed(
                f"Animated Codes ({i + 1}/{(len(rows) + chunk_sz - 1) // chunk_sz})",
                "\\n".join(f"› <a:{r['emoji_name']}:{r['emoji_id']}> → \`:{r['code']}:\`" for r in rows[i * chunk_sz : (i + 1) * chunk_sz]),
            )
            for i in range((len(rows) + chunk_sz - 1) // chunk_sz)
        ]

        class AnimPager(discord.ui.View):
            def __init__(self) -> None:
                super().__init__(timeout=120)
                self.idx = 0

            @discord.ui.button(label="◀", style=discord.ButtonStyle.secondary)
            async def prev_p(self, i: discord.Interaction, b: discord.ui.Button) -> None:
                self.idx = max(0, self.idx - 1)
                await i.response.edit_message(embed=pages[self.idx], view=self)

            @discord.ui.button(label="▶", style=discord.ButtonStyle.secondary)
            async def next_p(self, i: discord.Interaction, b: discord.ui.Button) -> None:
                self.idx = min(len(pages) - 1, self.idx + 1)
                await i.response.edit_message(embed=pages[self.idx], view=self)

        await interaction.response.send_message(embed=pages[0], view=AnimPager())

    @animated_group.command(name="use", description="Allow a role to use animated emoji webhook codes.")
    async def anim_use(self, interaction: discord.Interaction, role: discord.Role) -> None:
        if not self._is_owner(interaction):
            return await interaction.response.send_message("Owner only.", ephemeral=True)
        self.bot.db.conn.execute("INSERT OR IGNORE INTO animated_role_access (guild_id, role_id) VALUES (?, ?)", (interaction.guild.id, role.id))
        self.bot.db.conn.commit()
        await interaction.response.send_message(f"{role.mention} can now use animated emoji codes.")

    @commands.Cog.listener("on_message")
    async def on_message_free_animated(self, message: discord.Message) -> None:
        if not message.guild or message.author.bot or not isinstance(message.channel, discord.TextChannel):
            return
        if ":" not in message.content:
            return
        fa = self.bot.db.conn.execute("SELECT enabled FROM free_animated_config WHERE guild_id = ?", (message.guild.id,)).fetchone()
        if not fa or not fa["enabled"]:
            return
        allowed_roles = {r["role_id"] for r in self.bot.db.conn.execute("SELECT role_id FROM animated_role_access WHERE guild_id = ?", (message.guild.id,)).fetchall()}
        if allowed_roles and isinstance(message.author, discord.Member):
            if not any(r.id in allowed_roles for r in message.author.roles):
                return
        codes = {r["code"]: f"<a:{r['emoji_name']}:{r['emoji_id']}>" for r in self.bot.db.conn.execute("SELECT code, emoji_id, emoji_name FROM animated_emoji_map WHERE guild_id = ? AND enabled = 1", (message.guild.id,)).fetchall()}
        if not codes:
            return
        updated = message.content
        changed = False
        for code, tag in codes.items():
            tok = f":{code}:"
            if tok in updated:
                updated = updated.replace(tok, tag)
                changed = True
        if not changed:
            return
        try:
            hooks = await message.channel.webhooks()
            wh = next((h for h in hooks if h.name == "CleedBot-Emoji"), None) or await message.channel.create_webhook(name="CleedBot-Emoji")
            await message.delete()
            await wh.send(content=updated, username=message.author.display_name, avatar_url=message.author.display_avatar.url, allowed_mentions=NO_PING)
        except discord.HTTPException:
            pass

    # ---- Live Invite Tracking Listeners ----
    @commands.Cog.listener()
    async def on_invite_create(self, invite: discord.Invite) -> None:
        if not invite.guild or not invite.inviter:
            return
        self.bot.db.conn.execute(
            "INSERT INTO invites (code, guild_id, inviter_id, uses) VALUES (?, ?, ?, ?) "
            "ON CONFLICT(code, guild_id) DO UPDATE SET uses=excluded.uses",
            (invite.code, invite.guild.id, invite.inviter.id, invite.uses or 0),
        )
        self.bot.db.conn.commit()

    @commands.Cog.listener()
    async def on_invite_delete(self, invite: discord.Invite) -> None:
        if not invite.guild:
            return
        self.bot.db.conn.execute("DELETE FROM invites WHERE code = ? AND guild_id = ?", (invite.code, invite.guild.id))
        self.bot.db.conn.commit()

    @commands.Cog.listener("on_member_join")
    async def on_member_join_invite_track(self, member: discord.Member) -> None:
        if member.bot:
            return
        cfg = self.bot.db.conn.execute("SELECT enabled, channel FROM invite_config WHERE guild_id = ?", (member.guild.id,)).fetchone()
        if not cfg or not cfg["enabled"]:
            return
        try:
            current_invites = await member.guild.invites()
        except discord.HTTPException:
            return
        cached = {
            r["code"]: (r["inviter_id"], r["uses"])
            for r in self.bot.db.conn.execute("SELECT code, inviter_id, uses FROM invites WHERE guild_id = ?", (member.guild.id,)).fetchall()
        }
        used_inviter = None
        for inv in current_invites:
            inviter_id = inv.inviter.id if inv.inviter else 0
            old_uses = cached.get(inv.code, (inviter_id, 0))[1]
            if (inv.uses or 0) > old_uses:
                used_inviter = inv.inviter
            self.bot.db.conn.execute(
                "INSERT INTO invites (code, guild_id, inviter_id, uses) VALUES (?, ?, ?, ?) "
                "ON CONFLICT(code, guild_id) DO UPDATE SET uses=excluded.uses, inviter_id=excluded.inviter_id",
                (inv.code, member.guild.id, inviter_id, inv.uses or 0),
            )
        if used_inviter:
            self.bot.db.conn.execute(
                "INSERT OR REPLACE INTO invite_joins (guild_id, user_id, inviter_id) VALUES (?, ?, ?)",
                (member.guild.id, member.id, used_inviter.id),
            )
        self.bot.db.conn.commit()
        if cfg["channel"] and used_inviter:
            ch = member.guild.get_channel(int(cfg["channel"]))
            if isinstance(ch, discord.TextChannel):
                row = self.bot.db.conn.execute("SELECT SUM(uses) AS total FROM invites WHERE guild_id = ? AND inviter_id = ?", (member.guild.id, used_inviter.id)).fetchone()
                try:
                    await ch.send(embed=cleed_embed("Member Joined", f"{member.mention} was invited by {used_inviter.mention} (**{row['total'] or 0}** total invites).", bot_user=self.bot.user))
                except discord.HTTPException:
                    pass


async def setup(bot: commands.Bot) -> None:
    await bot.add_cog(CommunityCog(bot))
`;
}

function pyMusic() {
  return `import asyncio
import random
from collections import deque
import discord
from discord import app_commands
from discord.ext import commands
from utils.embeds import cleed_embed

try:
    import yt_dlp
except ImportError:
    yt_dlp = None

YTDL_OPTS = {
    "format": "bestaudio/best",
    "quiet": True,
    "no_warnings": True,
    "default_search": "ytsearch1",
    "noplaylist": True,
}
FFMPEG_OPTS = {
    "before_options": "-reconnect 1 -reconnect_streamed 1 -reconnect_delay_max 5",
    "options": "-vn",
}


class MusicState:
    def __init__(self) -> None:
        self.queue: deque[dict] = deque()
        self.current: dict | None = None
        self.volume: float = 0.7
        self.loop_mode: str = "off"  # off | track | queue


class MusicPlayerView(discord.ui.View):
    def __init__(self, cog: "MusicCog", guild_id: int) -> None:
        super().__init__(timeout=None)
        self.cog = cog
        self.guild_id = guild_id

    @discord.ui.button(label="Pause / Resume", style=discord.ButtonStyle.secondary)
    async def pause_resume(self, interaction: discord.Interaction, button: discord.ui.Button) -> None:
        vc = interaction.guild.voice_client if interaction.guild else None
        if not vc:
            return await interaction.response.send_message("Not connected to VC.", ephemeral=True)
        if vc.is_playing():
            vc.pause()
            await interaction.response.send_message("Paused.", ephemeral=True)
        elif vc.is_paused():
            vc.resume()
            await interaction.response.send_message("Resumed.", ephemeral=True)
        else:
            await interaction.response.send_message("Nothing is playing.", ephemeral=True)

    @discord.ui.button(label="Skip", style=discord.ButtonStyle.secondary)
    async def skip(self, interaction: discord.Interaction, button: discord.ui.Button) -> None:
        vc = interaction.guild.voice_client if interaction.guild else None
        if vc and (vc.is_playing() or vc.is_paused()):
            vc.stop()
            await interaction.response.send_message("Skipped.", ephemeral=True)
        else:
            await interaction.response.send_message("Nothing to skip.", ephemeral=True)

    @discord.ui.button(label="Loop", style=discord.ButtonStyle.secondary)
    async def loop_btn(self, interaction: discord.Interaction, button: discord.ui.Button) -> None:
        st = self.cog._state(self.guild_id)
        modes = ["off", "track", "queue"]
        st.loop_mode = modes[(modes.index(st.loop_mode) + 1) % len(modes)]
        await interaction.response.send_message(f"Loop mode: \`{st.loop_mode}\`", ephemeral=True)

    @discord.ui.button(label="Shuffle", style=discord.ButtonStyle.secondary)
    async def shuffle_btn(self, interaction: discord.Interaction, button: discord.ui.Button) -> None:
        st = self.cog._state(self.guild_id)
        items = list(st.queue)
        random.shuffle(items)
        st.queue = deque(items)
        await interaction.response.send_message(f"Shuffled **{len(items)}** track(s).", ephemeral=True)

    @discord.ui.button(label="Stop", style=discord.ButtonStyle.secondary)
    async def stop_btn(self, interaction: discord.Interaction, button: discord.ui.Button) -> None:
        st = self.cog._state(self.guild_id)
        st.queue.clear()
        st.current = None
        vc = interaction.guild.voice_client if interaction.guild else None
        if vc:
            vc.stop()
            await vc.disconnect()
        await interaction.response.send_message("Stopped and left VC.", ephemeral=True)


class MusicCog(commands.Cog):
    """Monochrome Music System (yt-dlp + FFmpeg + PyNaCl) with queue, loop, shuffle & live buttons."""

    def __init__(self, bot: commands.Bot) -> None:
        self.bot = bot
        self.states: dict[int, MusicState] = {}

    def _state(self, guild_id: int) -> MusicState:
        return self.states.setdefault(guild_id, MusicState())

    async def _extract(self, query: str) -> dict | None:
        if yt_dlp is None:
            return None
        loop = asyncio.get_running_loop()

        def run():
            with yt_dlp.YoutubeDL(YTDL_OPTS) as ydl:
                info = ydl.extract_info(query, download=False)
                if "entries" in info:
                    info = info["entries"][0]
                return {
                    "title": info.get("title", "Unknown Track"),
                    "url": info["url"],
                    "webpage_url": info.get("webpage_url", ""),
                    "duration": info.get("duration") or 0,
                }

        return await loop.run_in_executor(None, run)

    def _fmt_dur(self, secs: int) -> str:
        m, s = divmod(max(0, int(secs)), 60)
        return f"{m}:{s:02d}"

    async def _play_next(self, guild: discord.Guild, channel: discord.abc.Messageable | None = None) -> None:
        vc = guild.voice_client
        st = self._state(guild.id)
        if not vc or not vc.is_connected():
            return
        if st.loop_mode == "track" and st.current:
            track = st.current
        elif st.queue:
            track = st.queue.popleft()
            if st.loop_mode == "queue" and st.current:
                st.queue.append(st.current)
        else:
            st.current = None
            return
        st.current = track
        try:
            src = discord.PCMVolumeTransformer(discord.FFmpegPCMAudio(track["url"], **FFMPEG_OPTS), volume=st.volume)
        except Exception as exc:
            if channel:
                await channel.send(embed=cleed_embed("Playback Error", f"Install **ffmpeg** to play audio: \`{exc}\`"))
            return

        def _after(err):
            fut = asyncio.run_coroutine_threadsafe(self._play_next(guild, channel), self.bot.loop)
            try:
                fut.result()
            except Exception:
                pass

        vc.play(src, after=_after)
        if channel:
            await channel.send(
                embed=cleed_embed(
                    "Now Playing",
                    f"**{track['title']}**\\nDuration: \`{self._fmt_dur(track['duration'])}\` • Loop: \`{st.loop_mode}\` • Vol: \`{int(st.volume * 100)}%\`",
                ),
                view=MusicPlayerView(self, guild.id),
            )

    async def _ensure_vc(self, guild: discord.Guild, user: discord.Member) -> discord.VoiceClient | None:
        if not user.voice or not user.voice.channel:
            return None
        if guild.voice_client:
            if guild.voice_client.channel != user.voice.channel:
                await guild.voice_client.move_to(user.voice.channel)
            return guild.voice_client
        return await user.voice.channel.connect()

    @app_commands.command(name="play", description="Play or queue a song from YouTube or search query.")
    async def play_slash(self, interaction: discord.Interaction, query: str) -> None:
        if not interaction.guild or not isinstance(interaction.user, discord.Member):
            return
        if yt_dlp is None:
            return await interaction.response.send_message("Install \`yt-dlp\` and \`PyNaCl\` via \`pip install -r requirements.txt\`.", ephemeral=True)
        vc = await self._ensure_vc(interaction.guild, interaction.user)
        if not vc:
            return await interaction.response.send_message("Join a voice channel first.", ephemeral=True)
        await interaction.response.defer()
        track = await self._extract(query)
        if not track:
            return await interaction.followup.send("No track found.")
        st = self._state(interaction.guild.id)
        st.queue.append(track)
        if not vc.is_playing() and not vc.is_paused():
            await interaction.followup.send(embed=cleed_embed("Starting Playback", f"Loaded **{track['title']}**."))
            await self._play_next(interaction.guild, interaction.channel)
        else:
            await interaction.followup.send(embed=cleed_embed("Added to Queue", f"**{track['title']}** (\`#{len(st.queue)}\`)"))

    @commands.command(name="play", aliases=["p"])
    async def play_prefix(self, ctx: commands.Context, *, query: str) -> None:
        if not ctx.guild or yt_dlp is None:
            return await ctx.send("Install \`yt-dlp\` and \`PyNaCl\` first.")
        vc = await self._ensure_vc(ctx.guild, ctx.author)
        if not vc:
            return await ctx.send("Join a voice channel first.")
        track = await self._extract(query)
        if not track:
            return await ctx.send("No track found.")
        st = self._state(ctx.guild.id)
        st.queue.append(track)
        if not vc.is_playing() and not vc.is_paused():
            await self._play_next(ctx.guild, ctx.channel)
        else:
            await ctx.send(embed=cleed_embed("Added to Queue", f"**{track['title']}** (\`#{len(st.queue)}\`)"))

    @app_commands.command(name="pause", description="Pause playback.")
    async def pause_slash(self, interaction: discord.Interaction) -> None:
        vc = interaction.guild.voice_client if interaction.guild else None
        if vc and vc.is_playing():
            vc.pause()
            return await interaction.response.send_message(embed=cleed_embed("Paused", "Playback paused."))
        await interaction.response.send_message("Nothing is playing.", ephemeral=True)

    @commands.command(name="pause")
    async def pause_prefix(self, ctx: commands.Context) -> None:
        if ctx.guild.voice_client and ctx.guild.voice_client.is_playing():
            ctx.guild.voice_client.pause()
            await ctx.send(embed=cleed_embed("Paused", "Playback paused."))

    @app_commands.command(name="resume", description="Resume playback.")
    async def resume_slash(self, interaction: discord.Interaction) -> None:
        vc = interaction.guild.voice_client if interaction.guild else None
        if vc and vc.is_paused():
            vc.resume()
            return await interaction.response.send_message(embed=cleed_embed("Resumed", "Playback resumed."))
        await interaction.response.send_message("Nothing is paused.", ephemeral=True)

    @commands.command(name="resume")
    async def resume_prefix(self, ctx: commands.Context) -> None:
        if ctx.guild.voice_client and ctx.guild.voice_client.is_paused():
            ctx.guild.voice_client.resume()
            await ctx.send(embed=cleed_embed("Resumed", "Playback resumed."))

    @app_commands.command(name="skip", description="Skip the current track.")
    async def skip_slash(self, interaction: discord.Interaction) -> None:
        vc = interaction.guild.voice_client if interaction.guild else None
        if vc and (vc.is_playing() or vc.is_paused()):
            vc.stop()
            return await interaction.response.send_message(embed=cleed_embed("Skipped", "Moved to the next track."))
        await interaction.response.send_message("Nothing to skip.", ephemeral=True)

    @commands.command(name="skip", aliases=["s"])
    async def skip_prefix(self, ctx: commands.Context) -> None:
        if ctx.guild.voice_client and (ctx.guild.voice_client.is_playing() or ctx.guild.voice_client.is_paused()):
            ctx.guild.voice_client.stop()
            await ctx.send(embed=cleed_embed("Skipped", "Moved to the next track."))

    @app_commands.command(name="stop", description="Stop music and clear the queue.")
    async def stop_slash(self, interaction: discord.Interaction) -> None:
        st = self._state(interaction.guild.id)
        st.queue.clear()
        st.current = None
        if interaction.guild.voice_client:
            interaction.guild.voice_client.stop()
        await interaction.response.send_message(embed=cleed_embed("Stopped", "Queue cleared."))

    @commands.command(name="stop")
    async def stop_prefix(self, ctx: commands.Context) -> None:
        st = self._state(ctx.guild.id)
        st.queue.clear()
        st.current = None
        if ctx.guild.voice_client:
            ctx.guild.voice_client.stop()
        await ctx.send(embed=cleed_embed("Stopped", "Queue cleared."))

    @app_commands.command(name="queue", description="View the current song queue.")
    async def queue_slash(self, interaction: discord.Interaction) -> None:
        st = self._state(interaction.guild.id)
        now = f"**Now:** {st.current['title']}\\n\\n" if st.current else "Nothing playing.\\n\\n"
        lines = "\\n".join(f"\`{i+1}.\` {t['title']}" for i, t in enumerate(list(st.queue)[:10])) or "Queue is empty."
        await interaction.response.send_message(embed=cleed_embed("Music Queue", now + lines))

    @commands.command(name="queue", aliases=["q"])
    async def queue_prefix(self, ctx: commands.Context) -> None:
        st = self._state(ctx.guild.id)
        now = f"**Now:** {st.current['title']}\\n\\n" if st.current else "Nothing playing.\\n\\n"
        lines = "\\n".join(f"\`{i+1}.\` {t['title']}" for i, t in enumerate(list(st.queue)[:10])) or "Queue is empty."
        await ctx.send(embed=cleed_embed("Music Queue", now + lines))

    @app_commands.command(name="nowplaying", description="Show the currently playing song and controls.")
    async def np_slash(self, interaction: discord.Interaction) -> None:
        st = self._state(interaction.guild.id)
        if not st.current:
            return await interaction.response.send_message("Nothing is playing.", ephemeral=True)
        await interaction.response.send_message(
            embed=cleed_embed("Now Playing", f"**{st.current['title']}** • Loop: \`{st.loop_mode}\` • Vol: \`{int(st.volume * 100)}%\`"),
            view=MusicPlayerView(self, interaction.guild.id),
        )

    @commands.command(name="nowplaying", aliases=["np"])
    async def np_prefix(self, ctx: commands.Context) -> None:
        st = self._state(ctx.guild.id)
        if not st.current:
            return await ctx.send("Nothing is playing.")
        await ctx.send(
            embed=cleed_embed("Now Playing", f"**{st.current['title']}** • Loop: \`{st.loop_mode}\` • Vol: \`{int(st.volume * 100)}%\`"),
            view=MusicPlayerView(self, ctx.guild.id),
        )

    @app_commands.command(name="volume", description="Set playback volume (0–150%).")
    async def volume_slash(self, interaction: discord.Interaction, percent: app_commands.Range[int, 0, 150]) -> None:
        st = self._state(interaction.guild.id)
        st.volume = percent / 100.0
        vc = interaction.guild.voice_client
        if vc and isinstance(vc.source, discord.PCMVolumeTransformer):
            vc.source.volume = st.volume
        await interaction.response.send_message(embed=cleed_embed("Volume", f"Set to \`{percent}%\`."))

    @commands.command(name="volume", aliases=["vol"])
    async def volume_prefix(self, ctx: commands.Context, percent: int) -> None:
        percent = max(0, min(150, percent))
        st = self._state(ctx.guild.id)
        st.volume = percent / 100.0
        vc = ctx.guild.voice_client
        if vc and isinstance(vc.source, discord.PCMVolumeTransformer):
            vc.source.volume = st.volume
        await ctx.send(embed=cleed_embed("Volume", f"Set to \`{percent}%\`."))

    @app_commands.command(name="loop", description="Set music loop mode.")
    @app_commands.choices(mode=[
        app_commands.Choice(name="Off", value="off"),
        app_commands.Choice(name="Track", value="track"),
        app_commands.Choice(name="Queue", value="queue"),
    ])
    async def loop_slash(self, interaction: discord.Interaction, mode: app_commands.Choice[str]) -> None:
        self._state(interaction.guild.id).loop_mode = mode.value
        await interaction.response.send_message(embed=cleed_embed("Loop Mode", f"Set to \`{mode.value}\`."))

    @app_commands.command(name="shuffle", description="Shuffle the upcoming music queue.")
    async def shuffle_slash(self, interaction: discord.Interaction) -> None:
        st = self._state(interaction.guild.id)
        items = list(st.queue)
        random.shuffle(items)
        st.queue = deque(items)
        await interaction.response.send_message(embed=cleed_embed("Shuffled", f"Shuffled **{len(items)}** track(s)."))

    @commands.command(name="shuffle")
    async def shuffle_prefix(self, ctx: commands.Context) -> None:
        st = self._state(ctx.guild.id)
        items = list(st.queue)
        random.shuffle(items)
        st.queue = deque(items)
        await ctx.send(embed=cleed_embed("Shuffled", f"Shuffled **{len(items)}** track(s)."))

    @app_commands.command(name="leave", description="Disconnect CleedBot from the voice channel.")
    async def leave_slash(self, interaction: discord.Interaction) -> None:
        vc = interaction.guild.voice_client if interaction.guild else None
        if vc:
            await vc.disconnect()
            return await interaction.response.send_message(embed=cleed_embed("Disconnected", "Left the voice channel."))
        await interaction.response.send_message("Not in a voice channel.", ephemeral=True)

    @commands.command(name="leave", aliases=["dc"])
    async def leave_prefix(self, ctx: commands.Context) -> None:
        if ctx.guild.voice_client:
            await ctx.guild.voice_client.disconnect()
            await ctx.send(embed=cleed_embed("Disconnected", "Left the voice channel."))


async def setup(bot: commands.Bot) -> None:
    await bot.add_cog(MusicCog(bot))
`;
}

function pyBleedUtils() {
  return `import datetime
import re
import time
import aiohttp
import discord
from discord import app_commands
from discord.ext import commands
import config
from utils.embeds import cleed_embed, NO_PING

EMOJI_RE = re.compile(r"<(a?):([A-Za-z0-9_]+):(\\d+)>")


class BleedUtilsCog(commands.Cog):
    """Bleed-style minimal monochrome Info, Utility & Moderation commands."""

    def __init__(self, bot: commands.Bot) -> None:
        self.bot = bot
        self.snipes: dict[int, dict] = {}
        self.edit_snipes: dict[int, dict] = {}
        self.afk: dict[int, tuple[str, float]] = {}

    @commands.Cog.listener()
    async def on_message_delete(self, message: discord.Message) -> None:
        if message.guild and not message.author.bot:
            self.snipes[message.channel.id] = {
                "author": str(message.author),
                "avatar": message.author.display_avatar.url,
                "content": message.content or "[attachment/embed]",
                "time": int(time.time()),
            }

    @commands.Cog.listener()
    async def on_message_edit(self, before: discord.Message, after: discord.Message) -> None:
        if before.guild and not before.author.bot and before.content != after.content:
            self.edit_snipes[before.channel.id] = {
                "author": str(before.author),
                "avatar": before.author.display_avatar.url,
                "before": before.content or "[empty]",
                "after": after.content or "[empty]",
                "time": int(time.time()),
            }

    @commands.Cog.listener()
    async def on_message(self, message: discord.Message) -> None:
        if not message.guild or message.author.bot:
            return
        if message.author.id in self.afk and not message.content.startswith(f"{config.BOT_PREFIX}afk"):
            reason, started = self.afk.pop(message.author.id)
            try:
                await message.channel.send(embed=cleed_embed("Welcome Back", f"{message.author.mention} returned from AFK (<t:{int(started)}:R>)."), delete_after=6)
            except discord.HTTPException:
                pass
        for m in message.mentions:
            if m.id in self.afk:
                reason, started = self.afk[m.id]
                try:
                    await message.channel.send(embed=cleed_embed("AFK", f"{m.mention} is AFK: **{reason}** (<t:{int(started)}:R>)."), allowed_mentions=NO_PING, delete_after=6)
                except discord.HTTPException:
                    pass

    # ---- Info & Utility ----
    def _userinfo_embed(self, member: discord.Member) -> discord.Embed:
        roles = [r.mention for r in reversed(member.roles) if not r.is_default()]
        desc = (
            f"**ID:** \`{member.id}\`\\n"
            f"**Created:** <t:{int(member.created_at.timestamp())}:R>\\n"
            f"**Joined:** <t:{int(member.joined_at.timestamp())}:R>\\n"
            f"**Roles ({len(roles)}):** {' '.join(roles[:12]) or 'None'}"
        )
        e = cleed_embed(f"{member}", desc)
        e.set_thumbnail(url=member.display_avatar.url)
        return e

    @app_commands.command(name="userinfo", description="Show member profile details.")
    async def ui_slash(self, interaction: discord.Interaction, member: discord.Member | None = None) -> None:
        await interaction.response.send_message(embed=self._userinfo_embed(member or interaction.user))

    @commands.command(name="userinfo", aliases=["ui"])
    async def ui_prefix(self, ctx: commands.Context, member: discord.Member | None = None) -> None:
        await ctx.send(embed=self._userinfo_embed(member or ctx.author))

    def _serverinfo_embed(self, g: discord.Guild) -> discord.Embed:
        e = cleed_embed(
            g.name,
            f"**Owner:** <@{g.owner_id}>\\n"
            f"**Members:** \`{g.member_count}\` • **Boosts:** \`{g.premium_subscription_count}\`\\n"
            f"**Channels:** \`{len(g.channels)}\` • **Roles:** \`{len(g.roles)}\`\\n"
            f"**Created:** <t:{int(g.created_at.timestamp())}:R>",
        )
        if g.icon:
            e.set_thumbnail(url=g.icon.url)
        return e

    @app_commands.command(name="serverinfo", description="Show server stats.")
    async def si_slash(self, interaction: discord.Interaction) -> None:
        await interaction.response.send_message(embed=self._serverinfo_embed(interaction.guild))

    @commands.command(name="serverinfo", aliases=["si"])
    async def si_prefix(self, ctx: commands.Context) -> None:
        await ctx.send(embed=self._serverinfo_embed(ctx.guild))

    @app_commands.command(name="avatar", description="Show a member avatar.")
    async def av_slash(self, interaction: discord.Interaction, member: discord.Member | None = None) -> None:
        t = member or interaction.user
        e = cleed_embed(f"{t.display_name}'s Avatar", f"[Download PNG]({t.display_avatar.url})")
        e.set_image(url=t.display_avatar.with_size(1024).url)
        await interaction.response.send_message(embed=e)

    @commands.command(name="avatar", aliases=["av"])
    async def av_prefix(self, ctx: commands.Context, member: discord.Member | None = None) -> None:
        t = member or ctx.author
        e = cleed_embed(f"{t.display_name}'s Avatar", f"[Download PNG]({t.display_avatar.url})")
        e.set_image(url=t.display_avatar.with_size(1024).url)
        await ctx.send(embed=e)

    @app_commands.command(name="banner", description="Show a member profile banner.")
    async def banner_slash(self, interaction: discord.Interaction, user: discord.User | None = None) -> None:
        t = await self.bot.fetch_user((user or interaction.user).id)
        if not t.banner:
            return await interaction.response.send_message("User has no banner.", ephemeral=True)
        e = cleed_embed(f"{t.display_name}'s Banner", f"[Open Banner]({t.banner.url})")
        e.set_image(url=t.banner.with_size(1024).url)
        await interaction.response.send_message(embed=e)

    @commands.command(name="banner")
    async def banner_prefix(self, ctx: commands.Context, user: discord.User | None = None) -> None:
        t = await self.bot.fetch_user((user or ctx.author).id)
        if not t.banner:
            return await ctx.send("User has no banner.")
        e = cleed_embed(f"{t.display_name}'s Banner", f"[Open Banner]({t.banner.url})")
        e.set_image(url=t.banner.with_size(1024).url)
        await ctx.send(embed=e)

    @app_commands.command(name="roleinfo", description="Show info for a role.")
    async def ri_slash(self, interaction: discord.Interaction, role: discord.Role) -> None:
        await interaction.response.send_message(embed=cleed_embed(role.name, f"**ID:** \`{role.id}\`\\n**Members:** \`{len(role.members)}\`\\n**Hoisted:** \`{role.hoist}\`\\n**Mentionable:** \`{role.mentionable}\`"))

    @commands.command(name="roleinfo", aliases=["ri"])
    async def ri_prefix(self, ctx: commands.Context, role: discord.Role) -> None:
        await ctx.send(embed=cleed_embed(role.name, f"**ID:** \`{role.id}\`\\n**Members:** \`{len(role.members)}\`\\n**Hoisted:** \`{role.hoist}\`"))

    @app_commands.command(name="channelinfo", description="Show info for a channel.")
    async def ci_slash(self, interaction: discord.Interaction, channel: discord.abc.GuildChannel | None = None) -> None:
        c = channel or interaction.channel
        await interaction.response.send_message(embed=cleed_embed(f"#{c.name}", f"**ID:** \`{c.id}\`\\n**Type:** \`{c.type}\`\\n**Category:** \`{c.category}\`"))

    @commands.command(name="channelinfo", aliases=["ci"])
    async def ci_prefix(self, ctx: commands.Context, channel: discord.abc.GuildChannel | None = None) -> None:
        c = channel or ctx.channel
        await ctx.send(embed=cleed_embed(f"#{c.name}", f"**ID:** \`{c.id}\`\\n**Type:** \`{c.type}\`"))

    @app_commands.command(name="membercount", description="Show member breakdown.")
    async def mc_slash(self, interaction: discord.Interaction) -> None:
        g = interaction.guild
        bots = sum(1 for m in g.members if m.bot)
        humans = (g.member_count or len(g.members)) - bots
        await interaction.response.send_message(embed=cleed_embed("Member Count", f"**Total:** \`{g.member_count}\`\\n**Humans:** \`{humans}\`\\n**Bots:** \`{bots}\`"))

    @commands.command(name="membercount", aliases=["mc"])
    async def mc_prefix(self, ctx: commands.Context) -> None:
        g = ctx.guild
        bots = sum(1 for m in g.members if m.bot)
        await ctx.send(embed=cleed_embed("Member Count", f"**Total:** \`{g.member_count}\`\\n**Humans:** \`{(g.member_count or len(g.members)) - bots}\`\\n**Bots:** \`{bots}\`"))

    @app_commands.command(name="botinfo", description="Show CleedBot stats.")
    async def bi_slash(self, interaction: discord.Interaction) -> None:
        await interaction.response.send_message(embed=cleed_embed("CleedBot", f"**Ping:** \`{round(self.bot.latency * 1000)}ms\`\\n**Servers:** \`{len(self.bot.guilds)}\`\\n**By:** \`{config.BOT_AUTHOR}\`"))

    @commands.command(name="botinfo", aliases=["bi"])
    async def bi_prefix(self, ctx: commands.Context) -> None:
        await ctx.send(embed=cleed_embed("CleedBot", f"**Ping:** \`{round(self.bot.latency * 1000)}ms\`\\n**Servers:** \`{len(self.bot.guilds)}\`\\n**By:** \`{config.BOT_AUTHOR}\`"))

    @app_commands.command(name="ping", description="Check bot WebSocket latency.")
    async def ping_slash(self, interaction: discord.Interaction) -> None:
        await interaction.response.send_message(embed=cleed_embed("Ping", f"\`{round(self.bot.latency * 1000)}ms\`"))

    @commands.command(name="ping")
    async def ping_prefix(self, ctx: commands.Context) -> None:
        await ctx.send(embed=cleed_embed("Ping", f"\`{round(self.bot.latency * 1000)}ms\`"))

    @app_commands.command(name="snipe", description="Show the last deleted message in this channel.")
    async def snipe_slash(self, interaction: discord.Interaction) -> None:
        d = self.snipes.get(interaction.channel.id)
        if not d:
            return await interaction.response.send_message("Nothing to snipe.", ephemeral=True)
        e = cleed_embed("Snipe", f"**{d['author']}** (<t:{d['time']}:R>)\\n{d['content'][:1500]}")
        e.set_thumbnail(url=d["avatar"])
        await interaction.response.send_message(embed=e)

    @commands.command(name="snipe")
    async def snipe_prefix(self, ctx: commands.Context) -> None:
        d = self.snipes.get(ctx.channel.id)
        if not d:
            return await ctx.send("Nothing to snipe.")
        e = cleed_embed("Snipe", f"**{d['author']}** (<t:{d['time']}:R>)\\n{d['content'][:1500]}")
        e.set_thumbnail(url=d["avatar"])
        await ctx.send(embed=e)

    @app_commands.command(name="editsnipe", description="Show the last edited message in this channel.")
    async def es_slash(self, interaction: discord.Interaction) -> None:
        d = self.edit_snipes.get(interaction.channel.id)
        if not d:
            return await interaction.response.send_message("Nothing to edit-snipe.", ephemeral=True)
        await interaction.response.send_message(embed=cleed_embed("Edit Snipe", f"**{d['author']}** (<t:{d['time']}:R>)\\n**Before:** {d['before'][:600]}\\n**After:** {d['after'][:600]}"))

    @commands.command(name="editsnipe", aliases=["es"])
    async def es_prefix(self, ctx: commands.Context) -> None:
        d = self.edit_snipes.get(ctx.channel.id)
        if not d:
            return await ctx.send("Nothing to edit-snipe.")
        await ctx.send(embed=cleed_embed("Edit Snipe", f"**{d['author']}**\\n**Before:** {d['before'][:600]}\\n**After:** {d['after'][:600]}"))

    @app_commands.command(name="afk", description="Set your AFK status.")
    async def afk_slash(self, interaction: discord.Interaction, reason: str = "AFK") -> None:
        self.afk[interaction.user.id] = (reason[:120], time.time())
        await interaction.response.send_message(embed=cleed_embed("AFK Set", f"{interaction.user.mention} is now AFK: **{reason[:120]}**"))

    @commands.command(name="afk")
    async def afk_prefix(self, ctx: commands.Context, *, reason: str = "AFK") -> None:
        self.afk[ctx.author.id] = (reason[:120], time.time())
        await ctx.send(embed=cleed_embed("AFK Set", f"{ctx.author.mention} is now AFK: **{reason[:120]}**"))

    @app_commands.command(name="firstmessage", description="Jump to the first message in this channel.")
    async def fm_slash(self, interaction: discord.Interaction) -> None:
        msg = [m async for m in interaction.channel.history(limit=1, oldest_first=True)]
        if not msg:
            return await interaction.response.send_message("No messages found.", ephemeral=True)
        await interaction.response.send_message(embed=cleed_embed("First Message", f"[Jump to message]({msg[0].jump_url})"))

    @commands.command(name="firstmessage", aliases=["fm"])
    async def fm_prefix(self, ctx: commands.Context) -> None:
        msg = [m async for m in ctx.channel.history(limit=1, oldest_first=True)]
        if msg:
            await ctx.send(embed=cleed_embed("First Message", f"[Jump to message]({msg[0].jump_url})"))

    @app_commands.command(name="boosters", description="List server boosters.")
    async def boosters_slash(self, interaction: discord.Interaction) -> None:
        b = [m.mention for m in interaction.guild.premium_subscribers]
        await interaction.response.send_message(embed=cleed_embed(f"Boosters ({len(b)})", ", ".join(b[:30]) or "No boosters yet."))

    @commands.command(name="boosters")
    async def boosters_prefix(self, ctx: commands.Context) -> None:
        b = [m.mention for m in ctx.guild.premium_subscribers]
        await ctx.send(embed=cleed_embed(f"Boosters ({len(b)})", ", ".join(b[:30]) or "No boosters yet."))

    @app_commands.command(name="inrole", description="List members with a specific role.")
    async def inrole_slash(self, interaction: discord.Interaction, role: discord.Role) -> None:
        members = [m.mention for m in role.members]
        await interaction.response.send_message(embed=cleed_embed(f"{role.name} ({len(members)})", ", ".join(members[:30]) or "No members."))

    @commands.command(name="inrole")
    async def inrole_prefix(self, ctx: commands.Context, role: discord.Role) -> None:
        members = [m.mention for m in role.members]
        await ctx.send(embed=cleed_embed(f"{role.name} ({len(members)})", ", ".join(members[:30]) or "No members."))

    @app_commands.command(name="spotify", description="Show what a member is listening to on Spotify.")
    async def spotify_slash(self, interaction: discord.Interaction, member: discord.Member | None = None) -> None:
        t = member or interaction.user
        sp = next((a for a in t.activities if isinstance(a, discord.Spotify)), None)
        if not sp:
            return await interaction.response.send_message(f"{t.display_name} is not listening to Spotify.", ephemeral=True)
        e = cleed_embed("Spotify", f"**{sp.title}**\\nby **{sp.artist}** • *{sp.album}*")
        if sp.album_cover_url:
            e.set_thumbnail(url=sp.album_cover_url)
        await interaction.response.send_message(embed=e)

    @commands.command(name="spotify")
    async def spotify_prefix(self, ctx: commands.Context, member: discord.Member | None = None) -> None:
        t = member or ctx.author
        sp = next((a for a in t.activities if isinstance(a, discord.Spotify)), None)
        if not sp:
            return await ctx.send(f"{t.display_name} is not listening to Spotify.")
        await ctx.send(embed=cleed_embed("Spotify", f"**{sp.title}**\\nby **{sp.artist}**"))

    @app_commands.command(name="steal", description="Copy a custom emoji into this server.")
    async def steal_slash(self, interaction: discord.Interaction, emoji: str, name: str = "") -> None:
        if not interaction.user.guild_permissions.manage_expressions:
            return await interaction.response.send_message("Missing Manage Expressions permission.", ephemeral=True)
        m = EMOJI_RE.search(emoji)
        if not m:
            return await interaction.response.send_message("Provide a valid custom Discord emoji.", ephemeral=True)
        anim, orig_name, eid = m.groups()
        ext = "gif" if anim else "png"
        url = f"https://cdn.discordapp.com/emojis/{eid}.{ext}?size=128"
        await interaction.response.defer(ephemeral=True)
        async with aiohttp.ClientSession() as session:
            async with session.get(url) as resp:
                data = await resp.read()
        created = await interaction.guild.create_custom_emoji(name=name or orig_name, image=data)
        await interaction.followup.send(f"Added {created} (\`{created.name}\`).", ephemeral=True)

    @app_commands.command(name="embed", description="Send a clean monochrome embed card.")
    async def embed_slash(self, interaction: discord.Interaction, title: str, description: str) -> None:
        if not interaction.user.guild_permissions.manage_messages:
            return await interaction.response.send_message("Missing Manage Messages permission.", ephemeral=True)
        await interaction.channel.send(embed=cleed_embed(title, description), allowed_mentions=NO_PING)
        await interaction.response.send_message("Embed sent.", ephemeral=True)

    # ---- Moderation (bleed-style) ----
    @app_commands.command(name="timeout", description="Timeout a member for X minutes.")
    async def to_slash(self, interaction: discord.Interaction, member: discord.Member, minutes: app_commands.Range[int, 1, 40320], reason: str = "No reason") -> None:
        if not interaction.user.guild_permissions.moderate_members:
            return await interaction.response.send_message("Missing Moderate Members permission.", ephemeral=True)
        await member.timeout(datetime.timedelta(minutes=minutes), reason=reason)
        await interaction.response.send_message(embed=cleed_embed("Timed Out", f"{member.mention} for **{minutes}m** • {reason}"))

    @commands.command(name="timeout", aliases=["to"])
    async def to_prefix(self, ctx: commands.Context, member: discord.Member, minutes: int = 10, *, reason: str = "No reason") -> None:
        if not ctx.author.guild_permissions.moderate_members:
            return
        await member.timeout(datetime.timedelta(minutes=minutes), reason=reason)
        await ctx.send(embed=cleed_embed("Timed Out", f"{member.mention} for **{minutes}m** • {reason}"))

    @app_commands.command(name="untimeout", description="Remove timeout from a member.")
    async def uto_slash(self, interaction: discord.Interaction, member: discord.Member) -> None:
        if not interaction.user.guild_permissions.moderate_members:
            return await interaction.response.send_message("Missing permission.", ephemeral=True)
        await member.timeout(None)
        await interaction.response.send_message(embed=cleed_embed("Timeout Removed", f"{member.mention} can speak again."))

    @commands.command(name="untimeout", aliases=["uto"])
    async def uto_prefix(self, ctx: commands.Context, member: discord.Member) -> None:
        if ctx.author.guild_permissions.moderate_members:
            await member.timeout(None)
            await ctx.send(embed=cleed_embed("Timeout Removed", f"{member.mention} can speak again."))

    @app_commands.command(name="ban", description="Ban a member.")
    async def ban_slash(self, interaction: discord.Interaction, member: discord.Member, reason: str = "No reason") -> None:
        if not interaction.user.guild_permissions.ban_members:
            return await interaction.response.send_message("Missing Ban Members permission.", ephemeral=True)
        await member.ban(reason=reason)
        await interaction.response.send_message(embed=cleed_embed("Banned", f"{member} • {reason}"))

    @commands.command(name="ban")
    async def ban_prefix(self, ctx: commands.Context, member: discord.Member, *, reason: str = "No reason") -> None:
        if ctx.author.guild_permissions.ban_members:
            await member.ban(reason=reason)
            await ctx.send(embed=cleed_embed("Banned", f"{member} • {reason}"))

    @app_commands.command(name="unban", description="Unban a user by ID.")
    async def unban_slash(self, interaction: discord.Interaction, user_id: str) -> None:
        if not interaction.user.guild_permissions.ban_members:
            return await interaction.response.send_message("Missing permission.", ephemeral=True)
        user = await self.bot.fetch_user(int(user_id.strip()))
        await interaction.guild.unban(user)
        await interaction.response.send_message(embed=cleed_embed("Unbanned", f"{user}"))

    @commands.command(name="unban")
    async def unban_prefix(self, ctx: commands.Context, user_id: int) -> None:
        if ctx.author.guild_permissions.ban_members:
            user = await self.bot.fetch_user(user_id)
            await ctx.guild.unban(user)
            await ctx.send(embed=cleed_embed("Unbanned", f"{user}"))

    @app_commands.command(name="kick", description="Kick a member.")
    async def kick_slash(self, interaction: discord.Interaction, member: discord.Member, reason: str = "No reason") -> None:
        if not interaction.user.guild_permissions.kick_members:
            return await interaction.response.send_message("Missing Kick Members permission.", ephemeral=True)
        await member.kick(reason=reason)
        await interaction.response.send_message(embed=cleed_embed("Kicked", f"{member} • {reason}"))

    @commands.command(name="kick")
    async def kick_prefix(self, ctx: commands.Context, member: discord.Member, *, reason: str = "No reason") -> None:
        if ctx.author.guild_permissions.kick_members:
            await member.kick(reason=reason)
            await ctx.send(embed=cleed_embed("Kicked", f"{member} • {reason}"))

    @app_commands.command(name="softban", description="Ban and unban to clear a member's recent messages.")
    async def sb_slash(self, interaction: discord.Interaction, member: discord.Member) -> None:
        if not interaction.user.guild_permissions.ban_members:
            return await interaction.response.send_message("Missing permission.", ephemeral=True)
        await member.ban(delete_message_days=1, reason="Softban")
        await interaction.guild.unban(member, reason="Softban release")
        await interaction.response.send_message(embed=cleed_embed("Softbanned", f"{member} cleared."))

    @commands.command(name="softban", aliases=["sb"])
    async def sb_prefix(self, ctx: commands.Context, member: discord.Member) -> None:
        if ctx.author.guild_permissions.ban_members:
            await member.ban(delete_message_days=1, reason="Softban")
            await ctx.guild.unban(member, reason="Softban release")
            await ctx.send(embed=cleed_embed("Softbanned", f"{member} cleared."))

    @app_commands.command(name="nuke", description="Clone and delete the current channel (Owner only).")
    async def nuke_slash(self, interaction: discord.Interaction) -> None:
        if not self.bot.db.is_trusted_owner(interaction.guild.id, interaction.guild.owner_id, interaction.user.id):
            return await interaction.response.send_message("Owner only.", ephemeral=True)
        ch = interaction.channel
        clone = await ch.clone(reason=f"Nuked by {interaction.user}")
        await clone.edit(position=ch.position)
        await ch.delete(reason="Channel nuke")
        await clone.send(embed=cleed_embed("Channel Nuked", f"Cleared by {interaction.user.mention}."))

    @commands.command(name="nuke")
    async def nuke_prefix(self, ctx: commands.Context) -> None:
        if self.bot.db.is_trusted_owner(ctx.guild.id, ctx.guild.owner_id, ctx.author.id):
            ch = ctx.channel
            clone = await ch.clone(reason=f"Nuked by {ctx.author}")
            await clone.edit(position=ch.position)
            await ch.delete(reason="Channel nuke")
            await clone.send(embed=cleed_embed("Channel Nuked", f"Cleared by {ctx.author.mention}."))

    @app_commands.command(name="nick", description="Change or reset a member nickname.")
    async def nick_slash(self, interaction: discord.Interaction, member: discord.Member, nickname: str = "") -> None:
        if not interaction.user.guild_permissions.manage_nicknames:
            return await interaction.response.send_message("Missing permission.", ephemeral=True)
        await member.edit(nick=nickname or None)
        await interaction.response.send_message(embed=cleed_embed("Nickname Updated", f"{member.mention} → \`{nickname or 'reset'}\`"))

    @commands.command(name="nick")
    async def nick_prefix(self, ctx: commands.Context, member: discord.Member, *, nickname: str = "") -> None:
        if ctx.author.guild_permissions.manage_nicknames:
            await member.edit(nick=nickname or None)
            await ctx.send(embed=cleed_embed("Nickname Updated", f"{member.mention} → \`{nickname or 'reset'}\`"))

    @app_commands.command(name="roleall", description="Assign a role to all human members (Owner only).")
    async def roleall_slash(self, interaction: discord.Interaction, role: discord.Role) -> None:
        if not self.bot.db.is_trusted_owner(interaction.guild.id, interaction.guild.owner_id, interaction.user.id):
            return await interaction.response.send_message("Owner only.", ephemeral=True)
        await interaction.response.defer(ephemeral=True)
        added = 0
        for m in interaction.guild.members:
            if not m.bot and role not in m.roles:
                try:
                    await m.add_roles(role, reason="CleedBot roleall")
                    added += 1
                except discord.HTTPException:
                    pass
        await interaction.followup.send(f"Added {role.mention} to **{added}** member(s).", ephemeral=True)


async def setup(bot: commands.Bot) -> None:
    await bot.add_cog(BleedUtilsCog(bot))
`;
}

function buildReadme() {
  return `# CleedBot — All-in-One Discord Security, Music & Community Bot (Python + SQLite)

Created by **${BOT_META.author}**  
Prefix: \`${BOT_META.prefix}\` • Style: **Pure Monochrome Minimal (Zero Color)** • Status: **Green VR Headset Online**  
Rotating Activity (every 5s): \`Create  By  SuperX\\C\` ↔ \`%help\`

## Included Features
- **25 HD 128×128 Animated Monochrome Emojis** bundled inside \`emojis/*.gif\` (SDF anti-aliased, zero color)
- **3-Level Helpdesk** (\`/help\` or \`%help\`) — **Security**, **Music**, **Bleed Utils & Mod**, **Community**, **Advance**, **Verification** (5 commands per page)
- **Music System** — \`/play\`, \`/pause\`, \`/resume\`, \`/skip\`, \`/stop\`, \`/queue\`, \`/nowplaying\`, \`/volume\`, \`/loop\`, \`/shuffle\`, \`/leave\` with interactive player buttons (\`yt-dlp\` + \`PyNaCl\` + \`ffmpeg\`)
- **Bleed-Style Utility & Moderation** — \`userinfo\`, \`serverinfo\`, \`avatar\`, \`banner\`, \`roleinfo\`, \`channelinfo\`, \`membercount\`, \`botinfo\`, \`ping\`, \`snipe\`, \`editsnipe\`, \`afk\`, \`firstmessage\`, \`boosters\`, \`inrole\`, \`spotify\`, \`steal\`, \`embed\`, \`timeout\`, \`ban\`, \`kick\`, \`softban\`, \`nuke\`, \`nick\`, \`roleall\`
- **Fixed Jail System** — Positioned **just below Quarantine**, denies ALL message/thread/reaction/media/command/VC permissions in every channel (plus auto-locks new channels), saves & strips other roles on jail, and restores on release
- **Protect Role** — \`/protectrole enable|disable|status\`: reverts ANY permission added to ANY role and kicks the actor immediately
- **Antinuke Engine** (preserved CleedBot implementation — 8 triggers + 4 strict rules + config panel + whitelist)
- **Auto-Mod, Night/Lockdown/Panic, Quarantine, PFB, Rule Maker (\`001\`–\`012\` + \`/rulemaker check\` + \`/antibypass\` + \`/rulebreak\`), Honeypot, Warn & Jail, Anti-Raid**
- **Giveaways (\`/hackwin\` & \`%hackwin\`), Free Animated (\`:e1:\` safe NO_PING webhooks), Logging, Backups, Setup Guide, Verification Gate, Welcome/Leave, Tickets, JTC, Stickey, Self-Roles, Counters, Invites**
- **Test Server Instant Sync** pre-configured for guild ID \`${BOT_META.testGuildId}\`

## Quick Setup (PC or Android Termux)
\`\`\`bash
python3 -m venv venv
source venv/bin/activate
pip install -r requirements.txt
# Also install ffmpeg for the Music System (e.g. apt install ffmpeg / pkg install ffmpeg)
cp .env.example .env
# Edit .env and paste your DISCORD_TOKEN and OWNER_ID
python bot.py
\`\`\`
`;
}

let cachedEntries = null;

/**
 * Generates the complete CleedBot project file list (text + 25 HD 128x128 monochrome animated GIF emojis).
 */
export function generateBotFiles() {
  if (cachedEntries) return cachedEntries;

  const files = [
    { path: 'CleedBot/bot.py', content: pyBot(), lang: 'python' },
    { path: 'CleedBot/config.py', content: pyConfig(), lang: 'python' },
    { path: 'CleedBot/database.py', content: pyDatabase(), lang: 'python' },
    { path: 'CleedBot/utils/__init__.py', content: '', lang: 'python' },
    { path: 'CleedBot/utils/embeds.py', content: pyEmbeds(), lang: 'python' },
    { path: 'CleedBot/cogs/__init__.py', content: '', lang: 'python' },
    { path: 'CleedBot/cogs/emojis_setup.py', content: pyEmojisSetup(), lang: 'python' },
    { path: 'CleedBot/cogs/help_cog.py', content: pyHelpCog(), lang: 'python' },
    { path: 'CleedBot/cogs/antinuke.py', content: pyAntinuke(), lang: 'python' },
    { path: 'CleedBot/cogs/protect_role.py', content: pyProtectRole(), lang: 'python' },
    { path: 'CleedBot/cogs/automod.py', content: pyAutomod(), lang: 'python' },
    { path: 'CleedBot/cogs/night_lock.py', content: pyNightLock(), lang: 'python' },
    { path: 'CleedBot/cogs/quarantine.py', content: pyQuarantine(), lang: 'python' },
    { path: 'CleedBot/cogs/pfb.py', content: pyPfb(), lang: 'python' },
    { path: 'CleedBot/cogs/rulemaker.py', content: pyRuleMaker(), lang: 'python' },
    { path: 'CleedBot/cogs/honeypot.py', content: pyHoneypot(), lang: 'python' },
    { path: 'CleedBot/cogs/warn_jail.py', content: pyWarnJail(), lang: 'python' },
    { path: 'CleedBot/cogs/raid.py', content: pyRaid(), lang: 'python' },
    { path: 'CleedBot/cogs/logging_backup.py', content: pyLoggingBackup(), lang: 'python' },
    { path: 'CleedBot/cogs/greetings_tickets.py', content: pyGreetingsTickets(), lang: 'python' },
    { path: 'CleedBot/cogs/community.py', content: pyCommunity(), lang: 'python' },
    { path: 'CleedBot/cogs/music.py', content: pyMusic(), lang: 'python' },
    { path: 'CleedBot/cogs/bleed_utils.py', content: pyBleedUtils(), lang: 'python' },
    { path: 'CleedBot/requirements.txt', content: 'discord.py>=2.4.0\npython-dotenv>=1.0.1\naiohttp>=3.9.0\nyt-dlp>=2024.10.0\nPyNaCl>=1.5.0\n', lang: 'text' },
    { path: 'CleedBot/.env.example', content: `DISCORD_TOKEN=your_discord_bot_token_here\nOWNER_ID=123456789012345678\nTEST_GUILD_ID=${BOT_META.testGuildId}\nDATABASE_PATH=cleedbot.db\n# Optional verification server gate:\n# VERIFY_GUILD_ID=0\n# VERIFY_INVITE=https://discord.gg/your-invite\n`, lang: 'text' },
    { path: 'CleedBot/README.md', content: buildReadme(), lang: 'markdown' },
  ];

  for (const emoji of ANIMATED_EMOJIS) {
    files.push({
      path: `CleedBot/emojis/${emoji.name}.gif`,
      content: encodeAnimatedEmojiGif(emoji.name, { size: 128, frames: 8, delayCs: 10 }),
      lang: 'gif',
    });
  }

  cachedEntries = files;
  return files;
}

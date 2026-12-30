#!/usr/bin/env python3
"""
疯狂星期四祈愿 · 终端 TUI 管理看板（零第三方依赖，基于 Python 标准库 curses）

用法：
  1. 直连本地 SQLite 数据库（默认）：
     python3 admin_tui.py
  2. 连接本地或已部署服务的后台接口：
     python3 admin_tui.py --url https://kfc-wish-h5.pages.dev --key kfc-admin-2026

快捷键：
  1 / 2 / 3 / 4 / 5 或 Tab : 切换视图（玩家总览 / 抽卡记录 / 五星认领 / 祝愿队列 / 已备份玩家）
  ↑ / ↓ 或 j / k           : 在玩家总览/已备份页选人；在其他视图中上下滚动
  + / = / a                : 给当前选中的玩家 +10 抽（玩家总览页）
  A                        : 给全员各 +10 抽（需按 y 确认，玩家总览页）
  d / x                    : 移除当前选中的玩家并自动备份（不影响卡池，需按 y 确认）
  u / Enter                : 在「已备份玩家」页恢复当前选中的玩家（需按 y 确认）
  f                        : 在抽卡记录页切换星级筛选（全部 / 仅5★ / 4★及以上）
  r                        : 立即刷新（默认每 2 秒自动刷新）
  R                        : 重置本轮卡池（需按 y 确认）
  q                        : 退出
"""
import argparse
import curses
import datetime
import json
import os
import random
import sqlite3
import time
import unicodedata
import urllib.error
import urllib.request

ROOT_DIR = os.path.dirname(os.path.abspath(__file__))
DEFAULT_DB = os.path.join(ROOT_DIR, "local_dev.sqlite3")
DEFAULT_KEY = os.environ.get("ADMIN_KEY", "kfc-admin-2026")

TABS = ["1:玩家总览", "2:抽卡记录", "3:五星认领", "4:祝愿队列", "5:已备份玩家"]
FILTERS = [("all", "全部"), ("5", "仅5★"), ("4+", "4★+")]
BROWSER_UA = (
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
)


def now_str() -> str:
    return datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S")


def disp_width(s: str) -> int:
    w = 0
    for ch in s:
        w += 2 if unicodedata.east_asian_width(ch) in ("W", "F") else 1
    return w


def pad_cell(s: str, width: int, align: str = "left") -> str:
    s = str(s or "").replace("\n", " ")
    out = []
    cur = 0
    for ch in s:
        cw = 2 if unicodedata.east_asian_width(ch) in ("W", "F") else 1
        if cur + cw > width:
            if width >= 2 and cur <= width - 1:
                out.append("…")
                cur += 1
            break
        out.append(ch)
        cur += cw
    text = "".join(out)
    pad = max(0, width - cur)
    return (" " * pad + text) if align == "right" else (text + " " * pad)


def fetch_local(db_path: str, action: str = "status", extra: dict | None = None):
    if not os.path.exists(db_path):
        return None, f"未找到数据库：{db_path}（请先启动 server_local.py）"
    extra = extra or {}
    try:
        conn = sqlite3.connect(db_path, timeout=5)
        conn.row_factory = sqlite3.Row
        with conn:
            conn.execute(
                """CREATE TABLE IF NOT EXISTS player_backups (
                     id INTEGER PRIMARY KEY AUTOINCREMENT,
                     player_id TEXT NOT NULL,
                     player_name TEXT NOT NULL,
                     total_pulls INTEGER NOT NULL DEFAULT 0,
                     fates INTEGER NOT NULL DEFAULT 0,
                     won_kfc INTEGER NOT NULL DEFAULT 0,
                     c6_count INTEGER NOT NULL DEFAULT 0,
                     snapshot_json TEXT NOT NULL,
                     archived_at TEXT NOT NULL
                   )"""
            )
            if action == "reset":
                target = random.randint(1, 4)
                conn.execute(
                    "UPDATE global_pool SET total_pulls = 0, gold_target_pull = ?, gold_claimed = 0, "
                    "winner_name = NULL, winner_player_id = NULL, verify_code = NULL, claimed_at = NULL WHERE id = 1",
                    (target,),
                )
                conn.execute("DELETE FROM players")
                conn.execute("DELETE FROM c6_claims")
                conn.execute("DELETE FROM support_blessings")
                conn.execute("DELETE FROM pull_history")
            elif action == "add_fates":
                pid = str(extra.get("playerId", "")).strip()
                amt = max(10, round(int(extra.get("amount", 10)) / 10) * 10)
                if pid:
                    conn.execute(
                        "UPDATE players SET fates = fates + ?, updated_at = ? WHERE player_id = ?",
                        (amt, now_str(), pid),
                    )
            elif action == "add_fates_all":
                amt = max(10, round(int(extra.get("amount", 10)) / 10) * 10)
                conn.execute(
                    "UPDATE players SET fates = fates + ?, updated_at = ?",
                    (amt, now_str()),
                )
            elif action == "archive_player":
                pid = str(extra.get("playerId", "")).strip()
                p_row = conn.execute("SELECT * FROM players WHERE player_id = ?", (pid,)).fetchone()
                if p_row:
                    p_dict = dict(p_row)
                    c6_rows = [dict(r) for r in conn.execute("SELECT * FROM c6_claims WHERE player_id = ?", (pid,)).fetchall()]
                    b_row = conn.execute("SELECT * FROM support_blessings WHERE player_id = ?", (pid,)).fetchone()
                    h_rows = [dict(r) for r in conn.execute(
                        "SELECT player_id, player_name, rarity, item_id, item_name, created_at FROM pull_history WHERE player_id = ? ORDER BY id ASC",
                        (pid,),
                    ).fetchall()]
                    pool_row = conn.execute("SELECT * FROM global_pool WHERE id = 1").fetchone()
                    gold_win = None
                    if pool_row and pool_row["gold_claimed"] == 1 and pool_row["winner_player_id"] == pid:
                        gold_win = {
                            "winner_name": pool_row["winner_name"],
                            "winner_player_id": pool_row["winner_player_id"],
                            "verify_code": pool_row["verify_code"],
                            "claimed_at": pool_row["claimed_at"],
                        }
                    snap = {
                        "player": p_dict,
                        "c6Claims": c6_rows,
                        "blessing": dict(b_row) if b_row else None,
                        "history": h_rows,
                        "goldWin": gold_win,
                    }
                    conn.execute(
                        "INSERT INTO player_backups (player_id, player_name, total_pulls, fates, won_kfc, c6_count, snapshot_json, archived_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                        (pid, p_dict["player_name"], p_dict["total_pulls"], p_dict["fates"], 1 if gold_win else 0, len(c6_rows), json.dumps(snap, ensure_ascii=False), now_str()),
                    )
                    conn.execute("DELETE FROM pull_history WHERE player_id = ?", (pid,))
                    conn.execute("DELETE FROM c6_claims WHERE player_id = ?", (pid,))
                    conn.execute("DELETE FROM support_blessings WHERE player_id = ?", (pid,))
                    conn.execute("DELETE FROM players WHERE player_id = ?", (pid,))
                    if gold_win:
                        conn.execute(
                            "UPDATE global_pool SET total_pulls = MAX(0, total_pulls - ?), gold_claimed = 0, winner_name = NULL, winner_player_id = NULL, verify_code = NULL, claimed_at = NULL WHERE id = 1",
                            (p_dict["total_pulls"] or 0,),
                        )
                    elif (p_dict["total_pulls"] or 0) > 0:
                        conn.execute(
                            "UPDATE global_pool SET total_pulls = MAX(0, total_pulls - ?) WHERE id = 1",
                            (p_dict["total_pulls"] or 0,),
                        )
            elif action == "restore_player":
                bid = int(extra.get("backupId", 0) or 0)
                b_rec = conn.execute("SELECT * FROM player_backups WHERE id = ?", (bid,)).fetchone()
                if b_rec:
                    snap = json.loads(b_rec["snapshot_json"])
                    p = snap["player"]
                    existing = conn.execute("SELECT total_pulls FROM players WHERE player_id = ?", (p["player_id"],)).fetchone()
                    prev_pulls = existing["total_pulls"] if existing else 0
                    conn.execute(
                        "INSERT OR REPLACE INTO players (player_id, player_name, fates, total_pulls, nier_claimed, nier_declined, donated_support, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                        (p["player_id"], p["player_name"], p.get("fates", 10), p.get("total_pulls", 0), p.get("nier_claimed", 0), p.get("nier_declined", 0), p.get("donated_support", 0), p.get("updated_at") or now_str()),
                    )
                    for c in snap.get("c6Claims") or []:
                        conn.execute(
                            "INSERT OR IGNORE INTO c6_claims (char_key, player_id, player_name, claimed_at) VALUES (?, ?, ?, ?)",
                            (c["char_key"], c["player_id"], c["player_name"], c.get("claimed_at") or now_str()),
                        )
                    if snap.get("blessing"):
                        bl = snap["blessing"]
                        conn.execute(
                            "INSERT OR REPLACE INTO support_blessings (player_id, player_name, message, created_at) VALUES (?, ?, ?, ?)",
                            (bl["player_id"], bl["player_name"], bl["message"], bl.get("created_at") or now_str()),
                        )
                    conn.execute("DELETE FROM pull_history WHERE player_id = ?", (p["player_id"],))
                    for h in snap.get("history") or []:
                        conn.execute(
                            "INSERT INTO pull_history (player_id, player_name, rarity, item_id, item_name, created_at) VALUES (?, ?, ?, ?, ?, ?)",
                            (h["player_id"], h["player_name"], h["rarity"], h["item_id"], h["item_name"], h.get("created_at") or now_str()),
                        )
                    pulls_delta = (p.get("total_pulls", 0) or 0) - prev_pulls
                    if pulls_delta != 0:
                        conn.execute("UPDATE global_pool SET total_pulls = MAX(0, total_pulls + ?) WHERE id = 1", (pulls_delta,))
                    if snap.get("goldWin"):
                        gw = snap["goldWin"]
                        conn.execute(
                            "UPDATE global_pool SET gold_claimed = 1, winner_name = ?, winner_player_id = ?, verify_code = ?, claimed_at = ? WHERE id = 1 AND gold_claimed = 0",
                            (gw["winner_name"], gw["winner_player_id"], gw["verify_code"], gw.get("claimed_at") or now_str()),
                        )
                    conn.execute("DELETE FROM player_backups WHERE id = ?", (bid,))

            pool_row = conn.execute("SELECT * FROM global_pool WHERE id = 1").fetchone()
            pool = dict(pool_row) if pool_row else {}
            players = [dict(r) for r in conn.execute(
                """SELECT p.player_id, p.player_name, p.fates, p.total_pulls, p.nier_claimed,
                          p.nier_declined, p.donated_support, p.updated_at,
                          COALESCE(SUM(CASE WHEN h.rarity = 5 THEN 1 ELSE 0 END), 0) AS star5_cnt,
                          COALESCE(SUM(CASE WHEN h.rarity = 4 THEN 1 ELSE 0 END), 0) AS star4_cnt,
                          COALESCE(MAX(CASE WHEN h.item_id = 'gold_kfc' THEN 1 ELSE 0 END), 0) AS won_kfc
                   FROM players p
                   LEFT JOIN pull_history h ON p.player_id = h.player_id
                   GROUP BY p.player_id
                   ORDER BY p.rowid ASC"""
            ).fetchall()]
            c6 = [dict(r) for r in conn.execute(
                "SELECT char_key, player_name, claimed_at FROM c6_claims ORDER BY claimed_at DESC"
            ).fetchall()]
            blessings = [dict(r) for r in conn.execute(
                "SELECT player_name, message, created_at FROM support_blessings ORDER BY created_at DESC"
            ).fetchall()]
            history = [dict(r) for r in conn.execute(
                "SELECT id, player_name, rarity, item_id, item_name, created_at FROM pull_history ORDER BY id DESC LIMIT 200"
            ).fetchall()]
            backups = [dict(r) for r in conn.execute(
                "SELECT id, player_id, player_name, total_pulls, fates, won_kfc, c6_count, archived_at FROM player_backups ORDER BY id DESC LIMIT 100"
            ).fetchall()]
        conn.close()
        return {
            "pool": pool,
            "playerCount": len(players),
            "donorCount": len(blessings),
            "c6Count": len(c6),
            "players": players,
            "c6Claims": c6,
            "blessings": blessings,
            "history": history,
            "backups": backups,
        }, ""
    except Exception as exc:
        return None, f"读取本地数据库失败：{exc}"


def fetch_remote(url: str, key: str, action: str = "status", extra: dict | None = None):
    endpoint = url.rstrip("/") + "/api/admin"
    body = {"key": key, "action": action}
    if extra:
        body.update(extra)
    payload = json.dumps(body).encode("utf-8")
    req = urllib.request.Request(
        endpoint,
        data=payload,
        headers={
            "Content-Type": "application/json",
            "Accept": "application/json",
            "User-Agent": BROWSER_UA,
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=10) as resp:
            return json.loads(resp.read().decode("utf-8")), ""
    except urllib.error.HTTPError as exc:
        return None, f"远程接口错误 HTTP {exc.code}（请检查 --key 或网络设置）"
    except Exception as exc:
        return None, f"连接远程后台失败：{exc}"


def safe_addstr(win, y: int, x: int, text: str, attr: int = 0):
    h, w = win.getmaxyx()
    if y < 0 or y >= h or x >= w:
        return
    clipped = pad_cell(text, max(0, w - x - 1))
    try:
        win.addstr(y, x, clipped, attr)
    except curses.error:
        pass


def run_tui(stdscr, args):
    curses.curs_set(0)
    stdscr.nodelay(True)
    stdscr.timeout(200)
    curses.start_color()
    curses.use_default_colors()
    curses.init_pair(1, curses.COLOR_YELLOW, -1)
    curses.init_pair(2, curses.COLOR_MAGENTA, -1)
    curses.init_pair(3, curses.COLOR_CYAN, -1)
    curses.init_pair(4, curses.COLOR_GREEN, -1)
    curses.init_pair(5, curses.COLOR_RED, -1)
    curses.init_pair(6, curses.COLOR_BLACK, curses.COLOR_YELLOW)
    curses.init_pair(7, curses.COLOR_BLACK, curses.COLOR_CYAN)

    tab = 0
    scroll = 0
    selected_idx = 0
    backup_idx = 0
    filter_idx = 0
    confirm_mode = ""  # "" | "reset" | "add_all" | "archive" | "restore"
    confirm_target = None
    status_msg = ""
    last_fetch = 0.0
    data = None
    err = ""

    def load(action="status", extra=None):
        nonlocal data, err, last_fetch
        if args.url:
            data, err = fetch_remote(args.url, args.key, action=action, extra=extra)
        else:
            data, err = fetch_local(args.db, action=action, extra=extra)
        last_fetch = time.time()

    load()

    while True:
        now = time.time()
        if now - last_fetch >= 2.0 and not confirm_mode:
            load()

        stdscr.erase()
        h, w = stdscr.getmaxyx()
        source_lbl = f"远程: {args.url}" if args.url else f"本地: {os.path.basename(args.db)}"
        safe_addstr(stdscr, 0, 1, f"✦ 疯狂星期四祈愿 · TUI 管理看板   [{source_lbl}]", curses.color_pair(1) | curses.A_BOLD)
        safe_addstr(stdscr, 1, 0, "─" * max(1, w - 1), curses.color_pair(3))

        players_list = (data.get("players") or []) if data else []
        backups_list = (data.get("backups") or []) if data else []
        if players_list:
            selected_idx = max(0, min(selected_idx, len(players_list) - 1))
        else:
            selected_idx = 0
        if backups_list:
            backup_idx = max(0, min(backup_idx, len(backups_list) - 1))
        else:
            backup_idx = 0

        if err:
            safe_addstr(stdscr, 3, 2, f"错误：{err}", curses.color_pair(5) | curses.A_BOLD)
        elif data:
            pool = data.get("pool") or {}
            claimed = bool(pool.get("gold_claimed"))
            if claimed:
                kfc_str = f"已中奖: {pool.get('winner_name')} ({pool.get('verify_code')})"
                kfc_attr = curses.color_pair(4) | curses.A_BOLD
            else:
                slot = pool.get("gold_target_pull") or "?"
                kfc_str = f"待开奖 (本轮隐藏中奖位: 第{slot}号玩家)"
                kfc_attr = curses.color_pair(1)

            summary = (
                f"全群总抽数: {pool.get('total_pulls', 0)}   "
                f"参与人数: {data.get('playerCount', 0)}   "
                f"已出五星套数: {data.get('c6Count', 0)}   "
                f"祝愿数: {data.get('donorCount', 0)}   "
                f"已备份: {len(backups_list)}"
            )
            safe_addstr(stdscr, 2, 2, summary, curses.color_pair(3))
            safe_addstr(stdscr, 3, 2, f"疯狂星期四状态: {kfc_str}", kfc_attr)

            tx = 2
            for idx, label in enumerate(TABS):
                lbl = f"{label}({len(backups_list)})" if idx == 4 and backups_list else label
                attr = curses.color_pair(6) | curses.A_BOLD if idx == tab else curses.A_DIM
                safe_addstr(stdscr, 5, tx, f" {lbl} ", attr)
                tx += disp_width(lbl) + 4

            if tab == 1:
                safe_addstr(stdscr, 5, tx + 2, f"[筛选: {FILTERS[filter_idx][1]} (按 f 切换)]", curses.color_pair(3))

            safe_addstr(stdscr, 6, 0, "─" * max(1, w - 1), curses.A_DIM)

            body_top = 8
            body_h = max(1, h - body_top - 3)
            rows = []

            if tab == 0:
                hdr = (
                    pad_cell(" ", 2) + pad_cell("#", 4) + pad_cell("旅行者", 16) +
                    pad_cell("已抽", 6, "right") + pad_cell("余缘", 6, "right") +
                    pad_cell("5★", 5, "right") + pad_cell("4★", 5, "right") +
                    pad_cell("支援", 6, "right") + pad_cell("祝愿", 6) + pad_cell("疯狂星期四", 12)
                )
                safe_addstr(stdscr, 7, 2, hdr, curses.A_BOLD | curses.color_pair(3))
                for idx, p in enumerate(players_list):
                    is_sel = idx == selected_idx
                    won = "★ 已中奖" if p.get("won_kfc") else "-"
                    bless = "已送出" if p.get("donated_support") else "-"
                    line = (
                        pad_cell("▶" if is_sel else " ", 2) +
                        pad_cell(str(idx + 1), 4) +
                        pad_cell(p.get("player_name", ""), 16) +
                        pad_cell(str(p.get("total_pulls", 0)), 6, "right") +
                        pad_cell(str(p.get("fates", 0)), 6, "right") +
                        pad_cell(str(p.get("star5_cnt", 0)), 5, "right") +
                        pad_cell(str(p.get("star4_cnt", 0)), 5, "right") +
                        pad_cell(str(p.get("nier_claimed", 0)), 6, "right") +
                        pad_cell(bless, 6) +
                        pad_cell(won, 12)
                    )
                    if is_sel:
                        attr = curses.color_pair(7) | curses.A_BOLD
                    elif p.get("won_kfc"):
                        attr = curses.color_pair(4) | curses.A_BOLD
                    else:
                        attr = 0
                    rows.append((line, attr))

                if selected_idx < scroll:
                    scroll = selected_idx
                elif selected_idx >= scroll + body_h:
                    scroll = selected_idx - body_h + 1

            elif tab == 1:
                hdr = (
                    pad_cell("时间", 20) + pad_cell("旅行者", 14) +
                    pad_cell("星级", 6) + pad_cell("物品名称", 32)
                )
                safe_addstr(stdscr, 7, 2, hdr, curses.A_BOLD | curses.color_pair(3))
                fkey = FILTERS[filter_idx][0]
                for item in data.get("history") or []:
                    r = int(item.get("rarity", 3))
                    if fkey == "5" and r != 5:
                        continue
                    if fkey == "4+" and r < 4:
                        continue
                    line = (
                        pad_cell(item.get("created_at", ""), 20) +
                        pad_cell(item.get("player_name", ""), 14) +
                        pad_cell(f"{r}★", 6) +
                        pad_cell(item.get("item_name", ""), 32)
                    )
                    if item.get("item_id") == "gold_kfc":
                        attr = curses.color_pair(4) | curses.A_BOLD
                    elif r == 5:
                        attr = curses.color_pair(1) | curses.A_BOLD
                    elif r == 4:
                        attr = curses.color_pair(2)
                    else:
                        attr = curses.A_DIM
                    rows.append((line, attr))

            elif tab == 2:
                hdr = pad_cell("角色代号", 16) + pad_cell("归属旅行者", 18) + pad_cell("认领时间", 22)
                safe_addstr(stdscr, 7, 2, hdr, curses.A_BOLD | curses.color_pair(3))
                for c in data.get("c6Claims") or []:
                    line = (
                        pad_cell(c.get("char_key", ""), 16) +
                        pad_cell(c.get("player_name", ""), 18) +
                        pad_cell(c.get("claimed_at", ""), 22)
                    )
                    rows.append((line, curses.color_pair(1)))

            elif tab == 3:
                hdr = pad_cell("旅行者", 14) + pad_cell("时间", 20) + pad_cell("祝愿内容", 44)
                safe_addstr(stdscr, 7, 2, hdr, curses.A_BOLD | curses.color_pair(3))
                for b in data.get("blessings") or []:
                    line = (
                        pad_cell(b.get("player_name", ""), 14) +
                        pad_cell(b.get("created_at", ""), 20) +
                        pad_cell(b.get("message", ""), 44)
                    )
                    rows.append((line, 0))

            elif tab == 4:
                hdr = (
                    pad_cell(" ", 2) + pad_cell("ID", 5) + pad_cell("旅行者", 16) +
                    pad_cell("已抽", 6, "right") + pad_cell("余缘", 6, "right") +
                    pad_cell("五星套", 7, "right") + pad_cell("中奖", 8) + pad_cell("备份时间", 22)
                )
                safe_addstr(stdscr, 7, 2, hdr, curses.A_BOLD | curses.color_pair(3))
                for idx, b in enumerate(backups_list):
                    is_sel = idx == backup_idx
                    line = (
                        pad_cell("▶" if is_sel else " ", 2) +
                        pad_cell(str(b.get("id", "")), 5) +
                        pad_cell(b.get("player_name", ""), 16) +
                        pad_cell(str(b.get("total_pulls", 0)), 6, "right") +
                        pad_cell(str(b.get("fates", 0)), 6, "right") +
                        pad_cell(str(b.get("c6_count", 0)), 7, "right") +
                        pad_cell("★是" if b.get("won_kfc") else "-", 8) +
                        pad_cell(b.get("archived_at", ""), 22)
                    )
                    attr = (curses.color_pair(7) | curses.A_BOLD) if is_sel else 0
                    rows.append((line, attr))

                if backup_idx < scroll:
                    scroll = backup_idx
                elif backup_idx >= scroll + body_h:
                    scroll = backup_idx - body_h + 1

            max_scroll = max(0, len(rows) - body_h)
            scroll = max(0, min(scroll, max_scroll))
            if not rows:
                safe_addstr(stdscr, body_top, 2, "暂无记录", curses.A_DIM)
            else:
                for i, (line, attr) in enumerate(rows[scroll : scroll + body_h]):
                    safe_addstr(stdscr, body_top + i, 2, line, attr)

        safe_addstr(stdscr, h - 2, 0, "─" * max(1, w - 1), curses.A_DIM)
        if confirm_mode == "reset":
            safe_addstr(
                stdscr, h - 1, 2,
                "⚠ 确认清空所有玩家、记录并重置本轮疯狂星期四？ [y] 确认 / [其他键] 取消",
                curses.color_pair(5) | curses.A_BOLD,
            )
        elif confirm_mode == "add_all":
            safe_addstr(
                stdscr, h - 1, 2,
                f"✦ 确认为全部 {len(players_list)} 名玩家各发放 +10 抽（纠缠之缘）？ [y] 确认 / [其他键] 取消",
                curses.color_pair(1) | curses.A_BOLD,
            )
        elif confirm_mode == "archive" and confirm_target:
            safe_addstr(
                stdscr, h - 1, 2,
                f"⚠ 确认移除「{confirm_target.get('player_name')}」并自动备份？（将释放其卡池名额，可随时恢复） [y] 确认 / [其他键] 取消",
                curses.color_pair(5) | curses.A_BOLD,
            )
        elif confirm_mode == "restore" and confirm_target:
            safe_addstr(
                stdscr, h - 1, 2,
                f"✦ 确认恢复「{confirm_target.get('player_name')}」的备份数据到卡池？ [y] 确认 / [其他键] 取消",
                curses.color_pair(4) | curses.A_BOLD,
            )
        else:
            if tab == 0:
                footer = "1-5/Tab切换 | ↑↓选人 | +/a+10抽 | A全员+10 | d移除(备份) | r刷新 | R重置 | q退出"
            elif tab == 4:
                footer = "1-5/Tab切换 | ↑↓选备份 | u/Enter恢复玩家 | r刷新 | q退出"
            else:
                footer = "1-5/Tab切换 | ↑↓/jk滚动 | f筛选 | r刷新 | R重置本轮 | q退出"
            if status_msg:
                footer = f"{status_msg}   |   {footer}"
            safe_addstr(stdscr, h - 1, 2, footer, curses.A_DIM)

        stdscr.refresh()

        ch = stdscr.getch()
        if ch == -1:
            continue
        if confirm_mode == "reset":
            if ch in (ord("y"), ord("Y")):
                load(action="reset")
                status_msg = "已重置本轮卡池"
                scroll = 0
                selected_idx = 0
            else:
                status_msg = "已取消重置"
            confirm_mode = ""
            confirm_target = None
            continue
        elif confirm_mode == "add_all":
            if ch in (ord("y"), ord("Y")):
                load(action="add_fates_all", extra={"amount": 10})
                status_msg = f"已为全员 ({len(players_list)}人) 各 +10 抽" if not err else "发放失败"
            else:
                status_msg = "已取消全员发抽"
            confirm_mode = ""
            confirm_target = None
            continue
        elif confirm_mode == "archive":
            if ch in (ord("y"), ord("Y")) and confirm_target:
                pname = confirm_target.get("player_name", "该玩家")
                load(action="archive_player", extra={"playerId": confirm_target["player_id"]})
                status_msg = f"已移除并备份「{pname}」（可在 5:已备份玩家 恢复）" if not err else "移除失败"
            else:
                status_msg = "已取消移除"
            confirm_mode = ""
            confirm_target = None
            continue
        elif confirm_mode == "restore":
            if ch in (ord("y"), ord("Y")) and confirm_target:
                pname = confirm_target.get("player_name", "该玩家")
                load(action="restore_player", extra={"backupId": confirm_target["id"]})
                status_msg = f"已恢复「{pname}」的数据" if not err else "恢复失败"
            else:
                status_msg = "已取消恢复"
            confirm_mode = ""
            confirm_target = None
            continue

        status_msg = ""
        if ch in (ord("q"), ord("Q")):
            break
        elif ch == ord("\t"):
            tab = (tab + 1) % len(TABS)
            scroll = 0
        elif ch in (ord("1"), ord("2"), ord("3"), ord("4"), ord("5")):
            tab = ch - ord("1")
            scroll = 0
        elif ch in (curses.KEY_DOWN, ord("j")):
            if tab == 0 and players_list:
                selected_idx = min(len(players_list) - 1, selected_idx + 1)
            elif tab == 4 and backups_list:
                backup_idx = min(len(backups_list) - 1, backup_idx + 1)
            else:
                scroll += 1
        elif ch in (curses.KEY_UP, ord("k")):
            if tab == 0 and players_list:
                selected_idx = max(0, selected_idx - 1)
            elif tab == 4 and backups_list:
                backup_idx = max(0, backup_idx - 1)
            else:
                scroll = max(0, scroll - 1)
        elif tab == 0 and ch in (ord("+"), ord("="), ord("a")):
            if players_list:
                target = players_list[selected_idx]
                load(action="add_fates", extra={"playerId": target["player_id"], "amount": 10})
                status_msg = f"已为 {target.get('player_name', '该玩家')} +10 抽" if not err else "加抽失败"
            else:
                status_msg = "当前暂无玩家"
        elif tab == 0 and ch == ord("A"):
            if players_list:
                confirm_mode = "add_all"
            else:
                status_msg = "当前暂无玩家"
        elif tab == 0 and ch in (ord("d"), ord("x")):
            if players_list:
                confirm_target = players_list[selected_idx]
                confirm_mode = "archive"
            else:
                status_msg = "当前暂无玩家"
        elif tab == 4 and ch in (ord("u"), ord("U"), 10, 13, curses.KEY_ENTER):
            if backups_list:
                confirm_target = backups_list[backup_idx]
                confirm_mode = "restore"
            else:
                status_msg = "当前暂无备份"
        elif ch == ord("f") and tab == 1:
            filter_idx = (filter_idx + 1) % len(FILTERS)
            scroll = 0
        elif ch == ord("r"):
            load()
            status_msg = "已刷新"
        elif ch == ord("R"):
            confirm_mode = "reset"


def main():
    parser = argparse.ArgumentParser(description="疯狂星期四祈愿 TUI 管理看板")
    parser.add_argument("--db", default=DEFAULT_DB, help="本地 SQLite 路径（默认 local_dev.sqlite3）")
    parser.add_argument("--url", default="", help="后台接口所在站点地址（留空则直连本地 SQLite）")
    parser.add_argument("--key", default=DEFAULT_KEY, help="群主后台密钥 ADMIN_KEY")
    args = parser.parse_args()
    curses.wrapper(run_tui, args)


if __name__ == "__main__":
    main()

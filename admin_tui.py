#!/usr/bin/env python3
"""
疯狂星期四祈愿 · 终端 TUI 管理看板（零第三方依赖，基于 Python 标准库 curses）

用法：
  1. 直连本地 SQLite 数据库（默认）：
     python3 admin_tui.py
  2. 连接本地或已部署服务的后台接口：
     python3 admin_tui.py --url <你的站点地址> --key kfc-admin-2026

快捷键：
  1 / 2 / 3 / 4 或 Tab : 切换视图（玩家总览 / 抽卡记录 / 五星认领 / 祝愿队列）
  ↑ / ↓ 或 j / k       : 上下滚动
  f                    : 在抽卡记录页切换星级筛选（全部 / 仅5★ / 4★及以上）
  r                    : 立即刷新（默认每 2 秒自动刷新）
  R                    : 重置本轮卡池（需按 y 确认）
  q                    : 退出
"""
import argparse
import curses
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

TABS = ["1:玩家总览", "2:抽卡记录", "3:五星认领", "4:祝愿队列"]
FILTERS = [("all", "全部"), ("5", "仅5★"), ("4+", "4★+")]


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


def fetch_local(db_path: str, action: str = "status"):
    if not os.path.exists(db_path):
        return None, f"未找到数据库：{db_path}（请先启动 server_local.py）"
    try:
        conn = sqlite3.connect(db_path, timeout=5)
        conn.row_factory = sqlite3.Row
        with conn:
            if action == "reset":
                target = random.randint(1, 5)
                conn.execute(
                    "UPDATE global_pool SET total_pulls = 0, gold_target_pull = ?, gold_claimed = 0, "
                    "winner_name = NULL, winner_player_id = NULL, verify_code = NULL, claimed_at = NULL WHERE id = 1",
                    (target,),
                )
                conn.execute("DELETE FROM players")
                conn.execute("DELETE FROM c6_claims")
                conn.execute("DELETE FROM support_blessings")
                conn.execute("DELETE FROM pull_history")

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
        }, ""
    except Exception as exc:
        return None, f"读取本地数据库失败：{exc}"


def fetch_remote(url: str, key: str, action: str = "status"):
    endpoint = url.rstrip("/") + "/api/admin"
    payload = json.dumps({"key": key, "action": action}).encode("utf-8")
    req = urllib.request.Request(
        endpoint,
        data=payload,
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=8) as resp:
            return json.loads(resp.read().decode("utf-8")), ""
    except urllib.error.HTTPError as exc:
        return None, f"远程接口错误 HTTP {exc.code}（请检查 --key 是否正确）"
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

    tab = 0
    scroll = 0
    filter_idx = 0
    confirm_reset = False
    status_msg = ""
    last_fetch = 0.0
    data = None
    err = ""

    def load(action="status"):
        nonlocal data, err, last_fetch
        if args.url:
            data, err = fetch_remote(args.url, args.key, action=action)
        else:
            data, err = fetch_local(args.db, action=action)
        last_fetch = time.time()

    load()

    while True:
        now = time.time()
        if now - last_fetch >= 2.0 and not confirm_reset:
            load()

        stdscr.erase()
        h, w = stdscr.getmaxyx()
        source_lbl = f"远程: {args.url}" if args.url else f"本地: {os.path.basename(args.db)}"
        safe_addstr(stdscr, 0, 1, f"✦ 疯狂星期四祈愿 · TUI 管理看板   [{source_lbl}]", curses.color_pair(1) | curses.A_BOLD)
        safe_addstr(stdscr, 1, 0, "─" * max(1, w - 1), curses.color_pair(3))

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
                f"祝愿数: {data.get('donorCount', 0)}"
            )
            safe_addstr(stdscr, 2, 2, summary, curses.color_pair(3))
            safe_addstr(stdscr, 3, 2, f"疯狂星期四状态: {kfc_str}", kfc_attr)

            tx = 2
            for idx, label in enumerate(TABS):
                attr = curses.color_pair(6) | curses.A_BOLD if idx == tab else curses.A_DIM
                safe_addstr(stdscr, 5, tx, f" {label} ", attr)
                tx += disp_width(label) + 4

            if tab == 1:
                safe_addstr(stdscr, 5, tx + 2, f"[筛选: {FILTERS[filter_idx][1]} (按 f 切换)]", curses.color_pair(3))

            safe_addstr(stdscr, 6, 0, "─" * max(1, w - 1), curses.A_DIM)

            body_top = 8
            body_h = max(1, h - body_top - 3)
            rows = []

            if tab == 0:
                hdr = (
                    pad_cell("#", 4) + pad_cell("旅行者", 16) + pad_cell("已抽", 6, "right") +
                    pad_cell("余缘", 6, "right") + pad_cell("5★", 5, "right") + pad_cell("4★", 5, "right") +
                    pad_cell("支援", 6, "right") + pad_cell("祝愿", 6) + pad_cell("疯狂星期四", 12)
                )
                safe_addstr(stdscr, 7, 2, hdr, curses.A_BOLD | curses.color_pair(3))
                for idx, p in enumerate(data.get("players") or [], 1):
                    won = "★ 已中奖" if p.get("won_kfc") else "-"
                    bless = "已送出" if p.get("donated_support") else "-"
                    line = (
                        pad_cell(str(idx), 4) +
                        pad_cell(p.get("player_name", ""), 16) +
                        pad_cell(str(p.get("total_pulls", 0)), 6, "right") +
                        pad_cell(str(p.get("fates", 0)), 6, "right") +
                        pad_cell(str(p.get("star5_cnt", 0)), 5, "right") +
                        pad_cell(str(p.get("star4_cnt", 0)), 5, "right") +
                        pad_cell(str(p.get("nier_claimed", 0)), 6, "right") +
                        pad_cell(bless, 6) +
                        pad_cell(won, 12)
                    )
                    attr = curses.color_pair(4) | curses.A_BOLD if p.get("won_kfc") else 0
                    rows.append((line, attr))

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

            max_scroll = max(0, len(rows) - body_h)
            scroll = max(0, min(scroll, max_scroll))
            if not rows:
                safe_addstr(stdscr, body_top, 2, "暂无记录", curses.A_DIM)
            else:
                for i, (line, attr) in enumerate(rows[scroll : scroll + body_h]):
                    safe_addstr(stdscr, body_top + i, 2, line, attr)

        safe_addstr(stdscr, h - 2, 0, "─" * max(1, w - 1), curses.A_DIM)
        if confirm_reset:
            safe_addstr(
                stdscr, h - 1, 2,
                "⚠ 确认清空所有玩家、记录并重置本轮疯狂星期四？ [y] 确认 / [其他键] 取消",
                curses.color_pair(5) | curses.A_BOLD,
            )
        else:
            footer = "1-4/Tab 切换 | ↑↓/jk 滚动 | f 筛选 | r 刷新 | R 重置本轮 | q 退出"
            if status_msg:
                footer = f"{status_msg}   |   {footer}"
            safe_addstr(stdscr, h - 1, 2, footer, curses.A_DIM)

        stdscr.refresh()

        ch = stdscr.getch()
        if ch == -1:
            continue
        if confirm_reset:
            if ch in (ord("y"), ord("Y")):
                load(action="reset")
                status_msg = "已重置本轮卡池"
                scroll = 0
            else:
                status_msg = "已取消重置"
            confirm_reset = False
            continue

        status_msg = ""
        if ch in (ord("q"), ord("Q")):
            break
        elif ch == ord("\t"):
            tab = (tab + 1) % len(TABS)
            scroll = 0
        elif ch in (ord("1"), ord("2"), ord("3"), ord("4")):
            tab = ch - ord("1")
            scroll = 0
        elif ch in (curses.KEY_DOWN, ord("j")):
            scroll += 1
        elif ch in (curses.KEY_UP, ord("k")):
            scroll = max(0, scroll - 1)
        elif ch == ord("f") and tab == 1:
            filter_idx = (filter_idx + 1) % len(FILTERS)
            scroll = 0
        elif ch == ord("r"):
            load()
            status_msg = "已刷新"
        elif ch == ord("R"):
            confirm_reset = True


def main():
    parser = argparse.ArgumentParser(description="疯狂星期四祈愿 TUI 管理看板")
    parser.add_argument("--db", default=DEFAULT_DB, help="本地 SQLite 路径（默认 local_dev.sqlite3）")
    parser.add_argument("--url", default="", help="后台接口所在站点地址（留空则直连本地 SQLite）")
    parser.add_argument("--key", default=DEFAULT_KEY, help="群主后台密钥 ADMIN_KEY")
    args = parser.parse_args()
    curses.wrapper(run_tui, args)


if __name__ == "__main__":
    main()

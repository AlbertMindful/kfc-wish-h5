import { CHARACTER_5_POOL, formatBeijingTime, jsonResponse } from './_pool.js';

async function ensureAdminTables(env) {
  await env.DB.prepare(
    `CREATE TABLE IF NOT EXISTS player_backups (
       id INTEGER PRIMARY KEY AUTOINCREMENT,
       player_id TEXT NOT NULL,
       player_name TEXT NOT NULL,
       total_pulls INTEGER NOT NULL DEFAULT 0,
       fates INTEGER NOT NULL DEFAULT 0,
       won_kfc INTEGER NOT NULL DEFAULT 0,
       c6_count INTEGER NOT NULL DEFAULT 0,
       snapshot_json TEXT NOT NULL,
       archived_at TEXT NOT NULL
     )`
  ).run();
  await env.DB.prepare(
    `CREATE TABLE IF NOT EXISTS registered_names (
       name TEXT PRIMARY KEY,
       player_id TEXT NOT NULL,
       created_at TEXT NOT NULL
     )`
  ).run();
  try {
    await env.DB.prepare(`ALTER TABLE players ADD COLUMN pending_support_fates INTEGER NOT NULL DEFAULT 0`).run();
  } catch (_) {}
  try {
    await env.DB.prepare(`ALTER TABLE players ADD COLUMN forced_gold_key TEXT`).run();
  } catch (_) {}
}

export async function onRequestPost({ request, env }) {
  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: 'invalid json' }, 400);
  }

  const adminKey = env.ADMIN_KEY || 'kfc-admin-2026';
  if (!body.key || body.key !== adminKey) {
    return jsonResponse({ error: 'unauthorized' }, 401);
  }

  await ensureAdminTables(env);

  const action = body.action || 'status';
  const now = formatBeijingTime();

  if (action === 'reset') {
    const target = 1 + Math.floor(Math.random() * 4);
    await env.DB.prepare(
      `UPDATE global_pool
       SET total_pulls = 0, gold_target_pull = ?, gold_claimed = 0,
           winner_name = NULL, winner_player_id = NULL, verify_code = NULL, claimed_at = NULL
       WHERE id = 1`
    ).bind(target).run();
    await env.DB.prepare(`DELETE FROM players`).run();
    await env.DB.prepare(`DELETE FROM c6_claims`).run();
    await env.DB.prepare(`DELETE FROM support_blessings`).run();
    await env.DB.prepare(`DELETE FROM pull_history`).run();
    await env.DB.prepare(`DELETE FROM registered_names`).run();
  } else if (action === 'add_fates') {
    const pid = String(body.playerId || '').trim();
    const rawAmount = Number(body.amount || 10);
    const amount = Math.max(10, Math.round(rawAmount / 10) * 10);
    if (!pid) {
      return jsonResponse({ error: 'missing playerId' }, 400);
    }
    await env.DB.prepare(
      `UPDATE players SET fates = fates + ?, pending_support_fates = pending_support_fates + ?, updated_at = ? WHERE player_id = ?`
    ).bind(amount, amount, now, pid).run();
  } else if (action === 'set_forced_gold') {
    const pid = String(body.playerId || '').trim();
    const rawKey = String(body.goldKey || '').trim();
    if (!pid) {
      return jsonResponse({ error: 'missing playerId' }, 400);
    }
    let nextKey = null;
    if (rawKey && rawKey !== 'none') {
      if (rawKey === 'gold_kfc' || Object.prototype.hasOwnProperty.call(CHARACTER_5_POOL, rawKey)) {
        nextKey = rawKey;
      } else {
        return jsonResponse({ error: 'invalid goldKey' }, 400);
      }
    }
    await env.DB.prepare(
      `UPDATE players SET forced_gold_key = ?, updated_at = ? WHERE player_id = ?`
    ).bind(nextKey, now, pid).run();
  } else if (action === 'add_fates_all') {
    const rawAmount = Number(body.amount || 10);
    const amount = Math.max(10, Math.round(rawAmount / 10) * 10);
    await env.DB.prepare(
      `UPDATE players SET fates = fates + ?, pending_support_fates = pending_support_fates + ?, updated_at = ?`
    ).bind(amount, amount, now).run();
  } else if (action === 'delete_registered_name') {
    const name = String(body.name || '').trim();
    if (!name) {
      return jsonResponse({ error: 'missing name' }, 400);
    }
    await env.DB.prepare(`DELETE FROM registered_names WHERE name = ?`).bind(name).run();
  } else if (action === 'archive_player') {
    const pid = String(body.playerId || '').trim();
    if (!pid) {
      return jsonResponse({ error: 'missing playerId' }, 400);
    }
    const player = await env.DB.prepare(`SELECT * FROM players WHERE player_id = ?`).bind(pid).first();
    if (!player) {
      return jsonResponse({ error: 'player_not_found' }, 404);
    }
    const c6Rows = await env.DB.prepare(`SELECT * FROM c6_claims WHERE player_id = ?`).bind(pid).all();
    const blessing = await env.DB.prepare(`SELECT * FROM support_blessings WHERE player_id = ?`).bind(pid).first();
    const histRows = await env.DB.prepare(
      `SELECT player_id, player_name, rarity, item_id, item_name, created_at FROM pull_history WHERE player_id = ? ORDER BY id ASC`
    ).bind(pid).all();
    const poolRow = await env.DB.prepare(`SELECT * FROM global_pool WHERE id = 1`).first();

    let goldWin = null;
    if (poolRow && poolRow.gold_claimed === 1 && poolRow.winner_player_id === pid) {
      goldWin = {
        winner_name: poolRow.winner_name,
        winner_player_id: poolRow.winner_player_id,
        verify_code: poolRow.verify_code,
        claimed_at: poolRow.claimed_at
      };
    }

    const c6List = c6Rows.results || [];
    const histList = histRows.results || [];
    const snapshot = {
      player,
      c6Claims: c6List,
      blessing: blessing || null,
      history: histList,
      goldWin
    };

    await env.DB.prepare(
      `INSERT INTO player_backups (player_id, player_name, total_pulls, fates, won_kfc, c6_count, snapshot_json, archived_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(
      pid,
      player.player_name || '未知玩家',
      player.total_pulls || 0,
      player.fates || 0,
      goldWin ? 1 : 0,
      c6List.length,
      JSON.stringify(snapshot),
      now
    ).run();

    await env.DB.prepare(`DELETE FROM pull_history WHERE player_id = ?`).bind(pid).run();
    await env.DB.prepare(`DELETE FROM c6_claims WHERE player_id = ?`).bind(pid).run();
    await env.DB.prepare(`DELETE FROM support_blessings WHERE player_id = ?`).bind(pid).run();
    await env.DB.prepare(`DELETE FROM players WHERE player_id = ?`).bind(pid).run();

    if (goldWin) {
      await env.DB.prepare(
        `UPDATE global_pool
         SET total_pulls = MAX(0, total_pulls - ?),
             gold_claimed = 0, winner_name = NULL, winner_player_id = NULL, verify_code = NULL, claimed_at = NULL
         WHERE id = 1`
      ).bind(player.total_pulls || 0).run();
    } else if ((player.total_pulls || 0) > 0) {
      await env.DB.prepare(
        `UPDATE global_pool SET total_pulls = MAX(0, total_pulls - ?) WHERE id = 1`
      ).bind(player.total_pulls || 0).run();
    }
  } else if (action === 'restore_player') {
    const backupId = parseInt(body.backupId, 10);
    if (!backupId) {
      return jsonResponse({ error: 'missing backupId' }, 400);
    }
    const row = await env.DB.prepare(`SELECT * FROM player_backups WHERE id = ?`).bind(backupId).first();
    if (!row) {
      return jsonResponse({ error: 'backup_not_found' }, 404);
    }
    let snapshot;
    try {
      snapshot = JSON.parse(row.snapshot_json);
    } catch {
      return jsonResponse({ error: 'corrupt_backup' }, 500);
    }

    const p = snapshot.player;
    if (!p || !p.player_id) {
      return jsonResponse({ error: 'corrupt_backup' }, 500);
    }

    const existing = await env.DB.prepare(`SELECT total_pulls FROM players WHERE player_id = ?`).bind(p.player_id).first();
    const prevPulls = existing ? (existing.total_pulls || 0) : 0;

    await env.DB.prepare(
      `INSERT OR REPLACE INTO players
       (player_id, player_name, fates, total_pulls, nier_claimed, nier_declined, donated_support, pending_support_fates, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(
      p.player_id,
      p.player_name,
      p.fates ?? 10,
      p.total_pulls ?? 0,
      p.nier_claimed ?? 0,
      p.nier_declined ?? 0,
      p.donated_support ?? 0,
      p.pending_support_fates ?? 0,
      p.updated_at || now
    ).run();

    for (const c of (snapshot.c6Claims || [])) {
      await env.DB.prepare(
        `INSERT OR IGNORE INTO c6_claims (char_key, player_id, player_name, claimed_at) VALUES (?, ?, ?, ?)`
      ).bind(c.char_key, c.player_id, c.player_name, c.claimed_at || now).run();
    }

    if (snapshot.blessing) {
      const b = snapshot.blessing;
      await env.DB.prepare(
        `INSERT OR REPLACE INTO support_blessings (player_id, player_name, message, created_at) VALUES (?, ?, ?, ?)`
      ).bind(b.player_id, b.player_name, b.message, b.created_at || now).run();
    }

    await env.DB.prepare(`DELETE FROM pull_history WHERE player_id = ?`).bind(p.player_id).run();
    for (const h of (snapshot.history || [])) {
      await env.DB.prepare(
        `INSERT INTO pull_history (player_id, player_name, rarity, item_id, item_name, created_at) VALUES (?, ?, ?, ?, ?, ?)`
      ).bind(h.player_id, h.player_name, h.rarity, h.item_id, h.item_name, h.created_at || now).run();
    }

    const pullsDelta = (p.total_pulls || 0) - prevPulls;
    if (pullsDelta !== 0) {
      await env.DB.prepare(
        `UPDATE global_pool SET total_pulls = MAX(0, total_pulls + ?) WHERE id = 1`
      ).bind(pullsDelta).run();
    }

    if (snapshot.goldWin) {
      const gw = snapshot.goldWin;
      await env.DB.prepare(
        `UPDATE global_pool
         SET gold_claimed = 1, winner_name = ?, winner_player_id = ?, verify_code = ?, claimed_at = ?
         WHERE id = 1 AND gold_claimed = 0`
      ).bind(gw.winner_name, gw.winner_player_id, gw.verify_code, gw.claimed_at || now).run();
    }

    await env.DB.prepare(`DELETE FROM player_backups WHERE id = ?`).bind(backupId).run();
  }

  const pool = await env.DB.prepare(`SELECT * FROM global_pool WHERE id = 1`).first();
  const playerCount = await env.DB.prepare(`SELECT COUNT(*) AS cnt FROM players`).first();
  const donorCount = await env.DB.prepare(`SELECT COUNT(*) AS cnt FROM support_blessings`).first();
  const c6Count = await env.DB.prepare(`SELECT COUNT(*) AS cnt FROM c6_claims`).first();
  const playersRows = await env.DB.prepare(
    `SELECT p.player_id, p.player_name, p.fates, p.total_pulls, p.nier_claimed,
            p.nier_declined, p.donated_support, p.pending_support_fates, p.forced_gold_key, p.updated_at,
            COALESCE(SUM(CASE WHEN h.rarity = 5 THEN 1 ELSE 0 END), 0) AS star5_cnt,
            COALESCE(SUM(CASE WHEN h.rarity = 4 THEN 1 ELSE 0 END), 0) AS star4_cnt,
            COALESCE(MAX(CASE WHEN h.item_id = 'gold_kfc' THEN 1 ELSE 0 END), 0) AS won_kfc
     FROM players p
     LEFT JOIN pull_history h ON p.player_id = h.player_id
     GROUP BY p.player_id
     ORDER BY p.rowid ASC`
  ).all();
  const c6Rows = await env.DB.prepare(
    `SELECT char_key, player_name, claimed_at FROM c6_claims ORDER BY claimed_at DESC`
  ).all();
  const blessingRows = await env.DB.prepare(
    `SELECT player_name, message, created_at FROM support_blessings ORDER BY created_at DESC`
  ).all();
  const historyRows = await env.DB.prepare(
    `SELECT id, player_name, rarity, item_id, item_name, created_at FROM pull_history ORDER BY id DESC LIMIT 200`
  ).all();
  const backupRows = await env.DB.prepare(
    `SELECT id, player_id, player_name, total_pulls, fates, won_kfc, c6_count, archived_at
     FROM player_backups ORDER BY id DESC LIMIT 100`
  ).all();
  const regNameRows = await env.DB.prepare(
    `SELECT name, player_id, created_at FROM registered_names ORDER BY created_at DESC`
  ).all();

  return jsonResponse({
    pool,
    playerCount: playerCount ? playerCount.cnt : 0,
    donorCount: donorCount ? donorCount.cnt : 0,
    c6Count: c6Count ? c6Count.cnt : 0,
    players: playersRows.results || [],
    c6Claims: c6Rows.results || [],
    blessings: blessingRows.results || [],
    history: historyRows.results || [],
    backups: backupRows.results || [],
    registeredNames: regNameRows.results || [],
    goldOptions: [
      { key: 'gold_kfc', name: '¥50 疯狂星期四（真金）' },
      ...Object.entries(CHARACTER_5_POOL).map(([k, v]) => ({ key: k, name: v.shortName || v.name }))
    ]
  });
}

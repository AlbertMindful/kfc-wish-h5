import { jsonResponse } from './_pool.js';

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

  const action = body.action || 'status';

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
  } else if (action === 'add_fates') {
    const pid = String(body.playerId || '').trim();
    const rawAmount = Number(body.amount || 10);
    const amount = Math.max(10, Math.round(rawAmount / 10) * 10);
    if (!pid) {
      return jsonResponse({ error: 'missing playerId' }, 400);
    }
    await env.DB.prepare(
      `UPDATE players SET fates = fates + ?, updated_at = datetime('now', '+8 hours') WHERE player_id = ?`
    ).bind(amount, pid).run();
  } else if (action === 'add_fates_all') {
    const rawAmount = Number(body.amount || 10);
    const amount = Math.max(10, Math.round(rawAmount / 10) * 10);
    await env.DB.prepare(
      `UPDATE players SET fates = fates + ?, updated_at = datetime('now', '+8 hours')`
    ).bind(amount).run();
  }

  const pool = await env.DB.prepare(`SELECT * FROM global_pool WHERE id = 1`).first();
  const playerCount = await env.DB.prepare(`SELECT COUNT(*) AS cnt FROM players`).first();
  const donorCount = await env.DB.prepare(`SELECT COUNT(*) AS cnt FROM support_blessings`).first();
  const c6Count = await env.DB.prepare(`SELECT COUNT(*) AS cnt FROM c6_claims`).first();
  const playersRows = await env.DB.prepare(
    `SELECT p.player_id, p.player_name, p.fates, p.total_pulls, p.nier_claimed,
            p.nier_declined, p.donated_support, p.updated_at,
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

  return jsonResponse({
    pool,
    playerCount: playerCount ? playerCount.cnt : 0,
    donorCount: donorCount ? donorCount.cnt : 0,
    c6Count: c6Count ? c6Count.cnt : 0,
    players: playersRows.results || [],
    c6Claims: c6Rows.results || [],
    blessings: blessingRows.results || [],
    history: historyRows.results || []
  });
}

import { MAX_BUDGET_PULLS, buildFiveHelpers, formatBeijingTime, jsonResponse } from './_pool.js';

export async function onRequestPost({ request, env }) {
  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: 'invalid json' }, 400);
  }

  const playerId = String(body.playerId || '').trim().slice(0, 64);
  const playerName = String(body.playerName || '旅行者').trim().slice(0, 16) || '旅行者';
  const action = body.action;
  if (!playerId) {
    return jsonResponse({ error: 'missing playerId' }, 400);
  }

  const now = formatBeijingTime();
  let granted = 0;

  if (action === 'accept') {
    const p = await env.DB.prepare(
      `SELECT fates, total_pulls, nier_declined FROM players WHERE player_id = ?`
    ).bind(playerId).first();

    if (p && !p.nier_declined) {
      const remaining = Math.max(0, MAX_BUDGET_PULLS - (p.total_pulls + p.fates));
      granted = Math.min(10, remaining);
      if (granted > 0) {
        await env.DB.prepare(
          `UPDATE players
           SET fates = fates + ?, nier_claimed = nier_claimed + 1, updated_at = ?
           WHERE player_id = ? AND nier_declined = 0 AND (total_pulls + fates + ?) <= ?`
        ).bind(granted, now, playerId, granted, MAX_BUDGET_PULLS).run();
      }
    }
  } else if (action === 'decline') {
    await env.DB.prepare(
      `UPDATE players SET nier_declined = 1, updated_at = ? WHERE player_id = ?`
    ).bind(now, playerId).run();
  } else if (action === 'ack_support') {
    try {
      await env.DB.prepare(
        `UPDATE players SET pending_support_fates = 0, updated_at = ? WHERE player_id = ?`
      ).bind(now, playerId).run();
    } catch (_) {}
  } else if (action === 'donate') {
    const p0 = await env.DB.prepare(
      `SELECT donated_support FROM players WHERE player_id = ?`
    ).bind(playerId).first();
    if (!p0 || !p0.donated_support) {
      const rawMsg = String(body.message || '').trim().slice(0, 48);
      const message = rawMsg || '祝你下一发十连直接出疯狂星期四，冲就完了！';
      await env.DB.prepare(
        `INSERT OR IGNORE INTO support_blessings (player_id, player_name, message, created_at)
         VALUES (?, ?, ?, ?)`
      ).bind(playerId, playerName, message, now).run();
      await env.DB.prepare(
        `UPDATE players SET donated_support = 1, player_name = ?, updated_at = ? WHERE player_id = ?`
      ).bind(playerName, now, playerId).run();
    }
  } else {
    return jsonResponse({ error: 'invalid action' }, 400);
  }

  let player;
  try {
    player = await env.DB.prepare(
      `SELECT fates, total_pulls, nier_claimed, nier_declined, donated_support, pending_support_fates FROM players WHERE player_id = ?`
    ).bind(playerId).first();
  } catch (_) {
    player = await env.DB.prepare(
      `SELECT fates, total_pulls, nier_claimed, nier_declined, donated_support FROM players WHERE player_id = ?`
    ).bind(playerId).first();
  }

  const helperRows = await env.DB.prepare(
    `SELECT player_name AS name, message FROM support_blessings WHERE player_id != ? ORDER BY created_at ASC`
  ).bind(playerId).all();

  const helpers = buildFiveHelpers(helperRows.results, playerId);

  const donorCountRow = await env.DB.prepare(`SELECT COUNT(*) AS cnt FROM support_blessings`).first();

  return jsonResponse({
    ok: true,
    granted,
    fates: player ? player.fates : 0,
    totalPulls: player ? player.total_pulls : 0,
    maxBudget: MAX_BUDGET_PULLS,
    nierClaimed: player ? player.nier_claimed : 0,
    nierDeclined: player ? Boolean(player.nier_declined) : false,
    donatedSupport: player ? Boolean(player.donated_support) : false,
    pendingSupportFates: player ? (player.pending_support_fates || 0) : 0,
    helpers,
    donorCount: donorCountRow ? donorCountRow.cnt : 0
  });
}

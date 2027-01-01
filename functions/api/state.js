import {
  MAX_BUDGET_PULLS,
  buildFiveHelpers,
  buildInventory,
  formatBeijingTime,
  getCachedBlessings,
  jsonResponse
} from './_pool.js';

let schemaChecked = false;
async function ensureSchemaExtras(env) {
  if (schemaChecked) return;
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
    await env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_history_player ON pull_history(player_id, id DESC)`).run();
  } catch (_) {}
  try {
    await env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_history_player_item ON pull_history(player_id, item_id)`).run();
  } catch (_) {}
  schemaChecked = true;
}

export async function onRequestGet({ request, env }) {
  await ensureSchemaExtras(env);

  const url = new URL(request.url);
  let playerId = (url.searchParams.get('playerId') || '').trim().slice(0, 64);
  const rawName = (url.searchParams.get('playerName') || '').trim().slice(0, 16);
  const validName = rawName && rawName !== '旅行者' ? rawName : '';
  const lite = url.searchParams.get('lite') === '1';
  const defaultFates = parseInt(env.DEFAULT_FATES || '10', 10) || 10;

  if (!playerId) {
    return jsonResponse({ error: 'missing playerId' }, 400);
  }

  const now = formatBeijingTime();
  let reclaimed = false;

  let player = await env.DB.prepare(
    `SELECT player_id, player_name, fates, total_pulls, nier_claimed, nier_declined, donated_support, pending_support_fates FROM players WHERE player_id = ?`
  ).bind(playerId).first();

  if (!lite && validName && (!player || player.player_name !== validName)) {
    const owner = await env.DB.prepare(
      `SELECT player_id FROM registered_names WHERE name = ?`
    ).bind(validName).first();

    if (owner && owner.player_id !== playerId) {
      if (!player || (player.total_pulls || 0) === 0) {
        playerId = owner.player_id;
        reclaimed = true;
        player = await env.DB.prepare(
          `SELECT player_id, player_name, fates, total_pulls, nier_claimed, nier_declined, donated_support, pending_support_fates FROM players WHERE player_id = ?`
        ).bind(playerId).first();
      } else {
        return jsonResponse({ error: 'name_taken', message: `名称「${validName}」已被其他旅行者使用` }, 409);
      }
    }

    if (!reclaimed) {
      await env.DB.batch([
        env.DB.prepare(
          `INSERT OR IGNORE INTO registered_names (name, player_id, created_at) VALUES (?, ?, ?)`
        ).bind(validName, playerId, now),
        env.DB.prepare(
          `INSERT OR IGNORE INTO players (player_id, player_name, fates, total_pulls, nier_claimed, nier_declined, donated_support, pending_support_fates, updated_at)
           VALUES (?, ?, ?, 0, 0, 0, 0, 0, ?)`
        ).bind(playerId, validName, defaultFates, now),
        env.DB.prepare(
          `UPDATE players SET player_name = ?, updated_at = ? WHERE player_id = ?`
        ).bind(validName, now, playerId)
      ]);
      player = await env.DB.prepare(
        `SELECT player_id, player_name, fates, total_pulls, nier_claimed, nier_declined, donated_support, pending_support_fates FROM players WHERE player_id = ?`
      ).bind(playerId).first();
    }
  }

  if (!player) {
    player = {
      player_id: playerId,
      player_name: '',
      fates: defaultFates,
      total_pulls: 0,
      nier_claimed: 0,
      nier_declined: 0,
      donated_support: 0,
      pending_support_fates: 0
    };
  }

  const deliveredPendingSupport = player.pending_support_fates || 0;
  if (deliveredPendingSupport > 0 && player.player_id) {
    try {
      await env.DB.prepare(
        `UPDATE players SET pending_support_fates = 0, updated_at = ? WHERE player_id = ?`
      ).bind(now, player.player_id).run();
    } catch (_) {}
  }

  if (lite) {
    return jsonResponse({
      lite: true,
      playerId: player.player_id,
      playerName: player.player_name,
      fates: player.fates,
      totalPulls: player.total_pulls,
      maxBudget: MAX_BUDGET_PULLS,
      nierClaimed: player.nier_claimed || 0,
      nierDeclined: Boolean(player.nier_declined),
      donatedSupport: Boolean(player.donated_support),
      pendingSupportFates: deliveredPendingSupport
    });
  }

  const [blessingList, batchRes] = await Promise.all([
    getCachedBlessings(env),
    env.DB.batch([
      env.DB.prepare(
        `SELECT rarity, item_name AS name, player_name AS player, created_at AS time
         FROM pull_history WHERE player_id = ? ORDER BY id DESC LIMIT 100`
      ).bind(playerId),
      env.DB.prepare(
        `SELECT item_id, COUNT(*) AS cnt, MIN(created_at) AS first_time
         FROM pull_history WHERE player_id = ? GROUP BY item_id`
      ).bind(playerId)
    ])
  ]);

  const historyRows = batchRes[0];
  const invRows = batchRes[1];
  const helpers = buildFiveHelpers(
    blessingList.filter((r) => r.player_id !== playerId),
    playerId
  );

  const invList = invRows.results || [];
  const wonKfc = invList.some((r) => r.item_id === 'gold_ny2027');

  return jsonResponse({
    reclaimed,
    playerId: player.player_id,
    playerName: player.player_name,
    fates: player.fates,
    totalPulls: player.total_pulls,
    maxBudget: MAX_BUDGET_PULLS,
    nierClaimed: player.nier_claimed || 0,
    nierDeclined: Boolean(player.nier_declined),
    donatedSupport: Boolean(player.donated_support),
    pendingSupportFates: deliveredPendingSupport,
    wonKfc,
    helpers,
    donorCount: blessingList.length,
    history: historyRows.results || [],
    inventory: buildInventory(invList)
  });
}

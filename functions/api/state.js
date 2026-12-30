import { MAX_BUDGET_PULLS, buildFiveHelpers, buildInventory, formatBeijingTime, jsonResponse } from './_pool.js';

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const playerId = (url.searchParams.get('playerId') || '').trim().slice(0, 64);
  const rawName = (url.searchParams.get('playerName') || '').trim().slice(0, 16);
  const validName = rawName && rawName !== '旅行者' ? rawName : '';
  const defaultFates = parseInt(env.DEFAULT_FATES || '10', 10) || 10;

  if (!playerId) {
    return jsonResponse({ error: 'missing playerId' }, 400);
  }

  const now = formatBeijingTime();
  if (validName) {
    await env.DB.prepare(
      `INSERT OR IGNORE INTO players (player_id, player_name, fates, total_pulls, nier_claimed, nier_declined, donated_support, updated_at)
       VALUES (?, ?, ?, 0, 0, 0, 0, ?)`
    ).bind(playerId, validName, defaultFates, now).run();

    await env.DB.prepare(
      `UPDATE players SET player_name = ?, updated_at = ? WHERE player_id = ?`
    ).bind(validName, now, playerId).run();
  }

  let player = await env.DB.prepare(
    `SELECT player_id, player_name, fates, total_pulls, nier_claimed, nier_declined, donated_support FROM players WHERE player_id = ?`
  ).bind(playerId).first();

  if (!player) {
    player = {
      player_id: playerId,
      player_name: '',
      fates: defaultFates,
      total_pulls: 0,
      nier_claimed: 0,
      nier_declined: 0,
      donated_support: 0
    };
  }

  const kfcHit = await env.DB.prepare(
    `SELECT 1 AS hit FROM pull_history WHERE player_id = ? AND item_id = 'gold_kfc' LIMIT 1`
  ).bind(playerId).first();

  const helperRows = await env.DB.prepare(
    `SELECT player_name AS name, message FROM support_blessings WHERE player_id != ? ORDER BY created_at ASC`
  ).bind(playerId).all();

  const helpers = buildFiveHelpers(helperRows.results, playerId);

  const donorCountRow = await env.DB.prepare(`SELECT COUNT(*) AS cnt FROM support_blessings`).first();

  const historyRows = await env.DB.prepare(
    `SELECT rarity, item_name AS name, player_name AS player, created_at AS time
     FROM pull_history WHERE player_id = ? ORDER BY id DESC LIMIT 100`
  ).bind(playerId).all();

  const invRows = await env.DB.prepare(
    `SELECT item_id, COUNT(*) AS cnt, MIN(created_at) AS first_time
     FROM pull_history WHERE player_id = ? GROUP BY item_id`
  ).bind(playerId).all();

  return jsonResponse({
    playerId: player.player_id,
    playerName: player.player_name,
    fates: player.fates,
    totalPulls: player.total_pulls,
    maxBudget: MAX_BUDGET_PULLS,
    nierClaimed: player.nier_claimed || 0,
    nierDeclined: Boolean(player.nier_declined),
    donatedSupport: Boolean(player.donated_support),
    wonKfc: Boolean(kfcHit),
    helpers,
    donorCount: donorCountRow ? donorCountRow.cnt : 0,
    history: historyRows.results || [],
    inventory: buildInventory(invRows.results)
  });
}

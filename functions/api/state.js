import { MAX_BUDGET_PULLS, buildFiveHelpers, buildInventory, formatBeijingTime, jsonResponse } from './_pool.js';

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
  schemaChecked = true;
}

export async function onRequestGet({ request, env }) {
  await ensureSchemaExtras(env);

  const url = new URL(request.url);
  const playerId = (url.searchParams.get('playerId') || '').trim().slice(0, 64);
  const rawName = (url.searchParams.get('playerName') || '').trim().slice(0, 16);
  const validName = rawName && rawName !== '旅行者' ? rawName : '';
  const lite = url.searchParams.get('lite') === '1';
  const defaultFates = parseInt(env.DEFAULT_FATES || '10', 10) || 10;

  if (!playerId) {
    return jsonResponse({ error: 'missing playerId' }, 400);
  }

  const now = formatBeijingTime();
  if (!lite && validName) {
    // 名称全局唯一：一旦被某 player_id 注册，即使对方改名也保留，除非管理员在后台删除
    const owner = await env.DB.prepare(
      `SELECT player_id FROM registered_names WHERE name = ?`
    ).bind(validName).first();

    if (owner && owner.player_id !== playerId) {
      return jsonResponse({ error: 'name_taken', message: `名称「${validName}」已被其他玩家注册使用` }, 409);
    }

    await env.DB.prepare(
      `INSERT OR IGNORE INTO registered_names (name, player_id, created_at) VALUES (?, ?, ?)`
    ).bind(validName, playerId, now).run();

    await env.DB.prepare(
      `INSERT OR IGNORE INTO players (player_id, player_name, fates, total_pulls, nier_claimed, nier_declined, donated_support, pending_support_fates, updated_at)
       VALUES (?, ?, ?, 0, 0, 0, 0, 0, ?)`
    ).bind(playerId, validName, defaultFates, now).run();

    await env.DB.prepare(
      `UPDATE players SET player_name = ?, updated_at = ? WHERE player_id = ?`
    ).bind(validName, now, playerId).run();
  }

  let player = await env.DB.prepare(
    `SELECT player_id, player_name, fates, total_pulls, nier_claimed, nier_declined, donated_support, pending_support_fates FROM players WHERE player_id = ?`
  ).bind(playerId).first();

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

  // 严格一次性消费：首次拉取到管理员新赠送的抽数时立刻在服务端清零
  const deliveredPendingSupport = player.pending_support_fates || 0;
  if (deliveredPendingSupport > 0 && player.player_id) {
    try {
      await env.DB.prepare(
        `UPDATE players SET pending_support_fates = 0, updated_at = ? WHERE player_id = ?`
      ).bind(now, player.player_id).run();
    } catch (_) {}
  }

  // 轻量轮询模式：只读 1 行 players，不扫描 pull_history 与 support_blessings，大幅节省 D1 读行数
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

  const allBlessings = await env.DB.prepare(
    `SELECT player_id, player_name AS name, message FROM support_blessings ORDER BY created_at ASC`
  ).all();
  const blessingList = allBlessings.results || [];
  const helpers = buildFiveHelpers(
    blessingList.filter((r) => r.player_id !== playerId),
    playerId
  );

  const historyRows = await env.DB.prepare(
    `SELECT rarity, item_name AS name, player_name AS player, created_at AS time
     FROM pull_history WHERE player_id = ? ORDER BY id DESC LIMIT 100`
  ).bind(playerId).all();

  const invRows = await env.DB.prepare(
    `SELECT item_id, COUNT(*) AS cnt, MIN(created_at) AS first_time
     FROM pull_history WHERE player_id = ? GROUP BY item_id`
  ).bind(playerId).all();

  const invList = invRows.results || [];
  const wonKfc = invList.some((r) => r.item_id === 'gold_kfc');

  return jsonResponse({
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

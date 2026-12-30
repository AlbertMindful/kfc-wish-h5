import {
  MAX_BUDGET_PULLS,
  buildFiveHelpers,
  buildInventory,
  GOLD_ITEM,
  CHARACTER_5_POOL,
  GENERAL_5_KEYS,
  PURPLE_POOL,
  BLUE_POOL,
  getExclusiveKeyForPlayer,
  formatBeijingTime,
  genVerifyCode,
  jsonResponse
} from './_pool.js';

function shuffleInPlace(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

async function claimUniqueC6ForPlayer(env, playerId, playerName, now, hasAnyC6) {
  const exclusiveKey = getExclusiveKeyForPlayer(playerName);

  // 1. 专属角色优先（仅限酋长 -> 雷电将军、likailove -> 达达利亚）
  if (exclusiveKey) {
    const exClaim = await env.DB.prepare(
      `SELECT player_id FROM c6_claims WHERE char_key = ?`
    ).bind(exclusiveKey).first();
    if (!exClaim) {
      const ins = await env.DB.prepare(
        `INSERT OR IGNORE INTO c6_claims (char_key, player_id, player_name, claimed_at)
         VALUES (?, ?, ?, ?)`
      ).bind(exclusiveKey, playerId, playerName, now).run();
      if (ins.meta && ins.meta.changes === 1) {
        return CHARACTER_5_POOL[exclusiveKey];
      }
    }
  }

  // 2. 从 16 位人气通用池中原子认领一位未被任何人抽走的角色（绝不包含雷电将军/达达利亚）
  const claimedRows = await env.DB.prepare(`SELECT char_key FROM c6_claims`).all();
  const claimedSet = new Set((claimedRows.results || []).map((r) => r.char_key));
  const available = GENERAL_5_KEYS.filter((k) => !claimedSet.has(k));
  shuffleInPlace(available);

  for (const key of available) {
    const ins = await env.DB.prepare(
      `INSERT OR IGNORE INTO c6_claims (char_key, player_id, player_name, claimed_at)
       VALUES (?, ?, ?, ?)`
    ).bind(key, playerId, playerName, now).run();
    if (ins.meta && ins.meta.changes === 1) {
      return CHARACTER_5_POOL[key];
    }
  }

  // 最后兜底：当 16 位通用五星全被抽完后，允许重复抽取（仍不包含两位专属角色）
  const ownedRows = await env.DB.prepare(
    `SELECT DISTINCT item_id FROM pull_history WHERE player_id = ?`
  ).bind(playerId).all();
  const ownedSet = new Set((ownedRows.results || []).map((r) => r.item_id));
  const unownedGeneral = GENERAL_5_KEYS.filter((k) => !ownedSet.has(CHARACTER_5_POOL[k].id));
  const fallbackPool = unownedGeneral.length > 0 ? unownedGeneral : GENERAL_5_KEYS;
  const pickKey = fallbackPool[Math.floor(Math.random() * fallbackPool.length)];
  return CHARACTER_5_POOL[pickKey];
}

export async function onRequestPost({ request, env }) {
  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: 'invalid json' }, 400);
  }

  const playerId = String(body.playerId || '').trim().slice(0, 64);
  const playerName = String(body.playerName || '').trim().slice(0, 16);
  const count = body.count === 10 ? 10 : 1;
  const defaultFates = parseInt(env.DEFAULT_FATES || '10', 10) || 10;

  if (!playerId) {
    return jsonResponse({ error: 'missing playerId' }, 400);
  }
  if (!playerName || playerName === '旅行者') {
    return jsonResponse({ error: 'invalid_nickname', message: '“旅行者”为无效名称，请先设置你的真实昵称' }, 400);
  }

  const now = formatBeijingTime();
  await env.DB.prepare(
    `INSERT OR IGNORE INTO players (player_id, player_name, fates, total_pulls, nier_claimed, nier_declined, donated_support, updated_at)
     VALUES (?, ?, ?, 0, 0, 0, 0, ?)`
  ).bind(playerId, playerName, defaultFates, now).run();

  // Atomically deduct fates so concurrent clicks cannot overspend
  const deduct = await env.DB.prepare(
    `UPDATE players
     SET fates = fates - ?, total_pulls = total_pulls + ?, player_name = ?, updated_at = ?
     WHERE player_id = ? AND fates >= ?`
  ).bind(count, count, playerName, now, playerId, count).run();

  if (!deduct.meta || deduct.meta.changes === 0) {
    const p = await env.DB.prepare(`SELECT fates FROM players WHERE player_id = ?`).bind(playerId).first();
    return jsonResponse({ error: 'insufficient_fates', fates: p ? p.fates : 0 }, 400);
  }

  try {
    await env.DB.prepare(`ALTER TABLE players ADD COLUMN forced_gold_key TEXT`).run();
  } catch (_) {}
  const afterDeduct = await env.DB.prepare(
    `SELECT fates, total_pulls, forced_gold_key FROM players WHERE player_id = ?`
  ).bind(playerId).first();
  const forcedGoldKey = afterDeduct && afterDeduct.forced_gold_key ? String(afterDeduct.forced_gold_key).trim() : '';
  const tenPullNum = Math.ceil((afterDeduct ? afterDeduct.total_pulls : count) / 10);

  // Phase 1: 4-player fair 25% Crazy Thursday lottery (4th player 100% if first 3 missed)
  let kfcGoldIndex = -1;
  let kfcVerifyCode = null;
  let forcedSingleChar = null;
  let targetC6Char = null;

  await env.DB.prepare(`UPDATE global_pool SET total_pulls = total_pulls + ? WHERE id = 1`).bind(count).run();

  // 后台指定出金优先执行并原子清空
  if (forcedGoldKey === 'gold_kfc') {
    const clearRes = await env.DB.prepare(
      `UPDATE players SET forced_gold_key = NULL WHERE player_id = ? AND forced_gold_key = ?`
    ).bind(playerId, forcedGoldKey).run();
    if (clearRes.meta && clearRes.meta.changes === 1) {
      const code = genVerifyCode();
      const claim = await env.DB.prepare(
        `UPDATE global_pool
         SET gold_claimed = 1, winner_name = ?, winner_player_id = ?, verify_code = ?, claimed_at = ?
         WHERE id = 1 AND gold_claimed = 0`
      ).bind(playerName, playerId, code, now).run();
      if (claim.meta && claim.meta.changes === 1) {
        kfcGoldIndex = Math.floor(Math.random() * count);
        kfcVerifyCode = code;
      }
    }
  } else if (forcedGoldKey && Object.prototype.hasOwnProperty.call(CHARACTER_5_POOL, forcedGoldKey)) {
    const clearRes = await env.DB.prepare(
      `UPDATE players SET forced_gold_key = NULL WHERE player_id = ? AND forced_gold_key = ?`
    ).bind(playerId, forcedGoldKey).run();
    if (clearRes.meta && clearRes.meta.changes === 1) {
      const pickedChar = CHARACTER_5_POOL[forcedGoldKey];
      await env.DB.prepare(
        `INSERT OR IGNORE INTO c6_claims (char_key, player_id, player_name, claimed_at)
         VALUES (?, ?, ?, ?)`
      ).bind(forcedGoldKey, playerId, playerName, now).run();
      if (count === 10) {
        targetC6Char = pickedChar;
      } else {
        forcedSingleChar = pickedChar;
      }
    }
  }
  const pool = await env.DB.prepare(
    `SELECT total_pulls, gold_target_pull, gold_claimed FROM global_pool WHERE id = 1`
  ).first();

  if (kfcGoldIndex === -1 && !targetC6Char && !forcedSingleChar && pool && pool.gold_claimed === 0) {
    let winnerSlot = pool.gold_target_pull;
    if (winnerSlot < 1 || winnerSlot > 4) {
      winnerSlot = 1 + Math.floor(Math.random() * 4);
      await env.DB.prepare(`UPDATE global_pool SET gold_target_pull = ? WHERE id = 1`).bind(winnerSlot).run();
    }
    const rankRow = await env.DB.prepare(
      `SELECT COUNT(*) AS rk FROM players WHERE total_pulls > 0 AND rowid <= (SELECT rowid FROM players WHERE player_id = ?)`
    ).bind(playerId).first();
    const playerRank = rankRow ? rankRow.rk : 1;
    const isChosenPlayer = playerRank === winnerSlot || playerRank >= 4;

    if (isChosenPlayer) {
      let dropProb;
      if (count === 10) {
        dropProb = tenPullNum >= 4 ? 1.0 : 1.0 / (5 - tenPullNum);
      } else {
        const remPulls = Math.max(1, 41 - (afterDeduct ? afterDeduct.total_pulls : count));
        dropProb = 1.0 / remPulls;
      }
      if (Math.random() < dropProb) {
        const code = genVerifyCode();
        const claim = await env.DB.prepare(
          `UPDATE global_pool
           SET gold_claimed = 1, winner_name = ?, winner_player_id = ?, verify_code = ?, claimed_at = ?
           WHERE id = 1 AND gold_claimed = 0`
        ).bind(playerName, playerId, code, now).run();
        if (claim.meta && claim.meta.changes === 1) {
          kfcGoldIndex = Math.floor(Math.random() * count);
          kfcVerifyCode = code;
        }
      }
    }
  }

  // Phase 2: determine if this 10-pull (without Crazy Thursday) triggers a unique 7-gold C6
  // Rule:
  // - 1st 10-pull (tenPullNum === 1): FIXED no gold (unless Crazy Thursday dropped above)
  // - 2nd..9th 10-pulls: either no gold OR 7-gold C6; everyone is guaranteed at least 1 unique C6 by 3rd 10-pull
  if (!targetC6Char && count === 10 && kfcGoldIndex === -1 && tenPullNum >= 2) {
    const ownC6 = await env.DB.prepare(
      `SELECT COUNT(*) AS cnt FROM c6_claims WHERE player_id = ?`
    ).bind(playerId).first();
    const hasAnyC6 = Boolean(ownC6 && ownC6.cnt > 0);

    let shouldTriggerC6 = false;
    if (!hasAnyC6) {
      // 40 抽保底（第 4 次十连必出）；第 2/3 次十连概率小幅提高
      if (tenPullNum >= 4) shouldTriggerC6 = true;
      else if (tenPullNum === 3) shouldTriggerC6 = Math.random() < 0.65;
      else shouldTriggerC6 = Math.random() < 0.50;
    } else {
      // 已出过五星后，后续十连抽到其他不同五星的概率小幅提高
      shouldTriggerC6 = Math.random() < 0.48;
    }

    if (shouldTriggerC6) {
      targetC6Char = await claimUniqueC6ForPlayer(env, playerId, playerName, now, hasAnyC6);
    }
  }

  const results = [];
  let bonusFatesTotal = 0;

  if (targetC6Char) {
    // 7-gold C6 (base + 1~6 constellations) + 3 normal 4★/3★ items
    const slots = [];
    for (let k = 0; k < 7; k++) slots.push({ kind: 'char5' });
    for (let k = 0; k < 3; k++) {
      const isPurple = k === 0 || Math.random() < 0.25;
      slots.push({ kind: isPurple ? 'purple' : 'blue' });
    }
    shuffleInPlace(slots);

    let copyCount = 0;
    for (const slot of slots) {
      let item;
      let bonusFates = 0;
      if (slot.kind === 'char5') {
        copyCount += 1;
        const constellation = copyCount - 1;
        const constellationLabel =
          constellation === 0
            ? '获得角色（本体）'
            : constellation === 6
              ? '命之座 第6层 · 出金达成！'
              : `命之座 第${constellation}层`;
        item = {
          ...targetC6Char,
          constellation,
          constellationLabel,
          time: now,
          player: playerName
        };
      } else if (slot.kind === 'purple') {
        const pick = PURPLE_POOL[Math.floor(Math.random() * PURPLE_POOL.length)];
        item = { ...pick, time: now, player: playerName };
        if (pick.givesBonusFates) {
          bonusFates = Math.random() < 0.5 ? 1 : 2;
          bonusFatesTotal += bonusFates;
        }
      } else {
        const pick = BLUE_POOL[Math.floor(Math.random() * BLUE_POOL.length)];
        item = { ...pick, time: now, player: playerName };
      }
      results.push({ ...item, bonusFates });
    }
  } else {
    // Single pull, OR 10-pull that won Crazy Thursday, OR no-gold 10-pull
    let hasFourOrFive = false;
    for (let i = 0; i < count; i++) {
      let item;
      let bonusFates = 0;
      if (i === kfcGoldIndex) {
        item = { ...GOLD_ITEM, verifyCode: kfcVerifyCode, time: now, player: playerName };
        hasFourOrFive = true;
      } else if (forcedSingleChar && i === 0) {
        item = {
          ...forcedSingleChar,
          constellation: 0,
          constellationLabel: '获得角色（本体）',
          time: now,
          player: playerName
        };
        hasFourOrFive = true;
      } else {
        const forceFour = count === 10 && i === 9 && !hasFourOrFive;
        const isPurple = forceFour || Math.random() < 0.16;
        if (isPurple) {
          const pick = PURPLE_POOL[Math.floor(Math.random() * PURPLE_POOL.length)];
          item = { ...pick, time: now, player: playerName };
          hasFourOrFive = true;
          if (pick.givesBonusFates) {
            bonusFates = Math.random() < 0.5 ? 1 : 2;
            bonusFatesTotal += bonusFates;
          }
        } else {
          const pick = BLUE_POOL[Math.floor(Math.random() * BLUE_POOL.length)];
          item = { ...pick, time: now, player: playerName };
        }
      }
      results.push({ ...item, bonusFates });
    }
  }

  for (const item of results) {
    const histName = item.name;
    await env.DB.prepare(
      `INSERT INTO pull_history (player_id, player_name, rarity, item_id, item_name, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).bind(playerId, playerName, item.rarity, item.id, histName, now).run();
  }

  if (bonusFatesTotal > 0 && afterDeduct) {
    const remainingBudget = Math.max(0, MAX_BUDGET_PULLS - (afterDeduct.total_pulls + afterDeduct.fates));
    const cappedBonus = Math.min(bonusFatesTotal, remainingBudget);
    if (cappedBonus > 0) {
      await env.DB.prepare(
        `UPDATE players SET fates = fates + ?, updated_at = ? WHERE player_id = ?`
      ).bind(cappedBonus, now, playerId).run();
    }
  }

  const updatedPlayer = await env.DB.prepare(
    `SELECT fates, total_pulls, nier_claimed, nier_declined, donated_support FROM players WHERE player_id = ?`
  ).bind(playerId).first();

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
    results,
    fates: updatedPlayer.fates,
    totalPulls: updatedPlayer.total_pulls,
    maxBudget: MAX_BUDGET_PULLS,
    nierClaimed: updatedPlayer.nier_claimed || 0,
    nierDeclined: Boolean(updatedPlayer.nier_declined),
    donatedSupport: Boolean(updatedPlayer.donated_support),
    wonKfc: Boolean(kfcHit),
    helpers,
    donorCount: donorCountRow ? donorCountRow.cnt : 0,
    history: historyRows.results || [],
    inventory: buildInventory(invRows.results)
  });
}

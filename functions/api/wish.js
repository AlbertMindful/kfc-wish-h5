import {
  MAX_BUDGET_PULLS,
  buildFiveHelpers,
  buildInventory,
  getCachedBlessings,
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

let wishSchemaChecked = false;
async function ensureWishSchema(env) {
  if (wishSchemaChecked) return;
  try {
    await env.DB.prepare(`ALTER TABLE players ADD COLUMN forced_gold_key TEXT`).run();
  } catch (_) {}
  wishSchemaChecked = true;
}

function shuffleInPlace(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

async function pickFiveStarCharForPlayer(env, playerId, playerName, now, claimGlobally = true) {
  const exclusiveKey = getExclusiveKeyForPlayer(playerName);

  // 1. 专属角色优先
  if (exclusiveKey) {
    const exClaim = await env.DB.prepare(
      `SELECT player_id FROM c6_claims WHERE char_key = ?`
    ).bind(exclusiveKey).first();
    if (!exClaim) {
      if (claimGlobally) {
        const ins = await env.DB.prepare(
          `INSERT OR IGNORE INTO c6_claims (char_key, player_id, player_name, claimed_at)
           VALUES (?, ?, ?, ?)`
        ).bind(exclusiveKey, playerId, playerName, now).run();
        if (ins.meta && ins.meta.changes === 1) {
          return CHARACTER_5_POOL[exclusiveKey];
        }
      } else {
        return CHARACTER_5_POOL[exclusiveKey];
      }
    }
  }

  // 2. 优先从全服未被认领的通用五星池中抽取
  if (claimGlobally) {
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
  }

  // 3. 兜底：优先挑该玩家尚未拥有的通用五星角色，若全拥有则随机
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
    return jsonResponse({ error: 'invalid_nickname', message: '“旅行者”为无效名称，请先设置你的昵称' }, 400);
  }

  await ensureWishSchema(env);
  const now = formatBeijingTime();

  await env.DB.prepare(
    `INSERT OR IGNORE INTO players (player_id, player_name, fates, total_pulls, nier_claimed, nier_declined, donated_support, updated_at)
     VALUES (?, ?, ?, 0, 0, 0, 0, ?)`
  ).bind(playerId, playerName, defaultFates, now).run();

  const deduct = await env.DB.prepare(
    `UPDATE players
     SET fates = fates - ?, total_pulls = total_pulls + ?, player_name = ?, updated_at = ?
     WHERE player_id = ? AND fates >= ?`
  ).bind(count, count, playerName, now, playerId, count).run();

  if (!deduct.meta || deduct.meta.changes === 0) {
    const p = await env.DB.prepare(`SELECT fates FROM players WHERE player_id = ?`).bind(playerId).first();
    return jsonResponse({ error: 'insufficient_fates', fates: p ? p.fates : 0 }, 400);
  }

  const [, afterDeductRes, alreadyWonRes] = await env.DB.batch([
    env.DB.prepare(`UPDATE global_pool SET total_pulls = total_pulls + ? WHERE id = 1`).bind(count),
    env.DB.prepare(`SELECT fates, total_pulls, forced_gold_key FROM players WHERE player_id = ?`).bind(playerId),
    env.DB.prepare(`SELECT 1 AS hit FROM pull_history WHERE player_id = ? AND item_id = 'gold_ny2027' LIMIT 1`).bind(playerId)
  ]);

  const playerAfter = afterDeductRes.results && afterDeductRes.results[0] ? afterDeductRes.results[0] : null;
  const forcedGoldKey = playerAfter && playerAfter.forced_gold_key ? String(playerAfter.forced_gold_key).trim() : '';
  const totalPullsAfter = playerAfter ? (playerAfter.total_pulls || count) : count;
  const alreadyWonNy = Boolean(alreadyWonRes.results && alreadyWonRes.results.length > 0);

  let nyGoldIndex = -1;
  let nyVerifyCode = null;
  let forcedSingleChar = null;
  let targetC6Char = null;

  // 1. 后台指定出金优先
  if (forcedGoldKey === 'gold_ny2027' || forcedGoldKey === 'gold_kfc') {
    const clearRes = await env.DB.prepare(
      `UPDATE players SET forced_gold_key = NULL WHERE player_id = ? AND forced_gold_key = ?`
    ).bind(playerId, forcedGoldKey).run();
    if (clearRes.meta && clearRes.meta.changes === 1) {
      const code = genVerifyCode();
      await env.DB.prepare(
        `UPDATE global_pool
         SET gold_claimed = 1, winner_name = ?, winner_player_id = ?, verify_code = ?, claimed_at = ?
         WHERE id = 1 AND gold_claimed = 0`
      ).bind(playerName, playerId, code, now).run();
      nyGoldIndex = Math.floor(Math.random() * count);
      nyVerifyCode = code;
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

  // 2. 岁首霄灯：每位玩家在抽满 MAX_BUDGET_PULLS (60 抽) 前必出，具体在哪一抽出完全随机均匀分布
  if (nyGoldIndex === -1 && !targetC6Char && !forcedSingleChar && !alreadyWonNy) {
    const remainingAfterThis = Math.max(0, MAX_BUDGET_PULLS - totalPullsAfter);
    const shouldDropNy = remainingAfterThis === 0
      ? true
      : Math.random() < (count / (remainingAfterThis + count));
    if (shouldDropNy) {
      const code = genVerifyCode();
      await env.DB.prepare(
        `UPDATE global_pool
         SET gold_claimed = 1, winner_name = ?, winner_player_id = ?, verify_code = ?, claimed_at = ?
         WHERE id = 1 AND gold_claimed = 0`
      ).bind(playerName, playerId, code, now).run();
      nyGoldIndex = Math.floor(Math.random() * count);
      nyVerifyCode = code;
    }
  }

  // 3. 每一发十连 & 每一发单抽都必定出金；连续单抽优先补齐未满命五星，确保单抽十次也必出满命五星
  let forcedSingleConstellation = 0;
  if (nyGoldIndex === -1 && !targetC6Char && !forcedSingleChar) {
    if (count === 10) {
      targetC6Char = await pickFiveStarCharForPlayer(env, playerId, playerName, now, true);
    } else {
      const inProgress = await env.DB.prepare(
        `SELECT item_id, COUNT(*) AS cnt
         FROM pull_history
         WHERE player_id = ? AND rarity = 5 AND item_id != 'gold_ny2027'
         GROUP BY item_id
         HAVING cnt < 7
         ORDER BY MIN(id) ASC
         LIMIT 1`
      ).bind(playerId).first();
      if (inProgress && inProgress.item_id) {
        const matched = Object.values(CHARACTER_5_POOL).find((c) => c.id === inProgress.item_id);
        if (matched) {
          forcedSingleChar = matched;
          forcedSingleConstellation = Math.min(6, Number(inProgress.cnt || 1));
        }
      }
      if (!forcedSingleChar) {
        forcedSingleChar = await pickFiveStarCharForPlayer(env, playerId, playerName, now, true);
        forcedSingleConstellation = 0;
      }
    }
  }

  const results = [];
  let bonusFatesTotal = 0;

  if (targetC6Char) {
    // 7-gold C6 (本体 + 命之座 第1~6层) + 3 normal 4★/3★ items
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
              ? '命之座 第6层 · 满命达成！'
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
      } else {
        const pick = BLUE_POOL[Math.floor(Math.random() * BLUE_POOL.length)];
        item = { ...pick, time: now, player: playerName };
      }
      results.push({ ...item, bonusFates });
    }
  } else {
    // Single pull (guaranteed gold!) OR 10-pull containing 「2027 · 岁首霄灯」
    let hasFourOrFive = false;
    for (let i = 0; i < count; i++) {
      let item;
      let bonusFates = 0;
      if (i === nyGoldIndex) {
        item = { ...GOLD_ITEM, verifyCode: nyVerifyCode, time: now, player: playerName };
        hasFourOrFive = true;
      } else if (forcedSingleChar && i === 0) {
        const cLabel = forcedSingleConstellation === 0
          ? '获得角色（本体）'
          : forcedSingleConstellation >= 6
            ? '命之座 第6层 · 满命达成！'
            : `命之座 第${forcedSingleConstellation}层`;
        item = {
          ...forcedSingleChar,
          constellation: forcedSingleConstellation,
          constellationLabel: cLabel,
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
        } else {
          const pick = BLUE_POOL[Math.floor(Math.random() * BLUE_POOL.length)];
          item = { ...pick, time: now, player: playerName };
        }
      }
      results.push({ ...item, bonusFates });
    }
  }

  const writeStmts = results.map((item) =>
    env.DB.prepare(
      `INSERT INTO pull_history (player_id, player_name, rarity, item_id, item_name, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).bind(playerId, playerName, item.rarity, item.id, item.name, now)
  );
  if (bonusFatesTotal > 0 && playerAfter) {
    const remainingBudget = Math.max(0, MAX_BUDGET_PULLS - (playerAfter.total_pulls + playerAfter.fates));
    const cappedBonus = Math.min(bonusFatesTotal, remainingBudget);
    if (cappedBonus > 0) {
      writeStmts.push(
        env.DB.prepare(`UPDATE players SET fates = fates + ?, updated_at = ? WHERE player_id = ?`).bind(cappedBonus, now, playerId)
      );
    }
  }
  await env.DB.batch(writeStmts);

  const [blessingList, readBatch] = await Promise.all([
    getCachedBlessings(env),
    env.DB.batch([
      env.DB.prepare(
        `SELECT fates, total_pulls, nier_claimed, nier_declined, donated_support FROM players WHERE player_id = ?`
      ).bind(playerId),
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

  const updatedPlayer = readBatch[0].results[0];
  const historyRows = readBatch[1];
  const invRows = readBatch[2];
  const invList = invRows.results || [];
  const wonKfc = invList.some((r) => r.item_id === 'gold_ny2027');

  const helpers = buildFiveHelpers(
    blessingList.filter((r) => r.player_id !== playerId),
    playerId
  );

  return jsonResponse({
    results,
    fates: updatedPlayer.fates,
    totalPulls: updatedPlayer.total_pulls,
    maxBudget: MAX_BUDGET_PULLS,
    nierClaimed: updatedPlayer.nier_claimed || 0,
    nierDeclined: Boolean(updatedPlayer.nier_declined),
    donatedSupport: Boolean(updatedPlayer.donated_support),
    wonKfc,
    helpers,
    donorCount: blessingList.length,
    history: historyRows.results || [],
    inventory: buildInventory(invList)
  });
}

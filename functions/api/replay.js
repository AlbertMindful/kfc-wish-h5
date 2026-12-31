import { formatBeijingTime, jsonResponse } from './_pool.js';

let replaySchemaReady = false;
async function ensureReplayTable(env) {
  if (replaySchemaReady) return;
  await env.DB.prepare(
    `CREATE TABLE IF NOT EXISTS replay_chunks (
       id INTEGER PRIMARY KEY AUTOINCREMENT,
       session_id TEXT NOT NULL,
       player_id TEXT NOT NULL,
       player_name TEXT NOT NULL DEFAULT '旅行者',
       chunk_index INTEGER NOT NULL,
       events_json TEXT NOT NULL,
       created_at TEXT NOT NULL
     )`
  ).run();
  await env.DB.prepare(
    `CREATE INDEX IF NOT EXISTS idx_replay_session ON replay_chunks(session_id, chunk_index)`
  ).run();
  replaySchemaReady = true;
}

export async function onRequestPost({ request, env }) {
  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: 'invalid json' }, 400);
  }

  await ensureReplayTable(env);

  const action = body.action || 'upload';
  const adminKey = env.ADMIN_KEY || 'kfc-admin-2026';

  if (action === 'upload') {
    const sessionId = String(body.sessionId || '').trim().slice(0, 80);
    const playerId = String(body.playerId || 'anon').trim().slice(0, 64);
    const playerName = String(body.playerName || '旅行者').trim().slice(0, 24) || '旅行者';
    const chunkIndex = Math.max(0, parseInt(body.chunkIndex, 10) || 0);
    const events = Array.isArray(body.events) ? body.events : [];

    if (!sessionId || events.length === 0) {
      return jsonResponse({ ok: true, skipped: true });
    }

    const eventsJson = JSON.stringify(events);
    if (eventsJson.length > 900000) {
      return jsonResponse({ error: 'chunk_too_large' }, 413);
    }

    const now = formatBeijingTime();
    await env.DB.prepare(
      `INSERT INTO replay_chunks (session_id, player_id, player_name, chunk_index, events_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).bind(sessionId, playerId, playerName, chunkIndex, eventsJson, now).run();

    // Update earlier chunks' player_name once the user sets a real nickname
    if (playerName && playerName !== '旅行者') {
      await env.DB.prepare(
        `UPDATE replay_chunks SET player_name = ? WHERE session_id = ? AND player_name = '旅行者'`
      ).bind(playerName, sessionId).run();
    }

    return jsonResponse({ ok: true, saved: events.length });
  }

  if (!body.key || body.key !== adminKey) {
    return jsonResponse({ error: 'unauthorized' }, 401);
  }

  if (action === 'list') {
    const rows = await env.DB.prepare(
      `SELECT session_id,
              MAX(player_id) AS player_id,
              MAX(CASE WHEN player_name != '旅行者' THEN player_name ELSE '旅行者' END) AS player_name,
              COUNT(*) AS chunk_count,
              SUM(LENGTH(events_json)) AS total_bytes,
              MIN(created_at) AS started_at,
              MAX(created_at) AS ended_at
       FROM replay_chunks
       GROUP BY session_id
       ORDER BY MAX(id) DESC
       LIMIT 60`
    ).all();
    return jsonResponse({ sessions: rows.results || [] });
  }

  if (action === 'get') {
    const sessionId = String(body.sessionId || '').trim();
    if (!sessionId) return jsonResponse({ error: 'missing sessionId' }, 400);
    const rows = await env.DB.prepare(
      `SELECT chunk_index, events_json, player_name, created_at
       FROM replay_chunks
       WHERE session_id = ?
       ORDER BY chunk_index ASC, id ASC`
    ).bind(sessionId).all();

    const events = [];
    let playerName = '旅行者';
    for (const row of rows.results || []) {
      if (row.player_name && row.player_name !== '旅行者') playerName = row.player_name;
      try {
        const parsed = JSON.parse(row.events_json);
        if (Array.isArray(parsed)) {
          for (const ev of parsed) events.push(ev);
        }
      } catch {}
    }
    events.sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0));
    return jsonResponse({ sessionId, playerName, eventCount: events.length, events });
  }

  if (action === 'delete') {
    const sessionId = String(body.sessionId || '').trim();
    if (sessionId === 'ALL') {
      await env.DB.prepare(`DELETE FROM replay_chunks`).run();
    } else if (sessionId) {
      await env.DB.prepare(`DELETE FROM replay_chunks WHERE session_id = ?`).bind(sessionId).run();
    }
    return jsonResponse({ ok: true });
  }

  return jsonResponse({ error: 'invalid action' }, 400);
}

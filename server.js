// Last Cram server: serves the static app and forwards AI requests to OpenRouter
// using the OPENROUTER_API_KEY environment variable, so the key never reaches the browser.
// No dependencies; needs Node 18+.
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 8765;
const KEY = (process.env.OPENROUTER_API_KEY || '').trim();
const ROOT = __dirname;
const LIMIT_PER_HOUR = parseInt(process.env.RATE_LIMIT_PER_HOUR || '60', 10);
const MAX_BODY = 1.5 * 1024 * 1024;   // ~1.5 MB of request text

const STATIC = new Set(['/index.html', '/app.js', '/games.js', '/style.css', '/README.md']);
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.md': 'text/markdown; charset=utf-8' };

// Simple in-memory rate limit per IP, so one visitor can't use up the shared key.
const hits = new Map();
function allowed(ip) {
  const now = Date.now(), hour = 3600e3;
  const list = (hits.get(ip) || []).filter((t) => now - t < hour);
  if (list.length >= LIMIT_PER_HOUR) { hits.set(ip, list); return false; }
  list.push(now); hits.set(ip, list);
  return true;
}
setInterval(() => { const now = Date.now(); for (const [ip, l] of hits) if (!l.some((t) => now - t < 3600e3)) hits.delete(ip); }, 600e3).unref();

const isFreeModel = (m) => typeof m === 'string' && (m.endsWith(':free') || m === 'openrouter/free');

function send(res, status, body, type = 'application/json') {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.end(typeof body === 'string' ? body : JSON.stringify(body));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > MAX_BODY) { reject(new Error('too large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

async function chat(req, res) {
  if (!KEY) return send(res, 503, { error: { code: 'no_shared_key', message: 'This site has no shared API key. Add your own OpenRouter key.' } });
  const ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
  if (!allowed(ip)) return send(res, 429, { error: { code: 'shared_limit', message: `Shared key limit reached (${LIMIT_PER_HOUR} requests per hour). Try later or add your own free OpenRouter key.` } });

  let body;
  try { body = JSON.parse(await readBody(req)); } catch { return send(res, 400, { error: { message: 'Bad request' } }); }
  if (!isFreeModel(body.model)) return send(res, 400, { error: { message: 'Only free models are allowed with the shared key.' } });
  if (!Array.isArray(body.messages)) return send(res, 400, { error: { message: 'Bad request' } });

  const payload = {
    model: body.model,
    messages: body.messages.map((m) => ({ role: m.role === 'system' ? 'system' : m.role === 'assistant' ? 'assistant' : 'user', content: String(m.content || '') })),
    temperature: typeof body.temperature === 'number' ? body.temperature : 0.4,
    max_tokens: Math.min(parseInt(body.max_tokens, 10) || 4000, 16000),
    stream: !!body.stream,
    reasoning: { effort: 'low', exclude: true },
  };
  // Stop the upstream request if the visitor closes the page.
  const ac = new AbortController();
  res.on('close', () => { if (!res.writableEnded) ac.abort(); });
  try {
    const r = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + KEY, 'Content-Type': 'application/json', 'X-Title': 'Last Cram' },
      body: JSON.stringify(payload),
      signal: ac.signal,
    });
    if (r.status === 401) {
      // OpenRouter rejecting the server key is a server problem, not the visitor's key.
      return send(res, 502, { error: { code: 'bad_shared_key', message: 'The shared API key on this site is not working. Add your own free OpenRouter key instead.' } });
    }
    if (!r.ok || !payload.stream) return send(res, r.status, await r.text());
    // Pass the stream straight through, so the connection stays busy during long generations.
    res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' });
    for await (const chunk of r.body) res.write(chunk);
    res.end();
  } catch (e) {
    if (ac.signal.aborted) return;
    if (res.headersSent) return res.end();
    send(res, 502, { error: { message: 'Could not reach OpenRouter.' } });
  }
}

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/api/config') return send(res, 200, { sharedKey: !!KEY, limitPerHour: LIMIT_PER_HOUR });
  if (url.pathname === '/api/chat' && req.method === 'POST') return chat(req, res);
  if (url.pathname === '/healthz') return send(res, 200, 'ok', 'text/plain');

  const p = url.pathname === '/' ? '/index.html' : url.pathname;
  if (req.method !== 'GET' || !STATIC.has(p)) return send(res, 404, 'Not found', 'text/plain');
  fs.readFile(path.join(ROOT, p), (err, data) => {
    if (err) return send(res, 404, 'Not found', 'text/plain');
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(p)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(data);
  });
}).listen(PORT, () => console.log(`Last Cram on http://localhost:${PORT} · shared key: ${KEY ? 'yes' : 'no'}`));

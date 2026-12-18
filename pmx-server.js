/**
 * PMX Owner Control server: static pages plus the cross-device state API.
 * The API is intentionally owner-scoped and stores one validated PMX state document.
 */
const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { URL } = require('url');
const mysql = require('mysql2/promise');
const nodemailer = require('nodemailer');

const PORT = process.env.PORT || 3000;
const ROOT = __dirname;
const OWNER = 'ansh4013';
const AUTH_COOKIE = 'pmx_owner_session';
const SESSION_TTL_SECONDS = 8 * 60 * 60;
const OTP_TTL_SECONDS = 5 * 60;
const MAX_BODY = 2 * 1024 * 1024;
const DEFAULT_STATE = {
  owner: OWNER,
  sites: [],
  controls: { rateLimit: true, botChallenge: true, aiSeparation: true, consentGate: true, anomalyAlerts: true, servicePaused: false, edgeCache: true, originShield: true, ddosProtection: true, geoPolicy: false, cachePurge: false, tlsEnforce: true, wafRules: false, geoFence: false, hotlinkProtection: false },
  workspace: null,
  traffic: { bySite: {}, events: [] },
  activity: []
};
let pool;
let dbReady;
let trafficWriteChain = Promise.resolve();

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.md': 'text/markdown; charset=utf-8', '.sql': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8'
};
const ROUTES = {
  '/': 'pmx.html', '/dashboard': 'dashboard.html', '/dashboard.html': 'dashboard.html', '/pmx': 'pmx.html', '/pmx/': 'pmx.html',
  '/discipline': 'discipline.html', '/discipline.html': 'discipline.html', '/analysis': 'realtime-analysis.html', '/analysis/': 'realtime-analysis.html',
  '/analysis/realtime': 'realtime-analysis.html', '/login': 'consumer-traffic.html', '/login/': 'consumer-traffic.html',
  '/login/nexora': 'consumer-traffic.html', '/ranking': 'analysis.html', '/workspace': 'analysis-workspace.html', '/status': 'analysis-status.html',
  '/sites': 'sites.html', '/directory': 'sites-directory.html', '/traffic': 'consumer-traffic.html', '/traffic/': 'consumer-traffic.html',
  '/manus-routes.json': 'dist/manus-routes.json'
};

function send(res, status, body, type = 'text/plain; charset=utf-8') {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
    'X-DNS-Prefetch-Control': 'off', 'X-Permitted-Cross-Domain-Policies': 'none',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()' });
  res.end(body);
}
function json(res, status, body) { send(res, status, JSON.stringify(body), 'application/json; charset=utf-8'); }
function serveFile(res, filePath) {
  const abs = path.normalize(path.join(ROOT, filePath));
  if (!abs.startsWith(ROOT)) return send(res, 403, 'Forbidden');
  fs.readFile(abs, (err, data) => { if (err) return send(res, err.code === 'ENOENT' ? 404 : 500, err.code === 'ENOENT' ? 'Not found' : 'Server error'); send(res, 200, data, MIME[path.extname(abs).toLowerCase()] || 'application/octet-stream'); });
}
function clone(x) { return JSON.parse(JSON.stringify(x)); }
function boundedMap(input, allowed, limit = 20) {
  const out = {};
  if (!input || typeof input !== 'object') return out;
  Object.keys(input).filter(k => allowed.includes(k)).slice(0, limit).forEach(k => { out[k] = Math.max(0, Number(input[k]) || 0); });
  return out;
}
function normalizeTraffic(input) {
  const src = input && typeof input === 'object' ? input : {}, bySite = {};
  const kinds = ['human', 'ai', 'bot', 'blocked'];
  const sources = ['direct', 'search', 'social', 'email', 'github', 'other'];
  const devices = ['desktop', 'mobile', 'tablet', 'other'];
  Object.keys(src.bySite && typeof src.bySite === 'object' ? src.bySite : {}).slice(0, 250).forEach(id => {
    const v = src.bySite[id] && typeof src.bySite[id] === 'object' ? src.bySite[id] : {}, days = {};
    Object.keys(v.days && typeof v.days === 'object' ? v.days : {}).slice(-120).forEach(day => {
      const d = v.days[day] || {};
      days[String(day).slice(0, 10)] = { total: Math.max(0, Number(d.total) || 0), views: Math.max(0, Number(d.views) || 0), human: Math.max(0, Number(d.human) || 0), ai: Math.max(0, Number(d.ai) || 0), bot: Math.max(0, Number(d.bot) || 0), blocked: Math.max(0, Number(d.blocked) || 0), sessions: Math.max(0, Number(d.sessions) || 0), engaged: Math.max(0, Number(d.engaged) || 0) };
    });
    bySite[String(id).slice(0, 80)] = {
      total: Math.max(0, Number(v.total) || 0), views: Math.max(0, Number(v.views) || 0), human: Math.max(0, Number(v.human) || 0), ai: Math.max(0, Number(v.ai) || 0), bot: Math.max(0, Number(v.bot) || 0), blocked: Math.max(0, Number(v.blocked) || 0), sessions: Math.max(0, Number(v.sessions) || 0), engaged: Math.max(0, Number(v.engaged) || 0), presence: Math.max(0, Number(v.presence) || 0), lastAt: String(v.lastAt || '').slice(0, 40), lastPresenceAt: String(v.lastPresenceAt || '').slice(0, 40), days,
      sources: boundedMap(v.sources, sources), devices: boundedMap(v.devices, devices), events: boundedMap(v.events, ['pageview', 'session', 'engaged', 'presence', 'event', 'error', 'web_vitals'], 30)
    };
  });
  const events = Array.isArray(src.events) ? src.events.slice(-300).map(e => ({ site: String(e.site || '').slice(0, 80), kind: kinds.includes(e.kind) ? e.kind : 'human', event: String(e.event || 'pageview').slice(0, 32), source: sources.includes(e.source) ? e.source : 'direct', device: devices.includes(e.device) ? e.device : 'other', at: String(e.at || '').slice(0, 40) })) : [];
  return { bySite, events, visitors: [] };
}
function normalizeState(input) {
  const x = input && typeof input === 'object' ? input : {};
  const controls = Object.assign({}, DEFAULT_STATE.controls, x.controls && typeof x.controls === 'object' ? x.controls : {});
  const sites = Array.isArray(x.sites) ? x.sites.slice(0, 250).map(s => ({
    id: String(s.id || '').slice(0, 80), name: String(s.name || '').slice(0, 180), url: String(s.url || '').slice(0, 500),
    tagline: String(s.tagline || '').slice(0, 240), description: String(s.description || '').slice(0, 1000), active: s.active !== false,
    category: String(s.category || '').slice(0, 120), schemaType: ['WebSite', 'WebApplication', 'SoftwareApplication'].includes(s.schemaType) ? s.schemaType : 'WebSite', language: String(s.language || 'en').slice(0, 16),
    keywords: Array.isArray(s.keywords) ? s.keywords.slice(0, 30).map(v => String(v).slice(0, 100)) : [],
    location: s.location && typeof s.location === 'object' ? { country: String(s.location.country || '').slice(0, 8), region: String(s.location.region || '').slice(0, 120), city: String(s.location.city || '').slice(0, 120), lat: s.location.lat === '' || s.location.lat == null ? '' : Number(s.location.lat), lng: s.location.lng === '' || s.location.lng == null ? '' : Number(s.location.lng), geoRegion: String(s.location.geoRegion || '').slice(0, 16) } : { country: '', region: '', city: '', lat: '', lng: '', geoRegion: '' },
    areaServed: String(s.areaServed || '').slice(0, 180), image: String(s.image || '').slice(0, 500),
    sameAs: Array.isArray(s.sameAs) ? s.sameAs.slice(0, 20).map(v => String(v).slice(0, 500)) : [], alternates: Array.isArray(s.alternates) ? s.alternates.slice(0, 20).map(a => ({ lang: String(a.lang || '').slice(0, 16), url: String(a.url || '').slice(0, 500) })) : [], hub: !!s.hub,
    key: String(s.key || `ansh4013_${String(s.id || '').slice(0, 60)}_views`).slice(0, 120),
    faq: Array.isArray(s.faq) ? s.faq.slice(0, 20).map(f => ({ q: String(f.q || '').slice(0, 300), a: String(f.a || '').slice(0, 1000) })) : [],
    updated: s.updated || ''
  })) : [];
  return { owner: OWNER, sites, controls, workspace: x.workspace && typeof x.workspace === 'object' ? x.workspace : null,
    traffic: normalizeTraffic(x.traffic),
    activity: Array.isArray(x.activity) ? x.activity.slice(-200).map(a => ({ type: String(a.type || 'activity').slice(0, 80), detail: String(a.detail || '').slice(0, 500), at: String(a.at || '') })) : [] };
}
async function database() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not configured');
  if (!pool) pool = mysql.createPool({ uri: process.env.DATABASE_URL, waitForConnections: true, connectionLimit: 5, maxIdle: 2, idleTimeout: 240000 });
  if (!dbReady) dbReady = pool.query(`CREATE TABLE IF NOT EXISTS pmx_state (
    state_id TINYINT PRIMARY KEY, owner VARCHAR(64) NOT NULL, state_json LONGTEXT NOT NULL,
    updated_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3)
  )`).then(() => pool.query(`CREATE TABLE IF NOT EXISTS pmx_traffic_visitors (
    visitor_id BIGINT AUTO_INCREMENT PRIMARY KEY,
    site VARCHAR(80) NOT NULL, kind VARCHAR(16) NOT NULL, event_name VARCHAR(32) NOT NULL,
    source VARCHAR(16) NOT NULL, device VARCHAR(16) NOT NULL, visitor_hash VARCHAR(64) NOT NULL,
    ip_prefix VARCHAR(96) NOT NULL, referrer_host VARCHAR(255) NOT NULL, browser_family VARCHAR(64) NOT NULL,
    os_family VARCHAR(64) NOT NULL, occurred_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    INDEX pmx_traffic_visitors_site_idx (site, visitor_id), INDEX pmx_traffic_visitors_time_idx (occurred_at)
  )`)).then(() => pool.query(`CREATE TABLE IF NOT EXISTS pmx_owner_auth (
    auth_key VARCHAR(255) PRIMARY KEY, value_hash VARCHAR(128) NOT NULL, hits INT NOT NULL DEFAULT 0,
    expires_at TIMESTAMP(3) NOT NULL, updated_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3)
  )`)).then(() => pool.query('INSERT IGNORE INTO pmx_state (state_id, owner, state_json) VALUES (1, ?, ?)', [OWNER, JSON.stringify(DEFAULT_STATE)]));
  await dbReady; return pool;
}
async function readVisitorRecords(p) {
  const [rows] = await p.query('SELECT site, kind, event_name, source, device, visitor_hash, ip_prefix, referrer_host, browser_family, os_family, occurred_at FROM pmx_traffic_visitors ORDER BY visitor_id DESC LIMIT 500');
  return rows.map(r => ({ site: String(r.site || '').slice(0, 80), kind: String(r.kind || 'human').slice(0, 16), event: String(r.event_name || 'pageview').slice(0, 32), source: String(r.source || 'direct').slice(0, 16), device: String(r.device || 'other').slice(0, 16), visitorHash: String(r.visitor_hash || '').slice(0, 64), ipPrefix: String(r.ip_prefix || '').slice(0, 96), referrerHost: String(r.referrer_host || '').slice(0, 255), browser: String(r.browser_family || 'Other').slice(0, 64), os: String(r.os_family || 'Other').slice(0, 64), at: r.occurred_at ? new Date(r.occurred_at).toISOString() : '' }));
}
async function readState() { const p = await database(); const [rows] = await p.query('SELECT owner, state_json, updated_at FROM pmx_state WHERE state_id=1'); if (!rows[0]) return { ...clone(DEFAULT_STATE), updatedAt: null }; const state = normalizeState(JSON.parse(rows[0].state_json || '{}')); state.traffic.visitors = await readVisitorRecords(p); state.updatedAt = rows[0].updated_at; return state; }
async function writeState(input) { const state = normalizeState(input); const p = await database(); await p.query('UPDATE pmx_state SET owner=?, state_json=? WHERE state_id=1', [OWNER, JSON.stringify(state)]); return readState(); }
function clientIp(req) { const forwarded = String(req.headers['x-forwarded-for'] || req.headers['cf-connecting-ip'] || req.socket.remoteAddress || '').split(',')[0].trim(); return forwarded.replace(/^::ffff:/, ''); }
function ipPrefix(ip) { if (!ip) return 'unknown'; if (ip.includes(':')) return ip.split(':').slice(0, 4).join(':') + '::/64'; const p = ip.split('.'); return p.length === 4 ? p.slice(0, 3).join('.') + '.0/24' : 'unknown'; }
function referrerHost(value) { try { const raw = String(value || ''); if (!raw) return 'direct'; return new URL(raw).hostname.toLowerCase().replace(/^www\./, '').slice(0, 255) || 'direct'; } catch (e) { return 'other'; } }
function userAgentParts(ua) { const x = String(ua || ''); const browser = /Edg\//i.test(x) ? 'Edge' : /Chrome\//i.test(x) ? 'Chrome' : /Firefox\//i.test(x) ? 'Firefox' : /Safari\//i.test(x) ? 'Safari' : /Googlebot/i.test(x) ? 'Googlebot' : /bot|crawler|spider/i.test(x) ? 'Bot' : 'Other'; const os = /Windows/i.test(x) ? 'Windows' : /Android/i.test(x) ? 'Android' : /iPhone|iPad|iOS/i.test(x) ? 'iOS' : /Mac OS/i.test(x) ? 'macOS' : /Linux/i.test(x) ? 'Linux' : 'Other'; return { browser, os }; }
function visitorHash(value, day) { return crypto.createHash('sha256').update(`${process.env.VISITOR_HASH_SECRET || OWNER}:${day}:${String(value || 'anonymous').slice(0, 160)}`).digest('hex').slice(0, 32); }
function configuredOwnerEmail() { return String(process.env.OWNER_EMAIL || '').trim().toLowerCase(); }
function mfaConfigured() { return /^[^@\s]+@gmail\.com$/.test(configuredOwnerEmail()) && !!process.env.GMAIL_USER && !!process.env.GMAIL_APP_PASSWORD && !!process.env.PMX_MFA_SECRET && !!process.env.VISITOR_HASH_SECRET; }
function cookieValue(req, name) { const hit = String(req.headers.cookie || '').split(';').map(v => v.trim()).find(v => v.startsWith(name + '=')); return hit ? decodeURIComponent(hit.slice(name.length + 1)) : ''; }
function signedSession(email, exp) { const payload = Buffer.from(JSON.stringify({ sub: email, exp }), 'utf8').toString('base64url'); const sig = crypto.createHmac('sha256', process.env.PMX_MFA_SECRET || '').update(payload).digest('base64url'); return `${payload}.${sig}`; }
function validSession(req) {
  if (!mfaConfigured()) return false;
  const token = cookieValue(req, AUTH_COOKIE), parts = token.split('.'); if (parts.length !== 2) return false;
  const expected = crypto.createHmac('sha256', process.env.PMX_MFA_SECRET).update(parts[0]).digest('base64url');
  const a = Buffer.from(expected), b = Buffer.from(parts[1]); if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return false;
  try { const p = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8')); return p.sub === configuredOwnerEmail() && p.exp > Date.now(); } catch (e) { return false; }
}
function setSessionCookie(res, value, age) { res.setHeader('Set-Cookie', `${AUTH_COOKIE}=${encodeURIComponent(value)}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=${age}`); }
function digestOtp(email, otp) { return crypto.createHash('sha256').update(`${email}:${otp}:${process.env.PMX_MFA_SECRET || ''}`).digest('hex'); }
async function authRow(p, key) { const [rows] = await p.query('SELECT value_hash, hits, expires_at FROM pmx_owner_auth WHERE auth_key=?', [key]); return rows[0] || null; }
async function putAuthRow(p, key, valueHash, hits, expiresAt) { await p.query('INSERT INTO pmx_owner_auth (auth_key, value_hash, hits, expires_at) VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE value_hash=VALUES(value_hash), hits=VALUES(hits), expires_at=VALUES(expires_at)', [key, valueHash, hits, expiresAt]); }
async function ownerAuthApi(req, res) {
  const action = new URL(req.url || '/api/auth', `http://${req.headers.host || 'localhost'}`).searchParams.get('action') || '';
  res.setHeader('Cache-Control', 'no-store');
  try {
    if (!mfaConfigured()) return json(res, 503, { error: 'Owner Gmail MFA is not configured.' });
    if (action === 'session' && req.method === 'GET') return validSession(req) ? json(res, 200, { ok: true, owner: OWNER }) : json(res, 401, { error: 'Owner session required.' });
    if (action === 'logout') { setSessionCookie(res, '', 0); return json(res, 200, { ok: true }); }
    if (req.method !== 'POST') return json(res, 405, { error: 'Method not allowed' });
    const body = await readBody(req), email = String(body.email || '').trim().toLowerCase(), ownerEmail = configuredOwnerEmail();
    if (email !== ownerEmail) return json(res, 403, { error: 'This Gmail address is not authorized for PMX owner access.' });
    const p = await database();
    if (action === 'request') {
      const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || 'unknown').split(',')[0].trim();
      const rateKey = `rate:${crypto.createHash('sha256').update(`${email}:${ip}`).digest('hex')}`, existing = await authRow(p, rateKey), now = Date.now();
      let hits = existing && new Date(existing.expires_at).getTime() > now ? Number(existing.hits || 0) + 1 : 1;
      if (hits > 5) return json(res, 429, { error: 'Too many code requests. Try again in 10 minutes.' });
      await putAuthRow(p, rateKey, '-', hits, new Date(now + 10 * 60 * 1000));
      const otp = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
      await putAuthRow(p, `otp:${email}`, digestOtp(email, otp), 0, new Date(now + OTP_TTL_SECONDS * 1000));
      const mail = nodemailer.createTransport({ service: 'gmail', auth: { user: process.env.GMAIL_USER, pass: process.env.GMAIL_APP_PASSWORD } });
      await mail.sendMail({ from: `PMX Owner Security <${process.env.GMAIL_USER}>`, to: ownerEmail, subject: 'Your PMX owner verification code', text: `Your PMX sign-in code is ${otp}. It expires in five minutes and can be used once. If you did not request it, ignore this email.` });
      return json(res, 200, { ok: true });
    }
    if (action === 'verify') {
      const otp = String(body.otp || ''); if (!/^\d{6}$/.test(otp)) return json(res, 400, { error: 'Enter the 6-digit code.' });
      const key = `otp:${email}`, row = await authRow(p, key); if (!row || new Date(row.expires_at).getTime() <= Date.now() || row.value_hash !== digestOtp(email, otp)) return json(res, 401, { error: 'Invalid or expired verification code.' });
      await p.query('DELETE FROM pmx_owner_auth WHERE auth_key=?', [key]); setSessionCookie(res, signedSession(ownerEmail, Date.now() + SESSION_TTL_SECONDS * 1000), SESSION_TTL_SECONDS); return json(res, 200, { ok: true, owner: OWNER, expiresIn: SESSION_TTL_SECONDS });
    }
    return json(res, 404, { error: 'Unknown authentication action.' });
  } catch (e) { console.error('pmx auth error:', e.message); return json(res, 503, { error: 'Owner authentication service unavailable.' }); }
}
async function requireOwner(req, res) { if (!mfaConfigured()) { json(res, 503, { error: 'Owner Gmail MFA is not configured.' }); return false; } if (!validSession(req)) { json(res, 401, { error: 'Owner session required.' }); return false; } return true; }
function readBody(req) { return new Promise((resolve, reject) => { let size = 0, chunks = []; req.on('data', c => { size += c.length; if (size > MAX_BODY) { reject(new Error('Payload too large')); req.destroy(); return; } chunks.push(c); }); req.on('end', () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); } catch (e) { reject(new Error('Invalid JSON')); } }); req.on('error', reject); }); }
async function api(req, res, pathname) {
  try {
    if (pathname === '/api/auth') return ownerAuthApi(req, res);
    if ((pathname === '/api/state' || pathname === '/api/activity') && !(await requireOwner(req, res))) return;
    if (req.method === 'GET' && pathname === '/api/state') return json(res, 200, await readState());
    if (req.method === 'PUT' && pathname === '/api/state') return json(res, 200, await writeState(await readBody(req)));
    if (req.method === 'POST' && pathname === '/api/activity') { const state = await readState(); const body = await readBody(req); state.activity.push({ type: String(body.type || 'activity'), detail: String(body.detail || ''), at: new Date().toISOString() }); return json(res, 200, await writeState(state)); }
    if (req.method === 'POST' && pathname === '/api/traffic') {
      const body = await readBody(req), site = String(body.site || '').toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 80), kind = ['human', 'ai', 'bot', 'blocked'].includes(body.kind) ? body.kind : 'human';
      const event = String(body.event || 'pageview').toLowerCase().replace(/[^a-z0-9_-]/gi, '').slice(0, 32) || 'pageview';
      const source = ['direct', 'search', 'social', 'email', 'github', 'other'].includes(body.source) ? body.source : 'direct';
      const device = ['desktop', 'mobile', 'tablet', 'other'].includes(body.device) ? body.device : 'other';
      if (!site) return json(res, 400, { error: 'Site is required' });
      trafficWriteChain = trafficWriteChain.catch(() => {}).then(async () => {
        if (!process.env.VISITOR_HASH_SECRET) return { status: 503, body: { error: 'Visitor telemetry secret is not configured' } }; const state = await readState(); if (state.controls.servicePaused) return { status: 503, body: { error: 'PMX traffic service is paused by the owner', paused: true } }; if (!state.sites.some(s => s.id === site && s.active)) return { status: 404, body: { error: 'Unknown site' } };
        const now = new Date(), iso = now.toISOString(), day = iso.slice(0, 10), t = state.traffic || { bySite: {}, events: [] };
        const row = t.bySite[site] || { total: 0, views: 0, human: 0, ai: 0, bot: 0, blocked: 0, sessions: 0, engaged: 0, presence: 0, lastAt: '', lastPresenceAt: '', days: {}, sources: {}, devices: {}, events: {} };
        const d = row.days[day] || { total: 0, views: 0, human: 0, ai: 0, bot: 0, blocked: 0, sessions: 0, engaged: 0 };
        row.total++; row[kind]++; d.total++; d[kind]++; row.events[event] = (row.events[event] || 0) + 1;
        if (event === 'pageview') { row.views++; d.views++; }
        if (event === 'session') { row.sessions++; d.sessions++; }
        if (event === 'engaged') { row.engaged++; d.engaged++; }
        if (event === 'presence') { row.presence++; row.lastPresenceAt = iso; }
        row.sources[source] = (row.sources[source] || 0) + 1; row.devices[device] = (row.devices[device] || 0) + 1; row.lastAt = iso; row.days[day] = d; t.bySite[site] = row;
        const ua = String(req.headers['user-agent'] || ''), parts = userAgentParts(ua), rawVisitor = String(body.visitor || 'anonymous').slice(0, 160), referrer = referrerHost(body.referrer || req.headers.referer), visitor = { site, kind, event, source, device, visitorHash: visitorHash(rawVisitor, day), ipPrefix: ipPrefix(clientIp(req)), referrerHost: referrer, browser: parts.browser, os: parts.os, at: iso };
        await database().then(p => p.query('INSERT INTO pmx_traffic_visitors (site, kind, event_name, source, device, visitor_hash, ip_prefix, referrer_host, browser_family, os_family, occurred_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', [site, kind, event, source, device, visitor.visitorHash, visitor.ipPrefix, visitor.referrerHost, visitor.browser, visitor.os, iso]));
        t.events = (t.events || []).concat([{ site, kind, event, source, device, at: iso }]).slice(-300); state.traffic = t; const saved = await writeState(state);
        return { status: 200, body: { ok: true, site, kind, event, source, device, totals: saved.traffic.bySite[site] } };
      });
      const result = await trafficWriteChain; return json(res, result.status, result.body);
    }
    return json(res, 404, { error: 'Not found' });
  } catch (e) { console.error('pmx api error:', e.message); return json(res, 503, { error: 'Shared PMX store unavailable' }); }
}
const requestHandler = (req, res) => {
  const u = new URL(req.url || '/', `http://${req.headers.host}`); const pathname = decodeURIComponent(u.pathname);
  if (pathname === '/api/traffic') { res.setHeader('Access-Control-Allow-Origin', '*'); res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS'); res.setHeader('Access-Control-Allow-Headers', 'Content-Type'); if (req.method === 'OPTIONS') return res.writeHead(204).end(); }
  if (pathname === '/health' || pathname === '/api/health') return json(res, 200, { ok: true, service: 'pmx-owner-control', time: new Date().toISOString() });
  if (pathname === '/api/auth' || pathname === '/api/state' || pathname === '/api/activity' || pathname === '/api/traffic') return api(req, res, pathname);
  if (ROUTES[pathname]) return serveFile(res, ROUTES[pathname]);
  const file = pathname.startsWith('/') ? pathname.slice(1) : pathname;
  if (!file || file.includes('..')) return send(res, 400, 'Bad request');
  return serveFile(res, file);
};
const server = http.createServer(requestHandler);
if (require.main === module) server.listen(PORT, () => console.log(`PMX Owner Control listening on http://localhost:${PORT}`));
module.exports = requestHandler;

const crypto = require('crypto');

const TYPES = new Set(['jobs','results','admit-cards','answer-keys','admissions','scholarships','syllabus']);
const PUBLIC_TYPES = new Set([...TYPES, 'categories']);
const OWNER = process.env.GITHUB_OWNER;
const REPO = process.env.GITHUB_REPO;
const BRANCH = process.env.GITHUB_BRANCH || 'main';
const TOKEN = process.env.GITHUB_TOKEN;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD;
const SESSION_SECRET = process.env.SESSION_SECRET;
const SITE_ORIGIN = (process.env.SITE_ORIGIN || 'https://bharti.webshakti.net.in').replace(/\/$/, '');
const FRONTEND_ORIGIN = process.env.FRONTEND_ORIGIN || SITE_ORIGIN;

function send(res, status, data) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(data));
}
function b64(s) { return Buffer.from(s).toString('base64url'); }
function sign(payload) { return crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url'); }
function makeSession() {
  const payload = b64(JSON.stringify({ exp: Date.now() + 8 * 60 * 60 * 1000, role: 'admin' }));
  return payload + '.' + sign(payload);
}
function validSession(req) {
  const cookies = Object.fromEntries((req.headers.cookie || '').split(';').map(x => x.trim().split('=').map(decodeURIComponent)).filter(x => x.length === 2));
  const token = cookies.bharti_admin || '';
  const [payload, signature] = token.split('.');
  if (!payload || !signature) return false;
  const expected = sign(payload);
  const a = Buffer.from(signature), b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return false;
  try { const p = JSON.parse(Buffer.from(payload, 'base64url').toString()); return p.role === 'admin' && p.exp > Date.now(); } catch { return false; }
}
async function body(req) {
  const chunks = []; for await (const c of req) chunks.push(c);
  const raw = Buffer.concat(chunks).toString('utf8');
  if (raw.length > 1_000_000) throw new Error('Request body too large (1 MB maximum).');
  return raw ? JSON.parse(raw) : {};
}
function githubHeaders() { return { 'Authorization': `Bearer ${TOKEN}`, 'Accept': 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'Content-Type': 'application/json' }; }
function filePath(type) { return `data/${type}.json`; }
async function githubGet(type) {
  const url = `https://api.github.com/repos/${OWNER}/${REPO}/contents/${filePath(type)}?ref=${encodeURIComponent(BRANCH)}`;
  const r = await fetch(url, { headers: githubHeaders() });
  if (!r.ok) throw new Error(`GitHub read failed (${r.status}) for ${type}.`);
  const f = await r.json();
  const decoded = Buffer.from(f.content.replace(/\n/g, ''), 'base64').toString('utf8');
  return { items: JSON.parse(decoded), sha: f.sha };
}
async function githubSave(type, items, sha, message) {
  const url = `https://api.github.com/repos/${OWNER}/${REPO}/contents/${filePath(type)}`;
  const content = Buffer.from(JSON.stringify(items, null, 2) + '\n').toString('base64');
  const r = await fetch(url, { method: 'PUT', headers: githubHeaders(), body: JSON.stringify({ message, content, sha, branch: BRANCH }) });
  const data = await r.json();
  if (!r.ok) throw new Error(data.message || `GitHub save failed (${r.status}).`);
  return data.commit && data.commit.sha;
}
function slugify(s) {
  return String(s || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 90);
}
function validateItem(item, type) {
  if (!item || typeof item !== 'object' || Array.isArray(item)) throw new Error('Record must be a JSON object.');
  if (!item.title || !String(item.title).trim()) throw new Error('Title is required.');
  item.slug = slugify(item.slug || item.title);
  if (!item.slug) throw new Error('A valid English URL slug is required.');
  item.id = item.id || `${type.slice(0, -1)}-${item.slug}`;
  item.publishedDate = item.publishedDate || new Date().toISOString().slice(0,10);
  item.updatedDate = new Date().toISOString().slice(0,10);
  item.status = item.status || 'Active';
  item.demo = false;
  return item;
}
module.exports = async (req, res) => {
  const origin = req.headers.origin || '';
  if (origin === FRONTEND_ORIGIN || origin === SITE_ORIGIN) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Credentials', 'true');
  }
  if (req.method === 'OPTIONS') { res.statusCode = 204; return res.end(); }
  if (!OWNER || !REPO || !TOKEN || !ADMIN_PASSWORD || !SESSION_SECRET) return send(res, 500, { error: 'Backend environment variables are incomplete. See README.' });
  const url = new URL(req.url, 'https://backend.invalid');
  const parts = url.pathname.replace(/^\/+|\/+$/g, '').split('/');
  try {
    // Public read-only API: /api/public/jobs, /api/public/results, etc.
    if (parts[1] === 'public' && req.method === 'GET') {
      const type = parts[2]; if (!PUBLIC_TYPES.has(type)) return send(res, 404, { error: 'Unknown content type.' });
      const { items } = await githubGet(type);
      return send(res, 200, { success: true, type, count: items.length, items });
    }
    if (parts[1] === 'health' && req.method === 'GET') return send(res, 200, { success: true, service: 'BHARTI API', branch: BRANCH });
    if (parts[1] === 'auth' && parts[2] === 'login' && req.method === 'POST') {
      const input = await body(req);
      if (!input.password || input.password !== ADMIN_PASSWORD) return send(res, 401, { error: 'Incorrect admin password.' });
      res.setHeader('Set-Cookie', `bharti_admin=${encodeURIComponent(makeSession())}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=28800`);
      return send(res, 200, { success: true, message: 'Logged in for 8 hours.' });
    }
    if (parts[1] === 'auth' && parts[2] === 'logout' && req.method === 'POST') {
      res.setHeader('Set-Cookie', 'bharti_admin=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0');
      return send(res, 200, { success: true });
    }
    if (parts[1] === 'auth' && parts[2] === 'me' && req.method === 'GET') return send(res, 200, { authenticated: validSession(req) });
    if (parts[1] !== 'admin' || !validSession(req)) return send(res, 401, { error: 'Admin login required.' });

    // Admin list / save / delete: /api/admin/items?type=jobs&id=job-slug
    if (parts[2] === 'items') {
      const type = url.searchParams.get('type');
      if (!TYPES.has(type)) return send(res, 400, { error: 'Valid type query is required.' });
      const { items, sha } = await githubGet(type);
      if (req.method === 'GET') return send(res, 200, { success: true, type, count: items.length, items });
      if (req.method === 'POST' || req.method === 'PUT') {
        const input = await body(req);
        const item = validateItem(input.item || input, type);
        const index = items.findIndex(x => x.slug === item.slug || x.id === item.id);
        if (req.method === 'POST' && index !== -1) return send(res, 409, { error: 'This slug already exists. Use edit instead.' });
        if (req.method === 'PUT' && index === -1) return send(res, 404, { error: 'Record not found to update.' });
        if (index >= 0) items[index] = item; else items.unshift(item);
        const commit = await githubSave(type, items, sha, `${index >= 0 ? 'Update' : 'Add'} ${type}: ${item.slug}`);
        return send(res, 200, { success: true, action: index >= 0 ? 'updated' : 'created', item, commit, message: 'Saved to GitHub. The website rebuild workflow will publish the page and refresh sitemap.xml.' });
      }
      if (req.method === 'DELETE') {
        const id = url.searchParams.get('id'); if (!id) return send(res, 400, { error: 'id query is required.' });
        const index = items.findIndex(x => x.slug === id || x.id === id);
        if (index < 0) return send(res, 404, { error: 'Record not found.' });
        items[index].status = 'Closed';
        items[index].archived = true;
        items[index].updatedDate = new Date().toISOString().slice(0,10);
        const archived = items[index];
        const commit = await githubSave(type, items, sha, `Archive ${type}: ${archived.slug}`);
        return send(res, 200, { success: true, archived: archived.slug, commit, message: 'Entry archived (status Closed). Existing URL is preserved; GitHub Actions will rebuild the page and sitemap.' });
      }
    }
    return send(res, 404, { error: 'API route not found.' });
  } catch (e) { return send(res, 500, { error: e.message || 'Unexpected server error.' }); }
};

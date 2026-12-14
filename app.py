import os, json, base64, re, secrets
from datetime import timedelta
from functools import wraps
from flask import Flask, request, jsonify, session, render_template, make_response
import requests

app = Flask(__name__)
app.secret_key = os.environ.get('SESSION_SECRET', '')
_cookie_secure = os.environ.get('COOKIE_SECURE', 'true').lower() == 'true'
_cookie_samesite = os.environ.get('COOKIE_SAMESITE', 'None')
if not _cookie_secure and _cookie_samesite.lower() == 'none':
    # Browsers reject SameSite=None cookies that are not Secure (breaks login on http://localhost)
    _cookie_samesite = 'Lax'
app.config.update(
    SESSION_COOKIE_HTTPONLY=True,
    SESSION_COOKIE_SECURE=_cookie_secure,
    SESSION_COOKIE_SAMESITE=_cookie_samesite,
    PERMANENT_SESSION_LIFETIME=timedelta(hours=8),
    MAX_CONTENT_LENGTH=2 * 1024 * 1024,
)

OWNER = os.environ.get('GITHUB_OWNER', 'umesh-kumar-meghwal')
REPO = os.environ.get('GITHUB_REPO', 'bharti')
BRANCH = os.environ.get('GITHUB_BRANCH', 'main')
TOKEN = os.environ.get('GITHUB_TOKEN', '')
ADMIN_PASSWORD = os.environ.get('ADMIN_PASSWORD', '')
FRONTEND_ORIGIN = os.environ.get('FRONTEND_ORIGIN', 'https://bharti.webshakti.net.in').rstrip('/')
API_TYPES = {'jobs', 'results', 'admit-cards', 'answer-keys', 'admissions', 'scholarships', 'syllabus'}


def gh_headers():
    if not TOKEN:
        raise RuntimeError('GITHUB_TOKEN environment variable is missing')
    return {'Authorization': f'Bearer {TOKEN}', 'Accept': 'application/vnd.github+json',
            'X-GitHub-Api-Version': '2022-11-28'}


def gh_url(path):
    return f'https://api.github.com/repos/{OWNER}/{REPO}/contents/{path}'


def read_data(kind):
    if kind not in API_TYPES and kind != 'categories':
        raise ValueError('Unsupported data type')
    r = requests.get(gh_url(f'data/{kind}.json'), headers=gh_headers(), params={'ref': BRANCH}, timeout=20)
    if r.status_code == 404:
        return []
    r.raise_for_status()
    payload = r.json()
    raw = base64.b64decode(payload['content']).decode('utf-8-sig')
    data = json.loads(raw)
    if not isinstance(data, list):
        raise ValueError(f'data/{kind}.json must contain a JSON array')
    return data


def write_data(kind, items, message):
    if kind not in API_TYPES:
        raise ValueError('Unsupported data type')
    path = f'data/{kind}.json'
    r = requests.get(gh_url(path), headers=gh_headers(), params={'ref': BRANCH}, timeout=20)
    sha = r.json().get('sha') if r.status_code == 200 else None
    if r.status_code not in (200, 404):
        r.raise_for_status()
    content = json.dumps(items, ensure_ascii=False, indent=2) + '\n'
    body = {'message': message, 'content': base64.b64encode(content.encode()).decode(), 'branch': BRANCH}
    if sha:
        body['sha'] = sha
    saved = requests.put(gh_url(path), headers=gh_headers(), json=body, timeout=30)
    if saved.status_code not in (200, 201):
        try: detail = saved.json().get('message', saved.text)
        except Exception: detail = saved.text
        raise RuntimeError(f'GitHub save failed ({saved.status_code}): {detail}')
    return saved.json().get('commit', {}).get('html_url')


def api_error(message, code=400):
    return jsonify({'ok': False, 'error': str(message)}), code


def admin_required(fn):
    @wraps(fn)
    def wrapped(*args, **kwargs):
        if not session.get('admin'):
            return api_error('Admin login required', 401)
        return fn(*args, **kwargs)
    return wrapped


@app.after_request
def cors(response):
    response.headers.setdefault('X-Content-Type-Options', 'nosniff')
    origin = request.headers.get('Origin', '')
    if origin == FRONTEND_ORIGIN or origin == request.host_url.rstrip('/'):
        response.headers['Access-Control-Allow-Origin'] = origin
        response.headers['Access-Control-Allow-Credentials'] = 'true'
        response.headers['Vary'] = 'Origin'
    response.headers['Access-Control-Allow-Headers'] = 'Content-Type, Accept'
    response.headers['Access-Control-Allow-Methods'] = 'GET, POST, PUT, DELETE, OPTIONS'
    return response


@app.route('/api/<path:_path>', methods=['OPTIONS'])
def options(_path):
    return ('', 204)


@app.get('/')
def root():
    return jsonify({'name': 'BHARTI Flask API', 'status': 'ok', 'admin': '/admin'})


@app.get('/api/health')
def health():
    return jsonify({'ok': True, 'service': 'bharti-flask-api', 'githubConfigured': bool(TOKEN)})


@app.get('/admin')
def admin_page():
    resp = make_response(render_template('admin.html'))
    resp.headers['Cache-Control'] = 'no-store'
    resp.headers['X-Robots-Tag'] = 'noindex, nofollow'
    return resp


@app.get('/api/public/<kind>')
def public_items(kind):
    if kind not in API_TYPES and kind != 'categories':
        return api_error('Unknown content type', 404)
    try:
        items = read_data(kind)
        items = [x for x in items if kind == 'categories' or (
            isinstance(x, dict) and str(x.get('status') or '').lower() not in ('closed', 'archived'))]
        return jsonify({'ok': True, 'type': kind, 'items': items})
    except Exception as e:
        app.logger.exception('Public data read failed')
        return api_error(e, 502)


@app.post('/api/auth/login')
def login():
    if not ADMIN_PASSWORD or not app.secret_key:
        return api_error('Server admin secrets are not configured', 503)
    data = request.get_json(silent=True) or {}
    supplied = str(data.get('password', ''))
    if not secrets.compare_digest(supplied, ADMIN_PASSWORD):
        return api_error('Incorrect password', 401)
    session.clear(); session['admin'] = True; session.permanent = True
    return jsonify({'ok': True, 'authenticated': True})


@app.post('/api/auth/logout')
def logout():
    session.clear()
    return jsonify({'ok': True})


@app.get('/api/auth/me')
def me():
    return jsonify({'ok': True, 'authenticated': bool(session.get('admin'))})


@app.get('/api/admin/items')
@admin_required
def admin_list():
    kind = request.args.get('type', 'jobs')
    if kind not in API_TYPES: return api_error('Unknown content type', 400)
    try: return jsonify({'ok': True, 'items': read_data(kind)})
    except Exception as e: return api_error(e, 502)


def make_slug(item):
    slug = str(item.get('slug') or '').strip().lower()
    if not slug:
        slug = re.sub(r'[^a-z0-9]+', '-', str(item.get('title', '')).lower()).strip('-')
    if not re.fullmatch(r'[a-z0-9]+(?:-[a-z0-9]+)*', slug):
        raise ValueError('Slug में केवल English letters, numbers और hyphen रखें')
    return slug


@app.route('/api/admin/items', methods=['POST', 'PUT', 'DELETE'])
@admin_required
def admin_save():
    kind = request.args.get('type', 'jobs')
    if kind not in API_TYPES: return api_error('Unknown content type', 400)
    try:
        items = read_data(kind)
        if request.method == 'DELETE':
            target = request.args.get('id', '')
            mode = request.args.get('mode', 'archive')
            if mode == 'permanent':
                kept = [row for row in items if not (str(row.get('slug')) == target or str(row.get('id')) == target)]
                if len(kept) == len(items): return api_error('Record not found', 404)
                commit = write_data(kind, kept, f'BHARTI: delete {kind} {target}')
                return jsonify({'ok': True, 'message': 'Record permanently deleted from data', 'commit': commit})
            found = False
            for row in items:
                if str(row.get('slug')) == target or str(row.get('id')) == target:
                    row['status'] = 'Closed'; row['archived'] = True; found = True
            if not found: return api_error('Record not found', 404)
            commit = write_data(kind, items, f'BHARTI: archive {kind} {target}')
            return jsonify({'ok': True, 'message': 'Record archived; URL is preserved', 'commit': commit})
        body = request.get_json(silent=True) or {}
        item = body.get('item')
        if not isinstance(item, dict) or not item.get('title'):
            return api_error('item object and title are required')
        item = dict(item)
        item['slug'] = make_slug(item)
        if str(item.get('status', '')).lower() != 'closed':
            item.pop('archived', None)   # restored / re-opened records are no longer archived
        item.setdefault('id', f'{kind[:-1] if kind.endswith("s") else kind}-{item["slug"]}')
        if request.method == 'POST':
            if any(x.get('slug') == item['slug'] for x in items):
                return api_error('This slug already exists. Use edit instead.', 409)
            items.insert(0, item)
            action = 'add'
        else:
            old_slug = str(body.get('oldSlug') or item['slug'])
            idx = next((i for i, x in enumerate(items) if x.get('slug') == old_slug), None)
            if idx is None: return api_error('Record not found', 404)
            items[idx] = item
            action = 'update'
        commit = write_data(kind, items, f'BHARTI: {action} {kind} {item["slug"]}')
        return jsonify({'ok': True, 'item': item, 'commit': commit})
    except ValueError as e: return api_error(e)
    except Exception as e:
        app.logger.exception('Admin save failed')
        return api_error(e, 502)


if __name__ == '__main__':
    port = int(os.environ.get('PORT', '5000'))
    app.run(host='0.0.0.0', port=port, debug=False)

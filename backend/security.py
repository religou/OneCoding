import hashlib
import hmac
import secrets

from . import config, db

ROLE_LABELS = {
    'admin': '系统管理员',
    'study_manager': '研究管理员',
    'coder': '编码员',
    'reviewer': '复核员',
    'medical_reviewer': '医学审核员',
    'sponsor_approver': '申办方审批人',
    'read_only': '只读用户',
}


def hash_password(password):
    salt = secrets.token_hex(16)
    digest = hashlib.scrypt(str(password).encode('utf-8'), salt=bytes.fromhex(salt), n=16384, r=8, p=1, dklen=64)
    return f'scrypt${salt}${digest.hex()}'


def verify_password(password, stored):
    if not stored or not isinstance(stored, str):
        return False
    parts = stored.split('$')
    if len(parts) != 3 or parts[0] != 'scrypt':
        return False
    try:
        salt = bytes.fromhex(parts[1])
        expected = bytes.fromhex(parts[2])
    except ValueError:
        return False
    actual = hashlib.scrypt(str(password).encode('utf-8'), salt=salt, n=16384, r=8, p=1, dklen=64)
    return hmac.compare_digest(expected, actual)


def create_session(user_id):
    token = secrets.token_hex(32)
    created = db.now()
    expires = db.now_offset(config.app_config()['session_hours'] * 3600)
    db.execute(
        'INSERT INTO sessions (token, user_id, expires_at, created_at) VALUES (%s, %s, %s, %s)',
        (token, user_id, expires, created),
    )
    return {'token': token, 'expires': expires}


def destroy_session(token):
    if token:
        db.execute('DELETE FROM sessions WHERE token = %s', (token,))


def _session_user(request):
    token = request.cookies.get('oc_session')
    if not token:
        return None
    row = db.query_one(
        """
        SELECT s.token, s.expires_at, u.id, u.tenant_id, u.username, u.display_name, u.role, u.active,
               t.name AS tenant_name
        FROM sessions s
        JOIN users u ON u.id = s.user_id
        JOIN tenants t ON t.id = u.tenant_id
        WHERE s.token = %s
        """,
        (token,),
    )
    if not row:
        return None
    if row['expires_at'] < db.now() or not row['active']:
        destroy_session(token)
        return None
    return {
        'id': row['id'],
        'tenantId': row['tenant_id'],
        'tenantName': row['tenant_name'],
        'username': row['username'],
        'displayName': row['display_name'],
        'role': row['role'],
        'roleLabel': ROLE_LABELS.get(row['role'], row['role']),
        'sessionToken': row['token'],
    }


def get_user_from_request(request):
    return _session_user(request)


def set_session_cookie(response, token, expires, max_age):
    response.set_cookie(
        'oc_session',
        token,
        max_age=max_age,
        httponly=True,
        samesite='Lax',
        path='/',
        secure=config.app_config()['cookie_secure'],
    )


def clear_session_cookie(response):
    response.set_cookie(
        'oc_session',
        '',
        max_age=0,
        httponly=True,
        samesite='Lax',
        path='/',
        secure=config.app_config()['cookie_secure'],
    )


def verify_user_password(user_id, password):
    row = db.query_one('SELECT password_hash, active FROM users WHERE id = %s', (user_id,))
    if not row or not row['active']:
        return False
    return verify_password(password, row['password_hash'])


def public_user(user):
    return {
        'id': user['id'],
        'tenantId': user['tenantId'],
        'tenantName': user['tenantName'],
        'username': user['username'],
        'displayName': user['displayName'],
        'role': user['role'],
        'roleLabel': user['roleLabel'],
    }

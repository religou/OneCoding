import base64
import hmac
import random
import secrets

from . import db

CODE_LENGTH = 4
TTL_SECONDS = 300
ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'
_rng = random.SystemRandom()

_CHAR_COLORS = ['#1d39c4', '#0958d9', '#10239e', '#274bdb', '#0b3a8c', '#2f54eb']
_NOISE_COLORS = ['#b8c9ee', '#c9d8f7', '#d5e2ff', '#a9bdea']


def _render_svg(code):
    width, height = 120, 36
    lines = []
    for _ in range(5):
        x1 = _rng.randint(0, width // 2)
        y1 = _rng.randint(2, height - 2)
        x2 = _rng.randint(width // 2, width)
        y2 = _rng.randint(2, height - 2)
        lines.append(
            f'<line x1="{x1}" y1="{y1}" x2="{x2}" y2="{y2}" '
            f'stroke="{_rng.choice(_NOISE_COLORS)}" stroke-width="{_rng.uniform(1, 2)}" '
            f'stroke-linecap="round" opacity="0.85"/>'
        )
    for _ in range(18):
        cx = _rng.randint(0, width)
        cy = _rng.randint(0, height)
        lines.append(
            f'<circle cx="{cx}" cy="{cy}" r="{_rng.uniform(0.6, 1.4)}" '
            f'fill="{_rng.choice(_NOISE_COLORS)}" opacity="0.9"/>'
        )
    step = (width - 20) / CODE_LENGTH
    for idx, ch in enumerate(code):
        x = 10 + step * idx + step / 2 + _rng.uniform(-3, 3)
        y = height / 2 + 7 + _rng.uniform(-3, 3)
        size = _rng.randint(23, 27)
        angle = _rng.randint(-22, 22)
        lines.append(
            f'<text x="{x:.1f}" y="{y:.1f}" transform="rotate({angle} {x:.1f} {y - 7:.1f})" '
            f'font-family="Verdana, Arial, sans-serif" font-size="{size}" font-weight="700" '
            f'fill="{_rng.choice(_CHAR_COLORS)}">{ch}</text>'
        )
    svg = (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{width}" height="{height}" '
        f'viewBox="0 0 {width} {height}">'
        f'<rect width="{width}" height="{height}" rx="6" fill="#f5f8ff" '
        f'stroke="#d6e4ff" stroke-width="1"/>'
        + ''.join(lines)
        + '</svg>'
    )
    return base64.b64encode(svg.encode('utf-8')).decode('ascii')


def create_challenge(ip=''):
    now = db.now()
    db.execute('DELETE FROM captcha_challenges WHERE expires_at < %s', (now,))
    code = ''.join(_rng.choice(ALPHABET) for _ in range(CODE_LENGTH))
    captcha_id = secrets.token_hex(16)
    db.execute(
        'INSERT INTO captcha_challenges (id, code, ip, created_at, expires_at) VALUES (%s, %s, %s, %s, %s)',
        (captcha_id, code, str(ip or '')[:120], now, db.now_offset(TTL_SECONDS)),
    )
    return {
        'captchaId': captcha_id,
        'image': f'data:image/svg+xml;base64,{_render_svg(code)}',
    }


def verify_and_consume(captcha_id, captcha_code):
    cid = str(captcha_id or '').strip()
    code = str(captcha_code or '').strip().upper()
    if not cid or len(cid) > 64:
        return False
    now = db.now()
    consumed = db.execute_rowcount(
        'UPDATE captcha_challenges SET consumed_at = %s '
        'WHERE id = %s AND consumed_at IS NULL AND expires_at > %s',
        (now, cid, now),
    )
    if consumed != 1:
        return False
    row = db.query_one('SELECT code FROM captcha_challenges WHERE id = %s', (cid,))
    if not row or len(code) != CODE_LENGTH:
        return False
    return hmac.compare_digest(str(row['code']).upper(), code)

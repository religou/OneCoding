import os
import re
from urllib.parse import unquote, urlparse


def _env_bool(name, default=False):
    value = os.environ.get(name)
    if value is None:
        return default
    return value.strip().lower() in ('1', 'true', 'yes', 'on')


def db_config():
    url = os.environ.get('ONECODING_DATABASE_URL') or os.environ.get('DATABASE_URL') or ''
    host = os.environ.get('ONECODING_DB_HOST', '127.0.0.1')
    port = int(os.environ.get('ONECODING_DB_PORT', '3306'))
    user = os.environ.get('ONECODING_DB_USER', 'root')
    password = os.environ.get('ONECODING_DB_PASSWORD', '')
    name = os.environ.get('ONECODING_DB_NAME', 'onecoding')
    if url:
        parsed = urlparse(url)
        if parsed.scheme not in ('mysql', 'mysql+pymysql'):
            raise ValueError('仅支持 mysql:// 或 mysql+pymysql:// 数据库连接串')
        host = parsed.hostname or host
        port = parsed.port or port
        user = unquote(parsed.username or user)
        password = unquote(parsed.password or '')
        name = parsed.path.lstrip('/') or name
    if not re.fullmatch(r'[A-Za-z0-9_]+', name):
        raise ValueError('数据库名称只能包含字母、数字和下划线')
    return {
        'host': host,
        'port': port,
        'user': user,
        'password': password,
        'name': name,
    }


def app_config():
    return {
        'host': os.environ.get('HOST', '0.0.0.0'),
        'port': int(os.environ.get('PORT', '3000')),
        'cookie_secure': _env_bool('ONECODING_COOKIE_SECURE', False),
        'secret_key': os.environ.get('ONECODING_SECRET_KEY', 'onecoding-local-secret-change-me'),
        'session_hours': int(os.environ.get('ONECODING_SESSION_HOURS', '12')),
        'max_body_bytes': 3 * 1024 * 1024,
    }

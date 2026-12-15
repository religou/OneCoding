import threading
from contextlib import contextmanager
from datetime import datetime, timezone

import pymysql
import pymysql.cursors
from flask import g, has_app_context

from . import config

_tls = threading.local()

SCHEMA = [
    """
    CREATE TABLE IF NOT EXISTS settings (
      setting_key VARCHAR(100) PRIMARY KEY,
      value TEXT NOT NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    """,
    """
    CREATE TABLE IF NOT EXISTS tenants (
      id BIGINT AUTO_INCREMENT PRIMARY KEY,
      name VARCHAR(255) NOT NULL,
      created_at VARCHAR(32) NOT NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    """,
    """
    CREATE TABLE IF NOT EXISTS users (
      id BIGINT AUTO_INCREMENT PRIMARY KEY,
      tenant_id BIGINT NOT NULL,
      username VARCHAR(100) NOT NULL,
      password_hash VARCHAR(255) NOT NULL,
      display_name VARCHAR(255) NOT NULL,
      role VARCHAR(40) NOT NULL,
      active TINYINT NOT NULL DEFAULT 1,
      created_at VARCHAR(32) NOT NULL,
      UNIQUE KEY uk_users_username (username),
      KEY idx_users_tenant (tenant_id),
      CONSTRAINT fk_users_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    """,
    """
    CREATE TABLE IF NOT EXISTS sessions (
      token VARCHAR(128) PRIMARY KEY,
      user_id BIGINT NOT NULL,
      expires_at VARCHAR(32) NOT NULL,
      created_at VARCHAR(32) NOT NULL,
      KEY idx_sessions_user (user_id),
      CONSTRAINT fk_sessions_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    """,
    """
    CREATE TABLE IF NOT EXISTS captcha_challenges (
      id VARCHAR(64) PRIMARY KEY,
      code VARCHAR(8) NOT NULL,
      ip VARCHAR(120),
      created_at VARCHAR(32) NOT NULL,
      expires_at VARCHAR(32) NOT NULL,
      consumed_at VARCHAR(32),
      KEY idx_captcha_expires (expires_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    """,
    """
    CREATE TABLE IF NOT EXISTS dictionaries (
      id BIGINT AUTO_INCREMENT PRIMARY KEY,
      tenant_id BIGINT NOT NULL,
      type VARCHAR(20) NOT NULL,
      version VARCHAR(80) NOT NULL,
      language VARCHAR(40) NOT NULL,
      name VARCHAR(255) NOT NULL,
      source VARCHAR(255),
      created_by BIGINT NULL,
      is_demo TINYINT NOT NULL DEFAULT 0,
      created_at VARCHAR(32) NOT NULL,
      KEY idx_dictionaries_tenant (tenant_id),
      CONSTRAINT fk_dictionaries_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    """,
    """
    CREATE TABLE IF NOT EXISTS meddra_terms (
      id BIGINT AUTO_INCREMENT PRIMARY KEY,
      dict_id BIGINT NOT NULL,
      llt_code VARCHAR(40) NOT NULL,
      llt_name VARCHAR(255) NOT NULL,
      llt_name_zh VARCHAR(255),
      llt_currency TINYINT NOT NULL DEFAULT 1,
      pt_code VARCHAR(40) NOT NULL,
      pt_name VARCHAR(255) NOT NULL,
      pt_name_zh VARCHAR(255),
      pt_definition TEXT,
      hlt_code VARCHAR(40),
      hlt_name VARCHAR(255),
      hlt_name_zh VARCHAR(255),
      hlgt_code VARCHAR(40),
      hlgt_name VARCHAR(255),
      hlgt_name_zh VARCHAR(255),
      primary_soc_code VARCHAR(40),
      primary_soc_name VARCHAR(255),
      primary_soc_name_zh VARCHAR(255),
      soc_abbrev VARCHAR(80),
      soc_paths_json JSON NOT NULL,
      UNIQUE KEY uk_meddra_dict_llt (dict_id, llt_code),
      KEY idx_meddra_dict (dict_id),
      CONSTRAINT fk_meddra_dict FOREIGN KEY (dict_id) REFERENCES dictionaries(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    """,
    """
    CREATE TABLE IF NOT EXISTS whodrug_drugs (
      id BIGINT AUTO_INCREMENT PRIMARY KEY,
      dict_id BIGINT NOT NULL,
      drug_code VARCHAR(40) NOT NULL,
      mpid VARCHAR(40),
      drug_name VARCHAR(255) NOT NULL,
      drug_name_zh VARCHAR(255),
      ingredient VARCHAR(255),
      ingredient_zh VARCHAR(255),
      atc_code VARCHAR(40),
      atc_name VARCHAR(255),
      atc_levels_json JSON NOT NULL,
      dosage_form VARCHAR(120),
      dosage_form_zh VARCHAR(120),
      route VARCHAR(120),
      route_zh VARCHAR(120),
      specification VARCHAR(120),
      company VARCHAR(255),
      country VARCHAR(80),
      herb_flag TINYINT NOT NULL DEFAULT 0,
      UNIQUE KEY uk_whodrug_dict_code (dict_id, drug_code),
      KEY idx_whodrug_dict (dict_id),
      CONSTRAINT fk_whodrug_dict FOREIGN KEY (dict_id) REFERENCES dictionaries(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    """,
    """
    CREATE TABLE IF NOT EXISTS smqs (
      id BIGINT AUTO_INCREMENT PRIMARY KEY,
      dict_id BIGINT NOT NULL,
      code VARCHAR(60) NOT NULL,
      name VARCHAR(255) NOT NULL,
      name_zh VARCHAR(255),
      pt_codes_json JSON NOT NULL,
      UNIQUE KEY uk_smq_dict_code (dict_id, code),
      CONSTRAINT fk_smq_dict FOREIGN KEY (dict_id) REFERENCES dictionaries(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    """,
    """
    CREATE TABLE IF NOT EXISTS studies (
      id BIGINT AUTO_INCREMENT PRIMARY KEY,
      tenant_id BIGINT NOT NULL,
      code VARCHAR(100) NOT NULL,
      name VARCHAR(255) NOT NULL,
      sponsor VARCHAR(255),
      meddra_dict_id BIGINT,
      whodrug_dict_id BIGINT,
      review_level VARCHAR(60) NOT NULL DEFAULT 'coder_reviewer',
      status VARCHAR(30) NOT NULL DEFAULT 'active',
      ai_mode VARCHAR(30) NOT NULL DEFAULT 'suggestion',
      auto_threshold DOUBLE,
      created_by BIGINT,
      created_at VARCHAR(32) NOT NULL,
      UNIQUE KEY uk_studies_code (code),
      KEY idx_studies_tenant (tenant_id),
      CONSTRAINT fk_studies_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    """,
    """
    CREATE TABLE IF NOT EXISTS synonyms (
      id BIGINT AUTO_INCREMENT PRIMARY KEY,
      tenant_id BIGINT NOT NULL,
      scope_type VARCHAR(20) NOT NULL DEFAULT 'global',
      study_id BIGINT,
      source_text VARCHAR(255) NOT NULL,
      normalized_text VARCHAR(255) NOT NULL,
      dict_type VARCHAR(20) NOT NULL,
      target_code VARCHAR(40) NOT NULL,
      target_name VARCHAR(255),
      language VARCHAR(10) NOT NULL DEFAULT 'zh',
      status VARCHAR(20) NOT NULL DEFAULT 'draft',
      version INT NOT NULL DEFAULT 1,
      created_by BIGINT,
      approved_by BIGINT,
      created_at VARCHAR(32) NOT NULL,
      approved_at VARCHAR(32),
      reason VARCHAR(500),
      KEY idx_synonyms_tenant (tenant_id, dict_type, status),
      KEY idx_synonyms_study (study_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    """,
    """
    CREATE TABLE IF NOT EXISTS terms (
      id BIGINT AUTO_INCREMENT PRIMARY KEY,
      tenant_id BIGINT NOT NULL,
      study_id BIGINT NOT NULL,
      form VARCHAR(20) NOT NULL,
      record_key VARCHAR(100) NOT NULL,
      verbatim VARCHAR(500) NOT NULL,
      normalized VARCHAR(500) NOT NULL,
      context_json JSON NOT NULL,
      status VARCHAR(20) NOT NULL DEFAULT 'pending',
      current_coding_id BIGINT,
      source VARCHAR(30),
      review_stage VARCHAR(20),
      created_at VARCHAR(32) NOT NULL,
      updated_at VARCHAR(32) NOT NULL,
      source_updated_at VARCHAR(32),
      UNIQUE KEY uk_terms_study_record (study_id, record_key),
      KEY idx_terms_study_status (study_id, status),
      CONSTRAINT fk_terms_study FOREIGN KEY (study_id) REFERENCES studies(id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    """,
    """
    CREATE TABLE IF NOT EXISTS codings (
      id BIGINT AUTO_INCREMENT PRIMARY KEY,
      term_id BIGINT NOT NULL,
      tenant_id BIGINT NOT NULL,
      study_id BIGINT NOT NULL,
      dict_type VARCHAR(20) NOT NULL,
      code VARCHAR(40) NOT NULL,
      name VARCHAR(255) NOT NULL,
      name_zh VARCHAR(255),
      pt_code VARCHAR(40),
      pt_name VARCHAR(255),
      soc_code VARCHAR(40),
      soc_name VARCHAR(255),
      atc_code VARCHAR(40),
      atc_name VARCHAR(255),
      payload_json JSON NOT NULL,
      source VARCHAR(30) NOT NULL,
      confidence DOUBLE,
      rationale TEXT,
      dict_id BIGINT,
      dict_version VARCHAR(80),
      model_version VARCHAR(120),
      synonym_version VARCHAR(40),
      status VARCHAR(20) NOT NULL DEFAULT 'active',
      created_by BIGINT,
      created_at VARCHAR(32) NOT NULL,
      review_status VARCHAR(30) NOT NULL DEFAULT 'pending',
      reviewed_by BIGINT,
      reviewed_at VARCHAR(32),
      review_comment TEXT,
      medical_reviewed_by BIGINT,
      medical_reviewed_at VARCHAR(32),
      sponsor_approved_by BIGINT,
      sponsor_approved_at VARCHAR(32),
      invalidated_at VARCHAR(32),
      invalid_reason VARCHAR(500),
      KEY idx_codings_term (term_id),
      KEY idx_codings_study (study_id),
      CONSTRAINT fk_codings_term FOREIGN KEY (term_id) REFERENCES terms(id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    """,
    """
    CREATE TABLE IF NOT EXISTS term_suggestions (
      id BIGINT AUTO_INCREMENT PRIMARY KEY,
      term_id BIGINT NOT NULL,
      status VARCHAR(20) NOT NULL DEFAULT 'none',
      suggestions_json JSON,
      top_code VARCHAR(40),
      top_name VARCHAR(255),
      top_confidence DOUBLE,
      top_reasoning TEXT,
      source VARCHAR(30),
      model_version VARCHAR(120),
      generated_at VARCHAR(32),
      expires_at VARCHAR(32),
      error TEXT,
      UNIQUE KEY uk_suggestions_term (term_id),
      CONSTRAINT fk_suggestions_term FOREIGN KEY (term_id) REFERENCES terms(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    """,
    """
    CREATE TABLE IF NOT EXISTS queries (
      id BIGINT AUTO_INCREMENT PRIMARY KEY,
      tenant_id BIGINT NOT NULL,
      study_id BIGINT NOT NULL,
      term_id BIGINT NOT NULL,
      query_no VARCHAR(30),
      query_type VARCHAR(100) NOT NULL,
      reason_code VARCHAR(100),
      message TEXT NOT NULL,
      status VARCHAR(20) NOT NULL DEFAULT 'open',
      created_by BIGINT,
      created_at VARCHAR(32) NOT NULL,
      answer_text TEXT,
      answered_by BIGINT,
      answered_at VARCHAR(32),
      closed_by BIGINT,
      closed_at VARCHAR(32),
      close_comment TEXT,
      KEY idx_queries_study (study_id, status),
      KEY idx_queries_term (term_id),
      CONSTRAINT fk_queries_term FOREIGN KEY (term_id) REFERENCES terms(id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    """,
    """
    CREATE TABLE IF NOT EXISTS audit_log (
      id BIGINT AUTO_INCREMENT PRIMARY KEY,
      tenant_id BIGINT,
      study_id BIGINT,
      actor_id BIGINT,
      actor_name VARCHAR(255),
      action VARCHAR(100) NOT NULL,
      entity_type VARCHAR(60),
      entity_id VARCHAR(100),
      before_json LONGTEXT,
      after_json LONGTEXT,
      reason TEXT,
      ip VARCHAR(120),
      created_at VARCHAR(32) NOT NULL,
      prev_hash VARCHAR(64) NOT NULL,
      hash VARCHAR(64) NOT NULL,
      KEY idx_audit_tenant (tenant_id, study_id, id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    """,
    """
    CREATE TABLE IF NOT EXISTS e_signatures (
      id BIGINT AUTO_INCREMENT PRIMARY KEY,
      tenant_id BIGINT,
      user_id BIGINT,
      user_name VARCHAR(255),
      entity_type VARCHAR(60),
      entity_id VARCHAR(100),
      meaning VARCHAR(120) NOT NULL,
      signed_at VARCHAR(32) NOT NULL,
      record_hash VARCHAR(64),
      auth_method VARCHAR(60),
      KEY idx_esig_entity (entity_type, entity_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    """,
    """
    CREATE TABLE IF NOT EXISTS ai_calls (
      id BIGINT AUTO_INCREMENT PRIMARY KEY,
      tenant_id BIGINT,
      study_id BIGINT,
      term_id BIGINT,
      provider VARCHAR(100),
      model VARCHAR(120),
      prompt_version VARCHAR(60),
      input_summary TEXT,
      output_json MEDIUMTEXT,
      latency_ms INT,
      ok TINYINT NOT NULL DEFAULT 1,
      error TEXT,
      created_at VARCHAR(32) NOT NULL,
      KEY idx_ai_calls_study (study_id, id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    """,
]


def utcnow():
    return datetime.now(timezone.utc).replace(tzinfo=None, microsecond=0)


def now():
    """所有时间统一以 UTC ISO-8601（毫秒）字符串存储，保证审计哈希与接口格式稳定。"""
    return utcnow().strftime('%Y-%m-%dT%H:%M:%S.') + '000Z'


def now_offset(seconds):
    from datetime import timedelta
    dt = datetime.now(timezone.utc).replace(tzinfo=None, microsecond=0) + timedelta(seconds=seconds)
    return dt.strftime('%Y-%m-%dT%H:%M:%S.') + '000Z'


def connect(with_database=True):
    cfg = config.db_config()
    kwargs = {
        'host': cfg['host'],
        'port': cfg['port'],
        'user': cfg['user'],
        'password': cfg['password'],
        'charset': 'utf8mb4',
        'autocommit': True,
        'cursorclass': pymysql.cursors.DictCursor,
        'connect_timeout': 8,
        'read_timeout': 60,
        'write_timeout': 60,
    }
    if with_database:
        kwargs['database'] = cfg['name']
    return pymysql.connect(**kwargs)


def ensure_database():
    cfg = config.db_config()
    try:
        conn = connect(with_database=True)
        conn.close()
        return
    except pymysql.err.OperationalError as err:
        if not err.args or err.args[0] != 1049:
            raise
    admin = connect(with_database=False)
    try:
        with admin.cursor() as cur:
            cur.execute(
                f"CREATE DATABASE IF NOT EXISTS `{cfg['name']}` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci"
            )
    finally:
        admin.close()


def _ensure_append_only_triggers(conn):
    with conn.cursor() as cur:
        for name, event in (('audit_log_no_update', 'UPDATE'), ('audit_log_no_delete', 'DELETE')):
            cur.execute(
                "SELECT COUNT(*) AS c FROM information_schema.TRIGGERS "
                "WHERE TRIGGER_SCHEMA = DATABASE() AND TRIGGER_NAME = %s",
                (name,),
            )
            exists = cur.fetchone()['c'] > 0
            if not exists:
                cur.execute(
                    f"CREATE TRIGGER {name} BEFORE {event} ON audit_log FOR EACH ROW "
                    "SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'audit_log is append-only'"
                )


def init_schema():
    ensure_database()
    conn = connect()
    try:
        with conn.cursor() as cur:
            for statement in SCHEMA:
                cur.execute(statement)
            cur.execute("SHOW COLUMNS FROM dictionaries LIKE 'created_by'")
            if cur.fetchone() is None:
                cur.execute('ALTER TABLE dictionaries ADD COLUMN created_by BIGINT NULL AFTER source')
                cur.execute(
                    "UPDATE dictionaries SET created_by = "
                    "(SELECT id FROM users WHERE role = 'admin' ORDER BY id LIMIT 1) "
                    'WHERE created_by IS NULL'
                )
        _ensure_append_only_triggers(conn)
    finally:
        conn.close()


def get_conn():
    if has_app_context():
        conn = getattr(g, 'conn', None)
        if conn is not None:
            return conn
    conn = getattr(_tls, 'conn', None)
    if conn is None or not getattr(conn, 'open', False):
        conn = connect()
        _tls.conn = conn
    return conn


@contextmanager
def connection_scope():
    conn = connect()
    if has_app_context():
        g.conn = conn
    else:
        _tls.conn = conn
    try:
        yield conn
    finally:
        try:
            conn.close()
        finally:
            if has_app_context():
                if getattr(g, 'conn', None) is conn:
                    g.conn = None
            elif getattr(_tls, 'conn', None) is conn:
                _tls.conn = None


def query_all(sql, params=()):
    with get_conn().cursor() as cur:
        cur.execute(sql, params)
        return cur.fetchall()


def query_one(sql, params=()):
    with get_conn().cursor() as cur:
        cur.execute(sql, params)
        return cur.fetchone()


def execute(sql, params=()):
    with get_conn().cursor() as cur:
        cur.execute(sql, params)
        return cur.lastrowid


def execute_rowcount(sql, params=()):
    with get_conn().cursor() as cur:
        cur.execute(sql, params)
        return cur.rowcount


def _acquire_write_lock():
    row = query_one("SELECT GET_LOCK(%s, 20) AS locked", ('onecoding_write_lock',))
    if not row or row.get('locked') != 1:
        raise RuntimeError('无法获取数据库写锁，请稍后重试')


def _release_write_lock():
    try:
        query_one("SELECT RELEASE_LOCK(%s) AS released", ('onecoding_write_lock',))
    except Exception:
        pass


def in_tx():
    return getattr(_tls, 'tx_depth', 0) > 0


@contextmanager
def tx():
    conn = get_conn()
    depth = getattr(_tls, 'tx_depth', 0)
    if depth > 0:
        _tls.tx_depth = depth + 1
        try:
            yield conn
        finally:
            _tls.tx_depth = depth
        return
    _acquire_write_lock()
    conn.begin()
    _tls.tx_depth = 1
    try:
        yield conn
        conn.commit()
    except BaseException:
        conn.rollback()
        raise
    finally:
        _tls.tx_depth = 0
        _release_write_lock()

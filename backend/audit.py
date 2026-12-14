import hashlib
import json

from . import db


def _s(value):
    return '' if value is None else str(value)


def compute_audit_hash(prev_hash, row):
    payload = '|'.join([
        _s(prev_hash),
        _s(row.get('tenant_id')),
        _s(row.get('study_id')),
        _s(row.get('actor_id')),
        _s(row.get('actor_name')),
        _s(row.get('action')),
        _s(row.get('entity_type')),
        _s(row.get('entity_id')),
        _s(row.get('before_json')),
        _s(row.get('after_json')),
        _s(row.get('reason')),
        _s(row.get('ip')),
        _s(row.get('created_at')),
    ])
    return hashlib.sha256(payload.encode('utf-8')).hexdigest()


def append_audit(tenant_id=None, study_id=None, actor=None, action=None, entity_type=None,
                 entity_id=None, before=None, after=None, reason='', ip=''):
    lock_here = not db.in_tx()
    if lock_here:
        db._acquire_write_lock()
    try:
        last = db.query_one('SELECT hash FROM audit_log ORDER BY id DESC LIMIT 1')
        prev_hash = last['hash'] if last else 'GENESIS'
        created_at = db.now()
        before_json = json.dumps(before if before is not None else None, ensure_ascii=False)
        after_json = json.dumps(after if after is not None else None, ensure_ascii=False)
        actor_name = 'system'
        actor_id = None
        if actor:
            actor_id = actor.get('id')
            actor_name = actor.get('displayName') or actor.get('display_name') or actor.get('username') or 'system'
        row = {
            'tenant_id': tenant_id,
            'study_id': study_id,
            'actor_id': actor_id,
            'actor_name': actor_name,
            'action': action,
            'entity_type': entity_type,
            'entity_id': None if entity_id is None else str(entity_id),
            'before_json': before_json,
            'after_json': after_json,
            'reason': reason or '',
            'ip': ip or '',
            'created_at': created_at,
        }
        row_hash = compute_audit_hash(prev_hash, row)
        audit_id = db.execute(
            """
            INSERT INTO audit_log (tenant_id, study_id, actor_id, actor_name, action, entity_type, entity_id,
              before_json, after_json, reason, ip, created_at, prev_hash, hash)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
            """,
            (
                row['tenant_id'], row['study_id'], row['actor_id'], row['actor_name'], row['action'],
                row['entity_type'], row['entity_id'], row['before_json'], row['after_json'], row['reason'],
                row['ip'], row['created_at'], prev_hash, row_hash,
            ),
        )
        return {'id': audit_id, 'hash': row_hash, 'prevHash': prev_hash}
    finally:
        if lock_here:
            db._release_write_lock()


def verify_audit_chain(tenant_id=None):
    if tenant_id:
        rows = db.query_all('SELECT * FROM audit_log WHERE tenant_id = %s ORDER BY id ASC', (tenant_id,))
    else:
        rows = db.query_all('SELECT * FROM audit_log ORDER BY id ASC')
    prev = 'GENESIS'
    for row in rows:
        if row['prev_hash'] != prev:
            return {'valid': False, 'count': len(rows), 'brokenAt': row['id'], 'reason': 'prev_hash 不连续'}
        expected = compute_audit_hash(row['prev_hash'], row)
        if expected != row['hash']:
            return {'valid': False, 'count': len(rows), 'brokenAt': row['id'], 'reason': '记录哈希不匹配'}
        prev = row['hash']
    return {'valid': True, 'count': len(rows), 'headHash': prev}


def sign_record(tenant_id=None, user=None, entity_type=None, entity_id=None, meaning=None, record=None):
    signed_at = db.now()
    payload = record if record is not None else {
        'entityType': entity_type, 'entityId': entity_id, 'meaning': meaning, 'signedAt': signed_at
    }
    record_hash = hashlib.sha256(
        json.dumps(payload, ensure_ascii=False, separators=(',', ':')).encode('utf-8')
    ).hexdigest()
    sig_id = db.execute(
        """
        INSERT INTO e_signatures (tenant_id, user_id, user_name, entity_type, entity_id, meaning, signed_at, record_hash, auth_method)
        VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)
        """,
        (
            tenant_id, user.get('id'), user.get('displayName') or user.get('username'),
            entity_type, str(entity_id), meaning, signed_at, record_hash, 'password_reauth',
        ),
    )
    return {'id': sig_id, 'signedAt': signed_at, 'recordHash': record_hash}

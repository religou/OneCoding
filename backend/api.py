import csv
import io
import json
from datetime import datetime

from flask import Blueprint, Response, g, request
from werkzeug.exceptions import RequestEntityTooLarge

from . import audit as audit_mod
from . import captcha as captcha_mod
from . import config, db, engine, security

api_bp = Blueprint('api', __name__, url_prefix='/api')

REVIEW_LEVELS = {
    'single': [],
    'coder_reviewer': ['reviewer'],
    'coder_reviewer_medical': ['reviewer', 'medical'],
    'coder_reviewer_medical_sponsor': ['reviewer', 'medical', 'sponsor'],
}
FORMS = ['AE', 'MH', 'CM', 'CM_INDICATION']
FORM_LABELS = {'AE': '不良事件', 'MH': '既往病史', 'CM': '合并用药', 'CM_INDICATION': '合并用药适应症'}
STAGE_ROLE = {'reviewer': 'reviewer', 'medical': 'medical_reviewer', 'sponsor': 'sponsor_approver'}
STAGE_MEANING = {'reviewer': '复核批准', 'medical': '医学审核批准', 'sponsor': '申办方审批'}

CODING_READ_ROLES = ['admin', 'study_manager', 'coder', 'reviewer', 'medical_reviewer']
ALL_ROLES = ['admin', 'study_manager', 'coder', 'reviewer', 'medical_reviewer', 'sponsor_approver', 'read_only']


class HttpError(Exception):
    def __init__(self, status, message, extra=None):
        super().__init__(message)
        self.status = status
        self.message = message
        self.extra = extra or {}


def json_response(payload, status=200):
    return Response(
        json.dumps(payload, ensure_ascii=False),
        status=status,
        mimetype='application/json; charset=utf-8',
        headers={'Cache-Control': 'no-store'},
    )


def error_response(err):
    payload = {'ok': False, 'error': err.message}
    payload.update(err.extra)
    return json_response(payload, err.status)


def require_role(user, roles):
    if roles and user['role'] not in roles:
        raise HttpError(403, '当前角色无权执行该操作')


def review_stages(level):
    return REVIEW_LEVELS.get(level, REVIEW_LEVELS['coder_reviewer'])


def next_stage(level, current_stage):
    stages = review_stages(level)
    if current_stage not in stages:
        return None
    idx = stages.index(current_stage)
    return stages[idx + 1] if idx + 1 < len(stages) else 'done'


def client_ip():
    fwd = request.headers.get('X-Forwarded-For') or request.remote_addr or ''
    return str(fwd).split(',')[0].strip()


def current_user():
    if not hasattr(g, 'oc_user'):
        g.oc_user = security.get_user_from_request(request)
    return g.oc_user


def get_owned_study(user, study_id):
    study = db.query_one('SELECT * FROM studies WHERE id = %s AND tenant_id = %s', (int(study_id), user['tenantId']))
    if not study:
        raise HttpError(404, '研究不存在或无权访问')
    return study


def serialize_dict(dict_id):
    if not dict_id:
        return None
    d = db.query_one('SELECT id, type, version, language, name, source, is_demo FROM dictionaries WHERE id = %s', (dict_id,))
    if not d:
        return None
    return {
        'id': d['id'], 'type': d['type'], 'version': d['version'], 'language': d['language'],
        'name': d['name'], 'source': d['source'], 'isDemo': bool(d['is_demo']),
    }


def serialize_study(s):
    return {
        'id': s['id'], 'code': s['code'], 'name': s['name'], 'sponsor': s['sponsor'],
        'reviewLevel': s['review_level'], 'status': s['status'], 'aiMode': s['ai_mode'],
        'autoThreshold': s['auto_threshold'], 'meddra': serialize_dict(s['meddra_dict_id']),
        'whodrug': serialize_dict(s['whodrug_dict_id']), 'createdAt': s['created_at'],
    }


def user_name(user_id):
    if not user_id:
        return None
    u = db.query_one('SELECT display_name FROM users WHERE id = %s', (user_id,))
    return u['display_name'] if u else None


def summarize_coding(c):
    if not c:
        return None
    return {
        'id': c['id'], 'code': c['code'], 'name': c['name'], 'name_zh': c['name_zh'],
        'source': c['source'], 'status': c['status'], 'review_status': c['review_status'],
    }


def coding_summary(c):
    if not c:
        return None
    return {
        'id': c['id'], 'dictType': c['dict_type'], 'code': c['code'], 'name': c['name'], 'nameZh': c['name_zh'],
        'ptCode': c['pt_code'], 'ptName': c['pt_name'], 'socCode': c['soc_code'], 'socName': c['soc_name'],
        'atcCode': c['atc_code'], 'atcName': c['atc_name'], 'source': c['source'], 'confidence': c['confidence'],
        'rationale': c['rationale'], 'dictVersion': c['dict_version'], 'modelVersion': c['model_version'],
        'synonymVersion': c['synonym_version'], 'status': c['status'], 'reviewStatus': c['review_status'],
        'createdAt': c['created_at'], 'createdBy': c['created_by'], 'createdByName': user_name(c['created_by']),
        'reviewedBy': c['reviewed_by'], 'reviewedByName': user_name(c['reviewed_by']),
        'reviewedAt': c['reviewed_at'], 'reviewComment': c['review_comment'],
        'medicalReviewedBy': c['medical_reviewed_by'], 'medicalReviewedByName': user_name(c['medical_reviewed_by']),
        'medicalReviewedAt': c['medical_reviewed_at'],
        'sponsorApprovedBy': c['sponsor_approved_by'], 'sponsorApprovedByName': user_name(c['sponsor_approved_by']),
        'sponsorApprovedAt': c['sponsor_approved_at'],
        'invalidatedAt': c['invalidated_at'], 'invalidReason': c['invalid_reason'],
        'payload': engine.parse_json(c['payload_json'], None),
    }


def get_term_row(term_id, tenant_id):
    term = db.query_one('SELECT * FROM terms WHERE id = %s AND tenant_id = %s', (int(term_id), tenant_id))
    if not term:
        raise HttpError(404, '术语不存在或无权访问')
    return term


def term_detail(term, user):
    study = engine.get_study(term['study_id'])
    suggestion = engine.get_suggestion(term['id'])
    current_coding = None
    if term['current_coding_id']:
        current_coding = db.query_one('SELECT * FROM codings WHERE id = %s', (term['current_coding_id'],))
    queries = []
    for q in db.query_all(
        'SELECT q.*, u.display_name AS created_by_name FROM queries q '
        'LEFT JOIN users u ON u.id = q.created_by WHERE q.term_id = %s ORDER BY q.id DESC',
        (term['id'],),
    ):
        item = dict(q)
        item['createdByName'] = item.get('created_by_name')
        queries.append(item)
    stages = review_stages(study['review_level'])
    stage_role = STAGE_ROLE.get(term['review_stage'])
    actions = {
        'canCode': user['role'] in ('admin', 'study_manager', 'coder')
                   and term['status'] not in ('locked', 'queried', 'reviewed')
                   and study['status'] not in ('locked', 'closed', 'archived'),
        'canReview': term['status'] == 'coded' and bool(current_coding) and stage_role == user['role']
                     and current_coding['created_by'] != user['id'],
        'canQuery': user['role'] in CODING_READ_ROLES
                    and term['status'] not in ('locked', 'queried', 'invalid')
                    and study['status'] not in ('locked', 'closed', 'archived'),
        'reviewStage': term['review_stage'],
        'requiredReviewRole': stage_role,
        'reviewStages': stages,
    }
    return {
        'id': term['id'], 'studyId': term['study_id'], 'form': term['form'],
        'formLabel': FORM_LABELS.get(term['form'], term['form']),
        'recordKey': term['record_key'], 'verbatim': term['verbatim'], 'normalized': term['normalized'],
        'context': engine.parse_json(term['context_json'], {}), 'status': term['status'], 'source': term['source'],
        'reviewStage': term['review_stage'], 'createdAt': term['created_at'], 'updatedAt': term['updated_at'],
        'sourceUpdatedAt': term['source_updated_at'], 'study': serialize_study(study), 'suggestion': suggestion,
        'coding': coding_summary(current_coding), 'queries': queries, 'actions': actions, 'userRole': user['role'],
    }


def _term_filter_clause(study_id, filters=None):
    filters = filters or {}
    clauses = ['t.study_id = %s']
    params = [int(study_id)]
    if filters.get('status'):
        clauses.append('t.status = %s')
        params.append(filters['status'])
    if filters.get('form'):
        clauses.append('t.form = %s')
        params.append(filters['form'])
    if filters.get('q'):
        clauses.append('(t.verbatim LIKE %s OR t.record_key LIKE %s)')
        like = f"%{filters['q']}%"
        params.extend([like, like])
    return ' AND '.join(clauses), params


def count_terms(study_id, filters=None):
    where, params = _term_filter_clause(study_id, filters)
    row = db.query_one(f'SELECT COUNT(*) AS c FROM terms t WHERE {where}', tuple(params))
    return row['c'] if row else 0


def list_terms(study_id, filters=None, limit=None, offset=0):
    where, params = _term_filter_clause(study_id, filters)
    sql = f"""
        SELECT t.*, st.code AS study_code,
          s.status AS s_status, s.top_code AS s_top_code, s.top_name AS s_top_name,
          s.top_confidence AS s_top_confidence, s.source AS s_source, s.expires_at AS s_expires_at,
          s.error AS s_error, c.code AS c_code, c.name AS c_name, c.name_zh AS c_name_zh,
          c.source AS c_source, c.review_status AS c_review_status, c.reviewed_by AS c_reviewed_by,
          c.medical_reviewed_by AS c_medical_reviewed_by, c.sponsor_approved_by AS c_sponsor_approved_by,
          c.created_by AS c_created_by, c.dict_type AS c_dict_type, c.dict_version AS c_dict_version,
          c.pt_code AS c_pt_code, c.pt_name AS c_pt_name, c.soc_code AS c_soc_code, c.soc_name AS c_soc_name,
          c.payload_json AS c_payload_json, d.name AS c_dict_name, d.language AS c_dict_language,
          (SELECT q.message FROM queries q WHERE q.term_id = t.id ORDER BY q.id DESC LIMIT 1) AS latest_query_message
        FROM terms t
        JOIN studies st ON st.id = t.study_id
        LEFT JOIN term_suggestions s ON s.term_id = t.id
        LEFT JOIN codings c ON c.id = t.current_coding_id
        LEFT JOIN dictionaries d ON d.id = c.dict_id
        WHERE {where}
        ORDER BY CASE WHEN t.context_json LIKE %s THEN 0 ELSE 1 END,
          CASE t.status WHEN 'pending' THEN 0 WHEN 'returned' THEN 1 WHEN 'coded' THEN 2 ELSE 3 END, t.id
        """
    query_params = params + ['%"sae":true%']
    if limit is not None:
        sql += ' LIMIT %s OFFSET %s'
        query_params.extend([int(limit), int(offset)])
    rows = db.query_all(sql, tuple(query_params))
    result = []
    now = db.now()
    for r in rows:
        sug_status = r['s_status'] or 'none'
        if sug_status == 'ready' and r['s_expires_at'] and r['s_expires_at'] < now:
            sug_status = 'expired'
        coding = None
        if r['c_code']:
            payload = engine.parse_json(r['c_payload_json'], {}) if r['c_payload_json'] else {}
            coding = {
                'code': r['c_code'], 'name': r['c_name'], 'nameZh': r['c_name_zh'], 'source': r['c_source'],
                'reviewStatus': r['c_review_status'], 'createdBy': r['c_created_by'],
                'reviewedBy': r['c_reviewed_by'], 'medicalReviewedBy': r['c_medical_reviewed_by'],
                'sponsorApprovedBy': r['c_sponsor_approved_by'],
                'dictType': r['c_dict_type'], 'dictName': r['c_dict_name'],
                'dictVersion': r['c_dict_version'], 'dictLanguage': r['c_dict_language'],
                'lltName': payload.get('lltNameZh') or payload.get('lltName') or r['c_name_zh'] or r['c_name'],
                'lltCode': payload.get('lltCode') or r['c_code'],
                'ptName': payload.get('ptNameZh') or payload.get('ptName') or r['c_pt_name'],
                'ptCode': payload.get('ptCode') or r['c_pt_code'],
                'hltName': payload.get('hltNameZh') or payload.get('hltName'),
                'hltCode': payload.get('hltCode'),
                'hlgtName': payload.get('hlgtNameZh') or payload.get('hlgtName'),
                'hlgtCode': payload.get('hlgtCode'),
                'socName': payload.get('socNameZh') or payload.get('socName') or r['c_soc_name'],
                'socCode': payload.get('socCode') or r['c_soc_code'],
                'primarySocCode': payload.get('primarySocCode') or payload.get('socCode') or r['c_soc_code'],
            }
        result.append({
            'id': r['id'], 'recordKey': r['record_key'], 'form': r['form'],
            'formLabel': FORM_LABELS.get(r['form'], r['form']),
            'studyCode': r['study_code'],
            'verbatim': r['verbatim'], 'context': engine.parse_json(r['context_json'], {}),
            'status': r['status'], 'reviewStage': r['review_stage'], 'createdAt': r['created_at'],
            'updatedAt': r['updated_at'],
            'latestQueryMessage': r['latest_query_message'],
            'suggestion': {
                'status': sug_status, 'topCode': r['s_top_code'], 'topName': r['s_top_name'],
                'topConfidence': r['s_top_confidence'], 'source': r['s_source'], 'error': r['s_error'],
            },
            'coding': coding,
        })
    return result


def get_study_stats(study_id):
    status_rows = db.query_all('SELECT status, COUNT(*) AS c FROM terms WHERE study_id = %s GROUP BY status', (study_id,))
    by_status = {'pending': 0, 'coded': 0, 'reviewed': 0, 'locked': 0, 'returned': 0, 'queried': 0, 'on_hold': 0, 'invalid': 0}
    for r in status_rows:
        by_status[r['status']] = r['c']
    total = sum(by_status.values())
    open_queries = db.query_one("SELECT COUNT(*) AS c FROM queries WHERE study_id = %s AND status IN ('open','answered')", (study_id,))['c']
    total_queries = db.query_one('SELECT COUNT(*) AS c FROM queries WHERE study_id = %s', (study_id,))['c']
    coded_or_beyond = by_status['coded'] + by_status['reviewed'] + by_status['locked']
    coding_rows = db.query_all(
        """
        SELECT c.payload_json, c.dict_type, c.source FROM codings c
        JOIN terms t ON t.id = c.term_id AND t.current_coding_id = c.id
        WHERE t.study_id = %s AND c.status = 'active'
        """,
        (study_id,),
    )
    soc_map = {}
    source_map = {}
    for row in coding_rows:
        source_map[row['source']] = source_map.get(row['source'], 0) + 1
        if row['dict_type'] == 'meddra':
            payload = engine.parse_json(row['payload_json'], {})
            key = payload.get('socCode') or 'UNKNOWN'
            entry = soc_map.get(key) or {
                'code': key, 'name': payload.get('socName') or '未分类',
                'nameZh': payload.get('socNameZh') or payload.get('socName') or '未分类', 'count': 0,
            }
            entry['count'] += 1
            soc_map[key] = entry
    soc_distribution = sorted(soc_map.values(), key=lambda x: x['count'], reverse=True)
    source_distribution = sorted(
        [{'source': s, 'count': c} for s, c in source_map.items()], key=lambda x: x['count'], reverse=True
    )
    sug_rows = db.query_all(
        'SELECT s.source, COUNT(*) AS c FROM term_suggestions s JOIN terms t ON t.id = s.term_id '
        'WHERE t.study_id = %s GROUP BY s.source',
        (study_id,),
    )
    suggestion_sources = [{'source': r['source'] or 'none', 'count': r['c']} for r in sug_rows]
    recent_audit = db.query_all(
        'SELECT id, actor_name, action, entity_type, entity_id, reason, created_at, hash FROM audit_log '
        'WHERE study_id = %s ORDER BY id DESC LIMIT 8',
        (study_id,),
    )
    return {
        'total': total, 'byStatus': by_status, 'openQueries': open_queries, 'totalQueries': total_queries,
        'codedOrBeyond': coded_or_beyond,
        'codingCoverage': round((coded_or_beyond / total) * 100, 1) if total else 0,
        'socDistribution': soc_distribution, 'sourceDistribution': source_distribution,
        'suggestionSources': suggestion_sources, 'recentAudit': recent_audit,
    }


def parse_csv_rows(text):
    rows = []
    row = []
    cur = ''
    in_quotes = False
    s = '' if text is None else str(text)
    i = 0
    while i < len(s):
        ch = s[i]
        if in_quotes:
            if ch == '"':
                if i + 1 < len(s) and s[i + 1] == '"':
                    cur += '"'
                    i += 1
                else:
                    in_quotes = False
            else:
                cur += ch
        elif ch == '"':
            in_quotes = True
        elif ch == ',':
            row.append(cur)
            cur = ''
        elif ch == '\n':
            row.append(cur)
            rows.append(row)
            row = []
            cur = ''
        elif ch != '\r':
            cur += ch
        i += 1
    if cur != '' or row:
        row.append(cur)
        rows.append(row)
    return [r for r in rows if any(str(c).strip() != '' for c in r)]


def export_report(study, report_type):
    study_id = study['id']
    if report_type == 'coding':
        rows = db.query_all(
            """
            SELECT t.*, c.*, u1.display_name AS coded_by_name, u2.display_name AS reviewed_by_name
            FROM terms t LEFT JOIN codings c ON c.id = t.current_coding_id
            LEFT JOIN users u1 ON u1.id = c.created_by LEFT JOIN users u2 ON u2.id = c.reviewed_by
            WHERE t.study_id = %s ORDER BY t.id
            """,
            (study_id,),
        )
        columns = ['record_key', 'form', 'verbatim', 'status', 'review_stage', 'coding_source', 'dict_type', 'code', 'name', 'name_zh',
                   'pt_code', 'pt_name', 'soc_code', 'soc_name', 'atc_code', 'atc_name', 'confidence', 'dict_version', 'model_version',
                   'coded_by', 'coded_at', 'review_status', 'reviewed_by', 'reviewed_at', 'review_comment']
        out = []
        for r in rows:
            out.append([r['record_key'], r['form'], r['verbatim'], r['status'], r['review_stage'], r['source'], r['dict_type'],
                        r['code'], r['name'], r['name_zh'], r['pt_code'], r['pt_name'], r['soc_code'], r['soc_name'],
                        r['atc_code'], r['atc_name'], r['confidence'], r['dict_version'], r['model_version'],
                        r['coded_by_name'], r['created_at'], r['review_status'], r['reviewed_by_name'],
                        r['reviewed_at'], r['review_comment']])
        return f"{study['code']}_coding_results.csv", columns, out
    if report_type == 'unique':
        rows = db.query_all(
            """
            SELECT t.form, t.verbatim, COUNT(*) AS occurrences,
              (SELECT c.code FROM terms t2 JOIN codings c ON c.id = t2.current_coding_id
               WHERE t2.study_id = t.study_id AND t2.verbatim = t.verbatim AND c.status = 'active' ORDER BY t2.id DESC LIMIT 1) AS code,
              (SELECT c.name_zh FROM terms t2 JOIN codings c ON c.id = t2.current_coding_id
               WHERE t2.study_id = t.study_id AND t2.verbatim = t.verbatim AND c.status = 'active' ORDER BY t2.id DESC LIMIT 1) AS name_zh
            FROM terms t WHERE t.study_id = %s GROUP BY t.form, t.verbatim ORDER BY occurrences DESC, t.verbatim
            """,
            (study_id,),
        )
        return (
            f"{study['code']}_unique_terms.csv",
            ['form', 'verbatim', 'occurrences', 'latest_code', 'latest_name_zh'],
            [[r['form'], r['verbatim'], r['occurrences'], r['code'], r['name_zh']] for r in rows],
        )
    if report_type == 'queries':
        rows = db.query_all(
            'SELECT q.*, t.record_key, t.verbatim, t.form FROM queries q JOIN terms t ON t.id = q.term_id '
            'WHERE q.study_id = %s ORDER BY q.id',
            (study_id,),
        )
        return (
            f"{study['code']}_queries.csv",
            ['query_no', 'record_key', 'form', 'verbatim', 'query_type', 'reason_code', 'message', 'status', 'created_at',
             'answer_text', 'closed_at', 'close_comment'],
            [[r['query_no'], r['record_key'], r['form'], r['verbatim'], r['query_type'], r['reason_code'], r['message'],
              r['status'], r['created_at'], r['answer_text'], r['closed_at'], r['close_comment']] for r in rows],
        )
    if report_type == 'soc':
        stats = get_study_stats(study_id)
        return (
            f"{study['code']}_soc_distribution.csv",
            ['soc_code', 'soc_name', 'soc_name_zh', 'count'],
            [[r['code'], r['name'], r['nameZh'], r['count']] for r in stats['socDistribution']],
        )
    if report_type == 'audit':
        rows = db.query_all('SELECT * FROM audit_log WHERE study_id = %s ORDER BY id', (study_id,))
        return (
            f"{study['code']}_audit_trail.csv",
            ['id', 'created_at', 'actor_name', 'action', 'entity_type', 'entity_id', 'reason', 'before_json', 'after_json', 'prev_hash', 'hash'],
            [[r['id'], r['created_at'], r['actor_name'], r['action'], r['entity_type'], r['entity_id'], r['reason'],
              r['before_json'], r['after_json'], r['prev_hash'], r['hash']] for r in rows],
        )
    if report_type == 'synonyms':
        rows = db.query_all(
            """
            SELECT s.*, u1.display_name AS created_by_name, u2.display_name AS approved_by_name
            FROM synonyms s LEFT JOIN users u1 ON u1.id = s.created_by LEFT JOIN users u2 ON u2.id = s.approved_by
            WHERE s.tenant_id = %s AND (s.scope_type = 'global' OR s.study_id = %s) ORDER BY s.id
            """,
            (study['tenant_id'], study_id),
        )
        return (
            f"{study['code']}_synonyms.csv",
            ['id', 'scope_type', 'source_text', 'dict_type', 'target_code', 'target_name', 'status', 'version',
             'created_by', 'approved_by', 'created_at', 'approved_at', 'reason'],
            [[r['id'], r['scope_type'], r['source_text'], r['dict_type'], r['target_code'], r['target_name'],
              r['status'], r['version'], r['created_by_name'], r['approved_by_name'], r['created_at'],
              r['approved_at'], r['reason']] for r in rows],
        )
    raise HttpError(400, '不支持的导出类型')


def _csv_cell(v):
    if v is None:
        return ''
    if isinstance(v, (dict, list)):
        s = json.dumps(v, ensure_ascii=False)
    else:
        s = str(v)
    if any(ch in s for ch in '",\r\n'):
        return '"' + s.replace('"', '""') + '"'
    return s


def csv_response(filename, columns, rows):
    lines = [','.join(_csv_cell(c) for c in columns)]
    for row in rows:
        lines.append(','.join(_csv_cell(v) for v in row))
    body = '\ufeff' + '\r\n'.join(lines)
    return Response(
        body.encode('utf-8'),
        status=200,
        mimetype='text/csv; charset=utf-8',
        headers={
            'Content-Disposition': f'attachment; filename="{filename}"',
            'Cache-Control': 'no-store',
        },
    )


def body_json():
    return getattr(g, 'body', {}) or {}


@api_bp.before_request
def _before():
    if not hasattr(g, 'conn') or g.conn is None:
        g.conn = db.connect()
    if request.method in ('POST', 'PUT', 'PATCH'):
        raw = request.get_data(cache=False)
        if not raw:
            g.body = {}
        else:
            try:
                parsed = json.loads(raw.decode('utf-8'))
                g.body = parsed if isinstance(parsed, dict) else {}
            except Exception:
                raise HttpError(400, '请求体不是有效 JSON')
    else:
        g.body = {}


@api_bp.teardown_request
def _teardown(exc):
    conn = getattr(g, 'conn', None)
    if conn is not None:
        try:
            conn.close()
        except Exception:
            pass
        g.conn = None


@api_bp.route('/captcha', methods=['GET'])
def get_captcha():
    return json_response({'ok': True, **captcha_mod.create_challenge(client_ip())})


@api_bp.route('/login', methods=['POST'])
def login():
    body = body_json()
    if not captcha_mod.verify_and_consume(body.get('captchaId'), body.get('captchaCode')):
        raise HttpError(400, '验证码错误或已过期，请刷新后重试')
    username = str(body.get('username') or '').strip()
    password = str(body.get('password') or '')
    row = db.query_one(
        'SELECT u.*, t.name AS tenant_name FROM users u JOIN tenants t ON t.id = u.tenant_id WHERE u.username = %s',
        (username,),
    )
    if not row or not row['active'] or not security.verify_password(password, row['password_hash']):
        raise HttpError(401, '用户名或密码错误')
    session = security.create_session(row['id'])
    auth_user = {
        'id': row['id'], 'tenantId': row['tenant_id'], 'tenantName': row['tenant_name'],
        'username': row['username'], 'displayName': row['display_name'], 'role': row['role'],
        'roleLabel': security.ROLE_LABELS.get(row['role'], row['role']),
    }
    audit_mod.append_audit(tenant_id=row['tenant_id'], actor=auth_user, action='auth.login',
                           entity_type='user', entity_id=row['id'], ip=client_ip())
    max_age = config.app_config()['session_hours'] * 3600
    response = json_response({'ok': True, 'user': security.public_user(auth_user)})
    security.set_session_cookie(response, session['token'], session['expires'], max_age)
    return response


@api_bp.route('/logout', methods=['POST'])
def logout():
    user = current_user()
    if user:
        audit_mod.append_audit(tenant_id=user['tenantId'], actor=user, action='auth.logout',
                               entity_type='user', entity_id=user['id'], ip=client_ip())
        security.destroy_session(user['sessionToken'])
    response = json_response({'ok': True})
    security.clear_session_cookie(response)
    return response


@api_bp.route('/me', methods=['GET'])
def me():
    user = current_user()
    if not user:
        raise HttpError(401, '请先登录')
    studies = [serialize_study(s) for s in db.query_all(
        'SELECT * FROM studies WHERE tenant_id = %s ORDER BY id', (user['tenantId'],)
    )]
    return json_response({'ok': True, 'user': security.public_user(user), 'studies': studies})


def _require_user():
    user = current_user()
    if not user:
        raise HttpError(401, '请先登录')
    return user


@api_bp.route('/studies/<int:study_id>', methods=['GET'])
def study_get(study_id):
    user = _require_user()
    study = get_owned_study(user, study_id)
    return json_response({
        'ok': True, 'study': serialize_study(study), 'reviewLevels': list(REVIEW_LEVELS.keys()),
        'forms': [{'value': f, 'label': FORM_LABELS[f]} for f in FORMS],
    })


@api_bp.route('/studies/<int:study_id>', methods=['PUT'])
def study_update(study_id):
    user = _require_user()
    require_role(user, ['admin', 'study_manager'])
    study = get_owned_study(user, study_id)
    if study['status'] in ('locked', 'closed', 'archived'):
        raise HttpError(409, '已锁库/关闭/归档的研究不可直接修改配置')
    body = body_json()
    review_level = body.get('reviewLevel', study['review_level'])
    if review_level is None:
        review_level = study['review_level']
    ai_mode = body.get('aiMode', study['ai_mode'])
    if ai_mode is None:
        ai_mode = study['ai_mode']
    if review_level not in REVIEW_LEVELS:
        raise HttpError(400, '无效的复核层级')
    if ai_mode not in ('suggestion', 'shadow'):
        raise HttpError(400, '当前仅允许 suggestion 或 shadow 模式；自动编码须完成金标准验证后通过变更控制启用')
    before = {'reviewLevel': study['review_level'], 'aiMode': study['ai_mode']}
    db.execute('UPDATE studies SET review_level = %s, ai_mode = %s WHERE id = %s', (review_level, ai_mode, study['id']))
    audit_mod.append_audit(tenant_id=user['tenantId'], study_id=study['id'], actor=user, action='study.config_updated',
                           entity_type='study', entity_id=study['id'], before=before,
                           after={'reviewLevel': review_level, 'aiMode': ai_mode}, ip=client_ip())
    return json_response({'ok': True, 'study': serialize_study(engine.get_study(study['id']))})


@api_bp.route('/studies/<int:study_id>/summary', methods=['GET'])
def study_summary(study_id):
    user = _require_user()
    study = get_owned_study(user, study_id)
    return json_response({'ok': True, 'study': serialize_study(study), 'stats': get_study_stats(study['id'])})


@api_bp.route('/studies/<int:study_id>/lock', methods=['POST'])
def study_lock(study_id):
    user = _require_user()
    require_role(user, ['admin', 'study_manager'])
    study = get_owned_study(user, study_id)
    body = body_json()
    if study['status'] != 'active':
        raise HttpError(409, '仅进行中的研究可以锁库')
    if not security.verify_user_password(user['id'], body.get('password')):
        raise HttpError(403, '电子签名失败：密码验证未通过')
    blockers = []
    not_ready = db.query_one("SELECT COUNT(*) AS c FROM terms WHERE study_id = %s AND status NOT IN ('reviewed','locked')", (study['id'],))['c']
    if not_ready > 0:
        blockers.append(f'存在 {not_ready} 条未完成编码/复核的术语')
    open_q = db.query_one("SELECT COUNT(*) AS c FROM queries WHERE study_id = %s AND status IN ('open','answered')", (study['id'],))['c']
    if open_q > 0:
        blockers.append(f'存在 {open_q} 条未关闭的编码质疑')
    pending_suggestion = db.query_one("SELECT COUNT(*) AS c FROM terms WHERE study_id = %s AND status = 'pending'", (study['id'],))['c']
    if pending_suggestion > 0 and not_ready == 0:
        blockers.append(f'存在 {pending_suggestion} 条待编码术语')
    if blockers:
        raise HttpError(409, '锁库前检查未通过', {'blockers': blockers})
    term_count = db.query_one('SELECT COUNT(*) AS c FROM terms WHERE study_id = %s', (study['id'],))['c']
    with db.tx():
        db.execute("UPDATE studies SET status = 'locked' WHERE id = %s", (study['id'],))
        db.execute("UPDATE terms SET status = 'locked', updated_at = %s WHERE study_id = %s", (db.now(), study['id']))
        audit_mod.sign_record(tenant_id=user['tenantId'], user=user, entity_type='study', entity_id=study['id'],
                              meaning='研究锁库', record={'studyId': study['id'], 'termCount': term_count})
        audit_mod.append_audit(tenant_id=user['tenantId'], study_id=study['id'], actor=user, action='study.locked',
                               entity_type='study', entity_id=study['id'], before={'status': study['status']},
                               after={'status': 'locked', 'termCount': term_count},
                               reason=str(body.get('reason') or ''), ip=client_ip())
    return json_response({'ok': True, 'study': serialize_study(engine.get_study(study['id']))})


@api_bp.route('/studies/<int:study_id>/unlock', methods=['POST'])
def study_unlock(study_id):
    user = _require_user()
    require_role(user, ['admin', 'study_manager'])
    study = get_owned_study(user, study_id)
    body = body_json()
    if study['status'] != 'locked':
        raise HttpError(409, '仅已锁库研究可以解锁')
    if not security.verify_user_password(user['id'], body.get('password')):
        raise HttpError(403, '电子签名失败：密码验证未通过')
    reason = str(body.get('reason') or '').strip()
    if not reason:
        raise HttpError(400, '解锁必须填写理由')
    with db.tx():
        db.execute("UPDATE studies SET status = 'active' WHERE id = %s", (study['id'],))
        db.execute("UPDATE terms SET status = 'reviewed', updated_at = %s WHERE study_id = %s AND status = 'locked'",
                   (db.now(), study['id']))
        audit_mod.sign_record(tenant_id=user['tenantId'], user=user, entity_type='study', entity_id=study['id'],
                              meaning='研究解锁', record={'studyId': study['id'], 'reason': reason})
        audit_mod.append_audit(tenant_id=user['tenantId'], study_id=study['id'], actor=user, action='study.unlocked',
                               entity_type='study', entity_id=study['id'], before={'status': 'locked'},
                               after={'status': 'active'}, reason=reason, ip=client_ip())
    return json_response({'ok': True, 'study': serialize_study(engine.get_study(study['id']))})


@api_bp.route('/studies/<int:study_id>/terms', methods=['GET'])
def study_terms(study_id):
    user = _require_user()
    study = get_owned_study(user, study_id)
    filters = {
        'status': request.args.get('status', ''),
        'form': request.args.get('form', ''),
        'q': request.args.get('q', ''),
    }
    page_raw = request.args.get('page')
    page_size_raw = request.args.get('pageSize')
    if page_raw is not None or page_size_raw is not None:
        try:
            page = int(page_raw or 1)
            page_size = int(page_size_raw or 20)
        except (TypeError, ValueError):
            raise HttpError(400, '分页参数无效')
        if page < 1 or page_size < 1:
            raise HttpError(400, '分页参数无效')
        page_size = min(page_size, 100)
        total = count_terms(study['id'], filters)
        terms = list_terms(study['id'], filters, limit=page_size, offset=(page - 1) * page_size)
        return json_response({
            'ok': True, 'terms': terms, 'total': total, 'page': page, 'pageSize': page_size,
        })
    terms = list_terms(study['id'], filters)
    return json_response({'ok': True, 'terms': terms, 'total': len(terms)})


@api_bp.route('/studies/<int:study_id>/terms/import', methods=['POST'])
def study_terms_import(study_id):
    user = _require_user()
    require_role(user, ['admin', 'study_manager', 'coder'])
    study = get_owned_study(user, study_id)
    body = body_json()
    if study['status'] in ('locked', 'closed', 'archived'):
        raise HttpError(409, '研究已锁库/关闭，不可导入')
    raw_rows = []
    if isinstance(body.get('rows'), list):
        raw_rows = body.get('rows')
    else:
        parsed = parse_csv_rows(body.get('csv') or '')
        if not parsed:
            raise HttpError(400, '导入内容为空')
        first = str(parsed[0][0] or '').strip().lower()
        start = 1 if first in ('record_key', 'recordkey', 'key', '编号') else 0
        for r in parsed[start:]:
            raw_rows.append({
                'record_key': r[0] if len(r) > 0 else '',
                'form': r[1] if len(r) > 1 else '',
                'verbatim': r[2] if len(r) > 2 else '',
                'context': r[3] if len(r) > 3 else '',
            })
    errors = []
    valid = []
    seen = set()
    for idx, row in enumerate(raw_rows):
        line = idx + 1
        if not isinstance(row, dict):
            row = {}
        record_key = str(row.get('record_key') or row.get('recordKey') or '').strip()
        form = str(row.get('form') or '').strip().upper()
        verbatim = str(row.get('verbatim') or '').strip()
        if not record_key:
            errors.append({'row': line, 'message': 'record_key 不能为空'})
        if form not in FORMS:
            errors.append({'row': line, 'message': f"form 必须为 {'/'.join(FORMS)}"})
        if not verbatim:
            errors.append({'row': line, 'message': 'verbatim 不能为空'})
        if record_key and record_key in seen:
            errors.append({'row': line, 'message': f'record_key 文件内重复：{record_key}'})
        seen.add(record_key)
        ctx = {}
        raw_ctx = row.get('context')
        if isinstance(raw_ctx, str) and raw_ctx.strip():
            try:
                ctx = json.loads(raw_ctx)
                if not ctx or not isinstance(ctx, dict):
                    raise ValueError('context 须为 JSON 对象')
            except Exception as e:
                msg = str(e)
                if isinstance(e, json.JSONDecodeError):
                    msg = 'context 须为 JSON 对象' if not isinstance(ctx, dict) else msg
                errors.append({'row': line, 'message': f'context JSON 无效：{msg}'})
                ctx = {}
        elif isinstance(raw_ctx, dict):
            ctx = raw_ctx
        if record_key and db.query_one('SELECT id FROM terms WHERE study_id = %s AND record_key = %s', (study['id'], record_key)):
            errors.append({'row': line, 'message': f'record_key 已存在：{record_key}'})
        if record_key and form and verbatim and form in FORMS:
            valid.append({'recordKey': record_key, 'form': form, 'verbatim': verbatim, 'ctx': ctx})
    if errors:
        raise HttpError(422, '导入校验未通过，未产生任何入队数据', {'errors': errors})
    inserted_ids = []
    with db.tx():
        ts = db.now()
        for v in valid:
            new_id = db.execute(
                """
                INSERT INTO terms (tenant_id, study_id, form, record_key, verbatim, normalized, context_json,
                  status, created_at, updated_at)
                VALUES (%s, %s, %s, %s, %s, %s, %s, 'pending', %s, %s)
                """,
                (user['tenantId'], study['id'], v['form'], v['recordKey'], v['verbatim'],
                 engine.normalize_text(v['verbatim']), json.dumps(v['ctx'], ensure_ascii=False), ts, ts),
            )
            inserted_ids.append(new_id)
        audit_mod.append_audit(
            tenant_id=user['tenantId'], study_id=study['id'], actor=user, action='terms.imported',
            entity_type='study', entity_id=study['id'],
            after={'count': len(valid), 'recordKeys': [v['recordKey'] for v in valid]},
            reason='文件/批量导入', ip=client_ip(),
        )
    for new_id in inserted_ids:
        engine.enqueue_precode(new_id)
    return json_response({'ok': True, 'imported': len(inserted_ids), 'termIds': inserted_ids})


@api_bp.route('/terms/<int:term_id>', methods=['GET'])
def term_get(term_id):
    user = _require_user()
    term = get_term_row(term_id, user['tenantId'])
    return json_response({'ok': True, 'term': term_detail(term, user)})


@api_bp.route('/terms/<int:term_id>/precode', methods=['POST'])
def term_precode(term_id):
    user = _require_user()
    require_role(user, ['admin', 'study_manager', 'coder', 'reviewer', 'medical_reviewer'])
    term = get_term_row(term_id, user['tenantId'])
    if term['status'] == 'locked':
        raise HttpError(409, '已锁定术语不可重新预编码')
    engine.enqueue_precode(term['id'])
    audit_mod.append_audit(tenant_id=user['tenantId'], study_id=term['study_id'], actor=user,
                           action='suggestion.requested', entity_type='term', entity_id=term['id'], ip=client_ip())
    return json_response({'ok': True, 'status': 'processing'}, 202)


@api_bp.route('/terms/<int:term_id>/suggestion', methods=['GET'])
def term_suggestion(term_id):
    user = _require_user()
    term = get_term_row(term_id, user['tenantId'])
    return json_response({'ok': True, 'suggestion': engine.get_suggestion(term['id'])})


@api_bp.route('/terms/<int:term_id>/code', methods=['POST'])
def term_code(term_id):
    user = _require_user()
    require_role(user, ['admin', 'study_manager', 'coder'])
    term = get_term_row(term_id, user['tenantId'])
    study = engine.get_study(term['study_id'])
    body = body_json()
    if study['status'] in ('locked', 'closed', 'archived'):
        raise HttpError(409, '研究已锁库/关闭，不可编码')
    if term['status'] == 'locked':
        raise HttpError(409, '术语已锁定，不可修改')
    if term['status'] == 'queried':
        raise HttpError(409, '术语处于质疑中，请先关闭质疑后再编码')
    if term['status'] == 'reviewed':
        raise HttpError(409, '术语已完成复核，如需修改请由复核员退回')
    dict_type = engine.dict_type_for_form(term['form'])
    if body.get('dictType') and body.get('dictType') != dict_type:
        raise HttpError(400, '编码字典类型与表单不匹配')
    dict_id = engine.dict_id_for_study(study, term['form'])
    candidate = engine.resolve_candidate(dict_id, dict_type, str(body.get('code') or ''))
    if not candidate:
        raise HttpError(400, '所选编码不在绑定词典中')
    if not candidate.get('selectable'):
        raise HttpError(400, '非现行 LLT 不可用于新编码')

    existing = db.query_one('SELECT * FROM codings WHERE id = %s', (term['current_coding_id'],)) if term['current_coding_id'] else None
    override_reason = str(body.get('overrideReason') or '').strip()
    if existing and not override_reason:
        raise HttpError(400, '重新编码必须填写修改理由')

    sug = engine.get_suggestion(term['id'])
    source = 'manual'
    confidence = None
    rationale = str(body.get('rationale') or '').strip()
    if sug.get('status') == 'ready' and sug.get('topCode') == candidate['code']:
        if sug.get('source') == 'synonym':
            source = 'synonym'
            confidence = sug.get('topConfidence')
            if not rationale:
                rationale = sug.get('topReasoning')
        elif sug.get('source') == 'exact':
            source = 'exact'
            confidence = sug.get('topConfidence')
            if not rationale:
                rationale = sug.get('topReasoning')
        elif sug.get('source') == 'AI':
            source = 'ai'
            confidence = sug.get('topConfidence')
            if not rationale:
                rationale = sug.get('topReasoning')
        elif not rationale:
            rationale = sug.get('topReasoning') or '采纳启发式预编码建议'
    if not rationale:
        rationale = '人工检索选择'
    if override_reason:
        rationale = f'{rationale}；修改理由：{override_reason}'

    dictionary = db.query_one('SELECT * FROM dictionaries WHERE id = %s', (dict_id,))
    stages = review_stages(study['review_level'])
    ts = db.now()
    with db.tx():
        if existing:
            db.execute("UPDATE codings SET status = 'superseded' WHERE id = %s", (existing['id'],))
        coding_id = db.execute(
            """
            INSERT INTO codings (term_id, tenant_id, study_id, dict_type, code, name, name_zh, pt_code, pt_name,
              soc_code, soc_name, atc_code, atc_name, payload_json, source, confidence, rationale, dict_id,
              dict_version, model_version, synonym_version, status, created_by, created_at, review_status)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s,
              'active', %s, %s, %s)
            """,
            (
                term['id'], user['tenantId'], study['id'], dict_type, candidate['code'], candidate['name'],
                candidate.get('nameZh') or None, candidate.get('ptCode') or None, candidate.get('ptName') or None,
                candidate.get('socCode') or None, candidate.get('socName') or None,
                candidate.get('atcCode') or None, candidate.get('atcName') or None,
                json.dumps(candidate, ensure_ascii=False), source, confidence, rationale, dict_id,
                dictionary['version'] if dictionary else None,
                sug.get('modelVersion') if source == 'ai' else None,
                (engine.get_setting('cached_synonym_version') or 'v1') if source == 'synonym' else None,
                user['id'], ts, 'pending' if stages else 'approved',
            ),
        )
        final_status = 'coded' if stages else 'reviewed'
        db.execute(
            'UPDATE terms SET current_coding_id = %s, status = %s, review_stage = %s, source = %s, updated_at = %s WHERE id = %s',
            (coding_id, final_status, stages[0] if stages else 'done', source, ts, term['id']),
        )
        if not stages:
            db.execute("UPDATE codings SET reviewed_at = %s, review_comment = %s WHERE id = %s",
                       (ts, '单人编码模式（按研究配置免二级复核）', coding_id))
        audit_mod.append_audit(
            tenant_id=user['tenantId'], study_id=study['id'], actor=user,
            action='coding.revised' if existing else 'coding.created',
            entity_type='term', entity_id=term['id'], before=summarize_coding(existing),
            after={
                'codingId': coding_id, 'code': candidate['code'], 'name': candidate['name'],
                'nameZh': candidate.get('nameZh'), 'dictType': dict_type, 'source': source,
                'status': final_status, 'reviewStage': stages[0] if stages else 'done',
            },
            reason=override_reason or rationale, ip=client_ip(),
        )
    fresh = get_term_row(term['id'], user['tenantId'])
    return json_response({'ok': True, 'codingId': coding_id, 'term': term_detail(fresh, user)})


@api_bp.route('/terms/<int:term_id>/review', methods=['POST'])
def term_review(term_id):
    user = _require_user()
    require_role(user, ['reviewer', 'medical_reviewer', 'sponsor_approver'])
    term = get_term_row(term_id, user['tenantId'])
    study = engine.get_study(term['study_id'])
    body = body_json()
    if study['status'] in ('locked', 'closed', 'archived'):
        raise HttpError(409, '研究已锁库/关闭，不可复核')
    if term['status'] != 'coded':
        raise HttpError(409, '当前术语不在待复核状态')
    coding = db.query_one('SELECT * FROM codings WHERE id = %s', (term['current_coding_id'],)) if term['current_coding_id'] else None
    if not coding or coding['status'] != 'active':
        raise HttpError(409, '当前没有有效的编码记录')
    if not security.verify_user_password(user['id'], body.get('password')):
        raise HttpError(403, '电子签名失败：密码验证未通过')
    stage = term['review_stage']
    required_role = STAGE_ROLE.get(stage)
    if not required_role or user['role'] != required_role:
        raise HttpError(403, f"当前复核阶段为 {stage}，需要角色 {required_role or '未知'}")
    if stage == 'reviewer' and coding['created_by'] == user['id']:
        raise HttpError(403, '职责分离：不得复核自己提交的编码')
    decision = body.get('decision')
    if decision not in ('approve', 'return'):
        raise HttpError(400, 'decision 必须为 approve 或 return')

    ts = db.now()
    if decision == 'return':
        reason = str(body.get('reason') or body.get('comment') or '').strip()
        if not reason:
            raise HttpError(400, '退回必须填写理由')
        with db.tx():
            db.execute("UPDATE codings SET review_status = 'returned', review_comment = %s WHERE id = %s", (reason, coding['id']))
            db.execute("UPDATE terms SET status = 'returned', updated_at = %s WHERE id = %s", (ts, term['id']))
            audit_mod.sign_record(tenant_id=user['tenantId'], user=user, entity_type='coding', entity_id=coding['id'],
                                  meaning='退回修改', record={'codingId': coding['id'], 'termId': term['id'],
                                                            'decision': 'return', 'reason': reason})
            audit_mod.append_audit(
                tenant_id=user['tenantId'], study_id=study['id'], actor=user, action='coding.returned',
                entity_type='term', entity_id=term['id'], before=summarize_coding(coding),
                after={'status': 'returned'}, reason=reason, ip=client_ip(),
            )
        fresh = get_term_row(term['id'], user['tenantId'])
        return json_response({'ok': True, 'term': term_detail(fresh, user)})

    final_coding = dict(coding)
    new_code_raw = body.get('newCode')
    new_code = str(new_code_raw).strip() if new_code_raw is not None and str(new_code_raw).strip() != '' else None
    modified = bool(new_code and new_code != coding['code'])
    reason = str(body.get('reason') or body.get('comment') or '').strip()
    if modified:
        if not reason:
            raise HttpError(400, '修改编码必须填写理由')
        dict_type = engine.dict_type_for_form(term['form'])
        dict_id = engine.dict_id_for_study(study, term['form'])
        edited = engine.resolve_candidate(dict_id, dict_type, new_code)
        if not edited:
            raise HttpError(400, '修改后的编码不在绑定词典中')
        if not edited.get('selectable'):
            raise HttpError(400, '非现行 LLT 不可用于新编码')
        final_coding['code'] = edited['code']
        final_coding['name'] = edited['name']
        final_coding['name_zh'] = edited.get('nameZh') or None
        final_coding['pt_code'] = edited.get('ptCode') or None
        final_coding['pt_name'] = edited.get('ptName') or None
        final_coding['soc_code'] = edited.get('socCode') or None
        final_coding['soc_name'] = edited.get('socName') or None
        final_coding['atc_code'] = edited.get('atcCode') or None
        final_coding['atc_name'] = edited.get('atcName') or None
        final_coding['payload_json'] = json.dumps(edited, ensure_ascii=False)
        final_coding['source'] = 'manual'
        final_coding['rationale'] = f'复核修改：{reason}'
        final_coding['confidence'] = None

    nxt = next_stage(study['review_level'], stage)
    done = nxt == 'done' or not nxt
    after_stage = 'done' if done else nxt
    after_status = 'reviewed' if done else 'coded'
    with db.tx():
        if modified:
            db.execute(
                """
                UPDATE codings SET code = %s, name = %s, name_zh = %s, pt_code = %s, pt_name = %s,
                  soc_code = %s, soc_name = %s, atc_code = %s, atc_name = %s, payload_json = %s,
                  source = %s, rationale = %s, confidence = NULL WHERE id = %s
                """,
                (final_coding['code'], final_coding['name'], final_coding['name_zh'], final_coding['pt_code'],
                 final_coding['pt_name'], final_coding['soc_code'], final_coding['soc_name'],
                 final_coding['atc_code'], final_coding['atc_name'], final_coding['payload_json'],
                 final_coding['source'], final_coding['rationale'], coding['id']),
            )
        if stage == 'reviewer':
            db.execute(
                'UPDATE codings SET reviewed_by = %s, reviewed_at = %s, review_comment = %s, review_status = %s WHERE id = %s',
                (user['id'], ts, reason or None, 'approved' if done else 'reviewer_approved', coding['id']),
            )
        elif stage == 'medical':
            db.execute(
                'UPDATE codings SET medical_reviewed_by = %s, medical_reviewed_at = %s, review_status = %s WHERE id = %s',
                (user['id'], ts, 'approved' if done else 'medical_approved', coding['id']),
            )
        elif stage == 'sponsor':
            db.execute(
                'UPDATE codings SET sponsor_approved_by = %s, sponsor_approved_at = %s, review_status = %s WHERE id = %s',
                (user['id'], ts, 'approved' if done else 'sponsor_approved', coding['id']),
            )
        db.execute('UPDATE terms SET status = %s, review_stage = %s, updated_at = %s WHERE id = %s',
                   (after_status, after_stage, ts, term['id']))
        audit_mod.sign_record(
            tenant_id=user['tenantId'], user=user, entity_type='coding', entity_id=coding['id'],
            meaning=STAGE_MEANING.get(stage, stage),
            record={'codingId': coding['id'], 'termId': term['id'], 'code': final_coding['code'],
                    'stage': stage, 'decision': 'approve', 'modified': modified, 'reason': reason},
        )
        audit_mod.append_audit(
            tenant_id=user['tenantId'], study_id=study['id'], actor=user,
            action='coding.review_modified' if modified else 'coding.reviewed',
            entity_type='term', entity_id=term['id'], before=summarize_coding(coding),
            after={'codingId': coding['id'], 'code': final_coding['code'], 'name': final_coding['name'],
                   'stage': stage, 'nextStage': after_stage, 'status': after_status},
            reason=reason or STAGE_MEANING.get(stage) or '复核批准', ip=client_ip(),
        )
    fresh = get_term_row(term['id'], user['tenantId'])
    return json_response({'ok': True, 'term': term_detail(fresh, user)})


@api_bp.route('/terms/<int:term_id>/query', methods=['POST'])
def term_query(term_id):
    user = _require_user()
    require_role(user, CODING_READ_ROLES)
    term = get_term_row(term_id, user['tenantId'])
    study = engine.get_study(term['study_id'])
    body = body_json()
    if study['status'] in ('locked', 'closed', 'archived'):
        raise HttpError(409, '研究已锁库/关闭，不可发起质疑')
    if term['status'] in ('locked', 'queried'):
        raise HttpError(409, '术语已锁定或已处于质疑中')
    message = str(body.get('message') or '').strip()
    if not message:
        raise HttpError(400, '质疑内容不能为空')
    query_type = str(body.get('queryType') or '通用澄清').strip()
    reason_code = str(body.get('reasonCode') or '描述不清').strip()
    ts = db.now()
    with db.tx():
        query_id = db.execute(
            """
            INSERT INTO queries (tenant_id, study_id, term_id, query_type, reason_code, message, status, created_by, created_at)
            VALUES (%s, %s, %s, %s, %s, %s, 'open', %s, %s)
            """,
            (user['tenantId'], study['id'], term['id'], query_type, reason_code, message, user['id'], ts),
        )
        db.execute('UPDATE queries SET query_no = %s WHERE id = %s', (f'Q-{query_id:05d}', query_id))
        db.execute("UPDATE terms SET status = 'queried', updated_at = %s WHERE id = %s", (ts, term['id']))
        audit_mod.append_audit(
            tenant_id=user['tenantId'], study_id=study['id'], actor=user, action='query.created',
            entity_type='term', entity_id=term['id'], before={'status': term['status']},
            after={'status': 'queried', 'queryId': query_id, 'queryType': query_type,
                   'reasonCode': reason_code, 'message': message},
            reason=message, ip=client_ip(),
        )
    fresh = get_term_row(term['id'], user['tenantId'])
    return json_response({'ok': True, 'queryId': query_id, 'term': term_detail(fresh, user)})


@api_bp.route('/terms/<int:term_id>/assistant', methods=['POST'])
def term_assistant(term_id):
    user = _require_user()
    term = get_term_row(term_id, user['tenantId'])
    assistant = engine.assistant_for_term(term['id'], user)
    return json_response({'ok': True, 'assistant': assistant})


@api_bp.route('/studies/<int:study_id>/dictionary/search', methods=['GET'])
def dictionary_search_api(study_id):
    user = _require_user()
    study = get_owned_study(user, study_id)
    dict_type = request.args.get('dictType') or 'meddra'
    q = request.args.get('q') or ''
    dict_id = study['whodrug_dict_id'] if dict_type == 'whodrug' else study['meddra_dict_id']
    if not dict_id:
        raise HttpError(400, '研究未绑定对应词典')
    results = engine.dictionary_search(dict_id, dict_type, q, study, 30)
    return json_response({'ok': True, 'dict': serialize_dict(dict_id), 'dictType': dict_type, 'results': results})


@api_bp.route('/dictionaries', methods=['GET'])
def dictionaries_list():
    user = _require_user()
    require_role(user, ['admin'])
    rows = db.query_all(
        'SELECT d.*, t.name AS tenant_name, u.display_name AS creator_name '
        'FROM dictionaries d '
        'JOIN tenants t ON t.id = d.tenant_id '
        'LEFT JOIN users u ON u.id = d.created_by '
        'WHERE d.tenant_id = %s ORDER BY d.id',
        (user['tenantId'],),
    )
    dicts = []
    for d in rows:
        count = 0
        if d['type'] == 'meddra':
            count = db.query_one('SELECT COUNT(*) AS c FROM meddra_terms WHERE dict_id = %s', (d['id'],))['c']
        elif d['type'] == 'whodrug':
            count = db.query_one('SELECT COUNT(*) AS c FROM whodrug_drugs WHERE dict_id = %s', (d['id'],))['c']
        item = dict(d)
        item['is_demo'] = bool(item['is_demo'])
        item['creatorName'] = item.pop('creator_name', None) or '系统管理员'
        item['termCount'] = count
        dicts.append(item)
    return json_response({'ok': True, 'dictionaries': dicts})


@api_bp.route('/studies/<int:study_id>/queries', methods=['GET'])
def study_queries(study_id):
    user = _require_user()
    study = get_owned_study(user, study_id)
    status = request.args.get('status') or ''
    clauses = ['q.study_id = %s']
    params = [study['id']]
    if status:
        clauses.append('q.status = %s')
        params.append(status)
    rows = db.query_all(
        f"""
        SELECT q.*, t.record_key, t.verbatim, t.form,
          u1.display_name AS created_by_name, u2.display_name AS answered_by_name, u3.display_name AS closed_by_name
        FROM queries q JOIN terms t ON t.id = q.term_id
        LEFT JOIN users u1 ON u1.id = q.created_by LEFT JOIN users u2 ON u2.id = q.answered_by
        LEFT JOIN users u3 ON u3.id = q.closed_by
        WHERE {' AND '.join(clauses)}
        ORDER BY CASE q.status WHEN 'open' THEN 0 WHEN 'answered' THEN 1 ELSE 2 END, q.id DESC
        """,
        tuple(params),
    )
    return json_response({'ok': True, 'queries': rows})


@api_bp.route('/queries/<int:query_id>/answer', methods=['POST'])
def query_answer(query_id):
    user = _require_user()
    require_role(user, CODING_READ_ROLES)
    q = db.query_one('SELECT * FROM queries WHERE id = %s AND tenant_id = %s', (query_id, user['tenantId']))
    if not q:
        raise HttpError(404, '质疑不存在')
    if q['status'] not in ('open', 'answered'):
        raise HttpError(409, '当前质疑状态不可答复')
    body = body_json()
    answer = str(body.get('answer') or '').strip()
    if not answer:
        raise HttpError(400, '答复内容不能为空')
    ts = db.now()
    db.execute(
        "UPDATE queries SET answer_text = %s, answered_by = %s, answered_at = %s, status = 'answered' WHERE id = %s",
        (answer, user['id'], ts, q['id']),
    )
    audit_mod.append_audit(
        tenant_id=user['tenantId'], study_id=q['study_id'], actor=user, action='query.answered',
        entity_type='query', entity_id=q['id'], before={'status': q['status']},
        after={'status': 'answered', 'answer': answer}, reason='录入中心答复', ip=client_ip(),
    )
    return json_response({'ok': True})


@api_bp.route('/queries/<int:query_id>/close', methods=['POST'])
def query_close(query_id):
    user = _require_user()
    require_role(user, CODING_READ_ROLES)
    q = db.query_one('SELECT * FROM queries WHERE id = %s AND tenant_id = %s', (query_id, user['tenantId']))
    if not q:
        raise HttpError(404, '质疑不存在')
    if q['status'] not in ('open', 'answered'):
        raise HttpError(409, '当前质疑状态不可关闭')
    if q['status'] == 'open':
        raise HttpError(409, '请先录入中心答复，再关闭质疑')
    term = db.query_one('SELECT * FROM terms WHERE id = %s', (q['term_id'],))
    study = engine.get_study(term['study_id'])
    if study['status'] in ('locked', 'closed', 'archived'):
        raise HttpError(409, '研究已锁库/关闭，不可关闭质疑')
    body = body_json()
    comment = str(body.get('comment') or '').strip()
    new_verbatim = str(body.get('newVerbatim') or '').strip()
    ts = db.now()
    with db.tx():
        if term['current_coding_id']:
            coding = db.query_one('SELECT * FROM codings WHERE id = %s', (term['current_coding_id'],))
            if coding and coding['status'] == 'active':
                db.execute(
                    "UPDATE codings SET status = 'invalid', invalidated_at = %s, invalid_reason = %s WHERE id = %s",
                    (ts, '质疑答复修改源数据' if new_verbatim else '质疑关闭后重新编码', coding['id']),
                )
        db.execute(
            "UPDATE queries SET status = 'closed', closed_by = %s, closed_at = %s, close_comment = %s WHERE id = %s",
            (user['id'], ts, comment or None, q['id']),
        )
        if new_verbatim:
            db.execute(
                "UPDATE terms SET verbatim = %s, normalized = %s, current_coding_id = NULL, status = 'pending', "
                "review_stage = NULL, source = NULL, source_updated_at = %s, updated_at = %s WHERE id = %s",
                (new_verbatim, engine.normalize_text(new_verbatim), ts, ts, term['id']),
            )
        else:
            db.execute(
                "UPDATE terms SET current_coding_id = NULL, status = 'pending', review_stage = NULL, source = NULL, "
                "updated_at = %s WHERE id = %s",
                (ts, term['id']),
            )
        db.execute("UPDATE term_suggestions SET status = 'expired', generated_at = %s WHERE term_id = %s", (ts, term['id']))
        audit_mod.append_audit(
            tenant_id=user['tenantId'], study_id=study['id'], actor=user, action='query.closed',
            entity_type='query', entity_id=q['id'],
            before={'status': q['status'], 'termStatus': term['status'], 'verbatim': term['verbatim'],
                    'invalidatedCoding': term['current_coding_id'] or None},
            after={'status': 'closed', 'termStatus': 'pending', 'verbatim': new_verbatim or term['verbatim'],
                   'requiresRecode': True},
            reason=comment or '质疑关闭', ip=client_ip(),
        )
    engine.enqueue_precode(term['id'])
    fresh = get_term_row(term['id'], user['tenantId'])
    return json_response({'ok': True, 'term': term_detail(fresh, user)})


@api_bp.route('/studies/<int:study_id>/synonyms', methods=['GET'])
def study_synonyms(study_id):
    user = _require_user()
    study = get_owned_study(user, study_id)
    status = request.args.get('status') or ''
    clauses = ["s.tenant_id = %s AND (s.scope_type = 'global' OR s.study_id = %s)"]
    params = [user['tenantId'], study['id']]
    if status:
        clauses.append('s.status = %s')
        params.append(status)
    rows = db.query_all(
        f"""
        SELECT s.*, u1.display_name AS created_by_name, u2.display_name AS approved_by_name
        FROM synonyms s LEFT JOIN users u1 ON u1.id = s.created_by LEFT JOIN users u2 ON u2.id = s.approved_by
        WHERE {' AND '.join(clauses)}
        ORDER BY CASE s.status WHEN 'draft' THEN 0 WHEN 'active' THEN 1 ELSE 2 END, s.id DESC
        """,
        tuple(params),
    )
    dicts = {}
    for r in rows:
        if r['dict_type'] not in dicts:
            dicts[r['dict_type']] = serialize_dict(study['whodrug_dict_id'] if r['dict_type'] == 'whodrug' else study['meddra_dict_id'])
    return json_response({'ok': True, 'synonyms': rows, 'dicts': dicts})


@api_bp.route('/studies/<int:study_id>/synonyms', methods=['POST'])
def study_synonym_create(study_id):
    user = _require_user()
    require_role(user, CODING_READ_ROLES)
    study = get_owned_study(user, study_id)
    body = body_json()
    if study['status'] in ('locked', 'closed', 'archived'):
        raise HttpError(409, '研究已锁库/关闭，不可维护同义词')
    scope_type = 'study' if body.get('scopeType') == 'study' else 'global'
    dict_type = 'whodrug' if body.get('dictType') == 'whodrug' else 'meddra'
    source_text = str(body.get('sourceText') or '').strip()
    if not source_text:
        raise HttpError(400, '同义词原文不能为空')
    dict_id = study['whodrug_dict_id'] if dict_type == 'whodrug' else study['meddra_dict_id']
    candidate = engine.resolve_candidate(dict_id, dict_type, str(body.get('targetCode') or '').strip())
    if not candidate:
        raise HttpError(400, '目标编码不在绑定词典中')
    if not candidate.get('selectable'):
        raise HttpError(400, '目标编码为非现行/不可用术语')
    scope_study = study['id'] if scope_type == 'study' else None
    norm = engine.normalize_text(source_text)
    if scope_study is not None:
        dup = db.query_one(
            "SELECT * FROM synonyms WHERE tenant_id = %s AND dict_type = %s AND status IN ('draft','active') "
            "AND scope_type = %s AND study_id = %s AND normalized_text = %s",
            (user['tenantId'], dict_type, scope_type, scope_study, norm),
        )
    else:
        dup = db.query_one(
            "SELECT * FROM synonyms WHERE tenant_id = %s AND dict_type = %s AND status IN ('draft','active') "
            "AND scope_type = %s AND study_id IS NULL AND normalized_text = %s",
            (user['tenantId'], dict_type, scope_type, norm),
        )
    if dup:
        raise HttpError(409, f"同范围内已存在相同原文的同义词（状态：{dup['status']}）")
    ts = db.now()
    target_name = candidate.get('nameZh') or candidate['name']
    syn_id = db.execute(
        """
        INSERT INTO synonyms (tenant_id, scope_type, study_id, source_text, normalized_text, dict_type,
          target_code, target_name, language, status, version, created_by, created_at, reason)
        VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, 'draft', 1, %s, %s, %s)
        """,
        (user['tenantId'], scope_type, scope_study, source_text, norm, dict_type, candidate['code'],
         target_name, str(body.get('language') or 'zh'), user['id'], ts, str(body.get('reason') or '').strip()),
    )
    audit_mod.append_audit(
        tenant_id=user['tenantId'], study_id=study['id'], actor=user, action='synonym.created',
        entity_type='synonym', entity_id=syn_id,
        after={'scopeType': scope_type, 'sourceText': source_text, 'dictType': dict_type,
               'targetCode': candidate['code'], 'targetName': target_name, 'status': 'draft'},
        reason=str(body.get('reason') or ''), ip=client_ip(),
    )
    return json_response({'ok': True, 'id': syn_id})


@api_bp.route('/synonyms/<int:synonym_id>/approve', methods=['POST'])
def synonym_approve(synonym_id):
    user = _require_user()
    require_role(user, ['admin', 'study_manager'])
    syn = db.query_one('SELECT * FROM synonyms WHERE id = %s AND tenant_id = %s', (synonym_id, user['tenantId']))
    if not syn:
        raise HttpError(404, '同义词不存在')
    if syn['status'] != 'draft':
        raise HttpError(409, '仅草稿状态同义词可审批')
    if syn['created_by'] == user['id']:
        raise HttpError(403, '审批人不得为提交人本人')
    body = body_json()
    if not security.verify_user_password(user['id'], body.get('password')):
        raise HttpError(403, '电子签名失败：密码验证未通过')
    ts = db.now()
    with db.tx():
        db.execute("UPDATE synonyms SET status = 'active', approved_by = %s, approved_at = %s WHERE id = %s",
                   (user['id'], ts, syn['id']))
        audit_mod.sign_record(tenant_id=user['tenantId'], user=user, entity_type='synonym', entity_id=syn['id'],
                              meaning='同义词审批', record={'synonymId': syn['id'], 'sourceText': syn['source_text'],
                                                          'targetCode': syn['target_code']})
        audit_mod.append_audit(
            tenant_id=user['tenantId'], study_id=syn['study_id'], actor=user, action='synonym.approved',
            entity_type='synonym', entity_id=syn['id'], before={'status': 'draft'},
            after={'status': 'active', 'targetCode': syn['target_code']},
            reason=str(body.get('reason') or '审批通过'), ip=client_ip(),
        )
    return json_response({'ok': True})


@api_bp.route('/synonyms/<int:synonym_id>/disable', methods=['POST'])
def synonym_disable(synonym_id):
    user = _require_user()
    require_role(user, ['admin', 'study_manager'])
    syn = db.query_one('SELECT * FROM synonyms WHERE id = %s AND tenant_id = %s', (synonym_id, user['tenantId']))
    if not syn:
        raise HttpError(404, '同义词不存在')
    if syn['status'] != 'active':
        raise HttpError(409, '仅启用状态同义词可停用')
    body = body_json()
    reason = str(body.get('reason') or '').strip()
    if not reason:
        raise HttpError(400, '停用必须填写理由')
    db.execute("UPDATE synonyms SET status = 'disabled' WHERE id = %s", (syn['id'],))
    audit_mod.append_audit(
        tenant_id=user['tenantId'], study_id=syn['study_id'], actor=user, action='synonym.disabled',
        entity_type='synonym', entity_id=syn['id'], before={'status': 'active'},
        after={'status': 'disabled'}, reason=reason, ip=client_ip(),
    )
    return json_response({'ok': True})


@api_bp.route('/studies/<int:study_id>/reports/summary', methods=['GET'])
def report_summary(study_id):
    user = _require_user()
    study = get_owned_study(user, study_id)
    stats = get_study_stats(study['id'])
    terms = list_terms(study['id'])
    coding_rows = db.query_all(
        """
        SELECT c.*, t.record_key, t.verbatim, t.form FROM codings c JOIN terms t ON t.id = c.term_id
        WHERE t.study_id = %s ORDER BY c.id DESC LIMIT 20
        """,
        (study['id'],),
    )
    recent = [{
        'id': c['id'], 'recordKey': c['record_key'], 'verbatim': c['verbatim'], 'form': c['form'],
        'code': c['code'], 'name': c['name'], 'nameZh': c['name_zh'], 'source': c['source'],
        'status': c['status'], 'createdAt': c['created_at'],
    } for c in coding_rows]
    return json_response({'ok': True, 'study': serialize_study(study), 'stats': stats,
                          'recentCodings': recent, 'totalTerms': len(terms)})


@api_bp.route('/studies/<int:study_id>/reports/export', methods=['GET'])
def report_export(study_id):
    user = _require_user()
    study = get_owned_study(user, study_id)
    report_type = request.args.get('type') or 'coding'
    filename, columns, rows = export_report(study, report_type)
    audit_mod.append_audit(tenant_id=user['tenantId'], study_id=study['id'], actor=user,
                           action='report.exported', entity_type='report', entity_id=report_type,
                           reason=filename, ip=client_ip())
    return csv_response(filename, columns, rows)


@api_bp.route('/studies/<int:study_id>/audit', methods=['GET'])
def study_audit(study_id):
    user = _require_user()
    study = get_owned_study(user, study_id)
    try:
        limit = int(request.args.get('limit') or 200)
    except ValueError:
        limit = 200
    limit = min(500, max(1, limit))
    rows = db.query_all('SELECT * FROM audit_log WHERE study_id = %s ORDER BY id DESC LIMIT %s', (study['id'], limit))
    chain = audit_mod.verify_audit_chain(None)
    entries = [{
        'id': r['id'], 'tenantId': r['tenant_id'], 'studyId': r['study_id'], 'actorId': r['actor_id'],
        'actorName': r['actor_name'], 'action': r['action'], 'entityType': r['entity_type'],
        'entityId': r['entity_id'], 'reason': r['reason'],
        'before': engine.parse_json(r['before_json'], None), 'after': engine.parse_json(r['after_json'], None),
        'createdAt': r['created_at'], 'prevHash': r['prev_hash'], 'hash': r['hash'],
    } for r in rows]
    return json_response({'ok': True, 'chain': chain, 'entries': entries})


@api_bp.route('/settings/ai', methods=['GET'])
def ai_settings_get():
    user = _require_user()
    require_role(user, ['admin'])
    return json_response({'ok': True, 'ai': engine.mask_ai_config(), 'promptVersion': engine.PROMPT_VERSION})


@api_bp.route('/settings/ai', methods=['PUT'])
def ai_settings_put():
    user = _require_user()
    require_role(user, ['admin'])
    body = body_json()
    before = engine.mask_ai_config()
    base_url = str(body.get('baseUrl') or '').strip() if body.get('baseUrl') is not None else (engine.get_setting('ai_base_url') or '')
    model = str(body.get('model') or '').strip() if body.get('model') is not None else (engine.get_setting('ai_model') or '')
    engine.set_setting('ai_base_url', base_url)
    engine.set_setting('ai_model', model)
    raw_key = body.get('apiKey')
    if raw_key is not None and str(raw_key).strip() != '' and raw_key != '****':
        engine.set_setting('ai_api_key', str(raw_key).strip())
    if body.get('clearApiKey'):
        engine.set_setting('ai_api_key', '')
    after = engine.mask_ai_config()
    audit_mod.append_audit(tenant_id=user['tenantId'], actor=user, action='settings.ai_updated',
                           entity_type='settings', entity_id='ai', before=before, after=after, ip=client_ip())
    return json_response({'ok': True, 'ai': after})


def register_error_handlers(app):
    @app.errorhandler(HttpError)
    def _handle_http(err):
        return error_response(err)

    @app.errorhandler(RequestEntityTooLarge)
    def _handle_413(err):
        return error_response(HttpError(413, '请求体过大'))

    @app.errorhandler(404)
    def _handle_404(err):
        if request.path.startswith('/api/'):
            return error_response(HttpError(404, '接口不存在'))
        return err

    @app.errorhandler(500)
    def _handle_500(err):
        app.logger.exception('Unhandled server error')
        if request.path.startswith('/api/'):
            return error_response(HttpError(500, '服务器内部错误'))
        return err


def register_api_hooks(app):
    @app.before_request
    def _open_db():
        if request.path.startswith('/api/') and getattr(g, 'conn', None) is None:
            g.conn = db.connect()

    @app.teardown_request
    def _close_db(exc):
        conn = getattr(g, 'conn', None)
        if conn is not None:
            try:
                conn.close()
            except Exception:
                pass
            g.conn = None

    @app.after_request
    def _headers(response):
        if request.path.startswith('/api/'):
            response.headers['Cache-Control'] = 'no-store'
        else:
            response.headers['X-Content-Type-Options'] = 'nosniff'
            response.headers['X-Frame-Options'] = 'DENY'
            response.headers['Referrer-Policy'] = 'no-referrer'
        return response

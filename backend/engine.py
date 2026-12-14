import hashlib
import json
import os
import re
import threading
import time
import unicodedata
import uuid
from collections import deque
from datetime import datetime, timedelta, timezone

import requests

from . import db
from .audit import append_audit

PROMPT_VERSION = 'pc-2026.12-v1'
SUGGESTION_TTL_SECONDS = 7 * 24 * 60 * 60

_PUNCT_RE = re.compile(r"[，。！？；：、,.!?;:'\"“”‘’()（）\[\]【】]")
_WS_RE = re.compile(r'\s+')
_EMAIL_RE = re.compile(r'[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}')
_PHONE_RE = re.compile(r'\b1[3-9]\d{9}\b')
_DATE_RE = re.compile(r'\b\d{4}[-/年]\d{1,2}[-/月]\d{1,2}日?\b')
_LONGNUM_RE = re.compile(r'\b\d{6,}\b')
_ORG_RE = re.compile(r'(医院|诊所|中心|Hospital|Clinic|Center)[\u4e00-\u9fffA-Za-z0-9]*', re.IGNORECASE)


def now_iso_ms(offset_seconds=0):
    dt = datetime.now(timezone.utc).replace(tzinfo=None) + timedelta(seconds=offset_seconds)
    return dt.strftime('%Y-%m-%dT%H:%M:%S.') + f'{dt.microsecond // 1000:03d}Z'


def normalize_text(value):
    text = unicodedata.normalize('NFKC', '' if value is None else str(value)).lower()
    text = re.sub(r'[\u3000\s]+', ' ', text)
    text = _PUNCT_RE.sub(' ', text)
    return _WS_RE.sub(' ', text).strip()


def compact(value):
    return _WS_RE.sub('', normalize_text(value))


def parse_json(text, fallback=None):
    if text is None:
        return fallback
    if isinstance(text, (dict, list)):
        return text
    try:
        return json.loads(text)
    except Exception:
        return fallback


def deidentify(value):
    s = '' if value is None else str(value)
    s = _EMAIL_RE.sub('[邮箱]', s)
    s = _PHONE_RE.sub('[手机号]', s)
    s = _DATE_RE.sub('[日期]', s)
    s = _LONGNUM_RE.sub('[编号]', s)
    s = _ORG_RE.sub('[机构]', s)
    return s


def safe_context(context):
    ctx = context or {}
    allowed = ['sae', 'severity', 'route', 'indication', 'dosage', 'dose', 'unit', 'ongoing', 'outcome']
    out = {}
    for key in allowed:
        val = ctx.get(key)
        if val is not None and val != '':
            out[key] = deidentify(val)
    return out


def get_setting(key):
    row = db.query_one('SELECT value FROM settings WHERE setting_key = %s', (key,))
    return row['value'] if row else None


def set_setting(key, value):
    text = '' if value is None else str(value)
    db.execute(
        'INSERT INTO settings (setting_key, value) VALUES (%s, %s) '
        'ON DUPLICATE KEY UPDATE value = VALUES(value)',
        (key, text),
    )


def get_ai_config():
    base_url = get_setting('ai_base_url') or os.environ.get('ONECODING_AI_BASE_URL') or ''
    model = get_setting('ai_model') or os.environ.get('ONECODING_AI_MODEL') or ''
    api_key = get_setting('ai_api_key') or os.environ.get('ONECODING_AI_API_KEY') or ''
    if base_url and ('localhost' in base_url or '127.0.0.1' in base_url):
        provider = 'local-openai-compatible'
    elif base_url:
        provider = 'cloud-openai-compatible'
    else:
        provider = 'heuristic'
    return {
        'configured': bool(base_url and model),
        'baseUrl': base_url.rstrip('/'),
        'model': model,
        'apiKey': api_key,
        'provider': provider,
    }


def mask_ai_config():
    cfg = get_ai_config()
    return {
        'configured': cfg['configured'],
        'baseUrl': cfg['baseUrl'],
        'model': cfg['model'],
        'provider': cfg['provider'],
        'hasApiKey': bool(cfg['apiKey']),
    }


def get_study(study_id):
    return db.query_one('SELECT * FROM studies WHERE id = %s', (int(study_id),))


def dict_type_for_form(form):
    return 'whodrug' if form == 'CM' else 'meddra'


def dict_id_for_study(study, form):
    return study['whodrug_dict_id'] if form == 'CM' else study['meddra_dict_id']


def build_meddra_payload(row):
    paths = parse_json(row.get('soc_paths_json'), [])
    primary = next((p for p in paths if p.get('primary')), None) or (paths[0] if paths else None) or {
        'socCode': row.get('primary_soc_code'), 'socName': row.get('primary_soc_name'),
        'socNameZh': row.get('primary_soc_name_zh'), 'socAbbrev': row.get('soc_abbrev'),
    }
    return {
        'dictType': 'meddra',
        'code': row['llt_code'],
        'name': row['llt_name'],
        'nameZh': row['llt_name_zh'],
        'lltCode': row['llt_code'],
        'lltName': row['llt_name'],
        'lltNameZh': row['llt_name_zh'],
        'currency': bool(row['llt_currency']),
        'selectable': row['llt_currency'] == 1,
        'ptCode': row['pt_code'],
        'ptName': row['pt_name'],
        'ptNameZh': row['pt_name_zh'],
        'definition': row['pt_definition'],
        'hltCode': row['hlt_code'],
        'hltName': row['hlt_name'],
        'hltNameZh': row['hlt_name_zh'],
        'hlgtCode': row['hlgt_code'],
        'hlgtName': row['hlgt_name'],
        'hlgtNameZh': row['hlgt_name_zh'],
        'socCode': row['primary_soc_code'],
        'socName': row['primary_soc_name'],
        'socNameZh': row['primary_soc_name_zh'],
        'socAbbrev': row['soc_abbrev'],
        'socPaths': paths,
        'secondarySocs': [p for p in paths if not p.get('primary')],
    }


def build_whodrug_payload(row):
    return {
        'dictType': 'whodrug',
        'code': row['drug_code'],
        'name': row['drug_name'],
        'nameZh': row['drug_name_zh'],
        'drugCode': row['drug_code'],
        'drugName': row['drug_name'],
        'drugNameZh': row['drug_name_zh'],
        'mpid': row['mpid'],
        'ingredient': row['ingredient'],
        'ingredientZh': row['ingredient_zh'],
        'atcCode': row['atc_code'],
        'atcName': row['atc_name'],
        'atcLevels': parse_json(row.get('atc_levels_json'), []),
        'dosageForm': row['dosage_form'],
        'dosageFormZh': row['dosage_form_zh'],
        'route': row['route'],
        'routeZh': row['route_zh'],
        'specification': row['specification'],
        'company': row['company'],
        'country': row['country'],
        'herbFlag': bool(row['herb_flag']),
        'selectable': True,
    }


def resolve_candidate(dict_id, dict_type, code):
    if dict_type == 'meddra':
        row = db.query_one('SELECT * FROM meddra_terms WHERE dict_id = %s AND llt_code = %s', (int(dict_id), str(code)))
        return build_meddra_payload(row) if row else None
    if dict_type == 'whodrug':
        row = db.query_one('SELECT * FROM whodrug_drugs WHERE dict_id = %s AND drug_code = %s', (int(dict_id), str(code)))
        return build_whodrug_payload(row) if row else None
    return None


def similarity(query_norm, text_norm):
    if not text_norm:
        return 0
    q = _WS_RE.sub('', query_norm)
    t = _WS_RE.sub('', text_norm)
    if not q or not t:
        return 0
    if q == t:
        return 1
    if q in t or t in q:
        ratio = min(len(q), len(t)) / max(len(q), len(t))
        return (0.8 if q in t else 0.72) + 0.16 * ratio

    def grams(s):
        return {s[i:i + 2] for i in range(len(s) - 1)}

    qg = grams(q)
    tg = grams(t)
    if not qg or not tg:
        return 0
    hit = sum(1 for g in qg if g in tg)
    return (hit / len(qg)) * 0.55


def active_synonyms(tenant_id, study_id, dict_type):
    return db.query_all(
        """
        SELECT * FROM synonyms
        WHERE tenant_id = %s AND dict_type = %s AND status = 'active'
          AND (scope_type = 'global' OR (scope_type = 'study' AND study_id = %s))
        ORDER BY CASE scope_type WHEN 'study' THEN 0 WHEN 'sponsor' THEN 1 ELSE 2 END, id DESC
        """,
        (tenant_id, dict_type, study_id),
    )


def search_meddra_candidates(dict_id, query, study, limit=20):
    q_norm = normalize_text(query)
    q_compact = compact(query)
    if not q_compact:
        return []
    rows = db.query_all('SELECT * FROM meddra_terms WHERE dict_id = %s ORDER BY id', (dict_id,))
    syns = active_synonyms(study['tenant_id'], study['id'], 'meddra')
    boosts = {}
    for syn in syns:
        src = compact(syn['source_text'])
        if not src or len(src) < 2:
            continue
        if q_compact == src:
            boosts[syn['target_code']] = {'boost': 0.9, 'reason': f"同义词命中：{syn['source_text']}"}
        elif src in q_compact:
            prev = boosts.get(syn['target_code'], {}).get('boost', 0)
            boosts[syn['target_code']] = {'boost': max(prev, 0.62), 'reason': f"包含同义词：{syn['source_text']}"}
    scored = []
    for row in rows:
        s1 = similarity(q_norm, normalize_text(row['llt_name']))
        s2 = similarity(q_norm, normalize_text(row['llt_name_zh']))
        s3 = similarity(q_norm, normalize_text(row['pt_name'])) * 0.75
        s4 = similarity(q_norm, normalize_text(row['pt_name_zh'])) * 0.75
        score = max(s1, s2, s3, s4)
        reason = '词面相似度匹配' if score > 0 else ''
        boost = boosts.get(row['llt_code'])
        if boost and boost['boost'] > score:
            score = boost['boost']
            reason = boost['reason']
        if row['llt_currency'] != 1:
            score = max(0, score - 0.35)
        if score >= 0.14:
            scored.append({'row': row, 'score': score, 'reason': reason})
    scored.sort(key=lambda item: item['score'], reverse=True)
    result = []
    for item in scored[:limit]:
        payload = build_meddra_payload(item['row'])
        payload['score'] = round(item['score'], 3)
        payload['matchReason'] = item['reason']
        result.append(payload)
    return result


def search_whodrug_candidates(dict_id, query, study, limit=20):
    q_norm = normalize_text(query)
    q_compact = compact(query)
    if not q_compact:
        return []
    rows = db.query_all('SELECT * FROM whodrug_drugs WHERE dict_id = %s ORDER BY id', (dict_id,))
    syns = active_synonyms(study['tenant_id'], study['id'], 'whodrug')
    boosts = {}
    for syn in syns:
        src = compact(syn['source_text'])
        if not src or len(src) < 2:
            continue
        if q_compact == src:
            boosts[syn['target_code']] = {'boost': 0.92, 'reason': f"同义词命中：{syn['source_text']}"}
        elif src in q_compact:
            prev = boosts.get(syn['target_code'], {}).get('boost', 0)
            boosts[syn['target_code']] = {'boost': max(prev, 0.66), 'reason': f"包含同义词：{syn['source_text']}"}
    scored = []
    for row in rows:
        fields = [
            (row['drug_name'], 1), (row['drug_name_zh'], 1), (row['ingredient'], 0.92),
            (row['ingredient_zh'], 0.92), (row['drug_code'], 0.8), (row['mpid'], 0.8),
        ]
        score = 0
        for text, weight in fields:
            s = similarity(q_norm, normalize_text(text)) * weight
            if s > score:
                score = s
        reason = '药名/成分/药品码匹配' if score > 0 else ''
        boost = boosts.get(row['drug_code'])
        if boost and boost['boost'] > score:
            score = boost['boost']
            reason = boost['reason']
        if score >= 0.14:
            scored.append({'row': row, 'score': score, 'reason': reason})
    scored.sort(key=lambda item: item['score'], reverse=True)
    result = []
    for item in scored[:limit]:
        payload = build_whodrug_payload(item['row'])
        payload['score'] = round(item['score'], 3)
        payload['matchReason'] = item['reason']
        result.append(payload)
    return result


def search_candidates(study, form, query, limit=20):
    dict_type = dict_type_for_form(form)
    dict_id = dict_id_for_study(study, form)
    if dict_type == 'whodrug':
        return search_whodrug_candidates(dict_id, query, study, limit)
    return search_meddra_candidates(dict_id, query, study, limit)


def dictionary_search(dict_id, dict_type, query, study, limit=30):
    if not query or not str(query).strip():
        if dict_type == 'whodrug':
            rows = db.query_all('SELECT * FROM whodrug_drugs WHERE dict_id = %s ORDER BY id LIMIT %s', (dict_id, limit))
            items = [build_whodrug_payload(r) for r in rows]
        else:
            rows = db.query_all('SELECT * FROM meddra_terms WHERE dict_id = %s ORDER BY id LIMIT %s', (dict_id, limit))
            items = [build_meddra_payload(r) for r in rows]
        for item in items:
            item['score'] = 1
            item['matchReason'] = '全部记录（前 30 条）'
        return items
    if dict_type == 'whodrug':
        return search_whodrug_candidates(dict_id, query, study, limit)
    return search_meddra_candidates(dict_id, query, study, limit)


def deterministic_match(study, term):
    dict_type = dict_type_for_form(term['form'])
    dict_id = dict_id_for_study(study, term['form'])
    q = compact(term['verbatim'])
    if not q:
        return None
    syns = active_synonyms(study['tenant_id'], study['id'], dict_type)
    for syn in syns:
        if compact(syn['source_text']) == q:
            candidate = resolve_candidate(dict_id, dict_type, syn['target_code'])
            if candidate and candidate.get('selectable'):
                scope_label = '研究级' if syn['scope_type'] == 'study' else '全局'
                return {
                    'source': 'synonym',
                    'candidate': candidate,
                    'confidence': 0.99,
                    'rationale': f"确定性同义词命中：“{syn['source_text']}” → {candidate.get('nameZh') or candidate['name']}（{scope_label}同义词）",
                }
    if dict_type == 'meddra':
        rows = db.query_all('SELECT * FROM meddra_terms WHERE dict_id = %s AND llt_currency = 1 ORDER BY id', (dict_id,))
        for row in rows:
            if compact(row['llt_name']) == q or compact(row['llt_name_zh']) == q:
                return {
                    'source': 'exact',
                    'candidate': build_meddra_payload(row),
                    'confidence': 0.99,
                    'rationale': f"MedDRA LLT 精确匹配：{row['llt_name_zh'] or row['llt_name']}（{row['llt_code']}）",
                }
    else:
        rows = db.query_all('SELECT * FROM whodrug_drugs WHERE dict_id = %s ORDER BY id', (dict_id,))
        for row in rows:
            values = [v for v in [row['drug_name'], row['drug_name_zh'], row['ingredient'], row['ingredient_zh'],
                                  row['drug_code'], row['mpid']] if v]
            if any(compact(v) == q for v in values):
                return {
                    'source': 'exact',
                    'candidate': build_whodrug_payload(row),
                    'confidence': 0.99,
                    'rationale': f"WHO Drug 精确匹配：{row['drug_name_zh'] or row['drug_name']}（{row['drug_code']}）",
                }
    return None


def strip_internal(candidate):
    return {k: v for k, v in candidate.items() if k not in ('score', 'matchReason')}


def heuristic_ranking(candidates, verbatim):
    top = candidates[0]
    confidence = max(0.35, min(0.88, 0.42 + (top.get('score') or 0) * 0.45))
    warnings = []
    strong_distinct = [c for c in candidates if (c.get('score') or 0) >= 0.62 and c['code'] != top['code']]
    if strong_distinct:
        warnings.append('检测到多个高相关候选，可能包含多个医学概念，建议人工确认或发起编码质疑')
    return {
        'source': 'heuristic',
        'selectedCode': top['code'],
        'confidence': round(confidence, 2),
        'rationale': f"启发式候选排序（未配置大模型）：{top.get('matchReason') or '词面相似度'}，得分 {top.get('score')}",
        'warnings': warnings,
    }


def request_chat(config, messages, timeout=20):
    base_url = config['baseUrl']
    endpoint = base_url if base_url.endswith('/chat/completions') else f"{base_url}/chat/completions"
    headers = {'Content-Type': 'application/json'}
    if config.get('apiKey'):
        headers['Authorization'] = f"Bearer {config['apiKey']}"
    body = {'model': config['model'], 'temperature': 0, 'messages': messages}
    resp = requests.post(endpoint, headers=headers, json=body, timeout=timeout)
    text = resp.text
    if not resp.ok:
        raise RuntimeError(f'模型接口返回 {resp.status_code}: {text[:240]}')
    try:
        data = resp.json()
    except Exception:
        data = json.loads(text)
    choices = data.get('choices') if isinstance(data, dict) else None
    content = None
    if choices and isinstance(choices, list):
        msg = choices[0].get('message') if isinstance(choices[0], dict) else None
        content = msg.get('content') if isinstance(msg, dict) else None
    if not content or not isinstance(content, str):
        raise RuntimeError('模型响应缺少 content')
    return content


def parse_json_from_model(content):
    cleaned = re.sub(r'```json', '```', str(content), flags=re.IGNORECASE).replace('```', '').strip()
    start = cleaned.find('{')
    end = cleaned.rfind('}')
    if start == -1 or end == -1 or end <= start:
        raise RuntimeError('模型输出不是有效 JSON')
    try:
        return json.loads(cleaned[start:end + 1])
    except Exception:
        raise RuntimeError('模型输出不是有效 JSON')


def candidate_prompt_summary(c):
    if c.get('dictType') == 'meddra':
        return {
            'code': c['code'], 'name': c['name'], 'nameZh': c.get('nameZh'),
            'pt': c.get('ptName'), 'ptZh': c.get('ptNameZh'),
            'hierarchy': f"{c.get('lltName')} > {c.get('ptName')} > {c.get('hltName') or ''} > {c.get('hlgtName') or ''} > {c.get('socName') or ''}",
            'definition': c.get('definition') or '',
        }
    return {
        'code': c['code'], 'name': c['name'], 'nameZh': c.get('nameZh'), 'ingredient': c.get('ingredient'),
        'ingredientZh': c.get('ingredientZh'),
        'atc': f"{c.get('atcCode')} {c.get('atcName') or ''}" if c.get('atcCode') else '',
        'dosageForm': c.get('dosageForm'), 'route': c.get('route'), 'specification': c.get('specification'),
    }


def _log_ai_call(tenant_id, study_id, term_id, config, input_summary, output, latency_ms, ok, error):
    output_json = None
    if output is not None:
        output_json = json.dumps(output, ensure_ascii=False)[:8000]
    db.execute(
        """
        INSERT INTO ai_calls (tenant_id, study_id, term_id, provider, model, prompt_version, input_summary,
          output_json, latency_ms, ok, error, created_at)
        VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
        """,
        (
            tenant_id or None, study_id or None, term_id or None, config['provider'], config['model'],
            PROMPT_VERSION, input_summary or '', output_json, latency_ms or 0, 1 if ok else 0, error, db.now(),
        ),
    )


def rank_with_ai(config, study, term, candidates):
    safe = deidentify(term['verbatim'])
    ctx = safe_context(parse_json(term['context_json'], {}))
    candidate_list = [candidate_prompt_summary(c) for c in candidates[:20]]
    messages = [
        {
            'role': 'system',
            'content': '你是临床试验医学编码辅助模型。你只能从用户提供的候选列表中选择编码，禁止凭记忆输出任何候选集之外的编码。请严格输出 JSON：{"selected_code":"候选代码","confidence":0到1之间的小数,"rationale":"简要依据，引用候选定义或层级","warnings":["可选警告"]}。若存在多个医学概念或信息不足，请在 warnings 中提示质疑。',
        },
        {
            'role': 'user',
            'content': json.dumps({'form': term['form'], 'verbatim': safe, 'context': ctx, 'candidates': candidate_list}, ensure_ascii=False),
        },
    ]
    started = time.monotonic()
    try:
        content = request_chat(config, messages)
    except Exception as err:
        _log_ai_call(study['tenant_id'], study['id'], term['id'], config,
                     json.dumps({'verbatim': safe, 'context': ctx, 'candidateCount': len(candidate_list)}, ensure_ascii=False),
                     None, int((time.monotonic() - started) * 1000), False, str(err))
        raise
    try:
        parsed = parse_json_from_model(content)
    except Exception as err:
        _log_ai_call(study['tenant_id'], study['id'], term['id'], config,
                     json.dumps({'verbatim': safe, 'context': ctx}, ensure_ascii=False),
                     {'raw': content[:1000]}, int((time.monotonic() - started) * 1000), False, str(err))
        raise
    selected = next((c for c in candidates if c['code'] == str(parsed.get('selected_code'))), None)
    if not selected or not selected.get('selectable'):
        message = f"AI 输出编码 {parsed.get('selected_code')} 不在候选集中或不可选，已拒绝采纳"
        _log_ai_call(study['tenant_id'], study['id'], term['id'], config,
                     json.dumps({'verbatim': safe, 'context': ctx}, ensure_ascii=False),
                     parsed, int((time.monotonic() - started) * 1000), False, message)
        raise RuntimeError(message)
    try:
        confidence = float(parsed.get('confidence'))
    except (TypeError, ValueError):
        confidence = 0
    if confidence != confidence or confidence in (float('inf'), float('-inf')):
        confidence = 0
    warnings = parsed.get('warnings')
    result = {
        'selectedCode': selected['code'],
        'confidence': max(0.0, min(1.0, confidence)),
        'rationale': str(parsed.get('rationale') or '模型未提供依据')[:1000],
        'warnings': [str(w) for w in warnings[:5]] if isinstance(warnings, list) else [],
    }
    _log_ai_call(study['tenant_id'], study['id'], term['id'], config,
                 json.dumps({'verbatim': safe, 'context': ctx, 'candidateCount': len(candidate_list)}, ensure_ascii=False),
                 result, int((time.monotonic() - started) * 1000), True, None)
    return result


def save_suggestion(term_id, data):
    generated_at = data.get('generatedAt') or db.now()
    expires_at = data.get('expiresAt') or now_iso_ms(SUGGESTION_TTL_SECONDS)
    suggestions_json = json.dumps(data.get('suggestions') or [], ensure_ascii=False)
    db.execute(
        """
        INSERT INTO term_suggestions (term_id, status, suggestions_json, top_code, top_name, top_confidence,
          top_reasoning, source, model_version, generated_at, expires_at, error)
        VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
        ON DUPLICATE KEY UPDATE status = VALUES(status), suggestions_json = VALUES(suggestions_json),
          top_code = VALUES(top_code), top_name = VALUES(top_name), top_confidence = VALUES(top_confidence),
          top_reasoning = VALUES(top_reasoning), source = VALUES(source), model_version = VALUES(model_version),
          generated_at = VALUES(generated_at), expires_at = VALUES(expires_at), error = VALUES(error)
        """,
        (
            term_id, data.get('status') or 'ready', suggestions_json, data.get('topCode'), data.get('topName'),
            data.get('topConfidence') if data.get('topConfidence') is not None else None,
            data.get('topReasoning'), data.get('source'), data.get('modelVersion'), generated_at, expires_at,
            data.get('error'),
        ),
    )


def generate_suggestion(term_id, actor=None, ip=''):
    term = db.query_one('SELECT * FROM terms WHERE id = %s', (int(term_id),))
    if not term:
        raise RuntimeError('术语不存在')
    study = get_study(term['study_id'])
    if not study:
        raise RuntimeError('研究不存在')
    save_suggestion(term['id'], {'status': 'processing', 'suggestions': [], 'source': 'pending', 'generatedAt': db.now()})

    det = deterministic_match(study, term)
    candidates = []
    selection = None
    warnings = []

    if det:
        others = [c for c in search_candidates(study, term['form'], term['verbatim'], 12)
                  if c['code'] != det['candidate']['code']][:7]
        first = dict(det['candidate'])
        first['score'] = 1
        first['matchReason'] = '确定性匹配'
        candidates = [first] + others
        selection = {
            'source': det['source'], 'selectedCode': det['candidate']['code'],
            'confidence': det['confidence'], 'rationale': det['rationale'], 'warnings': [],
        }
    else:
        candidates = search_candidates(study, term['form'], term['verbatim'], 20)
        if candidates:
            config = get_ai_config()
            if config['configured']:
                try:
                    ai_result = rank_with_ai(config, study, term, candidates)
                    selection = {**ai_result, 'source': 'AI', 'modelVersion': config['model']}
                except Exception as err:
                    selection = {**heuristic_ranking(candidates, term['verbatim']), 'source': 'heuristic'}
                    selection['warnings'] = list(selection.get('warnings') or []) + [f'AI 调用或输出校验失败，已降级为启发式排序：{err}']
            else:
                selection = {**heuristic_ranking(candidates, term['verbatim']), 'source': 'heuristic'}
            warnings = selection.get('warnings') or []

    suggestions = []
    if candidates and selection:
        for c in candidates:
            is_selected = c['code'] == selection['selectedCode']
            suggestion = strip_internal(c)
            suggestion['confidence'] = selection['confidence'] if is_selected else None
            suggestion['rationale'] = selection['rationale'] if is_selected else None
            suggestion['recommended'] = is_selected
            suggestions.append(suggestion)
        idx = next((i for i, s in enumerate(suggestions) if s['recommended']), -1)
        if idx > 0:
            pick = suggestions.pop(idx)
            suggestions.insert(0, pick)
    top = suggestions[0] if suggestions else None
    data = {
        'status': 'ready',
        'suggestions': suggestions,
        'topCode': top['code'] if top else None,
        'topName': (top.get('nameZh') or top.get('name')) if top else None,
        'topConfidence': (top.get('confidence') if top.get('confidence') is not None else (selection or {}).get('confidence')) if top else None,
        'topReasoning': top.get('rationale') if (top and top.get('rationale')) else ((selection or {}).get('rationale') or None),
        'source': (selection or {}).get('source') or 'none',
        'modelVersion': (selection or {}).get('modelVersion') or get_ai_config()['model'] or None,
        'generatedAt': db.now(),
        'expiresAt': now_iso_ms(SUGGESTION_TTL_SECONDS),
        'error': None,
    }
    save_suggestion(term['id'], data)
    append_audit(
        tenant_id=term['tenant_id'], study_id=term['study_id'], actor=actor,
        action='suggestion.generated', entity_type='term', entity_id=term['id'], reason=data['source'],
        after={
            'source': data['source'], 'topCode': data['topCode'], 'topName': data['topName'],
            'topConfidence': data['topConfidence'], 'warnings': warnings, 'candidateCount': len(suggestions),
        },
        ip=ip or '',
    )
    return data


_queue = deque()
_queued = set()
_queue_lock = threading.Lock()
_queue_event = threading.Event()


def _process_queue(app):
    while True:
        _queue_event.wait(timeout=1.0)
        while True:
            with _queue_lock:
                if not _queue:
                    _queue_event.clear()
                    break
                term_id = _queue.popleft()
                _queued.discard(term_id)
            with app.app_context():
                with db.connection_scope():
                    try:
                        generate_suggestion(term_id)
                    except Exception as err:
                        term = db.query_one('SELECT * FROM terms WHERE id = %s', (term_id,))
                        save_suggestion(term_id, {'status': 'failed', 'suggestions': [], 'source': 'error',
                                                  'generatedAt': db.now(), 'error': str(err)})
                        if term:
                            append_audit(
                                tenant_id=term['tenant_id'], study_id=term['study_id'], action='suggestion.failed',
                                entity_type='term', entity_id=term_id, reason=str(err),
                            )


def start_worker(app):
    thread = threading.Thread(target=_process_queue, args=(app,), name='onecoding-precode', daemon=True)
    thread.start()
    return thread


def enqueue_precode(term_id):
    term_id = int(term_id)
    with _queue_lock:
        if term_id in _queued:
            return False
        _queued.add(term_id)
        _queue.append(term_id)
    _queue_event.set()
    return True


def enqueue_missing_suggestions():
    rows = db.query_all(
        """
        SELECT t.id FROM terms t LEFT JOIN term_suggestions s ON s.term_id = t.id
        WHERE t.status NOT IN ('locked', 'invalid') AND (s.id IS NULL OR s.status IN ('none', 'failed'))
        """
    )
    for r in rows:
        enqueue_precode(r['id'])
    return len(rows)


def get_suggestion(term_id):
    row = db.query_one('SELECT * FROM term_suggestions WHERE term_id = %s', (int(term_id),))
    if not row:
        return {'status': 'none', 'suggestions': []}
    suggestions = parse_json(row['suggestions_json'], [])
    expired = bool(row['expires_at'] and row['expires_at'] < db.now())
    return {
        'status': 'expired' if expired and row['status'] == 'ready' else row['status'],
        'suggestions': suggestions,
        'topCode': row['top_code'],
        'topName': row['top_name'],
        'topConfidence': row['top_confidence'],
        'topReasoning': row['top_reasoning'],
        'source': row['source'],
        'modelVersion': row['model_version'],
        'generatedAt': row['generated_at'],
        'expiresAt': row['expires_at'],
        'error': row['error'],
    }


def assistant_for_term(term_id, user=None):
    term = db.query_one('SELECT * FROM terms WHERE id = %s', (int(term_id),))
    if not term:
        raise RuntimeError('术语不存在')
    suggestion = get_suggestion(term['id'])
    context = parse_json(term['context_json'], {})
    suggestions = suggestion.get('suggestions') or []
    top = suggestions[0] if suggestions else None
    citations = []
    if top:
        citations.append({'code': top['code'], 'name': top.get('nameZh') or top['name'], 'source': '词典候选'})
        if top.get('definition'):
            citations.append({'code': top['code'], 'name': '定义', 'source': top['definition'][:160]})
    ctx_text = '，'.join(f'{k}={v}' for k, v in context.items() if v not in ('', None)) or '无额外上下文'
    if top:
        template = {
            'provider': 'grounded-template',
            'summary': f"{term['form']} 术语“{term['verbatim']}”（{ctx_text}）。当前系统首选候选：{top.get('nameZh') or top['name']}（{top['code']}），来源：{suggestion.get('source') or '候选检索'}。",
            'explanation': f"候选 {top.get('nameZh') or top['name']} / {top['name']} 位于 {top.get('socNameZh') or top.get('socName') or ('WHO Drug 药品记录' if top.get('drugName') else '')}。{('定义：' + top['definition']) if top.get('definition') else ''} 建议结合原始记录上下文确认其医学含义与粒度。",
            'queryDraft': f"请研究中心明确“{term['verbatim']}”的具体医学含义（如发生部位、性质、严重程度或是否为药品通用名），以便准确编码。",
            'citations': citations,
            'warning': '存在多个候选，请人工核对差异，勿仅凭排序结果直接确认。' if len(suggestions) > 1 else None,
        }
    else:
        template = {
            'provider': 'grounded-template',
            'summary': f"{term['form']} 术语“{term['verbatim']}”（{ctx_text}）在绑定词典中尚未找到匹配候选。",
            'explanation': '可尝试使用同义词、英文/中文标准术语或药品成分进行手工检索；若描述不清或包含多个概念，建议发起编码质疑。',
            'queryDraft': f"请研究中心补充“{term['verbatim']}”的准确医学描述或规范名称，以便完成编码。",
            'citations': [],
            'warning': '未命中候选时不生成编码建议。',
        }

    config = get_ai_config()
    if not config['configured']:
        return template

    safe_verbatim = deidentify(term['verbatim'])
    safe_ctx = safe_context(context)
    candidate_brief = []
    for c in suggestions[:8]:
        if c.get('dictType') == 'meddra':
            detail = f"{c.get('ptName')}/{c.get('hltName')}/{c.get('hlgtName')}/{c.get('socName')}；定义：{c.get('definition') or ''}"
        else:
            detail = f"成分：{c.get('ingredientZh') or c.get('ingredient') or ''}；ATC：{c.get('atcCode') or ''}；剂型：{c.get('dosageFormZh') or c.get('dosageForm') or ''}"
        candidate_brief.append({'code': c['code'], 'name': c['name'], 'nameZh': c.get('nameZh'), 'detail': detail})
    messages = [
        {
            'role': 'system',
            'content': '你是临床医学编码工作台助手。只能依据提供的词典候选与记录上下文作答，禁止编造候选之外的概念或编码。请严格输出 JSON：{"summary":"...","explanation":"...","queryDraft":"...","warning":"可选"}，使用中文。',
        },
        {
            'role': 'user',
            'content': json.dumps({'form': term['form'], 'verbatim': safe_verbatim, 'context': safe_ctx, 'candidates': candidate_brief}, ensure_ascii=False),
        },
    ]
    started = time.monotonic()
    try:
        content = request_chat(config, messages)
        parsed = parse_json_from_model(content)
        _log_ai_call(term['tenant_id'], term['study_id'], term['id'], config,
                     json.dumps({'verbatim': safe_verbatim, 'context': safe_ctx, 'candidateCount': len(candidate_brief)}, ensure_ascii=False),
                     parsed, int((time.monotonic() - started) * 1000), True, None)
        return {
            'provider': f"AI ({config['model']})",
            'summary': str(parsed.get('summary') or template['summary']),
            'explanation': str(parsed.get('explanation') or template['explanation']),
            'queryDraft': str(parsed.get('queryDraft') or template['queryDraft']),
            'citations': citations,
            'warning': parsed.get('warning') or template['warning'],
            'aiCallId': None,
        }
    except Exception as err:
        _log_ai_call(term['tenant_id'], term['study_id'], term['id'], config,
                     json.dumps({'verbatim': safe_verbatim, 'context': safe_ctx}, ensure_ascii=False),
                     None, int((time.monotonic() - started) * 1000), False, str(err))
        return {**template, 'warning': f'AI 助手调用失败，已返回基于词典的模板说明：{err}'}


def log_event_hash(text):
    return hashlib.sha256(str(text or '').encode('utf-8')).hexdigest()[:16]

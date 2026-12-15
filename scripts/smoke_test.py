import os
import subprocess
import sys
import time
import uuid
from urllib.parse import quote

import pymysql
import requests

for _stream in (sys.stdout, sys.stderr):
    if not _stream.isatty() and hasattr(_stream, 'reconfigure'):
        try:
            _stream.reconfigure(encoding='utf-8')
        except Exception:
            pass

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PORT = int(os.environ.get('SMOKE_PORT', '3199'))
BASE = f'http://127.0.0.1:{PORT}'
DB_NAME = f'onecoding_smoke_{os.getpid()}_{uuid.uuid4().hex[:6]}'

passed = 0


def check(cond, message):
    global passed
    if not cond:
        raise AssertionError(f'断言失败：{message}')
    passed += 1
    print(f'[OK] {message}', flush=True)


class Client:
    def __init__(self):
        self.session = requests.Session()

    def req(self, method, api_path, body=None, timeout=20):
        resp = self.session.request(method, BASE + api_path, json=body, timeout=timeout)
        ct = resp.headers.get('content-type', '')
        data = resp.json() if 'application/json' in ct else resp.text
        return resp.status_code, data, resp.headers

    def ok(self, method, api_path, body=None):
        status, data, _ = self.req(method, api_path, body)
        if status >= 400 or (isinstance(data, dict) and data.get('ok') is False):
            raise RuntimeError(f'{method} {api_path} -> HTTP {status} {data}')
        return data

    def _read_captcha_code(self, captcha_id):
        conn = pymysql.connect(
            host=os.environ.get('ONECODING_DB_HOST', '127.0.0.1'),
            port=int(os.environ.get('ONECODING_DB_PORT', '3306')),
            user=os.environ.get('ONECODING_DB_USER', 'root'),
            password=os.environ.get('ONECODING_DB_PASSWORD', ''),
            database=DB_NAME,
            charset='utf8mb4',
            autocommit=True,
            cursorclass=pymysql.cursors.DictCursor,
            connect_timeout=8,
        )
        try:
            with conn.cursor() as cur:
                cur.execute('SELECT code FROM captcha_challenges WHERE id = %s', (captcha_id,))
                row = cur.fetchone()
                return row['code'] if row else None
        finally:
            conn.close()

    def login(self, username, password):
        cap = self.ok('GET', '/api/captcha')
        code = self._read_captcha_code(cap['captchaId'])
        if not code:
            raise RuntimeError('无法读取验证码挑战')
        self.ok('POST', '/api/login', {
            'username': username,
            'password': password,
            'captchaId': cap['captchaId'],
            'captchaCode': code,
        })
        return self


def wait_server():
    for _ in range(120):
        try:
            r = requests.get(BASE + '/', timeout=2)
            if r.status_code == 200:
                return
        except Exception:
            pass
        time.sleep(0.1)
    raise RuntimeError('服务启动超时')


def wait_suggestion(client, term_id, timeout=10):
    start = time.time()
    while time.time() - start < timeout:
        data = client.ok('GET', f'/api/terms/{term_id}')
        sug = data['term'].get('suggestion')
        if sug and sug.get('status') == 'ready':
            return data['term']
        if sug and sug.get('status') == 'failed':
            raise RuntimeError(f"术语 {term_id} 预编码失败：{sug.get('error')}")
        time.sleep(0.12)
    raise RuntimeError(f'术语 {term_id} 预编码等待超时')


def wait_study_suggestions(client, study_id, timeout=20):
    start = time.time()
    while time.time() - start < timeout:
        data = client.ok('GET', f'/api/studies/{study_id}/terms')
        terms = data['terms']
        pending = [t for t in terms if t['status'] != 'locked' and not (t.get('suggestion') and t['suggestion'].get('status') == 'ready')]
        if not pending:
            return terms
        time.sleep(0.18)
    raise RuntimeError('等待研究预编码建议超时')


def drop_database():
    try:
        cfg = dict(
            host=os.environ.get('ONECODING_DB_HOST', '127.0.0.1'),
            port=int(os.environ.get('ONECODING_DB_PORT', '3306')),
            user=os.environ.get('ONECODING_DB_USER', 'root'),
            password=os.environ.get('ONECODING_DB_PASSWORD', ''),
            charset='utf8mb4',
            autocommit=True,
        )
        conn = pymysql.connect(**cfg)
        try:
            with conn.cursor() as cur:
                cur.execute(f'DROP DATABASE IF EXISTS `{DB_NAME}`')
        finally:
            conn.close()
    except Exception:
        pass


def main():
    child = None
    logs = []
    log_path = os.path.join(os.environ.get('TEMP', ROOT), f'{DB_NAME}.log')
    try:
        env = dict(os.environ)
        env.update({'PORT': str(PORT), 'HOST': '127.0.0.1', 'ONECODING_DB_NAME': DB_NAME, 'PYTHONIOENCODING': 'utf-8'})
        log_file = open(log_path, 'w', encoding='utf-8')
        child = subprocess.Popen([sys.executable, '-m', 'backend.app'], cwd=ROOT, env=env, stdout=log_file, stderr=subprocess.STDOUT)
        wait_server()
        print(f'[INFO] 服务已启动：{BASE}（临时数据库 {DB_NAME}）', flush=True)

        anon = Client()
        status, _, _ = anon.req('GET', '/api/studies/1/terms')
        check(status == 401, '未登录访问 API 返回 401')

        status, data, _ = anon.req('POST', '/api/login', {'username': 'admin', 'password': 'admin123'})
        check(status == 400 and '验证码' in (data.get('error') or ''), '缺少验证码的登录请求被拒绝（400）')
        cap = anon.ok('GET', '/api/captcha')
        check(bool(cap.get('captchaId')) and str(cap.get('image', '')).startswith('data:image/svg+xml;base64,'),
              '获取图形验证码成功（SVG data URL）')
        status, _, _ = anon.req('POST', '/api/login', {
            'username': 'admin', 'password': 'admin123',
            'captchaId': cap['captchaId'], 'captchaCode': '0000',
        })
        check(status == 400, '错误验证码登录被拒绝（400）')
        cap_code = anon._read_captcha_code(cap['captchaId'])
        status, _, _ = anon.req('POST', '/api/login', {
            'username': 'admin', 'password': 'admin123',
            'captchaId': cap['captchaId'], 'captchaCode': cap_code,
        })
        check(status == 400, '验证码一次性消费，失败后不可复用')

        admin = Client().login('admin', 'admin123')
        manager = Client().login('manager', 'manager123')
        coder = Client().login('coder1', 'coder123')
        reviewer = Client().login('reviewer1', 'reviewer123')
        medical = Client().login('medical1', 'medical123')
        readonly = Client().login('readonly', 'readonly123')

        me = coder.ok('GET', '/api/me')
        check(len(me['studies']) == 2 and me['studies'][0]['meddra']['isDemo'] is True,
              '编码员登录并获取研究列表（演示词典标识正确）')

        terms1 = wait_study_suggestions(coder, 1)
        check(len(terms1) == 20, '研究 1 初始术语 20 条，全部预编码建议就绪')
        ae1 = wait_suggestion(coder, next(t for t in terms1 if t['recordKey'] == 'AE-001')['id'])
        check(ae1['suggestion']['source'] == 'synonym' and '头痛' in (ae1['suggestion']['topName'] or ''),
              'AE-001 通过同义词精确匹配命中头痛（确定性优先）')
        check(ae1['actions']['canCode'] is True and ae1['actions']['canReview'] is False,
              '编码员权限：可编码、不可复核')

        status, dict_search, _ = coder.req('GET', f"/api/studies/1/dictionary/search?dictType=meddra&q={quote('头痛')}")
        check(status == 200, '词典检索接口正常')
        non_current = next((x for x in dict_search['results'] if x['selectable'] is False), None)
        check(bool(non_current), '词典检索返回非现行 LLT（头痛旧称）')
        ae4_id = next(t for t in terms1 if t['recordKey'] == 'AE-004')['id']
        status, _, _ = coder.req('POST', f'/api/terms/{ae4_id}/code', {'dictType': 'meddra', 'code': non_current['code']})
        check(status == 400, '非现行 LLT 提交编码被拒绝（400）')

        coded1 = coder.ok('POST', f"/api/terms/{ae1['id']}/code", {'dictType': 'meddra', 'code': ae1['suggestion']['topCode']})
        check(coded1['term']['status'] == 'coded' and coded1['term']['reviewStage'] == 'reviewer',
              'AE-001 提交编码后进入复核员复核阶段')
        check(coded1['term']['coding']['source'] == 'synonym' and coded1['term']['coding']['reviewedBy'] is None,
              '编码来源记录为同义词，待复核')
        status, _, _ = coder.req('POST', f"/api/terms/{ae1['id']}/review",
                                 {'decision': 'approve', 'password': 'coder123', 'comment': '自审测试'})
        check(status == 403, '编码员尝试复核被 RBAC 拒绝（403）')

        ae2_id = next(t for t in terms1 if t['recordKey'] == 'AE-002')['id']
        q_created = coder.ok('POST', f'/api/terms/{ae2_id}/query', {
            'queryType': '术语描述不清', 'reasonCode': '多概念', 'message': '“头疼伴恶心”包含多个概念，请确认具体编码目标。',
        })
        check(q_created['term']['status'] == 'queried', '发起质疑后术语状态变为质疑中')
        q_id = q_created['queryId']
        coder.ok('POST', f'/api/queries/{q_id}/answer', {'answer': '中心确认主概念为头痛，恶心另行记录。'})
        q_closed = reviewer.ok('POST', f'/api/queries/{q_id}/close', {
            'comment': '按中心答复修正原文并重新编码', 'newVerbatim': '头痛伴恶心',
        })
        check(q_closed['term']['status'] == 'pending' and q_closed['term']['verbatim'] == '头痛伴恶心',
              '关闭质疑回写原文后术语回到待编码')
        wait_suggestion(coder, ae2_id)
        check(True, '质疑关闭后自动重新生成预编码建议')

        ae3_id = next(t for t in terms1 if t['recordKey'] == 'AE-003')['id']
        ae3 = wait_suggestion(coder, ae3_id)
        coder.ok('POST', f'/api/terms/{ae3_id}/code', {'dictType': 'meddra', 'code': ae3['suggestion']['topCode']})
        status, _, _ = reviewer.req('POST', f'/api/terms/{ae3_id}/review', {
            'decision': 'approve', 'password': 'wrong-password', 'comment': '错误密码测试',
        })
        check(status == 403, '电子签名密码错误被拒绝（403）')
        modified_review = reviewer.ok('POST', f'/api/terms/{ae3_id}/review', {
            'decision': 'approve', 'password': 'reviewer123', 'comment': '模拟复核修改为头痛（冒烟测试）',
            'newCode': ae1['suggestion']['topCode'],
        })
        check(modified_review['term']['status'] == 'reviewed'
              and modified_review['term']['coding']['code'] == ae1['suggestion']['topCode'],
              '复核员修改编码并电子签名批准成功')
        check(modified_review['term']['coding']['source'] == 'manual'
              and modified_review['term']['coding']['reviewedByName'] is not None,
              '复核修改后来源记录为人工，复核人已记录')

        reviewed1 = reviewer.ok('POST', f"/api/terms/{ae1['id']}/review", {
            'decision': 'approve', 'password': 'reviewer123', 'comment': '复核通过',
        })
        check(reviewed1['term']['status'] == 'reviewed' and reviewed1['term']['reviewStage'] == 'done',
              'AE-001 复核通过，流程完成')

        terms2 = wait_study_suggestions(coder, 2)
        ae201 = wait_suggestion(coder, next(t for t in terms2 if t['recordKey'] == 'AE-201')['id'])
        coder.ok('POST', f"/api/terms/{ae201['id']}/code", {'dictType': 'meddra', 'code': ae201['suggestion']['topCode']})
        stage1 = reviewer.ok('POST', f"/api/terms/{ae201['id']}/review", {
            'decision': 'approve', 'password': 'reviewer123', 'comment': '复核通过，提交医学审核',
        })
        check(stage1['term']['status'] == 'coded' and stage1['term']['reviewStage'] == 'medical',
              '多级复核：复核通过后流转至医学审核')
        status, _, _ = coder.req('POST', f"/api/terms/{ae201['id']}/review",
                                 {'decision': 'approve', 'password': 'coder123', 'comment': 'x'})
        check(status == 403, '编码员不可执行医学审核（403）')
        stage2 = medical.ok('POST', f"/api/terms/{ae201['id']}/review", {
            'decision': 'approve', 'password': 'medical123', 'comment': '医学审核通过',
        })
        check(stage2['term']['status'] == 'reviewed' and stage2['term']['coding']['medicalReviewedByName'] is not None,
              '医学审核通过后流程完成')

        dizz = coder.ok('GET', f"/api/studies/1/dictionary/search?dictType=meddra&q={quote('头晕')}")
        dizz_code = next(x for x in dizz['results'] if x.get('selectable') is not False)['code']
        syn_create = coder.ok('POST', '/api/studies/1/synonyms', {
            'scopeType': 'study', 'dictType': 'meddra', 'sourceText': '头昏', 'targetCode': dizz_code,
            'reason': '研究中心常用表述',
        })
        status, _, _ = coder.req('POST', f"/api/synonyms/{syn_create['id']}/approve", {'password': 'coder123'})
        check(status == 403, '编码员不可审批同义词（403）')
        status, _, _ = manager.req('POST', f"/api/synonyms/{syn_create['id']}/approve", {'password': 'bad'})
        check(status == 403, '同义词审批电子签名密码错误被拒绝')
        manager.ok('POST', f"/api/synonyms/{syn_create['id']}/approve", {'password': 'manager123', 'reason': '审批通过'})
        syn_list = manager.ok('GET', '/api/studies/1/synonyms')
        check(next(s for s in syn_list['synonyms'] if s['id'] == syn_create['id'])['status'] == 'active',
              '同义词审批后启用')
        manager.ok('POST', f"/api/synonyms/{syn_create['id']}/disable", {'reason': '冒烟测试停用'})
        syn_list2 = manager.ok('GET', '/api/studies/1/synonyms')
        check(next(s for s in syn_list2['synonyms'] if s['id'] == syn_create['id'])['status'] == 'disabled',
              '同义词停用生效')

        status, bad_import, _ = coder.req('POST', '/api/studies/1/terms/import', {
            'csv': 'REC-BAD,XX,测试\nREC-BAD2,AE,',
        })
        check(status == 422 and isinstance(bad_import.get('errors'), list) and len(bad_import['errors']) >= 2,
              '批量导入非法行整批拒绝并返回行级错误')
        good_import = coder.ok('POST', '/api/studies/1/terms/import', {
            'csv': 'REC-SMOKE-1,AE,头晕,"{""sae"":false,""severity"":""轻度""}"',
        })
        check(good_import['imported'] == 1, '合法 CSV 导入成功（1 条）')
        wait_suggestion(coder, good_import['termIds'][0])

        paged = coder.ok('GET', '/api/studies/1/terms?page=1&pageSize=5')
        check(len(paged['terms']) == 5 and paged['total'] >= 6 and paged['page'] == 1,
              '术语列表分页返回每页数据与总数')
        paged2 = coder.ok('GET', '/api/studies/1/terms?page=2&pageSize=5')
        check({t['id'] for t in paged['terms']}.isdisjoint({t['id'] for t in paged2['terms']}),
              '术语列表分页结果不重复')
        status, _, _ = coder.req('GET', '/api/studies/1/terms?page=0&pageSize=5')
        check(status == 400, '术语列表非法分页参数被拒绝（400）')

        status, _, _ = manager.req('PUT', '/api/studies/1', {'aiMode': 'auto'})
        check(status == 400, '自动编码模式被拒绝（须完成验证与变更控制）')
        manager.ok('PUT', '/api/studies/1', {'reviewLevel': 'coder_reviewer', 'aiMode': 'suggestion'})
        status, _, _ = manager.req('POST', '/api/studies/1/lock', {'password': 'bad'})
        check(status == 403, '锁库电子签名密码错误被拒绝')
        status, lock_blocked, _ = manager.req('POST', '/api/studies/1/lock', {'password': 'manager123'})
        check(status == 409 and isinstance(lock_blocked.get('blockers'), list) and len(lock_blocked['blockers']) > 0,
              '存在未完成术语时锁库被阻塞并列出检查项')

        all_terms = wait_study_suggestions(coder, 1)
        for t in all_terms:
            if t['status'] in ('pending', 'returned'):
                det = wait_suggestion(coder, t['id'])
                dict_type = 'whodrug' if det['form'] == 'CM' else 'meddra'
                code_to_use = det['suggestion'].get('topCode')
                suggestions = det['suggestion'].get('suggestions') or []
                top = suggestions[0] if suggestions else None
                if not code_to_use or not top or top.get('selectable') is False:
                    fallback_q = '草药' if det['form'] == 'CM' else det['verbatim']
                    search = coder.ok('GET', f"/api/studies/1/dictionary/search?dictType={dict_type}&q={quote(fallback_q)}")
                    pick = next((x for x in (search.get('results') or []) if x.get('selectable') is not False), None)
                    if not pick:
                        raise RuntimeError(f"术语 {t['recordKey']} 无首选建议且手工检索无可用候选")
                    code_to_use = pick['code']
                coder.ok('POST', f"/api/terms/{t['id']}/code", {'dictType': dict_type, 'code': code_to_use})
        all_terms = coder.ok('GET', '/api/studies/1/terms')['terms']
        coded_count = sum(1 for t in all_terms if t['status'] == 'coded')
        check(coded_count > 0, f'批量编码完成，待复核 {coded_count} 条')
        for t in all_terms:
            if t['status'] == 'coded':
                reviewer.ok('POST', f"/api/terms/{t['id']}/review", {
                    'decision': 'approve', 'password': 'reviewer123', 'comment': '复核通过',
                })
        all_terms = coder.ok('GET', '/api/studies/1/terms')['terms']
        check(len(all_terms) == 21 and all(t['status'] == 'reviewed' for t in all_terms),
              '研究 1 全部 21 条术语完成复核')

        locked = manager.ok('POST', '/api/studies/1/lock', {'password': 'manager123'})
        check(locked['study']['status'] == 'locked', '研究锁库成功')
        locked_terms = coder.ok('GET', '/api/studies/1/terms')
        check(all(t['status'] == 'locked' for t in locked_terms['terms']), '锁库后全部术语状态为已锁定')
        status, _, _ = coder.req('POST', f"/api/terms/{all_terms[0]['id']}/code", {'dictType': 'meddra', 'code': 'x'})
        check(status == 409, '锁库后禁止修改编码（409）')
        status, _, _ = manager.req('POST', '/api/studies/1/unlock', {'password': 'manager123', 'reason': ''})
        check(status == 400, '解锁必须填写理由')
        unlocked = manager.ok('POST', '/api/studies/1/unlock', {'password': 'manager123', 'reason': '冒烟测试解锁'})
        check(unlocked['study']['status'] == 'active', '研究解锁成功')
        unlocked_terms = coder.ok('GET', '/api/studies/1/terms')
        check(all(t['status'] == 'reviewed' for t in unlocked_terms['terms']), '解锁后术语恢复为已复核')

        for report_type in ['coding', 'unique', 'queries', 'soc', 'audit', 'synonyms']:
            status, data, headers = coder.req('GET', f'/api/studies/1/reports/export?type={report_type}')
            check(status == 200 and 'text/csv' in str(headers.get('content-type'))
                  and isinstance(data, str) and len(data) > 20, f'导出 CSV：{report_type}')
        status, coding_csv, _ = coder.req('GET', '/api/studies/1/reports/export?type=coding')
        check('AE-001' in coding_csv and 'record_key' in coding_csv, '编码结果 CSV 含表头与术语数据')
        audit_data = coder.ok('GET', '/api/studies/1/audit?limit=200')
        check(audit_data['chain']['valid'] is True and audit_data['chain']['count'] > 20, '审计日志哈希链校验通过')
        actions = {e['action'] for e in audit_data['entries']}
        check({'study.locked', 'study.unlocked', 'query.closed', 'coding.review_modified'}.issubset(actions),
              '审计条目覆盖锁库/解锁/质疑/复核修改')

        status, _, _ = readonly.req('POST', f"/api/terms/{all_terms[0]['id']}/code", {'dictType': 'meddra', 'code': 'x'})
        check(status == 403, '只读用户不可提交编码（403）')
        readonly_summary = readonly.ok('GET', '/api/studies/1/summary')
        check(readonly_summary['stats']['total'] == 21, '只读用户可查看概览')
        status, _, _ = coder.req('GET', '/api/settings/ai')
        check(status == 403, '非管理员不可查看 AI 配置（403）')
        admin_ai = admin.ok('GET', '/api/settings/ai')
        check(bool(admin_ai['ai']) and 'apiKey' not in admin_ai['ai'], '管理员获取 AI 配置且不回显 API Key')
        status, _, _ = coder.req('GET', '/api/dictionaries')
        check(status == 403, '非管理员不可查看官方词典列表（403）')
        admin_dicts = admin.ok('GET', '/api/dictionaries')
        check(
            len(admin_dicts['dictionaries']) >= 2
            and all({'type', 'version', 'language', 'termCount', 'is_demo', 'creatorName'}.issubset(d.keys())
                    for d in admin_dicts['dictionaries']),
            '管理员获取官方词典版本列表（含创建人与术语数）',
        )

        print(f'\n冒烟测试全部通过：{passed} 项断言', flush=True)
    except Exception as exc:
        print(f'\n冒烟测试失败：{exc}', flush=True)
        try:
            with open(log_path, 'r', encoding='utf-8', errors='replace') as f:
                print('--- 服务日志 ---\n' + f.read()[-3000:], flush=True)
        except Exception:
            pass
        raise
    finally:
        if child:
            child.terminate()
            try:
                child.wait(timeout=5)
            except Exception:
                child.kill()
        drop_database()
        try:
            os.remove(log_path)
        except Exception:
            pass


if __name__ == '__main__':
    main()

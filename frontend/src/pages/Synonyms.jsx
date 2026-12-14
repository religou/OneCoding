import { useCallback, useEffect, useState } from 'react';
import { Button, Card, Empty, Input, Modal, Select, Spin, message } from 'antd';
import { api, formatApiError } from '../api.js';
import { useApp } from '../AppContext.js';
import { SYN_STATUS_LABELS, candidateDetail, fmtDate } from '../constants.js';
import {
  Banner,
  ESignModal,
  ErrorAlert,
  FormError,
  PageHeader,
  SoftTag,
  SynStatusTag,
} from '../common.jsx';

const STATUS_OPTIONS = [{ value: '', label: '全部状态' }, ...Object.entries(SYN_STATUS_LABELS).map(([value, label]) => ({ value, label }))];

export default function Synonyms() {
  const { studyId, user } = useApp();
  const [status, setStatus] = useState('');
  const [synonyms, setSynonyms] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [addOpen, setAddOpen] = useState(false);
  const [scopeType, setScopeType] = useState('global');
  const [dictType, setDictType] = useState('meddra');
  const [sourceText, setSourceText] = useState('');
  const [targetCode, setTargetCode] = useState('');
  const [targetLabel, setTargetLabel] = useState('');
  const [reason, setReason] = useState('');
  const [lookupQ, setLookupQ] = useState('');
  const [lookupResults, setLookupResults] = useState(null);
  const [lookupLoading, setLookupLoading] = useState(false);
  const [addError, setAddError] = useState('');
  const [addSubmitting, setAddSubmitting] = useState(false);

  const [approveTarget, setApproveTarget] = useState(null);

  const [disableTarget, setDisableTarget] = useState(null);
  const [disableReason, setDisableReason] = useState('');
  const [disableError, setDisableError] = useState('');
  const [disableSubmitting, setDisableSubmitting] = useState(false);

  const load = useCallback(async (st) => {
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams();
      if (st) qs.set('status', st);
      const res = await api(`/api/studies/${studyId}/synonyms?${qs.toString()}`);
      setSynonyms(res.synonyms || []);
    } catch (err) {
      setError(err.message || '加载失败');
    } finally {
      setLoading(false);
    }
  }, [studyId]);

  useEffect(() => {
    load(status);
  }, [load, status]);

  const canManage = ['admin', 'study_manager'].includes(user.role);

  const openAdd = () => {
    setScopeType('global');
    setDictType('meddra');
    setSourceText('');
    setTargetCode('');
    setTargetLabel('');
    setReason('');
    setLookupQ('');
    setLookupResults(null);
    setAddError('');
    setAddOpen(true);
  };

  const doLookup = async () => {
    const q = lookupQ.trim();
    if (!q) {
      message.warning('请输入查找关键词');
      return;
    }
    setLookupLoading(true);
    try {
      const qs = new URLSearchParams({ q, dictType });
      const res = await api(`/api/studies/${studyId}/dictionary/search?${qs.toString()}`);
      setLookupResults((res.results || []).slice(0, 8));
    } catch (err) {
      setLookupResults(null);
      setAddError(formatApiError(err));
    } finally {
      setLookupLoading(false);
    }
  };

  const pickCandidate = (c) => {
    setTargetCode(c.code);
    setTargetLabel(`已选择：${c.code} ${c.nameZh || c.name}`);
  };

  const onDictTypeChange = (val) => {
    setDictType(val);
    setLookupResults(null);
    setTargetCode('');
    setTargetLabel('');
  };

  const submitAdd = async () => {
    setAddError('');
    if (!sourceText.trim()) {
      setAddError('同义词原文不能为空');
      return;
    }
    if (!targetCode.trim()) {
      setAddError('请填写或选择目标编码');
      return;
    }
    setAddSubmitting(true);
    try {
      await api(`/api/studies/${studyId}/synonyms`, {
        method: 'POST',
        body: {
          scopeType,
          dictType,
          sourceText: sourceText.trim(),
          targetCode: targetCode.trim(),
          reason: reason.trim(),
        },
      });
      setAddOpen(false);
      message.success('同义词草稿已保存，等待审批启用');
      await load(status);
    } catch (err) {
      setAddError(formatApiError(err));
    } finally {
      setAddSubmitting(false);
    }
  };

  const submitDisable = async () => {
    setDisableError('');
    if (!disableReason.trim()) {
      setDisableError('请填写停用原因');
      return;
    }
    setDisableSubmitting(true);
    try {
      await api(`/api/synonyms/${disableTarget.id}/disable`, { method: 'POST', body: { reason: disableReason.trim() } });
      setDisableTarget(null);
      message.success('同义词已停用');
      await load(status);
    } catch (err) {
      setDisableError(formatApiError(err));
    } finally {
      setDisableSubmitting(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="同义词管理"
        subtitle="作用域优先级：研究级 > 全局级；审批启用后参与确定性精确匹配"
        extra={<Button type="primary" onClick={openAdd}>新增同义词</Button>}
      />

      <div className="card filter-bar">
        <div className="filter-field" style={{ maxWidth: 240 }}>
          <div className="field-label">状态</div>
          <Select value={status} onChange={setStatus} options={STATUS_OPTIONS} style={{ width: '100%' }} />
        </div>
      </div>

      {error ? <ErrorAlert error={error} /> : null}

      <Spin spinning={loading}>
        {synonyms.length ? (
          <div className="synonym-list">
            {synonyms.map((s) => {
              const ownDraft = s.status === 'draft' && s.created_by === user.id;
              return (
                <div className="synonym-item card" key={s.id}>
                  <div className="synonym-top">
                    <div>
                      <span className="synonym-source">{s.source_text}</span>
                      <span className="muted"> → </span>
                      <span className="synonym-target"><span className="mono">{s.target_code}</span> {s.target_name || ''}</span>
                    </div>
                    <div className="pill-row">
                      <SoftTag color={s.scope_type === 'study' ? 'cyan' : 'default'}>{s.scope_type === 'study' ? '研究级' : '全局级'}</SoftTag>
                      <SoftTag color="default">{s.dict_type === 'whodrug' ? 'WHO Drug' : 'MedDRA'}</SoftTag>
                      <SynStatusTag status={s.status} />
                    </div>
                  </div>
                  <div className="meta-row">
                    <span>版本 v{s.version || 1}</span>
                    <span>提交：{s.created_by_name || '-'} · {fmtDate(s.created_at)}</span>
                    {s.approved_by_name ? <span>审批：{s.approved_by_name} · {fmtDate(s.approved_at)}</span> : null}
                    {s.reason ? <span>理由：{s.reason}</span> : null}
                  </div>
                  <div className="pill-row">
                    {s.status === 'draft' && canManage && s.created_by !== user.id ? (
                      <Button size="small" type="primary" onClick={() => setApproveTarget(s)}>审批启用（电子签名）</Button>
                    ) : null}
                    {ownDraft ? <span className="muted small">审批人不得为提交人本人，需由另一名管理员/研究管理员审批</span> : null}
                    {s.status === 'active' && canManage ? (
                      <Button
                        size="small"
                        danger
                        onClick={() => {
                          setDisableTarget(s);
                          setDisableReason('');
                          setDisableError('');
                        }}
                      >
                        停用
                      </Button>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <Card className="oc-card">
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={<span><strong>暂无同义词</strong><br />可点击右上角新增。</span>} />
          </Card>
        )}
      </Spin>

      <Modal
        open={addOpen}
        title="新增同义词"
        width={760}
        onCancel={() => (addSubmitting ? null : setAddOpen(false))}
        footer={[
          <Button key="cancel" onClick={() => setAddOpen(false)} disabled={addSubmitting}>取消</Button>,
          <Button key="ok" type="primary" loading={addSubmitting} onClick={submitAdd}>保存草稿</Button>,
        ]}
      >
        <div className="modal-stack">
          <Banner type="info">新增同义词为草稿状态，须由另一名研究管理员或系统管理员审批并电子签名后方可生效；研究级同义词优先于全局级。</Banner>
          <div className="form-inline">
            <div style={{ flex: 1 }}>
              <div className="field-label">作用域</div>
              <Select
                value={scopeType}
                onChange={setScopeType}
                style={{ width: '100%' }}
                options={[
                  { value: 'global', label: '全局级' },
                  { value: 'study', label: '本研究级' },
                ]}
              />
            </div>
            <div style={{ flex: 1 }}>
              <div className="field-label">词典</div>
              <Select
                value={dictType}
                onChange={onDictTypeChange}
                style={{ width: '100%' }}
                options={[
                  { value: 'meddra', label: 'MedDRA' },
                  { value: 'whodrug', label: 'WHO Drug' },
                ]}
              />
            </div>
          </div>
          <div>
            <div className="field-label">同义词原文</div>
            <Input
              value={sourceText}
              onChange={(e) => setSourceText(e.target.value)}
              placeholder="如 头疼、发烧、泰诺林"
              autoFocus
            />
          </div>
          <div>
            <div className="field-label">检索并选择目标编码</div>
            <Input.Search
              value={lookupQ}
              onChange={(e) => setLookupQ(e.target.value)}
              onSearch={doLookup}
              enterButton="查找"
              loading={lookupLoading}
              placeholder="输入目标术语关键词，如 头痛、Headache、Paracetamol"
            />
            <div className="search-results">
              {lookupResults === null ? null : lookupResults.length ? lookupResults.map((c) => (
                <div className="sr-item" key={c.code}>
                  <div className="cand-main">
                    <span className="cand-code">{c.code}</span>
                    <span className="cand-name">
                      {c.nameZh || c.name}
                      {c.nameZh && c.name && c.nameZh !== c.name ? <span className="muted small"> {c.name}</span> : null}
                    </span>
                    <span className="cand-detail">{candidateDetail(c)}</span>
                  </div>
                  <div className="cand-actions">
                    {c.selectable === false ? <SoftTag color="orange">非现行</SoftTag> : (
                      <Button size="small" onClick={() => pickCandidate(c)}>选择</Button>
                    )}
                  </div>
                </div>
              )) : <div className="muted small">未找到候选，请调整关键词。</div>}
            </div>
          </div>
          <div>
            <div className="field-label">目标编码</div>
            <Input
              value={targetCode}
              onChange={(e) => setTargetCode(e.target.value)}
              placeholder="也可直接填写编码，如 10000001 / W100001"
            />
            {targetLabel ? <div className="muted small" style={{ marginTop: 4 }}>{targetLabel}</div> : null}
          </div>
          <div>
            <div className="field-label">理由</div>
            <Input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="例如：研究中心常用俗称，经医学审核确认映射"
            />
          </div>
          <FormError message={addError} />
        </div>
      </Modal>

      <ESignModal
        open={Boolean(approveTarget)}
        title="同义词审批 · 电子签名"
        actionLabel="签署并启用"
        onClose={() => setApproveTarget(null)}
        detail={approveTarget ? (
          <Banner type="neutral">
            同义词「<b>{approveTarget.source_text}</b>」→ <b>{approveTarget.target_code} {approveTarget.target_name || ''}</b>（{approveTarget.dict_type === 'whodrug' ? 'WHO Drug' : 'MedDRA'}，{approveTarget.scope_type === 'study' ? '研究级' : '全局级'}）<br />
            审批启用后，入库预编码与编码工作台将按作用域优先级使用该同义词进行确定性匹配。
          </Banner>
        ) : null}
        onConfirm={async (password) => {
          await api(`/api/synonyms/${approveTarget.id}/approve`, { method: 'POST', body: { password, reason: '审批通过' } });
          message.success('同义词已审批启用');
          await load(status);
        }}
      />

      <Modal
        open={Boolean(disableTarget)}
        title="停用同义词"
        width={560}
        onCancel={() => (disableSubmitting ? null : setDisableTarget(null))}
        footer={[
          <Button key="cancel" onClick={() => setDisableTarget(null)} disabled={disableSubmitting}>取消</Button>,
          <Button key="ok" danger loading={disableSubmitting} onClick={submitDisable}>确认停用</Button>,
        ]}
      >
        <div className="modal-stack">
          <Banner type="warn">停用后该同义词不再参与匹配，历史编码不受影响。操作将记录审计日志。</Banner>
          <div>
            <div className="field-label">停用理由</div>
            <Input.TextArea
              rows={4}
              value={disableReason}
              onChange={(e) => setDisableReason(e.target.value)}
              placeholder="请填写停用原因"
            />
          </div>
          <FormError message={disableError} />
        </div>
      </Modal>
    </div>
  );
}

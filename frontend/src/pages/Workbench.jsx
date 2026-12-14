import { useCallback, useEffect, useRef, useState } from 'react';
import { Button, Card, Empty, Input, Modal, Progress, Select, Spin, message } from 'antd';
import { api, formatApiError } from '../api.js';
import { useApp } from '../AppContext.js';
import {
  CTX_LABELS,
  FORM_LABELS,
  QUERY_REASONS,
  QUERY_TYPES,
  REVIEW_STATUS_LABELS,
  ROLE_LABELS,
  SOURCE_LABELS,
  STAGE_LABELS,
  STATUS_LABELS,
  candidateDetail,
  fmtDate,
  pct,
} from '../constants.js';
import {
  Banner,
  ESignModal,
  FormError,
  QueryStatusTag,
  SoftTag,
  SugStatusTag,
  TermStatusTag,
} from '../common.jsx';

const STATUS_OPTIONS = [{ value: '', label: '全部状态' }, ...Object.entries(STATUS_LABELS).map(([value, label]) => ({ value, label }))];
const FORM_OPTIONS = [{ value: '', label: '全部表单' }, ...Object.entries(FORM_LABELS).map(([value, label]) => ({ value, label }))];

function buildQuery(f) {
  const qs = new URLSearchParams();
  if (f.status) qs.set('status', f.status);
  if (f.form) qs.set('form', f.form);
  if (f.q) qs.set('q', f.q);
  return qs.toString();
}

function QueueItem({ t, active, onSelect }) {
  const sug = t.suggestion || {};
  const sugLabel = sug.status === 'ready'
    ? (sug.topName
      ? `${sug.topName}${sug.topConfidence !== null && sug.topConfidence !== undefined ? ` ${pct(sug.topConfidence)}` : ''}`
      : '已生成 · 未命中候选')
    : ({ none: '未生成', processing: '生成中', failed: '失败', expired: '已过期' }[sug.status] || sug.status || '未生成');
  const sae = t.context && t.context.sae === true;
  return (
    <button
      type="button"
      className={`queue-item ${active ? 'active' : ''}`}
      onClick={() => onSelect(t.id)}
    >
      <div className="qi-top">
        <span className="qi-key">{t.recordKey}</span>
        <TermStatusTag status={t.status} />
      </div>
      <div className="qi-verbatim">{t.verbatim}</div>
      <div className="qi-meta">
        <span>{t.form === 'CM' ? 'CM' : (FORM_LABELS[t.form] || t.form)}</span>
        {sae ? <SoftTag color="red">SAE</SoftTag> : null}
        <span>· 建议：{sugLabel}</span>
      </div>
    </button>
  );
}

function StageSteps({ td }) {
  const stages = (td.actions && td.actions.reviewStages) || [];
  if (stages.length === 0) return <span className="stage-step done">单人编码模式（按研究配置免复核）</span>;
  const complete = ['reviewed', 'locked'].includes(td.status);
  const curIdx = stages.indexOf(td.reviewStage);
  return stages.map((st, i) => {
    let cls = '';
    if (complete || (curIdx > -1 && i < curIdx)) cls = 'done';
    else if (!complete && i === curIdx) cls = 'current';
    return (
      <span key={st} className="stage-wrap">
        {i > 0 ? <span className="muted small stage-arrow">→</span> : null}
        <span className={`stage-step ${cls}`}>{i + 1}. {STAGE_LABELS[st] || st}</span>
      </span>
    );
  });
}

function ContextChips({ ctx }) {
  const keys = Object.keys(ctx || {}).filter((k) => ctx[k] !== null && ctx[k] !== undefined && ctx[k] !== '');
  if (!keys.length) return <span className="muted small">无额外上下文</span>;
  return keys.map((k) => {
    let val = ctx[k];
    if (typeof val === 'boolean') val = val ? '是' : '否';
    else if (val && typeof val === 'object') val = JSON.stringify(val);
    const isSae = k === 'sae' && ctx[k] === true;
    return (
      <span key={k} className={`chip ${isSae ? 'sae' : ''}`}>
        <b>{CTX_LABELS[k] || k}</b> {val}
      </span>
    );
  });
}

export default function Workbench() {
  const { studyId, user } = useApp();
  const initialTermRef = useRef(Number(new URLSearchParams(window.location.search).get('term')) || null);

  const [filter, setFilter] = useState({ status: '', form: '', q: '' });
  const [qDraft, setQDraft] = useState('');
  const [terms, setTerms] = useState([]);
  const [termsLoading, setTermsLoading] = useState(true);
  const [selectedId, setSelectedId] = useState(null);
  const [detail, setDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const [assistant, setAssistant] = useState(null);
  const [assistantLoading, setAssistantLoading] = useState(false);
  const [dictQuery, setDictQuery] = useState('');
  const [dictResults, setDictResults] = useState(null);
  const [dictLoading, setDictLoading] = useState(false);

  const [comment, setComment] = useState('');
  const [newCode, setNewCode] = useState('');
  const [overrideReason, setOverrideReason] = useState('');
  const [codingBusy, setCodingBusy] = useState(false);

  const [queryOpen, setQueryOpen] = useState(false);
  const [queryType, setQueryType] = useState(QUERY_TYPES[0]);
  const [reasonCode, setReasonCode] = useState(QUERY_REASONS[0]);
  const [queryMessage, setQueryMessage] = useState('');
  const [queryError, setQueryError] = useState('');
  const [querySubmitting, setQuerySubmitting] = useState(false);

  const [esign, setEsign] = useState(null);

  const selectedRef = useRef(selectedId);
  selectedRef.current = selectedId;
  const detailRef = useRef(detail);
  detailRef.current = detail;

  const resetTermPanels = () => {
    setAssistant(null);
    setDictResults(null);
    setDictQuery('');
    setComment('');
    setNewCode('');
    setOverrideReason('');
  };

  const loadTermsQuiet = useCallback(async () => {
    try {
      const res = await api(`/api/studies/${studyId}/terms?${buildQuery(filter)}`);
      setTerms(res.terms || []);
    } catch {
      /* ignore */
    }
  }, [studyId, filter]);
  const refreshTermsRef = useRef(loadTermsQuiet);
  refreshTermsRef.current = loadTermsQuiet;

  const selectTerm = useCallback((id) => {
    if (!id) return;
    setSelectedId(id);
    setDetail(null);
    setDetailLoading(true);
    resetTermPanels();
  }, []);

  const mountedStudyRef = useRef(studyId);
  useEffect(() => {
    if (mountedStudyRef.current === studyId) return;
    mountedStudyRef.current = studyId;
    initialTermRef.current = null;
    setSelectedId(null);
    setDetail(null);
    setTerms([]);
    resetTermPanels();
    const url = new URL(window.location.href);
    url.searchParams.delete('term');
    window.history.replaceState({}, '', url);
  }, [studyId]);

  useEffect(() => {
    if (!selectedId) return;
    const url = new URL(window.location.href);
    if (url.searchParams.get('term') !== String(selectedId)) {
      url.searchParams.set('term', String(selectedId));
      window.history.replaceState({}, '', url);
    }
  }, [selectedId]);

  useEffect(() => {
    let alive = true;
    setTermsLoading(true);
    api(`/api/studies/${studyId}/terms?${buildQuery(filter)}`)
      .then((res) => {
        if (!alive) return;
        const list = res.terms || [];
        setTerms(list);
        const wanted = initialTermRef.current;
        initialTermRef.current = null;
        setSelectedId((prev) => {
          if (prev && list.some((t) => t.id === prev)) return prev;
          if (wanted && list.some((t) => t.id === wanted)) return wanted;
          const prefer = list.find((t) => ['pending', 'returned'].includes(t.status))
            || list.find((t) => t.status === 'coded')
            || list[0]
            || null;
          return prefer ? prefer.id : null;
        });
      })
      .catch((err) => {
        if (alive && err.status !== 401) message.error(err.message || '加载术语队列失败');
      })
      .finally(() => {
        if (alive) setTermsLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [studyId, filter]);

  useEffect(() => {
    if (!selectedId) {
      setDetail(null);
      setDetailLoading(false);
      return undefined;
    }
    let alive = true;
    setDetailLoading(true);
    resetTermPanels();
    api(`/api/terms/${selectedId}`)
      .then((res) => {
        if (alive) setDetail(res.term);
      })
      .catch((err) => {
        if (alive && err.status !== 401) message.error(err.message || '加载术语详情失败');
      })
      .finally(() => {
        if (alive) setDetailLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [selectedId]);

  const sugStatus = detail && detail.suggestion ? detail.suggestion.status : 'none';
  useEffect(() => {
    if (!selectedId) return undefined;
    if (!['processing', 'none'].includes(sugStatus)) return undefined;
    const timer = setInterval(async () => {
      try {
        const res = await api(`/api/terms/${selectedId}`);
        if (selectedRef.current !== selectedId) return;
        const prevStatus = detailRef.current && detailRef.current.suggestion ? detailRef.current.suggestion.status : 'none';
        const nextStatus = res.term.suggestion ? res.term.suggestion.status : 'none';
        setDetail((prev) => (prev && prev.id === selectedId ? res.term : prev));
        if (nextStatus !== prevStatus) {
          await refreshTermsRef.current();
          if (!assistant && nextStatus === 'ready') {
            /* assistant stays cleared on status change */
          }
        }
      } catch {
        /* ignore polling errors */
      }
    }, 1600);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId, sugStatus]);

  const afterTermMutation = async (term) => {
    setDetail(term);
    setAssistant(null);
    setDictResults(null);
    setDictQuery('');
    await loadTermsQuiet();
  };

  const doPrecode = async () => {
    const td = detail;
    if (!td) return;
    try {
      await api(`/api/terms/${td.id}/precode`, { method: 'POST', body: {} });
      message.info('已加入预编码队列');
      setDetail((prev) => (prev && prev.id === td.id
        ? { ...prev, suggestion: { ...(prev.suggestion || {}), status: 'processing', suggestions: [] } }
        : prev));
    } catch (err) {
      if (err.status !== 401) message.error(formatApiError(err));
    }
  };

  const doCode = async (code) => {
    const td = detail;
    if (!td || !code || codingBusy) return;
    if (!td.actions.canCode) {
      message.error('当前角色或术语状态不可提交编码');
      return;
    }
    const or = overrideReason.trim();
    if (td.coding && !or) {
      message.error('重新编码必须填写修改理由');
      return;
    }
    setCodingBusy(true);
    try {
      const res = await api(`/api/terms/${td.id}/code`, {
        method: 'POST',
        body: { dictType: td.form === 'CM' ? 'whodrug' : 'meddra', code, overrideReason: or },
      });
      message.success('编码已提交，已进入研究配置的复核流程');
      await afterTermMutation(res.term);
    } catch (err) {
      if (err.status !== 401) message.error(formatApiError(err));
    } finally {
      setCodingBusy(false);
    }
  };

  const doDictSearch = async () => {
    const td = detail;
    if (!td) return;
    const q = dictQuery.trim();
    if (!q) {
      message.warning('请输入检索关键词');
      return;
    }
    setDictLoading(true);
    try {
      const qs = new URLSearchParams({ q, dictType: td.form === 'CM' ? 'whodrug' : 'meddra', form: td.form });
      const res = await api(`/api/studies/${studyId}/dictionary/search?${qs.toString()}`);
      setDictResults(res.results || []);
    } catch (err) {
      if (err.status !== 401) message.error(formatApiError(err));
    } finally {
      setDictLoading(false);
    }
  };

  const doAssistant = async () => {
    const td = detail;
    if (!td) return;
    setAssistantLoading(true);
    try {
      const res = await api(`/api/terms/${td.id}/assistant`, { method: 'POST', body: {} });
      if (selectedRef.current === td.id) setAssistant(res.assistant);
    } catch (err) {
      if (err.status !== 401) message.error(formatApiError(err));
    } finally {
      setAssistantLoading(false);
    }
  };

  const openQueryModal = (draft) => {
    const td = detail;
    if (!td || !td.actions.canQuery) return;
    setQueryType(QUERY_TYPES[0]);
    setReasonCode(QUERY_REASONS[0]);
    setQueryMessage(draft || '');
    setQueryError('');
    setQueryOpen(true);
  };

  const submitQuery = async () => {
    const td = detail;
    if (!td) return;
    if (!queryMessage.trim()) {
      setQueryError('请输入质疑内容');
      return;
    }
    setQueryError('');
    setQuerySubmitting(true);
    try {
      const res = await api(`/api/terms/${td.id}/query`, {
        method: 'POST',
        body: { queryType, reasonCode, message: queryMessage.trim() },
      });
      setQueryOpen(false);
      message.success('质疑已发起');
      await afterTermMutation(res.term);
    } catch (err) {
      setQueryError(formatApiError(err));
    } finally {
      setQuerySubmitting(false);
    }
  };

  const openReviewApprove = () => {
    const td = detail;
    if (!td || !td.actions.canReview) return;
    const c = comment.trim();
    const nc = newCode.trim();
    const modified = Boolean(nc && td.coding && nc !== td.coding.code);
    if (modified && !c) {
      message.error('修改编码必须填写理由');
      return;
    }
    setEsign({
      title: '复核批准 · 电子签名',
      actionLabel: modified ? '签署并批准修改' : '签署并批准',
      danger: false,
      detail: (
        <Banner type="neutral">
          术语：<b>{td.recordKey}</b>「{td.verbatim}」<br />
          阶段：<b>{STAGE_LABELS[td.reviewStage] || td.reviewStage}</b><br />
          当前编码：<b>{td.coding.code} {td.coding.nameZh || td.coding.name}</b>
          {modified ? (<><br />修改为：<b>{nc}</b><br />修改理由：{c}</>) : null}
          {!modified && c ? (<><br />复核意见：{c}</>) : null}
        </Banner>
      ),
      onConfirm: async (password) => {
        const res = await api(`/api/terms/${td.id}/review`, {
          method: 'POST',
          body: { decision: 'approve', password, comment: c, reason: c, newCode: modified ? nc : undefined },
        });
        message.success(modified ? '已修改编码并签署批准' : '已签署批准');
        await afterTermMutation(res.term);
      },
    });
  };

  const openReviewReturn = () => {
    const td = detail;
    if (!td || !td.actions.canReview) return;
    const c = comment.trim();
    if (!c) {
      message.error('退回必须填写理由');
      return;
    }
    setEsign({
      title: '退回修改 · 电子签名',
      actionLabel: '签署并退回',
      danger: true,
      detail: (
        <Banner type="neutral">
          术语：<b>{td.recordKey}</b>「{td.verbatim}」<br />
          当前阶段：<b>{STAGE_LABELS[td.reviewStage] || td.reviewStage}</b><br />
          退回理由：{c}
        </Banner>
      ),
      onConfirm: async (password) => {
        const res = await api(`/api/terms/${td.id}/review`, {
          method: 'POST',
          body: { decision: 'return', password, reason: c, comment: c },
        });
        message.success('已退回编码员修改');
        await afterTermMutation(res.term);
      },
    });
  };

  useEffect(() => {
    const onKey = (e) => {
      if (!detail || esign || queryOpen) return;
      const t = e.target;
      if (t && ['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON', 'A'].includes(t.tagName)) return;
      if (t && t.isContentEditable) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const key = e.key.toLowerCase();
      if (key === 'j' || key === 'k') {
        if (!terms.length) return;
        const idx = terms.findIndex((x) => x.id === selectedId);
        if (idx === -1) return;
        const nextIdx = key === 'j' ? Math.min(terms.length - 1, idx + 1) : Math.max(0, idx - 1);
        if (nextIdx !== idx) {
          e.preventDefault();
          selectTerm(terms[nextIdx].id);
        }
      } else if (key === 'a') {
        const sug = detail.suggestion;
        if (detail.actions.canCode && sug && sug.status === 'ready' && sug.topCode
          && sug.suggestions && sug.suggestions[0] && sug.suggestions[0].selectable !== false) {
          e.preventDefault();
          doCode(sug.topCode);
        }
      } else if (key === 'q') {
        if (detail.actions.canQuery) {
          e.preventDefault();
          openQueryModal('');
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const changeFilter = (patch) => {
    setFilter((f) => ({ ...f, ...patch }));
    setSelectedId(null);
    setDetail(null);
    setDetailLoading(false);
    resetTermPanels();
  };

  const applyQ = () => {
    const q = qDraft.trim();
    setFilter((f) => ({ ...f, q }));
    setSelectedId(null);
    setDetail(null);
    resetTermPanels();
  };

  let detailContent;
  if (detailLoading && !detail) {
    detailContent = <div className="card"><div className="content-loading"><Spin size="small" /> 加载术语详情…</div></div>;
  } else if (detail) {
    detailContent = renderTermDetail();
  } else {
    detailContent = (
      <div className="card">
        <div className="empty">
          <strong>请从左侧队列选择术语</strong>
          当前筛选条件下暂无可处理术语，可调整筛选或导入新术语。
        </div>
      </div>
    );
  }

  function renderSuggestionCard(td) {
    const sug = td.suggestion || { status: 'none', suggestions: [] };
    const canCode = td.actions.canCode;
    const status = sug.status || 'none';
    const canPrecode = !['locked'].includes(td.status)
      && !['locked', 'closed', 'archived'].includes(td.study.status)
      && !['readonly', 'sponsor_approver'].includes(user.role);
    const regenBtn = canPrecode ? <Button size="small" onClick={doPrecode}>重新生成建议</Button> : null;
    let body = null;

    if (status === 'processing' || status === 'none') {
      body = (
        <>
          <Banner type="info">
            <span className="oc-spinner small" style={{ display: 'inline-block', verticalAlign: -2, marginRight: 6 }} />
            {status === 'processing' ? '预编码建议处理中，完成后自动显示…' : '尚未生成预编码建议。'}
          </Banner>
          {regenBtn ? <div style={{ marginTop: 10 }}>{regenBtn}</div> : null}
        </>
      );
    } else if (status === 'failed') {
      body = (
        <>
          <Banner type="danger"><strong>预编码生成失败：</strong>{sug.error || '未知错误'}</Banner>
          {regenBtn ? <div style={{ marginTop: 10 }}>{regenBtn}</div> : null}
        </>
      );
    } else if (status === 'expired') {
      body = (
        <>
          <Banner type="warn"><strong>建议已过期：</strong>源数据或词典版本变化后建议自动失效，正式编码前请重新生成。</Banner>
          {regenBtn ? <div style={{ marginTop: 10 }}>{regenBtn}</div> : null}
        </>
      );
    } else {
      const items = sug.suggestions || [];
      if (!items.length) {
        body = (
          <>
            <Banner type="neutral">绑定词典中未找到候选。请使用手工词典检索，或发起编码质疑要求研究中心澄清。</Banner>
            {regenBtn ? <div style={{ marginTop: 10 }}>{regenBtn}</div> : null}
          </>
        );
      } else {
        const top = items[0];
        const conf = top.confidence !== null && top.confidence !== undefined ? top.confidence : sug.topConfidence;
        const rationale = top.rationale || sug.topReasoning || '';
        const sourceLabel = SOURCE_LABELS[sug.source] || sug.source || '-';
        const topName = top.nameZh || top.name;
        const subName = top.nameZh && top.name && top.nameZh !== top.name ? top.name : '';
        const others = items.slice(1, 8);
        const sourceColor = ['synonym', 'exact'].includes(sug.source) ? 'cyan'
          : ['AI', 'ai'].includes(sug.source) ? 'purple'
            : sug.source === 'heuristic' ? 'orange' : 'default';
        body = (
          <>
            <div className="st-top-line" style={{ marginBottom: 8 }}>
              <div className="pill-row">
                <SoftTag color={sourceColor}>{sourceLabel}</SoftTag>
                {sug.modelVersion ? <SoftTag color="default">模型 {sug.modelVersion}</SoftTag> : null}
                <span className="muted small">生成 {fmtDate(sug.generatedAt)}</span>
              </div>
              {regenBtn}
            </div>
            {sug.source === 'heuristic' ? (
              <div style={{ marginBottom: 9 }}>
                <Banner type="warn">当前未配置可用大模型或模型调用失败，已降级为启发式候选排序；请人工核对词典层级与上下文后确认。</Banner>
              </div>
            ) : null}
            <div className="suggestion-top">
              <div>
                <span className="st-code">{top.code}</span>
                <div className="st-name">{topName}</div>
                {subName ? <div className="st-sub">{subName}</div> : null}
                <div className="st-sub" style={{ marginTop: 3 }}>{candidateDetail(top)}</div>
              </div>
              <div className="conf-row">
                <span>置信度</span>
                <div className="conf-track">
                  <span style={{ width: `${conf !== null && conf !== undefined ? Math.round(conf * 100) : 0}%` }} />
                </div>
                <span>{conf !== null && conf !== undefined ? pct(conf) : '未提供'}</span>
              </div>
              {rationale ? <div className="st-rationale">{rationale}</div> : null}
              <div className="pill-row">
                {canCode && top.selectable !== false ? (
                  <Button type="primary" size="small" loading={codingBusy} onClick={() => doCode(top.code)}>采纳并提交编码</Button>
                ) : (top.selectable === false ? <SoftTag color="orange">非现行 LLT 不可选</SoftTag> : null)}
                {top.selectable === false ? null : (
                  <span className="muted small">{items.length > 1 ? '存在多个候选，请核对差异' : '单一候选，仍需人工确认'}</span>
                )}
              </div>
            </div>
            {others.length ? (
              <>
                <div className="section-title" style={{ margin: '12px 0 0', fontSize: 13 }}>其他候选（{others.length}）</div>
                <div className="candidate-list">
                  {others.map((c) => (
                    <div className="candidate" key={`${c.code}-${c.name || ''}`}>
                      <div className="cand-main">
                        <span className="cand-code">{c.code}{c.matchReason ? ` · ${c.matchReason}` : ''}</span>
                        <span className="cand-name">
                          {c.nameZh || c.name}
                          {c.nameZh && c.name && c.nameZh !== c.name ? <span className="muted small"> {c.name}</span> : null}
                        </span>
                        <span className="cand-detail">{candidateDetail(c)}</span>
                      </div>
                      <div className="cand-actions">
                        {c.selectable === false ? <SoftTag color="orange">非现行</SoftTag> : null}
                        {canCode && c.selectable !== false ? (
                          <Button size="small" onClick={() => doCode(c.code)}>采纳</Button>
                        ) : null}
                      </div>
                    </div>
                  ))}
                </div>
              </>
            ) : null}
          </>
        );
      }
    }

    return (
      <Card
        className="oc-card"
        title="入库预编码建议"
        extra={(
          <div className="card-extra-row">
            <SugStatusTag status={status} />
            <span className="muted small">建议为独立记录，采纳后须按 FR-3.4/3.5 提交正式编码</span>
          </div>
        )}
      >
        {body}
      </Card>
    );
  }

  function renderCodingCard(td) {
    const c = td.coding;
    if (!c) {
      return (
        <Card className="oc-card" title="当前正式编码">
          <Banner type="neutral">尚无编码结果。可从上方建议或手工词典检索选择术语后提交编码。</Banner>
        </Card>
      );
    }
    let hierarchy;
    if (c.dictType === 'whodrug' || (c.payload && c.payload.mpid)) {
      const p = c.payload || {};
      const nodes = [
        `MPID ${p.mpid || '-'}`,
        `成分：${p.ingredientZh || p.ingredient || '-'}`,
        p.atcCode ? `ATC ${p.atcCode} ${p.atcName || ''}` : '无 ATC',
        `剂型：${p.dosageFormZh || p.dosageForm || '-'}`,
        p.routeZh || p.route ? `途径：${p.routeZh || p.route}` : '',
        p.specification ? `规格：${p.specification}` : '',
        p.herbFlag ? '草药制剂' : '',
      ].filter(Boolean);
      hierarchy = (
        <div className="hierarchy">
          {nodes.map((n, i) => (
            <span key={i} className="hier-item">
              {i > 0 ? <span className="arrow">·</span> : null}
              <span className="node">{n}</span>
            </span>
          ))}
        </div>
      );
    } else {
      const p = c.payload || {};
      const nodes = [
        c.code ? `LLT ${c.code} ${p.lltNameZh || p.lltName || c.nameZh || c.name}` : '',
        p.ptCode ? `PT ${p.ptCode} ${p.ptNameZh || p.ptName || ''}` : '',
        p.hltCode ? `HLT ${p.hltCode} ${p.hltNameZh || p.hltName || ''}` : '',
        p.hlgtCode ? `HLGT ${p.hlgtCode} ${p.hlgtNameZh || p.hlgtName || ''}` : '',
        p.socCode || c.socCode ? `SOC ${p.socCode || c.socCode} ${p.socNameZh || p.socName || c.socName || ''}` : '',
      ].filter(Boolean);
      hierarchy = (
        <div className="hierarchy">
          {nodes.map((n, i) => (
            <span key={i} className="hier-item">
              {i > 0 ? <span className="arrow">→</span> : null}
              <span className="node">{n}</span>
            </span>
          ))}
        </div>
      );
    }
    const conf = c.confidence !== null && c.confidence !== undefined ? pct(c.confidence) : '-';
    const reviewColor = c.reviewStatus === 'approved' ? 'green' : (c.reviewStatus === 'returned' ? 'orange' : 'blue');
    return (
      <Card
        className="oc-card"
        title="当前正式编码"
        extra={(
          <div className="card-extra-row">
            <SoftTag color={['AI', 'ai'].includes(c.source) ? 'purple' : 'cyan'}>{SOURCE_LABELS[c.source] || c.source}</SoftTag>
            <SoftTag color={reviewColor}>{REVIEW_STATUS_LABELS[c.reviewStatus] || c.reviewStatus}</SoftTag>
          </div>
        )}
      >
        <div className="st-top-line">
          <div>
            <span className="st-code">{c.code}</span>
            <div className="st-name">{c.nameZh || c.name}</div>
            {c.nameZh && c.name && c.nameZh !== c.name ? <div className="st-sub">{c.name}</div> : null}
            <div className="st-sub" style={{ marginTop: 3 }}>{c.dictType === 'whodrug' ? `WHO Drug ${c.dictVersion || ''}` : `MedDRA ${c.dictVersion || ''}`}</div>
          </div>
          <div className="muted small">置信度：{conf}</div>
        </div>
        {hierarchy}
        {c.rationale ? <div className="st-rationale" style={{ marginTop: 10 }}>{c.rationale}</div> : null}
        <div className="coding-meta">
          <div>提交人：<b>{c.createdByName || '-'}</b> · {fmtDate(c.createdAt)}</div>
          {c.reviewedByName ? <div>复核：<b>{c.reviewedByName}</b> · {fmtDate(c.reviewedAt)}{c.reviewComment ? ` · ${c.reviewComment}` : ''}</div> : null}
          {c.medicalReviewedByName ? <div>医学审核：<b>{c.medicalReviewedByName}</b> · {fmtDate(c.medicalReviewedAt)}</div> : null}
          {c.sponsorApprovedByName ? <div>申办方审批：<b>{c.sponsorApprovedByName}</b> · {fmtDate(c.sponsorApprovedAt)}</div> : null}
          {c.modelVersion ? <div>模型版本：<b>{c.modelVersion}</b></div> : null}
        </div>
      </Card>
    );
  }

  function renderReviewCard(td) {
    const canReview = td.actions.canReview;
    let content = null;
    if (canReview) {
      content = (
        <>
          <div style={{ marginBottom: 10 }}>
            <Banner type="info">当前阶段：<b>{STAGE_LABELS[td.reviewStage] || td.reviewStage}</b>。批准或退回均需电子签名（重新输入登录密码）。</Banner>
          </div>
          <div>
            <div className="field-label">复核意见 / 退回理由 / 修改理由</div>
            <Input.TextArea
              rows={3}
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder="退回时必填；修改编码时必填；退回原因将反馈给编码员"
            />
          </div>
          <div style={{ marginTop: 10 }}>
            <div className="field-label">修改编码（可选，留空表示认可当前编码）</div>
            <Input
              value={newCode}
              onChange={(e) => setNewCode(e.target.value)}
              placeholder={`输入该词典中的其他编码，如 ${td.form === 'CM' ? 'W100002' : '10000001'}`}
            />
          </div>
          <div className="form-hint" style={{ marginTop: 4 }}>仅允许选择绑定词典中的现行可编码术语；修改将记录审计并更新编码来源为人工。</div>
          <div className="review-actions">
            <Button type="primary" onClick={openReviewApprove}>批准并电子签名</Button>
            <Button danger onClick={openReviewReturn}>退回修改</Button>
          </div>
        </>
      );
    } else if (['reviewed', 'locked'].includes(td.status)) {
      content = <Banner type="success">该术语已完成全部复核流程，无待处理复核项。</Banner>;
    } else if (td.status === 'coded') {
      const reqRole = td.actions.requiredReviewRole;
      const selfCoded = td.coding && td.coding.createdBy === user.id;
      content = (
        <>
          <Banner type="neutral">
            当前复核阶段：<b>{STAGE_LABELS[td.reviewStage] || td.reviewStage || '-'}</b>；需要角色：<b>{ROLE_LABELS[reqRole] || reqRole || '-'}</b>。您的角色为 {user.roleLabel}。
          </Banner>
          {selfCoded && reqRole === 'reviewer' ? (
            <div style={{ marginTop: 8 }}>
              <Banner type="warn">职责分离：当前编码由您本人提交，不能由您复核该阶段。</Banner>
            </div>
          ) : null}
        </>
      );
    } else if (td.status === 'returned') {
      content = <Banner type="warn">该术语已被退回，等待编码员修改并重新提交。</Banner>;
    } else if (td.status === 'queried') {
      content = <Banner type="warn">该术语处于质疑中，质疑关闭后将回到待编码状态。</Banner>;
    } else {
      content = <Banner type="neutral">术语尚未提交编码，暂无待复核项。</Banner>;
    }
    return (
      <Card
        className="oc-card"
        title="复核与电子签名"
        extra={(
          <div className="card-extra-row">
            {canReview ? <SoftTag color="cyan">待您处理</SoftTag> : null}
            <span className="muted small">{user.roleLabel}</span>
          </div>
        )}
      >
        {content}
      </Card>
    );
  }

  function renderAssistantCard(td) {
    const a = assistant;
    return (
      <Card
        className="oc-card"
        title="AI 编码助手"
        extra={<SoftTag color="default">基于词典候选</SoftTag>}
      >
        <p className="muted small" style={{ margin: '0 0 10px' }}>
          辅助理解候选差异、生成质疑草稿。发送给外部模型的内容会先去标识化并仅保留最小必要字段；未配置模型时返回基于词典的模板说明，不编造候选之外的概念。
        </p>
        {!a ? (
          <Button loading={assistantLoading} onClick={doAssistant}>生成编码辅助说明</Button>
        ) : (
          <div className="assistant-block">
            <div className="pill-row"><SoftTag color="default">来源：{a.provider}</SoftTag></div>
            {a.warning ? <Banner type="warn">{a.warning}</Banner> : null}
            <div>
              <div className="ab-label">上下文摘要</div>
              <div className="ab-text">{a.summary}</div>
            </div>
            <div>
              <div className="ab-label">候选差异 / 定义说明</div>
              <div className="ab-text">{a.explanation}</div>
            </div>
            <div>
              <div className="ab-label">质疑草稿</div>
              <div className="ab-text">{a.queryDraft}</div>
            </div>
            {(a.citations || []).length ? (
              <div>
                <div className="ab-label">引用来源</div>
                <div className="pill-row">
                  {a.citations.map((c, i) => (
                    <span className="chip" key={i}>
                      <b>{c.code || ''}</b> {c.name || ''} <span className="muted">{c.source || ''}</span>
                    </span>
                  ))}
                </div>
              </div>
            ) : null}
            <div className="pill-row">
              {td.actions.canQuery ? (
                <Button type="primary" size="small" onClick={() => openQueryModal(a.queryDraft || '')}>用此草稿发起质疑</Button>
              ) : null}
              <Button size="small" loading={assistantLoading} onClick={doAssistant}>重新生成</Button>
            </div>
          </div>
        )}
      </Card>
    );
  }

  function renderTermQueries(td) {
    const qs = td.queries || [];
    return (
      <Card className="oc-card" title="本术语质疑记录" extra={<span className="muted small">{qs.length ? `${qs.length} 条` : ''}</span>}>
        {!qs.length ? <span className="muted small">暂无质疑记录</span> : qs.map((q) => (
          <div className="query-mini" key={q.id}>
            <div className="pill-row">
              <QueryStatusTag status={q.status} />
              <strong className="mono">{q.query_no || `Q-${q.id}`}</strong>
              <span className="muted small">{q.query_type || ''} · {q.reason_code || ''}</span>
            </div>
            <div>{q.message}</div>
            {q.answer_text ? <div className="muted small">答复：{q.answer_text}</div> : null}
            {q.close_comment ? <div className="muted small">关闭说明：{q.close_comment}</div> : null}
          </div>
        ))}
      </Card>
    );
  }

  function renderTermDetail() {
    const td = detail;
    const ctx = td.context || {};
    const canCode = td.actions.canCode;
    const canPrecode = !['locked'].includes(td.status)
      && !['locked', 'closed', 'archived'].includes(td.study.status)
      && !['readonly', 'sponsor_approver'].includes(user.role);

    return (
      <>
        <div className="card term-head">
          <div className="term-head-top">
            <span className="term-key">{td.recordKey}</span>
            <SoftTag color="default">{FORM_LABELS[td.form] || td.form}</SoftTag>
            <TermStatusTag status={td.status} />
            {ctx.sae === true ? <span className="chip sae"><b>SAE</b> 是</span> : null}
            {ctx.severity ? <span className="chip"><b>严重程度</b> {ctx.severity}</span> : null}
            <span className="spacer" />
            {canPrecode ? <Button size="small" onClick={doPrecode}>刷新预编码</Button> : null}
          </div>
          <div className="verbatim-box">{td.verbatim}</div>
          <div className="context-chips"><ContextChips ctx={ctx} /></div>
          <div className="pill-row">
            <span className="muted small">复核流程：</span>
            <span className="stage-steps"><StageSteps td={td} /></span>
            {td.sourceUpdatedAt ? <SoftTag color="orange">源数据已更新 {fmtDate(td.sourceUpdatedAt)}</SoftTag> : null}
            <span className="spacer" />
            <span className="muted small">更新于 {fmtDate(td.updatedAt)}</span>
          </div>
          {td.coding && canCode ? (
            <>
              <Banner type="warn">
                当前已有正式编码 <b>{td.coding.code} {td.coding.nameZh || td.coding.name}</b>。提交新编码必须填写修改理由，原编码将被标记为被替代（superseded）。
              </Banner>
              <div>
                <div className="field-label">重新编码修改理由（必填）</div>
                <Input
                  value={overrideReason}
                  onChange={(e) => setOverrideReason(e.target.value)}
                  placeholder="例如：根据复核意见修正 / 补充病历信息后调整编码"
                />
              </div>
            </>
          ) : null}
          {td.status === 'queried' ? <Banner type="warn">该术语处于质疑中。请在“质疑管理”中完成答复与关闭；关闭后原编码将失效并自动重新预编码。</Banner> : null}
          {td.status === 'returned' ? <Banner type="warn">复核已退回该术语，请根据复核意见修改编码后重新提交。</Banner> : null}
        </div>

        <div className="wb-cols">
          <div className="wb-col">
            {renderSuggestionCard(td)}
            {renderCodingCard(td)}
            <Card
              className="oc-card"
              title="手工词典检索"
              extra={<SoftTag color="default">{td.form === 'CM' ? 'WHO Drug' : 'MedDRA'}</SoftTag>}
            >
              <Input.Search
                value={dictQuery}
                onChange={(e) => setDictQuery(e.target.value)}
                onSearch={doDictSearch}
                enterButton="检索"
                loading={dictLoading}
                placeholder="输入中文 / 英文 / 编码，如 头痛、Headache、对乙酰氨基酚"
              />
              <div className="search-results">
                {dictResults !== null ? (
                  dictResults.length ? dictResults.map((c) => (
                    <div className="sr-item" key={c.code}>
                      <div className="cand-main">
                        <span className="cand-code">
                          {c.code}
                          {c.matchReason ? ` · ${c.matchReason}` : ''}
                          {c.score !== undefined && c.score !== null ? ` · 得分 ${c.score}` : ''}
                        </span>
                        <span className="cand-name">
                          {c.nameZh || c.name}
                          {c.nameZh && c.name && c.nameZh !== c.name ? <span className="muted small"> {c.name}</span> : null}
                        </span>
                        <span className="cand-detail">{candidateDetail(c)}</span>
                        {c.definition ? <span className="cand-detail">定义：{String(c.definition).slice(0, 140)}</span> : null}
                      </div>
                      <div className="cand-actions">
                        {c.selectable === false ? <SoftTag color="orange">非现行 LLT</SoftTag> : null}
                        {canCode && c.selectable !== false ? (
                          <Button size="small" onClick={() => doCode(c.code)}>选择编码</Button>
                        ) : null}
                      </div>
                    </div>
                  )) : <div className="empty">未找到匹配候选，请尝试其他关键词或发起质疑。</div>
                ) : (
                  <span className="muted small">
                    输入关键词检索绑定词典。{canCode ? '检索结果可直接选择提交编码。' : '当前角色仅可查看检索结果。'}
                  </span>
                )}
              </div>
            </Card>
          </div>
          <div className="wb-col">
            {renderReviewCard(td)}
            {renderAssistantCard(td)}
            {renderTermQueries(td)}
          </div>
        </div>
      </>
    );
  }

  return (
    <div className="wb-grid">
      <section className="card wb-queue">
        <div className="wb-queue-head">
          <h2>术语队列 <span className="muted small">{terms.length} 条</span></h2>
          <div className="wb-filter-row">
            <Select
              size="small"
              value={filter.status}
              onChange={(v) => changeFilter({ status: v })}
              options={STATUS_OPTIONS}
              style={{ width: '100%' }}
            />
            <Select
              size="small"
              value={filter.form}
              onChange={(v) => changeFilter({ form: v })}
              options={FORM_OPTIONS}
              style={{ width: '100%' }}
            />
          </div>
          <Input
            size="small"
            value={qDraft}
            onChange={(e) => setQDraft(e.target.value)}
            onPressEnter={applyQ}
            placeholder="搜索编号 / 原文，回车筛选"
          />
        </div>
        <div className="wb-queue-list">
          {termsLoading && !terms.length ? (
            <div className="content-loading"><Spin size="small" /> 加载中…</div>
          ) : terms.length ? (
            terms.map((t) => (
              <QueueItem key={t.id} t={t} active={t.id === selectedId} onSelect={selectTerm} />
            ))
          ) : (
            <div className="empty">暂无术语<br /><span className="small">可在“术语队列”中导入 CSV</span></div>
          )}
        </div>
        <div className="card-foot"><span className="muted small">快捷键：J / K 切换术语 · A 采纳首选 · Q 质疑</span></div>
      </section>
      <section className="wb-detail">{detailContent}</section>

      <Modal
        open={queryOpen}
        title="发起编码质疑"
        onCancel={() => (querySubmitting ? null : setQueryOpen(false))}
        width={560}
        footer={[
          <Button key="cancel" onClick={() => setQueryOpen(false)} disabled={querySubmitting}>取消</Button>,
          <Button key="ok" type="primary" loading={querySubmitting} onClick={submitQuery}>发起质疑</Button>,
        ]}
      >
        <div className="modal-stack">
          <Banner type="neutral">
            针对术语 <b>{detail ? detail.recordKey : ''}</b>「{detail ? detail.verbatim : ''}」。发起后术语状态变为“质疑中”，需在质疑管理中关闭后才能重新编码。
          </Banner>
          <div>
            <div className="field-label">质疑类型</div>
            <Select
              value={queryType}
              onChange={setQueryType}
              style={{ width: '100%' }}
              options={QUERY_TYPES.map((t) => ({ value: t, label: t }))}
            />
          </div>
          <div>
            <div className="field-label">原因分类</div>
            <Select
              value={reasonCode}
              onChange={setReasonCode}
              style={{ width: '100%' }}
              options={QUERY_REASONS.map((r) => ({ value: r, label: r }))}
            />
          </div>
          <div>
            <div className="field-label">质疑内容</div>
            <Input.TextArea
              rows={4}
              value={queryMessage}
              onChange={(e) => setQueryMessage(e.target.value)}
              placeholder="请说明需要研究中心澄清的问题…"
            />
          </div>
          <FormError message={queryError} />
        </div>
      </Modal>

      <ESignModal
        open={Boolean(esign)}
        title={esign ? esign.title : ''}
        detail={esign ? esign.detail : null}
        actionLabel={esign ? esign.actionLabel : '确认签署'}
        danger={Boolean(esign && esign.danger)}
        onClose={() => setEsign(null)}
        onConfirm={async (password) => {
          if (esign && esign.onConfirm) await esign.onConfirm(password);
        }}
      />
    </div>
  );
}

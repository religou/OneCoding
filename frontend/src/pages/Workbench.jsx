import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeftOutlined } from '@ant-design/icons';
import {
  Button,
  Card,
  Checkbox,
  Col,
  Descriptions,
  Empty,
  Flex,
  Form,
  Input,
  List,
  Modal,
  Progress,
  Row,
  Select,
  Space,
  Spin,
  Steps,
  Table,
  Tag,
  Typography,
  message,
  theme,
} from 'antd';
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
  LoadingBlock,
  QueryStatusTag,
  SoftTag,
  SugStatusTag,
  TermStatusTag,
} from '../common.jsx';

const STATUS_OPTIONS = [{ value: '', label: '全部状态' }, ...Object.entries(STATUS_LABELS).map(([value, label]) => ({ value, label }))];
const FORM_OPTIONS = [{ value: '', label: '全部表单' }, ...Object.entries(FORM_LABELS).map(([value, label]) => ({ value, label }))];
const TERM_PAGE_SIZE = 20;
const IMPORT_ROLES = ['admin', 'study_manager', 'coder'];
const CSV_EXAMPLE = `REC-101,AE,头晕,"{""sae"":false,""severity"":""轻度""}"\nREC-102,CM,二甲双胍,"{""route"":""口服"",""indication"":""糖尿病""}"`;

function buildQuery(f, page, pageSize) {
  const qs = new URLSearchParams();
  if (f.status) qs.set('status', f.status);
  if (f.form) qs.set('form', f.form);
  if (f.q) qs.set('q', f.q);
  if (page) qs.set('page', String(page));
  if (pageSize) qs.set('pageSize', String(pageSize));
  return qs.toString();
}

function ellipsisText(value, width) {
  const s = value === null || value === undefined || value === '' ? '-' : String(value);
  return (
    <Typography.Text
      type={s === '-' ? 'secondary' : undefined}
      ellipsis={s === '-' ? undefined : { tooltip: s }}
      style={{ maxWidth: width, display: 'inline-block' }}
    >
      {s}
    </Typography.Text>
  );
}

function StageSteps({ td }) {
  const stages = (td.actions && td.actions.reviewStages) || [];
  if (stages.length === 0) return <Tag color="green">单人编码模式（按研究配置免复核）</Tag>;
  const complete = ['reviewed', 'locked'].includes(td.status);
  const curIdx = stages.indexOf(td.reviewStage);
  const items = stages.map((st) => ({ title: STAGE_LABELS[st] || st }));
  return (
    <Steps
      size="small"
      current={complete ? stages.length : Math.max(0, curIdx)}
      status={complete ? 'finish' : 'process'}
      items={items}
    />
  );
}

function ContextChips({ ctx }) {
  const keys = Object.keys(ctx || {}).filter((k) => ctx[k] !== null && ctx[k] !== undefined && ctx[k] !== '');
  if (!keys.length) return <Typography.Text type="secondary">无额外上下文</Typography.Text>;
  return (
    <Space wrap size={6}>
      {keys.map((k) => {
        let val = ctx[k];
        if (typeof val === 'boolean') val = val ? '是' : '否';
        else if (val && typeof val === 'object') val = JSON.stringify(val);
        const isSae = k === 'sae' && ctx[k] === true;
        return (
          <Tag key={k} color={isSae ? 'red' : 'default'}>
            <Typography.Text strong>{CTX_LABELS[k] || k}</Typography.Text> {val}
          </Tag>
        );
      })}
    </Space>
  );
}

function QuoteCard({ children }) {
  const { token } = theme.useToken();
  return (
    <Typography.Paragraph
      style={{
        whiteSpace: 'pre-wrap',
        overflowWrap: 'anywhere',
        background: token.colorFillAlter,
        border: `1px solid ${token.colorBorderSecondary}`,
        borderRadius: token.borderRadiusLG,
        padding: '8px 12px',
        marginBottom: 0,
      }}
    >
      {children}
    </Typography.Paragraph>
  );
}

export default function Workbench() {
  const navigate = useNavigate();
  const params = useParams();
  const routeStudyId = Number(params.studyId) || null;
  const { studyId: ctxStudyId, studies, setStudyId, user } = useApp();
  const studyId = routeStudyId || ctxStudyId;
  const routeStudy = routeStudyId ? studies.find((s) => s.id === routeStudyId) : null;
  const currentStudy = studies.find((s) => s.id === studyId) || null;
  const { token } = theme.useToken();
  const initialTermRef = useRef(Number(new URLSearchParams(window.location.search).get('term')) || null);

  const [filter, setFilter] = useState({ status: '', form: '', q: '' });
  const [qDraft, setQDraft] = useState('');
  const [terms, setTerms] = useState([]);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [reloadKey, setReloadKey] = useState(0);
  const [termsLoading, setTermsLoading] = useState(true);
  const [selectedId, setSelectedId] = useState(null);
  const [detail, setDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailOpen, setDetailOpen] = useState(false);
  const [checkedIds, setCheckedIds] = useState([]);

  const [importOpen, setImportOpen] = useState(false);
  const [csv, setCsv] = useState('');
  const [importError, setImportError] = useState(null);
  const [importing, setImporting] = useState(false);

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
      const res = await api(`/api/studies/${studyId}/terms?${buildQuery(filter, page, TERM_PAGE_SIZE)}`);
      const list = res.terms || [];
      setTerms(list);
      setTotal(res.total || 0);
      if (!list.length && page > 1) setPage((p) => Math.max(1, p - 1));
    } catch {
      /* ignore */
    }
  }, [studyId, filter, page]);
  const refreshTermsRef = useRef(loadTermsQuiet);
  refreshTermsRef.current = loadTermsQuiet;

  const selectTerm = useCallback((id) => {
    if (!id) return;
    setSelectedId(id);
    setDetail(null);
    setDetailLoading(true);
    resetTermPanels();
  }, []);

  const openTermModal = (id) => {
    if (!id) return;
    if (id !== selectedId) selectTerm(id);
    setDetailOpen(true);
  };

  useEffect(() => {
    if (routeStudyId && !routeStudy) {
      navigate('/workbench', { replace: true });
      return;
    }
    if (routeStudy && routeStudy.id !== ctxStudyId) {
      setStudyId(routeStudy.id);
    }
  }, [routeStudyId, routeStudy, ctxStudyId, navigate, setStudyId]);

  const mountedStudyRef = useRef(studyId);
  useEffect(() => {
    if (mountedStudyRef.current === studyId) return;
    mountedStudyRef.current = studyId;
    initialTermRef.current = null;
    setSelectedId(null);
    setDetail(null);
    setDetailOpen(false);
    setCheckedIds([]);
    setTerms([]);
    setPage(1);
    setTotal(0);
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
    api(`/api/studies/${studyId}/terms?${buildQuery(filter, page, TERM_PAGE_SIZE)}`)
      .then((res) => {
        if (!alive) return;
        const list = res.terms || [];
        setTerms(list);
        setTotal(res.total || 0);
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
  }, [studyId, filter, page, reloadKey]);

  const canImport = IMPORT_ROLES.includes(user.role);

  const openImport = () => {
    setCsv('');
    setImportError(null);
    setImportOpen(true);
  };

  const doImport = async () => {
    setImportError(null);
    if (!csv.trim()) {
      setImportError({ message: '请输入 CSV 内容' });
      return;
    }
    setImporting(true);
    try {
      const res = await api(`/api/studies/${studyId}/terms/import`, { method: 'POST', body: { csv } });
      setImportOpen(false);
      message.success(`已导入 ${res.imported} 条术语，并加入预编码队列`);
      const empty = { status: '', form: '', q: '' };
      setFilter(empty);
      setQDraft('');
      setPage(1);
      setSelectedId(null);
      setDetail(null);
      setDetailOpen(false);
      setCheckedIds([]);
      resetTermPanels();
      setReloadKey((k) => k + 1);
    } catch (err) {
      setImportError({
        message: err.message || '导入失败',
        errors: err.data && Array.isArray(err.data.errors) ? err.data.errors : null,
      });
    } finally {
      setImporting(false);
    }
  };

  useEffect(() => {
    if (!selectedId) {
      setDetail(null);
      setDetailLoading(false);
      setDetailOpen(false);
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
          <Space direction="vertical" size={2}>
            <Typography.Text>
              术语：<Typography.Text strong>{td.recordKey}</Typography.Text>「{td.verbatim}」
            </Typography.Text>
            <Typography.Text>
              阶段：<Typography.Text strong>{STAGE_LABELS[td.reviewStage] || td.reviewStage}</Typography.Text>
            </Typography.Text>
            <Typography.Text>
              当前编码：<Typography.Text strong>{td.coding.code} {td.coding.nameZh || td.coding.name}</Typography.Text>
            </Typography.Text>
            {modified ? <Typography.Text>修改为：<Typography.Text strong>{nc}</Typography.Text></Typography.Text> : null}
            {modified ? <Typography.Text>修改理由：{c}</Typography.Text> : null}
            {!modified && c ? <Typography.Text>复核意见：{c}</Typography.Text> : null}
          </Space>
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
          <Space direction="vertical" size={2}>
            <Typography.Text>
              术语：<Typography.Text strong>{td.recordKey}</Typography.Text>「{td.verbatim}」
            </Typography.Text>
            <Typography.Text>
              当前阶段：<Typography.Text strong>{STAGE_LABELS[td.reviewStage] || td.reviewStage}</Typography.Text>
            </Typography.Text>
            <Typography.Text>退回理由：{c}</Typography.Text>
          </Space>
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
      if (!detailOpen || !detail || esign || queryOpen) return;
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
    setPage(1);
    setSelectedId(null);
    setDetail(null);
    setDetailLoading(false);
    setDetailOpen(false);
    setCheckedIds([]);
    resetTermPanels();
  };

  const applyQ = () => {
    const q = qDraft.trim();
    setFilter((f) => ({ ...f, q }));
    setPage(1);
    setSelectedId(null);
    setDetail(null);
    setDetailOpen(false);
    setCheckedIds([]);
    resetTermPanels();
  };

  const changePage = (nextPage) => {
    if (!nextPage || nextPage === page) return;
    setPage(nextPage);
    setSelectedId(null);
    setDetail(null);
    setDetailLoading(false);
    setDetailOpen(false);
    setCheckedIds([]);
    resetTermPanels();
    const url = new URL(window.location.href);
    if (url.searchParams.has('term')) {
      url.searchParams.delete('term');
      window.history.replaceState({}, '', url);
    }
  };

  const pageIds = terms.map((t) => t.id);
  const checkedOnPage = pageIds.filter((id) => checkedIds.includes(id));
  const allChecked = pageIds.length > 0 && checkedOnPage.length === pageIds.length;
  const someChecked = checkedOnPage.length > 0 && !allChecked;
  const boundDictFor = (t) => {
    if (!currentStudy) return null;
    return t.form === 'CM' ? currentStudy.whodrug : currentStudy.meddra;
  };
  const ctxOf = (t) => t.context || {};
  const seqOf = (t, index) => {
    const ctx = ctxOf(t);
    if (ctx.seq !== undefined && ctx.seq !== null && ctx.seq !== '') return ctx.seq;
    if (ctx.sequence !== undefined && ctx.sequence !== null && ctx.sequence !== '') return ctx.sequence;
    const m = String(t.recordKey || '').match(/(\d+)$/);
    return m ? String(Number(m[1])) : index + 1;
  };
  const submitSeqOf = (t) => {
    const ctx = ctxOf(t);
    return ctx.subtableSeq !== undefined && ctx.subtableSeq !== null && ctx.subtableSeq !== ''
      ? ctx.subtableSeq
      : (ctx.subSeq || '-');
  };
  const termColumns = [
    {
      title: '#',
      key: 'rowNo',
      width: 60,
      render: (_, __, index) => (page - 1) * TERM_PAGE_SIZE + index + 1,
    },
    {
      title: (
        <Checkbox
          checked={allChecked}
          indeterminate={someChecked}
          onChange={(e) => setCheckedIds((ids) => (
            e.target.checked
              ? [...new Set([...ids, ...pageIds])]
              : ids.filter((id) => !pageIds.includes(id))
          ))}
        />
      ),
      key: 'select',
      width: 40,
      render: (_, t) => (
        <Checkbox
          checked={checkedIds.includes(t.id)}
          onClick={(e) => e.stopPropagation()}
          onChange={(e) => setCheckedIds((ids) => (
            e.target.checked ? [...new Set([...ids, t.id])] : ids.filter((id) => id !== t.id)
          ))}
        />
      ),
    },
    {
      title: '研究代码',
      dataIndex: 'studyCode',
      width: 120,
      render: (v) => ellipsisText(v, 105),
    },
    {
      title: '研究中心编号',
      key: 'centerCode',
      width: 120,
      render: (_, t) => ellipsisText(
        ctxOf(t).centerCode || ctxOf(t).centerNo || ctxOf(t).center || ctxOf(t).siteCode || ctxOf(t).site,
        105,
      ),
    },
    {
      title: '受试者代码',
      key: 'subjectCode',
      width: 120,
      render: (_, t) => ellipsisText(
        ctxOf(t).subjectCode || ctxOf(t).subject || ctxOf(t).subjectId || ctxOf(t).subjectNo,
        105,
      ),
    },
    {
      title: '访视名称',
      key: 'visitName',
      width: 130,
      render: (_, t) => ellipsisText(ctxOf(t).visitName || ctxOf(t).visit, 115),
    },
    {
      title: '表名称',
      dataIndex: 'form',
      width: 130,
      render: (v, t) => ellipsisText(FORM_LABELS[v] || t.formLabel || v, 115),
    },
    {
      title: '序号',
      key: 'seq',
      width: 70,
      render: (_, t, index) => seqOf(t, index),
    },
    {
      title: '逐词术语',
      dataIndex: 'verbatim',
      width: 190,
      render: (v, t) => (
        <Space size={4} align="center">
          {ellipsisText(v, ctxOf(t).sae === true ? 135 : 165)}
          {ctxOf(t).sae === true ? <SoftTag color="red">SAE</SoftTag> : null}
        </Space>
      ),
    },
    {
      title: '低位语',
      key: 'lltName',
      width: 160,
      render: (_, t) => ellipsisText(t.coding && t.coding.lltName, 145),
    },
    {
      title: '低位语代码',
      key: 'lltCode',
      width: 110,
      render: (_, t) => ellipsisText(t.coding && t.coding.lltCode, 95),
    },
    {
      title: '首选语',
      key: 'ptName',
      width: 160,
      render: (_, t) => ellipsisText(t.coding && t.coding.ptName, 145),
    },
    {
      title: '首选语代码',
      key: 'ptCode',
      width: 110,
      render: (_, t) => ellipsisText(t.coding && t.coding.ptCode, 95),
    },
    {
      title: '高位语',
      key: 'hltName',
      width: 160,
      render: (_, t) => ellipsisText(t.coding && t.coding.hltName, 145),
    },
    {
      title: '高位语代码',
      key: 'hltCode',
      width: 110,
      render: (_, t) => ellipsisText(t.coding && t.coding.hltCode, 95),
    },
    {
      title: '高位组语',
      key: 'hlgtName',
      width: 180,
      render: (_, t) => ellipsisText(t.coding && t.coding.hlgtName, 165),
    },
    {
      title: '高位组语代码',
      key: 'hlgtCode',
      width: 110,
      render: (_, t) => ellipsisText(t.coding && t.coding.hlgtCode, 95),
    },
    {
      title: '系统器官分类',
      key: 'socName',
      width: 180,
      render: (_, t) => ellipsisText(t.coding && t.coding.socName, 165),
    },
    {
      title: '系统器官分类代码',
      key: 'socCode',
      width: 130,
      render: (_, t) => ellipsisText(t.coding && t.coding.socCode, 115),
    },
    {
      title: '主SOC编码',
      key: 'primarySocCode',
      width: 120,
      render: (_, t) => ellipsisText(t.coding && t.coding.primarySocCode, 105),
    },
    {
      title: '质疑描述',
      dataIndex: 'latestQueryMessage',
      width: 220,
      render: (v) => ellipsisText(v, 205),
    },
    {
      title: '词典名称',
      key: 'dictName',
      width: 180,
      render: (_, t) => {
        const d = boundDictFor(t);
        return ellipsisText((t.coding && t.coding.dictName) || (d && d.name), 165);
      },
    },
    {
      title: '词典版本',
      key: 'dictVersion',
      width: 100,
      render: (_, t) => {
        const d = boundDictFor(t);
        return ellipsisText((t.coding && t.coding.dictVersion) || (d && d.version), 85);
      },
    },
    {
      title: '语种',
      key: 'dictLanguage',
      width: 80,
      render: (_, t) => {
        const d = boundDictFor(t);
        return ellipsisText((t.coding && t.coding.dictLanguage) || (d && d.language), 65);
      },
    },
    {
      title: '修改时间',
      dataIndex: 'updatedAt',
      width: 170,
      render: (v) => fmtDate(v),
    },
    {
      title: '编码来源',
      key: 'source',
      width: 130,
      render: (_, t) => ellipsisText(
        t.coding && t.coding.source ? (SOURCE_LABELS[t.coding.source] || t.coding.source) : null,
        115,
      ),
    },
    {
      title: '子表序号',
      key: 'subtableSeq',
      width: 90,
      render: (_, t) => ellipsisText(submitSeqOf(t), 75),
    },
    {
      title: '术语录入日期',
      dataIndex: 'createdAt',
      width: 170,
      render: (v) => fmtDate(v),
    },
    {
      title: '是否拆分',
      key: 'split',
      width: 90,
      render: (_, t) => {
        const v = ctxOf(t).split;
        return v === true || v === '是' ? '是' : '否';
      },
    },
  ];

  function candidateBlock(c, extra) {
    return (
      <Card size="small" style={{ width: '100%' }}>
        <Flex justify="space-between" align="flex-start" gap={10}>
          <Space direction="vertical" size={2} style={{ minWidth: 0 }}>
            <Typography.Text type="secondary">
              <Typography.Text code>{c.code}</Typography.Text>
              {c.matchReason ? ` · ${c.matchReason}` : ''}
              {c.score !== undefined && c.score !== null ? ` · 得分 ${c.score}` : ''}
            </Typography.Text>
            <Typography.Text strong>
              {c.nameZh || c.name}
              {c.nameZh && c.name && c.nameZh !== c.name ? (
                <Typography.Text type="secondary" style={{ fontWeight: 400 }}> {c.name}</Typography.Text>
              ) : null}
            </Typography.Text>
            <Typography.Text type="secondary">{candidateDetail(c)}</Typography.Text>
            {c.definition ? (
              <Typography.Text type="secondary">
                定义：{String(c.definition).slice(0, 140)}
              </Typography.Text>
            ) : null}
          </Space>
          <Space direction="vertical" size={5} align="end">
            {extra}
          </Space>
        </Flex>
      </Card>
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
        <Space direction="vertical" size={10} style={{ width: '100%' }}>
          <Banner type="info">
            <Flex align="center" gap={6}>
              <Spin size="small" />
              <Typography.Text>{status === 'processing' ? '预编码建议处理中，完成后自动显示…' : '尚未生成预编码建议。'}</Typography.Text>
            </Flex>
          </Banner>
          {regenBtn}
        </Space>
      );
    } else if (status === 'failed') {
      body = (
        <Space direction="vertical" size={10} style={{ width: '100%' }}>
          <Banner type="danger"><Typography.Text strong>预编码生成失败：</Typography.Text>{sug.error || '未知错误'}</Banner>
          {regenBtn}
        </Space>
      );
    } else if (status === 'expired') {
      body = (
        <Space direction="vertical" size={10} style={{ width: '100%' }}>
          <Banner type="neutral"><Typography.Text strong>建议已过期：</Typography.Text>源数据或词典版本变化后建议自动失效，正式编码前请重新生成。</Banner>
          {regenBtn}
        </Space>
      );
    } else {
      const items = sug.suggestions || [];
      if (!items.length) {
        body = (
          <Space direction="vertical" size={10} style={{ width: '100%' }}>
            <Banner type="neutral">绑定词典中未找到候选。请使用手工词典检索，或发起编码质疑要求研究中心澄清。</Banner>
            {regenBtn}
          </Space>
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
        const confPct = conf !== null && conf !== undefined ? Math.round(conf * 100) : 0;
        body = (
          <Space direction="vertical" size={10} style={{ width: '100%' }}>
            <Flex justify="space-between" align="flex-start" gap={8} wrap="wrap">
              <Space wrap size={6}>
                <SoftTag color={sourceColor}>{sourceLabel}</SoftTag>
                {sug.modelVersion ? <SoftTag color="default">模型 {sug.modelVersion}</SoftTag> : null}
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>生成 {fmtDate(sug.generatedAt)}</Typography.Text>
              </Space>
              {regenBtn}
            </Flex>
            {sug.source === 'heuristic' ? (
              <Banner type="neutral">当前未配置可用大模型或模型调用失败，已降级为启发式候选排序；请人工核对词典层级与上下文后确认。</Banner>
            ) : null}
            <Card size="small">
              <Space direction="vertical" size={8} style={{ width: '100%' }}>
                <Space direction="vertical" size={4} style={{ width: '100%' }}>
                  <Typography.Text code>{top.code}</Typography.Text>
                  <Typography.Title level={5} style={{ margin: 0, overflowWrap: 'anywhere' }}>{topName}</Typography.Title>
                  {subName ? <Typography.Text type="secondary">{subName}</Typography.Text> : null}
                  <Typography.Text type="secondary">{candidateDetail(top)}</Typography.Text>
                </Space>
                <Flex align="center" gap={8}>
                  <Typography.Text type="secondary">置信度</Typography.Text>
                  <Progress
                    percent={confPct}
                    showInfo={false}
                    size="small"
                    style={{ flex: 1, margin: 0 }}
                  />
                  <Typography.Text type="secondary">
                    {conf !== null && conf !== undefined ? pct(conf) : '未提供'}
                  </Typography.Text>
                </Flex>
                {rationale ? <QuoteCard>{rationale}</QuoteCard> : null}
                <Space wrap size={8}>
                  {canCode && top.selectable !== false ? (
                    <Button type="primary" size="small" loading={codingBusy} onClick={() => doCode(top.code)}>采纳并提交编码</Button>
                  ) : (top.selectable === false ? <SoftTag color="orange">非现行 LLT 不可选</SoftTag> : null)}
                  {top.selectable === false ? null : (
                    <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                      {items.length > 1 ? '存在多个候选，请核对差异' : '单一候选，仍需人工确认'}
                    </Typography.Text>
                  )}
                </Space>
              </Space>
            </Card>
            {others.length ? (
              <Space direction="vertical" size={8} style={{ width: '100%' }}>
                <Typography.Text strong>其他候选（{others.length}）</Typography.Text>
                <List
                  size="small"
                  split={false}
                  dataSource={others}
                  renderItem={(c) => (
                    <List.Item style={{ padding: '0 0 8px', borderBlockEnd: 'none' }}>
                      {candidateBlock(c, (
                        <>
                          {c.selectable === false ? <SoftTag color="orange">非现行</SoftTag> : null}
                          {canCode && c.selectable !== false ? (
                            <Button size="small" onClick={() => doCode(c.code)}>采纳</Button>
                          ) : null}
                        </>
                      ))}
                    </List.Item>
                  )}
                />
              </Space>
            ) : null}
          </Space>
        );
      }
    }

    return (
      <Card
        title="入库预编码建议"
        extra={(
          <Space size={6} wrap>
            <SugStatusTag status={status} />
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              建议为独立记录，采纳后须按 FR-3.4/3.5 提交正式编码
            </Typography.Text>
          </Space>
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
        <Card title="当前正式编码">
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
        <Flex wrap="wrap" gap={4} align="center">
          {nodes.map((n, i) => (
            <Space key={i} size={4}>
              {i > 0 ? <Typography.Text type="secondary">·</Typography.Text> : null}
              <Tag>{n}</Tag>
            </Space>
          ))}
        </Flex>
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
        <Flex wrap="wrap" gap={4} align="center">
          {nodes.map((n, i) => (
            <Space key={i} size={4}>
              {i > 0 ? <Typography.Text type="secondary">→</Typography.Text> : null}
              <Tag>{n}</Tag>
            </Space>
          ))}
        </Flex>
      );
    }
    const conf = c.confidence !== null && c.confidence !== undefined ? pct(c.confidence) : '-';
    const reviewColor = c.reviewStatus === 'approved' ? 'green' : (c.reviewStatus === 'returned' ? 'orange' : 'blue');
    return (
      <Card
        title="当前正式编码"
        extra={(
          <Space size={6} wrap>
            <SoftTag color={['AI', 'ai'].includes(c.source) ? 'purple' : 'cyan'}>{SOURCE_LABELS[c.source] || c.source}</SoftTag>
            <SoftTag color={reviewColor}>{REVIEW_STATUS_LABELS[c.reviewStatus] || c.reviewStatus}</SoftTag>
          </Space>
        )}
      >
        <Space direction="vertical" size={10} style={{ width: '100%' }}>
          <Flex justify="space-between" align="flex-start" gap={10}>
            <Space direction="vertical" size={4} style={{ minWidth: 0 }}>
              <Typography.Text code>{c.code}</Typography.Text>
              <Typography.Title level={5} style={{ margin: 0, overflowWrap: 'anywhere' }}>{c.nameZh || c.name}</Typography.Title>
              {c.nameZh && c.name && c.nameZh !== c.name ? (
                <Typography.Text type="secondary">{c.name}</Typography.Text>
              ) : null}
              <Typography.Text type="secondary">
                {c.dictType === 'whodrug' ? `WHO Drug ${c.dictVersion || ''}` : `MedDRA ${c.dictVersion || ''}`}
              </Typography.Text>
            </Space>
            <Typography.Text type="secondary">置信度：{conf}</Typography.Text>
          </Flex>
          {hierarchy}
          {c.rationale ? <QuoteCard>{c.rationale}</QuoteCard> : null}
          <Descriptions size="small" column={1} styles={{ label: { width: 100 } }}>
            <Descriptions.Item label="提交人">
              <Typography.Text strong>{c.createdByName || '-'}</Typography.Text> · {fmtDate(c.createdAt)}
            </Descriptions.Item>
            {c.reviewedByName ? (
              <Descriptions.Item label="复核">
                <Typography.Text strong>{c.reviewedByName}</Typography.Text> · {fmtDate(c.reviewedAt)}
                {c.reviewComment ? ` · ${c.reviewComment}` : ''}
              </Descriptions.Item>
            ) : null}
            {c.medicalReviewedByName ? (
              <Descriptions.Item label="医学审核">
                <Typography.Text strong>{c.medicalReviewedByName}</Typography.Text> · {fmtDate(c.medicalReviewedAt)}
              </Descriptions.Item>
            ) : null}
            {c.sponsorApprovedByName ? (
              <Descriptions.Item label="申办方审批">
                <Typography.Text strong>{c.sponsorApprovedByName}</Typography.Text> · {fmtDate(c.sponsorApprovedAt)}
              </Descriptions.Item>
            ) : null}
            {c.modelVersion ? (
              <Descriptions.Item label="模型版本">
                <Typography.Text strong>{c.modelVersion}</Typography.Text>
              </Descriptions.Item>
            ) : null}
          </Descriptions>
        </Space>
      </Card>
    );
  }

  function renderReviewCard(td) {
    const canReview = td.actions.canReview;
    let content = null;
    if (canReview) {
      content = (
        <Space direction="vertical" size={10} style={{ width: '100%' }}>
          <Banner type="info">
            当前阶段：<Typography.Text strong>{STAGE_LABELS[td.reviewStage] || td.reviewStage}</Typography.Text>。批准或退回均需电子签名（重新输入登录密码）。
          </Banner>
          <Form layout="vertical" requiredMark={false}>
            <Form.Item label="复核意见 / 退回理由 / 修改理由">
              <Input.TextArea
                rows={3}
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                placeholder="退回时必填；修改编码时必填；退回原因将反馈给编码员"
              />
            </Form.Item>
            <Form.Item label="修改编码（可选，留空表示认可当前编码）" style={{ marginBottom: 4 }}>
              <Input
                value={newCode}
                onChange={(e) => setNewCode(e.target.value)}
                placeholder={`输入该词典中的其他编码，如 ${td.form === 'CM' ? 'W100002' : '10000001'}`}
              />
            </Form.Item>
          </Form>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            仅允许选择绑定词典中的现行可编码术语；修改将记录审计并更新编码来源为人工。
          </Typography.Text>
          <Space wrap size={8}>
            <Button type="primary" onClick={openReviewApprove}>批准并电子签名</Button>
            <Button danger onClick={openReviewReturn}>退回修改</Button>
          </Space>
        </Space>
      );
    } else if (['reviewed', 'locked'].includes(td.status)) {
      content = <Banner type="success">该术语已完成全部复核流程，无待处理复核项。</Banner>;
    } else if (td.status === 'coded') {
      const reqRole = td.actions.requiredReviewRole;
      const selfCoded = td.coding && td.coding.createdBy === user.id;
      content = (
        <Space direction="vertical" size={8} style={{ width: '100%' }}>
          <Banner type="neutral">
            当前复核阶段：<Typography.Text strong>{STAGE_LABELS[td.reviewStage] || td.reviewStage || '-'}</Typography.Text>；需要角色：<Typography.Text strong>{ROLE_LABELS[reqRole] || reqRole || '-'}</Typography.Text>。您的角色为 {user.roleLabel}。
          </Banner>
          {selfCoded && reqRole === 'reviewer' ? (
            <Banner type="neutral">职责分离：当前编码由您本人提交，不能由您复核该阶段。</Banner>
          ) : null}
        </Space>
      );
    } else if (td.status === 'returned') {
      content = <Banner type="neutral">该术语已被退回，等待编码员修改并重新提交。</Banner>;
    } else if (td.status === 'queried') {
      content = <Banner type="neutral">该术语处于质疑中，质疑关闭后将回到待编码状态。</Banner>;
    } else {
      content = <Banner type="neutral">术语尚未提交编码，暂无待复核项。</Banner>;
    }
    return (
      <Card
        title="复核与电子签名"
        extra={(
          <Space size={6} wrap>
            {canReview ? <SoftTag color="cyan">待您处理</SoftTag> : null}
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>{user.roleLabel}</Typography.Text>
          </Space>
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
        title="AI 编码助手"
        extra={<SoftTag color="default">基于词典候选</SoftTag>}
      >
        <Space direction="vertical" size={10} style={{ width: '100%' }}>
          <Typography.Paragraph type="secondary" style={{ fontSize: 12, marginBottom: 0 }}>
            辅助理解候选差异、生成质疑草稿。发送给外部模型的内容会先去标识化并仅保留最小必要字段；未配置模型时返回基于词典的模板说明，不编造候选之外的概念。
          </Typography.Paragraph>
          {!a ? (
            <Button loading={assistantLoading} onClick={doAssistant} style={{ alignSelf: 'flex-start' }}>生成编码辅助说明</Button>
          ) : (            <>
              <Space wrap size={6}><SoftTag color="default">来源：{a.provider}</SoftTag></Space>
              {a.warning ? <Banner type="neutral">{a.warning}</Banner> : null}
              <Space direction="vertical" size={4} style={{ width: '100%' }}>
                <Typography.Text type="secondary">上下文摘要</Typography.Text>
                <QuoteCard>{a.summary}</QuoteCard>
              </Space>
              <Space direction="vertical" size={4} style={{ width: '100%' }}>
                <Typography.Text type="secondary">候选差异 / 定义说明</Typography.Text>
                <QuoteCard>{a.explanation}</QuoteCard>
              </Space>
              <Space direction="vertical" size={4} style={{ width: '100%' }}>
                <Typography.Text type="secondary">质疑草稿</Typography.Text>
                <QuoteCard>{a.queryDraft}</QuoteCard>
              </Space>
              {(a.citations || []).length ? (
                <Space direction="vertical" size={6} style={{ width: '100%' }}>
                  <Typography.Text type="secondary">引用来源</Typography.Text>
                  <Space wrap size={6}>
                    {a.citations.map((c, i) => (
                      <Tag key={i}>
                        <Typography.Text strong>{c.code || ''}</Typography.Text> {c.name || ''} <Typography.Text type="secondary">{c.source || ''}</Typography.Text>
                      </Tag>
                    ))}
                  </Space>
                </Space>
              ) : null}
              <Space wrap size={8}>
                {td.actions.canQuery ? (
                  <Button type="primary" size="small" onClick={() => openQueryModal(a.queryDraft || '')}>用此草稿发起质疑</Button>
                ) : null}
                <Button size="small" loading={assistantLoading} onClick={doAssistant}>重新生成</Button>
              </Space>
            </>
          )}
        </Space>
      </Card>
    );
  }

  function renderTermQueries(td) {
    const qs = td.queries || [];
    return (
      <Card
        title="本术语质疑记录"
        extra={<Typography.Text type="secondary" style={{ fontSize: 12 }}>{qs.length ? `${qs.length} 条` : ''}</Typography.Text>}
      >
        {!qs.length ? (
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>暂无质疑记录</Typography.Text>
        ) : (
          <List
            size="small"
            split={false}
            dataSource={qs}
            renderItem={(q) => (
              <List.Item style={{ padding: 0, marginBottom: 8, borderBlockEnd: 'none' }}>
                <Card size="small" style={{ width: '100%' }} styles={{ body: { padding: '9px 10px' } }}>
                  <Space direction="vertical" size={4} style={{ width: '100%' }}>
                    <Space wrap size={6}>
                      <QueryStatusTag status={q.status} />
                      <Typography.Text strong code>{q.query_no || `Q-${q.id}`}</Typography.Text>
                      <Typography.Text type="secondary">
                        {q.query_type || ''} · {q.reason_code || ''}
                      </Typography.Text>
                    </Space>
                    <Typography.Text>{q.message}</Typography.Text>
                    {q.answer_text ? (
                      <Typography.Text type="secondary">答复：{q.answer_text}</Typography.Text>
                    ) : null}
                    {q.close_comment ? (
                      <Typography.Text type="secondary">关闭说明：{q.close_comment}</Typography.Text>
                    ) : null}
                  </Space>
                </Card>
              </List.Item>
            )}
          />
        )}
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
      <Space direction="vertical" size={14} style={{ width: '100%' }}>
        <Card>
          <Space direction="vertical" size={10} style={{ width: '100%' }}>
            <Flex justify="space-between" align="center" gap={8} wrap="wrap">
              <Space wrap size={6}>
                <Typography.Text code style={{ fontSize: 14 }}>{td.recordKey}</Typography.Text>
                <SoftTag color="default">{FORM_LABELS[td.form] || td.form}</SoftTag>
                <TermStatusTag status={td.status} />
                {ctx.sae === true ? (
                  <Tag color="red"><Typography.Text strong>SAE</Typography.Text> 是</Tag>
                ) : null}
                {ctx.severity ? (
                  <Tag><Typography.Text strong>严重程度</Typography.Text> {ctx.severity}</Tag>
                ) : null}
              </Space>
              {canPrecode ? <Button size="small" onClick={doPrecode}>刷新预编码</Button> : null}
            </Flex>
            <Typography.Paragraph
              strong
              style={{
                fontSize: 18,
                lineHeight: 1.4,
                overflowWrap: 'anywhere',
                background: token.colorFillAlter,
                borderRadius: token.borderRadiusLG,
                padding: '12px 16px',
                marginBottom: 0,
              }}
            >
              {td.verbatim}
            </Typography.Paragraph>
            <ContextChips ctx={ctx} />
            <Flex align="center" gap={8} wrap="wrap">
              <Typography.Text type="secondary">复核流程：</Typography.Text>
              <Flex style={{ flex: 1, minWidth: 240 }}>
                <StageSteps td={td} />
              </Flex>
              {td.sourceUpdatedAt ? (
                <SoftTag color="orange">源数据已更新 {fmtDate(td.sourceUpdatedAt)}</SoftTag>
              ) : null}
              <Typography.Text type="secondary">更新于 {fmtDate(td.updatedAt)}</Typography.Text>
            </Flex>
            {td.coding && canCode ? (
              <>
                <Banner type="neutral">
                  当前已有正式编码 <Typography.Text strong>{td.coding.code} {td.coding.nameZh || td.coding.name}</Typography.Text>。提交新编码必须填写修改理由，原编码将被标记为被替代（superseded）。
                </Banner>
                <Form layout="vertical" requiredMark={false}>
                  <Form.Item label="重新编码修改理由（必填）" style={{ marginBottom: 0 }}>
                    <Input
                      value={overrideReason}
                      onChange={(e) => setOverrideReason(e.target.value)}
                      placeholder="例如：根据复核意见修正 / 补充病历信息后调整编码"
                    />
                  </Form.Item>
                </Form>
              </>
            ) : null}
            {td.status === 'queried' ? <Banner type="neutral">该术语处于质疑中。请在“质疑管理”中完成答复与关闭；关闭后原编码将失效并自动重新预编码。</Banner> : null}
            {td.status === 'returned' ? <Banner type="neutral">复核已退回该术语，请根据复核意见修改编码后重新提交。</Banner> : null}
          </Space>
        </Card>

        <Row gutter={[14, 14]} align="top">
          <Col xs={24} xl={12}>
            <Space direction="vertical" size={14} style={{ width: '100%' }}>
              {renderSuggestionCard(td)}
              {renderCodingCard(td)}
              <Card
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
                <Flex vertical style={{ marginTop: 10 }}>
                  {dictResults === null ? (
                    <Typography.Text type="secondary">
                      输入关键词检索绑定词典。{canCode ? '检索结果可直接选择提交编码。' : '当前角色仅可查看检索结果。'}
                    </Typography.Text>
                  ) : dictResults.length ? (
                    <List
                      size="small"
                      dataSource={dictResults}
                      split={false}
                      style={{ maxHeight: 330, overflow: 'auto' }}
                      renderItem={(c) => (
                        <List.Item style={{ padding: '0 0 8px', borderBlockEnd: 'none' }}>
                          {candidateBlock(c, (
                            <>
                              {c.selectable === false ? <SoftTag color="orange">非现行 LLT</SoftTag> : null}
                              {canCode && c.selectable !== false ? (
                                <Button size="small" onClick={() => doCode(c.code)}>选择编码</Button>
                              ) : null}
                            </>
                          ))}
                        </List.Item>
                      )}
                    />
                  ) : (
                    <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="未找到匹配候选，请尝试其他关键词或发起质疑。" />
                  )}
                </Flex>
              </Card>
            </Space>
          </Col>
          <Col xs={24} xl={12}>
            <Space direction="vertical" size={14} style={{ width: '100%' }}>
              {renderReviewCard(td)}
              {renderAssistantCard(td)}
              {renderTermQueries(td)}
            </Space>
          </Col>
        </Row>
      </Space>
    );
  }

  return (
    <Flex vertical gap={16}>
      <Card size="small" styles={{ body: { padding: '8px 12px' } }}>
        <Flex justify="space-between" align="center" gap={12} wrap="wrap">
          <Flex align="center" gap={12} wrap="wrap" style={{ flex: 1, minWidth: 0 }}>
            <Button
              type="link"
              icon={<ArrowLeftOutlined />}
              onClick={() => navigate('/workbench')}
              style={{ paddingInline: 0 }}
            >
              返回研究列表
            </Button>
            <Space size={8} style={{ minWidth: 0, maxWidth: '100%' }}>
              <Typography.Text type="secondary">当前研究</Typography.Text>
              <Select
                value={studyId || undefined}
                placeholder="选择研究"
                disabled={studies.length === 0}
                onChange={(id) => {
                  if (id !== studyId) {
                    setStudyId(id);
                    navigate(`/workbench/${id}`, { replace: true });
                  }
                }}
                options={studies.map((s) => ({
                  value: s.id,
                  label: `${s.code} · ${s.name}${s.status === 'locked' ? ' [已锁库]' : ''}`,
                }))}
                style={{ width: 380, maxWidth: '100%' }}
              />
            </Space>
          </Flex>
          {canImport ? <Button onClick={openImport}>导入术语</Button> : null}
        </Flex>
      </Card>

      <Card size="small" styles={{ body: { padding: '8px 12px' } }}>
        <Flex gap={8} wrap="wrap" align="center">
          <Select
            value={filter.status}
            onChange={(v) => changeFilter({ status: v })}
            options={STATUS_OPTIONS}
            style={{ width: 160 }}
          />
          <Select
            value={filter.form}
            onChange={(v) => changeFilter({ form: v })}
            options={FORM_OPTIONS}
            style={{ width: 180 }}
          />
          <Input.Search
            value={qDraft}
            onChange={(e) => setQDraft(e.target.value)}
            onSearch={applyQ}
            placeholder="搜索编号 / 原文，回车筛选"
            allowClear
            style={{ width: 300 }}
          />
        </Flex>
      </Card>

      <Card
        title={(
          <Space size={6}>
            <Typography.Text>术语队列</Typography.Text>
            <Typography.Text type="secondary" style={{ fontWeight: 400 }}>{total} 条</Typography.Text>
          </Space>
        )}
        extra={(
          <Typography.Text type="secondary">
            快捷键：J / K 切换术语 · A 采纳首选 · Q 质疑
          </Typography.Text>
        )}
        styles={{ body: { padding: 0 } }}
      >
        <Table
          rowKey="id"
          size="small"
          loading={termsLoading}
          columns={termColumns}
          dataSource={terms}
          scroll={{ x: 3710 }}
          rowClassName={(t) => (t.id === selectedId ? 'ant-table-row-selected' : '')}
          onRow={(t) => ({
            onClick: () => openTermModal(t.id),
            style: { cursor: 'pointer' },
          })}
          pagination={total > 0 ? {
            current: page,
            pageSize: TERM_PAGE_SIZE,
            total,
            showSizeChanger: false,
            showTotal: (n) => `共 ${n} 条`,
            onChange: (p) => changePage(p),
          } : false}
          locale={{
            emptyText: (
              <Empty
                image={Empty.PRESENTED_IMAGE_SIMPLE}
                description={(
                  <Space direction="vertical" size={2}>
                    <Typography.Text>暂无术语</Typography.Text>
                    <Typography.Text type="secondary">
                      {canImport ? '可点击顶部“导入术语”导入 CSV' : '请联系研究管理员导入术语'}
                    </Typography.Text>
                  </Space>
                )}
              />
            ),
          }}
        />
      </Card>

      <Modal
        open={detailOpen}
        title={detail ? `术语详情 · ${detail.recordKey}` : '术语详情'}
        width={1200}
        style={{ top: 24, maxWidth: 'calc(100vw - 32px)' }}
        styles={{ body: { maxHeight: 'calc(100vh - 190px)', overflowY: 'auto' } }}
        onCancel={() => setDetailOpen(false)}
        footer={(
          <Flex justify="space-between" align="center" gap={12} wrap="wrap">
            <Typography.Text type="secondary">
              快捷键：J / K 上一条 / 下一条 · A 采纳首选 · Q 质疑 · Esc 关闭
            </Typography.Text>
            <Button onClick={() => setDetailOpen(false)}>关闭</Button>
          </Flex>
        )}
      >
        {detailLoading && !detail
          ? <LoadingBlock text="加载术语详情…" />
          : detail
            ? renderTermDetail()
            : <Empty description="未找到术语详情" />}
      </Modal>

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
        <Space direction="vertical" size={12} style={{ width: '100%' }}>
          <Banner type="neutral">
            针对术语 <Typography.Text strong>{detail ? detail.recordKey : ''}</Typography.Text>「{detail ? detail.verbatim : ''}」。发起后术语状态变为“质疑中”，需在质疑管理中关闭后才能重新编码。
          </Banner>
          <Form layout="vertical" requiredMark={false}>
            <Form.Item label="质疑类型">
              <Select
                value={queryType}
                onChange={setQueryType}
                style={{ width: '100%' }}
                options={QUERY_TYPES.map((t) => ({ value: t, label: t }))}
              />
            </Form.Item>
            <Form.Item label="原因分类">
              <Select
                value={reasonCode}
                onChange={setReasonCode}
                style={{ width: '100%' }}
                options={QUERY_REASONS.map((r) => ({ value: r, label: r }))}
              />
            </Form.Item>
            <Form.Item label="质疑内容" style={{ marginBottom: 0 }}>
              <Input.TextArea
                rows={4}
                value={queryMessage}
                onChange={(e) => setQueryMessage(e.target.value)}
                placeholder="请说明需要研究中心澄清的问题…"
              />
            </Form.Item>
          </Form>
          <FormError message={queryError} />
        </Space>
      </Modal>

      <Modal
        open={importOpen}
        title="批量导入术语"
        width={760}
        onCancel={() => (importing ? null : setImportOpen(false))}
        footer={[
          <Button key="cancel" onClick={() => setImportOpen(false)} disabled={importing}>取消</Button>,
          <Button key="ok" type="primary" loading={importing} onClick={doImport}>校验并导入</Button>,
        ]}
      >
        <Space direction="vertical" size={12} style={{ width: '100%' }}>
          <Banner type="info">
            CSV 列顺序：<Typography.Text strong>record_key, form, verbatim, context_json（可选）</Typography.Text>。
            form 取值：<Typography.Text strong>AE / MH / CM / CM_INDICATION</Typography.Text>。
            含逗号的 context_json 需使用双引号包裹（JSON 内双引号写成 ""）。导入为全量事务校验，任一行错误则整批不导入。
          </Banner>
          <Form layout="vertical" requiredMark={false}>
            <Form.Item label="CSV 内容" style={{ marginBottom: 0 }}>
              <Input.TextArea
                rows={9}
                style={{ fontFamily: 'monospace' }}
                value={csv}
                onChange={(e) => setCsv(e.target.value)}
                placeholder={CSV_EXAMPLE}
              />
            </Form.Item>
          </Form>
          {importError ? (
            <FormError
              message={(
                <Space direction="vertical" size={4}>
                  <Typography.Text strong>{importError.message}</Typography.Text>
                  {importError.errors ? (
                    <List
                      size="small"
                      split={false}
                      dataSource={importError.errors}
                      renderItem={(x) => (
                        <List.Item style={{ padding: '2px 0' }}>
                          <Typography.Text>第 {x.row} 行：{x.message}</Typography.Text>
                        </List.Item>
                      )}
                    />
                  ) : null}
                </Space>
              )}
            />
          ) : null}
        </Space>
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
    </Flex>
  );
}

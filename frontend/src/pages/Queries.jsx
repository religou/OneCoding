import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Card, Input, Modal, Select, Table, message } from 'antd';
import { api, formatApiError } from '../api.js';
import { useApp } from '../AppContext.js';
import { FORM_LABELS, QUERY_STATUS_LABELS, fmtDate } from '../constants.js';
import { Banner, ErrorAlert, FormError, PageHeader, QueryStatusTag } from '../common.jsx';

const STATUS_OPTIONS = [{ value: '', label: '全部状态' }, ...Object.entries(QUERY_STATUS_LABELS).map(([value, label]) => ({ value, label }))];
const ACT_ROLES = ['admin', 'study_manager', 'coder', 'reviewer', 'medical_reviewer'];

export default function Queries() {
  const { studyId, user } = useApp();
  const navigate = useNavigate();
  const [status, setStatus] = useState('');
  const [queries, setQueries] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [answerTarget, setAnswerTarget] = useState(null);
  const [answerText, setAnswerText] = useState('');
  const [answerError, setAnswerError] = useState('');
  const [answerSubmitting, setAnswerSubmitting] = useState(false);

  const [closeTarget, setCloseTarget] = useState(null);
  const [closeComment, setCloseComment] = useState('');
  const [closeNewVerbatim, setCloseNewVerbatim] = useState('');
  const [closeError, setCloseError] = useState('');
  const [closeSubmitting, setCloseSubmitting] = useState(false);

  const load = useCallback(async (st) => {
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams();
      if (st) qs.set('status', st);
      const res = await api(`/api/studies/${studyId}/queries?${qs.toString()}`);
      setQueries(res.queries || []);
    } catch (err) {
      setError(err.message || '加载失败');
    } finally {
      setLoading(false);
    }
  }, [studyId]);

  useEffect(() => {
    load(status);
  }, [load, status]);

  const canAct = ACT_ROLES.includes(user.role);

  const openAnswer = (q) => {
    setAnswerTarget(q);
    setAnswerText(q.answer_text || '');
    setAnswerError('');
  };

  const submitAnswer = async () => {
    if (!answerText.trim()) {
      setAnswerError('答复内容不能为空');
      return;
    }
    setAnswerError('');
    setAnswerSubmitting(true);
    try {
      await api(`/api/queries/${answerTarget.id}/answer`, { method: 'POST', body: { answer: answerText.trim() } });
      setAnswerTarget(null);
      message.success('答复已保存，可关闭质疑');
      await load(status);
    } catch (err) {
      setAnswerError(formatApiError(err));
    } finally {
      setAnswerSubmitting(false);
    }
  };

  const openClose = (q) => {
    setCloseTarget(q);
    setCloseComment('');
    setCloseNewVerbatim('');
    setCloseError('');
  };

  const submitClose = async () => {
    setCloseError('');
    setCloseSubmitting(true);
    try {
      await api(`/api/queries/${closeTarget.id}/close`, {
        method: 'POST',
        body: { comment: closeComment.trim(), newVerbatim: closeNewVerbatim.trim() },
      });
      setCloseTarget(null);
      message.success('质疑已关闭；术语已回到待编码并重新加入预编码队列');
      await load(status);
    } catch (err) {
      setCloseError(formatApiError(err));
    } finally {
      setCloseSubmitting(false);
    }
  };

  const columns = [
    {
      title: '质疑编号',
      key: 'no',
      width: 110,
      render: (_, q) => (
        <>
          <span className="mono nowrap">{q.query_no || `Q-${q.id}`}</span>
          <div className="muted small">{fmtDate(q.created_at)}</div>
        </>
      ),
    },
    {
      title: '术语',
      key: 'term',
      width: 180,
      render: (_, q) => (
        <>
          <span className="mono">{q.record_key}</span>
          <div>{q.verbatim}</div>
          <div className="muted small">{FORM_LABELS[q.form] || q.form}</div>
        </>
      ),
    },
    {
      title: '类型 / 原因',
      key: 'type',
      width: 140,
      render: (_, q) => (
        <>
          {q.query_type || '-'}
          <div className="muted small">{q.reason_code || '-'}</div>
        </>
      ),
    },
    {
      title: '质疑内容与答复',
      key: 'content',
      render: (_, q) => (
        <>
          <div>{q.message}</div>
          {q.answer_text ? (
            <div className="banner success" style={{ marginTop: 6 }}>
              答复（{q.answered_by_name || '-'} · {fmtDate(q.answered_at)}）：{q.answer_text}
            </div>
          ) : null}
          {q.close_comment ? (
            <div className="muted small" style={{ marginTop: 4 }}>
              关闭说明：{q.close_comment}（{q.closed_by_name || '-'}）
            </div>
          ) : null}
        </>
      ),
    },
    {
      title: '状态',
      key: 'status',
      width: 110,
      render: (_, q) => (
        <>
          <QueryStatusTag status={q.status} />
          <div className="muted small">{q.created_by_name || ''}</div>
        </>
      ),
    },
    {
      title: '操作',
      key: 'actions',
      width: 170,
      render: (_, q) => {
        if (!canAct) return <span className="muted small">只读</span>;
        return (
          <div className="pill-row">
            {['open', 'answered'].includes(q.status) ? (
              <Button size="small" onClick={() => openAnswer(q)}>{q.status === 'open' ? '录入答复' : '修改答复'}</Button>
            ) : null}
            {q.status === 'answered' ? (
              <Button size="small" type="primary" onClick={() => openClose(q)}>关闭质疑</Button>
            ) : null}
            {q.status === 'closed' ? <span className="muted small">已关闭</span> : null}
          </div>
        );
      },
    },
  ];

  return (
    <div>
      <PageHeader
        title="质疑管理"
        subtitle="研究中心澄清类质疑：答复 → 关闭；关闭时可将修正原文回写并触发重新预编码"
        extra={<Button onClick={() => navigate('/workbench')}>返回工作台</Button>}
      />

      <div className="card filter-bar">
        <div className="filter-field" style={{ maxWidth: 240 }}>
          <div className="field-label">状态</div>
          <Select value={status} onChange={setStatus} options={STATUS_OPTIONS} style={{ width: '100%' }} />
        </div>
      </div>

      {error ? <ErrorAlert error={error} /> : null}

      <Card className="oc-card" styles={{ body: { padding: 0 } }}>
        <Table
          rowKey="id"
          size="small"
          loading={loading}
          columns={columns}
          dataSource={queries}
          pagination={{ pageSize: 50, hideOnSinglePage: true, showSizeChanger: false }}
          locale={{
            emptyText: (
              <div className="empty">
                <strong>暂无质疑</strong>可在编码工作台对描述不清的术语发起质疑。
              </div>
            ),
          }}
        />
      </Card>

      <Modal
        open={Boolean(answerTarget)}
        title={`答复质疑 ${answerTarget ? (answerTarget.query_no || '') : ''}`}
        width={560}
        onCancel={() => (answerSubmitting ? null : setAnswerTarget(null))}
        footer={[
          <Button key="cancel" onClick={() => setAnswerTarget(null)} disabled={answerSubmitting}>取消</Button>,
          <Button key="ok" type="primary" loading={answerSubmitting} onClick={submitAnswer}>保存答复</Button>,
        ]}
      >
        {answerTarget ? (
          <div className="modal-stack">
            <Banner type="neutral">
              术语 <b>{answerTarget.record_key}</b>「{answerTarget.verbatim}」<br />
              质疑内容：{answerTarget.message}
            </Banner>
            <div>
              <div className="field-label">中心答复</div>
              <Input.TextArea
                rows={4}
                value={answerText}
                onChange={(e) => setAnswerText(e.target.value)}
                placeholder="录入研究中心对质疑的答复…"
              />
            </div>
            <FormError message={answerError} />
          </div>
        ) : null}
      </Modal>

      <Modal
        open={Boolean(closeTarget)}
        title={`关闭质疑 ${closeTarget ? (closeTarget.query_no || '') : ''}`}
        width={560}
        onCancel={() => (closeSubmitting ? null : setCloseTarget(null))}
        footer={[
          <Button key="cancel" onClick={() => setCloseTarget(null)} disabled={closeSubmitting}>取消</Button>,
          <Button key="ok" type="primary" loading={closeSubmitting} onClick={submitClose}>确认关闭</Button>,
        ]}
      >
        {closeTarget ? (
          <div className="modal-stack">
            <Banner type="neutral">
              术语 <b>{closeTarget.record_key}</b>「{closeTarget.verbatim}」<br />
              答复：{closeTarget.answer_text || '-'}
            </Banner>
            <Banner type="warn">
              <strong>关闭后：</strong>该术语当前正式编码（如有）将被标记为失效（invalid），术语回到“待编码”并自动重新预编码；如回写新原文，将以新原文重新匹配。
            </Banner>
            <div>
              <div className="field-label">关闭说明</div>
              <Input.TextArea
                rows={3}
                value={closeComment}
                onChange={(e) => setCloseComment(e.target.value)}
                placeholder="例如：中心已确认术语含义，按规范名称编码"
              />
            </div>
            <div>
              <div className="field-label">回写修正原文（可选）</div>
              <Input
                value={closeNewVerbatim}
                onChange={(e) => setCloseNewVerbatim(e.target.value)}
                placeholder={`留空表示保持原文：${closeTarget.verbatim}`}
              />
            </div>
            <FormError message={closeError} />
          </div>
        ) : null}
      </Modal>
    </div>
  );
}

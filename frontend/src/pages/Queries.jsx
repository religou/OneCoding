import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Card, Empty, Form, Input, Modal, Select, Space, Table, Typography, message } from 'antd';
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
      width: 130,
      render: (_, q) => (
        <Space direction="vertical" size={0}>
          <Typography.Text code>{q.query_no || `Q-${q.id}`}</Typography.Text>
          <Typography.Text type="secondary">{fmtDate(q.created_at)}</Typography.Text>
        </Space>
      ),
    },
    {
      title: '术语',
      key: 'term',
      width: 190,
      render: (_, q) => (
        <Space direction="vertical" size={0}>
          <Typography.Text code>{q.record_key}</Typography.Text>
          <Typography.Text>{q.verbatim}</Typography.Text>
          <Typography.Text type="secondary">{FORM_LABELS[q.form] || q.form}</Typography.Text>
        </Space>
      ),
    },
    {
      title: '类型 / 原因',
      key: 'type',
      width: 140,
      render: (_, q) => (
        <Space direction="vertical" size={0}>
          <Typography.Text>{q.query_type || '-'}</Typography.Text>
          <Typography.Text type="secondary">{q.reason_code || '-'}</Typography.Text>
        </Space>
      ),
    },
    {
      title: '质疑内容与答复',
      key: 'content',
      render: (_, q) => (
        <Space direction="vertical" size={6} style={{ width: '100%' }}>
          <Typography.Text>{q.message}</Typography.Text>
          {q.answer_text ? (
            <Banner type="success">
              答复（{q.answered_by_name || '-'} · {fmtDate(q.answered_at)}）：{q.answer_text}
            </Banner>
          ) : null}
          {q.close_comment ? (
            <Typography.Text type="secondary">
              关闭说明：{q.close_comment}（{q.closed_by_name || '-'}）
            </Typography.Text>
          ) : null}
        </Space>
      ),
    },
    {
      title: '状态',
      key: 'status',
      width: 110,
      render: (_, q) => (
        <Space direction="vertical" size={2}>
          <QueryStatusTag status={q.status} />
          <Typography.Text type="secondary">{q.created_by_name || ''}</Typography.Text>
        </Space>
      ),
    },
    {
      title: '操作',
      key: 'actions',
      width: 180,
      render: (_, q) => {
        if (!canAct) return <Typography.Text type="secondary">只读</Typography.Text>;
        return (
          <Space wrap size={6}>
            {['open', 'answered'].includes(q.status) ? (
              <Button size="small" onClick={() => openAnswer(q)}>{q.status === 'open' ? '录入答复' : '修改答复'}</Button>
            ) : null}
            {q.status === 'answered' ? (
              <Button size="small" type="primary" onClick={() => openClose(q)}>关闭质疑</Button>
            ) : null}
            {q.status === 'closed' ? <Typography.Text type="secondary">已关闭</Typography.Text> : null}
          </Space>
        );
      },
    },
  ];

  return (
    <div>
      <PageHeader
        title="质疑管理"
        subtitle="研究中心澄清类质疑：答复 → 关闭；关闭时可将修正原文回写并触发重新预编码"
        extra={<Button onClick={() => navigate(`/workbench/${studyId}`)}>返回工作台</Button>}
      />

      <Card size="small" style={{ marginBottom: 16 }}>
        <Form layout="inline">
          <Form.Item label="状态" style={{ marginBottom: 0 }}>
            <Select value={status} onChange={setStatus} options={STATUS_OPTIONS} style={{ width: 200 }} />
          </Form.Item>
        </Form>
      </Card>

      {error ? <ErrorAlert error={error} /> : null}

      <Card styles={{ body: { padding: 0 } }}>
        <Table
          rowKey="id"
          size="small"
          loading={loading}
          columns={columns}
          dataSource={queries}
          scroll={{ x: 1100 }}
          pagination={{ pageSize: 50, hideOnSinglePage: true, showSizeChanger: false }}
          locale={{
            emptyText: (
              <Empty
                image={Empty.PRESENTED_IMAGE_SIMPLE}
                description={(
                  <Space direction="vertical" size={2}>
                    <Typography.Text strong>暂无质疑</Typography.Text>
                    <Typography.Text type="secondary">可在编码工作台对描述不清的术语发起质疑。</Typography.Text>
                  </Space>
                )}
              />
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
          <Space direction="vertical" size={12} style={{ width: '100%' }}>
            <Banner type="neutral">
              <Space direction="vertical" size={2}>
                <Typography.Text>
                  术语 <Typography.Text strong>{answerTarget.record_key}</Typography.Text>「{answerTarget.verbatim}」
                </Typography.Text>
                <Typography.Text>质疑内容：{answerTarget.message}</Typography.Text>
              </Space>
            </Banner>
            <Form layout="vertical" requiredMark={false}>
              <Form.Item label="中心答复" style={{ marginBottom: 0 }}>
                <Input.TextArea
                  rows={4}
                  value={answerText}
                  onChange={(e) => setAnswerText(e.target.value)}
                  placeholder="录入研究中心对质疑的答复…"
                />
              </Form.Item>
            </Form>
            <FormError message={answerError} />
          </Space>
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
          <Space direction="vertical" size={12} style={{ width: '100%' }}>
            <Banner type="neutral">
              <Space direction="vertical" size={2}>
                <Typography.Text>
                  术语 <Typography.Text strong>{closeTarget.record_key}</Typography.Text>「{closeTarget.verbatim}」
                </Typography.Text>
                <Typography.Text>答复：{closeTarget.answer_text || '-'}</Typography.Text>
              </Space>
            </Banner>
            <Banner type="neutral">
              <Typography.Text strong>关闭后：</Typography.Text>
              该术语当前正式编码（如有）将被标记为失效（invalid），术语回到“待编码”并自动重新预编码；如回写新原文，将以新原文重新匹配。
            </Banner>
            <Form layout="vertical" requiredMark={false}>
              <Form.Item label="关闭说明">
                <Input.TextArea
                  rows={3}
                  value={closeComment}
                  onChange={(e) => setCloseComment(e.target.value)}
                  placeholder="例如：中心已确认术语含义，按规范名称编码"
                />
              </Form.Item>
              <Form.Item label="回写修正原文（可选）" style={{ marginBottom: 0 }}>
                <Input
                  value={closeNewVerbatim}
                  onChange={(e) => setCloseNewVerbatim(e.target.value)}
                  placeholder={`留空表示保持原文：${closeTarget.verbatim}`}
                />
              </Form.Item>
            </Form>
            <FormError message={closeError} />
          </Space>
        ) : null}
      </Modal>
    </div>
  );
}

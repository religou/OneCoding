import { useCallback, useEffect, useState } from 'react';
import { Button, Card, Col, Empty, Progress, Row, Table, Spin, message } from 'antd';
import { api } from '../api.js';
import { useApp } from '../AppContext.js';
import { SOURCE_LABELS, STATUS_LABELS, fmtDate } from '../constants.js';
import { ErrorAlert, PageHeader, SoftTag } from '../common.jsx';

const EXPORTS = [
  { type: 'coding', title: '编码结果明细（CSV）', desc: '每条术语当前正式编码、词典版本、提交/复核人员与时间。' },
  { type: 'unique', title: '唯一术语聚合（CSV）', desc: '按表单 + 原文聚合出现次数与最新编码，便于去重审阅。' },
  { type: 'queries', title: '质疑台账（CSV）', desc: '质疑编号、类型、内容、答复与关闭信息。' },
  { type: 'soc', title: 'SOC 分布（CSV）', desc: '当前有效 MedDRA 编码按系统器官分类计数。' },
  { type: 'audit', title: '审计追踪（CSV）', desc: '本研究相关审计条目，含前后值、哈希与链式校验字段。' },
  { type: 'synonyms', title: '同义词台账（CSV）', desc: '全局/研究级同义词、目标编码、状态与审批信息。' },
];

export default function Reports() {
  const { studyId } = useApp();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api(`/api/studies/${studyId}/reports/summary`);
      setData(res);
    } catch (err) {
      setError(err.message || '加载失败');
    } finally {
      setLoading(false);
    }
  }, [studyId]);

  useEffect(() => {
    load();
  }, [load]);

  const triggerExport = (type) => {
    const href = `/api/studies/${studyId}/reports/export?type=${encodeURIComponent(type)}`;
    const a = document.createElement('a');
    a.href = href;
    a.download = '';
    document.body.appendChild(a);
    a.click();
    a.remove();
    message.success('已发起导出，导出操作已写入审计日志');
  };

  if (loading && !data) {
    return <div className="content-loading"><Spin size="small" /> 加载中…</div>;
  }
  if (error && !data) return <ErrorAlert error={error} />;
  if (!data) return null;

  const s = data.study;
  const st = data.stats;

  const codingColumns = [
    {
      title: '术语',
      key: 'term',
      render: (_, c) => <span><span className="mono">{c.recordKey}</span> {c.verbatim}</span>,
    },
    {
      title: '编码',
      key: 'code',
      render: (_, c) => <span><span className="mono">{c.code}</span> {c.nameZh || c.name}</span>,
    },
    { title: '来源', dataIndex: 'source', render: (v) => SOURCE_LABELS[v] || v, width: 130 },
    {
      title: '状态',
      dataIndex: 'status',
      width: 90,
      render: (v) => (
        <SoftTag color={v === 'active' ? 'green' : 'default'}>
          {v === 'active' ? '现行' : v === 'superseded' ? '已被替代' : v === 'invalid' ? '已失效' : v}
        </SoftTag>
      ),
    },
    { title: '时间', dataIndex: 'createdAt', width: 160, render: (v) => <span className="muted small nowrap">{fmtDate(v)}</span> },
  ];

  return (
    <div>
      <PageHeader
        title="报表与导出"
        subtitle={`${s.code} · ${s.name}`}
        extra={<Button onClick={load} loading={loading}>刷新</Button>}
      />

      <Row gutter={[12, 12]} className="kpi-row">
        <Col xs={12} lg={6}>
          <div className="kpi"><div className="label">术语总数</div><div className="value">{st.total}</div></div>
        </Col>
        <Col xs={12} lg={6}>
          <div className="kpi accent"><div className="label">编码覆盖率</div><div className="value">{st.codingCoverage}%</div></div>
        </Col>
        <Col xs={12} lg={6}>
          <div className="kpi good"><div className="label">已复核 / 已锁定</div><div className="value">{st.byStatus.reviewed + st.byStatus.locked}</div></div>
        </Col>
        <Col xs={12} lg={6}>
          <div className={`kpi ${st.openQueries ? 'danger' : ''}`}><div className="label">未关闭质疑</div><div className="value">{st.openQueries}</div></div>
        </Col>
      </Row>

      <Card
        className="oc-card"
        style={{ marginBottom: 16 }}
        title="导出中心"
        extra={<span className="muted small">每次导出均记录审计日志；CSV 使用 UTF-8 BOM 编码</span>}
      >
        <div className="export-grid">
          {EXPORTS.map((x) => (
            <div className="export-card" key={x.type}>
              <h3>{x.title}</h3>
              <p>{x.desc}</p>
              <div><Button size="small" type="primary" onClick={() => triggerExport(x.type)}>导出 CSV</Button></div>
            </div>
          ))}
        </div>
      </Card>

      <div className="two-col">
        <Card className="oc-card" title="最近编码记录" styles={{ body: { padding: 0 } }}>
          <Table
            rowKey="id"
            size="small"
            columns={codingColumns}
            dataSource={data.recentCodings || []}
            pagination={false}
            locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无编码记录" /> }}
          />
        </Card>
        <Card className="oc-card" title="状态汇总">
          <div className="pill-row">
            {Object.entries(st.byStatus).map(([k, v]) => (
              <span className="chip" key={k}><b>{STATUS_LABELS[k] || k}</b> {v}</span>
            ))}
          </div>
          <div style={{ marginTop: 12 }}>
            <div className="muted small" style={{ marginBottom: 6 }}>编码进度</div>
            <Progress percent={Math.min(100, st.codingCoverage)} showInfo={false} strokeColor="#0e7c86" />
          </div>
          <div className="pill-row" style={{ marginTop: 12 }}>
            <span className="chip"><b>质疑总数</b> {st.totalQueries}</span>
            <span className="chip"><b>未关闭</b> {st.openQueries}</span>
          </div>
        </Card>
      </div>
    </div>
  );
}

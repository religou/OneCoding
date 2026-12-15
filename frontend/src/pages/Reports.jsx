import { useCallback, useEffect, useState } from 'react';
import { Button, Card, Col, Empty, Flex, Progress, Row, Space, Statistic, Table, Tag, Typography, message, theme } from 'antd';
import { api } from '../api.js';
import { useApp } from '../AppContext.js';
import { SOURCE_LABELS, STATUS_LABELS, fmtDate } from '../constants.js';
import { ErrorAlert, LoadingBlock, PageHeader, SoftTag } from '../common.jsx';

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
  const { token } = theme.useToken();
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

  if (loading && !data) return <LoadingBlock />;
  if (error && !data) return <ErrorAlert error={error} />;
  if (!data) return null;

  const s = data.study;
  const st = data.stats;

  const codingColumns = [
    {
      title: '术语',
      key: 'term',
      render: (_, c) => (
        <Space size={4}>
          <Typography.Text code>{c.recordKey}</Typography.Text>
          <Typography.Text>{c.verbatim}</Typography.Text>
        </Space>
      ),
    },
    {
      title: '编码',
      key: 'code',
      render: (_, c) => (
        <Space size={4}>
          <Typography.Text code>{c.code}</Typography.Text>
          <Typography.Text>{c.nameZh || c.name}</Typography.Text>
        </Space>
      ),
    },
    { title: '来源', dataIndex: 'source', render: (v) => SOURCE_LABELS[v] || v, width: 130 },
    {
      title: '状态',
      dataIndex: 'status',
      width: 100,
      render: (v) => (
        <SoftTag color={v === 'active' ? 'green' : 'default'}>
          {v === 'active' ? '现行' : v === 'superseded' ? '已被替代' : v === 'invalid' ? '已失效' : v}
        </SoftTag>
      ),
    },
    {
      title: '时间',
      dataIndex: 'createdAt',
      width: 170,
      render: (v) => (
        <Typography.Text type="secondary" style={{ whiteSpace: 'nowrap' }}>{fmtDate(v)}</Typography.Text>
      ),
    },
  ];

  return (
    <Space direction="vertical" size={16} style={{ width: '100%' }}>
      <PageHeader
        title="报表与导出"
        subtitle={`${s.code} · ${s.name}`}
        extra={<Button onClick={load} loading={loading}>刷新</Button>}
      />

      <Row gutter={[12, 12]}>
        <Col xs={12} lg={6}>
          <Card size="small"><Statistic title="术语总数" value={st.total} /></Card>
        </Col>
        <Col xs={12} lg={6}>
          <Card size="small"><Statistic title="编码覆盖率" value={st.codingCoverage} suffix="%" valueStyle={{ color: token.colorPrimary }} /></Card>
        </Col>
        <Col xs={12} lg={6}>
          <Card size="small">
            <Statistic title="已复核 / 已锁定" value={st.byStatus.reviewed + st.byStatus.locked} valueStyle={{ color: token.colorSuccess }} />
          </Card>
        </Col>
        <Col xs={12} lg={6}>
          <Card size="small">
            <Statistic
              title="未关闭质疑"
              value={st.openQueries}
              valueStyle={st.openQueries ? { color: token.colorError } : undefined}
            />
          </Card>
        </Col>
      </Row>

      <Card
        title="导出中心"
        extra={<Typography.Text type="secondary">每次导出均记录审计日志；CSV 使用 UTF-8 BOM 编码</Typography.Text>}
      >
        <Row gutter={[12, 12]}>
          {EXPORTS.map((x) => (
            <Col xs={24} md={12} xl={8} key={x.type}>
              <Card
                size="small"
                style={{ height: '100%' }}
                styles={{ body: { display: 'flex', flexDirection: 'column', height: '100%', gap: 8 } }}
              >
                <Typography.Text strong>{x.title}</Typography.Text>
                <Typography.Paragraph type="secondary" style={{ margin: 0 }}>
                  {x.desc}
                </Typography.Paragraph>
                <div style={{ marginTop: 'auto' }}>
                  <Button size="small" type="primary" onClick={() => triggerExport(x.type)}>导出 CSV</Button>
                </div>
              </Card>
            </Col>
          ))}
        </Row>
      </Card>

      <Row gutter={[16, 16]}>
        <Col xs={24} xl={14}>
          <Card title="最近编码记录" styles={{ body: { padding: 0 } }}>
            <Table
              rowKey="id"
              size="small"
              columns={codingColumns}
              dataSource={data.recentCodings || []}
              pagination={false}
              locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无编码记录" /> }}
            />
          </Card>
        </Col>
        <Col xs={24} xl={10}>
          <Card title="状态汇总">
            <Space direction="vertical" size={12} style={{ width: '100%' }}>
              <Flex wrap="wrap" gap={6}>
                {Object.entries(st.byStatus).map(([k, v]) => (
                  <Tag key={k}>
                    <Typography.Text strong>{STATUS_LABELS[k] || k}</Typography.Text> {v}
                  </Tag>
                ))}
              </Flex>
              <Space direction="vertical" size={4} style={{ width: '100%' }}>
                <Typography.Text type="secondary">编码进度</Typography.Text>
                <Progress percent={Math.min(100, st.codingCoverage)} showInfo={false} />
              </Space>
              <Space wrap size={6}>
                <Tag><Typography.Text strong>质疑总数</Typography.Text> {st.totalQueries}</Tag>
                <Tag><Typography.Text strong>未关闭</Typography.Text> {st.openQueries}</Tag>
              </Space>
            </Space>
          </Card>
        </Col>
      </Row>
    </Space>
  );
}

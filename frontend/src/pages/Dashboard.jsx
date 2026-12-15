import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Card, Col, Empty, Flex, List, Progress, Row, Space, Statistic, Tag, Typography, theme } from 'antd';
import { api } from '../api.js';
import { useApp } from '../AppContext.js';
import { ACTION_LABELS, REVIEW_LEVEL_LABELS, SOURCE_LABELS, fmtDate } from '../constants.js';
import { ErrorAlert, LoadingBlock, PageHeader, StudyStatusTag } from '../common.jsx';

export default function Dashboard() {
  const { studyId } = useApp();
  const navigate = useNavigate();
  const { token } = theme.useToken();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError('');
    api(`/api/studies/${studyId}/summary`)
      .then((res) => {
        if (alive) setData(res);
      })
      .catch((err) => {
        if (alive) setError(err.message || '加载失败');
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [studyId]);

  if (loading) return <LoadingBlock />;
  if (error) return <ErrorAlert error={error} />;
  if (!data) return null;

  const s = data.study;
  const st = data.stats;
  const pendingish = st.byStatus.pending + st.byStatus.returned;
  const done = st.byStatus.reviewed + st.byStatus.locked;
  const maxSoc = Math.max(1, ...st.socDistribution.map((x) => x.count));

  const kpis = [
    { title: '术语总数', value: st.total, sub: 'AE / MH / CM / 适应症' },
    {
      title: '待编码 / 已退回',
      value: pendingish,
      sub: `待编码 ${st.byStatus.pending} · 退回 ${st.byStatus.returned}`,
      valueStyle: { color: token.colorWarning },
    },
    { title: '待复核', value: st.byStatus.coded, sub: '按研究复核层级流转', valueStyle: { color: token.colorPrimary } },
    {
      title: '已复核 / 已锁定',
      value: done,
      sub: `已复核 ${st.byStatus.reviewed} · 锁定 ${st.byStatus.locked}`,
      valueStyle: { color: token.colorSuccess },
    },
    {
      title: '未关闭质疑',
      value: st.openQueries,
      sub: `历史质疑共 ${st.totalQueries} 条`,
      valueStyle: st.openQueries > 0 ? { color: token.colorError } : undefined,
    },
  ];

  return (
    <Space direction="vertical" size={16} style={{ width: '100%' }}>
      <PageHeader
        title={`${s.code} · ${s.name}`}
        meta={(
          <>
            <StudyStatusTag status={s.status} />
            <Typography.Text type="secondary">申办方：{s.sponsor || '-'}</Typography.Text>
            <Typography.Text type="secondary">复核层级：{REVIEW_LEVEL_LABELS[s.reviewLevel] || s.reviewLevel}</Typography.Text>
            <Typography.Text type="secondary">AI 模式：{s.aiMode === 'suggestion' ? '仅建议（人工确认）' : s.aiMode}</Typography.Text>
            {s.meddra ? <Typography.Text type="secondary">MedDRA {s.meddra.version}{s.meddra.isDemo ? '（演示）' : ''}</Typography.Text> : null}
            {s.whodrug ? <Typography.Text type="secondary">WHO Drug {s.whodrug.version}{s.whodrug.isDemo ? '（演示）' : ''}</Typography.Text> : null}
          </>
        )}
        extra={(
          <>
            <Button onClick={() => navigate('/reports')}>查看报表</Button>
            <Button type="primary" onClick={() => navigate(`/workbench/${studyId}`)}>进入编码工作台</Button>
          </>
        )}
      />

      <Row gutter={[12, 12]}>
        {kpis.map((k) => (
          <Col xs={12} sm={8} xl={4} key={k.title}>
            <Card size="small" style={{ height: '100%' }}>
              <Statistic title={k.title} value={k.value} valueStyle={k.valueStyle} />
              <Typography.Text type="secondary" style={{ fontSize: 12 }}>{k.sub}</Typography.Text>
            </Card>
          </Col>
        ))}
        <Col xs={12} sm={8} xl={4}>
          <Card size="small" style={{ height: '100%' }}>
            <Statistic title="编码覆盖率" value={st.codingCoverage} suffix="%" />
            <Progress percent={Math.min(100, st.codingCoverage)} showInfo={false} size="small" />
          </Card>
        </Col>
      </Row>

      <Row gutter={[16, 16]}>
        <Col xs={24} lg={14}>
          <Card
            title="SOC 分布（当前有效 MedDRA 编码）"
            style={{ height: '100%' }}
            extra={<Typography.Text type="secondary">{st.socDistribution.length} 个 SOC</Typography.Text>}
          >
            {st.socDistribution.length ? (
              <Space direction="vertical" size={6} style={{ width: '100%' }}>
                {st.socDistribution.map((x) => (
                  <Row key={x.code} align="middle" gutter={10} wrap={false}>
                    <Col flex="170px">
                      <Typography.Text ellipsis={{ tooltip: x.nameZh || x.name }}>
                        {x.nameZh || x.name}
                      </Typography.Text>
                    </Col>
                    <Col flex="auto">
                      <Progress
                        percent={Math.max(3, Math.round((x.count / maxSoc) * 100))}
                        showInfo={false}
                        size="small"
                      />
                    </Col>
                    <Col flex="44px" style={{ textAlign: 'right' }}>
                      <Typography.Text type="secondary">{x.count}</Typography.Text>
                    </Col>
                  </Row>
                ))}
              </Space>
            ) : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="尚无 MedDRA 编码分布数据" />}
          </Card>
        </Col>
        <Col xs={24} lg={10}>
          <Card
            title="最近审计活动"
            style={{ height: '100%' }}
            extra={<Button size="small" onClick={() => navigate('/audit')}>查看全部</Button>}
          >
            {st.recentAudit.length ? (
              <List
                size="small"
                style={{ maxHeight: 320, overflowY: 'auto' }}
                dataSource={st.recentAudit}
                renderItem={(a) => (
                  <List.Item>
                    <Space direction="vertical" size={2} style={{ width: '100%' }}>
                      <Flex justify="space-between" gap={8}>
                        <Typography.Text strong>
                          {ACTION_LABELS[a.action] || a.action}{' '}
                          <Typography.Text type="secondary" style={{ fontWeight: 400 }}>
                            {a.entity_type || ''}{a.entity_id ? ` #${a.entity_id}` : ''}
                          </Typography.Text>
                        </Typography.Text>
                        <Typography.Text type="secondary" style={{ whiteSpace: 'nowrap' }}>
                          {fmtDate(a.created_at)}
                        </Typography.Text>
                      </Flex>
                      <Typography.Text type="secondary">
                        操作人：{a.actor_name}{a.reason ? ` · ${a.reason}` : ''}
                      </Typography.Text>
                      <Typography.Text code>{String(a.hash || '').slice(0, 10)}…</Typography.Text>
                    </Space>
                  </List.Item>
                )}
              />
            ) : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无审计记录" />}
          </Card>
        </Col>
      </Row>

      <Row gutter={[16, 16]}>
        <Col xs={24} xl={13}>
          <Card title="已提交编码来源分布">
            <Space wrap size={[6, 6]}>
              {st.sourceDistribution.length ? st.sourceDistribution.map((x) => (
                <Tag key={x.source}>
                  <Typography.Text strong>{SOURCE_LABELS[x.source] || x.source}</Typography.Text> {x.count}
                </Tag>
              )) : <Typography.Text type="secondary">暂无编码数据</Typography.Text>}
            </Space>
            <Typography.Paragraph type="secondary" style={{ margin: '10px 0 0' }}>
              所有候选（包括 AI 排序）均需编码员确认提交，并进入后续复核流程；系统不会在未经验证的情况下自动写入正式编码。
            </Typography.Paragraph>
          </Card>
        </Col>
        <Col xs={24} xl={11}>
          <Card title="预编码建议来源分布">
            <Space wrap size={[6, 6]}>
              {st.suggestionSources.length ? st.suggestionSources.map((x) => (
                <Tag key={x.source}>
                  <Typography.Text strong>{SOURCE_LABELS[x.source] || x.source}</Typography.Text> {x.count}
                </Tag>
              )) : <Typography.Text type="secondary">暂无预编码数据</Typography.Text>}
            </Space>
            <Typography.Paragraph type="secondary" style={{ margin: '10px 0 0' }}>
              确定性匹配（同义词/词典精确）优先；未配置可用大模型或调用失败时，自动降级为启发式候选排序。
            </Typography.Paragraph>
          </Card>
        </Col>
      </Row>
    </Space>
  );
}

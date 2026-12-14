import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Card, Col, Empty, Progress, Row, Spin } from 'antd';
import { api } from '../api.js';
import { useApp } from '../AppContext.js';
import { ACTION_LABELS, REVIEW_LEVEL_LABELS, SOURCE_LABELS, fmtDate } from '../constants.js';
import { ErrorAlert, PageHeader, StudyStatusTag } from '../common.jsx';

export default function Dashboard() {
  const { studyId } = useApp();
  const navigate = useNavigate();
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

  if (loading) {
    return <div className="content-loading"><Spin size="small" /> 加载中…</div>;
  }
  if (error) return <ErrorAlert error={error} />;
  if (!data) return null;

  const s = data.study;
  const st = data.stats;
  const pendingish = st.byStatus.pending + st.byStatus.returned;
  const done = st.byStatus.reviewed + st.byStatus.locked;
  const maxSoc = Math.max(1, ...st.socDistribution.map((x) => x.count));

  return (
    <div>
      <PageHeader
        title={`${s.code} · ${s.name}`}
        meta={(
          <>
            <StudyStatusTag status={s.status} />
            <span>申办方：{s.sponsor || '-'}</span>
            <span>复核层级：{REVIEW_LEVEL_LABELS[s.reviewLevel] || s.reviewLevel}</span>
            <span>AI 模式：{s.aiMode === 'suggestion' ? '仅建议（人工确认）' : s.aiMode}</span>
            {s.meddra ? <span>MedDRA {s.meddra.version}{s.meddra.isDemo ? '（演示）' : ''}</span> : null}
            {s.whodrug ? <span>WHO Drug {s.whodrug.version}{s.whodrug.isDemo ? '（演示）' : ''}</span> : null}
          </>
        )}
        extra={(
          <>
            <Button onClick={() => navigate('/reports')}>查看报表</Button>
            <Button type="primary" onClick={() => navigate('/workbench')}>进入编码工作台</Button>
          </>
        )}
      />

      <Row gutter={[12, 12]} className="kpi-row">
        <Col xs={12} sm={8} xl={4}>
          <div className="kpi">
            <div className="label">术语总数</div>
            <div className="value">{st.total}</div>
            <div className="sub">AE / MH / CM / 适应症</div>
          </div>
        </Col>
        <Col xs={12} sm={8} xl={4}>
          <div className="kpi warn">
            <div className="label">待编码 / 已退回</div>
            <div className="value">{pendingish}</div>
            <div className="sub">待编码 {st.byStatus.pending} · 退回 {st.byStatus.returned}</div>
          </div>
        </Col>
        <Col xs={12} sm={8} xl={4}>
          <div className="kpi accent">
            <div className="label">待复核</div>
            <div className="value">{st.byStatus.coded}</div>
            <div className="sub">按研究复核层级流转</div>
          </div>
        </Col>
        <Col xs={12} sm={8} xl={4}>
          <div className="kpi good">
            <div className="label">已复核 / 已锁定</div>
            <div className="value">{done}</div>
            <div className="sub">已复核 {st.byStatus.reviewed} · 锁定 {st.byStatus.locked}</div>
          </div>
        </Col>
        <Col xs={12} sm={8} xl={4}>
          <div className={`kpi ${st.openQueries > 0 ? 'danger' : ''}`}>
            <div className="label">未关闭质疑</div>
            <div className="value">{st.openQueries}</div>
            <div className="sub">历史质疑共 {st.totalQueries} 条</div>
          </div>
        </Col>
        <Col xs={12} sm={8} xl={4}>
          <div className="kpi">
            <div className="label">编码覆盖率</div>
            <div className="value">{st.codingCoverage}%</div>
            <Progress percent={Math.min(100, st.codingCoverage)} showInfo={false} strokeColor="#0e7c86" size="small" style={{ marginTop: 6 }} />
          </div>
        </Col>
      </Row>

      <div className="two-col">
        <Card
          className="oc-card"
          title="SOC 分布（当前有效 MedDRA 编码）"
          extra={<span className="muted small">{st.socDistribution.length} 个 SOC</span>}
        >
          {st.socDistribution.length ? st.socDistribution.map((x) => (
            <div className="bar-row" key={x.code}>
              <div className="bar-label" title={x.nameZh || x.name}>{x.nameZh || x.name}</div>
              <div className="bar-track"><span style={{ width: `${Math.max(3, Math.round((x.count / maxSoc) * 100))}%` }} /></div>
              <div className="bar-count">{x.count}</div>
            </div>
          )) : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="尚无 MedDRA 编码分布数据" />}
        </Card>
        <Card
          className="oc-card"
          title="最近审计活动"
          extra={<Button size="small" onClick={() => navigate('/audit')}>查看全部</Button>}
        >
          {st.recentAudit.length ? (
            <div className="audit-mini">
              {st.recentAudit.map((a) => (
                <div className="audit-mini-item" key={a.id}>
                  <div><strong>{ACTION_LABELS[a.action] || a.action}</strong> <span className="muted">{a.entity_type || ''}{a.entity_id ? ` #${a.entity_id}` : ''}</span></div>
                  <div className="muted small nowrap">{fmtDate(a.created_at)}</div>
                  <div className="who">操作人：{a.actor_name}{a.reason ? ` · ${a.reason}` : ''}</div>
                  <div className="who hash">{String(a.hash || '').slice(0, 10)}…</div>
                </div>
              ))}
            </div>
          ) : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无审计记录" />}
        </Card>
      </div>

      <Row gutter={[16, 16]} style={{ marginTop: 16 }}>
        <Col xs={24} xl={13}>
          <Card className="oc-card" title="已提交编码来源分布">
            <div className="pill-row">
              {st.sourceDistribution.length ? st.sourceDistribution.map((x) => (
                <span className="chip" key={x.source}><b>{SOURCE_LABELS[x.source] || x.source}</b> {x.count}</span>
              )) : <span className="muted">暂无编码数据</span>}
            </div>
            <p className="form-hint" style={{ margin: '10px 0 0' }}>
              所有候选（包括 AI 排序）均需编码员确认提交，并进入后续复核流程；系统不会在未经验证的情况下自动写入正式编码。
            </p>
          </Card>
        </Col>
        <Col xs={24} xl={11}>
          <Card className="oc-card" title="预编码建议来源分布">
            <div className="pill-row">
              {st.suggestionSources.length ? st.suggestionSources.map((x) => (
                <span className="chip" key={x.source}><b>{SOURCE_LABELS[x.source] || x.source}</b> {x.count}</span>
              )) : <span className="muted">暂无预编码数据</span>}
            </div>
            <p className="form-hint" style={{ margin: '10px 0 0' }}>
              确定性匹配（同义词/词典精确）优先；未配置可用大模型或调用失败时，自动降级为启发式候选排序。
            </p>
          </Card>
        </Col>
      </Row>
    </div>
  );
}

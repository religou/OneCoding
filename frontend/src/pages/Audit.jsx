import { useCallback, useEffect, useState } from 'react';
import { Button, Card, Collapse, Empty, Spin, message } from 'antd';
import { api } from '../api.js';
import { useApp } from '../AppContext.js';
import { ACTION_LABELS, fmtDate } from '../constants.js';
import { Banner, ErrorAlert, PageHeader, SoftTag } from '../common.jsx';

export default function Audit() {
  const { studyId } = useApp();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api(`/api/studies/${studyId}/audit?limit=200`);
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

  const exportAudit = () => {
    const href = `/api/studies/${studyId}/reports/export?type=audit`;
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

  const chain = data.chain || {};
  const entries = data.entries || [];

  const items = entries.map((e) => ({
    key: String(e.id),
    label: (
      <div className="audit-summary">
        <span className="hash">#{e.id}</span>
        <SoftTag color="default">{ACTION_LABELS[e.action] || e.action}</SoftTag>
        <strong>{e.actorName || 'system'}</strong>
        <span className="muted small">{e.entityType || ''}{e.entityId ? ` #${e.entityId}` : ''}</span>
        {e.reason ? <span className="muted small">· {String(e.reason).slice(0, 80)}</span> : null}
        <span className="spacer" />
        <span className="muted small nowrap">{fmtDate(e.createdAt)}</span>
      </div>
    ),
    children: (
      <div className="audit-detail">
        <div className="detail-grid">
          <div><div className="k">prev_hash</div><div className="hash">{e.prevHash}</div></div>
          <div><div className="k">hash</div><div className="hash">{e.hash}</div></div>
        </div>
        {e.before !== null && e.before !== undefined ? (
          <div>
            <div className="muted small">before</div>
            <div className="audit-pre">{JSON.stringify(e.before, null, 2)}</div>
          </div>
        ) : null}
        {e.after !== null && e.after !== undefined ? (
          <div>
            <div className="muted small">after</div>
            <div className="audit-pre">{JSON.stringify(e.after, null, 2)}</div>
          </div>
        ) : null}
      </div>
    ),
  }));

  return (
    <div>
      <PageHeader
        title="审计追踪"
        subtitle="append-only 哈希链（SHA-256），数据库触发器禁止更新/删除审计记录"
        extra={(
          <>
            <Button onClick={exportAudit}>导出本研究审计 CSV</Button>
            <Button type="primary" onClick={load} loading={loading}>重新校验</Button>
          </>
        )}
      />
      <div style={{ marginBottom: 14 }}>
        {chain.valid ? (
          <Banner type="success">
            <strong>审计链校验通过</strong> · 全局记录数 {chain.count} · 链头哈希 <span className="hash">{chain.headHash || '-'}</span>
          </Banner>
        ) : (
          <Banner type="danger">
            <strong>审计链校验失败</strong> · 断开位置 #{chain.brokenAt || '-'} · {chain.reason || '未知'}
          </Banner>
        )}
      </div>
      <Card
        className="oc-card"
        title="本研究审计条目"
        extra={<span className="muted small">最近 {entries.length} 条（倒序）</span>}
      >
        {entries.length ? (
          <Collapse items={items} bordered={false} className="audit-collapse" />
        ) : (
          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无审计记录" />
        )}
      </Card>
    </div>
  );
}

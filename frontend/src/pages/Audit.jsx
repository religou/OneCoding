import { useCallback, useEffect, useState } from 'react';
import { Alert, Button, Card, Collapse, Descriptions, Empty, Flex, Space, Typography, message } from 'antd';
import { api } from '../api.js';
import { useApp } from '../AppContext.js';
import { ACTION_LABELS, fmtDate } from '../constants.js';
import { ErrorAlert, LoadingBlock, PageHeader, SoftTag } from '../common.jsx';

function JsonBlock({ value }) {
  return (
    <Typography.Paragraph
      copyable
      code
      style={{ whiteSpace: 'pre-wrap', maxHeight: 220, overflow: 'auto', marginBottom: 0 }}
    >
      {JSON.stringify(value, null, 2)}
    </Typography.Paragraph>
  );
}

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

  if (loading && !data) return <LoadingBlock />;
  if (error && !data) return <ErrorAlert error={error} />;
  if (!data) return null;

  const chain = data.chain || {};
  const entries = data.entries || [];

  const items = entries.map((e) => ({
    key: String(e.id),
    label: (
      <Flex justify="space-between" align="center" gap={8} wrap="wrap">
        <Space wrap size={8}>
          <Typography.Text code>#{e.id}</Typography.Text>
          <SoftTag color="default">{ACTION_LABELS[e.action] || e.action}</SoftTag>
          <Typography.Text strong>{e.actorName || 'system'}</Typography.Text>
          <Typography.Text type="secondary">
            {e.entityType || ''}{e.entityId ? ` #${e.entityId}` : ''}
          </Typography.Text>
          {e.reason ? (
            <Typography.Text type="secondary">
              · {String(e.reason).slice(0, 80)}
            </Typography.Text>
          ) : null}
        </Space>
        <Typography.Text type="secondary" style={{ whiteSpace: 'nowrap' }}>
          {fmtDate(e.createdAt)}
        </Typography.Text>
      </Flex>
    ),
    children: (
      <Space direction="vertical" size={10} style={{ width: '100%' }}>
        <Descriptions size="small" column={1} bordered>
          <Descriptions.Item label="prev_hash">
            <Typography.Text code style={{ wordBreak: 'break-all' }}>{e.prevHash}</Typography.Text>
          </Descriptions.Item>
          <Descriptions.Item label="hash">
            <Typography.Text code style={{ wordBreak: 'break-all' }}>{e.hash}</Typography.Text>
          </Descriptions.Item>
        </Descriptions>
        {e.before !== null && e.before !== undefined ? (
          <Space direction="vertical" size={4} style={{ width: '100%' }}>
            <Typography.Text type="secondary">before</Typography.Text>
            <JsonBlock value={e.before} />
          </Space>
        ) : null}
        {e.after !== null && e.after !== undefined ? (
          <Space direction="vertical" size={4} style={{ width: '100%' }}>
            <Typography.Text type="secondary">after</Typography.Text>
            <JsonBlock value={e.after} />
          </Space>
        ) : null}
      </Space>
    ),
  }));

  return (
    <Space direction="vertical" size={16} style={{ width: '100%' }}>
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
      {chain.valid ? (
        <Alert
          type="success"
          showIcon
          message={(
            <Space wrap>
              <Typography.Text strong>审计链校验通过</Typography.Text>
              <Typography.Text>全局记录数 {chain.count}</Typography.Text>
              <Typography.Text>
                链头哈希 <Typography.Text code>{chain.headHash || '-'}</Typography.Text>
              </Typography.Text>
            </Space>
          )}
        />
      ) : (
        <Alert
          type="error"
          showIcon
          message={<Typography.Text strong>审计链校验失败</Typography.Text>}
          description={`断开位置 #${chain.brokenAt || '-'} · ${chain.reason || '未知'}`}
        />
      )}
      <Card
        title="本研究审计条目"
        extra={<Typography.Text type="secondary">最近 {entries.length} 条（倒序）</Typography.Text>}
      >
        {entries.length ? (
          <Collapse items={items} bordered={false} />
        ) : (
          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无审计记录" />
        )}
      </Card>
    </Space>
  );
}

import { useCallback, useEffect, useState } from 'react';
import { Button, Card, Empty, Flex, Form, Input, List, Select, Space, Typography } from 'antd';
import { api } from '../api.js';
import { useApp } from '../AppContext.js';
import { candidateDetail } from '../constants.js';
import { ErrorAlert, PageHeader, SoftTag } from '../common.jsx';

function CandidateRow({ c, extra }) {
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
            <Typography.Text type="secondary">定义：{c.definition}</Typography.Text>
          ) : null}
          {c.dictType === 'whodrug' ? (
            <Typography.Text type="secondary">
              MPID：{c.mpid || '-'} · 规格：{c.specification || '-'} · 公司：{c.company || '-'} · 国家：{c.country || '-'}{c.herbFlag ? ' · 草药制剂' : ''}
            </Typography.Text>
          ) : null}
          {c.dictType === 'meddra' ? (
            <Typography.Text type="secondary">
              HLT：{c.hltNameZh || c.hltName || '-'} ({c.hltCode || '-'}) · HLGT：{c.hlgtNameZh || c.hlgtName || '-'} ({c.hlgtCode || '-'})
            </Typography.Text>
          ) : null}
        </Space>
        <Space direction="vertical" size={5} align="end">
          {extra}
          {c.selectable === false ? <SoftTag color="orange">非现行 LLT</SoftTag> : <SoftTag color="green">可编码</SoftTag>}
        </Space>
      </Flex>
    </Card>
  );
}

export function SynonymCandidateList({ results }) {
  return (
    <List
      size="small"
      dataSource={results}
      split={false}
      renderItem={(c) => (
        <List.Item style={{ padding: '0 0 8px' }}>
          <Card size="small" style={{ width: '100%' }}>
            <Space direction="vertical" size={2}>
              <Typography.Text code>{c.code}</Typography.Text>
              <Typography.Text strong>
                {c.nameZh || c.name}
                {c.nameZh && c.name && c.nameZh !== c.name ? (
                  <Typography.Text type="secondary" style={{ fontWeight: 400 }}> {c.name}</Typography.Text>
                ) : null}
              </Typography.Text>
              <Typography.Text type="secondary">{candidateDetail(c)}</Typography.Text>
            </Space>
          </Card>
        </List.Item>
      )}
    />
  );
}

export default function Dictionary() {
  const { studyId } = useApp();
  const [dictType, setDictType] = useState('meddra');
  const [qInput, setQInput] = useState('');
  const [data, setData] = useState({ dict: null, results: [] });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const search = useCallback(async (type, q) => {
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams({ dictType: type, q: q || '' });
      const res = await api(`/api/studies/${studyId}/dictionary/search?${qs.toString()}`);
      setData({ dict: res.dict, results: res.results || [] });
    } catch (err) {
      setError(err.message || '检索失败');
    } finally {
      setLoading(false);
    }
  }, [studyId]);

  useEffect(() => {
    search(dictType, qInput);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [studyId]);

  const onSearch = () => {
    search(dictType, qInput.trim());
  };

  const onTypeChange = (val) => {
    setDictType(val);
    search(val, qInput.trim());
  };

  const dict = data.dict;
  const results = data.results || [];

  return (
    <div>
      <PageHeader
        title="词典检索"
        meta={dict ? (
          <>
            <Typography.Text type="secondary">{dict.name}</Typography.Text>
            <Typography.Text type="secondary">版本 {dict.version}</Typography.Text>
            <Typography.Text type="secondary">语言 {dict.language || '-'}</Typography.Text>
            {dict.isDemo ? <SoftTag color="orange">演示数据</SoftTag> : null}
          </>
        ) : null}
      />
      {error ? <ErrorAlert error={error} /> : null}
      <Card size="small" style={{ marginBottom: 16 }}>
        <Form layout="inline" onFinish={onSearch} style={{ rowGap: 12 }}>
          <Form.Item label="词典">
            <Select
              value={dictType}
              onChange={onTypeChange}
              style={{ width: 190 }}
              options={[
                { value: 'meddra', label: 'MedDRA（LLT）' },
                { value: 'whodrug', label: 'WHO Drug（药品）' },
              ]}
            />
          </Form.Item>
          <Form.Item label="检索关键词">
            <Input
              value={qInput}
              onChange={(e) => setQInput(e.target.value)}
              placeholder="中文 / 英文 / 编码 / 成分，留空显示前 30 条"
              style={{ width: 340 }}
              allowClear
            />
          </Form.Item>
          <Form.Item>
            <Button type="primary" htmlType="submit" loading={loading}>检索</Button>
          </Form.Item>
        </Form>
      </Card>
      <Card
        title="检索结果"
        extra={<Typography.Text type="secondary">{results.length} 条</Typography.Text>}
      >
        <List
          loading={loading}
          dataSource={results}
          split={false}
          locale={{
            emptyText: (
              <Empty
                image={Empty.PRESENTED_IMAGE_SIMPLE}
                description={(
                  <Space direction="vertical" size={2}>
                    <Typography.Text strong>无匹配结果</Typography.Text>
                    <Typography.Text type="secondary">请调整关键词或切换词典。</Typography.Text>
                  </Space>
                )}
              />
            ),
          }}
          renderItem={(c) => (
            <List.Item style={{ padding: '0 0 8px' }}>
              <CandidateRow c={c} extra={null} />
            </List.Item>
          )}
        />
      </Card>
    </div>
  );
}

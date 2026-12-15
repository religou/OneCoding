import { useCallback, useEffect, useMemo, useState } from 'react';
import { Button, Card, Form, Input, Select, Space, Table, Tabs, Typography } from 'antd';
import { api } from '../api.js';
import { fmtDate } from '../constants.js';
import { ErrorAlert, PageHeader } from '../common.jsx';

const PAGE_SIZE = 20;
const TYPE_LABELS = { meddra: 'MedDRA', whodrug: 'WHO Drug' };
const TYPE_OPTIONS = [
  { value: '', label: '全部类型' },
  { value: 'meddra', label: 'MedDRA' },
  { value: 'whodrug', label: 'WHO Drug' },
];

export default function OfficialDictionaries() {
  const [dictionaries, setDictionaries] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [page, setPage] = useState(1);

  const [typeFilter, setTypeFilter] = useState('');
  const [languageFilter, setLanguageFilter] = useState('');
  const [versionKeyword, setVersionKeyword] = useState('');
  const [applied, setApplied] = useState({ type: '', language: '', version: '' });

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api('/api/dictionaries');
      setDictionaries(res.dictionaries || []);
    } catch (err) {
      setError(err.message || '加载失败');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const languageOptions = useMemo(() => {
    const set = new Set(dictionaries.map((d) => d.language).filter(Boolean));
    return [
      { value: '', label: '全部语种' },
      ...Array.from(set).sort().map((v) => ({ value: v, label: v })),
    ];
  }, [dictionaries]);

  const filtered = useMemo(() => {
    const keyword = applied.version.trim().toLowerCase();
    return dictionaries.filter((d) => {
      if (applied.type && d.type !== applied.type) return false;
      if (applied.language && d.language !== applied.language) return false;
      if (keyword && !String(d.version || '').toLowerCase().includes(keyword)) return false;
      return true;
    });
  }, [dictionaries, applied]);

  const applyFilters = () => {
    setApplied({ type: typeFilter, language: languageFilter, version: versionKeyword });
    setPage(1);
  };

  const resetFilters = () => {
    setTypeFilter('');
    setLanguageFilter('');
    setVersionKeyword('');
    setApplied({ type: '', language: '', version: '' });
    setPage(1);
  };

  const columns = [
    {
      title: '序号',
      key: 'index',
      width: 70,
      render: (_, __, idx) => (page - 1) * PAGE_SIZE + idx + 1,
    },
    {
      title: '词典类型',
      dataIndex: 'type',
      key: 'type',
      width: 110,
      render: (v) => TYPE_LABELS[v] || v || '-',
    },
    {
      title: '版本',
      dataIndex: 'version',
      key: 'version',
      width: 170,
      render: (v) => <Typography.Text code>{v || '-'}</Typography.Text>,
    },
    {
      title: '名称',
      dataIndex: 'name',
      key: 'name',
      render: (v) => v || '-',
    },
    {
      title: '语种',
      dataIndex: 'language',
      key: 'language',
      width: 100,
      render: (v) => v || '-',
    },
    {
      title: '术语数',
      dataIndex: 'termCount',
      key: 'termCount',
      width: 110,
      render: (v) => Number(v || 0).toLocaleString('zh-CN'),
    },
    {
      title: '创建人',
      dataIndex: 'creatorName',
      key: 'creatorName',
      width: 130,
      render: (v) => v || '-',
    },
    {
      title: '创建时间',
      dataIndex: 'created_at',
      key: 'created_at',
      width: 170,
      render: (v) => fmtDate(v),
    },
  ];

  const versionsTab = (
    <Space direction="vertical" size={16} style={{ width: '100%' }}>
      <Card size="small">
        <Form layout="inline" onFinish={applyFilters}>
          <Form.Item label="词典类型" style={{ marginBottom: 8 }}>
            <Select value={typeFilter} onChange={setTypeFilter} options={TYPE_OPTIONS} style={{ width: 160 }} />
          </Form.Item>
          <Form.Item label="语种" style={{ marginBottom: 8 }}>
            <Select value={languageFilter} onChange={setLanguageFilter} options={languageOptions} style={{ width: 150 }} />
          </Form.Item>
          <Form.Item label="版本关键词" style={{ marginBottom: 8 }}>
            <Input
              allowClear
              value={versionKeyword}
              onChange={(e) => setVersionKeyword(e.target.value)}
              placeholder="如 28.0"
              style={{ width: 200 }}
            />
          </Form.Item>
          <Form.Item style={{ marginBottom: 8 }}>
            <Space>
              <Button type="primary" htmlType="submit">查询</Button>
              <Button onClick={resetFilters}>重置</Button>
            </Space>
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
          dataSource={filtered}
          scroll={{ x: 1150 }}
          pagination={{
            current: page,
            pageSize: PAGE_SIZE,
            showSizeChanger: false,
            showTotal: (t) => `共 ${t} 条`,
            onChange: setPage,
          }}
          locale={{ emptyText: '暂无可查看的词典版本' }}
        />
      </Card>
    </Space>
  );

  return (
    <div>
      <PageHeader
        title="官方词典管理"
        subtitle="查看当前租户已加载的 MedDRA / WHO Drug 词典版本；词典导入与导入日志将在后续版本开放"
      />
      <Tabs
        defaultActiveKey="versions"
        items={[
          { key: 'versions', label: '词典版本', children: versionsTab },
          { key: 'import', label: '词典导入', disabled: true },
          { key: 'logs', label: '导入日志', disabled: true },
        ]}
      />
    </div>
  );
}

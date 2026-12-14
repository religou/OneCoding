import { useCallback, useEffect, useState } from 'react';
import { Button, Card, Empty, Input, List, Select, Spin } from 'antd';
import { api } from '../api.js';
import { useApp } from '../AppContext.js';
import { candidateDetail, pct } from '../constants.js';
import { Banner, ErrorAlert, PageHeader, SoftTag } from '../common.jsx';

function CandidateRow({ c, extra }) {
  return (
    <div className="sr-item">
      <div className="cand-main">
        <span className="cand-code">
          {c.code}
          {c.matchReason ? ` · ${c.matchReason}` : ''}
          {c.score !== undefined && c.score !== null ? ` · 得分 ${c.score}` : ''}
        </span>
        <span className="cand-name">
          {c.nameZh || c.name}
          {c.nameZh && c.name && c.nameZh !== c.name ? <span className="muted small"> {c.name}</span> : null}
        </span>
        <span className="cand-detail">{candidateDetail(c)}</span>
        {c.definition ? <span className="cand-detail">定义：{c.definition}</span> : null}
        {c.dictType === 'whodrug' ? (
          <span className="cand-detail">
            MPID：{c.mpid || '-'} · 规格：{c.specification || '-'} · 公司：{c.company || '-'} · 国家：{c.country || '-'}{c.herbFlag ? ' · 草药制剂' : ''}
          </span>
        ) : null}
        {c.dictType === 'meddra' ? (
          <span className="cand-detail">
            HLT：{c.hltNameZh || c.hltName || '-'} ({c.hltCode || '-'}) · HLGT：{c.hlgtNameZh || c.hlgtName || '-'} ({c.hlgtCode || '-'})
          </span>
        ) : null}
      </div>
      <div className="cand-actions">
        {extra}
        {c.selectable === false ? <SoftTag color="orange">非现行 LLT</SoftTag> : <SoftTag color="green">可编码</SoftTag>}
      </div>
    </div>
  );
}

export function SynonymCandidateList({ results }) {
  return (
    <div className="search-results">
      {results.map((c) => (
        <div className="sr-item" key={c.code}>
          <div className="cand-main">
            <span className="cand-code">{c.code}</span>
            <span className="cand-name">
              {c.nameZh || c.name}
              {c.nameZh && c.name && c.nameZh !== c.name ? <span className="muted small"> {c.name}</span> : null}
            </span>
            <span className="cand-detail">{candidateDetail(c)}</span>
          </div>
        </div>
      ))}
    </div>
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
            <span>{dict.name}</span>
            <span>版本 {dict.version}</span>
            <span>语言 {dict.language || '-'}</span>
            {dict.isDemo ? <SoftTag color="orange">演示数据</SoftTag> : null}
          </>
        ) : null}
      />
      {dict && dict.isDemo ? (
        <div style={{ marginBottom: 14 }}>
          <Banner type="warn">当前词典为内置演示数据，仅用于验证编码流程，不代表正式授权 MedDRA / WHODrug 内容。正式上线前须导入授权词典并执行验证。</Banner>
        </div>
      ) : null}
      {error ? <ErrorAlert error={error} /> : null}
      <div className="card filter-bar">
        <div className="filter-field" style={{ maxWidth: 220 }}>
          <div className="field-label">词典</div>
          <Select
            value={dictType}
            onChange={onTypeChange}
            style={{ width: '100%' }}
            options={[
              { value: 'meddra', label: 'MedDRA（LLT）' },
              { value: 'whodrug', label: 'WHO Drug（药品）' },
            ]}
          />
        </div>
        <div className="filter-field grow">
          <div className="field-label">检索关键词</div>
          <Input
            value={qInput}
            onChange={(e) => setQInput(e.target.value)}
            onPressEnter={onSearch}
            placeholder="中文 / 英文 / 编码 / 成分，留空显示前 30 条"
          />
        </div>
        <Button type="primary" onClick={onSearch} loading={loading}>检索</Button>
      </div>
      <Card className="oc-card" title="检索结果" extra={<span className="muted small">{results.length} 条</span>}>
        <Spin spinning={loading}>
          {results.length ? (
            <List
              dataSource={results}
              split={false}
              renderItem={(c) => (
                <List.Item style={{ padding: 0, marginBottom: 7 }}>
                  <CandidateRow c={c} extra={null} />
                </List.Item>
              )}
            />
          ) : (
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={<span><strong>无匹配结果</strong><br />请调整关键词或切换词典。</span>} />
          )}
        </Spin>
      </Card>
    </div>
  );
}

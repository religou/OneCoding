import { useCallback, useEffect, useState } from 'react';
import { Button, Card, Checkbox, Input, Spin, message } from 'antd';
import { api, formatApiError } from '../api.js';
import { Banner, ErrorAlert, FormError, PageHeader, SoftTag } from '../common.jsx';

export default function AiSettings() {
  const [data, setData] = useState(null);
  const [baseUrl, setBaseUrl] = useState('');
  const [model, setModel] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [clearApiKey, setClearApiKey] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [loadError, setLoadError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const res = await api('/api/settings/ai');
      setData(res);
      setBaseUrl(res.ai.baseUrl || '');
      setModel(res.ai.model || '');
      setApiKey('');
      setClearApiKey(false);
      setError('');
    } catch (err) {
      setLoadError(err.message || '加载失败');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const save = async () => {
    setError('');
    setSaving(true);
    try {
      await api('/api/settings/ai', {
        method: 'PUT',
        body: { baseUrl: baseUrl.trim(), model: model.trim(), apiKey, clearApiKey },
      });
      message.success('AI 配置已保存');
      await load();
    } catch (err) {
      setError(formatApiError(err));
    } finally {
      setSaving(false);
    }
  };

  if (loading && !data) {
    return <div className="content-loading"><Spin size="small" /> 加载中…</div>;
  }
  if (loadError && !data) return <ErrorAlert error={loadError} />;
  if (!data) return null;

  const ai = data.ai || {};

  return (
    <div>
      <PageHeader title="AI 设置" subtitle="OpenAI 兼容接口配置；未配置或调用失败时自动降级为启发式候选排序" />
      <div className="two-col">
        <Card
          className="oc-card"
          title="模型服务配置"
          extra={ai.configured ? <SoftTag color="green">已配置</SoftTag> : <SoftTag color="orange">未配置（启发式降级）</SoftTag>}
        >
          <div style={{ marginBottom: 12 }}>
            <Banner type="info">
              <strong>当前提供方：</strong>{ai.provider || '-'} · <strong>提示词版本：</strong>{data.promptVersion || '-'} · <strong>API Key：</strong>{ai.hasApiKey ? '已配置（不回显）' : '未配置'}
            </Banner>
          </div>
          <div className="form-stack">
            <div>
              <div className="field-label">Base URL（OpenAI 兼容）</div>
              <Input
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
                placeholder="如 http://localhost:11434/v1 或 https://api.example.com/v1"
              />
            </div>
            <div className="form-hint">系统调用 <span className="mono">BASE_URL/chat/completions</span>；如 Base URL 已包含完整 /chat/completions 路径则直接使用。</div>
            <div>
              <div className="field-label">模型名称</div>
              <Input
                value={model}
                onChange={(e) => setModel(e.target.value)}
                placeholder="如 qwen2.5-14b-instruct、gpt-4o-mini"
              />
            </div>
            <div>
              <div className="field-label">API Key（可选，留空保持不变）</div>
              <Input.Password
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                autoComplete="new-password"
                placeholder={ai.hasApiKey ? '已配置，留空保持不变' : '本地模型可留空'}
              />
            </div>
            <Checkbox checked={clearApiKey} onChange={(e) => setClearApiKey(e.target.checked)}>清除已保存的 API Key</Checkbox>
            <FormError message={error} />
            <div><Button type="primary" loading={saving} onClick={save}>保存 AI 配置</Button></div>
          </div>
        </Card>

        <Card className="oc-card" title="安全与降级说明">
          <ul className="notice-list">
            <li>确定性匹配（同义词、词典精确名/编码）优先于任何模型调用；命中确定性结果时不调用大模型。</li>
            <li>模型只能从系统检索出的候选集合中选择编码；输出编码不在候选集或不可选时自动拒绝并降级为启发式排序。</li>
            <li>发往外部模型的内容先去标识化（邮箱、手机号、日期、长编号、机构名），上下文仅保留最小必要字段。</li>
            <li>每次模型调用记录于 <span className="mono">ai_calls</span>（输入摘要、输出、延迟、成功/失败、模型与提示词版本），不记录明文 API Key。</li>
            <li>预编码建议有效期 7 天；源数据或词典版本变化后建议失效，需重新生成。</li>
            <li>支持环境变量回退：<span className="mono">ONECODING_AI_BASE_URL</span>、<span className="mono">ONECODING_AI_MODEL</span>、<span className="mono">ONECODING_AI_API_KEY</span>。</li>
          </ul>
        </Card>
      </div>
    </div>
  );
}

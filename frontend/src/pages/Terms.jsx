import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Card, Input, Modal, Select, Table, message } from 'antd';
import { api } from '../api.js';
import { useApp } from '../AppContext.js';
import {
  FORM_LABELS,
  SOURCE_LABELS,
  STAGE_LABELS,
  STATUS_LABELS,
  fmtDate,
  pct,
} from '../constants.js';
import { Banner, ErrorAlert, FormError, PageHeader, SoftTag, SugStatusTag, TermStatusTag } from '../common.jsx';

const STATUS_OPTIONS = [{ value: '', label: '全部状态' }, ...Object.entries(STATUS_LABELS).map(([value, label]) => ({ value, label }))];
const FORM_OPTIONS = [{ value: '', label: '全部表单' }, ...Object.entries(FORM_LABELS).map(([value, label]) => ({ value, label }))];

const CSV_EXAMPLE = `REC-101,AE,头晕,"{""sae"":false,""severity"":""轻度""}"\nREC-102,CM,二甲双胍,"{""route"":""口服"",""indication"":""糖尿病""}"`;

export default function Terms() {
  const { studyId } = useApp();
  const navigate = useNavigate();
  const [formFilter, setFormFilter] = useState({ status: '', form: '', q: '' });
  const [applied, setApplied] = useState({ status: '', form: '', q: '' });
  const [terms, setTerms] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [importOpen, setImportOpen] = useState(false);
  const [csv, setCsv] = useState('');
  const [importError, setImportError] = useState(null);
  const [importing, setImporting] = useState(false);

  const load = useCallback(async (f) => {
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams();
      if (f.status) qs.set('status', f.status);
      if (f.form) qs.set('form', f.form);
      if (f.q) qs.set('q', f.q);
      const res = await api(`/api/studies/${studyId}/terms?${qs.toString()}`);
      setTerms(res.terms || []);
    } catch (err) {
      setError(err.message || '加载失败');
    } finally {
      setLoading(false);
    }
  }, [studyId]);

  useEffect(() => {
    load(applied);
  }, [load, applied]);

  const submitFilter = (e) => {
    e.preventDefault();
    setApplied({ ...formFilter, q: formFilter.q.trim() });
  };

  const resetFilter = () => {
    const empty = { status: '', form: '', q: '' };
    setFormFilter(empty);
    setApplied(empty);
  };

  const openImport = () => {
    setCsv('');
    setImportError(null);
    setImportOpen(true);
  };

  const doImport = async () => {
    setImportError(null);
    if (!csv.trim()) {
      setImportError({ message: '请输入 CSV 内容' });
      return;
    }
    setImporting(true);
    try {
      const res = await api(`/api/studies/${studyId}/terms/import`, { method: 'POST', body: { csv } });
      setImportOpen(false);
      message.success(`已导入 ${res.imported} 条术语，并加入预编码队列`);
      const empty = { status: '', form: '', q: '' };
      setFormFilter(empty);
      setApplied(empty);
      load(empty);
    } catch (err) {
      setImportError({
        message: err.message || '导入失败',
        errors: err.data && Array.isArray(err.data.errors) ? err.data.errors : null,
      });
    } finally {
      setImporting(false);
    }
  };

  const columns = [
    {
      title: '编号',
      dataIndex: 'recordKey',
      render: (v) => <span className="mono nowrap">{v}</span>,
      width: 110,
    },
    { title: '表单', dataIndex: 'form', render: (v) => <span className="nowrap">{v}</span>, width: 70 },
    {
      title: '原文',
      dataIndex: 'verbatim',
      render: (v, t) => (
        <span>
          {v}
          {t.context && t.context.sae === true ? <> <SoftTag color="red">SAE</SoftTag></> : null}
        </span>
      ),
    },
    { title: '状态', dataIndex: 'status', render: (v) => <TermStatusTag status={v} />, width: 90 },
    {
      title: '预编码建议',
      key: 'suggestion',
      width: 260,
      render: (_, t) => {
        const sug = t.suggestion || {};
        if (sug.status === 'ready') {
          return sug.topName ? (
            <span className="sug-cell">
              <SugStatusTag status="ready" />
              <span>{sug.topName}</span>
              <span className="muted small">
                {sug.topConfidence !== null && sug.topConfidence !== undefined ? pct(sug.topConfidence) : ''}
                {' · '}
                {SOURCE_LABELS[sug.source] || sug.source || ''}
              </span>
            </span>
          ) : (
            <span className="sug-cell"><SugStatusTag status="ready" /><span className="muted">未命中候选</span></span>
          );
        }
        return <SugStatusTag status={sug.status || 'none'} />;
      },
    },
    {
      title: '当前编码',
      key: 'coding',
      width: 200,
      render: (_, t) => (t.coding
        ? <span><span className="mono">{t.coding.code}</span> {t.coding.nameZh || t.coding.name}</span>
        : <span className="muted">-</span>),
    },
    {
      title: '复核阶段',
      dataIndex: 'reviewStage',
      width: 120,
      render: (v) => (v ? (STAGE_LABELS[v] || v) : '-'),
    },
    {
      title: '更新时间',
      dataIndex: 'updatedAt',
      width: 165,
      render: (v) => <span className="muted small nowrap">{fmtDate(v)}</span>,
    },
  ];

  return (
    <div>
      <PageHeader
        title="术语队列"
        subtitle="批量导入、状态跟踪；点击行进入编码工作台"
        extra={(
          <>
            <Button onClick={() => navigate('/workbench')}>进入编码工作台</Button>
            <Button type="primary" onClick={openImport}>导入术语（CSV）</Button>
          </>
        )}
      />

      <form className="card filter-bar" onSubmit={submitFilter}>
        <div className="filter-field">
          <div className="field-label">状态</div>
          <Select
            value={formFilter.status}
            onChange={(v) => setFormFilter((f) => ({ ...f, status: v }))}
            options={STATUS_OPTIONS}
            style={{ width: '100%' }}
          />
        </div>
        <div className="filter-field">
          <div className="field-label">表单</div>
          <Select
            value={formFilter.form}
            onChange={(v) => setFormFilter((f) => ({ ...f, form: v }))}
            options={FORM_OPTIONS}
            style={{ width: '100%' }}
          />
        </div>
        <div className="filter-field grow">
          <div className="field-label">关键词</div>
          <Input
            value={formFilter.q}
            onChange={(e) => setFormFilter((f) => ({ ...f, q: e.target.value }))}
            placeholder="搜索编号 / 原文"
          />
        </div>
        <Button type="primary" htmlType="submit">筛选</Button>
        <Button onClick={resetFilter}>重置</Button>
      </form>

      {error ? <ErrorAlert error={error} /> : null}

      <Card className="oc-card" styles={{ body: { padding: 0 } }}>
        <Table
          rowKey="id"
          size="small"
          loading={loading}
          columns={columns}
          dataSource={terms}
          pagination={{ pageSize: 50, hideOnSinglePage: true, showSizeChanger: false }}
          onRow={(t) => ({
            onClick: () => navigate(`/workbench?term=${t.id}`),
            style: { cursor: 'pointer' },
          })}
          locale={{
            emptyText: (
              <div className="empty">
                <strong>暂无术语</strong>可点击右上角导入 CSV 术语。
              </div>
            ),
          }}
        />
      </Card>

      <Modal
        open={importOpen}
        title="批量导入术语"
        width={760}
        onCancel={() => (importing ? null : setImportOpen(false))}
        footer={[
          <Button key="cancel" onClick={() => setImportOpen(false)} disabled={importing}>取消</Button>,
          <Button key="ok" type="primary" loading={importing} onClick={doImport}>校验并导入</Button>,
        ]}
      >
        <div className="modal-stack">
          <Banner type="info">
            CSV 列顺序：<b>record_key, form, verbatim, context_json（可选）</b>。form 取值：<b>AE / MH / CM / CM_INDICATION</b>。含逗号的 context_json 需使用双引号包裹（JSON 内双引号写成 ""）。导入为全量事务校验，任一行错误则整批不导入。
          </Banner>
          <div>
            <div className="field-label">CSV 内容</div>
            <Input.TextArea
              rows={9}
              className="mono"
              value={csv}
              onChange={(e) => setCsv(e.target.value)}
              placeholder={CSV_EXAMPLE}
            />
          </div>
          {importError ? (
            <div className="form-error">
              <strong>{importError.message}</strong>
              {importError.errors ? (
                <ul className="notice-list" style={{ marginTop: 6 }}>
                  {importError.errors.map((x, i) => (
                    <li key={i}>第 {x.row} 行：{x.message}</li>
                  ))}
                </ul>
              ) : null}
            </div>
          ) : null}
        </div>
      </Modal>
    </div>
  );
}

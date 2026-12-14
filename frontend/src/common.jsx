import { useEffect, useState } from 'react';
import { Alert, Button, Input, Modal, Tag } from 'antd';
import { formatApiError } from './api.js';
import {
  QUERY_STATUS_LABELS,
  STATUS_LABELS,
  STUDY_STATUS_LABELS,
  SUG_STATUS_LABELS,
  SYN_STATUS_LABELS,
} from './constants.js';

const TERM_COLORS = {
  pending: 'default',
  coded: 'blue',
  reviewed: 'green',
  locked: 'purple',
  returned: 'orange',
  queried: 'red',
  on_hold: 'default',
  invalid: 'default',
};

const SUG_COLORS = {
  none: 'default',
  processing: 'blue',
  ready: 'cyan',
  failed: 'red',
  expired: 'default',
};

const STUDY_COLORS = { active: 'blue', locked: 'purple', closed: 'default', archived: 'default' };
const QUERY_COLORS = { open: 'red', answered: 'blue', closed: 'default' };
const SYN_COLORS = { draft: 'orange', active: 'green', disabled: 'default' };

export function SoftTag({ color = 'default', children }) {
  return (
    <Tag color={color} bordered={false} className="oc-tag">
      {children}
    </Tag>
  );
}

export function TermStatusTag({ status }) {
  return <SoftTag color={TERM_COLORS[status] || 'default'}>{STATUS_LABELS[status] || status}</SoftTag>;
}

export function SugStatusTag({ status }) {
  return <SoftTag color={SUG_COLORS[status] || 'default'}>{SUG_STATUS_LABELS[status] || status}</SoftTag>;
}

export function StudyStatusTag({ status }) {
  return <SoftTag color={STUDY_COLORS[status] || 'default'}>{STUDY_STATUS_LABELS[status] || status}</SoftTag>;
}

export function QueryStatusTag({ status }) {
  return <SoftTag color={QUERY_COLORS[status] || 'default'}>{QUERY_STATUS_LABELS[status] || status}</SoftTag>;
}

export function SynStatusTag({ status }) {
  return <SoftTag color={SYN_COLORS[status] || 'default'}>{SYN_STATUS_LABELS[status] || status}</SoftTag>;
}

export function Banner({ type = 'neutral', children }) {
  const cls = type === 'info' ? 'info' : type === 'warn' ? 'warn' : type === 'danger' ? 'danger' : type === 'success' ? 'success' : 'neutral';
  return <div className={`banner ${cls}`}>{children}</div>;
}

export function FormError({ message }) {
  if (!message) return null;
  return <div className="form-error">{message}</div>;
}

export function PageHeader({ title, subtitle, meta, extra }) {
  return (
    <div className="page-head">
      <div>
        <h2>{title}</h2>
        {subtitle ? <div className="muted">{subtitle}</div> : null}
        {meta ? <div className="meta-row">{meta}</div> : null}
      </div>
      {extra ? <div className="page-actions">{extra}</div> : null}
    </div>
  );
}

export function LoadingBlock({ text = '加载中…' }) {
  return (
    <div className="content-loading">
      <span className="oc-spinner small" />
      {text}
    </div>
  );
}

export function ESignModal({ open, title, detail, actionLabel = '确认签署', danger = false, onClose, onConfirm }) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (open) {
      setPassword('');
      setError('');
      setLoading(false);
    }
  }, [open]);

  const submit = async () => {
    if (!password) {
      setError('请输入登录密码');
      return;
    }
    setError('');
    setLoading(true);
    try {
      await onConfirm(password);
      setLoading(false);
      onClose();
    } catch (err) {
      setError(formatApiError(err));
      setLoading(false);
    }
  };

  return (
    <Modal
      open={open}
      title={title}
      onCancel={loading ? undefined : onClose}
      width={560}
      footer={[
        <Button key="cancel" onClick={onClose} disabled={loading}>取消</Button>,
        <Button key="ok" type="primary" danger={danger} loading={loading} onClick={submit}>
          {actionLabel}
        </Button>,
      ]}
    >
      <div className="modal-stack">
        <Banner type="warn">
          <strong>电子签名：</strong>本次操作将绑定您的账号、时间与记录哈希并写入审计追踪，请输入登录密码确认身份（等同手写签名）。
        </Banner>
        {detail}
        <div>
          <div className="field-label">登录密码</div>
          <Input.Password
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            onPressEnter={submit}
            autoComplete="current-password"
            placeholder="请输入当前登录账号密码"
            autoFocus
          />
        </div>
        <FormError message={error} />
      </div>
    </Modal>
  );
}

export function ErrorAlert({ error }) {
  if (!error) return null;
  return <Alert type="error" showIcon message={error} className="mb-12" />;
}

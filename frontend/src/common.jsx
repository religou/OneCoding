import { useEffect, useState } from 'react';
import { Alert, Button, Flex, Form, Input, Modal, Space, Spin, Tag, Typography } from 'antd';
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
  return <Tag color={color}>{children}</Tag>;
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

const ALERT_TYPES = {
  info: 'info',
  warn: 'warning',
  danger: 'error',
  success: 'success',
  neutral: 'info',
};

export function Banner({ type = 'neutral', children }) {
  return (
    <Alert
      type={ALERT_TYPES[type] || 'info'}
      showIcon={type !== 'neutral'}
      message={children}
    />
  );
}

export function FormError({ message }) {
  if (!message) return null;
  return <Alert type="error" showIcon message={message} />;
}

export function PageHeader({ title, subtitle, meta, extra }) {
  return (
    <Flex justify="space-between" align="flex-start" gap={12} wrap="wrap" style={{ marginBottom: 16 }}>
      <Space direction="vertical" size={4}>
        <Typography.Title level={3} style={{ margin: 0 }}>{title}</Typography.Title>
        {subtitle ? <Typography.Text type="secondary">{subtitle}</Typography.Text> : null}
        {meta ? <Space size={[8, 4]} wrap>{meta}</Space> : null}
      </Space>
      {extra ? <Space wrap>{extra}</Space> : null}
    </Flex>
  );
}

export function LoadingBlock({ text = '加载中…' }) {
  return (
    <Flex justify="center" align="center" gap={10} style={{ padding: 30 }}>
      <Spin size="small" />
      <Typography.Text type="secondary">{text}</Typography.Text>
    </Flex>
  );
}

export function ESignModal({ open, title, detail, actionLabel = '确认签署', danger = false, onClose, onConfirm }) {
  const [form] = Form.useForm();
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (open) {
      form.resetFields();
      setError('');
      setLoading(false);
    }
  }, [open, form]);

  const submit = async () => {
    let values;
    try {
      values = await form.validateFields();
    } catch {
      return;
    }
    setError('');
    setLoading(true);
    try {
      await onConfirm(values.password);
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
      <Space direction="vertical" size={12} style={{ width: '100%' }}>
        <Banner type="neutral">
          <Typography.Text strong>电子签名：</Typography.Text>
          本次操作将绑定您的账号、时间与记录哈希并写入审计追踪，请输入登录密码确认身份（等同手写签名）。
        </Banner>
        {detail}
        <Form form={form} layout="vertical" requiredMark={false} onFinish={submit}>
          <Form.Item
            label="登录密码"
            name="password"
            rules={[{ required: true, message: '请输入登录密码' }]}
            style={{ marginBottom: 0 }}
          >
            <Input.Password
              autoComplete="current-password"
              placeholder="请输入当前登录账号密码"
              autoFocus
            />
          </Form.Item>
        </Form>
        <FormError message={error} />
      </Space>
    </Modal>
  );
}

export function ErrorAlert({ error }) {
  if (!error) return null;
  return <Alert type="error" showIcon message={error} style={{ marginBottom: 12 }} />;
}

import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Avatar, Button, Card, Col, Flex, Form, Input, List, Row, Space, Tooltip, Typography, message } from 'antd';
import { CheckCircleFilled, LockOutlined, ReloadOutlined, SafetyCertificateOutlined, UserOutlined } from '@ant-design/icons';
import { api } from '../api.js';
import { useApp } from '../AppContext.js';
import { FormError } from '../common.jsx';

const LOGIN_POINTS = [
  'MedDRA / WHODrug 分级词典与检索',
  '确定性匹配优先 + AI 候选排序（人工确认）',
  '复核 / 电子签名 / 质疑 / 审计追踪全流程',
  '审计日志哈希链与只追加保护',
];

export default function LoginPage() {
  const { login } = useApp();
  const navigate = useNavigate();
  const [form] = Form.useForm();
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [captcha, setCaptcha] = useState({ id: '', image: '' });
  const [captchaLoading, setCaptchaLoading] = useState(false);

  const refreshCaptcha = useCallback(async () => {
    setCaptchaLoading(true);
    try {
      const res = await api('/api/captcha');
      setCaptcha({ id: res.captchaId, image: res.image });
    } catch (err) {
      setCaptcha({ id: '', image: '' });
      message.error(err.message || '验证码加载失败，请点击刷新重试');
    } finally {
      setCaptchaLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshCaptcha();
  }, [refreshCaptcha]);

  const doLogin = async (values) => {
    if (!captcha.id) {
      setError('验证码未加载，请点击图片刷新后重试');
      return;
    }
    setError('');
    setLoading(true);
    try {
      const user = await login(
        values.username.trim(),
        values.password,
        captcha.id,
        values.captchaCode.trim(),
      );
      message.success(`欢迎，${user.displayName}（${user.roleLabel}）`);
      navigate('/dashboard', { replace: true });
    } catch (err) {
      setError(err.message || '登录失败');
      form.setFieldValue('captchaCode', '');
      refreshCaptcha();
    } finally {
      setLoading(false);
    }
  };

  return (
    <Flex
      justify="center"
      align="center"
      style={{
        minHeight: '100vh',
        padding: 24,
        background: 'radial-gradient(circle at 15% 15%, #d6e4ff 0%, rgba(214,228,255,0) 40%), radial-gradient(circle at 85% 85%, #e6f4ff 0%, rgba(230,244,255,0) 45%), linear-gradient(135deg, #f5f7fa 0%, #eef4ff 100%)',
      }}
    >
      <Card
        style={{ width: '100%', maxWidth: 960, boxShadow: '0 12px 32px rgba(22, 119, 255, 0.12)' }}
        styles={{ body: { padding: 0, overflow: 'hidden' } }}
      >
        <Row align="stretch">
          <Col xs={24} md={12} style={{ display: 'flex' }}>
            <Flex
              vertical
              justify="space-between"
              gap={32}
              style={{
                flex: 1,
                padding: '44px 40px',
                color: '#fff',
                background: 'radial-gradient(circle at 85% 8%, rgba(255,255,255,0.28) 0%, rgba(255,255,255,0) 38%), radial-gradient(circle at 8% 92%, rgba(255,255,255,0.18) 0%, rgba(255,255,255,0) 40%), linear-gradient(150deg, #1677ff 0%, #4096ff 100%)',
              }}
            >
              <Flex align="center" gap={12}>
                <Avatar
                  shape="square"
                  size={44}
                  style={{ background: 'rgba(255,255,255,0.2)', color: '#fff', fontWeight: 700, fontSize: 18 }}
                >
                  OC
                </Avatar>
                <Typography.Text style={{ color: '#fff', fontSize: 18, fontWeight: 600 }}>
                  OneCoding
                </Typography.Text>
              </Flex>

              <Space direction="vertical" size={20} style={{ width: '100%' }}>
                <Typography.Title level={2} style={{ color: '#fff', margin: 0, fontSize: 30, lineHeight: 1.35 }}>
                  临床试验独立
                  <br />
                  医学编码系统
                </Typography.Title>
                <Typography.Text style={{ color: 'rgba(255,255,255,0.85)', fontSize: 15 }}>
                  从术语导入、预编码建议到复核签署与审计追踪的一体化工作流
                </Typography.Text>
                <List
                  size="small"
                  split={false}
                  dataSource={LOGIN_POINTS}
                  renderItem={(p) => (
                    <List.Item style={{ padding: '7px 0', border: 'none' }}>
                      <Space align="center" size={10}>
                        <CheckCircleFilled style={{ color: '#fff', fontSize: 16 }} />
                        <Typography.Text style={{ color: 'rgba(255,255,255,0.92)', fontSize: 15 }}>
                          {p}
                        </Typography.Text>
                      </Space>
                    </List.Item>
                  )}
                />
              </Space>

              <Typography.Text style={{ color: 'rgba(255,255,255,0.72)', fontSize: 12 }}>
                R1A · 本地部署 · 审计日志哈希链
              </Typography.Text>
            </Flex>
          </Col>

          <Col xs={24} md={12} style={{ display: 'flex' }}>
            <Flex
              vertical
              justify="center"
              style={{ flex: 1, padding: '40px', background: '#fff' }}
            >
              <Typography.Title level={3} style={{ margin: 0 }}>登录系统</Typography.Title>
              <Typography.Text type="secondary" style={{ marginTop: 4 }}>
                使用分配的账号登录，所有关键操作均记录审计日志。
              </Typography.Text>

              <Form
                form={form}
                layout="vertical"
                onFinish={(v) => doLogin(v)}
                requiredMark={false}
                style={{ marginTop: 20 }}
              >
                <Form.Item label="用户名" name="username" rules={[{ required: true, message: '请输入用户名' }]} style={{ marginBottom: 16 }}>
                  <Input prefix={<UserOutlined />} autoComplete="username" placeholder="如 coder1" size="large" />
                </Form.Item>
                <Form.Item label="密码" name="password" rules={[{ required: true, message: '请输入密码' }]} style={{ marginBottom: 16 }}>
                  <Input.Password prefix={<LockOutlined />} autoComplete="current-password" placeholder="请输入密码" size="large" />
                </Form.Item>
                <Form.Item
                  label="验证码"
                  name="captchaCode"
                  rules={[
                    { required: true, message: '请输入验证码' },
                    { pattern: /^[A-Za-z0-9]{4}$/, message: '请输入 4 位字母或数字验证码' },
                  ]}
                  style={{ marginBottom: 16 }}
                >
                  <Input
                    prefix={<SafetyCertificateOutlined />}
                    autoComplete="off"
                    placeholder="请输入验证码"
                    maxLength={4}
                    size="large"
                    addonAfter={(
                      <Flex align="center" gap={2}>
                        <Tooltip title="点击刷新验证码">
                          <span
                            role="button"
                            tabIndex={0}
                            aria-label="刷新验证码"
                            onClick={refreshCaptcha}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                refreshCaptcha();
                              }
                            }}
                            style={{ display: 'inline-flex', alignItems: 'center', cursor: 'pointer' }}
                          >
                            {captcha.image ? (
                              <img
                                src={captcha.image}
                                alt="图形验证码"
                                draggable={false}
                                style={{ width: 108, height: 32, display: 'block', borderRadius: 4 }}
                              />
                            ) : (
                              <Typography.Text type="secondary" style={{ fontSize: 12, whiteSpace: 'nowrap' }}>
                                {captchaLoading ? '加载中…' : '点击重试'}
                              </Typography.Text>
                            )}
                          </span>
                        </Tooltip>
                        <Button
                          type="text"
                          size="small"
                          icon={<ReloadOutlined />}
                          loading={captchaLoading}
                          onClick={refreshCaptcha}
                          aria-label="刷新验证码"
                        />
                      </Flex>
                    )}
                  />
                </Form.Item>
                <FormError message={error} />
                <Button type="primary" htmlType="submit" block size="large" loading={loading} disabled={!captcha.id}>
                  登录
                </Button>
              </Form>
            </Flex>
          </Col>
        </Row>
      </Card>
    </Flex>
  );
}

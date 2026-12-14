import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Form, Input, message } from 'antd';
import { LockOutlined, UserOutlined } from '@ant-design/icons';
import { useApp } from '../AppContext.js';
import { FormError } from '../common.jsx';

const DEMO_ACCOUNTS = [
  { role: '系统管理员', username: 'admin', password: 'admin123' },
  { role: '研究管理员', username: 'manager', password: 'manager123' },
  { role: '编码员', username: 'coder1', password: 'coder123' },
  { role: '复核员', username: 'reviewer1', password: 'reviewer123' },
  { role: '医学审核员', username: 'medical1', password: 'medical123' },
  { role: '申办方审批人', username: 'sponsor1', password: 'sponsor123' },
  { role: '只读用户', username: 'readonly', password: 'readonly123' },
];

export default function LoginPage() {
  const { login } = useApp();
  const navigate = useNavigate();
  const [form] = Form.useForm();
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const doLogin = async (username, password) => {
    setError('');
    setLoading(true);
    try {
      const user = await login(username, password);
      message.success(`欢迎，${user.displayName}（${user.roleLabel}）`);
      navigate('/dashboard', { replace: true });
    } catch (err) {
      setError(err.message || '登录失败');
    } finally {
      setLoading(false);
    }
  };

  const onDemo = (account) => {
    form.setFieldsValue({ username: account.username, password: account.password });
    doLogin(account.username, account.password);
  };

  return (
    <div className="login-wrap">
      <div className="login-brand">
        <div className="brand-mark big">OC</div>
        <h1>OneCoding</h1>
        <p className="login-sub">临床试验独立医学编码系统 · R1A</p>
        <ul className="login-points">
          <li>MedDRA / WHODrug 分级词典与检索</li>
          <li>确定性匹配优先 + AI 候选排序（人工确认）</li>
          <li>复核 / 电子签名 / 质疑 / 审计追踪全流程</li>
          <li>审计日志哈希链与只追加保护</li>
        </ul>
      </div>
      <div className="login-panel">
        <div className="login-card">
          <h2>登录系统</h2>
          <p className="muted">使用分配的账号登录。所有关键操作均记录审计日志。</p>
          <Form form={form} layout="vertical" onFinish={(v) => doLogin(v.username.trim(), v.password)} requiredMark={false} className="login-form">
            <Form.Item label="用户名" name="username" rules={[{ required: true, message: '请输入用户名' }]}>
              <Input prefix={<UserOutlined />} autoComplete="username" placeholder="如 coder1" size="large" />
            </Form.Item>
            <Form.Item label="密码" name="password" rules={[{ required: true, message: '请输入密码' }]}>
              <Input.Password prefix={<LockOutlined />} autoComplete="current-password" placeholder="请输入密码" size="large" />
            </Form.Item>
            <FormError message={error} />
            <Button type="primary" htmlType="submit" block size="large" loading={loading} className="mt-12">
              登录
            </Button>
          </Form>
          <div className="demo-accounts">
            <div className="demo-title">演示账号（点击快速填充并登录）</div>
            <div className="demo-grid">
              {DEMO_ACCOUNTS.map((a) => (
                <button
                  key={a.username}
                  type="button"
                  className="demo-account"
                  disabled={loading}
                  onClick={() => onDemo(a)}
                >
                  <strong>{a.role}</strong>
                  <span>{a.username} / {a.password}</span>
                </button>
              ))}
            </div>
          </div>
          <p className="demo-note">当前内置词典为演示数据，不代表正式 MedDRA / WHODrug 授权词典内容。</p>
        </div>
      </div>
    </div>
  );
}

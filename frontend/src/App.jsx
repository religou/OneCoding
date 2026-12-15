import { useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Navigate, Outlet, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { Avatar, Button, Card, Dropdown, Empty, Flex, Layout, Menu, Space, Spin, Typography, message, theme } from 'antd';
import {
  DashboardOutlined,
  DatabaseOutlined,
  DownOutlined,
  DownloadOutlined,
  EditOutlined,
  HistoryOutlined,
  LogoutOutlined,
  QuestionCircleOutlined,
  RobotOutlined,
  SearchOutlined,
  SettingOutlined,
  SwapOutlined,
} from '@ant-design/icons';
import { api, setUnauthorizedHandler } from './api.js';
import { AppContext } from './AppContext.js';
import { VIEW_TITLES } from './constants.js';
import LoginPage from './pages/LoginPage.jsx';
import Dashboard from './pages/Dashboard.jsx';
import Workbench from './pages/Workbench.jsx';
import WorkbenchStudies from './pages/WorkbenchStudies.jsx';
import Dictionary from './pages/Dictionary.jsx';
import OfficialDictionaries from './pages/OfficialDictionaries.jsx';
import Queries from './pages/Queries.jsx';
import Synonyms from './pages/Synonyms.jsx';
import Reports from './pages/Reports.jsx';
import Audit from './pages/Audit.jsx';
import StudyConfig from './pages/StudyConfig.jsx';
import AiSettings from './pages/AiSettings.jsx';

const NAV_ITEMS = [
  { key: 'dashboard', label: '工作概览', icon: <DashboardOutlined />, path: '/dashboard' },
  { key: 'workbench', label: '编码工作台', icon: <EditOutlined />, path: '/workbench' },
  { key: 'dictionary', label: '词典检索', icon: <SearchOutlined />, path: '/dictionary' },
  { key: 'dictionaries', label: '官方词典管理', icon: <DatabaseOutlined />, path: '/dictionaries', roles: ['admin'] },
  { key: 'queries', label: '质疑管理', icon: <QuestionCircleOutlined />, path: '/queries' },
  { key: 'synonyms', label: '同义词管理', icon: <SwapOutlined />, path: '/synonyms' },
  { key: 'reports', label: '报表与导出', icon: <DownloadOutlined />, path: '/reports' },
  { key: 'audit', label: '审计追踪', icon: <HistoryOutlined />, path: '/audit' },
  { key: 'study', label: '研究配置与锁库', icon: <SettingOutlined />, path: '/study' },
  { key: 'ai', label: 'AI 设置', icon: <RobotOutlined />, path: '/ai', roles: ['admin'] },
];

function Shell() {
  const ctx = useContext(AppContext);
  const navigate = useNavigate();
  const location = useLocation();
  const { token } = theme.useToken();
  const { user, studyId, logout } = ctx;

  const activeKey = NAV_ITEMS.find((n) => location.pathname.startsWith(n.path))?.key || 'dashboard';
  const visibleNav = NAV_ITEMS.filter((n) => !n.roles || n.roles.includes(user.role));

  const onMenuClick = ({ key }) => {
    const item = NAV_ITEMS.find((n) => n.key === key);
    if (item) navigate(item.path);
  };

  const doLogout = async () => {
    try {
      await logout();
    } catch {
      /* ignore */
    }
    navigate('/dashboard');
  };

  return (
    <Layout style={{ minHeight: '100vh' }}>
      <Layout.Sider
        width={220}
        theme="light"
        breakpoint="lg"
        collapsedWidth={0}
        style={{
          borderInlineEnd: `1px solid ${token.colorBorderSecondary}`,
          height: '100vh',
          position: 'sticky',
          top: 0,
        }}
      >
        <Flex vertical style={{ height: '100%' }}>
          <Flex align="center" gap={10} style={{ padding: '16px 20px' }}>
            <Avatar shape="square" size={36} src="/onecoding-icon.png" alt="OneCoding" style={{ flexShrink: 0 }} />
            <Space direction="vertical" size={0}>
              <Typography.Text strong style={{ fontSize: 16 }}>OneCoding</Typography.Text>
              <Typography.Text type="secondary" style={{ fontSize: 12 }}>医学编码系统</Typography.Text>
            </Space>
          </Flex>
          <Menu
            mode="inline"
            selectedKeys={[activeKey]}
            items={visibleNav.map((n) => ({ key: n.key, icon: n.icon, label: n.label }))}
            onClick={onMenuClick}
            style={{ flex: 1, overflow: 'auto', borderInlineEnd: 0 }}
          />
        </Flex>
      </Layout.Sider>
      <Layout>
        <Layout.Header
          style={{
            background: token.colorBgContainer,
            borderBottom: `1px solid ${token.colorBorderSecondary}`,
            paddingInline: 24,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 16,
            position: 'sticky',
            top: 0,
            zIndex: 10,
          }}
        >
          <Typography.Title level={5} style={{ margin: 0 }}>{VIEW_TITLES[activeKey] || 'OneCoding'}</Typography.Title>
          <Dropdown
            trigger={['click']}
            menu={{
              items: [
                {
                  key: 'profile',
                  disabled: true,
                  style: { cursor: 'default' },
                  label: (
                    <Flex vertical gap={0} style={{ padding: '2px 0' }}>
                      <Typography.Text strong style={{ color: token.colorText }}>{user.displayName}</Typography.Text>
                      <Typography.Text style={{ fontSize: 12, color: token.colorTextSecondary }}>
                        {user.roleLabel}{user.tenantName ? ` · ${user.tenantName}` : ''}
                      </Typography.Text>
                    </Flex>
                  ),
                },
                { type: 'divider' },
                {
                  key: 'logout',
                  icon: <LogoutOutlined />,
                  label: '退出登录',
                  onClick: doLogout,
                },
              ],
            }}
          >
            <Button type="text" style={{ height: 40, paddingInline: 8 }}>
              <Flex align="center" gap={8}>
                <Avatar size={28} style={{ background: token.colorPrimary }}>
                  {user.displayName ? user.displayName.slice(0, 1) : 'U'}
                </Avatar>
                <Space size={4}>
                  <Typography.Text>{user.displayName}</Typography.Text>
                  <DownOutlined style={{ fontSize: 10, color: token.colorTextSecondary }} />
                </Space>
              </Flex>
            </Button>
          </Dropdown>
        </Layout.Header>
        <Layout.Content style={{ padding: 24 }}>
          {studyId ? (
            <Outlet />
          ) : (
            <Card>
              <Empty
                description={(
                  <Space direction="vertical" size={4}>
                    <Typography.Text strong>暂无可用研究</Typography.Text>
                    <Typography.Text type="secondary">请联系管理员分配研究权限。</Typography.Text>
                  </Space>
                )}
              />
            </Card>
          )}
        </Layout.Content>
      </Layout>
    </Layout>
  );
}

export default function App() {
  const [user, setUser] = useState(null);
  const [studies, setStudies] = useState([]);
  const [studyId, setStudyIdState] = useState(null);
  const [booting, setBooting] = useState(true);

  const applySession = useCallback((me, keepStudy = true) => {
    setUser(me.user);
    const list = me.studies || [];
    setStudies(list);
    setStudyIdState((prev) => {
      const stored = Number(localStorage.getItem('oc_study') || 0);
      let next;
      if (keepStudy && prev && list.some((s) => s.id === prev)) next = prev;
      else if (list.some((s) => s.id === stored)) next = stored;
      else next = list[0] ? list[0].id : null;
      if (next) localStorage.setItem('oc_study', String(next));
      return next;
    });
  }, []);

  const setStudyId = useCallback((id) => {
    setStudyIdState(id);
    if (id) localStorage.setItem('oc_study', String(id));
  }, []);

  const logout = useCallback(async () => {
    try {
      await api('/api/logout', { method: 'POST', allow401: true });
    } catch {
      /* ignore */
    }
    setUser(null);
    setStudies([]);
    setStudyIdState(null);
  }, []);

  const refreshMe = useCallback(async () => {
    const me = await api('/api/me');
    applySession(me, true);
    return me;
  }, [applySession]);

  const login = useCallback(async (username, password, captchaId, captchaCode) => {
    await api('/api/login', {
      method: 'POST',
      body: { username, password, captchaId, captchaCode },
      allow401: true,
    });
    const me = await api('/api/me');
    applySession(me, false);
    return me.user;
  }, [applySession]);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setUser(null);
      setStudies([]);
      setStudyIdState(null);
      message.warning('会话已过期，请重新登录');
    });
    (async () => {
      try {
        const me = await api('/api/me', { allow401: true });
        applySession(me, true);
      } catch {
        setUser(null);
      } finally {
        setBooting(false);
      }
    })();
    return () => setUnauthorizedHandler(null);
  }, [applySession]);

  const study = useMemo(() => studies.find((s) => s.id === studyId) || null, [studies, studyId]);

  const ctx = useMemo(() => ({
    user,
    studies,
    studyId,
    study,
    setStudyId,
    setStudies,
    refreshMe,
    login,
    logout,
  }), [user, studies, studyId, study, setStudyId, refreshMe, login, logout]);

  if (booting) {
    return (
      <Flex justify="center" align="center" gap={10} style={{ minHeight: '100vh' }}>
        <Spin />
        <Typography.Text type="secondary">加载中…</Typography.Text>
      </Flex>
    );
  }

  if (!user) {
    return (
      <AppContext.Provider value={ctx}>
        <LoginPage />
      </AppContext.Provider>
    );
  }

  return (
    <AppContext.Provider value={ctx}>
      <Routes>
        <Route element={<Shell />}>
          <Route index element={<Navigate to="/dashboard" replace />} />
          <Route path="dashboard" element={<Dashboard />} />
          <Route path="workbench" element={<WorkbenchStudies />} />
          <Route path="workbench/:studyId" element={<Workbench />} />
          <Route path="terms" element={<Navigate to={studyId ? `/workbench/${studyId}` : '/workbench'} replace />} />
          <Route path="dictionary" element={<Dictionary />} />
          <Route path="dictionaries" element={user.role === 'admin' ? <OfficialDictionaries /> : <Navigate to="/dashboard" replace />} />
          <Route path="queries" element={<Queries />} />
          <Route path="synonyms" element={<Synonyms />} />
          <Route path="reports" element={<Reports />} />
          <Route path="audit" element={<Audit />} />
          <Route path="study" element={<StudyConfig />} />
          <Route path="ai" element={user.role === 'admin' ? <AiSettings /> : <Navigate to="/dashboard" replace />} />
          <Route path="*" element={<Navigate to="/dashboard" replace />} />
        </Route>
      </Routes>
    </AppContext.Provider>
  );
}

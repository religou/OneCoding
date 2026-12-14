import { useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Navigate, Outlet, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { Button, Empty, Layout, Menu, Select, message } from 'antd';
import {
  DashboardOutlined,
  DownloadOutlined,
  EditOutlined,
  HistoryOutlined,
  LogoutOutlined,
  QuestionCircleOutlined,
  RobotOutlined,
  SearchOutlined,
  SettingOutlined,
  SwapOutlined,
  UnorderedListOutlined,
} from '@ant-design/icons';
import { api, setUnauthorizedHandler } from './api.js';
import { AppContext } from './AppContext.js';
import { VIEW_TITLES } from './constants.js';
import LoginPage from './pages/LoginPage.jsx';
import Dashboard from './pages/Dashboard.jsx';
import Workbench from './pages/Workbench.jsx';
import Terms from './pages/Terms.jsx';
import Dictionary from './pages/Dictionary.jsx';
import Queries from './pages/Queries.jsx';
import Synonyms from './pages/Synonyms.jsx';
import Reports from './pages/Reports.jsx';
import Audit from './pages/Audit.jsx';
import StudyConfig from './pages/StudyConfig.jsx';
import AiSettings from './pages/AiSettings.jsx';

const NAV_ITEMS = [
  { key: 'dashboard', label: '工作概览', icon: <DashboardOutlined />, path: '/dashboard' },
  { key: 'workbench', label: '编码工作台', icon: <EditOutlined />, path: '/workbench' },
  { key: 'terms', label: '术语队列', icon: <UnorderedListOutlined />, path: '/terms' },
  { key: 'dictionary', label: '词典检索', icon: <SearchOutlined />, path: '/dictionary' },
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
  const { user, studies, studyId, setStudyId, logout, study } = ctx;

  const activeKey = NAV_ITEMS.find((n) => location.pathname.startsWith(n.path))?.key || 'dashboard';
  const visibleNav = NAV_ITEMS.filter((n) => !n.roles || n.roles.includes(user.role));
  const isDemo = study && ((study.meddra && study.meddra.isDemo) || (study.whodrug && study.whodrug.isDemo));

  const onMenuClick = ({ key }) => {
    const item = NAV_ITEMS.find((n) => n.key === key);
    if (item) navigate(item.path);
  };

  const onStudyChange = (id) => {
    setStudyId(id);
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
    <Layout className="app-layout">
      <Layout.Sider width={226} className="app-sider">
        <div className="brand">
          <div className="brand-mark">OC</div>
          <div>
            <div className="brand-name">OneCoding</div>
            <div className="brand-sub">医学编码系统</div>
          </div>
        </div>
        <Menu
          mode="inline"
          theme="dark"
          className="side-nav"
          selectedKeys={[activeKey]}
          items={visibleNav.map((n) => ({ key: n.key, icon: n.icon, label: n.label }))}
          onClick={onMenuClick}
        />
        <div className="sidebar-footer">
          <div className="user-box">
            <strong>{user.displayName}</strong>
            <span>{user.roleLabel} · {user.tenantName || ''}</span>
          </div>
          <Button ghost className="logout-btn" icon={<LogoutOutlined />} onClick={doLogout} block>
            退出登录
          </Button>
        </div>
      </Layout.Sider>
      <Layout className="app-main">
        <Layout.Header className="topbar">
          <div className="topbar-left">
            <h1>{VIEW_TITLES[activeKey] || 'OneCoding'}</h1>
            {study ? <span className="study-tag">{study.code}</span> : null}
          </div>
          <div className="topbar-right">
            <span className="switcher-label">当前研究</span>
            <Select
              className="study-switcher"
              value={studyId || undefined}
              placeholder="选择研究"
              disabled={studies.length === 0}
              onChange={onStudyChange}
              options={studies.map((s) => ({
                value: s.id,
                label: `${s.code} · ${s.name}${s.status === 'locked' ? ' [已锁库]' : ''}`,
              }))}
              popupMatchSelectWidth={false}
              style={{ minWidth: 280 }}
            />
          </div>
        </Layout.Header>
        {isDemo ? (
          <div className="demo-banner">
            <strong>演示词典数据：</strong>系统当前使用内置演示 MedDRA / WHO Drug 数据用于流程验证，不可用于真实临床试验编码；正式使用前须导入已授权词典并通过验证。
          </div>
        ) : null}
        <Layout.Content className="content">
          {studyId ? (
            <Outlet />
          ) : (
            <div className="card">
              <Empty description={<span><strong>暂无可用研究</strong><br />请联系管理员分配研究权限。</span>} />
            </div>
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

  const login = useCallback(async (username, password) => {
    await api('/api/login', { method: 'POST', body: { username, password }, allow401: true });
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
      <div className="boot-loading">
        <span className="oc-spinner" />
        <span>加载中…</span>
      </div>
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
          <Route path="workbench" element={<Workbench />} />
          <Route path="terms" element={<Terms />} />
          <Route path="dictionary" element={<Dictionary />} />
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

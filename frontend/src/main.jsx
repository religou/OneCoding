import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { ConfigProvider, App as AntdApp } from 'antd';
import zhCN from 'antd/locale/zh_CN';
import App from './App.jsx';
import './styles.css';

const theme = {
  token: {
    colorPrimary: '#0e7c86',
    colorInfo: '#0e7c86',
    colorSuccess: '#15803d',
    colorWarning: '#b45309',
    colorError: '#b91c1c',
    colorText: '#172433',
    colorTextSecondary: '#64748b',
    colorBorder: '#cbd5e1',
    colorBorderSecondary: '#e2e8f0',
    colorBgLayout: '#f2f5f8',
    borderRadius: 8,
    fontFamily: '"Segoe UI", "PingFang SC", "Microsoft YaHei", "Noto Sans SC", system-ui, sans-serif',
    fontSize: 14,
  },
  components: {
    Layout: {
      headerBg: '#ffffff',
      siderBg: '#0b2434',
      bodyBg: '#f2f5f8',
    },
    Menu: {
      darkItemBg: 'transparent',
      darkSubMenuItemBg: 'transparent',
      darkItemSelectedBg: 'rgba(43, 179, 191, 0.18)',
      darkItemSelectedColor: '#ffffff',
      darkItemColor: '#b9d2de',
      darkItemHoverBg: 'rgba(255, 255, 255, 0.07)',
      darkItemHoverColor: '#ffffff',
      itemBorderRadius: 8,
      itemHeight: 38,
      itemMarginInline: 6,
      iconSize: 15,
    },
    Card: {
      headerFontSize: 15,
      paddingLG: 16,
    },
    Table: {
      headerBg: '#f8fafc',
      headerColor: '#64748b',
      headerSplitColor: 'transparent',
      cellPaddingBlock: 9,
      cellPaddingInline: 10,
    },
    Modal: {
      titleFontSize: 16,
    },
  },
};

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <ConfigProvider locale={zhCN} theme={theme}>
      <AntdApp>
        <BrowserRouter>
          <App />
        </BrowserRouter>
      </AntdApp>
    </ConfigProvider>
  </React.StrictMode>,
);

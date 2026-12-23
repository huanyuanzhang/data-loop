import { App as AntApp, ConfigProvider } from 'antd'
import zhCN from 'antd/locale/zh_CN'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { AppLayout } from './components/AppLayout'
import { getPopupMountNode, resolveBasename } from './runtime'
import { ComparePage } from './pages/ComparePage'
import { HistoryPage } from './pages/HistoryPage'
import { SearchPage } from './pages/SearchPage'
import { DatasourcesPage } from './pages/config/DatasourcesPage'
import { IndexesPage } from './pages/config/IndexesPage'
import { ModelsPage } from './pages/config/ModelsPage'
import { StoragesPage } from './pages/config/StoragesPage'
import { StrategiesPage } from './pages/config/StrategiesPage'

export function App() {
  return (
    <ConfigProvider
      locale={zhCN}
      getPopupContainer={getPopupMountNode}
      theme={{
        token: {
          colorPrimary: '#165DFF',
          colorInfo: '#165DFF',
          colorSuccess: '#00B42A',
          colorError: '#F53F3F',
          colorWarning: '#ff7d00',
          borderRadius: 12,
          colorBgLayout: '#f5f7fa',
          colorText: '#1d2129',
          colorTextSecondary: '#4e5969',
          fontFamily:
            '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, "PingFang SC", "Microsoft YaHei", sans-serif',
        },
        components: {
          Table: { headerBg: '#f7f8fa', headerColor: '#4e5969' },
          Card: { headerBg: '#ffffff' },
        },
      }}
    >
      <AntApp>
        <BrowserRouter basename={resolveBasename()}>
          <Routes>
            <Route element={<AppLayout />}>
              <Route path="/" element={<Navigate to="/search" replace />} />
              <Route path="/search" element={<SearchPage />} />
              <Route path="/compare" element={<ComparePage />} />
              <Route path="/history" element={<HistoryPage />} />
              <Route path="/config/datasources" element={<DatasourcesPage />} />
              <Route path="/config/models" element={<ModelsPage />} />
              <Route path="/config/indexes" element={<IndexesPage />} />
              <Route path="/config/strategies" element={<StrategiesPage />} />
              <Route path="/config/storages" element={<StoragesPage />} />
              <Route path="*" element={<Navigate to="/search" replace />} />
            </Route>
          </Routes>
        </BrowserRouter>
      </AntApp>
    </ConfigProvider>
  )
}

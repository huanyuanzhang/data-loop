import {
  ApiOutlined,
  CloudServerOutlined,
  DatabaseOutlined,
  ExperimentOutlined,
  HistoryOutlined,
  SearchOutlined,
  SlidersOutlined,
  SwapOutlined,
  TableOutlined,
} from '@ant-design/icons'
import { Menu } from 'antd'
import { Outlet, useLocation, useNavigate } from 'react-router-dom'
import { isEmbedded } from '../runtime'
import { BrandLogo } from './BrandLogo'

const MENU_ITEMS = [
  { key: '/search', icon: <SearchOutlined />, label: '多模态检索' },
  { key: '/compare', icon: <SwapOutlined />, label: '模型 / 策略 A/B 对比' },
  { key: '/history', icon: <HistoryOutlined />, label: '检索历史' },
  {
    key: 'config-group',
    icon: <SlidersOutlined />,
    label: '挖掘基建配置',
    children: [
      { key: '/config/datasources', icon: <DatabaseOutlined />, label: '向量数据源' },
      { key: '/config/models', icon: <ApiOutlined />, label: '模型配置' },
      { key: '/config/indexes', icon: <TableOutlined />, label: '检索索引绑定' },
      { key: '/config/strategies', icon: <ExperimentOutlined />, label: '检索与融合策略' },
      { key: '/config/storages', icon: <CloudServerOutlined />, label: '对象存储' },
    ],
  },
]

export function AppLayout() {
  const location = useLocation()
  const navigate = useNavigate()
  // 嵌入门户（wujie）时宿主已有侧栏，子应用隐藏自带侧栏避免双菜单
  const embedded = isEmbedded()

  return (
    <div className={embedded ? 'app-shell app-shell-embedded' : 'app-shell'}>
      {!embedded && (
        <aside className="app-sidebar">
          <div className="sidebar-brand">
            <BrandLogo />
          </div>
          <Menu
            mode="inline"
            selectedKeys={[location.pathname]}
            defaultOpenKeys={['config-group']}
            items={MENU_ITEMS}
            onClick={({ key }) => {
              if (key.startsWith('/')) navigate(key)
            }}
          />
        </aside>
      )}
      <main className="app-main">
        <div className="app-content">
          <Outlet />
        </div>
      </main>
    </div>
  )
}

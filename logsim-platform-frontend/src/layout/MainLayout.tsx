import {
  AuditOutlined,
  ApiOutlined,
  AppstoreOutlined,
  BarChartOutlined,
  BarsOutlined,
  CarOutlined,
  CloudServerOutlined,
  DashboardOutlined,
  DatabaseOutlined,
  ExperimentOutlined,
  EyeOutlined,
  FileTextOutlined,
  FolderOpenOutlined,
  LineChartOutlined,
  PieChartOutlined,
  RadarChartOutlined,
  SettingOutlined,
  ThunderboltOutlined,
  ProfileOutlined,
  TagsOutlined,
} from '@ant-design/icons';
import { Menu } from 'antd';
import type { MenuProps } from 'antd';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import BrandLogo from '../components/BrandLogo';
import {
  ONNX_REPLAY_MENU_KEY,
  ONNX_REPLAY_PATH,
  ONNX_REPLAY_TASKS_MENU_KEY,
  SIM_MENU_PATH,
  SIM_SIDEBAR_TYPES,
  TASK_TYPE_META,
  buildSimProjectsPath,
  getMenuOpenKeys,
  getMenuSelectedKey,
} from '../constants/simulation';
import type { SimTaskType } from '../types';

const SIM_MENU_ICONS: Record<SimTaskType, ReactNode> = {
  perception: <EyeOutlined />,
  control: <CarOutlined />,
  prediction: <RadarChartOutlined />,
  e2e: <ExperimentOutlined />,
  onnx: <ThunderboltOutlined />,
};

function buildMenuItems(onOpenSimDefaultList: () => void): MenuProps['items'] {
  return [
    {
      key: '/dashboard',
      icon: <DashboardOutlined />,
      label: '平台概览',
    },
    {
      key: 'data',
      label: '数据资产',
      icon: <DatabaseOutlined />,
      children: [
        { key: '/scenario/library', icon: <AppstoreOutlined />, label: '场景库' },
        { key: '/data/logs', icon: <FileTextOutlined />, label: '数据管理' },
        { key: '/data/storage', icon: <CloudServerOutlined />, label: '存储服务' },
      ],
    },
    {
      key: SIM_MENU_PATH,
      icon: <ExperimentOutlined />,
      label: '仿真任务',
      onTitleClick: onOpenSimDefaultList,
      children: SIM_SIDEBAR_TYPES.map((taskType) => ({
        key: buildSimProjectsPath(taskType),
        icon: SIM_MENU_ICONS[taskType],
        label: TASK_TYPE_META[taskType].sidebarLabel,
      })),
    },
    {
      key: ONNX_REPLAY_MENU_KEY,
      icon: <ThunderboltOutlined />,
      label: '模型回灌与评测',
      children: [
        { key: ONNX_REPLAY_PATH, icon: <DashboardOutlined />, label: '概览' },
        { key: `${ONNX_REPLAY_PATH}/models`, icon: <AppstoreOutlined />, label: '模型管理' },
        { key: `${ONNX_REPLAY_PATH}/configs`, icon: <ProfileOutlined />, label: 'YAML 配置库' },
        { key: `${ONNX_REPLAY_PATH}/sets`, icon: <FolderOpenOutlined />, label: '场景集' },
        {
          key: ONNX_REPLAY_TASKS_MENU_KEY,
          className: 'onnx-replay-tasks-menu',
          icon: <BarsOutlined />,
          label: '回灌任务',
          children: [
            { key: `${ONNX_REPLAY_PATH}/tasks?category=single`, label: '单回灌任务' },
            { key: `${ONNX_REPLAY_PATH}/tasks?category=evaluation`, label: '评测回灌任务' },
          ],
        },
      ],
    },
    {
      key: 'result',
      label: '结果分析',
      icon: <BarChartOutlined />,
      children: [
        { key: '/eval/reports', icon: <PieChartOutlined />, label: '评测报告' },
      ],
    },
    {
      key: 'platform',
      label: '平台配置',
      icon: <SettingOutlined />,
      children: [
        { key: '/platform/evaluations', icon: <AuditOutlined />, label: '评测项管理' },
        { key: '/platform/eval-servers', icon: <CloudServerOutlined />, label: '评测服务器' },
        { key: '/platform/record-types', icon: <FileTextOutlined />, label: '录制类型' },
        { key: '/platform/dicts', icon: <TagsOutlined />, label: '字典管理' },
        { key: '/algo/versions', icon: <ApiOutlined />, label: '算法接入' },
        {
          key: 'runtime-boards',
          icon: <CloudServerOutlined />,
          label: '域控板卡',
          children: [
            { key: '/runtime/boards', label: '板卡列表' },
            { key: '/runtime/scheduler', label: '调度视图' },
          ],
        },
        { key: '/reports/bi', icon: <LineChartOutlined />, label: '监控大盘' },
      ],
    },
  ];
}

export default function MainLayout() {
  const navigate = useNavigate();
  const location = useLocation();
  const runtime = globalThis as typeof globalThis & {
    __POWERED_BY_WUJIE__?: boolean;
    $wujie?: { props?: { embedded?: boolean } };
  };
  const embedded = Boolean(runtime.__POWERED_BY_WUJIE__ || runtime.$wujie?.props?.embedded);
  const [openKeys, setOpenKeys] = useState<string[]>(() => getMenuOpenKeys(location.pathname));

  const selectedKey = useMemo(
    () => getMenuSelectedKey(location.pathname, location.search),
    [location.pathname, location.search],
  );

  const menuItems = useMemo(
    () => buildMenuItems(() => navigate(SIM_MENU_PATH)),
    [navigate],
  );

  useEffect(() => {
    const keys = getMenuOpenKeys(location.pathname);
    setOpenKeys((prev) => Array.from(new Set([...prev, ...keys])));
  }, [location.pathname]);

  useEffect(() => {
    document.body.classList.toggle('embedded-app', embedded);
    return () => {
      document.body.classList.remove('embedded-app');
    };
  }, [embedded]);

  return (
    <div className={embedded ? 'app-shell app-shell-embedded' : 'app-shell'}>
      {!embedded && (
        <aside className="app-sidebar">
          <div className="sidebar-brand">
            <BrandLogo />
          </div>
          <Menu
            mode="inline"
            selectedKeys={[selectedKey]}
            openKeys={openKeys}
            items={menuItems}
            onOpenChange={setOpenKeys}
            onClick={({ key }) => {
              if (key.startsWith('/')) {
                navigate(key);
              }
            }}
          />
        </aside>
      )}
      <main className={embedded ? 'app-content app-content-embedded' : 'app-content'}>
        <Outlet />
      </main>
    </div>
  );
}

import {
  CarOutlined,
  ExperimentOutlined,
  EyeOutlined,
  NodeIndexOutlined,
  RadarChartOutlined,
  SettingOutlined,
} from '@ant-design/icons';
import { Button, Popover, Space, Tabs } from 'antd';
import type { ReactNode } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  SIM_ALL_TAB_KEY,
  SIM_MENU_PATH,
  TASK_TYPE_META,
  buildSimProjectsPath,
  parseRouteTaskType,
} from '../../constants/simulation';
import { useTaskTypeTabOrder } from '../../hooks/useTaskTypeTabOrder';
import type { SimTaskType } from '../../types';

const TASK_TYPE_ICONS: Record<SimTaskType, ReactNode> = {
  perception: <EyeOutlined />,
  control: <CarOutlined />,
  prediction: <RadarChartOutlined />,
  e2e: <NodeIndexOutlined />,
  onnx: <ExperimentOutlined />,
};

interface TaskTypeTabsProps {
  /** 当前激活的任务类型；空则选中「全部」默认列表 */
  activeTaskType?: SimTaskType | null;
  /** 切换 tab 时的导航：projects=项目列表页，stay=仅更新 query（项目列表） */
  mode?: 'projects' | 'stay';
  extra?: ReactNode;
}

export default function TaskTypeTabs({
  activeTaskType,
  mode = 'projects',
  extra,
}: TaskTypeTabsProps) {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { order, move, reset } = useTaskTypeTabOrder();

  const onChange = (key: string) => {
    if (key === SIM_ALL_TAB_KEY) {
      if (mode === 'stay') {
        const next = new URLSearchParams(searchParams);
        next.delete('taskType');
        setSearchParams(next, { replace: true });
        return;
      }
      navigate(SIM_MENU_PATH);
      return;
    }
    const taskType = parseRouteTaskType(key);
    if (mode === 'stay') {
      const next = new URLSearchParams(searchParams);
      next.set('taskType', taskType);
      setSearchParams(next, { replace: true });
      return;
    }
    navigate(buildSimProjectsPath(taskType));
  };

  const settingsContent = (
    <div className="task-type-tab-settings">
      <div className="task-type-tab-settings-title">Tab 显示顺序（靠前优先）</div>
      {order.map((taskType, index) => (
        <div key={taskType} className="task-type-tab-settings-row">
          <span>{TASK_TYPE_META[taskType].sidebarLabel}</span>
          <Space size={4}>
            <Button size="small" disabled={index === 0} onClick={() => move(taskType, 'up')}>
              上移
            </Button>
            <Button
              size="small"
              disabled={index === order.length - 1}
              onClick={() => move(taskType, 'down')}
            >
              下移
            </Button>
          </Space>
        </div>
      ))}
      <Button size="small" type="link" onClick={reset} style={{ padding: 0, marginTop: 8 }}>
        恢复默认顺序
      </Button>
    </div>
  );

  return (
    <div className="task-type-tabs-bar">
      <Tabs
        className="task-type-tabs"
        activeKey={activeTaskType ?? SIM_ALL_TAB_KEY}
        onChange={onChange}
        onTabClick={(key) => {
          if (mode === 'projects' && key === (activeTaskType ?? SIM_ALL_TAB_KEY)) {
            onChange(key);
          }
        }}
        items={[
          { key: SIM_ALL_TAB_KEY, label: '全部' },
          ...order.map((taskType) => ({
            key: taskType,
            label: (
              <span className="task-type-tab-label">
                {TASK_TYPE_ICONS[taskType]}
                {TASK_TYPE_META[taskType].sidebarLabel}
              </span>
            ),
          })),
        ]}
        tabBarExtraContent={
          <Space size={8}>
            {extra}
            <Popover content={settingsContent} title="Tab 优先级" trigger="click" placement="bottomRight">
              <Button type="text" icon={<SettingOutlined />} aria-label="设置 Tab 顺序" />
            </Popover>
          </Space>
        }
      />
    </div>
  );
}

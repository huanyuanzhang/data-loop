import { Tabs } from 'antd';
import { useNavigate } from 'react-router-dom';

type BoardRuntimeTab = 'boards' | 'scheduler';

interface Props {
  active: BoardRuntimeTab;
}

export default function BoardRuntimeTabs({ active }: Props) {
  const navigate = useNavigate();

  return (
    <Tabs
      activeKey={active}
      onChange={(key) => {
        if (key === 'scheduler') {
          navigate('/runtime/scheduler');
          return;
        }
        navigate('/runtime/boards');
      }}
      items={[
        { key: 'boards', label: '板卡列表' },
        { key: 'scheduler', label: '调度' },
      ]}
      style={{ marginBottom: 4 }}
    />
  );
}

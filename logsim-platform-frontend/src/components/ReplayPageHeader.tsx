import { ThunderboltOutlined } from '@ant-design/icons';
import type { ReactNode } from 'react';

interface ReplayPageHeaderProps {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  eyebrow?: string;
  titleExtra?: ReactNode;
}

export default function ReplayPageHeader({
  title,
  description,
  actions,
  eyebrow = 'Replay Workspace',
  titleExtra,
}: ReplayPageHeaderProps) {
  return (
    <div className="onnx-replay-page-header">
      <div className="onnx-replay-page-header__content">
        <div className="onnx-workbench-kicker">
          <ThunderboltOutlined />
          {eyebrow}
        </div>
        <div className="onnx-replay-page-header__title-row">
          <h1 className="onnx-workbench-title">{title}</h1>
          {titleExtra}
        </div>
        {description && <div className="onnx-workbench-desc">{description}</div>}
      </div>
      {actions && <div className="onnx-replay-page-header__actions">{actions}</div>}
    </div>
  );
}

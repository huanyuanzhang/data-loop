import { LoadingOutlined } from '@ant-design/icons';
import type { OnnxTone } from '../utils/onnxReplayDisplay';

interface Props {
  text: string;
  tone: OnnxTone;
  pulse?: boolean;
  className?: string;
}

export default function OnnxStatusBadge({ text, tone, pulse, className }: Props) {
  const classes = [
    'onnx-status-badge',
    `onnx-status-badge--${tone}`,
    pulse ? 'onnx-status-badge--pulse' : '',
    className ?? '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <span className={classes}>
      {pulse ? (
        <LoadingOutlined className="onnx-status-badge__spin" spin />
      ) : (
        <span className="onnx-status-badge__dot" />
      )}
      <span className="onnx-status-badge__text">{text}</span>
    </span>
  );
}

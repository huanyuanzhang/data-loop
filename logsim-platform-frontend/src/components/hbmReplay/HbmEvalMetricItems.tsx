import { buildEvalSummaryMetrics, type NnEvalReport } from '../../utils/nnEvalReport';

interface HbmEvalMetricItemsProps {
  report: NnEvalReport;
  size?: 'default' | 'compact';
}

export default function HbmEvalMetricItems({ report, size = 'default' }: HbmEvalMetricItemsProps) {
  const items = buildEvalSummaryMetrics(report);
  return (
    <div className={`hbm-eval-metrics hbm-eval-metrics--${size}`}>
      {items.map((item) => (
        <div key={item.key} className="hbm-eval-metric">
          <div className="hbm-eval-metric__label">{item.label}</div>
          <div className="hbm-eval-metric__value">{item.value}</div>
        </div>
      ))}
    </div>
  );
}

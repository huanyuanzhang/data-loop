import { DownOutlined, UpOutlined } from '@ant-design/icons';
import { Alert, Button, Card, Empty, Spin, Table, Typography } from 'antd';
import { useMemo, useState } from 'react';
import type { ReplayCase } from '../../types/onnxReplay';
import type { EvalReportEntry } from '../../hooks/useHbmEvalReports';
import {
  aggregateNnEvalReports,
  formatEvalCount,
  formatEvalRatio,
  type NnEvalClassRow,
  type NnEvalReport,
} from '../../utils/nnEvalReport';
import HbmEvalMetricItems from './HbmEvalMetricItems';

const { Text } = Typography;

interface TaskEvalSummaryCardProps {
  cases: ReplayCase[];
  evalReports: Record<string, EvalReportEntry>;
}

export default function TaskEvalSummaryCard({ cases, evalReports }: TaskEvalSummaryCardProps) {
  const [expanded, setExpanded] = useState(false);
  const succeeded = cases.filter((item) => item.evalStatus === 'SUCCEEDED');
  const readyReports = useMemo(() => {
    const reports: NnEvalReport[] = [];
    for (const item of succeeded) {
      const entry = evalReports[item.id];
      if (entry?.status === 'ready') {
        reports.push(entry.report);
      }
    }
    return reports;
  }, [evalReports, succeeded]);
  const loadingCount = succeeded.filter((item) => evalReports[item.id]?.status === 'loading').length;
  const errorCount = succeeded.filter((item) => evalReports[item.id]?.status === 'error').length;
  const aggregated = useMemo(() => aggregateNnEvalReports(readyReports), [readyReports]);
  const classRows = aggregated?.classes ?? [];
  const micro = aggregated?.micro;
  const macro = aggregated?.macro_over_gt_classes;

  return (
    <Card
      className="onnx-replay-section-card task-eval-summary-card"
      title="任务评测汇总"
      extra={
        <span className="task-eval-summary-card__extra">
          <Text type="secondary">
            已出报告 {readyReports.length} / {succeeded.length} case
            {cases.length > succeeded.length ? ` · 全部 ${cases.length}` : ''}
          </Text>
          {aggregated ? (
            <Button
              type="link"
              size="small"
              icon={expanded ? <UpOutlined /> : <DownOutlined />}
              onClick={() => setExpanded((current) => !current)}
            >
              {expanded ? '收起明细' : '展开明细'}
            </Button>
          ) : null}
        </span>
      }
    >
      {succeeded.length === 0 ? (
        <Empty description="还没有成功的评测报告，单 case 出结果后会汇总到这里" />
      ) : loadingCount > 0 && !aggregated ? (
        <div style={{ display: 'flex', justifyContent: 'center', padding: 16 }}>
          <Spin />
        </div>
      ) : !aggregated ? (
        <Alert
          type="warning"
          showIcon
          message={errorCount > 0 ? '评测报告加载失败，暂无法汇总' : '评测报告加载中'}
        />
      ) : (
        <>
          <div className="task-eval-summary-hero">
            <div className="task-eval-summary-hero__f1">
              <div className="task-eval-summary-hero__label">F1</div>
              <div className="task-eval-summary-hero__value">{formatEvalRatio(micro?.f1)}</div>
            </div>
            <div className="task-eval-summary-hero__chips">
              <span>
                <em>P</em>
                {formatEvalRatio(micro?.precision)}
              </span>
              <span>
                <em>R</em>
                {formatEvalRatio(micro?.recall)}
              </span>
              <span>
                <em>mAP</em>
                {formatEvalRatio(macro?.map)}
              </span>
              <span>
                <em>配对</em>
                {aggregated.matched_file_count ?? '-'} / {aggregated.gt_file_count ?? '-'}
              </span>
            </div>
            <Text type="secondary" className="task-eval-summary-hero__meta">
              {aggregated.task?.toUpperCase() || 'LOD'}
              {aggregated.score_threshold != null ? ` · th ${aggregated.score_threshold}` : ''}
            </Text>
          </div>
          {expanded ? (
            <>
              <div style={{ marginTop: 12 }}>
                <HbmEvalMetricItems report={aggregated} />
              </div>
              {classRows.length > 0 ? (
                <Table<NnEvalClassRow>
                  style={{ marginTop: 16 }}
                  rowKey={(row) => row.class}
                  size="small"
                  dataSource={classRows}
                  pagination={
                    classRows.length > 20
                      ? { pageSize: 20, showSizeChanger: true, pageSizeOptions: [10, 20, 50, 100] }
                      : false
                  }
                  columns={[
                    { title: '类别', dataIndex: 'class', width: 140 },
                    { title: 'GT', dataIndex: 'gt', width: 80, render: formatEvalCount },
                    { title: 'Det', dataIndex: 'det', width: 80, render: formatEvalCount },
                    { title: 'TP', dataIndex: 'tp', width: 80, render: formatEvalCount },
                    { title: 'FP', dataIndex: 'fp', width: 80, render: formatEvalCount },
                    { title: 'FN', dataIndex: 'fn', width: 80, render: formatEvalCount },
                    { title: 'Precision', dataIndex: 'precision', render: formatEvalRatio },
                    { title: 'Recall', dataIndex: 'recall', render: formatEvalRatio },
                    { title: 'F1', dataIndex: 'f1', render: formatEvalRatio },
                  ]}
                />
              ) : null}
            </>
          ) : null}
        </>
      )}
    </Card>
  );
}

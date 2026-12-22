import { DownloadOutlined } from '@ant-design/icons';
import { Alert, Button, Empty, Space, Spin, Table, Typography } from 'antd';
import { useEffect, useMemo, useState } from 'react';
import { fetchHbmCompareArtifacts } from '../../api/hbmReplay';
import { buildArtifactDownloadUrl, isBosArtifactUri } from '../../api/onnxReplay';
import type { ReplayCase } from '../../types/onnxReplay';
import {
  fetchNnEvalReport,
  findNnEvalJsonUri,
  findNnEvalTxtUri,
  formatEvalCount,
  formatEvalRatio,
  type NnEvalClassRow,
  type NnEvalReport,
} from '../../utils/nnEvalReport';
import HbmEvalMetricItems from './HbmEvalMetricItems';

const { Text } = Typography;

interface HbmEvalReportPanelProps {
  replayCase?: ReplayCase;
}

export default function HbmEvalReportPanel({ replayCase }: HbmEvalReportPanelProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<NnEvalReport>();
  const [jsonUri, setJsonUri] = useState<string>();
  const [txtUri, setTxtUri] = useState<string>();

  useEffect(() => {
    if (!replayCase || replayCase.evalStatus !== 'SUCCEEDED') {
      setReport(undefined);
      setJsonUri(undefined);
      setTxtUri(undefined);
      setError(null);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    void fetchHbmCompareArtifacts(replayCase.id)
      .then(async (view) => {
        const nextJson = findNnEvalJsonUri(view);
        const nextTxt = findNnEvalTxtUri(view);
        if (!nextJson) {
          throw new Error('评测已成功，但未找到 nn_eval.json');
        }
        const nextReport = await fetchNnEvalReport(nextJson);
        if (cancelled) return;
        setJsonUri(nextJson);
        setTxtUri(nextTxt ?? undefined);
        setReport(nextReport);
      })
      .catch((requestError: unknown) => {
        if (!cancelled) {
          setReport(undefined);
          setError(requestError instanceof Error ? requestError.message : '加载评测报告失败');
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [replayCase]);

  const classRows = useMemo(() => report?.classes ?? [], [report]);

  if (!replayCase) {
    return <Empty description="请选择一条 case" />;
  }
  if (replayCase.evalStatus !== 'SUCCEEDED') {
    return (
      <Empty
        description={
          replayCase.evalStatus === 'FAILED'
            ? '评测失败，暂无报告'
            : replayCase.evalStatus === 'SUBMITTED' || replayCase.evalStatus === 'RUNNING'
              ? '评测进行中，完成后会显示报告'
              : '评测尚未完成'
        }
      />
    );
  }
  if (loading) {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', padding: 40 }}>
        <Spin />
      </div>
    );
  }
  if (error) {
    return <Alert type="error" showIcon message={error} />;
  }
  if (!report) {
    return <Empty description="暂无评测报告" />;
  }

  return (
    <Space direction="vertical" size={16} style={{ width: '100%' }}>
      <div className="hbm-eval-report__toolbar">
        <Space direction="vertical" size={2}>
          <Text type="secondary">
            {report.task?.toUpperCase() || 'LOD'} · score_threshold {report.score_threshold ?? 0}
            {report.matched_file_count != null
              ? ` · 配对 ${report.matched_file_count} / GT ${report.gt_file_count ?? '-'} / Det ${report.pred_file_count ?? '-'}`
              : ''}
          </Text>
          {report.match ? <Text type="secondary">{report.match}</Text> : null}
        </Space>
        <Space wrap>
          {jsonUri && isBosArtifactUri(jsonUri) ? (
            <Button size="small" icon={<DownloadOutlined />} href={buildArtifactDownloadUrl(jsonUri)}>
              nn_eval.json
            </Button>
          ) : null}
          {txtUri && isBosArtifactUri(txtUri) ? (
            <Button size="small" icon={<DownloadOutlined />} href={buildArtifactDownloadUrl(txtUri)}>
              nn_eval.txt
            </Button>
          ) : null}
        </Space>
      </div>

      <HbmEvalMetricItems report={report} />

      {classRows.length === 0 ? (
        <Alert
          type="info"
          showIcon
          message="报告已生成，但没有匹配到类别（GT / Det 均为 0）。"
        />
      ) : (
        <Table<NnEvalClassRow>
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
            { title: 'mAP', dataIndex: 'map', render: formatEvalRatio },
          ]}
        />
      )}
    </Space>
  );
}

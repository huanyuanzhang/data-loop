import { ArrowLeftOutlined, LinkOutlined } from '@ant-design/icons';
import { Alert, Button, Card, Collapse, Descriptions, Space, Table, Tag, Typography } from 'antd';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { fetchEvalRegression, fetchEvalReport } from '../../api/evalReport';
import CheckerResultTable from '../../components/eval/CheckerResultTable';
import EvalScoreCards from '../../components/eval/EvalScoreCards';
import PageBreadcrumb from '../../components/PageBreadcrumb';
import { renderSimStatus } from '../../components/StatusTag';
import type { EvalReportRecord } from '../../types';
import {
  computeEvalScores,
  deriveEvalVerdict,
  parseCheckerBundle,
  prettyCheckerJson,
  type DockerCheckerRun,
} from '../../utils/checkerResult';

const { Text, Paragraph } = Typography;

function verdictTag(verdict: ReturnType<typeof deriveEvalVerdict>) {
  if (verdict === 'PASS') return <Tag color="success" bordered={false}>PASS</Tag>;
  if (verdict === 'FAIL') return <Tag color="error" bordered={false}>FAIL</Tag>;
  if (verdict === 'PENDING') return <Tag color="warning" bordered={false}>待解析</Tag>;
  return <Tag bordered={false}>未知</Tag>;
}

export default function EvalReportDetailPage() {
  const { instanceId } = useParams();
  const navigate = useNavigate();
  const [report, setReport] = useState<EvalReportRecord | null>(null);
  const [checkerResult, setCheckerResult] = useState<string>('');
  const [saveLocation, setSaveLocation] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [, setError] = useState<string | null>(null);

  const loadReport = useCallback(async () => {
    if (!instanceId) return;
    setLoading(true);
    setError(null);
    try {
      const [detail, regression] = await Promise.all([
        fetchEvalReport(instanceId),
        fetchEvalRegression(instanceId),
      ]);
      setReport(detail);
      setCheckerResult(regression.checkerResult ?? detail.checkerResult ?? '');
      setSaveLocation(regression.saveLocation ?? '');
    } catch (e) {
      setError(e instanceof Error ? e.message : '加载失败');
    } finally {
      setLoading(false);
    }
  }, [instanceId]);

  useEffect(() => {
    void loadReport();
  }, [loadReport]);

  const bundle = useMemo(() => parseCheckerBundle(checkerResult), [checkerResult]);
  const scores = useMemo(() => computeEvalScores(bundle.items), [bundle.items]);
  const evalVerdict = useMemo(
    () => deriveEvalVerdict(bundle, report?.result),
    [bundle, report?.result],
  );
  const overallPassed = evalVerdict === 'PASS';
  const prettyJson = useMemo(() => prettyCheckerJson(checkerResult), [checkerResult]);

  if (!instanceId) {
    return <Alert type="error" message="缺少评测报告 ID" showIcon />;
  }

  return (
    <div className="page-stack eval-report-detail">
      <PageBreadcrumb
        items={[
          { title: '结果分析' },
          { title: '评测报告', path: '/eval/reports' },
          { title: report ? `Case #${report.caseId}` : instanceId },
        ]}
      />
      <div className="page-header">
        <Space wrap>
          <Button type="text" icon={<ArrowLeftOutlined />} onClick={() => navigate('/eval/reports')}>
            返回评测报告
          </Button>
          <div>
            <div className="page-title" style={{ marginBottom: 0 }}>
              Case 评测详情
            </div>
            {report && (
              <Text type="secondary">
                Case #{report.caseId} · 实例 {report.id}
              </Text>
            )}
          </div>
        </Space>
        <Space>
          {report && (
            <Button
              icon={<LinkOutlined />}
              onClick={() => navigate(`/eval/reports/tasks/${report.taskId}`)}
            >
              任务评测汇总
            </Button>
          )}
          <Button onClick={() => void loadReport()} loading={loading}>
            刷新
          </Button>
        </Space>
      </div>


      {report && (
        <>
          <Card className="eval-detail-summary-card" loading={loading}>
            <div className="eval-detail-verdict-row">
              <div className="eval-detail-verdict-block">
                <div className="eval-detail-verdict-label">评测结论</div>
                <div className="eval-detail-verdict-value">{verdictTag(evalVerdict)}</div>
                <Paragraph type="secondary" className="eval-detail-verdict-hint">
                  由 checker 明细 / result_code 推导；与仿真是否跑完无关
                </Paragraph>
              </div>
              <div className="eval-detail-verdict-block">
                <div className="eval-detail-verdict-label">仿真阶段标记</div>
                <div className="eval-detail-verdict-value">
                  <Tag
                    color={
                      report.result === 'PASS'
                        ? 'success'
                        : report.result === 'FAIL'
                          ? 'error'
                          : 'default'
                    }
                    bordered={false}
                  >
                    {report.result || '-'}
                  </Tag>
                </div>
                <Paragraph type="secondary" className="eval-detail-verdict-hint">
                  板卡上报 SUCCEEDED 时会先写成 PASS，不代表评测项已通过
                </Paragraph>
              </div>
              <div className="eval-detail-verdict-block">
                <div className="eval-detail-verdict-label">Checker 通过</div>
                <div className="eval-detail-verdict-value eval-detail-verdict-count">
                  {bundle.totalCount > 0
                    ? `${bundle.passCount}/${bundle.totalCount}`
                    : '-'}
                </div>
              </div>
            </div>

            <Descriptions
              className="eval-detail-meta"
              column={{ xs: 1, sm: 2, md: 3 }}
              size="small"
            >
              <Descriptions.Item label="Case ID">#{report.caseId}</Descriptions.Item>
              <Descriptions.Item label="实例 ID">{report.id}</Descriptions.Item>
              <Descriptions.Item label="来源任务">{report.jobName}</Descriptions.Item>
              <Descriptions.Item label="数据编号">
                <Text ellipsis={{ tooltip: report.dataId }} style={{ maxWidth: 280 }}>
                  {report.dataId}
                </Text>
              </Descriptions.Item>
              <Descriptions.Item label="场景名称">
                <Text
                  ellipsis={{ tooltip: report.sceneName ?? report.dataId }}
                  style={{ maxWidth: 280 }}
                >
                  {report.sceneName ?? report.dataId}
                </Text>
              </Descriptions.Item>
              <Descriptions.Item label="仿真状态">{renderSimStatus(report.status)}</Descriptions.Item>
              <Descriptions.Item label="生成时间">{report.createdAt || '-'}</Descriptions.Item>
              <Descriptions.Item label="结果路径" span={2}>
                <Text code copyable={Boolean(saveLocation)} style={{ fontSize: 12 }}>
                  {saveLocation || '-'}
                </Text>
              </Descriptions.Item>
            </Descriptions>
          </Card>

          {bundle.dockerOnly && (
            <Alert
              type="warning"
              showIcon
              style={{ marginBottom: 0 }}
              message="历史数据仅保存了 Docker 运行记录"
              description="评测容器已执行，但 DB 中未写入 checkers_result。若本机仍有 result.json，页面会尝试合并；新任务将自动落库真实评测明细。"
            />
          )}

          {bundle.totalCount > 0 && (
            <Card title="评分概览" loading={loading} className="eval-detail-section-card">
              <EvalScoreCards scores={scores} overallPassed={overallPassed} />
              <div className="eval-score-hint">
                安全类 checker 失败时总分归零；各维度按该维度 checker 通过率折算为 0–100 分。未分类项计入「进度」。
              </div>
            </Card>
          )}

          <Card
            className="eval-detail-section-card"
            title={
              <Space wrap>
                <span>评测项明细</span>
                {bundle.failCount > 0 && (
                  <Tag color="error" bordered={false}>
                    {bundle.failCount} 项未通过
                  </Tag>
                )}
                {bundle.totalCount > 0 && bundle.failCount === 0 && (
                  <Tag color="success" bordered={false}>
                    全部通过
                  </Tag>
                )}
              </Space>
            }
            loading={loading}
          >
            <CheckerResultTable items={bundle.items} />
          </Card>

          {(bundle.dockerRuns?.length ?? 0) > 0 && (
            <Card title="评测容器运行记录" className="eval-detail-section-card" loading={loading}>
              <Table<DockerCheckerRun>
                size="small"
                rowKey={(_, index) => String(index)}
                pagination={false}
                dataSource={bundle.dockerRuns}
                columns={[
                  {
                    title: '镜像',
                    dataIndex: 'image',
                    ellipsis: true,
                    render: (v?: string) => v || '-',
                  },
                  {
                    title: '配置',
                    dataIndex: 'cmd',
                    width: 160,
                    ellipsis: true,
                    render: (v?: string) => v || '-',
                  },
                  {
                    title: '退出码',
                    dataIndex: 'returncode',
                    width: 88,
                    render: (code?: number | null, row?: DockerCheckerRun) => {
                      if (row?.error) return <Tag color="error" bordered={false}>ERROR</Tag>;
                      if (code === 0) return <Tag color="success" bordered={false}>0</Tag>;
                      if (code == null) return '-';
                      return <Tag color="error" bordered={false}>{code}</Tag>;
                    },
                  },
                  {
                    title: 'stderr 尾部',
                    dataIndex: 'stderr_tail',
                    ellipsis: true,
                    render: (v?: string, row?: DockerCheckerRun) => row?.error || v || '-',
                  },
                ]}
              />
            </Card>
          )}

          {prettyJson && (
            <Collapse
              className="eval-detail-raw-collapse"
              items={[
                {
                  key: 'raw',
                  label: '原始 checker_result JSON',
                  children: <pre className="eval-checker-pre">{prettyJson}</pre>,
                },
              ]}
            />
          )}
        </>
      )}
    </div>
  );
}

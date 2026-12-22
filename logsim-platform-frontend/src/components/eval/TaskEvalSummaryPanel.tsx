import { CheckCircleOutlined, CloseCircleOutlined, MinusOutlined, RightOutlined } from '@ant-design/icons';
import { Card, Col, Collapse, Row, Space, Statistic, Table, Tag, Tooltip } from 'antd';
import type { ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import type { TaskEvalSummary } from '../../utils/checkerResult';

interface TaskEvalSummaryPanelProps {
  summary: TaskEvalSummary;
  showTitle?: boolean;
  /** 是否展示 Case×Checker 矩阵，任务详情页仅需统计摘要 */
  showMatrix?: boolean;
  collapsible?: boolean;
  defaultCollapsed?: boolean;
  onExpand?: () => void;
  extra?: ReactNode;
}

function CellIcon({ value }: { value: 'pass' | 'fail' | 'pending' | undefined }) {
  if (value === 'pass') {
    return <CheckCircleOutlined style={{ color: '#00b42a', fontSize: 16 }} />;
  }
  if (value === 'fail') {
    return <CloseCircleOutlined style={{ color: '#f53f3f', fontSize: 16 }} />;
  }
  return <MinusOutlined style={{ color: '#c9cdd4', fontSize: 14 }} />;
}

function SummaryStats({ summary }: { summary: TaskEvalSummary }) {
  return (
    <Row gutter={16} className="eval-task-summary-stats">
      <Col xs={12} sm={6}>
        <Statistic title="总 Case" value={summary.totalCases} />
      </Col>
      <Col xs={12} sm={6}>
        <Statistic title="已评价" value={summary.evaluatedCases} />
      </Col>
      <Col xs={12} sm={6}>
        <Statistic title="通过" value={summary.passedCases} valueStyle={{ color: '#00b42a' }} />
      </Col>
      <Col xs={12} sm={6}>
        <Statistic title="失败" value={summary.failedCases} valueStyle={{ color: '#f53f3f' }} />
      </Col>
    </Row>
  );
}

function SummaryMatrix({
  summary,
  onNavigate,
}: {
  summary: TaskEvalSummary;
  onNavigate: (path: string) => void;
}) {
  const hasMatrix = summary.checkerColumns.length > 0;

  if (!hasMatrix) {
    return (
      <div style={{ color: '#86909c', textAlign: 'center', padding: '24px 0' }}>
        暂无 Checker 明细，任务执行并完成评价后将展示 Case × 评测项矩阵。
      </div>
    );
  }

  return (
    <Table
      rowKey="instanceId"
      dataSource={summary.cases}
      pagination={false}
      size="small"
      scroll={{ x: 'max-content' }}
      columns={[
        {
          title: 'Case',
          dataIndex: 'caseId',
          width: 64,
          fixed: 'left',
          render: (caseId: number) => <Tag bordered={false}>#{caseId}</Tag>,
        },
        {
          title: '数据编号',
          dataIndex: 'dataId',
          width: 140,
          fixed: 'left',
          ellipsis: true,
        },
        {
          title: '结论',
          dataIndex: 'result',
          width: 72,
          fixed: 'left',
          render: (result: string | null | undefined) => {
            if (!result) return '-';
            return (
              <Tag color={result === 'PASS' ? 'success' : 'error'} bordered={false}>
                {result}
              </Tag>
            );
          },
        },
        ...summary.checkerColumns.map((col) => ({
          title: (
            <Tooltip title={`${col.evalName} / ${col.cnName}`}>
              <span>{col.cnName}</span>
            </Tooltip>
          ),
          key: col.fullKey,
          width: 72,
          align: 'center' as const,
          render: (_: unknown, row: (typeof summary.cases)[0]) => {
            const value = row.perCase[col.fullKey];
            const detail = row.checkerDetail[col.fullKey];
            const icon = <CellIcon value={value} />;
            if (value === 'fail' && detail?.msg) {
              return <Tooltip title={detail.msg}>{icon}</Tooltip>;
            }
            return icon;
          },
        })),
        {
          title: '操作',
          key: 'actions',
          width: 88,
          fixed: 'right',
          render: (_: unknown, row: (typeof summary.cases)[0]) =>
            row.status === 'SUCCEEDED' || row.status === 'FAILED' ? (
              <span className="op-link" onClick={() => onNavigate(`/eval/reports/${row.instanceId}`)}>
                详情
              </span>
            ) : (
              '-'
            ),
        },
      ]}
    />
  );
}

export default function TaskEvalSummaryPanel({
  summary,
  showTitle = true,
  showMatrix = true,
  collapsible = false,
  defaultCollapsed = false,
  onExpand,
  extra,
}: TaskEvalSummaryPanelProps) {
  const navigate = useNavigate();
  const hasMatrix = summary.checkerColumns.length > 0;
  const casePassRate = summary.evaluatedCases
    ? Math.round((summary.passedCases / summary.evaluatedCases) * 100)
    : 0;

  const headerTags = (
    <Space size={8} wrap onClick={(e) => e.stopPropagation()}>
      <Tag bordered={false}>Case 通过率 {casePassRate}%</Tag>
      {hasMatrix && (
        <Tag color="blue" bordered={false}>
          Checker 通过率 {summary.checkerPassRate}%
        </Tag>
      )}
      {extra}
    </Space>
  );

  if (!showMatrix) {
    return (
      <div className="eval-task-summary-compact">
        <div className="eval-task-summary-compact-head">
          {showTitle && <span className="eval-task-summary-collapse-title">任务评测汇总</span>}
          {headerTags}
        </div>
        <SummaryStats summary={summary} />
      </div>
    );
  }

  if (collapsible) {
    return (
      <Collapse
        className="eval-task-summary-collapse"
        bordered={false}
        defaultActiveKey={defaultCollapsed ? [] : ['summary']}
        expandIcon={({ isActive }) => (
          <RightOutlined className="eval-task-summary-collapse-arrow" rotate={isActive ? 90 : 0} />
        )}
        onChange={(keys) => {
          if (keys.includes('summary')) {
            onExpand?.();
          }
        }}
        items={[
          {
            key: 'summary',
            label: (
              <div className="eval-task-summary-collapse-label">
                {showTitle && <span className="eval-task-summary-collapse-title">任务评测汇总</span>}
                {headerTags}
              </div>
            ),
            children: (
              <div className="eval-task-summary-collapse-body">
                <SummaryStats summary={summary} />
                <SummaryMatrix summary={summary} onNavigate={navigate} />
              </div>
            ),
          },
        ]}
      />
    );
  }

  return (
    <Card
      className="table-card eval-task-summary"
      title={
        showTitle ? (
          <Space>
            <span>任务评测汇总</span>
            {headerTags}
          </Space>
        ) : undefined
      }
      extra={extra}
    >
      <SummaryStats summary={summary} />
      <SummaryMatrix summary={summary} onNavigate={navigate} />
    </Card>
  );
}

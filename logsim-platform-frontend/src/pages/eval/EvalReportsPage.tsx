import { Button, Card, Form, Input, Space, Table, Tooltip } from 'antd';
import { useCallback, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { fetchEvalReports } from '../../api/evalReport';
import TableEllipsisCell, { formatDatetime } from '../../components/TableEllipsisCell';
import { renderSimStatus } from '../../components/StatusTag';
import { usePageQuery } from '../../hooks/usePageQuery';
import type { EvalReportRecord, SimStatus } from '../../types';
import EvalCheckerHover from '../../components/eval/EvalCheckerHover';
import { parseCheckerBundle, type ParsedCheckerBundle } from '../../utils/checkerResult';

export default function EvalReportsPage() {
  const navigate = useNavigate();
  const [form] = Form.useForm();
  const [keyword, setKeyword] = useState('');

  const loader = useCallback(
    (page: number, pageSize: number) => fetchEvalReports({ page, pageSize }),
    [],
  );
  const { records, total, page, pageSize, loading, setPage, setPageSize, reload } =
    usePageQuery<EvalReportRecord>(loader, []);

  const keywordFilter = keyword.trim();
  const filtered = records.filter(
    (item) =>
      !keywordFilter ||
      item.dataId.includes(keywordFilter) ||
      item.bagName.includes(keywordFilter) ||
      item.jobName.includes(keywordFilter) ||
      item.taskId.includes(keywordFilter),
  );

  const enriched = useMemo(
    (): (EvalReportRecord & { checkerSummary: ParsedCheckerBundle })[] =>
      filtered.map((item) => {
        const checkerSummary = parseCheckerBundle(item.checkerResult);
        return { ...item, checkerSummary };
      }),
    [filtered],
  );

  return (
    <div className="page-stack">
      <div className="page-header">
        <div className="page-title" style={{ marginBottom: 0 }}>评测报告</div>
        <Button onClick={() => reload()}>刷新</Button>
      </div>


      <Card className="filter-card">
        <Form
          form={form}
          layout="inline"
          onFinish={(values) => setKeyword(values.keyword ?? '')}
        >
          <Form.Item label="数据编号 / 任务" name="keyword">
            <Input placeholder="数据编号或任务 ID" style={{ width: 220 }} allowClear />
          </Form.Item>
          <Form.Item>
            <Button type="primary" htmlType="submit">筛选</Button>
          </Form.Item>
        </Form>
      </Card>

      <Card className="table-card" title={<span>共 {total} 条评测记录</span>}>
        <Table<EvalReportRecord & { checkerSummary: ParsedCheckerBundle }>
          className="scrollable-data-table eval-reports-table"
          rowKey="id"
          loading={loading}
          dataSource={enriched}
          size="middle"
          scroll={{ x: 1200 }}
          pagination={{
            current: page,
            pageSize,
            total,
            showSizeChanger: true,
            pageSizeOptions: [10, 20, 50],
            showTotal: (t) => `共 ${t} 条`,
            onChange: (p, ps) => {
              setPage(p);
              setPageSize(ps);
            },
          }}
          columns={[
            {
              title: 'Case ID',
              dataIndex: 'caseId',
              width: 80,
              fixed: 'left',
            },
            {
              title: '数据编号',
              dataIndex: 'dataId',
              width: 168,
              ellipsis: true,
              render: (value: string) => <TableEllipsisCell text={value} />,
            },
            {
              title: '场景名称',
              dataIndex: 'sceneName',
              width: 168,
              ellipsis: true,
              render: (value: string | undefined, record: EvalReportRecord) => (
                <TableEllipsisCell text={value ?? record.dataId} />
              ),
            },
            {
              title: '来源任务',
              dataIndex: 'jobName',
              width: 132,
              ellipsis: true,
              render: (value: string) => <TableEllipsisCell text={value} />,
            },
            {
              title: '状态',
              dataIndex: 'status',
              width: 100,
              render: (status: SimStatus) => renderSimStatus(status),
            },
            {
              title: '评价结果',
              key: 'evalResult',
              width: 240,
              render: (_: unknown, record) => (
                <EvalCheckerHover
                  checkerResult={record.checkerResult}
                  result={record.result}
                  items={record.checkerSummary.items}
                />
              ),
            },
            {
              title: '时间',
              dataIndex: 'createdAt',
              width: 148,
              render: (value: string) => (
                <Tooltip title={value} placement="topLeft">
                  <span className="table-ellipsis-cell">{formatDatetime(value)}</span>
                </Tooltip>
              ),
            },
            {
              title: '操作',
              key: 'actions',
              width: 148,
              fixed: 'right',
              render: (_: unknown, record: EvalReportRecord) => (
                <Space size={0} wrap={false} className="table-actions">
                  <span className="op-link" onClick={() => navigate(`/eval/reports/${record.id}`)}>
                    详情
                  </span>
                  <span
                    className="op-link"
                    onClick={() => navigate(`/eval/reports/tasks/${record.taskId}`)}
                  >
                    任务汇总
                  </span>
                </Space>
              ),
            },
          ]}
        />
      </Card>
    </div>
  );
}

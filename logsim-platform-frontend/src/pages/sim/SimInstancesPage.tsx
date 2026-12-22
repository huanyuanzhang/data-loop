import { Button, Card, Form, Select, Space, Table, message } from 'antd';
import { useCallback, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { cancelSimJob, fetchSimInstances, openSimCaseViewer } from '../../api/sim';
import PageBreadcrumb from '../../components/PageBreadcrumb';
import TaskTypeTag from '../../components/TaskTypeTag';
import { renderSimStatus } from '../../components/StatusTag';
import {
  buildSimProjectWorkspacePath,
  getSimBreadcrumbItems,
  parseProjectId,
  parseTaskType,
  TASK_TYPE_OPTIONS,
  withQueryParams,
} from '../../constants/simulation';
import { usePageQuery } from '../../hooks/usePageQuery';
import type { SimInstance, SimStatus, SimTaskType } from '../../types';

export default function SimInstancesPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [form] = Form.useForm();
  const jobIdParam = searchParams.get('jobId');
  const activeTaskType = parseTaskType(searchParams.toString());
  const activeProjectId = parseProjectId(searchParams.get('projectId') ?? undefined);
  const [filters, setFilters] = useState({
    taskId: jobIdParam ? Number(jobIdParam) : undefined as number | undefined,
    taskType: undefined as SimTaskType | undefined,
  });

  const loader = useCallback(
    (page: number, pageSize: number) =>
      fetchSimInstances({
        page,
        pageSize,
        taskId: filters.taskId,
      }),
    [filters.taskId],
  );
  const { records, total, page, pageSize, loading, setPage, setPageSize, reload } =
    usePageQuery<SimInstance>(loader, [filters.taskId]);

  const onFilter = (values: { jobName?: string; taskType?: SimTaskType }) => {
    setFilters({
      taskId: filters.taskId,
      taskType: values.taskType,
    });
    setPage(1);
  };

  const filtered = records.filter((item) => {
    if (filters.taskType && item.taskType !== filters.taskType) return false;
    return true;
  });

  const handleCancel = async (id: string) => {
    await cancelSimJob(id);
    message.success('已取消');
    reload();
  };

  return (
    <div className="page-stack">
      <PageBreadcrumb
        items={[
          ...getSimBreadcrumbItems(activeTaskType, activeProjectId, '任务').slice(0, -1),
          { title: '任务实例' },
        ]}
      />
      <div className="page-title">任务实例</div>


      <Card className="filter-card">
        <Form form={form} layout="inline" onFinish={onFilter}>
          <Form.Item label="任务类型" name="taskType">
            <Select placeholder="全部" allowClear style={{ width: 130 }} options={TASK_TYPE_OPTIONS} />
          </Form.Item>
          <Form.Item>
            <Button type="primary" htmlType="submit">筛选</Button>
          </Form.Item>
        </Form>
      </Card>

      <Card className="table-card">
        <Table<SimInstance>
          rowKey="id"
          loading={loading}
          dataSource={filtered}
          pagination={{
            current: page,
            pageSize,
            total,
            showSizeChanger: true,
            pageSizeOptions: [10, 20, 50, 100],
            showTotal: (t) => `共 ${t} 条`,
            onChange: (p, ps) => {
              setPage(p);
              setPageSize(ps);
            },
          }}
          columns={[
            { title: '实例 ID', dataIndex: 'id', width: 110 },
            {
              title: '来源任务',
              dataIndex: 'jobName',
              ellipsis: true,
              render: (name: string, record) => (
                <span
                  className="op-link"
                  onClick={() =>
                    navigate(
                      withQueryParams(
                        buildSimProjectWorkspacePath(record.taskType, activeProjectId, 'jobs'),
                        { jobId: record.jobId },
                      ),
                    )
                  }
                >
                  {name || record.jobId}
                </span>
              ),
            },
            {
              title: '任务类型',
              dataIndex: 'taskType',
              width: 110,
              render: (t: SimTaskType) => <TaskTypeTag taskType={t} />,
            },
            {
              title: '状态',
              dataIndex: 'status',
              width: 100,
              render: (status: SimStatus) => renderSimStatus(status),
            },
            { title: 'Bag', dataIndex: 'bagName', ellipsis: true },
            { title: '开始时间', dataIndex: 'startedAt', width: 160 },
            {
              title: '操作',
              width: 200,
              render: (_, record) => (
                <Space size={0} wrap>
                  <span
                    className="op-link"
                    onClick={() => {
                      void openSimCaseViewer(record.id).then((res) => {
                        if (!res.ok) {
                          message.warning(res.message || '暂无可视化 MCAP');
                        }
                      });
                    }}
                  >
                    可视化
                  </span>
                  <span className="op-link" onClick={() => navigate('/eval/reports')}>报告</span>
                  <span className="op-link-danger" onClick={() => handleCancel(record.jobId)}>取消</span>
                </Space>
              ),
            },
          ]}
        />
      </Card>
    </div>
  );
}

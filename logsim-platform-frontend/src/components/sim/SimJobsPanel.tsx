import { DownloadOutlined, PlusOutlined } from '@ant-design/icons';
import { Button, Card, DatePicker, Form, Input, Modal, Progress, Space, Table, Typography, message } from 'antd';
import type { Dayjs } from 'dayjs';
import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { fetchScenarioSets } from '../../api/scenarioSet';
import { cancelSimJob, fetchSimJobs, retrySimJob, rerunSimJob, runSimJob } from '../../api/sim';
import { EvalResultTags } from '../../components/eval/EvalCheckerHover';
import { aggregateCheckerItemsByChecker } from '../../utils/checkerResult';
import { renderSimStatus } from '../../components/StatusTag';
import { formatDatetime } from '../../components/TableEllipsisCell';
import {
  buildSimJobDetailPath,
  buildSimSetDetailPath,
} from '../../constants/simulation';
import { usePageQuery } from '../../hooks/usePageQuery';
import type { SimJob, SimStatus, SimTaskType } from '../../types';
import CreateSimJobModal from './CreateSimJobModal';
import JobArtifactsModal from './JobArtifactsModal';

const { Text } = Typography;

interface SimJobsPanelProps {
  taskType: SimTaskType;
  projectId: string;
  allowCreate?: boolean;
}

interface JobListFilters {
  id?: string;
  name?: string;
  timeFrom?: string;
  timeTo?: string;
}

function canOpenArtifacts(status: SimStatus) {
  return (
    status === 'SUCCEEDED' ||
    status === 'FAILED' ||
    status === 'POST_FAILED' ||
    status === 'RUNNING' ||
    status === 'CANCELED'
  );
}

function canCancelJob(status: SimStatus) {
  return (
    status === 'PENDING'
    || status === 'PREFETCHING'
    || status === 'RUNNING'
    || status === 'UPLOADING_SIM'
    || status === 'VIZ_CONVERT'
    || status === 'EVALUATING'
    || status === 'UPLOADING_EVAL'
  );
}

function parseJobId(raw?: string) {
  const value = raw?.trim();
  if (!value || !/^\d+$/.test(value)) return undefined;
  return Number(value);
}

export default function SimJobsPanel({ taskType, projectId, allowCreate = true }: SimJobsPanelProps) {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [form] = Form.useForm();

  const presetSetId = searchParams.get('setId');
  const [createOpen, setCreateOpen] = useState(Boolean(presetSetId) && allowCreate);
  const [setNameMap, setSetNameMap] = useState<Record<string, string>>({});
  const [setOptions, setSetOptions] = useState<{ value: string; label: string }[]>([]);
  const [filters, setFilters] = useState<JobListFilters>({});
  const [artifactsJob, setArtifactsJob] = useState<SimJob | null>(null);

  const loader = useCallback(
    async (page: number, pageSize: number) => {
      return fetchSimJobs({
        page,
        pageSize,
        taskType,
        id: parseJobId(filters.id),
        name: filters.name,
        timeFrom: filters.timeFrom,
        timeTo: filters.timeTo,
        projectKey: projectId,
      });
    },
    [taskType, projectId, filters],
  );
  const { records, total, page, pageSize, loading, setPage, setPageSize, reload } =
    usePageQuery<SimJob>(loader, [taskType, projectId, filters]);

  useEffect(() => {
    if (presetSetId && allowCreate) {
      setCreateOpen(true);
    }
  }, [presetSetId, allowCreate]);

  useEffect(() => {
    if (!createOpen) return;
    void (async () => {
      const res = await fetchScenarioSets({
        page: 1,
        pageSize: 100,
        taskType,
        projectKey: projectId,
      });
      setSetOptions(res.records.map((s) => ({
        value: s.id,
        label: s.name,
      })));
      setSetNameMap((prev) => ({
        ...prev,
        ...Object.fromEntries(res.records.map((s) => [s.id, s.name])),
      }));
    })();
  }, [createOpen, taskType, projectId]);

  const resolveSetName = (job: SimJob) =>
    setNameMap[job.scenarioSetId] || job.scenarioSet || job.scenarioSetId;

  const onFilter = (values: { id?: string; name?: string; timeRange?: [Dayjs, Dayjs] }) => {
    const range = values.timeRange;
    setPage(1);
    setFilters({
      id: values.id?.trim() || undefined,
      name: values.name?.trim() || undefined,
      timeFrom: range?.[0]?.startOf('day').toISOString(),
      timeTo: range?.[1]?.endOf('day').toISOString(),
    });
  };

  const closeCreateModal = () => {
    setCreateOpen(false);
    const next = new URLSearchParams(searchParams);
    next.delete('setId');
    next.delete('setName');
    setSearchParams(next, { replace: true });
  };

  const handleRun = async (id: string) => {
    await runSimJob(id);
    message.success('任务已提交执行');
    reload();
  };

  const handleRetry = async (id: string) => {
    await retrySimJob(id);
    message.success('已重试失败 Case，产物将覆盖写入');
    reload();
  };

  const handleCancel = (job: SimJob) => {
    Modal.confirm({
      title: '取消任务',
      content: `确认取消「${job.name}」？进行中的 Case 将被停止。`,
      okText: '取消任务',
      okButtonProps: { danger: true },
      cancelText: '返回',
      onOk: async () => {
        await cancelSimJob(job.id);
        message.success('任务已取消');
        reload();
      },
    });
  };

  const handleRerun = (job: SimJob) => {
    const rerunName = `${job.name}重跑`;
    Modal.confirm({
      title: '重跑任务',
      content: `将创建新任务「${rerunName}」并开始执行，原任务不受影响。`,
      okText: '重跑',
      cancelText: '取消',
      onOk: async () => {
        const created = await rerunSimJob(job.id);
        message.success(`已创建并开始执行「${created.name}」`);
        reload();
      },
    });
  };

  const jobColumns = [
    {
      title: 'ID',
      dataIndex: 'id',
      width: 72,
      align: 'center' as const,
    },
    {
      title: '任务名称',
      dataIndex: 'name',
      width: 220,
      ellipsis: true,
      render: (name: string, record: SimJob) => (
        <Link
          className="sim-jobs-name-link"
          to={buildSimJobDetailPath(record.taskType, projectId, record.id)}
          title={name}
        >
          {name}
        </Link>
      ),
    },
    {
      title: '模式',
      dataIndex: 'mode',
      width: 72,
    },
    {
      title: '场景集',
      dataIndex: 'scenarioSetId',
      width: 160,
      ellipsis: true,
      render: (_: string, record: SimJob) => (
        <Link
          to={buildSimSetDetailPath(record.taskType, projectId, record.scenarioSetId)}
          title={resolveSetName(record)}
        >
          {resolveSetName(record)}
        </Link>
      ),
    },
    {
      title: '任务时间',
      key: 'taskTime',
      width: 196,
      render: (_: unknown, record: SimJob) => (
        <div
          className="sim-job-time"
          title={`${formatDatetime(record.startTime)} ~ ${formatDatetime(record.endTime)}`}
        >
          <div className="sim-job-time__row">
            <span className="sim-job-time__label">始</span>
            <span>{formatDatetime(record.startTime)}</span>
          </div>
          <div className="sim-job-time__row sim-job-time__row--end">
            <span className="sim-job-time__label">终</span>
            <span>{formatDatetime(record.endTime)}</span>
          </div>
        </div>
      ),
    },
    {
      title: '创建人',
      dataIndex: 'creator',
      width: 96,
      ellipsis: true,
      render: (creator?: string) => creator || '-',
    },
    {
      title: '进度',
      key: 'progress',
      width: 128,
      render: (_: unknown, record: SimJob) => {
        const p = record.progress;
        if (!p || p.total === 0) {
          if (record.status === 'SUCCEEDED') {
            return <Progress percent={100} size="small" status="success" format={() => '完成'} />;
          }
          if (record.status === 'RUNNING') {
            return <Progress percent={50} size="small" status="active" format={() => '运行中'} />;
          }
          return <Text type="secondary">{record.status === 'PENDING' ? '待执行' : '-'}</Text>;
        }
        return (
          <Progress
            percent={p.percent}
            size="small"
            status={
              record.status === 'FAILED'
                ? 'exception'
                : record.status === 'RUNNING'
                  ? 'active'
                  : undefined
            }
            format={() => `${p.finished}/${p.total}`}
          />
        );
      },
    },
    {
      title: '通过率',
      key: 'passRate',
      width: 88,
      align: 'right' as const,
      render: (_: unknown, record: SimJob) => {
        const rate = record.passRate;
        if (!rate || rate.evaluated === 0) {
          return <Text type="secondary">-</Text>;
        }
        return <span title={`${rate.passed}/${rate.evaluated}`}>{rate.percent}%</span>;
      },
    },
    {
      title: '评价结果',
      key: 'evalResult',
      width: 200,
      render: (_: unknown, record: SimJob) => (
        <EvalResultTags
          maxVisible={2}
          items={aggregateCheckerItemsByChecker(
            (record.evalItems ?? []).map((item) => ({
              evalName: item.evalName,
              checkerKey: item.checkerKey,
              cnName: item.cnName,
              passed: item.passed,
              msg: item.msg ?? '',
              data: null,
            })),
          )}
        />
      ),
    },
    {
      title: '状态',
      dataIndex: 'status',
      width: 96,
      render: (status: SimStatus) => renderSimStatus(status),
    },
    {
      title: '操作',
      key: 'actions',
      width: 260,
      fixed: 'right' as const,
      render: (_: unknown, record: SimJob) => (
        <Space size={4} wrap className="sim-jobs-actions">
          <Button
            type="link"
            size="small"
            onClick={() => navigate(buildSimJobDetailPath(record.taskType, projectId, record.id))}
          >
            详情
          </Button>
          <Button
            type="link"
            size="small"
            icon={<DownloadOutlined />}
            disabled={!canOpenArtifacts(record.status)}
            onClick={() => setArtifactsJob(record)}
          >
            产物
          </Button>
          <Button type="link" size="small" onClick={() => handleRerun(record)}>
            重跑
          </Button>
          {canCancelJob(record.status) && (
            <Button type="link" size="small" danger onClick={() => handleCancel(record)}>
              取消
            </Button>
          )}
          {record.status === 'FAILED' ? (
            <Button type="link" size="small" onClick={() => void handleRetry(record.id)}>
              重试
            </Button>
          ) : (
            <Button
              type="link"
              size="small"
              disabled={record.status === 'RUNNING' || record.status === 'PREFETCHING'}
              onClick={() => void handleRun(record.id)}
            >
              提交
            </Button>
          )}
          <Button
            type="link"
            size="small"
            onClick={() =>
              navigate(`/sim/instances?jobId=${record.id}&taskType=${taskType}`)
            }
          >
            实例
          </Button>
        </Space>
      ),
    },
  ];

  return (
    <div className="sim-jobs-panel">
      <div className="page-header" style={{ marginTop: 0 }}>
        <div>
          <div className="sim-jobs-panel-title">仿真任务</div>
          <Text type="secondary">基于场景集创建并跟踪执行进度与产物</Text>
        </div>
        {allowCreate && (
          <Button type="primary" icon={<PlusOutlined />} onClick={() => setCreateOpen(true)}>
            新建任务
          </Button>
        )}
      </div>

      <Card className="filter-card" size="small">
        <Form form={form} layout="inline" onFinish={onFilter} className="sim-jobs-filter">
          <Form.Item label="ID" name="id">
            <Input allowClear placeholder="任务 ID" style={{ width: 120 }} />
          </Form.Item>
          <Form.Item label="任务名称" name="name">
            <Input allowClear placeholder="请输入任务名称" style={{ width: 200 }} />
          </Form.Item>
          <Form.Item label="任务时间" name="timeRange">
            <DatePicker.RangePicker allowClear style={{ width: 260 }} />
          </Form.Item>
          <Form.Item>
            <Button type="primary" htmlType="submit">
              筛选
            </Button>
          </Form.Item>
        </Form>
      </Card>

      <Card
        className="table-card sim-jobs-table-card"
        title={<span className="sim-jobs-table-title">任务列表 · {total}</span>}
      >
        <Table<SimJob>
          className="sim-jobs-table"
          rowKey="id"
          loading={loading}
          dataSource={records}
          tableLayout="fixed"
          scroll={{ x: 1620 }}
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
          columns={jobColumns}
        />
      </Card>

      <CreateSimJobModal
        open={createOpen}
        taskType={taskType}
        projectId={projectId}
        setOptions={setOptions}
        initialSetIds={presetSetId ? [presetSetId] : []}
        onCancel={closeCreateModal}
        onSuccess={() => reload()}
      />

      {artifactsJob && (
        <JobArtifactsModal
          open
          jobId={artifactsJob.id}
          jobName={artifactsJob.name}
          status={artifactsJob.status}
          onClose={() => setArtifactsJob(null)}
        />
      )}
    </div>
  );
}

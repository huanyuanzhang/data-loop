import { PlayCircleOutlined, PlusOutlined } from '@ant-design/icons';
import { Button, Card, Form, Input, Modal, Space, Table, message } from 'antd';
import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { createScenarioSet, deleteScenarioSet, fetchScenarioSets } from '../../api/scenarioSet';
import { buildSimSetDetailPath } from '../../constants/simulation';
import { usePageQuery } from '../../hooks/usePageQuery';
import type { ScenarioSet, SimTaskType } from '../../types';
import CreateSimJobModal from './CreateSimJobModal';
import { formatDatetime } from '../TableEllipsisCell';

interface ScenarioSetsPanelProps {
  taskType: SimTaskType;
  projectId: string;
  allowCreate?: boolean;
}

export default function ScenarioSetsPanel({ taskType, projectId, allowCreate = true }: ScenarioSetsPanelProps) {
  const navigate = useNavigate();
  const [form] = Form.useForm();
  const [createForm] = Form.useForm();
  const [createOpen, setCreateOpen] = useState(false);
  const [createJobOpen, setCreateJobOpen] = useState(false);
  const [createJobSetIds, setCreateJobSetIds] = useState<string[]>([]);
  const [selectedRowKeys, setSelectedRowKeys] = useState<string[]>([]);
  const [setOptions, setSetOptions] = useState<{ value: string; label: string }[]>([]);
  const [nameFilter, setNameFilter] = useState('');

  const loader = useCallback(
    async (page: number, pageSize: number) => {
      return fetchScenarioSets({
        page,
        pageSize,
        taskType,
        name: nameFilter || undefined,
        projectKey: projectId,
      });
    },
    [taskType, projectId, nameFilter],
  );
  const { records, total, page, pageSize, loading, setPage, setPageSize, reload } =
    usePageQuery<ScenarioSet>(loader, [taskType, projectId, nameFilter]);

  useEffect(() => {
    void (async () => {
      const res = await fetchScenarioSets({
        page: 1,
        pageSize: 100,
        taskType,
        projectKey: projectId,
      });
      setSetOptions(res.records.map((set) => ({ value: set.id, label: set.name })));
    })();
  }, [taskType, projectId]);

  const onFilter = (values: { name?: string }) => {
    setNameFilter(values.name ?? '');
    setPage(1);
  };

  const openCreateJob = (setIds: string[]) => {
    setCreateJobSetIds(setIds);
    setCreateJobOpen(true);
  };

  const handleCreateSet = async () => {
    const values = await createForm.validateFields();
    const created = await createScenarioSet({
      taskType,
      sceneName: values.name,
      description: values.description,
      projectKey: projectId,
    });
    message.success('场景集已创建');
    setCreateOpen(false);
    reload();
    navigate(buildSimSetDetailPath(taskType, projectId, created.id));
  };

  const handleDeleteSet = (set: ScenarioSet) => {
    Modal.confirm({
      title: '删除场景集',
      content: `确认删除「${set.name}」？`,
      okType: 'danger',
      onOk: async () => {
        await deleteScenarioSet(set.id);
        message.success('场景集已删除');
        setSelectedRowKeys((keys) => keys.filter((key) => key !== set.id));
        reload();
      },
    });
  };

  return (
    <>
      <div className="page-header" style={{ marginTop: 0 }}>
        <span style={{ color: '#86909c', fontSize: 14 }}>
          先维护场景集，再基于场景集创建仿真任务
        </span>
        {allowCreate && (
          <Space size={12}>
            <Button
              type="primary"
              icon={<PlayCircleOutlined />}
              disabled={selectedRowKeys.length === 0}
              onClick={() => openCreateJob(selectedRowKeys)}
            >
              创建任务{selectedRowKeys.length > 0 ? ` (${selectedRowKeys.length})` : ''}
            </Button>
            <Button icon={<PlusOutlined />} onClick={() => setCreateOpen(true)}>
              新建场景集
            </Button>
          </Space>
        )}
      </div>


      <Card className="filter-card">
        <Form form={form} layout="inline" onFinish={onFilter}>
          <Form.Item label="场景集名称" name="name">
            <Input placeholder="请输入名称" style={{ width: 180 }} />
          </Form.Item>
          <Form.Item>
            <Button type="primary" htmlType="submit">筛选</Button>
          </Form.Item>
        </Form>
      </Card>

      <Card className="table-card" title={<span>共 {total} 个场景集</span>}>
        <Table<ScenarioSet>
          rowKey="id"
          size="small"
          tableLayout="fixed"
          loading={loading}
          dataSource={records}
          rowSelection={{
            selectedRowKeys,
            onChange: (keys) => setSelectedRowKeys(keys as string[]),
            columnWidth: 48,
          }}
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
            { title: 'ID', dataIndex: 'id', width: 72 },
            {
              title: '场景集名称',
              dataIndex: 'name',
              ellipsis: true,
              render: (name: string, record) => (
                <span
                  className="op-link"
                  onClick={() => navigate(buildSimSetDetailPath(record.taskType, projectId, record.id))}
                >
                  {name}
                </span>
              ),
            },
            { title: '场景数', dataIndex: 'sceneCount', width: 80, align: 'center' },
            {
              title: '更新时间',
              dataIndex: 'updatedAt',
              width: 150,
              ellipsis: true,
              render: (value: string) => (
                <span className="table-cell-nowrap" title={value}>
                  {formatDatetime(value)}
                </span>
              ),
            },
            {
              title: '操作',
              width: 220,
              render: (_, record) => (
                <Space size={0} wrap={false} className="table-actions">
                  <span
                    className="op-link"
                    onClick={() => navigate(buildSimSetDetailPath(record.taskType, projectId, record.id))}
                  >
                    详情
                  </span>
                  {allowCreate && (
                    <Button
                      type="link"
                      size="small"
                      className="op-link-primary"
                      onClick={() => openCreateJob([record.id])}
                    >
                      创建任务
                    </Button>
                  )}
                  <span className="op-link danger" onClick={() => handleDeleteSet(record)}>删除</span>
                </Space>
              ),
            },
          ]}
        />
      </Card>

      <Modal title="新建场景集" open={createOpen} onOk={handleCreateSet} onCancel={() => setCreateOpen(false)}>
        <Form form={createForm} layout="vertical">
          <Form.Item name="name" label="场景集名称" rules={[{ required: true }]}>
            <Input placeholder="输入场景集名称" />
          </Form.Item>
          <Form.Item name="description" label="描述">
            <Input.TextArea rows={3} placeholder="可选描述" />
          </Form.Item>
        </Form>
      </Modal>

      <CreateSimJobModal
        open={createJobOpen}
        taskType={taskType}
        projectId={projectId}
        setOptions={setOptions}
        initialSetIds={createJobSetIds}
        onCancel={() => setCreateJobOpen(false)}
      />
    </>
  );
}

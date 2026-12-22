import { AppstoreOutlined, PlusOutlined, RightOutlined, UnorderedListOutlined } from '@ant-design/icons';
import { Button, Card, Col, Empty, Form, Input, Modal, Radio, Row, Select, Space, Table, message } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import TaskTypeTabs from '../../components/sim/TaskTypeTabs';
import PageBreadcrumb from '../../components/PageBreadcrumb';
import { formatDatetime } from '../../components/TableEllipsisCell';
import {
  DEFAULT_TASK_TYPE,
  SIM_MENU_PATH,
  SIM_SIDEBAR_TYPES,
  TASK_TYPE_META,
  getSidebarLabel,
  isSimTaskType,
} from '../../constants/simulation';
import { useSimProjects, type SimProjectWithType } from '../../hooks/useSimProjects';
import type { SimTaskType } from '../../types';

type ProjectViewMode = 'card' | 'list';
type SortKey = 'createdAt' | 'updatedAt';
type SortOrder = 'ascend' | 'descend';

const VIEW_MODE_KEY = 'logsim.projectViewMode';

function readViewMode(): ProjectViewMode {
  try {
    const value = localStorage.getItem(VIEW_MODE_KEY);
    return value === 'card' ? 'card' : 'list';
  } catch {
    return 'list';
  }
}

function filterProjects(projects: SimProjectWithType[], keyword: string) {
  const q = keyword.trim().toLowerCase();
  if (!q) return projects;
  return projects.filter(
    (project) =>
      project.name.toLowerCase().includes(q) ||
      project.id.toLowerCase().includes(q) ||
      (project.description?.toLowerCase().includes(q) ?? false) ||
      TASK_TYPE_META[project.taskType].sidebarLabel.toLowerCase().includes(q),
  );
}

function sortProjects(
  projects: SimProjectWithType[],
  sortKey: SortKey | null,
  sortOrder: SortOrder | null,
) {
  if (!sortKey || !sortOrder) return projects;
  const factor = sortOrder === 'ascend' ? 1 : -1;
  return [...projects].sort((a, b) => {
    const left = a[sortKey] ?? '';
    const right = b[sortKey] ?? '';
    if (left === right) return 0;
    return left > right ? factor : -factor;
  });
}

export default function SimProjectsPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [createOpen, setCreateOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<SimProjectWithType | null>(null);
  const [saving, setSaving] = useState(false);
  const [keyword, setKeyword] = useState('');
  const [viewMode, setViewMode] = useState<ProjectViewMode>(readViewMode);
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [sort, setSort] = useState<{ key: SortKey; order: SortOrder } | null>({
    key: 'updatedAt',
    order: 'descend',
  });
  const sortClickTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [form] = Form.useForm<{ name: string; description?: string; taskType?: SimTaskType }>();
  const [editForm] = Form.useForm<{ name: string; description?: string }>();

  const taskTypeParam = searchParams.get('taskType');
  const activeTaskType = isSimTaskType(taskTypeParam) ? taskTypeParam : null;
  const { projects, createProject, renameProject, removeProject, canDeleteProject } =
    useSimProjects(activeTaskType);

  const filteredProjects = useMemo(
    () => sortProjects(filterProjects(projects, keyword), sort?.key ?? null, sort?.order ?? null),
    [projects, keyword, sort],
  );

  useEffect(() => () => {
    if (sortClickTimerRef.current) {
      clearTimeout(sortClickTimerRef.current);
    }
  }, []);

  const clearSort = () => {
    if (sortClickTimerRef.current) {
      clearTimeout(sortClickTimerRef.current);
      sortClickTimerRef.current = null;
    }
    setSort(null);
  };

  const scheduleSortClick = (field: SortKey) => {
    if (sortClickTimerRef.current) {
      clearTimeout(sortClickTimerRef.current);
    }
    sortClickTimerRef.current = setTimeout(() => {
      sortClickTimerRef.current = null;
      setSort((prev) => {
        if (prev?.key === field) {
          return { key: field, order: prev.order === 'ascend' ? 'descend' : 'ascend' };
        }
        return { key: field, order: 'descend' };
      });
    }, 220);
  };

  const sortHeaderCell = (field: SortKey) => ({
    onClick: () => scheduleSortClick(field),
    onDoubleClick: (event: MouseEvent) => {
      event.preventDefault();
      event.stopPropagation();
      clearSort();
    },
  });

  useEffect(() => {
    setSelectedKeys([]);
  }, [activeTaskType, keyword]);

  const displayProjects = filteredProjects;

  const getProjectCounts = (project: SimProjectWithType) => ({
    jobs: project.jobCount ?? 0,
    sets: project.setCount ?? 0,
  });

  const enterProject = (taskType: SimTaskType, projectId: string) => {
    navigate(`/sim/${taskType}/projects/${projectId}`);
  };

  const onViewModeChange = (mode: ProjectViewMode) => {
    setViewMode(mode);
    localStorage.setItem(VIEW_MODE_KEY, mode);
  };

  const handleCreate = async () => {
    try {
      const values = await form.validateFields();
      setSaving(true);
      const project = await createProject({
        ...values,
        taskType: values.taskType ?? activeTaskType ?? DEFAULT_TASK_TYPE,
      });
      message.success('项目已创建');
      setCreateOpen(false);
      form.resetFields();
      navigate(`/sim/${project.taskType}/projects/${project.id}`);
    } catch (e) {
      if (e instanceof Error && e.message !== 'Cancel') {
        message.error(e.message);
      }
    } finally {
      setSaving(false);
    }
  };

  const openEdit = (project: SimProjectWithType) => {
    setEditTarget(project);
    editForm.setFieldsValue({
      name: project.name,
      description: project.description,
    });
  };

  const handleEdit = async () => {
    if (!editTarget) return;
    try {
      const values = await editForm.validateFields();
      setSaving(true);
      await renameProject(editTarget, values);
      message.success('项目已更新');
      setEditTarget(null);
      editForm.resetFields();
    } catch (e) {
      if (e instanceof Error && e.message !== 'Cancel') {
        message.error(e.message);
      }
    } finally {
      setSaving(false);
    }
  };

  const confirmDelete = (project: SimProjectWithType) => {
    if (!canDeleteProject(project)) {
      message.warning(project.numericId ? '项目下仍有任务或场景集，无法删除' : '项目不存在');
      return;
    }
    Modal.confirm({
      title: '删除项目',
      content: `确认删除「${project.name}」？删除后不可恢复。`,
      okText: '删除',
      okButtonProps: { danger: true },
      cancelText: '取消',
      onOk: async () => {
        try {
          await removeProject(project);
          message.success('项目已删除');
        } catch (e) {
          message.error(e instanceof Error ? e.message : '删除失败');
        }
      },
    });
  };

  const handleBatchDelete = () => {
    const selected = displayProjects.filter((project) => selectedKeys.includes(`${project.taskType}:${project.id}`));
    if (selected.length === 0) {
      message.warning('请先选择要删除的项目');
      return;
    }
    const allowed = selected.filter((project) => canDeleteProject(project));
    const blocked = selected.length - allowed.length;
    if (allowed.length === 0) {
      message.warning('选中的项目无法删除（仍有任务或场景集）');
      return;
    }
    Modal.confirm({
      title: '批量删除项目',
      content: blocked > 0
        ? `将删除 ${allowed.length} 个项目；另有 ${blocked} 个项目已跳过。`
        : `确认删除选中的 ${allowed.length} 个项目？删除后不可恢复。`,
      okText: '删除',
      okButtonProps: { danger: true },
      cancelText: '取消',
      onOk: async () => {
        let removed = 0;
        for (const project of allowed) {
          try {
            await removeProject(project);
            removed += 1;
          } catch (e) {
            message.error(e instanceof Error ? e.message : '删除失败');
          }
        }
        setSelectedKeys([]);
        if (removed > 0) {
          message.success(`已删除 ${removed} 个项目`);
        }
      },
    });
  };

  const listColumns: ColumnsType<SimProjectWithType> = [
    {
      title: 'ID',
      width: 56,
      align: 'center',
      render: (_value, _record, index) => index + 1,
    },
    ...(!activeTaskType
      ? [{
          title: '类型',
          dataIndex: 'taskType',
          width: 96,
          render: (taskType: SimTaskType) => getSidebarLabel(taskType),
        } satisfies ColumnsType<SimProjectWithType>[number]]
      : []),
    {
      title: '项目名称',
      dataIndex: 'name',
      width: 160,
      ellipsis: true,
      render: (name: string, record) => (
        <span className="op-link" onClick={() => enterProject(record.taskType, record.id)}>{name}</span>
      ),
    },
    {
      title: '项目 ID',
      dataIndex: 'id',
      width: 150,
      ellipsis: true,
    },
    {
      title: '描述',
      dataIndex: 'description',
      width: 200,
      ellipsis: true,
      render: (desc?: string) => desc || '-',
    },
    {
      title: '任务数量',
      width: 88,
      align: 'right',
      render: (_value, record) => getProjectCounts(record).jobs,
    },
    {
      title: '场景集数量',
      width: 100,
      align: 'right',
      render: (_value, record) => getProjectCounts(record).sets,
    },
    {
      title: '创建时间',
      dataIndex: 'createdAt',
      width: 158,
      sorter: true,
      showSorterTooltip: { title: '单击切换排序，双击取消' },
      sortOrder: sort?.key === 'createdAt' ? sort.order : undefined,
      onHeaderCell: () => sortHeaderCell('createdAt'),
      render: (value?: string) => formatDatetime(value),
    },
    {
      title: '修改时间',
      dataIndex: 'updatedAt',
      width: 158,
      sorter: true,
      showSorterTooltip: { title: '单击切换排序，双击取消' },
      sortOrder: sort?.key === 'updatedAt' ? sort.order : undefined,
      onHeaderCell: () => sortHeaderCell('updatedAt'),
      render: (value?: string) => formatDatetime(value),
    },
    {
      title: '操作',
      width: 168,
      fixed: 'right',
      render: (_value, record) => (
        <Space size={8} onClick={(event) => event.stopPropagation()}>
          <span className="op-link" onClick={() => enterProject(record.taskType, record.id)}>进入</span>
          <span className="op-link" onClick={() => openEdit(record)}>编辑</span>
          <span className="op-link" onClick={() => confirmDelete(record)}>删除</span>
        </Space>
      ),
    },
  ];

  const breadcrumbItems = activeTaskType
    ? [
        { title: '仿真任务', path: SIM_MENU_PATH },
        { title: getSidebarLabel(activeTaskType) },
      ]
    : [{ title: '仿真任务' }];

  return (
    <div className="page-stack">
      <PageBreadcrumb items={breadcrumbItems} />

      <TaskTypeTabs
        activeTaskType={activeTaskType}
        mode="stay"
        extra={
          <Space>
            {viewMode === 'list' && (
              <Button danger disabled={selectedKeys.length === 0} onClick={handleBatchDelete}>
                批量删除
              </Button>
            )}
            <Button type="primary" icon={<PlusOutlined />} onClick={() => setCreateOpen(true)}>
              新建项目
            </Button>
          </Space>
        }
      />

      <Card className="filter-card project-toolbar">
        <Space wrap size="middle" style={{ width: '100%', justifyContent: 'space-between' }}>
          <Input.Search
            allowClear
            placeholder="搜索项目名称、描述或 ID"
            style={{ width: 280 }}
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            onSearch={setKeyword}
          />
          <Space>
            <span className="project-count">共 {displayProjects.length} 个项目</span>
            <Radio.Group
              value={viewMode}
              onChange={(e) => onViewModeChange(e.target.value as ProjectViewMode)}
              optionType="button"
              buttonStyle="solid"
            >
              <Radio.Button value="card">
                <AppstoreOutlined /> 卡片
              </Radio.Button>
              <Radio.Button value="list">
                <UnorderedListOutlined /> 列表
              </Radio.Button>
            </Radio.Group>
          </Space>
        </Space>
      </Card>

      {displayProjects.length === 0 ? (
        <Card>
          <Empty description={keyword ? '未找到匹配的项目' : '暂无项目'} />
        </Card>
      ) : viewMode === 'card' ? (
        <Row gutter={[16, 16]}>
          {displayProjects.map((project) => (
            <Col key={`${project.taskType}:${project.id}`} xs={24} sm={12} lg={8}>
              <Card
                className="project-card"
                hoverable
                onClick={() => enterProject(project.taskType, project.id)}
              >
                <div className="project-card-header">
                  <span className="project-card-icon" aria-hidden>
                    <RightOutlined />
                  </span>
                  <span className="project-card-name">{project.name}</span>
                </div>
                {!activeTaskType && (
                  <p className="project-card-desc">{getSidebarLabel(project.taskType)}</p>
                )}
                {project.description && (
                  <p className="project-card-desc">{project.description}</p>
                )}
                <p className="project-card-desc">
                  任务 {getProjectCounts(project).jobs} · 场景集 {getProjectCounts(project).sets}
                </p>
                <Space size={12} onClick={(event) => event.stopPropagation()}>
                  <span className="op-link" onClick={() => openEdit(project)}>编辑</span>
                  <span className="op-link" onClick={() => confirmDelete(project)}>删除</span>
                  <span className="project-card-action">进入项目 →</span>
                </Space>
              </Card>
            </Col>
          ))}
        </Row>
      ) : (
        <Card className="table-card project-list-card">
          <Table<SimProjectWithType>
            className="project-list-table"
            size="middle"
            tableLayout="fixed"
            scroll={{ x: 1100 }}
            rowKey={(record) => `${record.taskType}:${record.id}`}
            dataSource={displayProjects}
            pagination={false}
            columns={listColumns}
            rowSelection={{
              selectedRowKeys: selectedKeys,
              onChange: (keys) => setSelectedKeys(keys.map(String)),
            }}
          />
        </Card>
      )}

      <Modal
        title="新建项目"
        open={createOpen}
        confirmLoading={saving}
        onOk={handleCreate}
        onCancel={() => {
          setCreateOpen(false);
          form.resetFields();
        }}
        okText="创建"
        cancelText="取消"
      >
        <Form
          form={form}
          layout="vertical"
          style={{ marginTop: 8 }}
          initialValues={{ taskType: activeTaskType ?? DEFAULT_TASK_TYPE }}
        >
          {!activeTaskType && (
            <Form.Item
              name="taskType"
              label="任务类型"
              rules={[{ required: true, message: '请选择任务类型' }]}
            >
              <Select
                options={SIM_SIDEBAR_TYPES.map((taskType) => ({
                  value: taskType,
                  label: TASK_TYPE_META[taskType].sidebarLabel,
                }))}
              />
            </Form.Item>
          )}
          <Form.Item
            name="name"
            label="项目名称"
            rules={[{ required: true, message: '请输入项目名称' }]}
          >
            <Input placeholder="如 城区规控专项" maxLength={64} />
          </Form.Item>
          <Form.Item name="description" label="项目描述">
            <Input.TextArea rows={3} placeholder="可选，简要说明项目用途" maxLength={200} />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title="编辑项目"
        open={Boolean(editTarget)}
        confirmLoading={saving}
        onOk={handleEdit}
        onCancel={() => {
          setEditTarget(null);
          editForm.resetFields();
        }}
        okText="保存"
        cancelText="取消"
      >
        <Form form={editForm} layout="vertical" style={{ marginTop: 8 }}>
          <Form.Item
            name="name"
            label="项目名称"
            rules={[{ required: true, message: '请输入项目名称' }]}
          >
            <Input placeholder="请输入新的项目名称" maxLength={64} />
          </Form.Item>
          <Form.Item name="description" label="项目描述">
            <Input.TextArea rows={3} placeholder="可选，简要说明项目用途" maxLength={200} />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
}

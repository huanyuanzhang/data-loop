import {
  Button,
  Card,
  Form,
  Input,
  Modal,
  Progress,
  Select,
  Space,
  Table,
  Tag,
  Tooltip,
  Upload,
  message,
} from 'antd';
import type { UploadFile, UploadProps } from 'antd/es/upload/interface';
import { useEffect, useState } from 'react';
import PageBreadcrumb from '../../components/PageBreadcrumb';
import TableEllipsisCell, { formatDatetime } from '../../components/TableEllipsisCell';
import { fetchAlgoVersions, uploadAlgoPackage } from '../../api/algoVersion';
import {
  DEFAULT_TASK_TYPE,
  PLATFORM_ALGO_TYPE_OPTIONS,
  TASK_TYPE_META,
  isSimTaskType,
} from '../../constants/simulation';
import type { AlgoVersion, SimTaskType } from '../../types';

const { Dragger } = Upload;

const ALGO_TYPE_OPTIONS = PLATFORM_ALGO_TYPE_OPTIONS.map((o) => ({
  value: o.value,
  label: TASK_TYPE_META[o.value].label.replace(/仿真$/, '').replace(/\s*回灌$/, '') || o.label,
}));

function algoTypeLabel(algoType?: string) {
  if (!algoType) return '-';
  if (isSimTaskType(algoType)) {
    const label = TASK_TYPE_META[algoType].label;
    return label.replace(/仿真$/, '').replace(/\s*回灌$/, '') || label;
  }
  return algoType;
}

function algoTypeColor(algoType?: string) {
  if (algoType && isSimTaskType(algoType)) {
    return TASK_TYPE_META[algoType].color;
  }
  return 'default';
}

function formatBytes(n?: number) {
  if (n == null || Number.isNaN(n)) return '-';
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  return `${(n / 1024 ** 3).toFixed(2)} GB`;
}

function isTarGz(file: File | UploadFile) {
  const name = (file.name || '').toLowerCase();
  return name.endsWith('.tar.gz') || name.endsWith('.tgz');
}

export default function AlgoVersionsPage() {
  const [form] = Form.useForm();
  const [uploadForm] = Form.useForm();
  const [allData, setAllData] = useState<AlgoVersion[]>([]);
  const [data, setData] = useState<AlgoVersion[]>([]);
  const [loading, setLoading] = useState(false);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadPercent, setUploadPercent] = useState(0);
  const [fileList, setFileList] = useState<UploadFile[]>([]);

  const load = async () => {
    setLoading(true);
    try {
      const versions = await fetchAlgoVersions();
      setAllData(versions);
      const filters = form.getFieldsValue() as { name?: string; algoType?: string };
      setData(applyFilter(versions, filters));
    } catch {
      setAllData([]);
      setData([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const applyFilter = (
    versions: AlgoVersion[],
    values: { name?: string; algoType?: string },
  ) =>
    versions.filter((item) => {
      if (values.name && !item.name.includes(values.name)) return false;
      if (values.algoType && item.algoType !== values.algoType) return false;
      return true;
    });

  const onFilter = (values: { name?: string; algoType?: string }) => {
    setData(applyFilter(allData, values));
  };

  const openUpload = () => {
    uploadForm.resetFields();
    uploadForm.setFieldsValue({ algoType: DEFAULT_TASK_TYPE });
    setFileList([]);
    setUploadOpen(true);
  };

  const uploadProps: UploadProps = {
    multiple: false,
    maxCount: 1,
    fileList,
    beforeUpload: (file) => {
      if (!isTarGz(file)) {
        message.error('请上传模型整包 .tar.gz / .tgz');
        return Upload.LIST_IGNORE;
      }
      setFileList([file]);
      return false;
    },
    onRemove: () => {
      setFileList([]);
    },
  };

  const submitUpload = async () => {
    const values = await uploadForm.validateFields();
    const file = fileList[0]?.originFileObj || (fileList[0] as unknown as File);
    if (!file || !(file instanceof File)) {
      message.error('请选择模型文件');
      return;
    }
    setUploading(true);
    setUploadPercent(0);
    try {
      await uploadAlgoPackage(
        file,
        {
          name: values.name,
          algoType: values.algoType as SimTaskType,
          branch: values.branch,
          commitHash: values.commitHash,
          image: values.image,
        },
        setUploadPercent,
      );
      message.success('模型上传成功');
      setUploadOpen(false);
      uploadForm.resetFields();
      setFileList([]);
      await load();
    } catch (e) {
      message.error(e instanceof Error ? e.message : '上传失败');
    } finally {
      setUploading(false);
      setUploadPercent(0);
    }
  };

  return (
    <div className="page-stack">
      <PageBreadcrumb items={[{ title: '平台配置' }, { title: '算法接入' }]} />

      <div className="page-header">
        <div>
          <div className="page-title" style={{ marginBottom: 4 }}>算法接入</div>
          <span style={{ color: 'rgba(0,0,0,0.45)' }}>
            按算法类型注册模型；创建仿真任务时可选用，板卡缺包时会自动下发
          </span>
        </div>
        <Button type="primary" onClick={openUpload}>
          上传模型
        </Button>
      </div>

      <Card className="filter-card">
        <Form form={form} layout="inline" onFinish={onFilter}>
          <Form.Item label="模型名称" name="name">
            <Input placeholder="如 planning-v2.x" style={{ width: 200 }} allowClear />
          </Form.Item>
          <Form.Item label="算法类型" name="algoType">
            <Select
              allowClear
              placeholder="全部"
              style={{ width: 160 }}
              options={ALGO_TYPE_OPTIONS}
            />
          </Form.Item>
          <Form.Item>
            <Button type="primary" htmlType="submit">筛选</Button>
          </Form.Item>
        </Form>
      </Card>

      <Card className="table-card" title={<span>共 {data.length} 个模型</span>}>
        <Table<AlgoVersion>
          className="scrollable-data-table"
          rowKey="id"
          size="middle"
          loading={loading}
          dataSource={data}
          scroll={{ x: 1500 }}
          pagination={{ pageSize: 10, showSizeChanger: true, showTotal: (t) => `共 ${t} 条` }}
          columns={[
            {
              title: '模型名称',
              dataIndex: 'name',
              width: 168,
              fixed: 'left',
              ellipsis: true,
              render: (value: string) => <TableEllipsisCell text={value} />,
            },
            {
              title: '算法类型',
              dataIndex: 'algoType',
              width: 120,
              render: (v?: string) => (
                <Tag color={algoTypeColor(v)} bordered={false}>
                  {algoTypeLabel(v)}
                </Tag>
              ),
            },
            {
              title: '模型包',
              key: 'package',
              width: 100,
              render: (_, row) =>
                row.packageBosUri ? (
                  <Tag color="success" bordered={false}>已上传</Tag>
                ) : (
                  <Tag bordered={false}>未上传</Tag>
                ),
            },
            {
              title: '大小',
              dataIndex: 'packageSizeBytes',
              width: 100,
              render: (v?: number) => formatBytes(v),
            },
            {
              title: 'SHA256',
              dataIndex: 'packageSha256',
              width: 120,
              ellipsis: true,
              render: (value?: string) => (
                <TableEllipsisCell text={value ? `${value.slice(0, 12)}…` : '-'} />
              ),
            },
            {
              title: 'BOS URI',
              dataIndex: 'packageBosUri',
              width: 220,
              ellipsis: true,
              render: (value?: string) => <TableEllipsisCell text={value || '-'} />,
            },
            {
              title: '分支',
              dataIndex: 'branch',
              width: 120,
              ellipsis: true,
              render: (value: string) => <TableEllipsisCell text={value || '-'} />,
            },
            {
              title: 'Commit',
              dataIndex: 'commit',
              width: 100,
              ellipsis: true,
              render: (value: string) => <TableEllipsisCell text={value || '-'} />,
            },
            {
              title: '状态',
              dataIndex: 'status',
              width: 100,
              render: (status: string) => (
                <Tag color={status === 'ACTIVE' ? 'success' : 'default'} bordered={false}>
                  {status === 'ACTIVE' ? '活跃' : '已弃用'}
                </Tag>
              ),
            },
            {
              title: '更新时间',
              dataIndex: 'updatedAt',
              width: 148,
              render: (value: string) => (
                <Tooltip title={value} placement="topLeft">
                  <span className="table-ellipsis-cell">{formatDatetime(value)}</span>
                </Tooltip>
              ),
            },
          ]}
        />
      </Card>

      <Modal
        title="上传模型"
        open={uploadOpen}
        onCancel={() => !uploading && setUploadOpen(false)}
        onOk={() => void submitUpload()}
        okText="上传"
        confirmLoading={uploading}
        destroyOnClose
        width={560}
      >
        <Form form={uploadForm} layout="vertical">
          <Form.Item
            name="algoType"
            label="算法类型"
            rules={[{ required: true, message: '请选择算法类型' }]}
          >
            <Select options={ALGO_TYPE_OPTIONS} placeholder="请选择" />
          </Form.Item>
          <Form.Item name="name" label="模型名称" rules={[{ required: true, message: '请输入模型名称' }]}>
            <Input placeholder="如 ipts-20260727" />
          </Form.Item>
          <Form.Item name="branch" label="分支">
            <Input placeholder="可选" />
          </Form.Item>
          <Form.Item name="commitHash" label="Commit">
            <Input placeholder="可选" />
          </Form.Item>
          <Form.Item name="image" label="镜像/制品标记">
            <Input placeholder="可选" />
          </Form.Item>
          <Form.Item label="模型整包 (.tar.gz)" required>
            <Dragger {...uploadProps} disabled={uploading}>
              <p>点击或拖拽上传模型整包 tar.gz</p>
            </Dragger>
          </Form.Item>
          {uploading && <Progress percent={uploadPercent} />}
        </Form>
        <Space style={{ marginTop: 8 }}>
          <span style={{ color: 'rgba(0,0,0,0.45)', fontSize: 12 }}>
            上传后存入 BOS；创建仿真任务时可按算法类型选用，板卡缺包时会自动下发并切换。
          </span>
        </Space>
      </Modal>
    </div>
  );
}

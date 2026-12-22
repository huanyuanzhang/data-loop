import { InboxOutlined, PlusOutlined, ReloadOutlined } from '@ant-design/icons';
import {
  App,
  Button,
  Form,
  Input,
  Modal,
  Progress,
  Space,
  Table,
  Tag,
  Typography,
  Upload,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import type { UploadFile, UploadProps } from 'antd/es/upload/interface';
import { useCallback, useMemo, useState } from 'react';
import {
  createHbmModel,
  deleteHbmModel,
  fetchHbmModels,
  replaceHbmBundle,
  updateHbmModel,
  uploadHbmBundle,
} from '../../api/onnxReplay';
import TableEllipsisCell, { formatDatetime } from '../../components/TableEllipsisCell';
import { usePageQuery } from '../../hooks/usePageQuery';
import type { HbmModel } from '../../types/onnxReplay';

const { Text } = Typography;

const { Dragger } = Upload;
const PAGE_SIZE_OPTIONS = [10, 20, 50, 100];
const HBM_BOS_URI_PREFIX = 'bos:/adc-data-process-prod/models/hbm/{bundleId}/';

interface HbmFormValues {
  name: string;
  version: string;
  calibNote?: string;
  lodAppVersion?: string;
  description?: string;
}

function fileNameOf(file: File | UploadFile) {
  return ('name' in file ? file.name : '') || '';
}

function isHbmFile(file: File | UploadFile) {
  return fileNameOf(file).toLowerCase().endsWith('.hbm');
}

function isJsonFile(file: File | UploadFile) {
  return fileNameOf(file).toLowerCase().endsWith('.json');
}

function pickOriginFile(list: UploadFile[]) {
  return (list[0]?.originFileObj as File | undefined) ?? undefined;
}

function hasCompleteBundle(record: HbmModel) {
  return Boolean(record.modelUri && record.configUri && record.lodAppUri && record.bundleSha256);
}

export default function HbmModelsPanel() {
  const { message } = App.useApp();
  const [form] = Form.useForm<HbmFormValues>();
  const [editForm] = Form.useForm<HbmFormValues>();
  const [keywordInput, setKeywordInput] = useState('');
  const [keyword, setKeyword] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [editingModel, setEditingModel] = useState<HbmModel>();
  const [submitting, setSubmitting] = useState(false);
  const [editSubmitting, setEditSubmitting] = useState(false);
  const [bundleModalOpen, setBundleModalOpen] = useState(false);
  const [bundleTarget, setBundleTarget] = useState<HbmModel>();
  const [bundleSubmitting, setBundleSubmitting] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadPercent, setUploadPercent] = useState(0);
  const [hbmFiles, setHbmFiles] = useState<UploadFile[]>([]);
  const [configFiles, setConfigFiles] = useState<UploadFile[]>([]);
  const [lodAppFiles, setLodAppFiles] = useState<UploadFile[]>([]);

  const loader = useCallback(
    (page: number, pageSize: number) =>
      fetchHbmModels({ page, pageSize, keyword: keyword || undefined }),
    [keyword],
  );
  const { records, total, page, pageSize, loading, setPage, setPageSize, reload } =
    usePageQuery<HbmModel>(loader, [keyword]);

  const resetModal = () => {
    form.resetFields();
    setHbmFiles([]);
    setConfigFiles([]);
    setLodAppFiles([]);
    setUploadPercent(0);
    setUploading(false);
  };

  const pickProps = (
    accept: string,
    fileList: UploadFile[],
    setList: (files: UploadFile[]) => void,
    validate: (file: File) => string | null,
    onPicked?: (file: File) => void,
  ): UploadProps => ({
    accept,
    maxCount: 1,
    fileList,
    beforeUpload: (file) => {
      const error = validate(file);
      if (error) {
        message.error(error);
        return Upload.LIST_IGNORE;
      }
      setList([{ uid: '-1', name: file.name, status: 'done', originFileObj: file }]);
      onPicked?.(file);
      return false;
    },
    onRemove: () => {
      setList([]);
    },
  });

  const submit = async () => {
    const values = await form.validateFields();
    const hbmFile = pickOriginFile(hbmFiles);
    const configFile = pickOriginFile(configFiles);
    const lodAppFile = pickOriginFile(lodAppFiles);
    if (!hbmFile || !configFile || !lodAppFile) {
      message.error('请同时选择模型文件、配置文件和回灌程序');
      return;
    }
    setSubmitting(true);
    setUploading(true);
    setUploadPercent(0);
    try {
      const uploaded = await uploadHbmBundle(hbmFile, configFile, lodAppFile, setUploadPercent);
      await createHbmModel({
        name: values.name,
        version: values.version,
        modelUri: uploaded.modelUri,
        configUri: uploaded.configUri,
        lodAppUri: uploaded.lodAppUri,
        bundlePrefix: uploaded.bundlePrefix,
        bundleSha256: uploaded.bundleSha256,
        calibNote: values.calibNote,
        lodAppVersion: values.lodAppVersion,
        description: values.description,
      });
      message.success('HBM 模型包已上传并注册');
      setModalOpen(false);
      resetModal();
      await reload();
    } catch (error) {
      message.error(error instanceof Error ? error.message : '注册失败');
    } finally {
      setUploading(false);
      setSubmitting(false);
    }
  };

  const submitEdit = async () => {
    if (!editingModel) return;
    const values = await editForm.validateFields();
    setEditSubmitting(true);
    try {
      await updateHbmModel(editingModel.id, {
        name: values.name,
        version: values.version,
        modelUri: editingModel.modelUri,
        configUri: editingModel.configUri ?? undefined,
        lodAppUri: editingModel.lodAppUri ?? undefined,
        bundlePrefix: editingModel.bundlePrefix ?? undefined,
        bundleSha256: editingModel.bundleSha256 ?? undefined,
        calibNote: values.calibNote,
        lodAppVersion: values.lodAppVersion,
        description: values.description,
      });
      message.success('HBM 模型已更新');
      setEditModalOpen(false);
      await reload();
    } catch (error) {
      message.error(error instanceof Error ? error.message : '更新失败');
    } finally {
      setEditSubmitting(false);
    }
  };

  const openEdit = (record: HbmModel) => {
    setEditingModel(record);
    editForm.setFieldsValue({
      name: record.name,
      version: record.version,
      calibNote: record.calibNote ?? undefined,
      lodAppVersion: record.lodAppVersion ?? undefined,
      description: record.description ?? undefined,
    });
    setEditModalOpen(true);
  };

  const openBundleRepair = (record: HbmModel) => {
    setBundleTarget(record);
    setHbmFiles([]);
    setConfigFiles([]);
    setLodAppFiles([]);
    setUploadPercent(0);
    setBundleModalOpen(true);
  };

  const submitBundleRepair = async () => {
    if (!bundleTarget) return;
    const hbmFile = pickOriginFile(hbmFiles);
    const configFile = pickOriginFile(configFiles);
    const lodAppFile = pickOriginFile(lodAppFiles);
    if (!hbmFile || !configFile || !lodAppFile) {
      message.error('请同时选择模型文件、配置文件和回灌程序');
      return;
    }
    setBundleSubmitting(true);
    setUploading(true);
    setUploadPercent(0);
    try {
      await replaceHbmBundle(bundleTarget.id, hbmFile, configFile, lodAppFile, setUploadPercent);
      message.success('运行包已补传');
      setBundleModalOpen(false);
      await reload();
    } catch (error) {
      message.error(error instanceof Error ? error.message : '补传失败');
    } finally {
      setUploading(false);
      setBundleSubmitting(false);
    }
  };

  const handleDelete = (record: HbmModel) => {
    Modal.confirm({
      title: '删除 HBM 模型',
      content: `确认删除「${record.name}」？已被回灌任务引用时无法删除。`,
      okType: 'danger',
      onOk: async () => {
        await deleteHbmModel(record.id);
        message.success('已删除');
        await reload();
      },
    });
  };

  const columns: ColumnsType<HbmModel> = useMemo(
    () => [
      {
        title: '模型名称',
        dataIndex: 'name',
        width: '18%',
        render: (_, record) => (
          <div className="onnx-model-name-cell">
            <div className="table-ellipsis-cell" title={record.name}>
              {record.name}
            </div>
            <Text type="secondary" ellipsis>
              {record.description?.trim() || '暂无描述'}
            </Text>
          </div>
        ),
      },
      {
        title: '版本',
        dataIndex: 'version',
        width: '12%',
        ellipsis: true,
        render: (value: string) => <TableEllipsisCell text={value} />,
      },
      {
        title: '运行包',
        key: 'bundle',
        width: '12%',
        render: (_, record) =>
          hasCompleteBundle(record) ? (
            <Tag color="success">完整</Tag>
          ) : (
            <Tag color="warning">缺包</Tag>
          ),
      },
      {
        title: '程序版本',
        dataIndex: 'lodAppVersion',
        width: '10%',
        ellipsis: true,
        render: (value?: string | null) => <TableEllipsisCell text={value} />,
      },
      {
        title: '模型地址',
        dataIndex: 'modelUri',
        width: '24%',
        ellipsis: true,
        render: (value?: string) => <TableEllipsisCell text={value} />,
      },
      {
        title: '注册时间',
        dataIndex: 'createdAt',
        width: '12%',
        render: (value?: string) => formatDatetime(value),
      },
      {
        title: '操作',
        key: 'actions',
        width: '12%',
        render: (_, record) => (
          <Space size={0}>
            {!hasCompleteBundle(record) ? (
              <Button type="link" size="small" onClick={() => openBundleRepair(record)}>
                补传
              </Button>
            ) : null}
            <Button type="link" size="small" onClick={() => openEdit(record)}>
              编辑
            </Button>
            <Button type="link" size="small" danger onClick={() => handleDelete(record)}>
              删除
            </Button>
          </Space>
        ),
      },
    ],
    [],
  );

  return (
    <>
      <div className="onnx-model-vault__toolbar">
        <Input.Search
          className="onnx-replay-toolbar__search"
          value={keywordInput}
          allowClear
          placeholder="搜索名称或版本"
          onChange={(event) => setKeywordInput(event.target.value)}
          onSearch={(value) => {
            setPage(1);
            setKeyword(value.trim());
          }}
        />
        <Space>
          <Button icon={<ReloadOutlined />} onClick={() => void reload()}>
            刷新
          </Button>
          <Button
            type="primary"
            icon={<PlusOutlined />}
            onClick={() => {
              resetModal();
              setModalOpen(true);
            }}
          >
            上传 HBM
          </Button>
        </Space>
      </div>
      <Table<HbmModel>
        className="onnx-model-table scrollable-data-table"
        rowKey="id"
        loading={loading}
        columns={columns}
        dataSource={records}
        tableLayout="fixed"
        locale={{ emptyText: '还没有 HBM 模型' }}
        pagination={{
          current: page,
          pageSize,
          total,
          showSizeChanger: true,
          pageSizeOptions: PAGE_SIZE_OPTIONS,
          showTotal: (count) => `共 ${count} 条`,
          onChange: (nextPage, nextPageSize) => {
            if (nextPageSize !== pageSize) {
              setPage(1);
              setPageSize(nextPageSize);
              return;
            }
            setPage(nextPage);
          },
        }}
      />

      <Modal
        title="上传并注册 HBM 包"
        open={modalOpen}
        confirmLoading={submitting}
        destroyOnHidden
        okText="上传并注册"
        okButtonProps={{ disabled: uploading }}
        onOk={() => void submit()}
        onCancel={() => {
          setModalOpen(false);
          resetModal();
        }}
      >
        <Form form={form} layout="vertical" preserve={false}>
          <Form.Item
            label="模型文件"
            required
            extra={`模型、配置、回灌程序会一起上传到 ${HBM_BOS_URI_PREFIX}`}
          >
            <Dragger
              {...pickProps('.hbm,application/octet-stream', hbmFiles, setHbmFiles, (file) =>
                isHbmFile(file) ? null : '仅支持 .hbm 模型文件',
                (file) => {
                  const base = file.name.replace(/\.hbm$/i, '');
                  form.setFieldsValue({
                    name: form.getFieldValue('name') || base,
                    version: form.getFieldValue('version') || base,
                  });
                },
              )}
              disabled={uploading}
            >
              <p className="ant-upload-drag-icon">
                <InboxOutlined />
              </p>
              <p className="ant-upload-text">点击或拖拽上传模型文件（.hbm）</p>
            </Dragger>
          </Form.Item>
          <Form.Item label="配置文件" required extra="JSON 格式，例如感知 LOD 配置">
            <Dragger
              {...pickProps('.json,application/json', configFiles, setConfigFiles, (file) =>
                isJsonFile(file) ? null : '请上传 JSON 配置文件',
              )}
              disabled={uploading}
            >
              <p className="ant-upload-text">点击或拖拽上传配置文件（.json）</p>
            </Dragger>
          </Form.Item>
          <Form.Item label="回灌程序" required extra="板端可执行文件">
            <Dragger
              {...pickProps('', lodAppFiles, setLodAppFiles, (file) =>
                isHbmFile(file) || isJsonFile(file) ? '回灌程序必须是可执行文件' : null,
              )}
              disabled={uploading}
            >
              <p className="ant-upload-text">点击或拖拽上传回灌程序</p>
            </Dragger>
          </Form.Item>
          {(uploading || uploadPercent > 0) && (
            <Progress percent={uploadPercent} status={uploading ? 'active' : 'success'} />
          )}
          <Form.Item name="name" label="名称" rules={[{ required: true, whitespace: true }]}>
            <Input maxLength={120} />
          </Form.Item>
          <Form.Item name="version" label="版本" rules={[{ required: true, whitespace: true }]}>
            <Input maxLength={120} />
          </Form.Item>
          <Form.Item name="lodAppVersion" label="程序版本备注">
            <Input placeholder="可选，仅作展示" />
          </Form.Item>
          <Form.Item name="calibNote" label="标定说明">
            <Input.TextArea rows={2} maxLength={500} />
          </Form.Item>
          <Form.Item name="description" label="描述">
            <Input.TextArea rows={2} maxLength={500} />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title="编辑 HBM"
        open={editModalOpen}
        confirmLoading={editSubmitting}
        destroyOnHidden
        okText="保存"
        onOk={() => void submitEdit()}
        onCancel={() => setEditModalOpen(false)}
      >
        <Form form={editForm} layout="vertical" preserve={false}>
          <Form.Item name="name" label="名称" rules={[{ required: true, whitespace: true }]}>
            <Input maxLength={120} />
          </Form.Item>
          <Form.Item name="version" label="版本" rules={[{ required: true, whitespace: true }]}>
            <Input maxLength={120} />
          </Form.Item>
          <Form.Item name="lodAppVersion" label="程序版本备注">
            <Input />
          </Form.Item>
          <Form.Item name="calibNote" label="标定说明">
            <Input.TextArea rows={2} />
          </Form.Item>
          <Form.Item name="description" label="描述">
            <Input.TextArea rows={2} />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title={bundleTarget ? `补传运行包 · ${bundleTarget.name}` : '补传运行包'}
        open={bundleModalOpen}
        confirmLoading={bundleSubmitting}
        destroyOnHidden
        okText="上传"
        okButtonProps={{ disabled: uploading }}
        onOk={() => void submitBundleRepair()}
        onCancel={() => setBundleModalOpen(false)}
      >
        <Text type="secondary">模型文件、配置文件和回灌程序会上传到同一目录，并覆盖该模型当前运行包。</Text>
        <div style={{ marginTop: 12 }}>
          <Dragger
            {...pickProps('.hbm,application/octet-stream', hbmFiles, setHbmFiles, (file) =>
              isHbmFile(file) ? null : '仅支持 .hbm 模型文件',
            )}
            disabled={uploading}
          >
            <p className="ant-upload-text">模型文件（.hbm）</p>
          </Dragger>
        </div>
        <div style={{ marginTop: 12 }}>
          <Dragger
            {...pickProps('.json,application/json', configFiles, setConfigFiles, (file) =>
              isJsonFile(file) ? null : '请上传 JSON 配置文件',
            )}
            disabled={uploading}
          >
            <p className="ant-upload-text">配置文件（.json）</p>
          </Dragger>
        </div>
        <div style={{ marginTop: 12 }}>
          <Dragger
            {...pickProps('', lodAppFiles, setLodAppFiles, (file) =>
              isHbmFile(file) || isJsonFile(file) ? '回灌程序必须是可执行文件' : null,
            )}
            disabled={uploading}
          >
            <p className="ant-upload-text">回灌程序</p>
          </Dragger>
        </div>
        {(uploading || uploadPercent > 0) && (
          <Progress
            style={{ marginTop: 12 }}
            percent={uploadPercent}
            status={uploading ? 'active' : 'success'}
          />
        )}
      </Modal>
    </>
  );
}

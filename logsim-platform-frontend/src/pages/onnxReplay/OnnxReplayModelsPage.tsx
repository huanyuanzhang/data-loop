import { InboxOutlined, PlusOutlined, ReloadOutlined, ThunderboltOutlined } from '@ant-design/icons';
import {
  App,
  AutoComplete,
  Button,
  Checkbox,
  Form,
  Input,
  Modal,
  Select,
  Space,
  Tag,
  Table,
  Tooltip,
  Typography,
  Upload,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import type { UploadFile, UploadProps } from 'antd/es/upload/interface';
import { useCallback, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  createOnnxReplayModel,
  createOnnxReplayModelArtifact,
  checkReplayModelArtifact,
  deleteOnnxReplayModel,
  deleteOnnxReplayModelArtifact,
  fetchOnnxReplayModels,
  updateOnnxReplayModel,
  uploadHbmBundle,
  uploadReplayModelArtifact,
} from '../../api/onnxReplay';
import PageBreadcrumb from '../../components/PageBreadcrumb';
import TableEllipsisCell, { formatDatetime } from '../../components/TableEllipsisCell';
import { useOnnxReplayConfigs } from '../../hooks/useOnnxReplayConfigs';
import { usePageQuery } from '../../hooks/usePageQuery';
import type {
  CreateModelRequest,
  CreateModelArtifactRequest,
  ModelArtifact,
  ModelVersion,
  ReplayConfigConstant,
  UpdateModelRequest,
  UploadedHbmBundle,
} from '../../types/onnxReplay';
import { getModelCategory, MODEL_CATEGORY_OPTIONS } from '../../utils/modelCategory';

const { Text } = Typography;
const PAGE_SIZE_OPTIONS = [10, 20, 50, 100];

type ModelFilter = string;
type ArtifactType = ModelArtifact['replayType'];
const ARTIFACT_TYPES: ArtifactType[] = ['ONNX', 'BC', 'HBM'];
const DEFAULT_CONFIG_KEY = '__CONTAINER_DEFAULT__';
type ArtifactFormValues = CreateModelArtifactRequest & Partial<UploadedHbmBundle>;

function originFile(files: UploadFile[]) {
  return files[0]?.originFileObj as File | undefined;
}

function parseModelType(raw: string | null): ModelFilter {
  return raw?.trim() || 'ALL';
}

function artifactsOf(record: ModelVersion, replayType: ModelArtifact['replayType']) {
  const artifacts = record.artifacts?.filter((item) => item.replayType === replayType) ?? [];
  if (artifacts.length) {
    return [...artifacts].sort((left, right) =>
      (right.createdAt ?? '').localeCompare(left.createdAt ?? ''),
    );
  }
  const uri = replayType === 'ONNX' ? record.modelUri : replayType === 'BC' ? record.bcModelUri : undefined;
  return uri ? [{
    id: `${record.id}-${replayType}`,
    replayType,
    uri,
    configPath: record.configPath,
    useContainerDefault: !record.configPath,
    createdAt: record.createdAt,
  }] : [];
}

function configsOf(record: ModelVersion, configs: ReplayConfigConstant[]) {
  // YAML bindings belong to the model version. Artifact rows only reference a binding;
  // deleting an artifact must never make a YAML configuration disappear from the UI.
  const paths = [...new Set(record.configPaths ?? [])];
  return paths.map((configPath) => configPath === DEFAULT_CONFIG_KEY ? {
    id: DEFAULT_CONFIG_KEY, name: '无 YAML 配置', configPath: '', description: '使用镜像内置默认配置', enabled: true, sortOrder: -1,
  } : configs.find((config) => config.configPath === configPath) ?? {
    id: configPath, name: configPath, configPath, description: undefined, enabled: true, sortOrder: 0,
  });
}

function configLabel(config: ReplayConfigConstant) {
  return config.id === DEFAULT_CONFIG_KEY ? '无 YAML 配置' : config.configPath;
}

function artifactMatchesConfig(artifact: ModelArtifact, configKey: string, configPath?: string) {
  if (configKey === DEFAULT_CONFIG_KEY) {
    return artifact.useContainerDefault ?? !artifact.configPath;
  }
  return artifact.configPath === configPath;
}

function firstArtifactType(record: ModelVersion, configKey: string, configPath?: string): ArtifactType | undefined {
  return ARTIFACT_TYPES.find((type) => artifactsOf(record, type)
    .some((artifact) => artifactMatchesConfig(artifact, configKey, configPath)));
}

export default function OnnxReplayModelsPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const modelType = parseModelType(searchParams.get('category'));
  const { message } = App.useApp();
  const [form] = Form.useForm<CreateModelRequest>();
  const [editForm] = Form.useForm<UpdateModelRequest>();
  const [artifactForm] = Form.useForm<ArtifactFormValues>();
  const { configs, loading: configsLoading } = useOnnxReplayConfigs(false);
  const [keywordInput, setKeywordInput] = useState('');
  const [keyword, setKeyword] = useState('');
  const [artifactFilter, setArtifactFilter] = useState<ArtifactType>();
  const [modalOpen, setModalOpen] = useState(false);
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [editingModel, setEditingModel] = useState<ModelVersion>();
  const [detailModel, setDetailModel] = useState<ModelVersion>();
  const [artifactModel, setArtifactModel] = useState<ModelVersion>();
  const [artifactCreateType, setArtifactCreateType] = useState<ArtifactType>('ONNX');
  const [artifactFileList, setArtifactFileList] = useState<UploadFile[]>([]);
  const [hbmConfigFiles, setHbmConfigFiles] = useState<UploadFile[]>([]);
  const [hbmLodAppFiles, setHbmLodAppFiles] = useState<UploadFile[]>([]);
  const [managingArtifacts, setManagingArtifacts] = useState(false);
  const [selectedArtifactIds, setSelectedArtifactIds] = useState<string[]>([]);
  const [selectedConfigKey, setSelectedConfigKey] = useState(DEFAULT_CONFIG_KEY);
  const [selectedArtifactType, setSelectedArtifactType] = useState<ArtifactType>();
  const [submitting, setSubmitting] = useState(false);
  const [editSubmitting, setEditSubmitting] = useState(false);
  const [uploading, setUploading] = useState(false);

  const loader = useCallback(
    (page: number, pageSize: number) =>
      fetchOnnxReplayModels({
        page,
        pageSize,
        keyword: keyword || undefined,
        modelType: modelType === 'ALL' ? undefined : modelType,
        artifactType: artifactFilter,
      }),
    [artifactFilter, keyword, modelType],
  );
  const {
    records,
    total,
    page,
    pageSize,
    loading,
    setPage,
    setPageSize,
    reload,
  } = usePageQuery<ModelVersion>(loader, [artifactFilter, keyword, modelType]);
  const visibleRecords = useMemo(
    () => records.filter((record) =>
      (modelType === 'ALL' || getModelCategory(record) === modelType)
      && (!artifactFilter || artifactsOf(record, artifactFilter).length > 0),
    ),
    [artifactFilter, modelType, records],
  );

  const search = (value: string) => {
    setPage(1);
    setKeyword(value.trim());
  };

  const switchModelType = (value: string) => {
    const next = new URLSearchParams(searchParams);
    value === 'ALL' ? next.delete('category') : next.set('category', value);
    setSearchParams(next, { replace: true });
    setPage(1);
  };

  const submit = async () => {
    const values = await form.validateFields();
    setSubmitting(true);
    try {
      await createOnnxReplayModel({
        ...values,
        name: values.modelType?.trim().toUpperCase() || values.name,
        modelType: values.modelType?.trim().toUpperCase(),
      });
      message.success('模型创建成功');
      setModalOpen(false);
      form.resetFields();
      setPage(1);
      if (page === 1) await reload();
    } catch (requestError) {
      message.error(requestError instanceof Error ? requestError.message : '模型创建失败');
    } finally {
      setSubmitting(false);
    }
  };

  const fillEditForm = (record: ModelVersion) => {
    editForm.setFieldsValue({
      name: record.name,
      version: record.version,
      modelType: getModelCategory(record),
      description: record.description ?? undefined,
      configIds: (record.configPaths ?? []).map((path) => path === DEFAULT_CONFIG_KEY
        ? DEFAULT_CONFIG_KEY
        : configs.find((config) => config.configPath === path)?.id)
        .filter((id): id is string => Boolean(id)),
    });
  };

  const openEdit = (record: ModelVersion) => {
    setEditingModel(record);
    setEditModalOpen(true);
  };

  const openArtifactCreate = (record: ModelVersion, replayType: ArtifactType) => {
    artifactForm.resetFields();
    setArtifactFileList([]);
    setHbmConfigFiles([]);
    setHbmLodAppFiles([]);
    setArtifactCreateType(replayType);
    setArtifactModel(record);
  };

  const artifactUploadProps: UploadProps = {
    maxCount: 1,
    fileList: artifactFileList,
    beforeUpload: (file) => {
      setArtifactFileList([file]);
      artifactForm.setFieldsValue({ uri: undefined, artifactName: undefined, contentMd5: undefined });
      return false;
    },
    onRemove: () => {
      setArtifactFileList([]);
      artifactForm.setFieldsValue({ uri: undefined, artifactName: undefined, contentMd5: undefined });
      return true;
    },
  };

  const artifactUploadPropsFor = (
    fileList: UploadFile[],
    setFileList: (files: UploadFile[]) => void,
    accept?: string,
  ): UploadProps => ({
    accept,
    maxCount: 1,
    fileList,
    beforeUpload: (file) => {
      setFileList([{ uid: file.uid, name: file.name, status: 'done', originFileObj: file }]);
      artifactForm.setFieldsValue({ uri: undefined });
      return false;
    },
    onRemove: () => {
      setFileList([]);
      artifactForm.setFieldsValue({ uri: undefined });
      return true;
    },
  });

  const uploadArtifactFile = async () => {
    const uploadFile = artifactFileList[0];
    const file = uploadFile?.originFileObj ?? uploadFile;
    if (!file) {
      message.warning('请先选择模型文件');
      return;
    }
    setUploading(true);
    try {
      const cloudObject = await checkReplayModelArtifact(uploadFile.name, artifactCreateType);
      const useExisting = cloudObject.exists && await new Promise<boolean>((resolve) => {
        Modal.confirm({
          title: '云端已有此产物',
          content: (
            <div>
              <div>{cloudObject.bosUri}</div>
              <div>MD5：{cloudObject.contentMd5 || '云端未提供'}</div>
            </div>
          ),
          okText: '直接添加',
          cancelText: '重新上传',
          closable: false,
          maskClosable: false,
          onOk: () => resolve(true),
          onCancel: () => resolve(false),
        });
      });
      if (useExisting) {
        artifactForm.setFieldsValue({
          uri: cloudObject.bosUri,
          artifactName: cloudObject.fileName,
          contentMd5: cloudObject.contentMd5,
        });
        setArtifactFileList([{ ...uploadFile, status: 'done' }]);
        await addArtifact();
        return;
      }
      const uploaded = await uploadReplayModelArtifact(file as File, artifactCreateType, cloudObject.exists);
      artifactForm.setFieldsValue({
        uri: uploaded.bosUri,
        artifactName: uploaded.artifactName,
        contentMd5: uploaded.contentMd5,
      });
      setArtifactFileList([{ ...uploadFile, status: 'done' }]);
      message.success(`文件上传成功，MD5：${uploaded.contentMd5}`);
    } catch (error) {
      setArtifactFileList([{ ...uploadFile, status: 'error' }]);
      artifactForm.setFieldsValue({ uri: undefined, artifactName: undefined, contentMd5: undefined });
      message.error(error instanceof Error ? error.message : '文件上传失败');
    } finally {
      setUploading(false);
    }
  };

  const uploadHbmBundleFiles = async () => {
    const hbmFile = originFile(artifactFileList);
    const configFile = originFile(hbmConfigFiles);
    const lodAppFile = originFile(hbmLodAppFiles);
    if (!hbmFile || !configFile || !lodAppFile) {
      message.warning('请同时选择 .hbm、nn_lod360.json 和 lod_app');
      return;
    }
    setUploading(true);
    try {
      const uploaded = await uploadHbmBundle(hbmFile, configFile, lodAppFile);
      artifactForm.setFieldsValue({
        ...uploaded,
        uri: uploaded.modelUri,
        artifactName: uploaded.fileName,
        contentSha256: uploaded.bundleSha256,
      });
      setArtifactFileList((files) => files.map((file) => ({ ...file, status: 'done' })));
      setHbmConfigFiles((files) => files.map((file) => ({ ...file, status: 'done' })));
      setHbmLodAppFiles((files) => files.map((file) => ({ ...file, status: 'done' })));
      message.success('HBM bundle 上传成功');
    } catch (error) {
      artifactForm.setFieldsValue({ uri: undefined, artifactName: undefined, contentSha256: undefined });
      message.error(error instanceof Error ? error.message : 'HBM bundle 上传失败');
    } finally {
      setUploading(false);
    }
  };

  async function addArtifact() {
    if (!artifactModel) return;
    const values = await artifactForm.validateFields();
    setSubmitting(true);
    try {
      const artifact = await createOnnxReplayModelArtifact(artifactModel.id, {
        ...values,
        hbmConfigUri: values.configUri,
        hbmLodAppUri: values.lodAppUri,
        hbmBundlePrefix: values.bundlePrefix,
        hbmBundleSha256: values.bundleSha256,
      });
      setDetailModel({
        ...artifactModel,
        artifacts: [...(artifactModel.artifacts ?? []), artifact],
      });
      setArtifactModel(undefined);
      artifactForm.resetFields();
      message.success('模型产物已添加');
      await reload();
    } catch (error) {
      message.error(error instanceof Error ? error.message : '添加模型产物失败');
    } finally {
      setSubmitting(false);
    }
  }

  const submitEdit = async () => {
    if (!editingModel) return;
    const values = await editForm.validateFields();
    setEditSubmitting(true);
    try {
      await updateOnnxReplayModel(editingModel.id, {
        ...values,
        name: values.modelType?.trim() || editingModel.name,
      });
      message.success('模型信息已更新');
      setEditModalOpen(false);
      setEditingModel(undefined);
      editForm.resetFields();
      await reload();
    } catch (requestError) {
      message.error(requestError instanceof Error ? requestError.message : '模型更新失败');
    } finally {
      setEditSubmitting(false);
    }
  };

  const handleDelete = (record: ModelVersion) => {
    Modal.confirm({
      title: '删除模型版本',
      content: (
        <div>
          <p>确认删除「{getModelCategory(record)} / {record.version}」？</p>
          <p>将同时删除该版本的全部模型产物记录，以及与无 YAML/YAML 配置的关联关系。</p>
          <Text type="secondary">共享 YAML 文件和 BOS 上的实体文件不会被删除。</Text>
        </div>
      ),
      okType: 'danger',
      okText: '确认删除',
      cancelText: '取消',
      onOk: async () => {
        try {
          await deleteOnnxReplayModel(record.id);
          message.success('模型版本及关联信息已删除');
          setDetailModel(undefined);
          setSelectedArtifactIds([]);
          await reload();
        } catch (requestError) {
          message.error(requestError instanceof Error ? requestError.message : '模型删除失败');
          throw requestError;
        }
      },
    });
  };

  const deleteSelectedArtifacts = () => {
    if (!detailModel || !selectedArtifactIds.length) return;
    Modal.confirm({
      title: `删除已选 ${selectedArtifactIds.length} 个模型产物？`,
      content: '仅删除产物记录，不会删除该模型版本绑定的 YAML 配置，也不会删除 BOS 文件。',
      okType: 'danger',
      onOk: async () => {
        await Promise.all(selectedArtifactIds.map((artifactId) =>
          deleteOnnxReplayModelArtifact(detailModel.id, artifactId),
        ));
        const next = { ...detailModel, artifacts: detailModel.artifacts?.filter((item) => !selectedArtifactIds.includes(item.id)) };
        message.success('模型产物已移除');
        setDetailModel(next);
        setSelectedArtifactIds([]);
        await reload();
      },
    });
  };

  const createSingleReplayTask = () => {
    if (!detailModel || !selectedArtifactIds.length) return;
    const selectedArtifacts = ARTIFACT_TYPES
      .flatMap((type) => artifactsOf(detailModel, type))
      .filter((artifact) => selectedArtifactIds.includes(artifact.id));
    if (selectedArtifacts.length !== selectedArtifactIds.length) {
      message.error('未找到已选择的模型产物，请刷新后重试');
      return;
    }
    const params = new URLSearchParams({
      category: 'single',
      modelId: detailModel.id,
    });
    selectedArtifacts.forEach((artifact) => {
      params.append('artifactId', artifact.id);
      params.append('artifactType', artifact.replayType);
      params.append('artifactUri', artifact.uri);
    });
    params.set('mode', selectedArtifacts[0].replayType);
    if (selectedConfigKey === DEFAULT_CONFIG_KEY) {
      params.set('configPath', DEFAULT_CONFIG_KEY);
    } else if (selectedConfig) {
      params.set('configPath', selectedConfig.configPath);
    }
    navigate(`/sim/onnx-replay/tasks?${params.toString()}`);
  };

  const columns: ColumnsType<ModelVersion> = useMemo(() => [
    {
      title: '模型类别',
      key: 'modelName',
      width: 110,
      render: (_, record) => (
        <div className="onnx-model-name-cell">
          <Text strong ellipsis={{ tooltip: getModelCategory(record) }}>
            {getModelCategory(record)}
          </Text>
          <Text type="secondary" ellipsis={{ tooltip: record.description }}>
            {record.description?.trim() || '暂无描述'}
          </Text>
        </div>
      ),
    },
    {
      title: '版本',
      dataIndex: 'version',
      width: 190,
      render: (value: string) => <TableEllipsisCell text={value} maxWidth={156} />,
    },
    {
      title: '运行配置',
      key: 'config',
      width: 220,
      render: (_, record) => {
        const linkedConfigs = configsOf(record, configs);
        const visibleConfigs = linkedConfigs.slice(0, linkedConfigs.length > 3 ? 2 : 3);
        const hiddenCount = linkedConfigs.length - visibleConfigs.length;
        return (
          <Tooltip
            placement="topLeft"
            title={(
              <div className="onnx-model-config-tooltip">
                {!linkedConfigs.length && <div>未选择运行配置</div>}
                {linkedConfigs.map((config) => <div key={config.id}>{configLabel(config)}</div>)}
              </div>
            )}
          >
            <div className="onnx-model-config-summary">
              {visibleConfigs.map((config) => <span key={config.id}>{configLabel(config)}</span>)}
              {hiddenCount > 0 && <span className="is-more">… 另有 {hiddenCount} 个</span>}
              {!linkedConfigs.length && <span className="is-default">未选择运行配置</span>}
            </div>
          </Tooltip>
        );
      },
    },
    {
      title: '模型产物',
      key: 'artifacts',
      width: 220,
      render: (_, record) => (
        <div className="onnx-model-artifact-tags">
          {ARTIFACT_TYPES.map((type) => ({ type, count: artifactsOf(record, type).length }))
            .filter(({ count }) => count > 0)
            .map(({ type, count }) => (
              <Tag key={type} color={type === 'ONNX' ? 'blue' : type === 'BC' ? 'cyan' : 'purple'}>{type} {count}</Tag>
            ))}
          {!ARTIFACT_TYPES.some((type) => artifactsOf(record, type).length) && <Text type="secondary">-</Text>}
        </div>
      ),
    },
    {
      title: '注册时间',
      dataIndex: 'createdAt',
      width: 200,
      render: (value?: string) => formatDatetime(value),
    },
    {
      title: '操作',
      key: 'actions',
      width: 100,
      fixed: 'right',
      render: (_, record) => (
        <Button type="link" size="small" onClick={() => {
          const initialConfig = configsOf(record, configs)[0];
          const initialConfigKey = initialConfig?.id ?? DEFAULT_CONFIG_KEY;
          setDetailModel(record);
          setSelectedConfigKey(initialConfigKey);
          setSelectedArtifactType(firstArtifactType(record, initialConfigKey, initialConfig?.configPath));
          setManagingArtifacts(false);
          setSelectedArtifactIds([]);
        }}>查看详情</Button>
      ),
    },
  ], [configs]);

  const detailArtifactTypes: ModelArtifact['replayType'][] = ['ONNX', 'BC', 'HBM'];
  const detailConfigs = detailModel ? configsOf(detailModel, configs) : [];
  const selectedConfig = detailConfigs.find((config) => config.id === selectedConfigKey);
  const detailArtifacts = detailModel
    ? detailArtifactTypes.flatMap((type) => artifactsOf(detailModel, type))
      .filter((artifact) => artifactMatchesConfig(artifact, selectedConfigKey, selectedConfig?.configPath))
    : [];

  return (
    <div className="page-stack onnx-replay-page">
      <PageBreadcrumb
        items={[{ title: '仿真任务' }, { title: '模型回灌与评测' }, { title: '模型管理' }]}
      />
      <div className="onnx-model-vault">
        <div className="onnx-model-vault__header">
          <div>
            <div className="onnx-workbench-kicker">
              <ThunderboltOutlined />
              Model Registry
            </div>
            <h1 className="onnx-workbench-title">模型资产库</h1>
            <p className="onnx-workbench-desc">
              按模型版本管理运行配置及其关联的多个模型产物。
            </p>
          </div>
        </div>
        <div className="onnx-model-vault__toolbar">
          <Space size={12} wrap style={{ flex: 1 }}>
            <Space size={8}>
              <Text type="secondary">模型类别</Text>
              <AutoComplete
                value={modelType === 'ALL' ? '' : modelType}
                onChange={(value) => switchModelType(value || 'ALL')}
                placeholder="全部模型"
                style={{ width: 180 }}
                options={MODEL_CATEGORY_OPTIONS.map((value) => ({ value }))}
                allowClear
              />
            </Space>
            <Input.Search
              className="onnx-replay-toolbar__search"
              value={keywordInput}
              allowClear
              placeholder="搜索版本号或模型文件名"
              onChange={(event) => setKeywordInput(event.target.value)}
              onSearch={search}
            />
            <Select
              allowClear
              value={artifactFilter}
              placeholder="产物类型"
              options={ARTIFACT_TYPES.map((value) => ({ value, label: value }))}
              onChange={setArtifactFilter}
              style={{ width: 130 }}
            />
          </Space>
          <Space>
            <Button icon={<ReloadOutlined />} onClick={() => void reload()}>
              刷新
            </Button>
            <Button
              type="primary"
              icon={<PlusOutlined />}
              onClick={() => {
                form.resetFields();
                form.setFieldsValue({ modelType: modelType === 'ALL' ? undefined : modelType });
                setModalOpen(true);
              }}
            >
              新增模型版本
            </Button>
          </Space>
        </div>
        <Table<ModelVersion>
          className="onnx-model-table scrollable-data-table"
          rowKey="id"
          size="middle"
          loading={loading}
          columns={columns}
          dataSource={visibleRecords}
          tableLayout="fixed"
          scroll={{ x: 1040 }}
          locale={{ emptyText: modelType === 'ALL' ? '还没有模型配置' : `还没有 ${modelType} 模型版本` }}
          pagination={{
            current: page,
            pageSize,
            total,
            showSizeChanger: true,
            pageSizeOptions: PAGE_SIZE_OPTIONS,
            showTotal: (count) => `共 ${count} 个版本`,
            onChange: (nextPage, nextPageSize) => {
              setPage(nextPageSize === pageSize ? nextPage : 1);
              if (nextPageSize !== pageSize) setPageSize(nextPageSize);
            },
          }}
        />

      <Modal
        title={`${detailModel ? getModelCategory(detailModel) : ''} / ${detailModel?.version ?? ''}`}
        open={Boolean(detailModel)}
        width={1020}
        className="onnx-model-detail-dialog"
        footer={null}
        destroyOnHidden
        onCancel={() => setDetailModel(undefined)}
      >
        {detailModel && (
          <div className="onnx-model-detail-modal">
            <div className="onnx-model-detail-modal__body">
              <aside className="onnx-model-detail-modal__configs">
                <Text strong>运行配置</Text>
                {detailConfigs.map((config) => (
                  <Button
                    key={config.id}
                    type={selectedConfigKey === config.id ? 'primary' : 'text'}
                    onClick={() => {
                      setSelectedConfigKey(config.id);
                      setSelectedArtifactType(firstArtifactType(detailModel, config.id, config.configPath));
                      setSelectedArtifactIds([]);
                    }}
                  >
                    <span title={configLabel(config)}>{configLabel(config)}</span>
                    <Tag>{detailArtifactTypes.flatMap((type) => artifactsOf(detailModel, type)).filter((item) => artifactMatchesConfig(item, config.id, config.configPath)).length}</Tag>
                  </Button>
                ))}
                {!configsLoading && !detailConfigs.length && <Text type="danger">未选择运行配置，请编辑模型后补充</Text>}
              </aside>
              <div className="onnx-model-detail-modal__artifacts">
                <div className="onnx-model-detail-modal__selected-config">
                  <div className="onnx-model-detail-modal__selected-config-title">
                    <Text strong>{selectedConfig?.name ?? '无 YAML 配置'}</Text>
                    {selectedConfig && <Text type="secondary">{selectedConfig.configPath}</Text>}
                  </div>
                  <Button type="primary" ghost onClick={() => openArtifactCreate(detailModel, selectedArtifactType ?? 'ONNX')}>
                    添加产物
                  </Button>
                </div>
                {detailArtifacts.length ? <section className="onnx-model-detail-modal__section">
                  <div className="onnx-model-detail-modal__section-head">
                    <Space><Text strong>模型产物</Text><Tag>{detailArtifacts.length}</Tag><Text type="secondary">可多选创建单回灌任务</Text></Space>
                  </div>
                  <div className="onnx-model-detail-modal__files">
                    {detailArtifacts.map((artifact) => (
                      <div key={artifact.id} className={`onnx-model-detail-modal__file is-${artifact.replayType.toLowerCase()}`}>
                            <Checkbox
                              checked={selectedArtifactIds.includes(artifact.id)}
                              onChange={(event) => setSelectedArtifactIds((current) => {
                                if (!event.target.checked) return current.filter((id) => id !== artifact.id);
                                setSelectedArtifactType(artifact.replayType);
                                if (managingArtifacts) return [...current, artifact.id];
                                return [...current, artifact.id];
                              })}
                            />
                        <Tag color={artifact.replayType === 'ONNX' ? 'blue' : artifact.replayType === 'BC' ? 'cyan' : 'purple'}>
                          {artifact.replayType}
                        </Tag>
                        <div className="onnx-model-detail-modal__file-info">
                          <Text type="secondary">注册于 {formatDatetime(artifact.createdAt)}</Text>
                          <TableEllipsisCell text={artifact.uri} />
                          {artifact.replayType === 'HBM' && artifact.contentSha256
                            ? <Text type="secondary">Bundle SHA256：{artifact.contentSha256}</Text>
                            : null}
                        </div>
                      </div>
                    ))}
                  </div>
                </section> : <div className="onnx-model-detail-modal__empty"><Text type="secondary">当前配置暂无模型产物</Text></div>}
              </div>
            </div>
            <div className="onnx-model-detail-modal__footer">
              <Button danger onClick={() => handleDelete(detailModel)}>删除模型版本</Button>
              <Button onClick={() => { setDetailModel(undefined); openEdit(detailModel); }}>编辑模型</Button>
              {!managingArtifacts && (
                <Button type="primary" disabled={!selectedArtifactIds.length} onClick={createSingleReplayTask}>
                  创建单回灌任务{selectedArtifactIds.length > 1 ? ` (${selectedArtifactIds.length})` : ''}
                </Button>
              )}
              <Button
                onClick={() => {
                  setManagingArtifacts((value) => !value);
                  setSelectedArtifactIds([]);
                }}
              >
                {managingArtifacts ? '取消管理产物' : '管理产物'}
              </Button>
              {managingArtifacts && (
                <Button danger disabled={!selectedArtifactIds.length} onClick={deleteSelectedArtifacts}>
                  删除已选产物
                </Button>
              )}
            </div>
          </div>
        )}
      </Modal>

      <Modal
        title="新增模型版本"
        open={modalOpen}
        confirmLoading={submitting}
        destroyOnHidden
        onCancel={() => {
          setModalOpen(false);
          form.resetFields();
        }}
        okText="创建"
        onOk={() => void submit()}
        cancelText="取消"
      >
        <Form form={form} layout="vertical" preserve={false}>
          <Form.Item
            name="modelType"
            label="模型类别"
            rules={[{ required: true, whitespace: true, message: '请输入模型类别' }]}
          >
            <Select showSearch placeholder="选择模型类别" options={MODEL_CATEGORY_OPTIONS.map((value) => ({ value }))} />
          </Form.Item>
          <Form.Item
            name="version"
            label="模型版本"
            rules={[{ required: true, whitespace: true, message: '请输入模型版本' }]}
            extra="模型类别与版本组合唯一；版本由用户填写，不再根据文件名自动生成"
          >
            <Input placeholder="如 tan_2608w1" maxLength={120} />
          </Form.Item>
          <Form.Item name="description" label="描述">
            <Input.TextArea rows={3} maxLength={500} showCount />
          </Form.Item>
          <Form.Item name="configIds" label="运行配置" extra="配置来自 YAML 配置库；选择“无 YAML 配置”时使用镜像内置默认配置。"
            rules={[{ required: true, type: 'array', min: 1, message: '请至少选择一项运行配置' }]}>
            <Select mode="multiple" loading={configsLoading} showSearch optionFilterProp="label" placeholder="选择 YAML 配置"
              options={[
                { value: DEFAULT_CONFIG_KEY, label: '无 YAML 配置（使用镜像默认配置）' },
                ...configs.map((config) => ({ value: config.id, label: `${config.name}（${config.configPath}）` })),
              ]} />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title={`添加 ${artifactCreateType} 模型产物`}
        open={Boolean(artifactModel)}
        confirmLoading={submitting}
        okButtonProps={{ disabled: uploading || !artifactForm.getFieldValue('uri') }}
        destroyOnHidden
        okText="添加"
        onOk={() => void addArtifact()}
        onCancel={() => {
          setArtifactModel(undefined);
          setArtifactFileList([]);
          setHbmConfigFiles([]);
          setHbmLodAppFiles([]);
          artifactForm.resetFields();
        }}
        afterOpenChange={(open) => {
          if (open) {
            artifactForm.setFieldsValue({
              replayType: artifactCreateType,
              uri: undefined,
              artifactName: undefined,
              contentMd5: undefined,
              configPath: selectedConfig?.configPath,
            });
          }
        }}
      >
        <Form form={artifactForm} layout="vertical" preserve={false}>
          <Form.Item name="replayType" label="产物类型" rules={[{ required: true, message: '请选择产物类型' }]}>
            <Select options={ARTIFACT_TYPES.map((value) => ({ value, label: value }))}
              onChange={(value: ArtifactType) => {
                setArtifactCreateType(value);
                setArtifactFileList([]);
                setHbmConfigFiles([]);
                setHbmLodAppFiles([]);
                artifactForm.setFieldsValue({ uri: undefined, artifactName: undefined, contentMd5: undefined });
              }} />
          </Form.Item>
          <Form.Item label={artifactCreateType === 'HBM' ? 'HBM 模型文件' : '模型文件'}>
            <Upload.Dragger {...artifactUploadProps} disabled={uploading}>
              <p className="ant-upload-drag-icon"><InboxOutlined /></p>
              <p className="ant-upload-text">点击或拖拽上传模型文件</p>
              <p className="ant-upload-hint">{artifactCreateType === 'HBM' ? '仅支持 .hbm' : '不限制文件后缀'}</p>
            </Upload.Dragger>
          </Form.Item>
          {artifactCreateType === 'HBM' && <>
            <Form.Item label="HBM 配置文件">
              <Upload.Dragger {...artifactUploadPropsFor(hbmConfigFiles, setHbmConfigFiles, '.json')} disabled={uploading}>
                <p className="ant-upload-text">选择 nn_lod360.json</p>
              </Upload.Dragger>
            </Form.Item>
            <Form.Item label="回灌程序">
              <Upload.Dragger {...artifactUploadPropsFor(hbmLodAppFiles, setHbmLodAppFiles)} disabled={uploading}>
                <p className="ant-upload-text">选择 lod_app</p>
              </Upload.Dragger>
            </Form.Item>
          </>}
          <Button type="primary" block loading={uploading}
            disabled={!artifactFileList.length || uploading}
            onClick={() => void (artifactCreateType === 'HBM' ? uploadHbmBundleFiles() : uploadArtifactFile())}>
            上传
          </Button>
          <Form.Item name="uri" label="模型 URI" rules={[{ required: true, message: '请先上传模型文件' }]}
            extra="根据产物类型和文件名自动生成，用户不可修改。"><Input disabled placeholder="上传后生成 bos:/adc-data-process-prod/models/{类型}/{文件名}" /></Form.Item>
          <Form.Item name="artifactName" hidden><Input /></Form.Item>
          <Form.Item name="contentMd5" hidden><Input /></Form.Item>
          <Form.Item name="contentSha256" hidden><Input /></Form.Item>
          <Form.Item name="modelUri" hidden><Input /></Form.Item>
          <Form.Item name="configUri" hidden><Input /></Form.Item>
          <Form.Item name="lodAppUri" hidden><Input /></Form.Item>
          <Form.Item name="bundlePrefix" hidden><Input /></Form.Item>
          <Form.Item name="bundleSha256" hidden><Input /></Form.Item>
          <Form.Item name="configPath" hidden><Input /></Form.Item>
        </Form>
      </Modal>

      <Modal
        title={`编辑 ${editingModel?.modelType ?? modelType} 模型版本`}
        open={editModalOpen}
        confirmLoading={editSubmitting}
        destroyOnHidden
        okText="保存"
        onOk={() => void submitEdit()}
        afterOpenChange={(open) => {
          if (open && editingModel) {
            fillEditForm(editingModel);
          }
        }}
        onCancel={() => {
          setEditModalOpen(false);
          setEditingModel(undefined);
          editForm.resetFields();
        }}
      >
        <Form form={editForm} layout="vertical" preserve={false}>
          <Form.Item
            name="version"
            label="版本"
            rules={[{ required: true, whitespace: true, message: '请输入版本' }]}
          >
            <Input placeholder="版本号" maxLength={120} />
          </Form.Item>
          <Form.Item
            name="modelType"
            label="模型类别"
            rules={[{ required: true, whitespace: true, message: '请输入模型类别' }]}
          >
            <Input disabled />
          </Form.Item>
          <Form.Item name="description" label="描述">
            <Input.TextArea rows={3} maxLength={500} showCount />
          </Form.Item>
          <Form.Item name="configIds" label="运行配置" extra="至少保留一项；移除配置后，该配置下登记的全部产物也会从数据库删除。"
            rules={[{ required: true, type: 'array', min: 1, message: '请至少选择一项运行配置' }]}>
            <Select mode="multiple" loading={configsLoading} showSearch optionFilterProp="label" placeholder="选择 YAML 配置"
              options={[
                { value: DEFAULT_CONFIG_KEY, label: '无 YAML 配置（使用镜像默认配置）' },
                ...configs.map((config) => ({ value: config.id, label: `${config.name}（${config.configPath}）` })),
              ]} />
          </Form.Item>
        </Form>
      </Modal>
      </div>
    </div>
  );
}

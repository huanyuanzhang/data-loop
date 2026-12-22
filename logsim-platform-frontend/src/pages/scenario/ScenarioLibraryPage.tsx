import { PlusOutlined, SearchOutlined } from '@ant-design/icons';
import { App, Button, Card, Col, Form, Input, Row, Select, Space, Table, Tag, Tooltip } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { useCallback, useEffect, useState } from 'react';
import { fetchDatasetPage } from '../../api/adc/dataset';
import { getSimpleDictDataList, type DictDataVO } from '../../api/adc/dict';
import { getUserPage, type AdcUserVO } from '../../api/adc/user';
import { navigateToPortalDatasetCreate, navigateToPortalDatasetDetail } from '../../utils/portalLinks';
import PageBreadcrumb from '../../components/PageBreadcrumb';
import { DATASET_VERSION_STATUS_META } from '../../constants/dataset';
import { DATASET_DICT_TYPES, mapDictColor } from '../../constants/dict';
import { usePageQuery } from '../../hooks/usePageQuery';
import type { DatasetRecord, DatasetSourceType, DatasetType } from '../../types/dataset';
import { formatDatetime } from '../../components/TableEllipsisCell';
import { fetchMockDatasetPage, mockDictList, mockUsers, USE_MOCK } from './mockData';

const PAGE_SIZE_OPTIONS = [10, 20, 50, 100];

interface FilterValues {
  keyword?: string;
  datasetType?: DatasetType;
  sourceType?: DatasetSourceType;
  status?: string;
  creator?: string;
}

/** 后端时间字段为毫秒时间戳或 ISO 字符串，统一格式化。 */
function formatTime(value?: string | number) {
  if (value == null || value === '') return '-';
  const numeric = typeof value === 'number' ? value : /^\d+$/.test(value) ? Number(value) : NaN;
  const text = Number.isNaN(numeric) ? formatDatetime(String(value)) : formatDatetime(String(numeric));
  return text;
}

export default function ScenarioLibraryPage() {
  const { message } = App.useApp();
  const [filterForm] = Form.useForm<FilterValues>();
  const [filters, setFilters] = useState<FilterValues>({});

  // 字典数据（按 dictType 分组），下拉选项与表格展示共用
  const [dictMap, setDictMap] = useState<Record<string, DictDataVO[]>>({});

  useEffect(() => {
    const buildMap = (list: DictDataVO[]) => {
      const map: Record<string, DictDataVO[]> = {};
      for (const item of list) {
        (map[item.dictType] ||= []).push(item);
      }
      return map;
    };
    if (USE_MOCK) {
      setDictMap(buildMap(mockDictList));
      return;
    }
    getSimpleDictDataList()
      .then((list) => setDictMap(buildMap(list)))
      .catch(() => {
        // 字典加载失败时保留下拉为空，不阻断列表查询
      });
  }, []);

  const dictOptions = (dictType: string) =>
    (dictMap[dictType] ?? []).map((d) => ({ value: d.value, label: d.label }));

  const dictLabel = (dictType: string, value?: string) =>
    dictMap[dictType]?.find((d) => String(d.value) === String(value))?.label;

  const dictColor = (dictType: string, value?: string) =>
    mapDictColor(dictMap[dictType]?.find((d) => String(d.value) === String(value))?.colorType);

  // 创建人远程搜索（用户分页接口，仅启用用户）
  const [creatorOptions, setCreatorOptions] = useState<AdcUserVO[]>([]);
  const [creatorLoading, setCreatorLoading] = useState(false);

  const searchCreators = (keyword: string) => {
    if (USE_MOCK) {
      const kw = keyword.trim().toLowerCase();
      setCreatorOptions(
        mockUsers.filter(
          (u) => !kw || u.username.toLowerCase().includes(kw) || u.nickname.includes(kw),
        ),
      );
      return;
    }
    setCreatorLoading(true);
    getUserPage({ pageNo: 1, pageSize: 50, status: 0, username: keyword.trim() || undefined })
      .then((res) => setCreatorOptions(res.list ?? []))
      .catch(() => setCreatorOptions([]))
      .finally(() => setCreatorLoading(false));
  };

  const loader = useCallback(
    (page: number, pageSize: number) =>
      USE_MOCK
        ? fetchMockDatasetPage({ page, pageSize, ...filters })
        : fetchDatasetPage({ page, pageSize, ...filters }),
    [filters],
  );
  const { records, total, page, pageSize, loading, setPage, setPageSize } = usePageQuery<DatasetRecord>(
    loader,
    [filters],
  );

  const handleSearch = (values: FilterValues) => {
    setFilters({
      keyword: values.keyword?.trim() || undefined,
      datasetType: values.datasetType,
      sourceType: values.sourceType,
      status: values.status,
      creator: values.creator?.trim() || undefined,
    });
    setPage(1);
  };

  const handleReset = () => {
    filterForm.resetFields();
    setFilters({});
    setPage(1);
  };

  const handleCreateDataset = () => {
    if (!navigateToPortalDatasetCreate()) {
      message.info('未配置主应用地址（VITE_PORTAL_BASE_URL），无法跳转新建数据集');
    }
  };

  const columns: ColumnsType<DatasetRecord> = [
    {
      title: '数据集',
      dataIndex: 'name',
      width: 220,
      render: (value: string, record) => (
        <div style={{ minWidth: 0 }}>
          <Tooltip title={value} placement="topLeft">
            <span className="table-ellipsis-cell">{value || '-'}</span>
          </Tooltip>
          <Tooltip title={record.datasetNo} placement="topLeft">
            <span
              className="table-ellipsis-cell"
              style={{ fontSize: 12, color: '#8a8f99', fontFamily: 'Consolas, monospace' }}
            >
              {record.datasetNo}
            </span>
          </Tooltip>
        </div>
      ),
    },
    {
      title: '用途',
      dataIndex: 'usageType',
      width: 90,
      render: (value?: string) => {
        const label = dictLabel(DATASET_DICT_TYPES.usageType, value);
        return label ? <Tag color={dictColor(DATASET_DICT_TYPES.usageType, value)}>{label}</Tag> : '-';
      },
    },
    {
      title: '类型',
      dataIndex: 'datasetType',
      width: 110,
      render: (value?: string) => {
        const label = dictLabel(DATASET_DICT_TYPES.type, value);
        return label ? <Tag>{label}</Tag> : '-';
      },
    },
    {
      title: '最新版本',
      dataIndex: 'latestVersionNo',
      width: 130,
      render: (value, record: DatasetRecord) => {
        if (!value) return '-';
        const statusMeta = DATASET_VERSION_STATUS_META[record.latestVersionStatus ?? ''];
        return (
          <Space size={4}>
            <b>{value}</b>
            {statusMeta ? <Tag color={statusMeta.color}>{statusMeta.label}</Tag> : null}
          </Space>
        );
      },
    },
    {
      title: '入集数',
      dataIndex: 'latestItemCount',
      width: 90,
      align: 'right',
      render: (value?: number) => (value == null ? '-' : value.toLocaleString()),
    },
    {
      title: '来源',
      dataIndex: 'sourceType',
      width: 110,
      render: (value?: string) => dictLabel(DATASET_DICT_TYPES.sourceType, value) ?? '-',
    },
    {
      title: '创建人',
      dataIndex: 'creatorName',
      width: 90,
      render: (value?: string) => value || '-',
    },
    {
      title: '创建时间',
      dataIndex: 'createTime',
      width: 160,
      render: (value?: string | number) => formatTime(value),
    },
    {
      title: '更新时间',
      dataIndex: 'updateTime',
      width: 160,
      render: (value?: string | number) => formatTime(value),
    },
    {
      title: '状态',
      dataIndex: 'status',
      width: 110,
      render: (value?: string) => {
        const label = dictLabel(DATASET_DICT_TYPES.status, value);
        return label ? <Tag color={dictColor(DATASET_DICT_TYPES.status, value)}>{label}</Tag> : '-';
      },
    },
    {
      title: '操作',
      width: 64,
      fixed: 'right',
      render: (_, record) => (
        <span className="op-link" onClick={() => navigateToPortalDatasetDetail(record.id)}>
          详情
        </span>
      ),
    },
  ];

  return (
    <div className="page-stack">
      <PageBreadcrumb items={[{ title: '数据资产' }, { title: '场景库' }]} />
      <div className="page-header">
        <div>
          <div className="page-title" style={{ marginBottom: 0 }}>
            场景库
          </div>
          <span style={{ color: '#86909c', fontSize: 14 }}>
            仅展示用途 = 仿真 的数据集，其余能力与数据集管理一致
          </span>
        </div>
      </div>

      <Card className="filter-card">
        <Form form={filterForm} onFinish={handleSearch} labelAlign="left" labelCol={{ flex: '72px' }}>
          <Row gutter={[16, 12]}>
            <Col xs={24} sm={12} lg={8}>
              <Form.Item label="用途" style={{ marginBottom: 0 }}>
                <Select
                  disabled
                  value="SIMULATION"
                  options={[
                    {
                      value: 'SIMULATION',
                      label: dictLabel(DATASET_DICT_TYPES.usageType, 'SIMULATION') ?? '仿真',
                    },
                  ]}
                />
              </Form.Item>
            </Col>
            <Col xs={24} sm={12} lg={8}>
              <Form.Item label="数据类型" name="datasetType" style={{ marginBottom: 0 }}>
                <Select allowClear placeholder="全部类型" options={dictOptions(DATASET_DICT_TYPES.type)} />
              </Form.Item>
            </Col>
            <Col xs={24} sm={12} lg={8}>
              <Form.Item label="来源" name="sourceType" style={{ marginBottom: 0 }}>
                <Select allowClear placeholder="全部来源" options={dictOptions(DATASET_DICT_TYPES.sourceType)} />
              </Form.Item>
            </Col>
            <Col xs={24} sm={12} lg={8}>
              <Form.Item label="状态" name="status" style={{ marginBottom: 0 }}>
                <Select allowClear placeholder="全部状态" options={dictOptions(DATASET_DICT_TYPES.status)} />
              </Form.Item>
            </Col>
            <Col xs={24} sm={12} lg={8}>
              <Form.Item label="创建人" name="creator" style={{ marginBottom: 0 }}>
                <Select
                  allowClear
                  showSearch
                  filterOption={false}
                  onSearch={searchCreators}
                  onDropdownVisibleChange={(open) => {
                    if (open && creatorOptions.length === 0) searchCreators('');
                  }}
                  loading={creatorLoading}
                  placeholder="全部"
                  options={creatorOptions.map((u) => ({ value: String(u.id), label: u.nickname || u.username }))}
                />
              </Form.Item>
            </Col>
          </Row>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: 8,
              marginTop: 12,
              paddingTop: 12,
              borderTop: '1px dashed #f0f1f3',
            }}
          >
            <Form.Item name="keyword" noStyle>
              <Input
                prefix={<SearchOutlined style={{ color: '#c4c9d0' }} />}
                allowClear
                placeholder="搜索数据集名称 / dataset_no"
                style={{ maxWidth: 420 }}
                onPressEnter={() => filterForm.submit()}
              />
            </Form.Item>
            <Space>
              <Button onClick={handleReset}>重置</Button>
              <Button type="primary" htmlType="submit">
                查询
              </Button>
              <Button type="primary" icon={<PlusOutlined />} onClick={handleCreateDataset}>
                新建数据集
              </Button>
            </Space>
          </div>
        </Form>
      </Card>

      <Card className="table-card" title={`共 ${total} 个数据集`}>
        <Table<DatasetRecord>
          rowKey="id"
          size="middle"
          loading={loading}
          columns={columns}
          dataSource={records}
          scroll={{ x: 1340 }}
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
      </Card>
    </div>
  );
}
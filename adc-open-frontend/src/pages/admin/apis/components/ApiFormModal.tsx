import { useQuery } from '@tanstack/react-query';
import {
  Button,
  Form,
  Input,
  InputNumber,
  Modal,
  Radio,
  Segmented,
  Select,
  Space,
  Spin,
} from 'antd';
import React, { useEffect, useState } from 'react';
import { getApi } from '@/services/adc-open/guanlihoutaikaifangpingtaiApi';
import { unwrapResult } from '@/utils/openResult';
import { compactSchema, prettySchema, validateSchemaText } from '../schema';

export interface ApiFormModalProps {
  open: boolean;
  /** 编辑时传入，创建时为空 */
  record?: API.ApiRespVO;
  loading?: boolean;
  onCancel: () => void;
  onSubmit: (values: Partial<API.ApiSaveReqVO>) => void;
}

const METHOD_OPTIONS = ['GET', 'POST', 'PUT', 'DELETE', 'PATCH'].map((m) => ({
  label: m,
  value: m,
}));

/** JSON Schema 文本域：等宽字体 + 「格式化并校验」，编辑用格式化文本，存库前再紧凑化 */
function SchemaField({
  value,
  onChange,
  placeholder,
}: {
  value?: string;
  onChange?: (v: string) => void;
  placeholder?: string;
}) {
  const [state, setState] = useState<{ msg?: string; bad?: boolean }>({});
  const handleFormat = () => {
    const raw = (value ?? '').trim();
    if (!raw) {
      setState({});
      return;
    }
    try {
      onChange?.(JSON.stringify(JSON.parse(raw), null, 2));
      setState({ msg: 'JSON 合法' });
    } catch (e) {
      setState({ msg: `JSON 解析失败：${(e as Error).message}`, bad: true });
    }
  };
  return (
    <div>
      <Input.TextArea
        rows={7}
        spellCheck={false}
        value={value}
        placeholder={placeholder}
        style={{ fontFamily: 'Menlo, Consolas, monospace', fontSize: 12.5 }}
        onChange={(e) => {
          onChange?.(e.target.value);
          setState({});
        }}
      />
      <div className="mt-1 flex items-center gap-2">
        <Button size="small" onClick={handleFormat}>
          格式化并校验
        </Button>
        <span className={state.bad ? 'text-xs text-red-500' : 'text-xs'}>
          {state.msg}
        </span>
      </div>
    </div>
  );
}

export default function ApiFormModal({
  open,
  record,
  loading,
  onCancel,
  onSubmit,
}: ApiFormModalProps) {
  const [form] = Form.useForm();
  const editingId = record?.id;
  const invokeType =
    Form.useWatch('invokeType', form) ?? record?.invokeType ?? 'HTTP';

  // 编辑时重新拉取详情，避免直接沿用列表行数据
  const { data: detail, isFetching: detailLoading } = useQuery({
    queryKey: ['api-detail', editingId],
    queryFn: async () => {
      if (editingId == null) return undefined;
      const res = await getApi({ id: editingId }, { skipErrorHandler: true });
      return unwrapResult(res);
    },
    enabled: open && editingId != null,
  });

  useEffect(() => {
    if (!open) return;
    const source = detail ?? record;
    if (source) {
      form.setFieldsValue({
        apiCode: source.apiCode,
        name: source.name,
        path: source.path,
        method: source.method,
        invokeType: source.invokeType,
        serviceName: source.serviceName,
        serviceUrl: source.serviceUrl,
        timeoutMs: source.timeoutMs ?? 5000,
        tenantCheck: source.tenantCheck ?? 2,
        description: source.description,
        requestSchema: prettySchema(source.requestSchema),
        responseSchema: prettySchema(source.responseSchema),
      });
    } else {
      form.setFieldsValue({
        invokeType: 'HTTP',
        timeoutMs: 5000,
        tenantCheck: 2,
      });
    }
  }, [open, detail, record, form]);

  return (
    <Modal
      open={open}
      title={record ? '编辑 API' : '创建 API'}
      onCancel={onCancel}
      onOk={() => form.submit()}
      confirmLoading={loading}
      destroyOnHidden
      width={760}
    >
      <Spin spinning={detailLoading}>
        <Form
          form={form}
          layout="vertical"
          onFinish={(values) => {
            // 两种调用类型各用一个寻址字段，另一侧必须置空，否则切换类型后旧值会被一起提交进库
            const clean = { ...values };
            if (clean.invokeType === 'HTTP') {
              delete clean.serviceName;
            } else {
              delete clean.serviceUrl;
            }
            // 存库统一存紧凑 JSON 字符串；空串放行，发布前必填由发布动作拦截
            clean.requestSchema = compactSchema(clean.requestSchema);
            clean.responseSchema = compactSchema(clean.responseSchema);
            onSubmit(clean);
          }}
          className="pt-4"
        >
          <Form.Item
            name="apiCode"
            label="业务标识"
            tooltip={record ? '创建后不可变更' : '如 order.list.query'}
            rules={[{ required: true, message: '业务标识不能为空' }]}
          >
            <Input
              disabled={!!record}
              placeholder="如 order.list.query"
              maxLength={64}
            />
          </Form.Item>
          <Form.Item
            name="name"
            label="API 名称"
            rules={[{ required: true, message: '名称不能为空' }]}
          >
            <Input placeholder="如 订单列表查询" maxLength={128} />
          </Form.Item>
          <Space size={16} className="mb-4 w-full [&>.ant-space-item]:flex-1">
            <Form.Item
              name="path"
              label="请求路径"
              tooltip="不含 /open 前缀，调用时前缀 /open"
              rules={[
                { required: true, message: '路径不能为空' },
                { pattern: /^\/.*/, message: '路径必须以 / 开头' },
              ]}
              className="flex-1"
            >
              <Input placeholder="/order/list" maxLength={256} />
            </Form.Item>
            <Form.Item
              name="method"
              label="方法"
              rules={[{ required: true, message: '请选择方法' }]}
              className="w-32"
            >
              <Select options={METHOD_OPTIONS} placeholder="GET" />
            </Form.Item>
          </Space>
          <Form.Item
            name="invokeType"
            label="调用类型"
            rules={[{ required: true, message: '请选择调用类型' }]}
          >
            <Segmented
              value={invokeType}
              options={[
                { label: 'HTTP（直连后端地址）', value: 'HTTP' },
                { label: 'FEIGN（Nacos 服务发现）', value: 'FEIGN' },
              ]}
            />
          </Form.Item>
          {invokeType === 'HTTP' ? (
            <Form.Item
              name="serviceUrl"
              label="后端地址"
              tooltip="仅 host:port，如 tms-service:8080"
              rules={[
                {
                  required: true,
                  message: '调用类型为 HTTP 时后端地址不能为空',
                },
              ]}
            >
              <Input placeholder="host:port" maxLength={512} />
            </Form.Item>
          ) : (
            <Form.Item
              name="serviceName"
              label="Nacos 服务名"
              rules={[
                {
                  required: true,
                  message: '调用类型为 FEIGN 时 Nacos 服务名不能为空',
                },
              ]}
            >
              <Input placeholder="如 tms-service" maxLength={128} />
            </Form.Item>
          )}
          <Space size={16} className="mb-4 w-full [&>.ant-space-item]:flex-1">
            <Form.Item
              name="timeoutMs"
              label="超时毫秒"
              tooltip="默认 5000"
              rules={[{ required: true, message: '请输入超时毫秒' }]}
              className="w-44"
            >
              <InputNumber
                min={1}
                max={300000}
                placeholder="5000"
                style={{ width: '100%' }}
              />
            </Form.Item>
            <Form.Item
              name="tenantCheck"
              label="租户校验"
              rules={[{ required: true }]}
              className="flex-1"
            >
              <Radio.Group>
                <Radio value={1}>
                  需要租户（校验 X-Tenant-Id，注入 tenant-id）
                </Radio>
                <Radio value={2}>无需租户（不校验 X-Tenant-Id）</Radio>
              </Radio.Group>
            </Form.Item>
          </Space>
          <Form.Item name="description" label="描述">
            <Input.TextArea placeholder="请输入描述" maxLength={512} rows={2} />
          </Form.Item>
          <Form.Item
            name="requestSchema"
            label="入参定义（JSON Schema）"
            tooltip="网关不按此定义校验参数，仅供门户文档展示；入参、出参定义发布前必填"
            rules={[
              {
                validator: (_rule, value) => {
                  const msg = validateSchemaText(value);
                  return msg
                    ? Promise.reject(new Error(msg))
                    : Promise.resolve();
                },
              },
            ]}
          >
            <SchemaField placeholder='{"type":"object","required":["orderId"],"properties":{"orderId":{"type":"string","description":"订单号","example":"SO2026090100001"}}}' />
          </Form.Item>
          <div className="-mt-4 mb-4 text-xs text-gray-400">
            只描述请求参数：GET 走 query 查询串、其余方法走 JSON 请求体，位置由
            HTTP 方法推导，这里不用写。
          </div>
          <Form.Item
            name="responseSchema"
            label="出参定义（JSON Schema）"
            tooltip="只描述响应体 data 字段；code/msg 是平台统一外壳，门户展示时自动补全"
            rules={[
              {
                validator: (_rule, value) => {
                  const msg = validateSchemaText(value);
                  return msg
                    ? Promise.reject(new Error(msg))
                    : Promise.resolve();
                },
              },
            ]}
          >
            <SchemaField placeholder='{"type":"object","properties":{"orderNo":{"type":"string","description":"订单号","example":"SO2026090100001"}}}' />
          </Form.Item>
          <div className="-mt-4 mb-2 text-xs text-gray-400">
            只描述响应体里的 <code>data</code> 字段；<code>code</code> /{' '}
            <code>msg</code>{' '}
            是平台统一外壳，门户展示时自动补全，这里不用写。入参、出参定义发布前必填。
          </div>
        </Form>
      </Spin>
    </Modal>
  );
}

import { MinusCircleOutlined, PlusOutlined } from '@ant-design/icons';
import { App, Button, Checkbox, Form, Input, Modal, Select } from 'antd';
import { useEffect, useMemo, useState } from 'react';
import { fetchBagEvalConfig, saveBagEvalConfig } from '../../api/scenario';
import type { SceneEvalCatalogItem, SceneEvalRow } from '../../types';
import { previewSceneEval, requiresCustom, validateSceneEvalRow } from '../../utils/sceneEval';

const LOWER_OPS = [
  { value: 'gte', label: '≥' },
  { value: 'gt', label: '>' },
];
const UPPER_OPS = [
  { value: 'lt', label: '<' },
  { value: 'lte', label: '≤' },
];

interface BagEvalConfigModalProps {
  open: boolean;
  bagId?: string;
  bagTitle?: string;
  onClose: () => void;
}

const emptyRow = (): SceneEvalRow => ({
  evalCmd: undefined,
  startTime: '',
  endTime: '',
  custom: '',
  lowerInfinite: true,
  lowerOp: 'gte',
  lowerValue: '',
  upperInfinite: false,
  upperOp: 'lt',
  upperValue: '',
  leak: true,
});

export default function BagEvalConfigModal({ open, bagId, bagTitle, onClose }: BagEvalConfigModalProps) {
  const { message } = App.useApp();
  const [form] = Form.useForm<{ rows: SceneEvalRow[] }>();
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [catalog, setCatalog] = useState<SceneEvalCatalogItem[]>([]);
  const [pingcode, setPingcode] = useState(bagTitle);

  useEffect(() => {
    if (!open || !bagId) return;
    setLoading(true);
    fetchBagEvalConfig(bagId)
      .then((config) => {
        setCatalog(config.catalog ?? []);
        setPingcode(config.pingcodeNumber || bagTitle);
        form.setFieldsValue({
          rows: (config.rows ?? []).map((row) => ({
            ...emptyRow(),
            ...row,
          })),
        });
      })
      .catch((e) => {
        message.error(e instanceof Error ? e.message : '加载评价项配置失败');
        form.setFieldsValue({ rows: [] });
      })
      .finally(() => setLoading(false));
  }, [open, bagId, bagTitle, form, message]);

  const watchedRows = Form.useWatch('rows', form) ?? [];

  const catalogOptions = useMemo(
    () =>
      catalog.map((item) => ({
        value: item.evalCmd,
        label: item.evalCmd,
        desc: item.evalDesc,
      })),
    [catalog],
  );

  const handleSave = async () => {
    if (!bagId) return;
    const values = await form.validateFields();
    const rows = values.rows ?? [];
    try {
      rows.forEach((row, index) => {
        try {
          validateSceneEvalRow(row);
        } catch (e) {
          throw new Error(`第 ${index + 1} 行：${e instanceof Error ? e.message : '配置无效'}`);
        }
      });
    } catch (e) {
      message.error(e instanceof Error ? e.message : '配置无效');
      return;
    }
    setSaving(true);
    try {
      await saveBagEvalConfig(bagId, rows);
      message.success('评价项配置已保存');
      onClose();
    } catch (e) {
      message.error(e instanceof Error ? e.message : '保存失败');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      title={`评价项配置：${pingcode || bagTitle || ''}`}
      open={open}
      confirmLoading={saving}
      okText="确认"
      cancelText="取消"
      width={1080}
      destroyOnHidden
      onOk={() => void handleSave()}
      onCancel={onClose}
    >
      <Form form={form} disabled={loading} initialValues={{ rows: [] }}>
        <Form.List name="rows">
          {(fields, { add, remove }) => (
            <>
              <div className="eval-form-items-header">
                <span />
                <Button type="primary" size="small" icon={<PlusOutlined />} onClick={() => add(emptyRow())}>
                  新增评价
                </Button>
              </div>
              <div className="scene-eval-row-columns">
                <span>评价项</span>
                <span>评价时间段</span>
                <span>自定义</span>
                <span>阈值</span>
                <span>误报/漏报</span>
                <span />
              </div>
              {fields.map((field) => {
                const row = watchedRows[field.name] ?? {};
                const showCustom = requiresCustom(row.evalCmd);
                return (
                  <div key={field.key} className="scene-eval-row">
                    <Form.Item
                      name={[field.name, 'evalCmd']}
                      rules={[{ required: true, message: '请选择评价项' }]}
                      style={{ marginBottom: 0 }}
                    >
                      <Select
                        showSearch
                        optionFilterProp="label"
                        placeholder="选择评价项"
                        options={catalogOptions}
                        optionRender={(option) => (
                          <div className="scene-eval-option">
                            <span>{option.data.value}</span>
                            <span className="scene-eval-option-desc">{option.data.desc}</span>
                          </div>
                        )}
                      />
                    </Form.Item>
                    <div className="scene-eval-time">
                      <Form.Item
                        name={[field.name, 'startTime']}
                        rules={[{ required: true, message: '请填写开始时间' }]}
                        style={{ marginBottom: 8 }}
                      >
                        <Input addonBefore="开始" placeholder="yyyyMMddHHmmss" />
                      </Form.Item>
                      <Form.Item
                        name={[field.name, 'endTime']}
                        rules={[{ required: true, message: '请填写结束时间' }]}
                        style={{ marginBottom: 0 }}
                      >
                        <Input addonBefore="结束" placeholder="yyyyMMddHHmmss" />
                      </Form.Item>
                    </div>
                    <Form.Item name={[field.name, 'custom']} style={{ marginBottom: 0 }}>
                      {showCustom ? <Input placeholder="expect_dir，如 0 / 1 / -1" /> : <Input disabled placeholder="无需自定义" />}
                    </Form.Item>
                    <div className="scene-eval-threshold">
                      <div className="scene-eval-bound">
                        <span>下限</span>
                        <Form.Item name={[field.name, 'lowerOp']} style={{ marginBottom: 0, width: 64 }}>
                          <Select options={LOWER_OPS} disabled={row.lowerInfinite} />
                        </Form.Item>
                        <Form.Item name={[field.name, 'lowerValue']} style={{ marginBottom: 0, flex: 1 }}>
                          <Input placeholder="数值" disabled={row.lowerInfinite} />
                        </Form.Item>
                        <Form.Item name={[field.name, 'lowerInfinite']} valuePropName="checked" style={{ marginBottom: 0 }}>
                          <Checkbox>负无穷</Checkbox>
                        </Form.Item>
                      </div>
                      <div className="scene-eval-bound">
                        <span>上限</span>
                        <Form.Item name={[field.name, 'upperOp']} style={{ marginBottom: 0, width: 64 }}>
                          <Select options={UPPER_OPS} disabled={row.upperInfinite} />
                        </Form.Item>
                        <Form.Item name={[field.name, 'upperValue']} style={{ marginBottom: 0, flex: 1 }}>
                          <Input placeholder="数值" disabled={row.upperInfinite} />
                        </Form.Item>
                        <Form.Item name={[field.name, 'upperInfinite']} valuePropName="checked" style={{ marginBottom: 0 }}>
                          <Checkbox>正无穷</Checkbox>
                        </Form.Item>
                      </div>
                    </div>
                    <Form.Item
                      name={[field.name, 'leak']}
                      style={{ marginBottom: 0 }}
                      getValueProps={(value) => ({ value: value === false ? 'false' : 'true' })}
                      getValueFromEvent={(value) => value === 'true'}
                    >
                      <Select
                        options={[
                          { value: 'true', label: '漏报' },
                          { value: 'false', label: '误报' },
                        ]}
                      />
                    </Form.Item>
                    <MinusCircleOutlined className="eval-form-remove" onClick={() => remove(field.name)} />
                    <div className="scene-eval-preview">
                      预览：{previewSceneEval(row) || '—'}
                    </div>
                  </div>
                );
              })}
              {fields.length === 0 && !loading ? (
                <div className="bag-eval-config-empty">暂无评价项，请先在评测项管理中配置场景库评价项</div>
              ) : null}
            </>
          )}
        </Form.List>
      </Form>
    </Modal>
  );
}

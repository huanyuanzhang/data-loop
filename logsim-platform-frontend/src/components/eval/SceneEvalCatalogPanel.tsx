import { MinusCircleOutlined, PlusOutlined } from '@ant-design/icons';
import { App, Button, Card, Form, Input, Space } from 'antd';
import { useEffect, useState } from 'react';
import { fetchSceneEvalCatalog, saveSceneEvalCatalog } from '../../api/sceneEvalCatalog';
import type { SceneEvalCatalogItem } from '../../types';

export default function SceneEvalCatalogPanel() {
  const { message } = App.useApp();
  const [form] = Form.useForm<{ items: SceneEvalCatalogItem[] }>();
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const items = Form.useWatch('items', form) ?? [];

  const load = () => {
    setLoading(true);
    fetchSceneEvalCatalog()
      .then((next) => form.setFieldsValue({ items: next ?? [] }))
      .catch((e) => {
        message.error(e instanceof Error ? e.message : '加载场景库评价项失败');
        form.setFieldsValue({ items: [] });
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, []);

  const handleSave = async () => {
    const values = await form.validateFields();
    setSaving(true);
    try {
      const saved = await saveSceneEvalCatalog(values.items ?? []);
      form.setFieldsValue({ items: saved ?? [] });
      message.success('场景库评价项已保存');
    } catch (e) {
      message.error(e instanceof Error ? e.message : '保存失败');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card
      className="table-card"
      title={<span>共 {items.length} 个场景库评价项</span>}
      extra={
        <Space>
          <Button onClick={load} loading={loading}>
            刷新
          </Button>
          <Button type="primary" loading={saving} onClick={() => void handleSave()}>
            保存
          </Button>
        </Space>
      }
    >
      <Form form={form} layout="vertical" disabled={loading}>
        <Form.List name="items">
          {(fields, { add, remove }) => (
            <>
              <div className="eval-form-items-header">
                <span>评价命令与指标说明，供场景库评价项配置下拉使用</span>
                <Button type="primary" size="small" icon={<PlusOutlined />} onClick={() => add({ evalCmd: '-', evalDesc: '' })}>
                  添加评测项
                </Button>
              </div>
              <div className="scene-eval-catalog-columns">
                <span>评价命令（如 -matched_acc）</span>
                <span>评价指标说明（如 减速度检测）</span>
                <span />
              </div>
              {fields.map((field) => (
                <Space key={field.key} align="start" className="eval-form-item-row">
                  <Form.Item
                    {...field}
                    name={[field.name, 'evalCmd']}
                    rules={[
                      { required: true, message: '请填写评价命令' },
                      { pattern: /^-\S+/, message: '命令必须以 - 开头' },
                    ]}
                    style={{ flex: 1, marginBottom: 8 }}
                  >
                    <Input placeholder="-matched_acc" />
                  </Form.Item>
                  <Form.Item
                    {...field}
                    name={[field.name, 'evalDesc']}
                    rules={[{ required: true, message: '请填写指标说明' }]}
                    style={{ flex: 1, marginBottom: 8 }}
                  >
                    <Input placeholder="减速度检测" />
                  </Form.Item>
                  <MinusCircleOutlined className="eval-form-remove" onClick={() => remove(field.name)} />
                </Space>
              ))}
              {fields.length === 0 && !loading ? (
                <div className="bag-eval-config-empty">暂无场景库评价项，请添加</div>
              ) : null}
            </>
          )}
        </Form.List>
      </Form>
    </Card>
  );
}

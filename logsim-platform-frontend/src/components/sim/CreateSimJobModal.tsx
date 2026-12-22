import { Form, Input, Modal, Select, message } from 'antd';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { fetchAlgoVersions } from '../../api/algoVersion';
import { fetchEnabledRecordTypes } from '../../api/recordType';
import { createSimJob } from '../../api/sim';
import EvalItemSelector from '../eval/EvalItemSelector';
import type { AlgoVersion, RecordTypeConfig, SelectedEvalItem, SimJob, SimTaskType } from '../../types';
import {
  buildSimJobDetailPath,
  buildSimProjectWorkspacePath,
} from '../../constants/simulation';
import { buildCheckImageDict } from '../../utils/evalConfig';
import { currentUserLabel } from '../../utils/simProjectsStorage';

interface CreateSimJobModalProps {
  open: boolean;
  taskType: SimTaskType;
  /** Used to jump to job detail / workspace after create. */
  projectId: string;
  setOptions: { value: string; label: string }[];
  initialSetIds?: string[];
  onCancel: () => void;
  onSuccess?: (jobs: SimJob[]) => void;
}

export default function CreateSimJobModal({
  open,
  taskType,
  projectId,
  setOptions,
  initialSetIds = [],
  onCancel,
  onSuccess,
}: CreateSimJobModalProps) {
  const navigate = useNavigate();
  const [form] = Form.useForm();
  const [submitting, setSubmitting] = useState(false);
  const [recordTypes, setRecordTypes] = useState<RecordTypeConfig[]>([]);
  const [algoVersions, setAlgoVersions] = useState<AlgoVersion[]>([]);

  useEffect(() => {
    if (!open) return;

    Promise.all([fetchEnabledRecordTypes(), fetchAlgoVersions()])
      .then(([types, versions]) => {
        setRecordTypes(types);
        setAlgoVersions(
          versions.filter(
            (item) =>
              item.status === 'ACTIVE' &&
              !!item.packageBosUri &&
              (!item.algoType || item.algoType === taskType),
          ),
        );
      })
      .catch(() => {
        setRecordTypes([]);
        setAlgoVersions([]);
      });

    form.setFieldsValue({
      taskName: undefined,
      scenarioSetIds: initialSetIds,
      algoVersionId: undefined,
      recordType: undefined,
      evalItems: [],
      msgType: 'install',
      msgPath: undefined,
    });
  }, [open, initialSetIds, form, taskType]);

  useEffect(() => {
    if (!open || recordTypes.length === 0) return;
    const current = form.getFieldValue('recordType');
    if (!current) {
      form.setFieldValue('recordType', recordTypes[0]?.typeCode);
    }
  }, [open, recordTypes, form]);

  const handleSubmit = async () => {
    const values = await form.validateFields();
    const setIds: string[] = values.scenarioSetIds ?? [];
    if (setIds.length === 0) {
      message.warning('请至少选择一个场景集');
      return;
    }

    const evalItems: SelectedEvalItem[] = values.evalItems ?? [];
    const checkImageDict =
      evalItems.length > 0 ? buildCheckImageDict(evalItems) : undefined;

    const baseName = String(values.taskName).trim();
    const nameMap = Object.fromEntries(setOptions.map((option) => [option.value, option.label]));

    setSubmitting(true);
    try {
      const created: SimJob[] = [];
      for (const setId of setIds) {
        const setName = nameMap[setId] ?? setId;
        const taskName = setIds.length === 1 ? baseName : `${baseName} · ${setName}`;
        const algoVersionIds =
          values.algoVersionId != null && values.algoVersionId !== ''
            ? [Number(values.algoVersionId)]
            : [];
        const job = await createSimJob({
          taskName,
          taskType,
          sceneLibIds: [Number(setId)],
          algoVersionIds,
          recordType: values.recordType,
          checkImageDict,
          msgType: values.msgType,
          msgPath: values.msgPath,
          creator: currentUserLabel(),
          projectKey: projectId,
        });
        created.push(job);
      }
      message.success(
        created.length === 1 ? '任务已创建并开始执行' : `已创建并开始执行 ${created.length} 个任务`,
      );
      onSuccess?.(created);
      onCancel();
      if (created.length === 1) {
        navigate(buildSimJobDetailPath(taskType, projectId, created[0].id));
      } else if (created.length > 1) {
        navigate(buildSimProjectWorkspacePath(taskType, projectId, 'jobs'));
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      title="创建任务"
      open={open}
      onOk={handleSubmit}
      onCancel={onCancel}
      confirmLoading={submitting}
      width={640}
      destroyOnClose
      okText="创建"
    >
      <Form form={form} layout="vertical">
        <Form.Item name="taskName" label="任务名称" rules={[{ required: true, message: '请输入任务名称' }]}>
          <Input placeholder="如 高速匝道回归-v2.4" />
        </Form.Item>
        <Form.Item
          name="scenarioSetIds"
          label="场景集"
          rules={[{ required: true, type: 'array', min: 1, message: '请至少选择一个场景集' }]}
        >
          <Select
            mode="multiple"
            placeholder="选择场景集（可多选，每个场景集将创建独立任务）"
            options={setOptions}
            optionFilterProp="label"
          />
        </Form.Item>
        <Form.Item
          name="algoVersionId"
          label="算法包版本"
          extra="留空则使用板卡当前激活/预装 IPTS；填写后会在执行前自动下发并切换（仅显示已上传整包的版本）"
        >
          <Select
            allowClear
            placeholder="可选：选择算法包版本"
            optionFilterProp="label"
            options={algoVersions.map((version) => ({
              value: version.id,
              label: version.algoType
                ? `${version.name}（${version.algoType}）`
                : version.name,
            }))}
            notFoundContent="暂无已上传模型，请先在「算法接入」上传并选择算法类型"
          />
        </Form.Item>
        <Form.Item
          name="recordType"
          label="录制类型"
          rules={[{ required: true, message: '请选择录制类型' }]}
        >
          <Select
            placeholder="选择录制类型"
            optionFilterProp="label"
            options={recordTypes.map((item) => ({
              value: item.typeCode,
              label: item.label,
              title: item.description || item.typeCode,
            }))}
            notFoundContent="暂无录制类型，请先在平台配置 → 录制类型 中维护"
          />
        </Form.Item>
        <Form.Item
          name="evalItems"
          label="评测项"
          rules={[
            {
              required: true,
              validator: async (_, items: SelectedEvalItem[] | undefined) => {
                if (!items || items.length === 0) {
                  throw new Error('请勾选评测项');
                }
              },
            },
          ]}
          extra="按模版树勾选具体评测项；创建后将合并为配置列表下发到评测服务器"
        >
          <EvalItemSelector taskType={taskType} />
        </Form.Item>
        <Form.Item name="msgType" label="消息类型">
          <Select>
            <Select.Option value="install">install</Select.Option>
            <Select.Option value="interface">interface</Select.Option>
          </Select>
        </Form.Item>
        <Form.Item name="msgPath" label="消息路径">
          <Input placeholder="如 /opt/ros/install" />
        </Form.Item>
      </Form>
    </Modal>
  );
}

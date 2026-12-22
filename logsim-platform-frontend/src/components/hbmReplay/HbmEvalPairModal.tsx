import { App, Button, Input, Modal, Space, Steps, Table, Typography } from 'antd';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { fetchHbmEvalCandidates, selectHbmOnnxEval } from '../../api/hbmReplay';
import { fetchOnnxReplayTasks } from '../../api/onnxReplay';
import TableEllipsisCell, { formatDatetime } from '../TableEllipsisCell';
import type { OnnxEvalCandidate, ReplayCase, ReplayTask } from '../../types/onnxReplay';
import { deriveOnnxTaskCaseCounts } from '../../utils/onnxReplayDisplay';

const { Text } = Typography;

interface HbmEvalPairModalProps {
  open: boolean;
  taskId?: string;
  hbmCase?: ReplayCase;
  onClose: () => void;
  onSubmitted: (message: string) => Promise<void> | void;
}

export default function HbmEvalPairModal({
  open,
  taskId,
  hbmCase,
  onClose,
  onSubmitted,
}: HbmEvalPairModalProps) {
  const [step, setStep] = useState<0 | 1>(0);
  const [onnxTasks, setOnnxTasks] = useState<ReplayTask[]>([]);
  const [onnxTaskTotal, setOnnxTaskTotal] = useState(0);
  const [onnxTaskPage, setOnnxTaskPage] = useState(1);
  const [onnxTaskPageSize, setOnnxTaskPageSize] = useState(20);
  const [onnxTaskKeyword, setOnnxTaskKeyword] = useState('');
  const [onnxTasksLoading, setOnnxTasksLoading] = useState(false);
  const [selectedOnnxTaskId, setSelectedOnnxTaskId] = useState<string>();
  const [candidates, setCandidates] = useState<OnnxEvalCandidate[]>([]);
  const [candidatesLoading, setCandidatesLoading] = useState(false);
  const [selectedOnnxCaseId, setSelectedOnnxCaseId] = useState<string>();
  const [submitting, setSubmitting] = useState(false);
  const { message } = App.useApp();

  const loadOnnxTasks = useCallback(async (page: number, pageSize: number, keyword: string) => {
    setOnnxTasksLoading(true);
    try {
      const result = await fetchOnnxReplayTasks({
        page,
        pageSize,
        keyword: keyword || undefined,
        status: 'SUCCEEDED',
        artifactsArchived: false,
      });
      setOnnxTasks(result.records ?? []);
      setOnnxTaskTotal(result.total ?? 0);
    } catch (requestError) {
      setOnnxTasks([]);
      setOnnxTaskTotal(0);
      message.error(requestError instanceof Error ? requestError.message : '加载 ONNX 任务失败');
    } finally {
      setOnnxTasksLoading(false);
    }
  }, [message]);

  useEffect(() => {
    if (!open || !hbmCase) {
      return;
    }
    setStep(0);
    setSelectedOnnxTaskId(undefined);
    setSelectedOnnxCaseId(undefined);
    setCandidates([]);
    setOnnxTaskPage(1);
    setOnnxTaskPageSize(20);
    setOnnxTaskKeyword('');
    void loadOnnxTasks(1, 20, '');
  }, [hbmCase, loadOnnxTasks, open]);

  const selectedOnnxTask = useMemo(
    () => onnxTasks.find((item) => item.id === selectedOnnxTaskId),
    [onnxTasks, selectedOnnxTaskId],
  );

  const goNext = async () => {
    if (!taskId || !hbmCase || !selectedOnnxTaskId) return;
    setStep(1);
    setCandidatesLoading(true);
    try {
      const next = await fetchHbmEvalCandidates(taskId, hbmCase.id, selectedOnnxTaskId);
      setCandidates(next);
      if (next.length === 1) {
        setSelectedOnnxCaseId(next[0].caseId);
      } else {
        setSelectedOnnxCaseId(undefined);
      }
    } catch (requestError) {
      setCandidates([]);
      message.error(requestError instanceof Error ? requestError.message : '加载同 bag 产物失败');
    } finally {
      setCandidatesLoading(false);
    }
  };

  const submit = async () => {
    if (!taskId || !hbmCase || !selectedOnnxCaseId) return;
    setSubmitting(true);
    try {
      const result = await selectHbmOnnxEval(taskId, hbmCase.id, selectedOnnxCaseId);
      await onSubmitted(result.message);
    } catch (requestError) {
      message.error(requestError instanceof Error ? requestError.message : '提交评测失败');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      className="hbm-eval-pair-modal"
      title="选择未归档 ONNX 任务并发起评测"
      open={open}
      onCancel={onClose}
      width={920}
      destroyOnHidden
      styles={{ body: { overflowX: 'hidden' } }}
      footer={
        <Space>
          {step === 1 ? (
            <Button onClick={() => setStep(0)}>上一步</Button>
          ) : (
            <Button onClick={onClose}>取消</Button>
          )}
          <Button
            type="primary"
            disabled={step === 0 ? !selectedOnnxTaskId : !selectedOnnxCaseId}
            loading={step === 0 ? candidatesLoading : submitting}
            onClick={() => {
              if (step === 0) {
                void goNext();
                return;
              }
              void submit();
            }}
          >
            {step === 0 ? '下一步：同 bag 产物' : '提交评测'}
          </Button>
        </Space>
      }
    >
      <Steps
        size="small"
        current={step}
        style={{ marginBottom: 16 }}
        items={[
          { title: '选未归档 ONNX 任务' },
          { title: '选同 bag 产物' },
        ]}
      />

      <div className="hbm-eval-pair__context">
        <div>
          <div className="hbm-eval-pair__label">当前 HBM bag</div>
          <div className="hbm-eval-pair__value" title={hbmCase?.issueId}>
            {hbmCase?.issueId || '-'}
          </div>
        </div>
        <div>
          <div className="hbm-eval-pair__label">已选 ONNX 任务</div>
          <div className="hbm-eval-pair__value" title={selectedOnnxTask?.name}>
            {selectedOnnxTask?.name || (step === 0 ? '尚未选择' : selectedOnnxTaskId || '-')}
          </div>
        </div>
      </div>

      {step === 0 ? (
        <div className="hbm-eval-pair__body">
          <Text type="secondary">只列出未归档且已成功的 ONNX / COMPARE 任务，不从模型库绑定。</Text>
          <Input.Search
            allowClear
            placeholder="搜索 ONNX 任务名称"
            value={onnxTaskKeyword}
            onChange={(event) => setOnnxTaskKeyword(event.target.value)}
            onSearch={(value) => {
              setOnnxTaskPage(1);
              void loadOnnxTasks(1, onnxTaskPageSize, value.trim());
            }}
          />
          <Table<ReplayTask>
            className="hbm-eval-pair-table"
            rowKey="id"
            loading={onnxTasksLoading}
            size="small"
            tableLayout="fixed"
            dataSource={onnxTasks}
            onRow={(record) => ({
              onClick: () => {
                setSelectedOnnxTaskId(record.id);
                setSelectedOnnxCaseId(undefined);
              },
            })}
            rowSelection={{
              type: 'radio',
              columnWidth: 48,
              selectedRowKeys: selectedOnnxTaskId ? [selectedOnnxTaskId] : [],
              onChange: (keys) => {
                setSelectedOnnxTaskId(String(keys[0] ?? ''));
                setSelectedOnnxCaseId(undefined);
              },
            }}
            pagination={{
              current: onnxTaskPage,
              pageSize: onnxTaskPageSize,
              total: onnxTaskTotal,
              showSizeChanger: true,
              pageSizeOptions: [10, 20, 50, 100],
              showTotal: (count) => `共 ${count} 条`,
              onChange: (nextPage, nextPageSize) => {
                const pageSizeChanged = nextPageSize !== onnxTaskPageSize;
                const page = pageSizeChanged ? 1 : nextPage;
                setOnnxTaskPage(page);
                setOnnxTaskPageSize(nextPageSize);
                void loadOnnxTasks(page, nextPageSize, onnxTaskKeyword.trim());
              },
            }}
            columns={[
              {
                title: '任务',
                dataIndex: 'name',
                ellipsis: true,
                render: (value?: string) => <TableEllipsisCell text={value} />,
              },
              {
                title: '模型',
                width: 140,
                ellipsis: true,
                render: (_, record) => <TableEllipsisCell text={record.modelName || '-'} />,
              },
              {
                title: 'Case',
                width: 72,
                render: (_, record) => deriveOnnxTaskCaseCounts(record).succeeded,
              },
              {
                title: '时间',
                dataIndex: 'createdAt',
                width: 148,
                render: (value?: string) => formatDatetime(value),
              },
            ]}
            locale={{ emptyText: '暂无未归档的已成功 ONNX 任务' }}
          />
        </div>
      ) : (
        <div className="hbm-eval-pair__body">
          <Text type="secondary">
            在已选任务里找与当前 HBM bag 同名、且未归档的成功产物。
          </Text>
          <Table<OnnxEvalCandidate>
            className="hbm-eval-pair-table"
            rowKey="caseId"
            loading={candidatesLoading}
            size="small"
            tableLayout="fixed"
            dataSource={candidates}
            pagination={false}
            onRow={(record) => ({
              onClick: () => setSelectedOnnxCaseId(record.caseId),
            })}
            rowSelection={{
              type: 'radio',
              columnWidth: 48,
              selectedRowKeys: selectedOnnxCaseId ? [selectedOnnxCaseId] : [],
              onChange: (keys) => setSelectedOnnxCaseId(String(keys[0] ?? '')),
            }}
            columns={[
              {
                title: 'Bag',
                dataIndex: 'issueId',
                width: 180,
                ellipsis: true,
                render: (value?: string) => <TableEllipsisCell text={value} />,
              },
              {
                title: '状态',
                dataIndex: 'status',
                width: 100,
              },
              {
                title: '产物前缀',
                dataIndex: 'productPrefix',
                ellipsis: true,
                render: (value?: string) => <TableEllipsisCell text={value} />,
              },
              {
                title: '时间',
                dataIndex: 'createdAt',
                width: 148,
                render: (value?: string) => formatDatetime(value),
              },
            ]}
            locale={{ emptyText: '该 ONNX 任务里没有与当前 bag 同名的未归档产物' }}
          />
        </div>
      )}
    </Modal>
  );
}

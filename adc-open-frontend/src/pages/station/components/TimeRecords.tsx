/**
 * 时段记录 — 表格（对齐后端 StationRecord），支持删除记录
 */
import { DeleteOutlined } from '@ant-design/icons';
import { Popconfirm, Table, Tag, message } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { fmtDuration, fmtHms } from '../hooks/useTagTimer';
import { stationDeleteRecord } from '../service';
import { useStyles } from '../style';
import type { StationRecord } from '../types';
import { useState } from 'react';

interface TimeRecordsProps {
  records: StationRecord[];
  loading: boolean;
  stationToken: string;
  onDeleted?: () => void;
}

const INPUT_MODE_TEXT: Record<number, string> = { 1: '实时打点', 2: '手工补录' };
const STATUS_COLOR: Record<number, string> = { 1: 'default', 2: 'success', 3: 'error' };
const STATUS_TEXT: Record<number, string> = { 1: '待筛选', 2: '已筛选', 3: '已作废' };

export default function TimeRecords({ records, loading, stationToken, onDeleted }: TimeRecordsProps) {
  const { styles } = useStyles();
  const [messageApi, ctxHolder] = message.useMessage();
  const [deletingId, setDeletingId] = useState<number | null>(null);

  const handleDelete = async (record: StationRecord) => {
    setDeletingId(record.recordId);
    try {
      await stationDeleteRecord({
        stationToken,
        recordId: record.recordId,
        clientRequestId: `del-${Date.now()}-${record.recordId}`,
      });
      messageApi.success('记录已删除');
      onDeleted?.();
    } catch (e) {
      messageApi.error((e as Error).message || '删除失败');
    } finally {
      setDeletingId(null);
    }
  };

  const columns: ColumnsType<StationRecord> = [
    { title: '标签', dataIndex: 'tagName', width: 130, fixed: 'left' },
    { title: '标签值', dataIndex: 'tagValue', width: 170 },
    {
      title: '开始时间', dataIndex: 'startTime', width: 120,
      render: (v: number) => <span className={styles.mono}>{fmtHms(v)}</span>,
    },
    {
      title: '结束时间', dataIndex: 'endTime', width: 120,
      render: (v: number) => <span className={styles.mono}>{fmtHms(v)}</span>,
    },
    {
      title: '时长', dataIndex: 'durationMs', width: 90,
      render: (v: number) => <span className={styles.mono}>{fmtDuration(v)}</span>,
    },
    {
      title: '来源', dataIndex: 'inputMode', width: 100,
      render: (v: number) => <Tag>{INPUT_MODE_TEXT[v] || v}</Tag>,
    },
    {
      title: '状态', dataIndex: 'recordStatus', width: 90,
      render: (v: number) => <Tag color={STATUS_COLOR[v]}>{STATUS_TEXT[v] || v}</Tag>,
    },
    {
      title: '记录 ID', dataIndex: 'recordId', width: 100,
      render: (v: number) => <code className={styles.mono}>{v}</code>,
    },
    {
      title: '操作', key: 'action', width: 70, fixed: 'right',
      render: (_: unknown, record: StationRecord) => (
        <Popconfirm
          title="确认删除该记录？"
          description="删除后不可恢复"
          onConfirm={() => handleDelete(record)}
          okText="删除"
          cancelText="取消"
          okButtonProps={{ danger: true }}
        >
          <DeleteOutlined
            style={{ color: '#ff4d4f', cursor: 'pointer', fontSize: 15 }}
            spin={deletingId === record.recordId}
          />
        </Popconfirm>
      ),
    },
  ];

  return (
    <div className={styles.panelCard} style={{ padding: '16px 20px' }}>
      {ctxHolder}
      <div className={styles.recHeader}>
        <div className={styles.note}>
          共 {records.length} 条时段记录
        </div>
      </div>
      <Table<StationRecord>
        columns={columns}
        dataSource={records}
        rowKey="recordId"
        loading={loading}
        size="small"
        pagination={{ pageSize: 20, showSizeChanger: false }}
        scroll={{ x: 1080 }}
      />
    </div>
  );
}

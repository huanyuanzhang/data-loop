import { Table, Tag } from 'antd';
import type { CheckerItemResult } from '../../utils/checkerResult';
import { formatCheckerData } from '../../utils/checkerResult';

interface CheckerResultTableProps {
  items: CheckerItemResult[];
  loading?: boolean;
}

export default function CheckerResultTable({ items, loading }: CheckerResultTableProps) {
  if (items.length === 0) {
    return (
      <div style={{ color: '#86909c', padding: '16px 0' }}>
        暂无评测项明细，请确认任务已配置评测项且评价阶段已完成。
      </div>
    );
  }

  return (
    <Table<CheckerItemResult>
      rowKey={(row) => `${row.evalName}/${row.checkerKey}`}
      loading={loading}
      dataSource={items}
      pagination={false}
      size="middle"
      columns={[
        { title: '评测项', dataIndex: 'evalName', width: 160, ellipsis: true },
        { title: 'Checker', dataIndex: 'cnName', ellipsis: true },
        {
          title: '结果',
          dataIndex: 'passed',
          width: 88,
          render: (passed: boolean) => (
            <Tag color={passed ? 'success' : 'error'} bordered={false}>
              {passed ? 'PASS' : 'FAIL'}
            </Tag>
          ),
        },
        {
          title: '说明',
          dataIndex: 'msg',
          ellipsis: true,
          render: (msg: string, record) => msg || (record.passed ? '-' : '未通过'),
        },
        {
          title: '数据',
          dataIndex: 'data',
          width: 200,
          ellipsis: true,
          render: (data: unknown) => {
            const text = formatCheckerData(data);
            return text === '-' ? '-' : <span title={text}>{text.replace(/\s+/g, ' ').slice(0, 80)}</span>;
          },
        },
      ]}
      expandable={{
        expandedRowRender: (record) =>
          record.data != null ? (
            <pre className="eval-checker-pre eval-checker-pre-inline">{formatCheckerData(record.data)}</pre>
          ) : null,
        rowExpandable: (record) => record.data != null,
      }}
    />
  );
}

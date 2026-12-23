import { ReloadOutlined } from '@ant-design/icons'
import { Button, Card, Table, Tag, message } from 'antd'
import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { getErrorMessage } from '../api/http'
import { searchApi } from '../api/search'
import type { SearchHistoryRecord } from '../types'

/** 历史重现传参（navigate state）：SearchPage 一次性消费后清残留态 */
export interface SearchReplayState {
  replay: {
    mode: 'TEXT' | 'CLIP' | 'IMAGE'
    queryText?: string
    indexCodes?: string
    strategyCode?: string
    filterJson?: string
    imageHint?: string
    historyId?: number
  }
}

function replayStateFor(record: SearchHistoryRecord): SearchReplayState {
  if (record.searchType === 'IMAGE_TO_IMAGE') {
    return {
      replay: {
        mode: 'IMAGE',
        imageHint: record.queryImageHint || '（无参考图提示）',
        indexCodes: record.indexCodes || '',
        historyId: record.id,
      },
    }
  }
  return {
    replay: {
      mode: record.searchType === 'TEXT_TO_CLIP' ? 'CLIP' : 'TEXT',
      queryText: record.queryText || '',
      indexCodes: record.indexCodes || '',
      strategyCode: record.strategyCode || '',
      filterJson: record.filterJson || '',
      historyId: record.id,
    },
  }
}

export function HistoryPage() {
  const [rows, setRows] = useState<SearchHistoryRecord[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(false)
  const navigate = useNavigate()

  const load = useCallback(async (p = page) => {
    setLoading(true)
    try {
      const res = await searchApi.listHistory(p, 20)
      setRows(res.records)
      setTotal(res.total)
    } catch (e) {
      message.error(getErrorMessage(e))
    } finally {
      setLoading(false)
    }
  }, [page])

  useEffect(() => {
    load(page)
  }, [load, page])

  return (
    <div>
      <div className="page-header-bar">
        <div>
          <h2 className="page-title">检索历史</h2>
          <p className="page-subtitle">记录历史文搜图 / 图搜图查询、使用策略、命中数与耗时拆解，便于效果复盘</p>
        </div>
        <Button icon={<ReloadOutlined />} onClick={() => load(page)}>刷新</Button>
      </div>

      <Card>
        <Table
          rowKey="id"
          loading={loading}
          dataSource={rows}
          pagination={{
            current: page,
            pageSize: 20,
            total,
            onChange: (p) => setPage(p),
          }}
          columns={[
            {
              title: '类型',
              dataIndex: 'searchType',
              width: 140,
              render: (v: string) => (
                <Tag color={v === 'TEXT_TO_IMAGE' ? 'blue' : v === 'IMAGE_TO_IMAGE' ? 'purple' : 'cyan'}>{v}</Tag>
              ),
            },
            { title: '索引编码', dataIndex: 'indexCodes', width: 180 },
            { title: '策略编码', dataIndex: 'strategyCode', width: 160, render: (v: string) => v || '-' },
            {
              title: '查询内容 / 参考图提示',
              render: (_, r) => r.queryText || r.queryImageHint || '-',
              ellipsis: true,
            },
            { title: '命中数', dataIndex: 'resultCount', width: 90 },
            { title: '耗时', dataIndex: 'totalLatencyMs', width: 100, render: (v: number) => `${v}ms` },
            { title: '时间', dataIndex: 'createdAt', width: 200 },
            {
              title: '操作',
              width: 90,
              render: (_, r) => (
                <Button
                  size="small"
                  type="link"
                  style={{ padding: 0 }}
                  onClick={() => navigate('/search', { state: replayStateFor(r) })}
                >
                  重现
                </Button>
              ),
            },
          ]}
        />
      </Card>
    </div>
  )
}

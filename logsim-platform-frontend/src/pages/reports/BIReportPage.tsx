import { Column } from '@ant-design/charts';
import { Card, Col, Progress, Row, Statistic, Table } from 'antd';
import { biMetrics } from '../../mock/data';

export default function BIReportPage() {
  return (
    <div className="page-stack">
      <div className="page-title">监控大盘</div>

      <Row gutter={[16, 16]}>
        <Col xs={24} sm={8}>
          <Card className="stat-card">
            <Statistic title="今日吞吐（场景/小时）" value={biMetrics.throughput} />
          </Card>
        </Col>
        <Col xs={24} sm={8}>
          <Card className="stat-card">
            <Statistic title="CPU 利用率" value={biMetrics.cpuUtilization} suffix="%" precision={1} />
            <Progress percent={biMetrics.cpuUtilization} showInfo={false} strokeColor="#165DFF" />
          </Card>
        </Col>
        <Col xs={24} sm={8}>
          <Card className="stat-card">
            <Statistic title="GPU 利用率" value={biMetrics.gpuUtilization} suffix="%" precision={1} />
            <Progress percent={biMetrics.gpuUtilization} showInfo={false} strokeColor="#00B42A" />
          </Card>
        </Col>
      </Row>

      <Row gutter={[16, 16]} style={{ marginTop: 16 }}>
        <Col xs={24} xl={12}>
          <Card title="失败原因 Top N" className="chart-card">
            <Table
              rowKey="reason"
              size="small"
              pagination={false}
              dataSource={biMetrics.topFailures}
              columns={[
                { title: '原因', dataIndex: 'reason' },
                { title: '次数', dataIndex: 'count', width: 80 },
              ]}
            />
          </Card>
        </Col>
        <Col xs={24} xl={12}>
          <Card title="各算法版本通过率趋势" className="chart-card">
            <Column
              height={260}
              data={biMetrics.algoTrend}
              xField="version"
              yField="passRate"
              axis={{ y: { title: '通过率 (%)' } }}
              style={{ fill: '#165DFF' }}
              label={{ text: (d: { passRate: number }) => `${d.passRate}%`, style: { fill: '#4e5969' } }}
            />
          </Card>
        </Col>
      </Row>
    </div>
  );
}

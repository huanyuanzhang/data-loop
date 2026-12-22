import { Col, Row, Statistic } from 'antd';
import type { EvalScoreSummary } from '../../utils/checkerResult';

interface EvalScoreCardsProps {
  scores: EvalScoreSummary;
  overallPassed?: boolean;
}

function scoreColor(value: number | null, isSafety = false) {
  if (value == null) return undefined;
  if (isSafety && value < 100) return '#f53f3f';
  if (value >= 90) return '#00b42a';
  if (value >= 70) return '#ff7d00';
  return '#f53f3f';
}

export default function EvalScoreCards({ scores, overallPassed }: EvalScoreCardsProps) {
  const cards: { title: string; value: number | null; safety?: boolean }[] = [
    { title: '总分', value: scores.totalScore },
    { title: '安全', value: scores.safety, safety: true },
    { title: '合规', value: scores.compliance },
    { title: '舒适', value: scores.comfort },
    { title: '进度', value: scores.progress },
  ];

  return (
    <Row gutter={[16, 16]} className="eval-score-cards">
      {cards.map((card) => (
        <Col xs={12} sm={8} md={4} key={card.title}>
          <div className="eval-score-card">
            <Statistic
              title={card.title}
              value={card.value ?? '-'}
              suffix={card.value != null ? '分' : undefined}
              valueStyle={{
                color: card.value != null ? scoreColor(card.value, card.safety) : '#86909c',
                fontSize: card.title === '总分' ? 28 : 22,
              }}
            />
          </div>
        </Col>
      ))}
      {overallPassed != null && (
        <Col xs={12} sm={8} md={4}>
          <div className="eval-score-card">
            <Statistic
              title="Case 结论"
              value={overallPassed ? 'PASS' : 'FAIL'}
              valueStyle={{ color: overallPassed ? '#00b42a' : '#f53f3f', fontSize: 22 }}
            />
          </div>
        </Col>
      )}
    </Row>
  );
}

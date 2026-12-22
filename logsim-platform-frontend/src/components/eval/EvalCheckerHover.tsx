import { Popover } from 'antd';
import {
  deriveEvalVerdict,
  groupCheckerItemsByEval,
  parseCheckerBundle,
  type CheckerEvalGroup,
  type CheckerItemResult,
} from '../../utils/checkerResult';

interface EvalCheckerHoverProps {
  checkerResult?: string | null;
  result?: string | null;
  items?: CheckerItemResult[];
}

function EvalItemDotList({ items }: { items: CheckerItemResult[] }) {
  if (items.length === 0) {
    return <span className="eval-result-popover-empty">暂无评测项明细</span>;
  }
  return (
    <div className="eval-result-popover-list">
      {items.map((item) => (
        <div key={`${item.evalName}/${item.checkerKey}`} className="eval-result-popover-item">
          <span className={`eval-result-dot eval-result-dot--${item.passed ? 'pass' : 'fail'}`} />
          <div className="eval-result-popover-text">
            <span className="eval-result-popover-name">{item.cnName}</span>
            {!item.passed && item.msg ? (
              <span className="eval-result-popover-msg">{item.msg}</span>
            ) : null}
          </div>
        </div>
      ))}
    </div>
  );
}

function EvalResultTag({ group }: { group: CheckerEvalGroup }) {
  const tone = group.failCount === 0 ? 'pass' : 'fail';
  return (
    <Popover
      title={group.evalName}
      trigger="hover"
      placement="bottomLeft"
      overlayClassName="eval-result-popover"
      content={<EvalItemDotList items={group.items} />}
    >
      <span className={`eval-result-tag eval-result-tag--${tone}`} title={group.evalName}>
        <span className="eval-result-tag__dot" />
        <span className="eval-result-tag__name">{group.evalName}</span>
      </span>
    </Popover>
  );
}

export function EvalResultTags({
  items,
  empty = '-',
  maxVisible = 2,
}: {
  items: CheckerItemResult[];
  empty?: string;
  maxVisible?: number;
}) {
  const groups = groupCheckerItemsByEval(items);
  if (groups.length === 0) {
    return <span className="eval-result-empty">{empty}</span>;
  }
  const limit = Number.isFinite(maxVisible) && maxVisible > 0 ? maxVisible : groups.length;
  const visible = groups.slice(0, limit);
  const hidden = groups.slice(limit);
  return (
    <div className="eval-result-tags">
      {visible.map((group) => (
        <EvalResultTag key={group.evalName} group={group} />
      ))}
      {hidden.length > 0 ? (
        <Popover
          title="更多评价"
          trigger="hover"
          placement="bottomLeft"
          overlayClassName="eval-result-popover"
          content={
            <div className="eval-result-more-list">
              {hidden.map((group) => (
                <EvalResultTag key={group.evalName} group={group} />
              ))}
            </div>
          }
        >
          <span className="eval-result-tag eval-result-tag--more">+{hidden.length}</span>
        </Popover>
      ) : null}
    </div>
  );
}

export function EvalCheckerPopoverContent({ checkerResult }: { checkerResult?: string | null }) {
  const bundle = parseCheckerBundle(checkerResult ?? '');
  return <EvalItemDotList items={bundle.items} />;
}

export default function EvalCheckerHover({
  checkerResult,
  result,
  items,
}: EvalCheckerHoverProps) {
  const bundle = parseCheckerBundle(checkerResult ?? '');
  const bundleItems = items ?? bundle.items;
  if (bundleItems.length > 0) {
    return <EvalResultTags items={bundleItems} />;
  }
  const verdict = deriveEvalVerdict(bundle, result);
  if (verdict === 'UNKNOWN') return <span className="eval-result-empty">-</span>;
  const tone = verdict === 'PASS' ? 'pass' : verdict === 'FAIL' ? 'fail' : 'pending';
  const label = verdict === 'PASS' ? '通过' : verdict === 'FAIL' ? '未通过' : '评测中';
  const hint =
    bundle.resultCode != null && bundle.resultCode !== 0
      ? `result_code=${bundle.resultCode}`
      : undefined;
  return (
    <span className={`eval-result-tag eval-result-tag--${tone}`} title={hint}>
      <span className="eval-result-tag__dot" />
      <span className="eval-result-tag__name">{label}</span>
    </span>
  );
}

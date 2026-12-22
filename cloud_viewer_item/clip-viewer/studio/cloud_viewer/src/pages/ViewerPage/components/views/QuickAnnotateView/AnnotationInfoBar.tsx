/**
 * AnnotationInfoBar - 标注信息栏
 *
 * 编辑中的草稿/结果的属性面板，动态展开/收起。
 * 包含：帧范围控制（起止/单帧/区间）、类型/坐标/尺寸/heading 编辑、保存/取消。
 *
 * @module pages/ViewerPage/components/views/QuickAnnotateView/AnnotationInfoBar
 */

import { memo, useCallback, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

import type { AnnotationApi, AnnotationDraft } from '../../../../../types/annotation'
import { TYPE_CN, draftWhy } from '../../../../../hooks/useAnnotation'
import { SUB_TYPE_DEFS, subTypeCodeByName } from './layers/instances/obstacleSubTypes'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'

/** 类型下拉框兜底选项值：草稿类型匹配不到映射表时（旧数据 rider/cone 等）展示原值 */
const LEGACY_TYPE_VALUE = '__legacy__'

/** 类型下拉框「未选类型」选项值（哨兵；type=null 时选中，文案显示 "null"） */
const NULL_TYPE_VALUE = '__null__'

/** 类型下拉选项（按子类型编码升序；Object 数字键天然升序遍历） */
const SUB_TYPE_OPTIONS = Object.entries(SUB_TYPE_DEFS).map(([code, def]) => ({
  code,
  text: `${code}-${def.name}`,
}))

interface AnnotationInfoBarProps {
  annotation: AnnotationApi
  currentFrame: number
  onSeek: (frame: number) => void
  /** 播放状态：播放中漏检帧输入框只读实时跟随当前帧（暂停后才可编辑） */
  isPlaying: boolean
}

/** 草稿标识 chip */
function DraftChip({ annotation }: { annotation: AnnotationApi }) {
  const d = annotation.active!
  const cls = d.kind === 'miss' ? 'miss' : d.kind === 'hd' ? 'hd' : 'fp'
  const label =
    d.kind === 'miss'
      ? `漏检 GT-${d.gid}`
      : d.kind === 'hd'
        ? `修改 GT-${d.gid}（${d.fpId}）`
        : `误检 GT-${d.gid}（${d.fpId}）`

  return <span className={`draft-chip ${cls}`}>{label}</span>
}

/** 输入字段 */
function Field({
  label,
  children,
}: {
  label: string
  children: ReactNode
}) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {children}
    </label>
  )
}

/** 只读数值展示项（误检属性来自 topic 实时数据，仅作展示不可编辑） */
function ReadField({ label, value }: { label: string; value: string }) {
  return (
    <div className="fp-read-field">
      <span className="fp-read-label">{label}</span>
      <span className="fp-read-value">{value}</span>
    </div>
  )
}

/** 类型下拉框（漏检/修改/误检共用）：首项 null（未选类型）+ {编码}-{名称}，选中走 applyType 统一写入 */
function TypeSelect({
  draft,
  annotation,
}: {
  draft: AnnotationDraft
  annotation: AnnotationApi
}) {
  const handleSelect = useCallback(
    (value: string) => {
      if (value === NULL_TYPE_VALUE) {
        annotation.applyType(null)
        return
      }
      // 兜底选项 / 非法值：保持现状
      if (value === LEGACY_TYPE_VALUE) return
      const code = Number(value)
      if (SUB_TYPE_DEFS[code] == null) return
      annotation.applyType(code)
    },
    [annotation],
  )

  // 当前选中：type 与 subType 均空 → null 项；优先 subType；
  // 旧数据无 subType 时按名称反查（大小写不敏感，如 'NONSTANDARD_VEHICLE' → 23）。
  // 均匹配不到（rider/cone 等 legacy 值）→ 渲染兜底选项展示原值，不丢数据
  const selectedValue = (() => {
    if (draft.type == null && draft.subType == null) return NULL_TYPE_VALUE
    if (draft.subType != null && SUB_TYPE_DEFS[draft.subType] != null)
      return String(draft.subType)
    const code = subTypeCodeByName(draft.type ?? '')
    return code != null ? String(code) : LEGACY_TYPE_VALUE
  })()

  return (
    <Select value={selectedValue} onValueChange={handleSelect}>
      <SelectTrigger className="type-select-trigger h-7 w-[130px] border-border bg-card px-1.5 font-medium text-foreground shadow-none">
        <SelectValue />
      </SelectTrigger>
      {/* 选项多（null + 23 项），面板向上展开（side=top），空间不足自动翻转 */}
      <SelectContent side="top" sideOffset={4} className="max-h-[160px]">
        <SelectItem value={NULL_TYPE_VALUE}>null</SelectItem>
        {selectedValue === LEGACY_TYPE_VALUE && (
          <SelectItem value={LEGACY_TYPE_VALUE}>
            {(draft.type && (TYPE_CN[draft.type] || draft.type)) || 'null'}
          </SelectItem>
        )}
        {SUB_TYPE_OPTIONS.map((o) => (
          <SelectItem key={o.code} value={o.code}>
            {o.text}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

/** 误检只读展示卡片：属性来自 topic 实时数据（快照），目标移出当前帧则回退到草稿坐标 */
function FpReadonlyCard({ annotation }: { annotation: AnnotationApi }) {
  const d = annotation.active
  if (!d || d.kind !== 'fp') return null

  // 实时快照优先：目标移动/尺寸变化时展示跟随实时位置；无快照时回退草稿值
  const snap = annotation.obstacleSnapshots.find((s) => String(s.id) === d.fpId)
  const x = snap?.x ?? d.x0
  const y = snap?.y ?? d.y0
  const z = snap?.z ?? d.z0
  const l = snap?.l ?? d.l
  const w = snap?.w ?? d.w
  const h = snap?.h ?? d.h
  const hd = snap ? (snap.theta * 180) / Math.PI : d.hd
  const fmt = (v: number | null | undefined, digits = 2) =>
    v == null ? '—' : v.toFixed(digits)

  return (
    <div className="fp-read-card">
      <div className="fp-read-field">
        <span className="fp-read-label">类型</span>
        <TypeSelect draft={d} annotation={annotation} />
      </div>
      <ReadField label="目标 ID" value={d.fpId ?? '—'} />
      <ReadField label="x" value={fmt(x)} />
      <ReadField label="y" value={fmt(y)} />
      <ReadField label="z" value={fmt(z)} />
      <ReadField label="长" value={fmt(l)} />
      <ReadField label="宽" value={fmt(w)} />
      <ReadField label="高" value={fmt(h)} />
      <ReadField label="heading" value={`${fmt(hd, 1)}°`} />
    </div>
  )
}

function AnnotationInfoBar({ annotation, isPlaying }: AnnotationInfoBarProps) {
  const d = annotation.active
  const isMiss = d?.kind === 'miss'

  // ===== 事件处理（hooks 必须全部在早退之前调用，满足 rules-of-hooks）=====
  const handleF0Input = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const v = parseInt(e.target.value)
      if (!isNaN(v)) {
        annotation.setDraftField('f0', Math.max(1, v))
      }
    },
    [annotation],
  )

  const handleF1Input = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const v = parseInt(e.target.value)
      if (!isNaN(v)) {
        annotation.setDraftField('f1', v)
        annotation.setSingleMode(false)
      }
    },
    [annotation],
  )

  const handleCoordInput = useCallback(
    (field: 'x' | 'y' | 'z', value: string) => {
      const v = parseFloat(value)
      if (isNaN(v)) return
      if (isMiss) {
        // miss: 写入对应关键帧坐标
        if (field === 'x') {
          annotation.setDraftField(
            annotation.activeKf === 'start' ? 'x0' : 'x1',
            v,
          )
        } else if (field === 'y') {
          annotation.setDraftField(
            annotation.activeKf === 'start' ? 'y0' : 'y1',
            v,
          )
        } else {
          annotation.setDraftField(
            annotation.activeKf === 'start' ? 'z0' : 'z1',
            v,
          )
        }
      } else {
        // fp/hd: 同时写入 x0=x1, y0=y1
        if (field === 'x') {
          annotation.setDraftField('x0', v)
          annotation.setDraftField('x1', v)
        } else if (field === 'y') {
          annotation.setDraftField('y0', v)
          annotation.setDraftField('y1', v)
        } else {
          annotation.setDraftField('z0', v)
          annotation.setDraftField('z1', v)
        }
      }
    },
    [annotation, isMiss],
  )

  if (!d) return null

  const isSingle = d.single
  const why = draftWhy(d)
  const blockSave = annotation.correcting && !!why
  // 播放中帧输入框只读实时跟随（漏检/误检）：仅「当前激活的关键帧」输入框跟随当前帧，
  // 非激活的关键帧保持已存帧号——激活「止」寻帧时「起」帧号不能被带着变
  const frameFollow = (isMiss || d.kind === 'fp') && isPlaying
  const frameStartReadonly = frameFollow && annotation.activeKf === 'start'
  const frameEndReadonly = frameFollow && annotation.activeKf === 'end'

  // 当前关键帧对应的坐标值
  const useStart = isMiss ? annotation.activeKf === 'start' : true
  const coordX = useStart ? d.x0 : d.x1
  const coordY = useStart ? d.y0 : d.y1
  const coordZ = useStart ? d.z0 : d.z1
  // 漏检 heading 起/止独立：起 → hd，止 → hdEnd（未设置回退起朝向）；其余类型仅 hd
  const hdValue = isMiss && !useStart ? (d.hdEnd ?? d.hd) : d.hd

  return (
    <div className="annotation-info-bar">
      <DraftChip annotation={annotation} />

      {/* 帧范围控制：误检的坐标/尺寸/朝向只读（来自 topic），帧号仍可输入调整；
          漏检播放中：帧输入框只读实时跟随当前帧，暂停捕获后才可编辑 */}
      <div className="kf-range">
        <button
          className={`kf-label ${isSingle || annotation.activeKf === 'start' ? 'on' : ''}`}
          onClick={() => annotation.setKeyFrame('start')}
        >
          {isSingle ? '帧' : '起'}
        </button>
        <input
          className="kf-input"
          type="number"
          min={1}
          step={1}
          readOnly={frameStartReadonly}
          title={frameStartReadonly ? '播放中：帧号实时跟随，暂停后捕获为起帧' : undefined}
          value={frameStartReadonly ? annotation.currentFrame : d.f0}
          onChange={handleF0Input}
        />
        {!isSingle && (
          <>
            <span className="kf-dash">–</span>
            <button
              className={`kf-label ${annotation.activeKf === 'end' ? 'on' : ''}`}
              onClick={() => annotation.setKeyFrame('end')}
            >
              止
            </button>
            <input
              className="kf-input"
              type="number"
              min={1}
              step={1}
              readOnly={frameEndReadonly}
              title={frameEndReadonly ? '播放中：帧号实时跟随，暂停后捕获为止帧' : undefined}
              value={frameEndReadonly ? annotation.currentFrame : d.f1 ?? ''}
              onChange={handleF1Input}
            />
          </>
        )}
        <button
          className={`mini-btn ${isSingle ? 'on' : ''}`}
          onClick={() => annotation.setSingleMode(true)}
        >
          单帧
        </button>
        <button
          className={`mini-btn ${!isSingle ? 'on' : ''}`}
          onClick={() => annotation.setSingleMode(false)}
        >
          区间
        </button>
        <button className="mini-btn" onClick={() => annotation.markCurrentFrame()}>
          取当前帧
        </button>
      </div>

      {/* 类型 + 坐标 + 尺寸 + heading：误检为只读展示卡片（属性来自 topic 实时数据，不可编辑）；
          漏检/修改保持可编辑表单 */}
      {isMiss || d.kind === 'hd' ? (
        <div className="field-group">
        <Field label="类型">
          <TypeSelect draft={d} annotation={annotation} />
        </Field>
        <Field label="x">
          <input
            className="field-input"
            type="number"
            step={0.1}
            value={coordX ?? ''}
            onChange={(e) => handleCoordInput('x', e.target.value)}
          />
        </Field>
        <Field label="y">
          <input
            className="field-input"
            type="number"
            step={0.1}
            value={coordY ?? ''}
            onChange={(e) => handleCoordInput('y', e.target.value)}
          />
        </Field>
        <Field label="z">
          <input
            className="field-input"
            type="number"
            step={0.1}
            value={coordZ}
            onChange={(e) => handleCoordInput('z', e.target.value)}
          />
        </Field>
        <Field label="长">
          <input
            className="field-input"
            type="number"
            step={0.1}
            value={d.l}
            onChange={(e) => {
              const v = parseFloat(e.target.value)
              if (!isNaN(v)) annotation.setDraftField('l', v)
            }}
          />
        </Field>
        <Field label="宽">
          <input
            className="field-input"
            type="number"
            step={0.1}
            value={d.w}
            onChange={(e) => {
              const v = parseFloat(e.target.value)
              if (!isNaN(v)) annotation.setDraftField('w', v)
            }}
          />
        </Field>
        <Field label="高">
          <input
            className="field-input"
            type="number"
            step={0.1}
            value={d.h}
            onChange={(e) => {
              const v = parseFloat(e.target.value)
              if (!isNaN(v)) annotation.setDraftField('h', v)
            }}
          />
        </Field>
        <Field label="heading">
          <input
            className="field-input"
            type="number"
            step={1}
            value={hdValue}
            onChange={(e) => {
              const v = parseFloat(e.target.value)
              if (isNaN(v)) return
              // 漏检区间止关键帧写 hdEnd（与起独立），其余写 hd
              const field = isMiss && annotation.activeKf === 'end' && !isSingle ? 'hdEnd' : 'hd'
              annotation.setDraftField(field, v)
            }}
          />
        </Field>
      </div>
      ) : (
        <FpReadonlyCard annotation={annotation} />
      )}

      <div className="info-bar-actions">
        <button className="btn-cancel" onClick={() => annotation.cancelDraft()}>
          取消
        </button>
        <button
          className="btn-gen"
          disabled={blockSave}
          title={blockSave ? '还不能保存：' + why : undefined}
          onClick={() => annotation.saveDraft()}
        >
          {annotation.correcting ? '保存修正' : '保存草稿'}
        </button>
      </div>

      {/* 保存拦截弹框（漏检/误检通用）：区间未完整（止帧/止坐标缺失或帧序错误）时不可保存。
          Portal 到 body：祖先链（main.anim-fade-up 的 fill-mode transform）会劫持
          position:fixed 的包含块，且 .quick-annotate-view overflow:hidden 会裁剪遮罩 */}
      {annotation.saveWhy &&
        createPortal(
          <div className="miss-save-modal-mask">
            <div className="miss-save-modal">
              <div className="miss-save-modal-title">暂不可保存</div>
              <div className="miss-save-modal-body">{annotation.saveWhy}</div>
              <button
                className="miss-save-modal-btn"
                onClick={() => annotation.clearSaveWhy()}
              >
                知道了
              </button>
            </div>
          </div>,
          document.body,
        )}
    </div>
  )
}

export default memo(AnnotationInfoBar)

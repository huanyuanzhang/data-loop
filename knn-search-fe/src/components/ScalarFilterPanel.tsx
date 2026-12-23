import { Button, Input, InputNumber, Select } from 'antd'
import type { ReactNode } from 'react'
import type { ScalarFilter } from '../types'

interface Props {
  value: ScalarFilter
  onChange: (next: ScalarFilter) => void
}

export const DEFAULT_SCALAR_FILTER: ScalarFilter = {
  cameraViews: ['front_wide'],
}

const CAMERA_OPTIONS = [
  { value: 'front_wide', label: '前广' },
  { value: 'front_tele', label: '前长焦' },
  { value: 'rear', label: '后视' },
  { value: 'side_left', label: '左侧' },
  { value: 'side_right', label: '右侧' },
]

export function ScalarFilterPanel({ value, onChange }: Props) {
  const patch = (partial: Partial<ScalarFilter>) => onChange({ ...value, ...partial })

  return (
    <div className="filter-panel">
      <div className="filter-grid">
        <Field label="相机视角">
          <Select
            mode="multiple"
            allowClear
            options={CAMERA_OPTIONS}
            value={value.cameraViews ?? []}
            onChange={(v) => patch({ cameraViews: v.length ? v : undefined })}
          />
        </Field>
        <Field label="城市">
          <Select
            mode="tags"
            allowClear
            placeholder="回车添加"
            value={value.cities ?? []}
            onChange={(v) => patch({ cities: v.length ? v : undefined })}
          />
        </Field>
        <Field label="车辆">
          <Input
            allowClear
            placeholder="如 E2521_2220"
            value={value.vehicleId ?? ''}
            onChange={(e) => patch({ vehicleId: e.target.value || undefined })}
          />
        </Field>
        <Field label="起始时间">
          <Input
            allowClear
            placeholder="YYYY-MM-DD HH:mm:ss"
            value={value.startTime ?? ''}
            onChange={(e) => patch({ startTime: e.target.value || undefined })}
          />
        </Field>
        <Field label="结束时间">
          <Input
            allowClear
            placeholder="YYYY-MM-DD HH:mm:ss"
            value={value.endTime ?? ''}
            onChange={(e) => patch({ endTime: e.target.value || undefined })}
          />
        </Field>
        <Field label="最小车速">
          <InputNumber
            placeholder="km/h"
            min={0}
            value={value.minSpeed}
            onChange={(v) => patch({ minSpeed: v ?? undefined })}
          />
        </Field>
        <Field label="最大车速">
          <InputNumber
            placeholder="km/h"
            min={0}
            value={value.maxSpeed}
            onChange={(v) => patch({ maxSpeed: v ?? undefined })}
          />
        </Field>
        <Field label="送标">
          <Select
            allowClear
            placeholder="不限"
            value={value.labeled}
            options={[
              { value: false, label: '未送标' },
              { value: true, label: '已送标' },
            ]}
            onChange={(v) => patch({ labeled: v })}
          />
        </Field>
        <Field label="接管">
          <Select
            allowClear
            placeholder="不限"
            value={value.hasTakeover}
            options={[
              { value: true, label: '有接管' },
              { value: false, label: '无接管' },
            ]}
            onChange={(v) => patch({ hasTakeover: v })}
          />
        </Field>
        <Field label="天气">
          <Select
            allowClear
            placeholder="不限"
            value={value.weather}
            options={[
              { value: 'sunny', label: '晴' },
              { value: 'rain', label: '雨' },
              { value: 'cloudy', label: '阴' },
              { value: 'fog', label: '雾' },
            ]}
            onChange={(v) => patch({ weather: v })}
          />
        </Field>
        <Field label="光照">
          <Select
            allowClear
            placeholder="不限"
            value={value.lighting}
            options={[
              { value: 'day', label: '白天' },
              { value: 'night', label: '夜间' },
              { value: 'dusk', label: '黄昏' },
            ]}
            onChange={(v) => patch({ lighting: v })}
          />
        </Field>
        <Field label="道路">
          <Select
            allowClear
            placeholder="不限"
            value={value.roadType}
            options={[
              { value: 'highway', label: '高速' },
              { value: 'urban', label: '城市' },
              { value: 'tunnel', label: '隧道' },
            ]}
            onChange={(v) => patch({ roadType: v })}
          />
        </Field>
        <Field label="标签">
          <Select
            mode="tags"
            allowClear
            placeholder="如 反光锥桶"
            value={value.tags ?? []}
            onChange={(v) => patch({ tags: v.length ? v : undefined })}
          />
        </Field>
      </div>

      <div className="filter-actions">
        <Button onClick={() => onChange(DEFAULT_SCALAR_FILTER)}>重置</Button>
      </div>
    </div>
  )
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="filter-field">
      <span>{label}</span>
      {children}
    </label>
  )
}

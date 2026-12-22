/**
 * avmBevCalib 单测（v18 P1，设计 §12.6 / §12.8 G2）：
 * npz 合成 roundtrip（fflate zipSync + npy `<U` UTF-32LE 编码，不依赖外部样本路径）/
 * 缺失 / 损坏 / 非法 JSON / 缺 task 字段 → null /
 * ensureAvmCalib 版本级缓存（含 null）+ 在途去重 + 缺失 toast 一次。
 *
 * @module pages/GtAnnotationPage/gt/avmBevCalib.test
 */

import { zipSync } from 'fflate'
import { describe, expect, it, vi } from 'vitest'

import { showToast } from '../../../components/ui/Toast'
import { ensureAvmCalib, parseBevCalib } from './avmBevCalib'

vi.mock('../../../components/ui/Toast', () => ({ showToast: vi.fn() }))

/** npy `<U` 标量编码（UTF-32LE + 64 字节对齐头，镜像 numpy 落盘格式） */
function npyUnicodeText(text: string): Uint8Array {
  const cps = Array.from(text)
  const data = new Uint8Array(cps.length * 4)
  const dv = new DataView(data.buffer)
  cps.forEach((ch, i) => dv.setUint32(i * 4, ch.codePointAt(0) ?? 0, true))
  const base = `{'descr': '<U${cps.length}', 'fortran_order': False, 'shape': (), }`
  const pad = (64 - ((10 + base.length + 1) % 64)) % 64
  const header = base + ' '.repeat(pad) + '\n'
  const out = new Uint8Array(10 + header.length + data.length)
  out.set([0x93, 0x4e, 0x55, 0x4d, 0x50, 0x59, 1, 0], 0) // \x93NUMPY v1.0
  out[8] = header.length & 0xff
  out[9] = (header.length >> 8) & 0xff
  for (let i = 0; i < header.length; i++) out[10 + i] = header.charCodeAt(i)
  out.set(data, 10 + header.length)
  return out
}

const npyUnicodeJson = (value: unknown): Uint8Array => npyUnicodeText(JSON.stringify(value))

/** 实测 fingerprint 结构（E2507：scope_width=12000mm / 960×960 → 0.0125 m/px） */
const FINGERPRINT = {
  task: { scope_width: 12000, scope_height: 12000, width: 960, height: 960 },
  vehicle: { width_mm: 2600, rear_wheel_to_head_mm: 6240 },
}

const npzOf = (fingerprint: Uint8Array): Uint8Array =>
  zipSync({ 'fingerprint.npy': fingerprint, 'types.npy': new Uint8Array([1, 0]) })

/** Uint8Array → Response（slice 取精确 ArrayBuffer，规避 TS BodyInit 泛型约束） */
const respOf = (bytes: Uint8Array): Response => new Response(bytes.slice().buffer as ArrayBuffer)

describe('parseBevCalib（npz → 标定，纯函数）', () => {
  it('合成 roundtrip：scope_width/width/height → mPerPx + 原点像素', () => {
    const calib = parseBevCalib(npzOf(npyUnicodeJson(FINGERPRINT)))
    expect(calib).toEqual({ mPerPx: 0.0125, originU: 480, originV: 960 })
  })

  it('缺 fingerprint.npy → null', () => {
    expect(parseBevCalib(zipSync({ 'types.npy': new Uint8Array([0]) }))).toBeNull()
  })

  it('损坏 zip → null（不抛错）', () => {
    expect(parseBevCalib(new Uint8Array([1, 2, 3, 4]))).toBeNull()
  })

  it('npy 内非法 JSON → null', () => {
    expect(parseBevCalib(npzOf(npyUnicodeText('not-json')))).toBeNull()
  })

  it('缺 task / 字段非法 → null', () => {
    expect(parseBevCalib(npzOf(npyUnicodeJson({})))).toBeNull()
    expect(parseBevCalib(npzOf(npyUnicodeJson({ task: { width: 960, height: 960 } })))).toBeNull()
    expect(
      parseBevCalib(npzOf(npyUnicodeJson({ task: { scope_width: 0, width: 960, height: 960 } }))),
    ).toBeNull()
  })

  it('非 npy 魔数 / 非 `<U` descr → null', () => {
    expect(parseBevCalib(npzOf(new Uint8Array(64)))).toBeNull()
    const bad = npyUnicodeJson(FINGERPRINT)
    // 篡改 descr 为 '<f4'（浮点数组，非 unicode 标量）
    const text = new TextDecoder('latin1').decode(bad)
    const tampered = new TextEncoder().encode(text.replace("'<U", "'<f"))
    expect(parseBevCalib(npzOf(tampered))).toBeNull()
  })
})

describe('ensureAvmCalib（版本级缓存 + toast 一次）', () => {
  const okCtx = (version: string) => ({
    type: 'avm',
    version,
    fetchAsset: vi.fn(() => Promise.resolve(respOf(npzOf(npyUnicodeJson(FINGERPRINT))))),
  })

  it('成功 → calib；同版本二次调用命中缓存（fetch 仅一次）', async () => {
    const ctx = okCtx('v-ok')
    const a = await ensureAvmCalib(ctx)
    const b = await ensureAvmCalib(ctx)
    expect(a).toEqual({ mPerPx: 0.0125, originU: 480, originV: 960 })
    expect(b).toEqual(a)
    expect(ctx.fetchAsset).toHaveBeenCalledTimes(1)
    expect(ctx.fetchAsset).toHaveBeenCalledWith('gt/avm/v-ok/avm/bev_lut.npz')
  })

  it('在途去重：并发两次 ensure 仅 fetch 一次', async () => {
    const ctx = okCtx('v-inflight')
    const [a, b] = await Promise.all([ensureAvmCalib(ctx), ensureAvmCalib(ctx)])
    expect(a).toEqual(b)
    expect(ctx.fetchAsset).toHaveBeenCalledTimes(1)
  })

  it('404 → null + toast 版本级一次；缓存 null 不重复请求', async () => {
    const ctx = {
      type: 'avm',
      version: 'v-404',
      fetchAsset: vi.fn(() => Promise.resolve(new Response(null, { status: 404 }))),
    }
    expect(await ensureAvmCalib(ctx)).toBeNull()
    expect(await ensureAvmCalib(ctx)).toBeNull()
    expect(ctx.fetchAsset).toHaveBeenCalledTimes(1)
    expect(showToast).toHaveBeenCalledTimes(1)
    expect(vi.mocked(showToast).mock.calls[0][0]).toContain('bev_lut.npz')
  })

  it('网络异常 → null（永不 reject）', async () => {
    const ctx = {
      type: 'avm',
      version: 'v-neterr',
      fetchAsset: vi.fn(() => Promise.reject(new Error('network'))),
    }
    expect(await ensureAvmCalib(ctx)).toBeNull()
  })
})

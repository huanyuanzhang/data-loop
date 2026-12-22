/**
 * bosGate 单测：并发上限 / current 保留槽 / 预取受限 / 排队 abort / release 唤醒。
 * 模块级状态跨用例共享 → 每个用例须释放全部已授予槽位复位。
 */
import { describe, it, expect } from 'vitest'
import { acquireBosSlot } from './bosGate'

describe('bosGate 并发闸门', () => {
  it('预取占满 3 槽后第 4 个预取排队，current 仍可用保留槽立即放行', async () => {
    const rel: Array<() => void> = []
    for (let i = 0; i < 3; i++) rel.push(await acquireBosSlot('prefetch'))
    // 第 4 个预取应排队（prefetchActive 已达上限）
    let p4Resolved = false
    const p4 = acquireBosSlot('prefetch').then((r) => {
      p4Resolved = true
      return r
    })
    await Promise.resolve()
    expect(p4Resolved).toBe(false)
    // current 走保留槽（active=3 < 6）立即放行
    const cur = await acquireBosSlot('current')
    expect(typeof cur).toBe('function')
    cur()
    // 释放一个预取 → 排队的 p4 被唤醒
    rel[0]()
    const r4 = await p4
    expect(p4Resolved).toBe(true)
    r4()
    rel[1]()
    rel[2]()
  })

  it('总槽占满 6 后排队，signal abort → 出队 + AbortError', async () => {
    const rel: Array<() => void> = []
    for (let i = 0; i < 6; i++) rel.push(await acquireBosSlot('current'))
    const ac = new AbortController()
    const pending = acquireBosSlot('current', ac.signal)
    ac.abort()
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
    // abort 出队后释放全部 → 可重新申请满 6 槽（计数未泄漏）
    rel.forEach((r) => r())
    const again: Array<() => void> = []
    for (let i = 0; i < 6; i++) again.push(await acquireBosSlot('current'))
    again.forEach((r) => r())
  })

  it('signal 已 aborted → 立即 reject AbortError（不入队）', async () => {
    const ac = new AbortController()
    ac.abort()
    await expect(acquireBosSlot('current', ac.signal)).rejects.toMatchObject({ name: 'AbortError' })
  })

  it('release 幂等：重复释放不泄漏计数', async () => {
    const r = await acquireBosSlot('current')
    r()
    r() // 第二次应无副作用
    const rel: Array<() => void> = []
    for (let i = 0; i < 6; i++) rel.push(await acquireBosSlot('current'))
    expect(rel).toHaveLength(6)
    rel.forEach((x) => x())
  })

  it('gt 严格优先：槽释放时 gt 先于先入队的 current 放行', async () => {
    const rel: Array<() => void> = []
    // 占满 6 槽：3 prefetch + 3 current
    for (let i = 0; i < 3; i++) rel.push(await acquireBosSlot('prefetch'))
    for (let i = 0; i < 3; i++) rel.push(await acquireBosSlot('current'))
    const order: string[] = []
    // current 先入队，gt 后入队 → gt 应插到 current 之前
    const curPending = acquireBosSlot('current').then((r) => {
      order.push('current')
      return r
    })
    const gtPending = acquireBosSlot('gt').then((r) => {
      order.push('gt')
      return r
    })
    await Promise.resolve()
    expect(order).toEqual([]) // active=6，均在排队
    // 释放一个 current 槽 → gt 先放行（尽管 current 先入队）
    rel[3]()
    const gtRel = await gtPending
    expect(order).toEqual(['gt'])
    gtRel() // 再释放 → current 放行
    const curRel = await curPending
    expect(order).toEqual(['gt', 'current'])
    curRel()
    rel[0]()
    rel[1]()
    rel[2]()
    rel[4]()
    rel[5]()
  })
})
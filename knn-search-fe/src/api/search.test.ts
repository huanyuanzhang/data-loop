import { describe, expect, it } from 'vitest'
import { buildFrameMediaUrl } from './search'

describe('buildFrameMediaUrl', () => {
  it('builds media proxy url with storageCode and width', () => {
    const url = buildFrameMediaUrl({
      uri: 'bos://adc-data-process-prod/clips/l4/20261204/E2521/clip/data.tar#data/123.jpg',
      storageCode: 'bos-prod',
      width: 480,
    })
    expect(url).toContain('/api/media/frame?')
    expect(url).toContain('storageCode=bos-prod')
    expect(url).toContain('width=480')
    expect(url).toContain(encodeURIComponent('data.tar#data/123.jpg'))
  })

  it('returns empty string when uri is missing', () => {
    expect(buildFrameMediaUrl({ uri: '' })).toBe('')
  })
})

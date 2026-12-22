// 精简自 Xtreme1 frontend/pc-tool/src/packages/pc-render/loader/PCDLoader.ts
// 改动：
// 1. 删除 import PCDFile（不使用 parse2）
// 2. 删除 parse2() 方法
// 3. 删除 Cache.enabled = false 全局副作用
// 4. 修正 PCDFields 类型，加上 rgb 字段
// 核心解析逻辑（parse / decompressLZF / getWithTypeFromDataView）原样保留

import { FileLoader, Loader, MathUtils } from 'three'
import { decompress } from 'fzstd'

// Three.js 0.185 已移除 LoaderUtils.decodeText，改用原生 TextDecoder
const textDecoder = new TextDecoder()
function decodeText(bytes: Uint8Array): string {
  return textDecoder.decode(bytes)
}

type ICallBack = (args?: any) => void
type PCDData = 'ascii' | 'binary_compressed' | 'binary'
type PCDFields = 'x' | 'y' | 'z' | 'i' | 'intensity' | 'rgb' | 'normal_x' | 'normal_y' | 'normal_z'
interface IPCDHeader {
  data: PCDData
  offset: { [key in PCDFields]?: number }
  fields: string[]
  type: Type[]
  headerLen: number
  height: number
  points: number
  size: SizeType[]
  rowSize: number
  // 兼容原 parse 函数运行时动态写入的字段
  [key: string]: any
}
type Type = 'F' | 'I' | 'U'
type SizeType = 1 | 2 | 4 | 8

export function getWithTypeFromDataView(
  dataview: DataView,
  offset: number,
  littleEndian: boolean,
  type: Type,
  size: SizeType,
) {
  switch (type) {
    case 'F':
      switch (size) {
        case 4:
          return dataview.getFloat32(offset, littleEndian)
        case 8:
          return dataview.getFloat64(offset, littleEndian)
        default:
          break
      }
      break
    case 'U':
      switch (size) {
        case 1:
          return dataview.getUint8(offset)
        case 2:
          return dataview.getUint16(offset, littleEndian)
        case 4:
          return dataview.getUint32(offset, littleEndian)
        default:
          break
      }
      break
    case 'I':
      switch (size) {
        case 1:
          return dataview.getInt8(offset)
        case 2:
          return dataview.getInt16(offset, littleEndian)
        case 4:
          return dataview.getInt32(offset, littleEndian)
        default:
          break
      }
      break
    default:
      break
  }
  throw 'PCD-Format: parse data failed'
}

export function correctNumber(n: number) {
  return isFinite(n) ? n : 0
}

export function correctXYZ(x: number, y: number, z: number) {
  return {
    x: correctNumber(x),
    y: correctNumber(y),
    z: correctNumber(z),
  }
}

export interface PCDParseResult {
  position: number[]
  color: number[]
  intensity: number[]
}

export class PCDLoader extends Loader {
  littleEndian: boolean
  constructor() {
    super()
    this.littleEndian = true
  }

  load(url: string, onLoad: ICallBack, onProgress?: ICallBack, onError?: ICallBack) {
    const scope = this

    const loader = new FileLoader(scope.manager)
    loader.setPath(scope.path)
    loader.setResponseType('arraybuffer')
    loader.setRequestHeader(scope.requestHeader)
    loader.setWithCredentials(scope.withCredentials)
    loader.load(
      url,
      function (data) {
        try {
          onLoad(scope.parse(data, ''))
        } catch (e) {
          if (onError) {
            onError(e)
          }
          scope.manager.itemError(url)
        }
      },
      onProgress,
      onError,
    )
  }

  parse(data: any, _url: string): PCDParseResult {
    function parseHeader(data: string): IPCDHeader {
      const PCDheader = {} as IPCDHeader
      const result1 = data.search(/[\r\n]DATA\s(\S*)\s/i)
      const result2 = /[\r\n]DATA\s(\S*)\s/i.exec(data.substr(result1 - 1)) as any

      PCDheader.data = result2[1]
      PCDheader.headerLen = result2[0].length + result1
      PCDheader.str = data.substr(0, PCDheader.headerLen)

      // remove comments
      PCDheader.str = PCDheader.str.replace(/\#.*/gi, '')

      // parse：正则匹配结果先存本地变量，避免与强类型字段发生类型冲突
      const version = /VERSION (.*)/i.exec(PCDheader.str)
      const fields = /FIELDS (.*)/i.exec(PCDheader.str)
      const size = /SIZE (.*)/i.exec(PCDheader.str)
      const type = /TYPE (.*)/i.exec(PCDheader.str)
      const count = /COUNT (.*)/i.exec(PCDheader.str)
      const width = /WIDTH (.*)/i.exec(PCDheader.str)
      const height = /HEIGHT (.*)/i.exec(PCDheader.str)
      const viewpoint = /VIEWPOINT (.*)/i.exec(PCDheader.str)
      const points = /POINTS (.*)/i.exec(PCDheader.str)

      // evaluate
      PCDheader.version = version !== null ? parseFloat(version[1]) : null
      PCDheader.fields = fields !== null ? fields[1].split(' ') : (null as unknown as string[])
      PCDheader.type = type !== null ? (type[1].split(' ') as Type[]) : (null as unknown as Type[])
      PCDheader.width = width !== null ? parseInt(width[1]) : 0
      PCDheader.height = height !== null ? parseInt(height[1]) : 0
      PCDheader.viewpoint = viewpoint !== null ? viewpoint[1] : null
      PCDheader.points = points !== null ? parseInt(points[1], 10) : 0
      if (points === null) PCDheader.points = PCDheader.width * PCDheader.height

      if (size !== null) {
        PCDheader.size = size[1].split(' ').map(function (x: string) {
          return parseInt(x, 10) as SizeType
        })
      }

      if (count !== null) {
        PCDheader.count = count[1].split(' ').map(function (x: string) {
          return parseInt(x, 10)
        })
      } else {
        PCDheader.count = []
        for (let i = 0, l = PCDheader.fields.length; i < l; i++) {
          PCDheader.count.push(1)
        }
      }

      PCDheader.offset = {}

      let sizeSum = 0
      for (let i = 0, l = PCDheader.fields.length; i < l; i++) {
        const field = PCDheader.fields[i] as PCDFields
        if (PCDheader.data === 'ascii') {
          PCDheader.offset[field] = i
        } else {
          PCDheader.offset[field] = sizeSum
          sizeSum += PCDheader.size[i] * PCDheader.count[i]
        }
      }

      // for binary only
      PCDheader.rowSize = sizeSum
      return PCDheader
    }

    // lidar_zstd 布局：成员为帧级 zstd 压缩的 PCD（魔数 28 B5 2F FD），
    // 命中则解压后归一为 ArrayBuffer，下游解析分支零改动；未命中原样透传（旧数据兼容）
    const rawBytes = new Uint8Array(data)
    if (
      rawBytes.length >= 4 &&
      rawBytes[0] === 0x28 && rawBytes[1] === 0xb5 && rawBytes[2] === 0x2f && rawBytes[3] === 0xfd
    ) {
      const out = decompress(rawBytes)
      data = out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength)
    }

    const textData = decodeText(new Uint8Array(data))

    function decompressLZF(inData: Uint8Array, outLength: number) {
      const inLength = inData.length
      const outData = new Uint8Array(outLength)
      let inPtr = 0
      let outPtr = 0
      let ctrl
      let len
      let ref
      do {
        ctrl = inData[inPtr++]
        if (ctrl < 1 << 5) {
          ctrl++
          if (outPtr + ctrl > outLength) throw new Error('Output buffer is not large enough')
          if (inPtr + ctrl > inLength) throw new Error('Invalid compressed data')
          do {
            outData[outPtr++] = inData[inPtr++]
          } while (--ctrl)
        } else {
          len = ctrl >> 5
          ref = outPtr - ((ctrl & 0x1f) << 8) - 1
          if (inPtr >= inLength) throw new Error('Invalid compressed data')
          if (len === 7) {
            len += inData[inPtr++]
            if (inPtr >= inLength) throw new Error('Invalid compressed data')
          }

          ref -= inData[inPtr++]
          if (outPtr + len + 2 > outLength) throw new Error('Output buffer is not large enough')
          if (ref < 0) throw new Error('Invalid compressed data')
          if (ref >= outPtr) throw new Error('Invalid compressed data')
          do {
            outData[outPtr++] = outData[ref++]
          } while (--len + 2)
        }
      } while (inPtr < inLength)

      return outData
    }

    const PCDheader = parseHeader(textData) as IPCDHeader
    // parse data

    const position: number[] = []
    const color: number[] = []
    let intensity: number[] = []
    let maxIntensity = -Infinity

    // ascii
    if (PCDheader.data === 'ascii') {
      const offset = PCDheader.offset
      const pcdData = textData.substr(PCDheader.headerLen)
      const lines = pcdData.split('\n')

      for (let i = 0, l = lines.length; i < l; i++) {
        if (lines[i] === '') continue

        const line = lines[i].split(' ')

        if (offset.x !== undefined) {
          position.push(correctNumber(parseFloat(line[offset.x])))
          position.push(correctNumber(parseFloat(line[offset.y!])))
          position.push(correctNumber(parseFloat(line[offset.z!])))
        }

        if (offset.rgb !== undefined) {
          const rgb = parseFloat(line[offset.rgb])
          const r = (rgb >> 16) & 0x0000ff
          const g = (rgb >> 8) & 0x0000ff
          const b = (rgb >> 0) & 0x0000ff

          color.push(r, g, b)
        }
        if (offset.i !== undefined) {
          const _i = parseFloat(line[offset.i])
          intensity.push(_i)
          maxIntensity = Math.max(_i, maxIntensity)
        }
        if (offset.intensity !== undefined) {
          const _i = parseFloat(line[offset.intensity])
          intensity.push(_i)
          maxIntensity = Math.max(_i, maxIntensity)
        }
      }
    }

    if (PCDheader.data === 'binary_compressed') {
      const sizes = new Uint32Array(data.slice(PCDheader.headerLen, PCDheader.headerLen + 8))
      const compressedSize = sizes[0]
      const decompressedSize = sizes[1]
      const decompressed = decompressLZF(
        new Uint8Array(data, PCDheader.headerLen + 8, compressedSize),
        decompressedSize,
      )
      const dataview = new DataView(decompressed.buffer)

      const offset = PCDheader.offset

      for (let i = 0; i < PCDheader.points; i++) {
        if (offset.x !== undefined) {
          const { x, y, z } = correctXYZ(
            dataview.getFloat32(
              PCDheader.points * offset.x + PCDheader.size[0] * i,
              this.littleEndian,
            ),
            dataview.getFloat32(
              PCDheader.points * offset.y! + PCDheader.size[1] * i,
              this.littleEndian,
            ),
            dataview.getFloat32(
              PCDheader.points * offset.z! + PCDheader.size[2] * i,
              this.littleEndian,
            ),
          )
          position.push(x, y, z)
        }

        if (offset.rgb !== undefined) {
          color.push(
            dataview.getUint8(PCDheader.points * offset.rgb + PCDheader.size[3] * i + 0),
          )
          color.push(
            dataview.getUint8(PCDheader.points * offset.rgb + PCDheader.size[3] * i + 1),
          )
          color.push(
            dataview.getUint8(PCDheader.points * offset.rgb + PCDheader.size[3] * i + 2),
          )
        }
      }
    }

    if (PCDheader.data === 'binary') {
      const dataview = new DataView(data, PCDheader.headerLen)
      const offset = PCDheader.offset
      const iFieldIndex = PCDheader.fields.findIndex((field) =>
        ['i', 'intensity'].includes(field),
      )
      const iFieldKey =
        iFieldIndex >= 0 ? (PCDheader.fields[iFieldIndex] as 'i' | 'intensity') : undefined
      for (let i = 0, row = 0; i < PCDheader.points; i++, row += PCDheader.rowSize) {
        if (offset.x !== undefined) {
          position.push(
            correctNumber(dataview.getFloat32(row + offset.x, this.littleEndian)),
          )
          position.push(
            correctNumber(dataview.getFloat32(row + offset.y!, this.littleEndian)),
          )
          position.push(
            correctNumber(dataview.getFloat32(row + offset.z!, this.littleEndian)),
          )
        }

        if (iFieldKey !== undefined) {
          const _i = getWithTypeFromDataView(
            dataview,
            row + offset[iFieldKey]!,
            this.littleEndian,
            PCDheader.type[iFieldIndex],
            PCDheader.size[iFieldIndex],
          )
          intensity.push(_i)
          maxIntensity = Math.max(_i, maxIntensity)
        }

        if (offset.rgb !== undefined) {
          color.push(dataview.getUint8(row + offset.rgb + 2))
          color.push(dataview.getUint8(row + offset.rgb + 1))
          color.push(dataview.getUint8(row + offset.rgb + 0))
        }
      }
    }

    if (maxIntensity > 255 || maxIntensity < 2) {
      intensity = intensity.map((i) => MathUtils.mapLinear(i, 0, maxIntensity, 0, 255))
    }

    // build geometry
    return {
      position,
      color,
      intensity,
    }
  }
}

export default PCDLoader

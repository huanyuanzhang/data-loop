// 精简自 Xtreme1 frontend/pc-tool/src/packages/pc-render/points/Points.ts
// 改动：
// 1. 删除 import { Event } from '../config'，用内联字符串 'POINTS_CHANGE'
// 2. 删除 import { IPoints } from './type'，类不实现接口
// 3. 删除 import type PointsMaterial，用 PointsMaterial 默认导入（构造函数依赖）
// 4. Float32BufferAttribute 注释掉的 DynamicDrawUsage 死代码删除
// 核心逻辑（createGeometry / updateData / loadUrl）原样保留

import * as THREE from 'three'
import PointsMaterial from './PointsMaterial'
import { PCDLoader } from './PCDLoader'

export interface IData {
  // 放宽接受 Float32Array（GT 逐关键帧 PCD LRU 一次转换缓存直供，M5-7 / 设计 §9.2）；
  // Float32BufferAttribute 构造已接受 ArrayLike，运行时零行为变化
  position?: number[] | Float32Array
  color?: number[] | Float32Array
  intensity?: number[] | Float32Array
}

function createGeometry() {
  let geometry = new THREE.BufferGeometry()
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(new Float32Array(0), 3),
  )
  geometry.setAttribute(
    'color',
    new THREE.Float32BufferAttribute(new Float32Array(0), 3),
  )
  geometry.setAttribute(
    'intensity',
    new THREE.Float32BufferAttribute(new Float32Array(0), 1),
  )
  return geometry
}

export default class Points extends THREE.Points {
  completed: boolean = false
  loading: boolean = false
  timeStamp: number = 0
  loader: PCDLoader = new PCDLoader()

  constructor(material: PointsMaterial) {
    let geometry = createGeometry()
    super(geometry, material)
  }

  updateData(data: IData) {
    let { position, color, intensity } = data
    let geometry = this.geometry as THREE.BufferGeometry
    let hasColor = (color && color.length > 0) || false
    let hasIntensity = (intensity && intensity.length > 0) || false

    // 尺寸变化（GT 逐关键帧点数不同，M5 bug1）：three 不支持同一 BufferAttribute
    // 换数组尺寸（needsUpdate 触发 WebGLAttributes「Resizing buffer attributes is not
    // supported」抛错致 render 中断）；直接 setAttribute 替换又会遗留旧 GPU buffer。
    // 故尺寸变化时整体 dispose 旧几何（释放其全部 GPU buffer）后重建，再走 setAttribute。
    const attrLen = (name: string) =>
      (geometry.getAttribute(name) as THREE.BufferAttribute).array.length
    const sizeChanged =
      (position !== undefined && position.length !== attrLen('position')) ||
      (color !== undefined && color.length !== attrLen('color')) ||
      (intensity !== undefined && intensity.length !== attrLen('intensity'))
    if (sizeChanged) {
      geometry.dispose()
      geometry = createGeometry()
      this.geometry = geometry
    }


    // 更新 attribute：
    // - 首次（array.length === 0）：用 setAttribute 让 GPU 重建 buffer（Three.js 不允许通过 needsUpdate 改变 buffer 大小）
    // - 后续：用 attr.copy + needsUpdate，复用已分配的 buffer（Xtreme1 原版语义）
    if (position) {
      let newAttr = new THREE.Float32BufferAttribute(position, 3)
      let attr = geometry.getAttribute('position') as THREE.BufferAttribute
      if (attr.array.length === 0) {
        geometry.setAttribute('position', newAttr)
      } else {
        attr.copy(newAttr)
        attr.needsUpdate = true
      }
    }
    if (color) {
      let newAttr = new THREE.Float32BufferAttribute(color, 3)
      let attr = geometry.getAttribute('color') as THREE.BufferAttribute
      if (attr.array.length === 0) {
        geometry.setAttribute('color', newAttr)
      } else {
        attr.copy(newAttr)
        attr.needsUpdate = true
      }
    }
    if (intensity) {
      let newAttr = new THREE.Float32BufferAttribute(intensity, 1)
      let attr = geometry.getAttribute('intensity') as THREE.BufferAttribute
      if (attr.array.length === 0) {
        geometry.setAttribute('intensity', newAttr)
      } else {
        attr.copy(newAttr)
        attr.needsUpdate = true
      }
    }

    // 更新材质 option（开启着色器对应分支）
    ;(this.material as PointsMaterial).setOption({
      hasRGB: hasColor,
      hasIntensity: hasIntensity,
      hasVelocity: false,
    })

    geometry.computeBoundingSphere()
    geometry.computeBoundingBox()

    this.completed = true
    this.timeStamp = Date.now()
    // PC 引擎自定义事件，不在 three Object3DEventMap 中，此处显式断言跳过类型收窄
    this.dispatchEvent({ type: 'POINTS_CHANGE' } as any)
  }

  loadUrl(url: string, onProgress?: (percent: number) => void): Promise<any> {
    this.loading = true
    return new Promise((resolve, reject) => {
      this.loader.load(
        url,
        (data: any) => {
          this.updateData(data)
          this.loading = false
          this.timeStamp = Date.now()
          resolve(data)
        },
        (xhr: any) => {
          if (onProgress) {
            let percent = (xhr.loaded / xhr.total) * 100
            onProgress(percent)
          }
        },
        (err: any) => {
          this.loading = false
          reject(err)
        },
      )
    })
  }
}

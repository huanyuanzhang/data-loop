// 验证投影 u,v 分布范围
const fs = require('fs')

const pcdPath = 'c:/D/gitcode/portal/xtreme1/project_demo/point_cloud/L4-20518_E2521_2286_1783134821_1783134851/front_long_lidar/1783134821019106000.pcd'

const buf = fs.readFileSync(pcdPath)
const headerStr = buf.toString('ascii', 0, 2000)
const dataLineIdx = headerStr.indexOf('DATA ')
const headerEnd = headerStr.indexOf('\n', dataLineIdx) + 1
const header = headerStr.substring(0, headerEnd)

const fields = /FIELDS (.*)/i.exec(header)[1].split(' ')
const sizes = /SIZE (.*)/i.exec(header)[1].split(' ').map(Number)
const points = parseInt(/POINTS (.*)/i.exec(header)[1], 10)

const offset = {}
let sizeSum = 0
for (let i = 0; i < fields.length; i++) {
  offset[fields[i]] = sizeSum
  sizeSum += sizes[i]
}
const rowSize = sizeSum

const dv = new DataView(buf.buffer, buf.byteOffset + headerEnd)

// 旋转矩阵 ZYX 内旋
function buildR(yaw, pitch, roll) {
  const cy = Math.cos(yaw), sy = Math.sin(yaw)
  const cp = Math.cos(pitch), sp = Math.sin(pitch)
  const cr = Math.cos(roll), sr = Math.sin(roll)
  return [
    cy*cp, cy*sp*sr - sy*cr, cy*sp*cr + sy*sr,
    sy*cp, sy*sp*sr + cy*cr, sy*sp*cr - cy*sr,
    -sp,   cp*sr,            cp*cr,
  ]
}

// lidar 外参
const R_l = buildR(-0.00473125046, 0.0327415764, -0.00214193109)
const tl = {x: 6.043, y: 0, z: 3.1975}

// camera 外参
const R_c = buildR(-1.56748, 0.00981123, -1.59344)
const tc = {x: 6.013, y: -0.0175, z: 2.8755}

// 内参
const fx = 1910.657637, fy = 1910.657637, cx = 1922.985373, cy = 1077.871828
const imgW = 3840, imgH = 2160
const dist = [1.081911, 0.215286, -0.0000851102, 0.000044225, 0.00294957, 1.446577, 0.514063, 0.0299909]

function distortPinhole(x, y) {
  const r2 = x*x + y*y
  const r4 = r2*r2, r6 = r4*r2
  const k1 = dist[0], k2 = dist[1], p1 = dist[2], p2 = dist[3]
  const k3 = dist[4], k4 = dist[5], k5 = dist[6], k6 = dist[7]
  const num = 1 + k1*r2 + k2*r4 + k3*r6
  const den = 1 + k4*r2 + k5*r4 + k6*r6
  const radial = num/den
  const dx = 2*p1*x*y + p2*(r2 + 2*x*x)
  const dy = p1*(r2 + 2*y*y) + 2*p2*x*y
  return {x: radial*x + dx, y: radial*y + dy}
}

// 统计 u,v 分布
const uBuckets = [0, 200, 500, 1000, 1500, 1923, 2500, 3000, 3500, 3840]
const uCounts = new Array(uBuckets.length-1).fill(0)
const vBuckets = [0, 200, 500, 800, 1078, 1400, 1700, 2000, 2160]
const vCounts = new Array(vBuckets.length-1).fill(0)

let inImage = 0, outOfImage = 0, behindCam = 0
let uMin = Infinity, uMax = -Infinity, vMin = Infinity, vMax = -Infinity

for (let i = 0; i < points; i++) {
  const row = i * rowSize
  const lx = dv.getFloat32(row + offset.x, true)
  const ly = dv.getFloat32(row + offset.y, true)
  const lz = dv.getFloat32(row + offset.z, true)

  // lidar -> vehicle
  const vx = R_l[0]*lx + R_l[1]*ly + R_l[2]*lz + tl.x
  const vy = R_l[3]*lx + R_l[4]*ly + R_l[5]*lz + tl.y
  const vz = R_l[6]*lx + R_l[7]*ly + R_l[8]*lz + tl.z

  // vehicle -> camera
  const dx = vx - tc.x, dy = vy - tc.y, dz = vz - tc.z
  const cx_ = R_c[0]*dx + R_c[3]*dy + R_c[6]*dz
  const cy_ = R_c[1]*dx + R_c[4]*dy + R_c[7]*dz
  const cz_ = R_c[2]*dx + R_c[5]*dy + R_c[8]*dz

  if (cz_ <= 0) { behindCam++; continue }

  const xn = cx_/cz_, yn = cy_/cz_
  const d = distortPinhole(xn, yn)
  const u = fx*d.x + cx, v = fy*d.y + cy

  if (u < 0 || u >= imgW || v < 0 || v >= imgH) { outOfImage++; continue }

  inImage++
  if (u < uMin) uMin = u; if (u > uMax) uMax = u
  if (v < vMin) vMin = v; if (v > vMax) vMax = v

  for (let b = 0; b < uBuckets.length-1; b++) {
    if (u >= uBuckets[b] && u < uBuckets[b+1]) { uCounts[b]++; break }
  }
  for (let b = 0; b < vBuckets.length-1; b++) {
    if (v >= vBuckets[b] && v < vBuckets[b+1]) { vCounts[b]++; break }
  }
}

console.log('总点数:', points)
console.log('相机后方:', behindCam, '(' + (behindCam/points*100).toFixed(1) + '%)')
console.log('越界过滤:', outOfImage, '(' + (outOfImage/points*100).toFixed(1) + '%)')
console.log('图像内:', inImage, '(' + (inImage/points*100).toFixed(1) + '%)')
console.log('\nu 范围:', uMin.toFixed(0), '~', uMax.toFixed(0), '（图像宽 3840）')
console.log('v 范围:', vMin.toFixed(0), '~', vMax.toFixed(0), '（图像高 2160）')

console.log('\n=== u 分布 ===')
for (let b = 0; b < uBuckets.length-1; b++) {
  console.log(`u[${uBuckets[b]},${uBuckets[b+1]}): ${uCounts[b]} (${(uCounts[b]/inImage*100).toFixed(1)}%)`)
}
console.log('\n=== v 分布 ===')
for (let b = 0; b < vBuckets.length-1; b++) {
  console.log(`v[${vBuckets[b]},${vBuckets[b+1]}): ${vCounts[b]} (${(vCounts[b]/inImage*100).toFixed(1)}%)`)
}

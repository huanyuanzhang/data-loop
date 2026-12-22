/**
 * 标签目录结构（标签分布统计）
 *
 * 数据来源：design/dataset_chart.html 第 3562-3622 行的 OV_TAXONOMY。
 * 纯静态常量：描述「目录结构 → 分组 → 标签键」的层级与每个标签键的类型/取值。
 * 与后端无对应接口，分布数字由 labelStatistics.ts 按确定性 mock 生成。
 */

/** 标签键类型：枚举 / 数值 */
export type DistKeyType = 'enum' | 'num'

/** 单个标签键定义 */
export interface DistKey {
  /** 标签键编码（存储值，如 lane_topo） */
  k: string
  /** 展示名（如 车道与拓扑特征） */
  label: string
  type: DistKeyType
  /** 数值型单位（如 m / m/s / 度（°）） */
  unit?: string
  /** 枚举取值（仅 enum） */
  values?: string[]
  /** 数值分桶（仅 num） */
  buckets?: string[]
  /** 稀疏键：覆盖率显著偏低的枚举键 */
  sparse?: boolean
}

/** 分组 */
export interface DistGroup {
  /** 分组名 */
  g: string
  keys: DistKey[]
}

/** 目录（一级分类） */
export interface DistCategory {
  /** 目录名 */
  cat: string
  groups: DistGroup[]
}

/** 目录结构（OV_TAXONOMY） */
export const LABEL_TAXONOMY: DistCategory[] = [
  {
    cat: '基础道路网',
    groups: [
      {
        g: '道路基础属性',
        keys: [
          {
            k: 'lane_topo',
            label: '车道与拓扑特征',
            type: 'enum',
            values: ['收费站', '匝道', '匝道入口', '出入口', '匝道出口', '主路车道数量减少', '主路车道数量增加', '匝道汇入']
          },
          {
            k: 'road_geo',
            label: '道路几何',
            type: 'enum',
            values: ['十字路口', '小转弯（曲率半径>50m）', '大转弯（曲率半径<50m）']
          },
          {
            k: 'road_mark',
            label: '道路标记',
            type: 'enum',
            values: ['磨损', '无标线', '新旧标线重叠']
          }
        ]
      },
      {
        g: '道路类型',
        keys: [
          {
            k: 'road_class',
            label: '道路等级',
            type: 'enum',
            values: ['高速', '城市快速路', '城市主干路', '城市次干路', '乡村道路']
          }
        ]
      },
      {
        g: '道路表面',
        keys: [
          {
            k: 'road_surface',
            label: '路面材质',
            type: 'enum',
            values: ['沥青', '水泥混凝土', '砂石', '铺石']
          },
          {
            k: 'road_cond',
            label: '路面状态',
            type: 'enum',
            values: ['干燥', '潮湿', '积水', '积雪', '结冰']
          }
        ]
      }
    ]
  },
  {
    cat: '路侧结构',
    groups: [
      {
        g: '路侧要素',
        keys: [
          {
            k: 'roadside_fac',
            label: '路侧设施',
            type: 'enum',
            values: ['广告牌', '花坛边界']
          },
          {
            k: 'vehicle_limit',
            label: '车辆约束',
            type: 'enum',
            values: ['护栏']
          },
          {
            k: 'around_struct',
            label: '周围结构',
            type: 'enum',
            values: ['隧道']
          }
        ]
      }
    ]
  },
  {
    cat: '临时道路变更',
    groups: [
      {
        g: '临时变更状态',
        keys: [
          {
            k: 'temp_road',
            label: '道路临时状态',
            type: 'enum',
            sparse: true,
            values: ['施工区域', '施工区']
          }
        ]
      }
    ]
  },
  {
    cat: '交通参与者',
    groups: [
      {
        g: '目标物属性',
        keys: [
          {
            k: 'obj_dist',
            label: '距离',
            type: 'num',
            unit: 'm',
            buckets: ['0-30', '30-60', '60-100', '100-150', '150+']
          },
          {
            k: 'obj_azimuth',
            label: '方位角',
            type: 'num',
            unit: '度（°）',
            buckets: ['-60~-30', '-30~0', '0~30', '30~60']
          },
          {
            k: 'obj_motion',
            label: '运动',
            type: 'enum',
            values: ['变道（切入）', '变道（切出）', '掉头', '横穿']
          },
          {
            k: 'obj_speed',
            label: '速度',
            type: 'num',
            unit: 'm/s',
            buckets: ['0-5', '5-15', '15-25', '25-35', '35+']
          }
        ]
      },
      {
        g: '目标物类型',
        keys: [
          {
            k: 'obj_vehicle',
            label: '车辆',
            type: 'enum',
            values: ['大型车', '小型车', '领航车（编队头部）']
          },
          {
            k: 'obj_rider',
            label: '骑行',
            type: 'enum',
            values: ['三轮骑行', '两轮骑行']
          },
          {
            k: 'obj_vru',
            label: '行人/VRU',
            type: 'enum',
            values: ['行人', '摔倒', '躺卧的行人']
          },
          {
            k: 'obj_static',
            label: '静态物体',
            type: 'enum',
            values: ['锥桶']
          }
        ]
      },
      {
        g: '基础状态',
        keys: [
          {
            k: 'obj_behavior',
            label: '行为',
            type: 'enum',
            values: ['右转弯', '左转弯', '掉头']
          }
        ]
      }
    ]
  },
  {
    cat: '自车状态',
    groups: [
      {
        g: '车辆角色',
        keys: [
          {
            k: 'ego_mode',
            label: '驾驶模式',
            type: 'enum',
            values: ['单车模式']
          },
          {
            k: 'ego_platoon',
            label: '编队角色',
            type: 'enum',
            values: ['编队头车', '编队后车']
          },
          {
            k: 'ego_gap',
            label: '编队间距',
            type: 'enum',
            values: ['近档', '中档', '远档']
          }
        ]
      },
      {
        g: '载荷',
        keys: [
          {
            k: 'ego_load',
            label: '挂载状态',
            type: 'enum',
            values: ['车头', '带挂', '半挂满载', '半挂空载', '半挂部分载荷']
          }
        ]
      }
    ]
  },
  {
    cat: '环境条件',
    groups: [
      {
        g: '自然环境',
        keys: [
          {
            k: 'env_light',
            label: '光照',
            type: 'enum',
            values: ['白天逆光']
          },
          {
            k: 'env_sky',
            label: '天色',
            type: 'enum',
            values: ['白天', '夜间']
          }
        ]
      }
    ]
  }
]

/** 默认选中的目录 / 分组（OV_DEFAULT_CAT / OV_DEFAULT_GRP） */
export const DEFAULT_CAT = '基础道路网'
export const DEFAULT_GROUP = '道路基础属性'

/** 目录配色（OV_CAT_COLORS） */
export const CAT_COLORS = ['#1677ff', '#13c2c2', '#722ed1', '#fa8c16', '#52c41a', '#eb2f96']

/** 分组配色（OV_GRP_COLORS）：按分组顺序循环分配 */
export const GROUP_COLORS = [
  '#1677ff',
  '#13c2c2',
  '#722ed1',
  '#fa8c16',
  '#52c41a',
  '#eb2f96',
  '#2f54eb',
  '#a0d911',
  '#fa541c'
]

/** 排序模式 */
export type SortMode = 'default' | 'hits' | 'gap'

/** 排序下拉选项（值 + 文案，与设计稿 ov-sort 一致） */
export const SORT_OPTIONS: { value: SortMode; label: string }[] = [
  { value: 'default', label: '按目录结构顺序' },
  { value: 'hits', label: '按命中次数降序' },
  { value: 'gap', label: '按覆盖缺口降序' }
]

/** 目录结构内某一标签键的定位信息（递归展开后的条目） */
export interface KeyEntry {
  key: DistKey
  cat: string
  g: string
}

/** 展开全部标签键条目（OV_ENTRIES） */
export function allEntries(): KeyEntry[] {
  const out: KeyEntry[] = []
  for (const c of LABEL_TAXONOMY) {
    for (const g of c.groups) {
      for (const key of g.keys) {
        out.push({ key, cat: c.cat, g: g.g })
      }
    }
  }
  return out
}

/** 按编码查找标签键条目（OV_ENTRY_BY_K） */
export function entryByKey(k: string): KeyEntry | undefined {
  return allEntries().find((e) => e.key.k === k)
}

/** 分组颜色映射：`cat|group` → 颜色（OV_GRP_COLOR 顺序分配） */
const groupColorMap: Record<string, string> = (() => {
  const map: Record<string, string> = {}
  let i = 0
  for (const c of LABEL_TAXONOMY) {
    for (const g of c.groups) {
      map[`${c.cat}|${g.g}`] = GROUP_COLORS[i % GROUP_COLORS.length]
      i++
    }
  }
  return map
})()

/** 分组颜色（OV_GROUP_COLOR） */
export function groupColor(cat: string, g: string): string {
  return groupColorMap[`${cat}|${g}`] || CAT_COLORS[0]
}

/** 标签键的取值/分桶标签列表（OV_VAL_LABELS） */
export function keyLabels(key: DistKey): string[] {
  return key.type === 'num' ? key.buckets ?? [] : key.values ?? []
}
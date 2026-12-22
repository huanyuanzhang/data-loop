<!--
  DatasetLabelDistribution：数据集详情 - 概览 Tab - 标签分布统计

  设计稿：design/dataset_chart.html 第 1392-1442 行（概览面板 .ov-dist）
  - 头部：标题 + 排序下拉 + 重置
  - 口径说明行
  - 查询行：目录结构下拉 + 标签键联想框 + 标签值过滤框（数值型键则变「操作符 + 数值」）
  - 主体：左栏「目录结构」导航卡 + 右栏「标签查询」分布卡（ENUM 横向条 / NUMBER 直方图）

  数据来源：真实接口（tag-overview / tag-key-details）。
  下钻筛选（勾选枚举值 / 分桶 / 数值条件 + 条件条 + 命中数）已隐藏，等后端命中数
  专用接口就绪后恢复（相关历史 mock 算法保留在 labelStatistics.ts 中，未删除）。
-->
<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import type { DatasetRespVO } from '@/api/data/dataset'
import type { SortMode } from '../composables/useLabelDistribution'
import { useLabelDistribution } from '../composables/useLabelDistribution'

const props = defineProps<{
  detail: DatasetRespVO | undefined
}>()

const {
  loading,
  sort,
  sortOptions,
  op,
  numInput,
  totalHits,
  totalCover,
  totalKeys,
  totalGaps,
  totalPct,
  allMatch,
  filtering,
  condGroups,
  focusHits,
  focusPct,
  togglePick,
  isPicked,
  removeKey,
  clearFocus,
  keyInputText,
  valQ,
  pickedValText,
  isNum,
  numUnit,
  dirValue,
  dirOptions,
  navGroups,
  cardSections,
  keyDropItems,
  valDropItems,
  pickValItem,
  pickNav,
  dirChange,
  onKeyInput,
  pickKeyItem,
  onValInput,
  onNumInput,
  setOp,
  sortChange,
  reset
} = useLabelDistribution(() => props.detail?.id, () => props.detail?.latestVersionId)

/** 下拉开合（纯视图状态） */
const keyDropOpen = ref(false)
const valDropOpen = ref(false)

/** 左侧目录占满当前视口剩余高度，超出的内容在目录内部滚动 */
const categoryListRef = ref<HTMLElement>()
const categoryListHeight = ref(320)
let categoryResizeObserver: ResizeObserver | undefined

const updateCategoryListHeight = () => {
  const element = categoryListRef.value
  if (!element) return
  const viewportBottomGap = 16
  categoryListHeight.value = Math.max(
    240,
    window.innerHeight - element.getBoundingClientRect().top - viewportBottomGap
  )
}

onMounted(async () => {
  await nextTick()
  updateCategoryListHeight()
  window.addEventListener('resize', updateCategoryListHeight)
  window.addEventListener('scroll', updateCategoryListHeight, true)
  categoryResizeObserver = new ResizeObserver(updateCategoryListHeight)
  categoryResizeObserver.observe(document.body)
})

onBeforeUnmount(() => {
  window.removeEventListener('resize', updateCategoryListHeight)
  window.removeEventListener('scroll', updateCategoryListHeight, true)
  categoryResizeObserver?.disconnect()
})

/** 右栏折叠状态：记录被手动折叠的二级场景 code（默认前 5 个展开） */
const collapsed = ref<Record<string, boolean>>({})

const isCollapsed = (l2Code: string, index: number) =>
  collapsed.value[l2Code] ?? index >= 5

const toggleSection = (l2Code: string, index: number) => {
  collapsed.value = { ...collapsed.value, [l2Code]: !isCollapsed(l2Code, index) }
}

/** 右侧匹配到的标签键总数 */
const totalCardCount = computed(() => cardSections.value.reduce((n, s) => n + s.cards.length, 0))

/** 导航卡/分组唯一 key（存在三级场景时以 l3Code 区分同 l2 下的多行） */
const navKey = (g: { l1Code: string; l2Code: string; l3Code?: string }) =>
  `${g.l1Code}|${g.l2Code}|${g.l3Code ?? ''}`
/** 分组显示名：存在三级场景时拼接三级名称 */
const navName = (g: { l1: string; l2: string; l3?: string }) =>
  g.l3 ? `${g.l1} / ${g.l2} / ${g.l3}` : `${g.l1} / ${g.l2}`

// ─── 事件包装（从原生 Event 提取值） ─────────────────────────
const handleSortChange = (e: Event) =>
  sortChange((e.target as HTMLSelectElement).value as SortMode)
const handleDirChange = (e: Event) => dirChange((e.target as HTMLSelectElement).value)
const handleKeyInput = (e: Event) => onKeyInput((e.target as HTMLInputElement).value)
const handleValInput = (e: Event) => {
  onValInput((e.target as HTMLInputElement).value)
  valDropOpen.value = true
}
const handleNumInput = (e: Event) => onNumInput((e.target as HTMLInputElement).value)
// 数值框操作符切换同样触发数值下钻提交
const handleOpChange = (e: Event) => setOp((e.target as HTMLSelectElement).value)

const handlePickKeyItem = (kk: string) => {
  pickKeyItem(kk)
  keyDropOpen.value = false
}

// 下钻：勾选/取消枚举值或分桶（type 由卡片 typeLabel 决定）
const handleTogglePick = (typeLabel: 'ENUM' | 'NUMBER', keyCode: string, keyLabel: string, value: string) =>
  togglePick(typeLabel === 'NUMBER' ? 'bucket' : 'enum', keyCode, keyLabel, value)

// 标签值联想下拉选中：成为下钻条件；若因此切换到数值控件则关闭下拉，否则保持打开连续多选
const handlePickValItem = (kk: string, v: string) => {
  pickValItem(kk, v)
  valDropOpen.value = !isNum.value
}

const handleRemoveKey = (keyCode: string) => removeKey(keyCode)
const handleClearFocus = () => clearFocus()

const handleReset = () => {
  reset()
  keyDropOpen.value = false
  valDropOpen.value = false
  collapsed.value = {}
}
</script>

<template>
  <div class="ds-dist" v-loading="loading">
    <!-- 头部 -->
    <div class="ds-dist-head">
      <span class="ds-dist-title">标签分布统计</span>
      <div class="ds-dist-tools">
        <select class="ds-dist-sort" :value="sort" @change="handleSortChange">
          <option v-for="o in sortOptions" :key="o.value" :value="o.value">{{ o.label }}</option>
        </select>
        <button type="button" class="ds-dist-reset" @click="handleReset">重置</button>
      </div>
    </div>

    <!-- 口径说明 -->
    <div class="ds-dist-scope">
      按标签命中次数计，一条 Clip 命中多个标签分别计数 · 全库
      {{ totalHits.toLocaleString() }} 次命中 / {{ totalKeys }} 个标签键
    </div>

    <!-- 查询行 -->
    <div class="ds-dist-qrow">
      <select class="ds-dist-ctl" :value="dirValue" @change="handleDirChange">
        <option value="">请选择目录结构</option>
        <optgroup v-for="d in dirOptions" :key="d.catCode" :label="d.cat">
          <option v-for="g in d.groups" :key="g.value" :value="g.value">{{ g.name }}</option>
        </optgroup>
      </select>

      <!-- 标签键联想框 -->
      <div class="ds-dist-cb">
        <input
          class="ds-dist-ctl ds-dist-input"
          :value="keyInputText"
          placeholder="输入或选择标签键"
          autocomplete="off"
          @input="handleKeyInput"
          @focus="keyDropOpen = true"
          @blur="keyDropOpen = false"
        />
        <div v-if="keyDropOpen" class="ds-dist-drop">
          <template v-if="keyDropItems.length">
            <div
              v-for="e in keyDropItems"
              :key="e.k"
              class="ds-dist-drop-item"
              @mousedown.prevent="handlePickKeyItem(e.k)"
            >
              <span>{{ e.label }}</span><span class="ds-dist-drop-m">{{ navName(e) }}</span>
            </div>
          </template>
          <div v-else class="ds-dist-drop-empty">无匹配标签键</div>
        </div>
      </div>

      <!-- 标签值联想框 / 数值控件（下钻入口） -->
      <div class="ds-dist-qcell">
        <div v-if="!isNum" class="ds-dist-cb">
          <input
            class="ds-dist-ctl ds-dist-input"
            :value="valDropOpen ? valQ : pickedValText || valQ"
            placeholder="输入或选择标签值"
            autocomplete="off"
            @input="handleValInput"
            @focus="valDropOpen = true"
            @blur="valDropOpen = false"
          />
          <div v-if="valDropOpen" class="ds-dist-drop">
            <template v-if="valDropItems.length">
              <div
                v-for="it in valDropItems"
                :key="it.k + '|' + it.v"
                class="ds-dist-drop-item"
                :class="{ on: it.on }"
                @mousedown.prevent="handlePickValItem(it.k, it.v)"
              >
                <span>{{ it.on ? '✓ ' : '' }}{{ it.v }}</span>
                <span class="ds-dist-drop-m">{{ it.label }}</span>
              </div>
            </template>
            <div v-else class="ds-dist-drop-empty">无匹配标签值</div>
          </div>
        </div>
        <div v-else class="ds-dist-numctl">
          <select class="ds-dist-ctl ds-dist-op" :value="op" @change="handleOpChange">
            <option value="=">=</option>
            <option value=">">&gt;</option>
            <option value="<">&lt;</option>
            <option value="≥">≥</option>
            <option value="≤">≤</option>
          </select>
          <div class="ds-dist-numin">
            <input
              class="ds-dist-ctl"
              type="number"
              :value="numInput"
              placeholder="请输入数值"
              @input="handleNumInput"
            />
            <span class="ds-dist-unit">{{ numUnit }}</span>
          </div>
        </div>
      </div>
    </div>

    <!-- 下钻条件条：同键合并，键间「且」分隔（含命中数与清空） -->
    <div v-if="condGroups.length" class="ds-dist-cond">
      <span class="ds-dist-cond-label">下钻条件</span>
      <template v-for="(g, i) in condGroups" :key="g.keyCode">
        <span v-if="i" class="ds-dist-cond-rel">且</span>
        <span class="ds-dist-cond-chip">
          {{ g.text }}<b title="移除条件" @click="handleRemoveKey(g.keyCode)">×</b>
        </span>
      </template>
      <span class="ds-dist-cond-hit">命中 <b>{{ focusHits.toLocaleString() }}</b> 条 Clip · 占
        {{ focusPct.toFixed(1) }}%</span>
      <button type="button" class="ds-dist-cond-clear" @click="handleClearFocus">清空条件</button>
    </div>

    <!-- 主体 -->
    <div class="ds-dist-body">
      <!-- 左栏：目录结构 -->
      <div class="ds-dist-col">
        <div class="ds-dist-col-title">目录结构</div>
        <div
          ref="categoryListRef"
          class="ds-dist-cats"
          :style="{ height: `${categoryListHeight}px` }"
        >
          <!-- 全部标签目录 -->
          <div
            class="ds-dist-cat"
            :class="{ dim: filtering && allMatch === 0 }"
            @click="pickNav('', '')"
          >
            <div class="ds-dist-cat-top">
              <span class="ds-dist-cat-name">全部标签目录</span>
              <span class="ds-dist-cat-pct">占比 {{ totalPct.toFixed(1) }}%</span>
            </div>
            <div class="ds-dist-cat-hits">
              {{ totalHits.toLocaleString() }} 次命中 · 覆盖
              {{ totalCover.toLocaleString() }} 条 Clip
            </div>
            <div class="ds-dist-cat-seg">
              <i
                v-for="(g, i) in navGroups"
                :key="'all-' + i"
                :style="{
                  width: ((g.hits / (totalHits || 1)) * 100).toFixed(2) + '%',
                  background: g.color
                }"
              ></i>
            </div>
            <div class="ds-dist-cat-foot">
              <span>{{ totalKeys }} 个标签键</span>
              <span v-if="filtering && allMatch" class="match">匹配 {{ allMatch }}</span>
              <span v-if="totalGaps" class="gap">缺失 {{ totalGaps }} 个标签值</span>
            </div>
          </div>

          <!-- 场景导航卡 -->
          <div
            v-for="g in navGroups"
            :key="navKey(g)"
            class="ds-dist-cat"
            :class="{ active: g.active, dim: g.dim }"
            @click="pickNav(g.l1Code, g.l2Code, g.l3Code || undefined)"
          >
            <div class="ds-dist-cat-top">
              <i class="ds-dist-cat-dot" :style="{ background: g.color }"></i>
              <span class="ds-dist-cat-name" :title="navName(g)">{{ navName(g) }}</span>
              <span class="ds-dist-cat-pct">占比 {{ g.pct.toFixed(1) }}%</span>
            </div>
            <div class="ds-dist-cat-hits">
              {{ g.hits.toLocaleString() }} 次命中 · 覆盖 {{ g.cover.toLocaleString() }} 条 Clip
            </div>
            <div class="ds-dist-cat-seg">
              <i
                v-for="(s, i) in g.segs"
                :key="i"
                :style="{
                  width: ((s / (g.segs.reduce((a, b) => a + b, 0) || 1)) * 100).toFixed(2) + '%',
                  background: g.color,
                  opacity: (1 - i * 0.2).toFixed(2)
                }"
              ></i>
            </div>
            <div class="ds-dist-cat-foot">
              <span>{{ g.keys }} 个标签键</span>
              <span v-if="filtering && g.match" class="match">匹配 {{ g.match }}</span>
              <span v-if="g.gaps" class="gap">缺失 {{ g.gaps }} 个标签值</span>
            </div>
          </div>
        </div>
      </div>

      <!-- 右栏：标签查询 -->
      <div class="ds-dist-col ds-dist-drill">
        <div class="ds-dist-col-title">
          标签查询<span class="ds-dist-col-note">{{ filtering ? '匹配 ' : '共 '
          }}{{ totalCardCount }} 个标签键</span>
        </div>
        <div v-if="!cardSections.length" class="ds-dist-empty">
          {{ filtering ? '无匹配的标签键，可调整查询条件或点击「重置」' : '当前条件下无命中 Clip' }}
        </div>
        <div v-else class="ds-dist-sections">
          <section
            v-for="(sec, idx) in cardSections"
            :key="navKey(sec)"
            class="ds-dist-section"
          >
            <div class="ds-dist-section-head" @click="toggleSection(navKey(sec), idx)">
              <i class="ds-dist-section-dot" :style="{ background: sec.color }"></i>
              <span class="ds-dist-section-name" :title="navName(sec)">{{ navName(sec) }}</span>
              <span class="ds-dist-section-count">{{ sec.cards.length }} 个标签键</span>
              <i class="ds-dist-section-arrow" :class="{ open: !isCollapsed(navKey(sec), idx) }">▾</i>
            </div>

            <div v-show="!isCollapsed(navKey(sec), idx)" class="ds-dist-cards">
              <div v-for="card in sec.cards" :key="card.keyCode" class="ds-dist-card">
                <div class="ds-dist-card-head">
                  <span class="ds-dist-card-title">{{ card.label }}</span>
                  <span class="ds-dist-type" :class="{ num: card.typeLabel === 'NUMBER' }">{{
                    card.typeLabel
                  }}</span>
                  <span class="ds-dist-clipn"
                  >Clip 数 <b>{{ card.clipCnt.toLocaleString() }}</b></span
                  >
                </div>

                <!-- ENUM：横向占比条列表（勾选枚举值触发下钻） -->
                <div v-if="card.enumRows" class="ds-dist-card-body">
                  <div
                    v-for="row in card.enumRows"
                    :key="row.label"
                    class="ds-dist-enum-row pick"
                    :class="{
                      zero: row.zero,
                      hl: row.hl,
                      on: isPicked(card.keyCode, row.label)
                    }"
                    @click="handleTogglePick(card.typeLabel, card.keyCode, card.label, row.label)"
                  >
                    <span class="ds-dist-check">{{
                      isPicked(card.keyCode, row.label) ? '✓' : ''
                    }}</span>
                    <span class="ds-dist-label">{{ row.label }}</span>
                    <div class="ds-dist-track">
                      <div class="ds-dist-fill" :style="{ width: row.widthPct.toFixed(1) + '%' }"></div>
                    </div>
                    <span class="ds-dist-pct">{{ row.pct.toFixed(1) }}%</span>
                    <span class="ds-dist-count">{{ row.count.toLocaleString() }}</span>
                  </div>
                </div>

                <!-- NUMBER：直方图（点击分桶触发下钻） -->
                <div v-else-if="card.hist" class="ds-dist-card-body">
                  <div class="ds-dist-hist">
                    <div
                      v-for="col in card.hist.cols"
                      :key="col.label"
                      class="ds-dist-hist-col pick"
                      :class="{ zero: col.zero, on: isPicked(card.keyCode, col.label) }"
                      @click="handleTogglePick(card.typeLabel, card.keyCode, card.label, col.label)"
                    >
                      <span class="ds-dist-hist-val">{{ col.count.toLocaleString() }}</span>
                      <div
                        class="ds-dist-hist-bar"
                        :style="{ height: col.heightPx.toFixed(0) + 'px' }"
                      ></div>
                    </div>
                  </div>
                  <div class="ds-dist-hist-labels">
                    <span
                      v-for="col in card.hist.cols"
                      :key="col.label"
                      :class="{ on: isPicked(card.keyCode, col.label) }"
                      @click="handleTogglePick(card.typeLabel, card.keyCode, card.label, col.label)"
                    >{{ col.label }}</span
                    >
                  </div>
                </div>

                <!-- 覆盖 footer -->
                <div class="ds-dist-cover">
                  <template v-if="card.enumRows">
                    覆盖 <b>{{ card.clipCnt.toLocaleString() }}</b> /
                    {{ card.totalClips.toLocaleString() }} 条 Clip（{{
                      card.totalClips ? Math.round((card.clipCnt / card.totalClips) * 100) : 0
                    }}%）<template v-if="card.missingCnt > 0"> · 无此标签
                      {{ card.missingCnt.toLocaleString() }} 条</template
                    >
                  </template>
                  <template v-else>
                    有值 <b>{{ card.clipCnt.toLocaleString() }}</b> /
                    {{ card.totalClips.toLocaleString() }} 条 Clip · 单位 {{ card.unit }}
                  </template>
                </div>
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  </div>
</template>

<style lang="scss" scoped>
.ds-dist {
  border: 1px solid var(--app-color-border-secondary);
  border-radius: var(--app-radius);
  padding: var(--app-space-12) var(--app-space-16) var(--app-space-16);
}

/* ── 头部 ─────────────────────────────────────────────────*/
.ds-dist-head {
  display: flex;
  align-items: center;
  gap: var(--app-space-12);
}
.ds-dist-title {
  font-size: var(--app-font-size);
  font-weight: 600;
  color: var(--app-color-text);
  white-space: nowrap;
}
.ds-dist-tools {
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: var(--app-space-8);
  flex-shrink: 0;
}
.ds-dist-sort,
.ds-dist-reset {
  height: 28px;
  padding: 0 var(--app-space-8);
  font-size: var(--app-font-size-sm);
  color: var(--app-color-text-secondary);
  border: 1px solid var(--app-color-border);
  border-radius: var(--app-radius);
  background: var(--app-color-bg-container);
  outline: none;
  cursor: pointer;
  white-space: nowrap;
}
.ds-dist-sort:hover,
.ds-dist-reset:hover {
  color: var(--app-color-primary);
  border-color: var(--app-color-primary);
}

/* ── 口径说明 ─────────────────────────────────────────────*/
.ds-dist-scope {
  font-size: var(--app-font-size-sm);
  color: var(--app-color-text-tertiary);
  font-variant-numeric: tabular-nums;
  margin: var(--app-space-4) 0 var(--app-space-12);
}

/* ── 查询行 ───────────────────────────────────────────────*/
.ds-dist-qrow {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: var(--app-space-12);
  margin-bottom: var(--app-space-12);
}
.ds-dist-ctl {
  width: 100%;
  height: 40px;
  padding: 0 var(--app-space-12);
  font-size: var(--app-font-size);
  color: var(--app-color-text);
  border: 1px solid var(--app-color-border);
  border-radius: var(--app-radius);
  background: var(--app-color-bg-container);
  outline: none;
  cursor: pointer;
  transition: border-color 0.2s;
}
.ds-dist-ctl:hover {
  border-color: var(--app-color-primary-border);
}
.ds-dist-ctl:focus {
  border-color: var(--app-color-primary);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--app-color-primary) 12%, transparent);
}
.ds-dist-input {
  cursor: text;
}
.ds-dist-input::placeholder {
  color: var(--app-color-text-tertiary);
}

/* 组合框*/
.ds-dist-cb {
  position: relative;
  min-width: 0;
}
.ds-dist-drop {
  position: absolute;
  top: 44px;
  left: 0;
  right: 0;
  min-width: 300px;
  max-height: 260px;
  overflow-y: auto;
  background: var(--app-color-bg-container);
  border: 1px solid var(--app-color-border);
  border-radius: var(--app-radius);
  box-shadow: var(--app-shadow-none);
  z-index: 60;
}
.ds-dist-drop-item {
  padding: var(--app-space-8) var(--app-space-12);
  font-size: var(--app-font-size-description);
  color: var(--app-color-text);
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--app-space-8);

  > span:first-child {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  &:hover {
    background: var(--app-color-primary-bg);
    color: var(--app-color-primary);

    .ds-dist-drop-m {
      color: var(--app-color-primary);
    }
  }
  &.on {
    color: var(--app-color-primary);
    background: var(--app-color-bg-container);
  }
}
.ds-dist-drop-m {
  font-size: var(--app-font-size-sm);
  color: var(--app-color-text-tertiary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 55%;
}
.ds-dist-drop-empty {
  padding: var(--app-space-8) var(--app-space-10);
  font-size: var(--app-font-size-sm);
  color: var(--app-color-text-tertiary);
}

.ds-dist-qcell {
  min-width: 0;
  display: flex;
}
.ds-dist-qcell > .ds-dist-cb {
  flex: 1 1 auto;
  min-width: 0;
  width: 100%;
}
.ds-dist-numctl {
  display: flex;
  gap: var(--app-space-8);
  flex: 1 1 auto;
  min-width: 0;
}
.ds-dist-op {
  width: 76px;
  flex: none;
  text-align: center;
  text-align-last: center;
}
.ds-dist-numin {
  position: relative;
  flex: 1 1 auto;
  min-width: 0;
}
.ds-dist-numin .ds-dist-ctl {
  width: 100%;
  padding-right: 56px;
}
.ds-dist-unit {
  position: absolute;
  right: 10px;
  top: 50%;
  transform: translateY(-50%);
  font-size: var(--app-font-size-sm);
  color: var(--app-color-text-tertiary);
  pointer-events: none;
}

/* ── 下钻条件 ─────────────────────────────────────────────*/
.ds-dist-cond {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--app-space-6);
  padding: var(--app-space-8) var(--app-space-10);
  margin-bottom: var(--app-space-12);
  background: var(--app-color-primary-bg);
  border: 1px solid var(--app-color-primary-bg);
  border-radius: var(--app-radius);
  font-size: var(--app-font-size-sm);
}
.ds-dist-cond-label {
  color: var(--app-color-text-secondary);
}
.ds-dist-cond-chip {
  display: inline-flex;
  align-items: center;
  gap: var(--app-space-4);
  padding: var(--app-space-2) var(--app-space-6);
  background: var(--app-color-bg-container);
  border: 1px solid var(--app-color-primary-border);
  border-radius: var(--app-radius);
  color: var(--app-color-primary);

  b {
    font-weight: 400;
    color: var(--app-color-text-tertiary);
    cursor: pointer;
    &:hover {
      color: var(--app-color-error);
    }
  }
}
.ds-dist-cond-rel {
  color: var(--app-color-text-tertiary);
  font-size: var(--app-font-size-sm);
}
.ds-dist-cond-hit {
  margin-left: auto;
  color: var(--app-color-text-secondary);
  font-variant-numeric: tabular-nums;

  b {
    color: var(--app-color-primary);
    font-weight: 600;
  }
}
.ds-dist-cond-clear {
  border: none;
  background: none;
  color: var(--app-color-text-tertiary);
  font-size: var(--app-font-size-sm);
  cursor: pointer;
  &:hover {
    color: var(--app-color-error);
  }
}

/* ── 主体 ─────────────────────────────────────────────────*/
.ds-dist-body {
  display: grid;
  grid-template-columns: 264px minmax(0, 1fr);
  gap: var(--app-space-12);
  align-items: start;
}
.ds-dist-col {
  min-width: 0;
}
.ds-dist-col-title {
  display: flex;
  align-items: center;
  font-size: var(--app-font-size-sm);
  font-weight: 600;
  color: var(--app-color-text-secondary);
  margin-bottom: var(--app-space-8);
}
.ds-dist-col-note {
  margin-left: auto;
  font-size: var(--app-font-size-sm);
  font-weight: 400;
  color: var(--app-color-text-tertiary);
  font-variant-numeric: tabular-nums;
}

/* 目录结构导航卡*/
.ds-dist-cats {
  display: flex;
  flex-direction: column;
  gap: var(--app-space-8);
  overflow-x: hidden;
  overflow-y: auto;
  overscroll-behavior: contain;
  scrollbar-gutter: stable;
  padding-right: var(--app-space-4);
}
.ds-dist-cat {
  padding: var(--app-space-10) var(--app-space-12);
  border: 1px solid var(--app-color-border-secondary);
  border-radius: var(--app-radius);
  background: var(--app-color-bg-container);
  cursor: pointer;
  transition: border-color 0.15s, background 0.15s;

  &:hover {
    border-color: var(--app-color-primary-border);
    background: var(--app-color-bg-container);
  }
  &.active {
    border-color: var(--app-color-primary);
    background: var(--app-color-primary-bg);
  }
  &.dim {
    opacity: 0.4;
  }
}
.ds-dist-cat-top {
  display: flex;
  align-items: baseline;
  gap: var(--app-space-6);
}
.ds-dist-cat-dot {
  width: 8px;
  height: 8px;
  border-radius: var(--app-radius);
  flex-shrink: 0;
  align-self: center;
}
.ds-dist-cat-name {
  font-size: var(--app-font-size-sm);
  font-weight: 600;
  color: var(--app-color-text);
  min-width: 0;
  /* 三级场景拼接名较长：两行截断，完整名称见 title 悬浮提示 */
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  overflow: hidden;
  text-overflow: ellipsis;
  word-break: break-all;
}
.ds-dist-cat-pct {
  margin-left: auto;
  font-size: var(--app-font-size-sm);
  color: var(--app-color-text-secondary);
  font-variant-numeric: tabular-nums;
  flex-shrink: 0;
}
.ds-dist-cat-hits {
  margin-top: var(--app-space-2);
  font-size: var(--app-font-size-sm);
  color: var(--app-color-text-tertiary);
  font-variant-numeric: tabular-nums;
}
.ds-dist-cat-seg {
  display: flex;
  height: 6px;
  margin-top: var(--app-space-8);
  border-radius: var(--app-radius);
  overflow: hidden;
  background: var(--app-color-fill-alter);

  i {
    height: 100%;
  }
}
.ds-dist-cat-foot {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--app-space-4) var(--app-space-8);
  margin-top: var(--app-space-8);
  font-size: var(--app-font-size-sm);
  color: var(--app-color-text-tertiary);

  > span:first-child {
    margin-right: auto;
  }
  .gap {
    color: var(--app-color-error);
  }
  .match {
    color: var(--app-color-primary);
  }
}

/* 右栏：按二级场景折叠*/
.ds-dist-sections {
  display: flex;
  flex-direction: column;
  gap: var(--app-space-10);
}
.ds-dist-section {
  border: 1px solid var(--app-color-border-secondary);
  border-radius: var(--app-radius);
  background: var(--app-color-bg-container);
  overflow: hidden;
}
.ds-dist-section-head {
  display: flex;
  align-items: center;
  gap: var(--app-space-8);
  padding: var(--app-space-10) var(--app-space-12);
  cursor: pointer;
  user-select: none;
  background: var(--app-color-bg-container);

  &:hover {
    background: var(--app-color-fill-alter);
  }
}
.ds-dist-section-dot {
  width: 8px;
  height: 8px;
  border-radius: var(--app-radius);
  flex-shrink: 0;
}
.ds-dist-section-name {
  font-size: var(--app-font-size-description);
  font-weight: 600;
  color: var(--app-color-text);
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ds-dist-section-count {
  font-size: var(--app-font-size-sm);
  color: var(--app-color-text-tertiary);
  white-space: nowrap;
}
.ds-dist-section-arrow {
  margin-left: auto;
  font-style: normal;
  color: var(--app-color-text-tertiary);
  transition: transform 0.2s;

  &.open {
    transform: rotate(180deg);
  }
}
.ds-dist-cards {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(300px, 1fr));
  gap: var(--app-space-12);
  align-items: start;
  padding: var(--app-space-12);
}
.ds-dist-empty {
  grid-column: 1 / -1;
  padding: var(--app-space-24);
  text-align: center;
  font-size: var(--app-font-size-sm);
  color: var(--app-color-text-tertiary);
  border: 1px dashed var(--app-color-border-secondary);
  border-radius: var(--app-radius);
}

.ds-dist-card {
  background: var(--app-color-bg-container);
  border: 1px solid var(--app-color-border-secondary);
  border-radius: var(--app-radius);
  padding: var(--app-space-12);

  &.focused {
    border-color: var(--app-color-primary);
    background: var(--app-color-bg-container);
  }
}
.ds-dist-card-head {
  display: flex;
  align-items: center;
  gap: var(--app-space-8);
  margin-bottom: var(--app-space-10);
}
.ds-dist-card-title {
  font-size: var(--app-font-size-description);
  font-weight: 600;
  color: var(--app-color-text);
  flex-shrink: 0;
}
.ds-dist-type {
  font-size: var(--app-font-size-sm);
  padding: var(--app-border-width) var(--app-space-6);
  border-radius: var(--app-radius);
  color: var(--app-color-primary);
  background: var(--app-color-primary-bg);
  font-family: var(--app-font-mono);

  &.num {
    color: var(--app-color-purple);
    background: var(--app-color-purple-bg);
  }
}
.ds-dist-clipn {
  margin-left: auto;
  font-size: var(--app-font-size-sm);
  color: var(--app-color-text-secondary);
  white-space: nowrap;
  flex-shrink: 0;

  b {
    color: var(--app-color-text);
    font-weight: 600;
  }
}

/* 卡片内容区（限高 + 内部滚动）*/
.ds-dist-card-body {
  max-height: 320px;
  overflow-y: auto;
  padding-right: var(--app-space-2);
}

/* ENUM 行*/
.ds-dist-enum-row {
  display: grid;
  grid-template-columns: 14px 108px 1fr 46px 52px;
  column-gap: var(--app-space-8);
  align-items: center;
  font-size: var(--app-font-size-sm);
  margin-bottom: var(--app-space-6);

  &.pick {
    cursor: pointer;
    &:hover .ds-dist-label {
      color: var(--app-color-primary);
    }
  }
  &.on {
    .ds-dist-label {
      color: var(--app-color-primary);
      font-weight: 500;
    }
    .ds-dist-fill {
      background: var(--app-color-primary);
    }
  }
  &.zero {
    .ds-dist-label,
    .ds-dist-count {
      color: var(--app-color-error);
    }
  }
  &.hl .ds-dist-label {
    background: var(--app-color-primary-bg);
  }
}
.ds-dist-check {
  text-align: center;
  font-size: var(--app-font-size-sm);
  color: var(--app-color-primary);
}
.ds-dist-label {
  color: var(--app-color-text-secondary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.ds-dist-track {
  height: 6px;
  background: var(--app-color-fill-alter);
  border-radius: var(--app-radius);
  overflow: hidden;
}
.ds-dist-fill {
  height: 100%;
  border-radius: var(--app-radius);
  background: linear-gradient(90deg, #1677ff, #69b1ff);
}
.ds-dist-pct {
  color: var(--app-color-text-secondary);
  text-align: right;
  font-variant-numeric: tabular-nums;
}
.ds-dist-count {
  color: var(--app-color-text);
  text-align: right;
  font-variant-numeric: tabular-nums;
}

/* NUMBER 直方图*/
.ds-dist-hist {
  display: flex;
  align-items: flex-end;
  gap: var(--app-space-6);
  height: 96px;
  padding: 0 var(--app-space-2);
}
.ds-dist-hist-col {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: flex-end;
  height: 100%;
  gap: var(--app-space-4);

  &.pick {
    cursor: pointer;
    &:hover .ds-dist-hist-bar {
      background: linear-gradient(180deg, #4096ff, #0958d9);
    }
  }
  &.on {
    .ds-dist-hist-bar {
      background: linear-gradient(180deg, #1677ff, #0958d9);
    }
    .ds-dist-hist-val {
      color: var(--app-color-primary);
      font-weight: 600;
    }
  }
  &.zero {
    .ds-dist-hist-val {
      color: var(--app-color-error);
    }
    .ds-dist-hist-bar {
      background: var(--app-color-error-bg);
    }
  }
}
.ds-dist-hist-val {
  font-size: var(--app-font-size-sm);
  color: var(--app-color-text-secondary);
  font-variant-numeric: tabular-nums;
}
.ds-dist-hist-bar {
  width: 100%;
  max-width: 44px;
  border-radius: var(--app-radius) var(--app-radius) 0 0;
  background: linear-gradient(180deg, #69b1ff, #1677ff);
}
.ds-dist-hist-labels {
  display: flex;
  gap: var(--app-space-6);
  margin-top: var(--app-space-6);

  span {
    flex: 1;
    text-align: center;
    font-size: var(--app-font-size-sm);
    color: var(--app-color-text-tertiary);
    white-space: nowrap;
    cursor: pointer;

    &.on {
      color: var(--app-color-primary);
      font-weight: 600;
    }
  }
}

/* 覆盖 footer*/
.ds-dist-cover {
  margin-top: var(--app-space-8);
  padding-top: var(--app-space-8);
  border-top: 1px dashed var(--app-color-border-secondary);
  font-size: var(--app-font-size-sm);
  color: var(--app-color-text-tertiary);

  b {
    color: var(--app-color-text-secondary);
    font-weight: 500;
  }
}
</style>

<style lang="scss">
/* 卡片内部滚动条美化（非 scoped，因滚动条伪元素不受 scoped 属性约束） */
.ds-dist .ds-dist-card-body,
.ds-dist .ds-dist-cats {
  scrollbar-width: thin;
  scrollbar-color: color-mix(in srgb, var(--app-color-text) 15%, transparent) transparent;

  &::-webkit-scrollbar {
    width: 6px;
    height: 6px;
  }
  &::-webkit-scrollbar-track {
    background: transparent;
  }
  &::-webkit-scrollbar-thumb {
    background: color-mix(in srgb, var(--app-color-bg-container) 15%, transparent);
    border-radius: var(--app-radius);
  }
  &::-webkit-scrollbar-thumb:hover {
    background: color-mix(in srgb, var(--app-color-bg-container) 28%, transparent);
  }
}
</style>

/**
 * menu-cli.ts — 菜单管理 CLI 工具
 *
 * 通过后端 API 直接完成菜单（目录/菜单/按钮）的增删改查。
 * Token 获取优先级：--token 参数 → Playwright 浏览器登录 → 手动输入 Token/curl 命令
 *
 * 用法:
 *   npx tsx .claude/skills/menu-management/menu-cli.ts --action list
 *   npx tsx .claude/skills/menu-management/menu-cli.ts --action create --type menu --name "切片" ...
 */

import { chromium, type Browser, type Page } from 'playwright'
import * as readline from 'node:readline'
import { writeFileSync } from 'node:fs'

// 会话落盘位置：供后续 --token 复用，避免重复浏览器登录
const SESSION_FILE = '/tmp/menu-cli-session.json'

// ============================================================
// 常量
// ============================================================

const DEFAULT_API_BASE = 'https://adc-gw-test.deepway-inc.com/admin-api'
const DEFAULT_LOGIN_URL = 'https://adc-portal-test.deepway-inc.com/login'

const MENU_TYPE_MAP: Record<string, number> = {
  dir: 1,
  menu: 2,
  button: 3
}

const MENU_TYPE_LABEL: Record<number, string> = {
  1: '目录',
  2: '菜单',
  3: '按钮'
}

// ============================================================
// 类型
// ============================================================

interface MenuVO {
  id?: number
  name: string
  permission: string
  type: number
  sort: number
  parentId: number
  path: string
  icon: string
  component: string
  componentName?: string
  status: number
  visible: boolean
  keepAlive: boolean
  alwaysShow?: boolean
  createTime?: string
}

interface ApiResponse<T = any> {
  code: number
  data: T
  msg: string
}

interface CliArgs {
  action: string
  id?: number
  type?: string
  name?: string
  path?: string
  icon?: string
  component?: string
  entryUrl?: string
  componentName?: string
  permission?: string
  sort?: number
  parentId?: number
  status?: number
  visible?: boolean
  keepAlive?: boolean
  alwaysShow?: boolean
  baseUrl?: string
  loginUrl?: string
  token?: string
}

// ============================================================
// 参数解析
// ============================================================

function parseArgs(argv: string[]): CliArgs {
  const args: Record<string, any> = {}
  const raw = argv.slice(2)

  for (let i = 0; i < raw.length; i++) {
    if (raw[i].startsWith('--')) {
      const key = raw[i].slice(2).replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase())
      const next = raw[i + 1]
      if (next === undefined || next.startsWith('--')) {
        // boolean flag
        args[key] = true
      } else {
        // 类型转换
        const val = next
        if (key === 'id' || key === 'sort' || key === 'parentId' || key === 'status') {
          args[key] = Number(val)
        } else if (key === 'visible' || key === 'keepAlive' || key === 'alwaysShow') {
          args[key] = val === 'true'
        } else {
          args[key] = val
        }
        i++
      }
    }
  }

  return args as CliArgs
}

function printUsage(): void {
  console.log(`
菜单管理 CLI — 直接调用后端 API 管理菜单（目录/菜单/按钮）

用法:
  npx tsx .claude/skills/menu-management/menu-cli.ts --action <action> [options]

操作 (--action):
  list                          列出所有菜单
  get   --id <id>               查看菜单详情
  create                        新增菜单
  update --id <id>              修改菜单
  delete --id <id>              删除菜单

create 必填参数（按类型）:
  目录:  --type dir  --name <名称> --path <路由> --sort <排序>
  菜单:  --type menu --name <名称> --path <路由> --component <组件路径>
         --componentName <组件名> --parentId <父ID> --sort <排序>
  按钮:  --type button --name <名称> --permission <权限标识>
         --parentId <父ID> --sort <排序>

通用可选参数:
  --icon <图标>          图标，如 ep:folder
  --permission <标识>    权限标识，如 data:slice:query
  --parentId <id>        父菜单 ID，0=根节点（默认 0）
  --status <0|1>         状态：0=开启, 1=禁用（默认 0）
  --visible <true|false> 是否显示（默认 true）
  --keepAlive <true|false> 是否缓存（默认 true）
  --alwaysShow <true|false> 总是显示（默认 true）
  --entry-url <url>      微应用入口，自动编码到 component 参数；空串恢复本地配置

其他选项:
  --base-url <url>       API 基础地址（默认 ${DEFAULT_API_BASE}）
  --login-url <url>      登录页地址（默认 ${DEFAULT_LOGIN_URL}）
  --token <token>        直接传入 Token，跳过其他获取方式

Token 获取优先级:
  1. --token 参数指定
  2. Playwright 有头浏览器手动登录
  3. 手动输入 Token 或粘贴 curl 命令（自动提取 Bearer token）

外部微应用页面示例:
  npx tsx .claude/skills/menu-management/menu-cli.ts --action create ^
    --type menu --name "标注工具" --path "annotation" --parentId 200 ^
    --component "micro/MicroAppHost?appKey=data-management" ^
    --componentName "DataManagementAnnotation" ^
    --permission "data-management:annotation:query" --sort 1

注意:
  外部微应用菜单的 --component 写成 micro/MicroAppHost?appKey=<appKey>
  可通过 --entry-url 指定云端入口，缺省时沿用宿主本地环境配置
  具体运行时走 Wujie 还是 iframe，由宿主 src/micro-apps.ts 的 type 决定
`)
}

// ============================================================
// Token 获取（Playwright 有头浏览器）
// ============================================================

async function getTokenViaBrowser(loginUrl: string): Promise<string> {
  console.log('\n🔐 启动浏览器获取 Token...')
  console.log(`   登录页: ${loginUrl}`)
  console.log('   请在浏览器中手动登录超级管理员账号...\n')

  let browser: Browser | null = null

  try {
    browser = await chromium.launch({
      headless: false,
      args: ['--no-sandbox', '--disable-setuid-sandbox']
    })

    const context = await browser.newContext()
    const page: Page = await context.newPage()

    await page.goto(loginUrl, { waitUntil: 'domcontentloaded', timeout: 30000 })

    // 轮询检测 localStorage 中是否已有 ACCESS_TOKEN
    const token = await pollForToken(page, 300_000) // 5 分钟超时

    if (!token) {
      console.error('\n❌ 登录超时，未检测到 Token。请确认已在浏览器中登录成功。')
      process.exit(1)
    }

    if (!resolvedTenantId) {
      try {
        const tenantId = await page.evaluate(() => {
          const m = document.cookie.match(/(?:^|;\s*)TENANT_ID=([^;]*)/)
          if (m) return decodeURIComponent(m[1])
          const raw = localStorage.getItem('tenantId')
          if (!raw) return ''
          try {
            const parsed = JSON.parse(raw)
            return String(parsed && typeof parsed === 'object' ? parsed.v : parsed)
          } catch {
            return raw
          }
        })
        if (tenantId) {
          resolvedTenantId = tenantId
          console.log(`✅ 租户 ID: ${tenantId}`)
        }
      } catch {
        // 页面可能正在导航，忽略；可用 MENU_TENANT_ID 环境变量兜底
      }
    }

    console.log('✅ Token 获取成功\n')
    return token
  } finally {
    if (browser) {
      await browser.close()
    }
  }
}

async function pollForToken(page: Page, timeoutMs: number): Promise<string | null> {
  const start = Date.now()
  const pollInterval = 1000 // 1 秒轮询一次

  while (Date.now() - start < timeoutMs) {
    try {
      const token = await page.evaluate(() => {
        // 主应用用 web-storage-cache 存储，localStorage 裸值是 {c,e,v} JSON 包装，
        // 必须解包取 v，否则会把整个 JSON 当 Bearer token 发送导致鉴权异常。
        const raw = localStorage.getItem('ACCESS_TOKEN')
        if (raw) {
          // 可能存在多层包装：wsCache {c,e,v}，且 v 本身又是 JSON.stringify 过的字符串，
          // 逐层解包直到得到纯 token（实测 v 带字面引号，直接发送会 401）。
          let value = raw
          for (let i = 0; i < 3; i++) {
            try {
              const parsed = JSON.parse(value)
              if (typeof parsed === 'string' && parsed) {
                value = parsed
                continue
              }
              if (parsed && typeof parsed === 'object' && typeof parsed.v === 'string' && parsed.v) {
                value = parsed.v
                continue
              }
            } catch {
              // 非 JSON，已是纯 token
            }
            break
          }
          return value
        }
        // 兜底：主应用同时把裸 token 写入同域 cookie（见 src/utils/auth.ts）
        const m = document.cookie.match(/(?:^|;\s*)ACCESS_TOKEN=([^;]*)/)
        return m ? decodeURIComponent(m[1]) : null
      })

      if (token) {
        return token
      }
    } catch {
      // 页面可能正在导航，忽略错误
    }

    // 检查用户是否手动关闭了页面
    if (page.isClosed()) {
      return null
    }

    await sleep(pollInterval)
  }

  return null
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

// ============================================================
// API 调用
// ============================================================

// 门户为多租户架构，业务接口必须携带 tenant-id 请求头（与前端 axios 一致）。
// 优先取环境变量 MENU_TENANT_ID，其次在浏览器登录成功后从页面自动提取。
let resolvedTenantId = process.env.MENU_TENANT_ID || ''

async function apiCall<T = any>(
  method: string,
  path: string,
  token: string,
  body?: Record<string, any>,
  baseUrl: string = DEFAULT_API_BASE
): Promise<ApiResponse<T>> {
  const url = `${baseUrl}${path}`
  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json'
  }
  if (resolvedTenantId) {
    headers['tenant-id'] = resolvedTenantId
  }

  const opts: RequestInit = {
    method,
    headers
  }

  if (body && (method === 'POST' || method === 'PUT')) {
    opts.body = JSON.stringify(body)
  }

  const res = await fetch(url, opts)
  const json = await res.json()

  if (json.code !== 200 && json.code !== 0) {
    throw new Error(
      `API 错误 [${json.code}]: ${json.msg || '未知错误'} | 原始响应: ${JSON.stringify(json)}`
    )
  }

  return json as ApiResponse<T>
}

// ============================================================
// 业务操作
// ============================================================

async function listMenus(token: string, baseUrl: string, args: CliArgs): Promise<void> {
  const params = new URLSearchParams()
  if (args.name) params.set('name', args.name)
  if (args.status !== undefined) params.set('status', String(args.status))

  const query = params.toString()
  const path = `/system/menu/list${query ? '?' + query : ''}`
  const res = await apiCall<MenuVO[]>('GET', path, token, undefined, baseUrl)

  const menus = res.data
  console.log(`\n📋 菜单列表 (共 ${menus.length} 条):\n`)
  printMenuTree(menus)
}

async function getMenu(token: string, baseUrl: string, id: number): Promise<void> {
  const res = await apiCall<MenuVO>('GET', `/system/menu/get?id=${id}`, token, undefined, baseUrl)
  console.log(`\n📄 菜单详情:\n`)
  printMenuDetail(res.data)
}

async function createMenu(token: string, baseUrl: string, args: CliArgs): Promise<void> {
  if (!args.type) {
    console.error('❌ --type 为必填参数，可选值: dir | menu | button')
    process.exit(1)
  }
  if (!args.name) {
    console.error('❌ --name 为必填参数')
    process.exit(1)
  }

  const menuType = MENU_TYPE_MAP[args.type]
  if (!menuType) {
    console.error(`❌ 无效的菜单类型: ${args.type}，可选值: dir | menu | button`)
    process.exit(1)
  }

  // 构建 MenuVO
  const data = buildMenuPayload(args, menuType)

  // 参数校验
  validateMenuPayload(data, menuType)

  console.log(`\n📝 即将创建 ${MENU_TYPE_LABEL[menuType]}: ${data.name}`)
  printCreateSummary(data)

  const res = await apiCall<MenuVO | number>('POST', '/system/menu/create', token, data, baseUrl)
  // 后端 create 接口直接返回新菜单 ID（number），不是对象
  const newId = typeof res.data === 'object' ? res.data?.id : res.data
  console.log(`\n✅ 创建成功，ID: ${newId}`)
}

async function updateMenu(token: string, baseUrl: string, args: CliArgs): Promise<void> {
  if (!args.id) {
    console.error('❌ --id 为必填参数')
    process.exit(1)
  }

  // 先获取现有菜单数据
  const existing = await apiCall<MenuVO>('GET', `/system/menu/get?id=${args.id}`, token, undefined, baseUrl)

  // 合并更新字段
  const data: MenuVO = { ...existing.data }

  if (args.name !== undefined) data.name = args.name
  if (args.type !== undefined) {
    const menuType = MENU_TYPE_MAP[args.type]
    if (!menuType) {
      console.error(`❌ 无效的菜单类型: ${args.type}，可选值: dir | menu | button`)
      process.exit(1)
    }
    data.type = menuType
  }
  if (args.path !== undefined) data.path = args.path
  if (args.icon !== undefined) data.icon = args.icon
  if (args.component !== undefined) data.component = args.component
  if (args.componentName !== undefined) data.componentName = args.componentName
  if (args.permission !== undefined) data.permission = args.permission
  if (args.sort !== undefined) data.sort = args.sort
  if (args.parentId !== undefined) data.parentId = args.parentId
  if (args.status !== undefined) data.status = args.status
  if (args.visible !== undefined) data.visible = args.visible
  if (args.keepAlive !== undefined) data.keepAlive = args.keepAlive
  if (args.alwaysShow !== undefined) data.alwaysShow = args.alwaysShow
  data.component = withEntryUrl(data.component, args.entryUrl)

  console.log(`\n📝 即将更新菜单 [ID: ${data.id}]`)
  printUpdateSummary(existing.data, data)

  await apiCall('PUT', '/system/menu/update', token, data, baseUrl)
  console.log(`\n✅ 更新成功`)
}

async function deleteMenu(token: string, baseUrl: string, args: CliArgs): Promise<void> {
  if (!args.id) {
    console.error('❌ --id 为必填参数')
    process.exit(1)
  }

  // 先获取菜单信息确认
  const existing = await apiCall<MenuVO>('GET', `/system/menu/get?id=${args.id}`, token, undefined, baseUrl)
  const menu = existing.data

  console.log(`\n⚠️  即将删除 ${MENU_TYPE_LABEL[menu.type]}: "${menu.name}" (ID: ${menu.id})`)
  console.log('   注意：删除菜单会级联删除所有子菜单！')

  // 命令行直接执行，不做二次确认（由 Claude 在调用前确认）
  await apiCall('DELETE', `/system/menu/delete?id=${args.id}`, token, undefined, baseUrl)
  console.log(`\n✅ 删除成功`)
}

// ============================================================
// 数据构建与校验
// ============================================================

function withEntryUrl(component: string, entryUrl?: string): string {
  if (entryUrl === undefined) return component
  if (typeof entryUrl !== 'string') throw new Error('--entry-url 需要提供地址')

  const queryIndex = component.indexOf('?')
  const componentPath = component.slice(0, queryIndex)
  const params = new URLSearchParams(component.slice(queryIndex + 1))
  if (queryIndex < 0 || componentPath !== 'micro/MicroAppHost' || !params.get('appKey')?.trim()) {
    throw new Error('--entry-url 仅用于带 appKey 的 micro/MicroAppHost 菜单')
  }

  if (entryUrl.trim()) {
    params.set('entryUrl', entryUrl.trim())
  } else {
    params.delete('entryUrl')
  }
  return `${componentPath}?${params.toString()}`
}

function buildMenuPayload(args: CliArgs, menuType: number): MenuVO {
  return {
    name: args.name || '',
    type: menuType,
    sort: args.sort ?? 0,
    parentId: args.parentId ?? 0,
    path: args.path || '',
    icon: args.icon || '',
    component: withEntryUrl(args.component || '', args.entryUrl),
    componentName: args.componentName || '',
    permission: args.permission || '',
    status: args.status ?? 0,
    visible: args.visible ?? true,
    keepAlive: args.keepAlive ?? true,
    alwaysShow: args.alwaysShow ?? true
  }
}

function validateMenuPayload(data: MenuVO, menuType: number): void {
  const label = MENU_TYPE_LABEL[menuType]
  const isMicroHostComponent = data.component.startsWith('micro/MicroAppHost?appKey=')

  if (!data.name.trim()) {
    console.error(`❌ --name 不能为空`)
    process.exit(1)
  }

  if (menuType === 1 /* DIR */ || menuType === 2 /* MENU */) {
    if (!data.path.trim()) {
      console.error(`❌ ${label}类型需要 --path 参数`)
      process.exit(1)
    }
  }

  if (menuType === 1 /* DIR */ && !data.path.startsWith('/')) {
    console.error(`❌ 目录类型的 --path 必须以 / 开头（如: /data-management）`)
    process.exit(1)
  }

  if (menuType === 2 /* MENU */) {
    if (!data.component.trim()) {
      console.error(`❌ 菜单类型需要 --component 参数（如: data/slice/index）`)
      process.exit(1)
    }
    if (!data.componentName?.trim()) {
      console.error(`❌ 菜单类型需要 --componentName 参数（如: DataSlice）`)
      process.exit(1)
    }
    // 根菜单（parentId=0）必须用绝对路径（先例：/dataset、/clip-viewer1）；子菜单才用相对路径
    if (data.path.startsWith('/') && data.parentId !== 0) {
      console.error(`❌ 子菜单的 --path 必须是相对路径，不能以 / 开头（如: annotation）；根菜单（parentId=0）才用绝对路径`)
      process.exit(1)
    }
  }

  if (isMicroHostComponent) {
    // 根级微应用菜单允许空 permission（先例：Clip Studio /clip-viewer1）；子页面菜单仍要求权限标识
    if (!data.permission.trim() && data.parentId !== 0) {
      console.error(`❌ 外部微应用子页面菜单需要 --permission 参数（如: data-management:annotation:query）`)
      process.exit(1)
    }
    if (!/appKey=[^&]+/.test(data.component)) {
      console.error(`❌ 外部微应用页面菜单的 --component 必须包含 appKey（如: micro/MicroAppHost?appKey=data-management）`)
      process.exit(1)
    }
  }

  if (menuType === 3 /* BUTTON */) {
    if (!data.permission.trim()) {
      console.error(`❌ 按钮类型需要 --permission 参数（如: data:slice:create）`)
      process.exit(1)
    }
    if (!data.parentId) {
      console.error(`❌ 按钮类型需要 --parentId 参数（父菜单 ID）`)
      process.exit(1)
    }
  }
}

// ============================================================
// 输出格式化
// ============================================================

function printMenuTree(menus: MenuVO[], indent: number = 0): void {
  // 先按 parentId 构建树
  const tree = buildTree(menus)
  printTree(tree, 0)
}

function buildTree(menus: MenuVO[]): Array<MenuVO & { children?: any[] }> {
  const map = new Map<number, MenuVO & { children: any[] }>()
  const roots: Array<MenuVO & { children: any[] }> = []

  for (const m of menus) {
    map.set(m.id!, { ...m, children: [] })
  }

  for (const m of menus) {
    const node = map.get(m.id!)!
    if (m.parentId === 0 || !map.has(m.parentId)) {
      roots.push(node)
    } else {
      map.get(m.parentId)!.children.push(node)
    }
  }

  return roots
}

function printTree(nodes: Array<MenuVO & { children?: any[] }>, indent: number): void {
  const prefix = '  '.repeat(indent)
  for (const node of nodes) {
    const typeLabel = MENU_TYPE_LABEL[node.type] || '未知'
    const typeIcon = node.type === 1 ? '📁' : node.type === 2 ? '📄' : '🔘'
    const perm = node.permission ? ` [${node.permission}]` : ''
    const path = node.path ? ` → ${node.path}` : ''
    console.log(`${prefix}${typeIcon} [${node.id}] ${node.name} (${typeLabel})${path}${perm}`)
    if (node.children?.length) {
      printTree(node.children, indent + 1)
    }
  }
}

function printMenuDetail(menu: MenuVO): void {
  console.log(`  ID:           ${menu.id}`)
  console.log(`  名称:         ${menu.name}`)
  console.log(`  类型:         ${MENU_TYPE_LABEL[menu.type]} (${menu.type})`)
  console.log(`  路由地址:     ${menu.path || '(无)'}`)
  console.log(`  组件路径:     ${menu.component || '(无)'}`)
  console.log(`  组件名称:     ${menu.componentName || '(无)'}`)
  console.log(`  权限标识:     ${menu.permission || '(无)'}`)
  console.log(`  图标:         ${menu.icon || '(无)'}`)
  console.log(`  排序:         ${menu.sort}`)
  console.log(`  父菜单 ID:    ${menu.parentId}`)
  console.log(`  状态:         ${menu.status === 0 ? '开启' : '禁用'}`)
  console.log(`  显示:         ${menu.visible ? '是' : '否'}`)
  console.log(`  缓存:         ${menu.keepAlive ? '是' : '否'}`)
  console.log(`  总是显示:     ${menu.alwaysShow ? '是' : '否'}`)
  console.log(`  创建时间:     ${menu.createTime || '(未知)'}`)
}

function printCreateSummary(data: MenuVO): void {
  console.log(`  类型:         ${MENU_TYPE_LABEL[data.type]}`)
  console.log(`  路由地址:     ${data.path || '(无)'}`)
  if (data.component) console.log(`  组件路径:     ${data.component}`)
  if (data.componentName) console.log(`  组件名称:     ${data.componentName}`)
  if (data.permission) console.log(`  权限标识:     ${data.permission}`)
  if (data.component.startsWith('micro/MicroAppHost?appKey=')) {
    console.log(`  菜单模式:     外部微应用宿主承载`)
    console.log(`  挂载策略:     由宿主 src/micro-apps.ts 决定（Wujie 或 iframe）`)
  }
  if (data.icon) console.log(`  图标:         ${data.icon}`)
  console.log(`  排序:         ${data.sort}`)
  console.log(`  父菜单 ID:    ${data.parentId}`)
  console.log(`  状态:         ${data.status === 0 ? '开启' : '禁用'}`)
}

function printUpdateSummary(before: MenuVO, after: MenuVO): void {
  const fields: Array<{ key: string; label: string; before: any; after: any }> = [
    { key: 'name', label: '名称', before: before.name, after: after.name },
    { key: 'type', label: '类型', before: MENU_TYPE_LABEL[before.type], after: MENU_TYPE_LABEL[after.type] },
    { key: 'path', label: '路由地址', before: before.path, after: after.path },
    { key: 'component', label: '组件路径', before: before.component, after: after.component },
    { key: 'componentName', label: '组件名称', before: before.componentName, after: after.componentName },
    { key: 'permission', label: '权限标识', before: before.permission, after: after.permission },
    { key: 'icon', label: '图标', before: before.icon, after: after.icon },
    { key: 'sort', label: '排序', before: before.sort, after: after.sort },
    { key: 'parentId', label: '父菜单 ID', before: before.parentId, after: after.parentId },
    { key: 'status', label: '状态', before: before.status === 0 ? '开启' : '禁用', after: after.status === 0 ? '开启' : '禁用' },
    { key: 'visible', label: '显示', before: before.visible ? '是' : '否', after: after.visible ? '是' : '否' },
    { key: 'keepAlive', label: '缓存', before: before.keepAlive ? '是' : '否', after: after.keepAlive ? '是' : '否' },
    { key: 'alwaysShow', label: '总是显示', before: before.alwaysShow ? '是' : '否', after: after.alwaysShow ? '是' : '否' }
  ]

  for (const f of fields) {
    if (String(f.before) !== String(f.after)) {
      console.log(`  ${f.label}:  "${f.before}" → "${f.after}"`)
    }
  }
}

// ============================================================
// Token 手动输入（Playwright 失败时的兜底）
// ============================================================

/** 从 curl 命令中提取 Bearer token */
function extractTokenFromCurl(curl: string): string | null {
  // 匹配 -H 'authorization: Bearer xxx' 或 -H "Authorization: Bearer xxx"
  const match = curl.match(/authorization:\s*Bearer\s+([^\s'"]+)/i)
  return match ? match[1] : null
}

/** 判断输入是否像 curl 命令 */
function looksLikeCurl(input: string): boolean {
  return /curl\s/i.test(input) && /authorization:\s*Bearer\s+/i.test(input)
}

/** 提示用户手动输入 Token */
async function promptForToken(): Promise<string> {
  console.log('\n📋 请手动提供 Token：')
  console.log('   可以粘贴完整的 curl 命令（会自动提取 Bearer token），')
  console.log('   也可以直接粘贴 token 值（纯文本），按 Enter 确认：\n')

  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout
  })

  const input = await new Promise<string>((resolve) => {
    rl.question('Token > ', (answer: string) => {
      rl.close()
      resolve(answer.trim())
    })
  })

  if (!input) {
    console.error('❌ 未输入任何内容')
    process.exit(1)
  }

  // 如果像 curl 命令，提取 token
  if (looksLikeCurl(input)) {
    const extracted = extractTokenFromCurl(input)
    if (extracted) {
      console.log('✅ 已从 curl 命令中提取 Token')
      return extracted
    }
    console.error('❌ 未能从 curl 命令中提取到 Bearer token')
    console.error('   请确保 curl 中包含 -H \'authorization: Bearer <token>\'')
    process.exit(1)
  }

  // 纯 token 值
  console.log('✅ 已获取 Token')
  return input
}

// ============================================================
// 主流程
// ============================================================

async function main(): Promise<void> {
  const args = parseArgs(process.argv)

  if (!args.action || args.action === 'help') {
    printUsage()
    process.exit(0)
  }

  const validActions = ['list', 'get', 'create', 'update', 'delete']
  if (!validActions.includes(args.action)) {
    console.error(`❌ 无效的操作: ${args.action}，可选值: ${validActions.join(' | ')}`)
    printUsage()
    process.exit(1)
  }

  const baseUrl = args.baseUrl || DEFAULT_API_BASE
  const loginUrl = args.loginUrl || DEFAULT_LOGIN_URL

  // 获取 Token：--token 参数 → Playwright 浏览器 → 手动输入
  let token: string
  if (args.token) {
    token = args.token
    console.log('ℹ️  使用传入的 Token')
  } else {
    try {
      token = await getTokenViaBrowser(loginUrl)
    } catch (err: any) {
      console.log(`⚠️  浏览器登录失败: ${err.message}`)
      token = await promptForToken()
    }
  }

  try {
    writeFileSync(
      SESSION_FILE,
      JSON.stringify({ token, tenantId: resolvedTenantId, baseUrl, loginUrl, ts: Date.now() }, null, 2)
    )
    console.log(`ℹ️  会话已保存到 ${SESSION_FILE}（可用 --token 复用）`)
  } catch {
    // 落盘失败不影响主流程
  }

  // 执行操作
  try {
    switch (args.action) {
      case 'list':
        await listMenus(token, baseUrl, args)
        break
      case 'get':
        if (!args.id) {
          console.error('❌ --id 为必填参数')
          process.exit(1)
        }
        await getMenu(token, baseUrl, args.id)
        break
      case 'create':
        await createMenu(token, baseUrl, args)
        break
      case 'update':
        await updateMenu(token, baseUrl, args)
        break
      case 'delete':
        await deleteMenu(token, baseUrl, args)
        break
    }
  } catch (err: any) {
    console.error(`\n❌ 操作失败: ${err.message}`)
    process.exit(1)
  }
}

main()

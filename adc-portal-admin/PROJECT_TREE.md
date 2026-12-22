# 数据闭环 Project Tree

```
adc-portal-admin/
├── .claude/                          # AI 开发辅助配置
│   ├── rules/                        # 开发规则
│   └── skills/                       # 项目技能知识库
├── .vscode/                          # VS Code 配置
├── build/                            # Vite 构建配置
│   └── vite/                         #   Vite 插件
├── public/                           # 静态资源 (不经过构建)
├── src/                              # 源代码
│   ├── api/                          # API 接口层 (按模块分组)
│   │   ├── ai/                       #   AI 大模型
│   │   │   ├── chat/
│   │   │   │   ├── conversation/     #     对话会话
│   │   │   │   └── message/          #     对话消息 (含 SSE 流式)
│   │   │   ├── image/                #   图像生成
│   │   │   ├── knowledge/            #   知识库
│   │   │   │   ├── knowledge/        #     知识库管理
│   │   │   │   ├── document/         #     文档管理
│   │   │   │   └── segment/          #     文档段落
│   │   │   ├── mindmap/              #   思维导图 (含 SSE 流式)
│   │   │   ├── model/                #   模型管理
│   │   │   │   ├── apiKey/           #     API 密钥
│   │   │   │   ├── chatRole/         #     聊天角色
│   │   │   │   ├── model/            #     模型配置
│   │   │   │   └── tool/             #     工具管理
│   │   │   ├── music/                #   音乐生成
│   │   │   ├── workflow/             #   AI 工作流
│   │   │   └── write/                #   AI 写作 (含 SSE 流式)
│   │   ├── bpm/                      #   工作流
│   │   ├── erp/                      #   ERP
│   │   ├── im/                       #   即时通讯
│   │   ├── infra/                    #   基础设施
│   │   ├── iot/                      #   IoT
│   │   ├── login/                    #   登录
│   │   ├── mall/                     #   商城
│   │   ├── member/                   #   会员
│   │   ├── mes/                      #   MES
│   │   ├── mp/                       #   微信公众号
│   │   ├── pay/                      #   支付
│   │   ├── system/                   #   系统管理
│   │   └── wms/                      #   WMS
│   ├── assets/                       # 静态资源
│   │   ├── ai/                       #   AI 模块图片
│   │   ├── svgs/                     #   SVG 图标
│   │   └── ...                       #   其他资源
│   ├── components/                   # 共享组件 (52 个, 自动注册)
│   │   ├── AppLinkInput/
│   │   ├── Backtop/
│   │   ├── bpmnProcessDesigner/
│   │   ├── Card/
│   │   ├── ColorInput/
│   │   ├── ConfigGlobal/
│   │   ├── ContentDetailWrap/
│   │   ├── ContentWrap/              #   内容包裹容器
│   │   ├── CountTo/
│   │   ├── Crontab/
│   │   ├── Cropper/
│   │   ├── DeptSelectForm/
│   │   ├── Descriptions/
│   │   ├── Dialog/
│   │   ├── DictTag/                  #   字典标签渲染
│   │   ├── DiyEditor/
│   │   ├── DocAlert/                 #   文档提示链接
│   │   ├── Draggable/
│   │   ├── Echart/
│   │   ├── Editor/                   #   wangEditor 富文本
│   │   ├── Error/
│   │   ├── Form/                     #   动态表单 (TSX)
│   │   ├── FormCreate/
│   │   ├── Highlight/
│   │   ├── Icon/                     #   图标组件 (全局注册)
│   │   ├── IFrame/
│   │   ├── ImageViewer/
│   │   ├── Infotip/
│   │   ├── InputPassword/
│   │   ├── InputWithColor/
│   │   ├── JsonEditor/
│   │   ├── MagicCubeEditor/
│   │   ├── Map/
│   │   ├── MarkdownView/
│   │   ├── OperateLogV2/
│   │   ├── Pagination/               #   分页组件
│   │   ├── Qrcode/
│   │   ├── RouterSearch/
│   │   ├── Search/
│   │   ├── ShortcutDateRangePicker/
│   │   ├── SimpleProcessDesignerV2/
│   │   ├── Sticky/
│   │   ├── SummaryCard/
│   │   ├── Table/                    #   动态表格 (TSX)
│   │   ├── Tinyflow/                 #   轻量工作流编辑器
│   │   ├── Tooltip/
│   │   ├── UploadFile/
│   │   ├── UserSelectForm/
│   │   ├── Verifition/               #   验证码
│   │   ├── VerticalButtonGroup/
│   │   └── XButton/
│   ├── config/                       # 配置
│   │   └── axios/                    #   Axios 配置
│   │       ├── config.ts             #     基础配置 (base_url, timeout)
│   │       ├── errorCode.ts          #     错误码映射
│   │       ├── index.ts              #     HTTP 方法封装 (get/post/put/delete/download/upload)
│   │       └── service.ts            #     Axios 实例 + 拦截器
│   ├── directives/                   # 自定义指令
│   │   ├── permission.ts             #   v-hasPermi / v-hasRole
│   │   └── focus.ts
│   ├── hooks/                        # 组合式函数 (Composables)
│   │   ├── event/
│   │   │   └── useScrollTo.ts
│   │   └── web/                      #   常用 Hooks
│   │       ├── useCache.ts           #     缓存 (wsCache)
│   │       ├── useConfigGlobal.ts
│   │       ├── useCrudSchemas.ts     #     CRUD 声明式配置
│   │       ├── useDesign.ts          #     BEM 样式前缀
│   │       ├── useEmitt.ts
│   │       ├── useForm.ts            #     表单注册模式
│   │       ├── useGuide.ts
│   │       ├── useI18n.ts            #     国际化
│   │       ├── useIcon.ts
│   │       ├── useLocale.ts
│   │       ├── useMessage.ts         #     消息弹窗封装
│   │       ├── useNetwork.ts
│   │       ├── useNow.ts
│   │       ├── useNProgress.ts
│   │       ├── usePageLoading.ts
│   │       ├── useTable.ts           #     表格注册模式
│   │       ├── useTagsView.ts
│   │       ├── useTimeAgo.ts
│   │       ├── useTitle.ts
│   │       ├── useValidator.ts
│   │       └── useWatermark.ts
│   ├── layout/                       # 布局组件
│   │   ├── Layout.vue                #   主布局 (TSX)
│   │   ├── components/
│   │   │   ├── AppView.vue
│   │   │   ├── Breadcrumb/
│   │   │   ├── Collapse/
│   │   │   ├── ContextMenu/
│   │   │   ├── Footer/
│   │   │   ├── LocaleDropdown/
│   │   │   ├── Logo/
│   │   │   ├── Menu/
│   │   │   ├── Message/
│   │   │   ├── Screenfull/
│   │   │   ├── Setting/
│   │   │   ├── SizeDropdown/
│   │   │   ├── TabMenu/
│   │   │   ├── TagsView/
│   │   │   ├── TenantVisit/
│   │   │   ├── ThemeSwitch/
│   │   │   ├── ToolHeader.vue
│   │   │   ├── UserInfo/
│   │   │   └── useRenderLayout.tsx
│   │   └── index.ts
│   ├── locales/                      # 国际化
│   │   ├── zh-CN.ts                  #   中文
│   │   └── en.ts                     #   英文
│   ├── plugins/                      # 插件初始化
│   │   ├── animate.css/
│   │   ├── echarts/
│   │   ├── elementPlus/
│   │   ├── formCreate/
│   │   ├── svgIcon/
│   │   ├── tongji/
│   │   ├── unocss/
│   │   └── vueI18n/
│   ├── router/                       # 路由配置
│   │   ├── index.ts                  #   createWebHistory + setupRouter
│   │   └── modules/
│   │       └── remaining.ts          #   静态路由 (登录/404/Profile + 子路由映射)
│   ├── store/                        # Pinia 状态管理
│   │   ├── index.ts                  #   创建 Pinia (含持久化插件)
│   │   └── modules/
│   │       ├── app.ts                #   布局/主题/侧栏
│   │       ├── dict.ts               #   字典缓存
│   │       ├── locale.ts             #   语言
│   │       ├── lock.ts               #   锁屏
│   │       ├── permission.ts         #   动态路由权限
│   │       ├── tagsView.ts           #   标签页
│   │       ├── user.ts               #   用户/权限
│   │       └── bpm/                  #   工作流状态
│   ├── styles/                       # 全局样式
│   │   ├── FormCreate/
│   │   ├── global.module.scss
│   │   ├── index.scss
│   │   ├── theme.scss
│   │   ├── var.css
│   │   └── variables.scss            #   SCSS 变量 (自动注入)
│   ├── types/                        # 本地类型声明
│   │   ├── components.d.ts
│   │   ├── configGlobal.d.ts
│   │   ├── contextMenu.d.ts
│   │   ├── descriptions.d.ts
│   │   ├── elementPlus.d.ts
│   │   ├── form.d.ts                 #   FormSchema 类型
│   │   ├── icon.d.ts
│   │   ├── infoTip.d.ts
│   │   ├── layout.d.ts
│   │   ├── localeDropdown.d.ts
│   │   ├── qrcode.d.ts
│   │   ├── table.d.ts                #   TableColumn 类型
│   │   └── theme.d.ts
│   ├── utils/                        # 工具函数
│   │   ├── auth.ts                   #   认证 (Token/租户/登录表单)
│   │   ├── color.ts                  #   颜色处理
│   │   ├── constants.ts              #   全局常量枚举
│   │   ├── cron.ts
│   │   ├── dateUtil.ts
│   │   ├── dict.ts                   #   字典工具 + DICT_TYPE 枚举
│   │   ├── domUtils.ts
│   │   ├── download.ts               #   文件下载
│   │   ├── encrypt.ts                #   AES 加密
│   │   ├── file.ts
│   │   ├── filt.ts
│   │   ├── formatter.ts
│   │   ├── formatTime.ts             #   日期格式化
│   │   ├── formCreate.ts
│   │   ├── formRules.ts              #   表单验证规则
│   │   ├── index.ts                  #   通用工具
│   │   ├── is.ts                     #   类型判断
│   │   ├── jsencrypt.ts              #   RSA 加密
│   │   ├── Logger.ts
│   │   ├── permission.ts             #   权限检查函数
│   │   ├── propTypes.ts              #   Vue prop 类型助手
│   │   ├── routerHelper.ts           #   路由生成工具
│   │   ├── tree.ts                   #   树结构工具
│   │   ├── tsxHelper.ts
│   │   └── url.ts
│   ├── views/                        # 页面组件 (按模块分组)
│   │   ├── ai/                       #   AI 大模型
│   │   │   ├── chat/
│   │   │   │   ├── index/            #     聊天对话页 (SSE 流式)
│   │   │   │   └── manager/          #     聊天管理后台
│   │   │   ├── image/
│   │   │   │   ├── index/            #     图片生成页
│   │   │   │   ├── manager/          #     图片管理
│   │   │   │   └── square/           #     图片广场
│   │   │   ├── knowledge/
│   │   │   │   ├── knowledge/        #     知识库管理
│   │   │   │   ├── document/         #     文档管理
│   │   │   │   └── segment/          #     段落管理
│   │   │   ├── mindmap/
│   │   │   │   ├── index/            #     思维导图 (SSE 流式)
│   │   │   │   └── manager/          #     思维导图管理
│   │   │   ├── model/
│   │   │   │   ├── apiKey/           #     API 密钥
│   │   │   │   ├── chatRole/         #     聊天角色
│   │   │   │   ├── model/            #     模型配置
│   │   │   │   └── tool/             #     工具管理
│   │   │   ├── music/
│   │   │   │   ├── index/            #     音乐生成
│   │   │   │   └── manager/          #     音乐管理
│   │   │   ├── utils/
│   │   │   │   ├── constants.ts      #     AI 枚举常量
│   │   │   │   └── utils.ts          #     AI 工具函数
│   │   │   ├── workflow/
│   │   │   │   ├── index.vue         #     工作流列表
│   │   │   │   └── form/             #     工作流编辑 (Tinyflow)
│   │   │   └── write/
│   │   │       ├── index/            #     AI 写作 (SSE 流式)
│   │   │       └── manager/          #     写作管理
│   │   ├── bpm/                      #   工作流
│   │   ├── erp/                      #   ERP
│   │   ├── Error/                    #   错误页
│   │   ├── Home/                     #   首页
│   │   ├── im/                       #   即时通讯
│   │   ├── infra/                    #   基础设施
│   │   ├── iot/                      #   IoT
│   │   ├── Login/                    #   登录
│   │   ├── mall/                     #   商城
│   │   ├── member/                   #   会员
│   │   ├── mes/                      #   MES
│   │   ├── mp/                       #   微信公众号
│   │   ├── pay/                      #   支付
│   │   ├── Profile/                  #   个人中心
│   │   ├── Redirect/
│   │   ├── report/                   #   报表
│   │   ├── system/                   #   系统管理
│   │   └── wms/                      #   WMS
│   ├── App.vue                       # 根组件
│   ├── main.ts                       # 应用入口
│   └── permission.ts                 # 路由守卫
├── types/                            # 全局类型声明
│   ├── components.d.ts               #   自动生成组件类型
│   ├── env.d.ts                      #   Vite env 类型
│   ├── global.d.ts                   #   全局工具类型
│   ├── router.d.ts                   #   路由类型扩展
│   └── ...
├── .env                              # 公共环境变量
├── .env.dev                          # 开发环境
├── .env.local                        # 本地环境
├── .env.prod                         # 生产环境
├── .env.stage                        # 预发布
├── .env.test                         # 测试
├── eslint.config.mjs                 # ESLint 平坦配置
├── index.html                        # 入口 HTML
├── package.json                      # 依赖
├── prettier.config.js                # Prettier 配置
├── tsconfig.json                     # TypeScript 配置
├── uno.config.ts                     # UnoCSS 配置
├── vite.config.ts                    # Vite 配置
├── PROJECT_TREE.md                   # 本文件
├── AGENTS.md                         # AI 开发指南
└── README.md                         # 项目说明
```



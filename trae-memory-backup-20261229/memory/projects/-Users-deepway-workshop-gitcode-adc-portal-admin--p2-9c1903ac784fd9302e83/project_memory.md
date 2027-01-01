## Hard Constraints
- All Vue components must use Composition API with <script setup lang="ts">
- v-model cannot be used directly on props; use :model-value + @update:model-value instead
- SCSS must be imported via side-effect imports in <script setup> to avoid language type conflicts
- Mining task list operation column 'New Dataset' button only shows for rows with status 'SUCCESS'
- **UnoCSS class collision**: project uses UnoCSS (Tailwind-compatible presets). Avoid bare utility words in class names: `outline / border / shadow / m- / p- / flex / grid / w- / h-` etc. will be auto-injected by UnoCSS. Use business-semantic names with `ds-` prefix (e.g., `ds-tag hollow` instead of `ds-tag outline` — the latter caused 3px outline bug). When debugging mysterious computed styles on custom classes, check `getMatchedCSSRules` for hidden UnoCSS injections
- 改样式前必须先 Read 实际文件 + devtools 实测——不要凭印象列 diff
- For MANUAL dataset creation, frontend must check `previewOverview.passCount > 0` before allowing submission to prevent 'no valid clips' error
- New project development must only modify code under src/views/label/collect_tag/ directory
- New project styling must be completely consistent with the '数据集管理->详情页面' style
- Header card filter section must have form fields left-aligned (occupying ~70% width) and reset/query buttons right-aligned
- All generated links in '采集车打标->打标计划' table buttons must use HTTPS protocol
- When navigating to dataset creation from a sub-application with `usageType=SIMULATION`, the '用途' field must default to '仿真' and disable other options
- Cross-application navigation between sub-applications and main application must use Wujie bus event `micro:navigate` to ensure correct domain resolution
- Sub-application navigation to main application must include `returnPath` parameter to enable returning to the original sub-application page after cancellation or completion

## Engineering Conventions
- Business logic must be下沉到 composables (e.g., useDatasetList, useDatasetCreate)
- Pure functions and constants must be separated into independent modules (e.g., formatters.ts, constants.ts)
- Component files must follow a strict naming convention: Dataset[Feature][Type].vue (e.g., DatasetCreateStepSource.vue)
- Props and events must be strictly typed with TypeScript interfaces
- ECharts must be encapsulated into reusable classes and components for extensibility across pages
- Design system constants (colors, radii, shadows) must be defined as SCSS variables for consistent styling
- Tag components must use custom ds-tag class with predefined color classes (blue/orange/purple/green/cyan/magenta/gray/red/hollow) — naming `hollow` instead of `outline` to avoid UnoCSS collision
- Header DOM structure must mirror design's `.detail-header > (.top-row + .detail-meta)` pattern to ensure meta-bar spans full card width
- Font stack for header elements: `-apple-system, system-ui, "PingFang SC", "Microsoft YaHei"` (system fonts first) with adjusted weights (h2: 700, buttons: 500) and darker color (#1a1d23) to match perceived design稿 requirements
- KPI card font stack must include system-ui to use SF Pro on macOS for darker visual effect
- KPI card line-height must be explicitly set to 1.5 (number) to inherit from design稿 body style
- KPI cards must display hint text below the main value, using the .ds-ov-kpi-hint class (11px, 500 weight, tertiary gray)
- .ds-kv-value (value column) must have `flex: 1 1 0%` and `min-width: 0` to ensure full-width layout for content like '计划共享链接'
- Link generation for '采集车打标->打标计划' table buttons uses `buildShareLink(planNo)` function with `import.meta.env.VITE_OPEN_PORTAL_URL` as base domain
- Main application must resolve `returnPath` by checking against registered sub-application base paths to prevent open redirects
- Sub-application navigation to dataset detail must pass `id` parameter matching main application's dataset ID format

## Lessons Learned
- Using koa-connect wrapper caused ctx leaks in middleware; native Koa implementation is required instead
- When design mockup deviates from perceived implementation, always check computed style of all box-related properties (border / outline / box-shadow / outline-offset), not just `border`. UnoCSS injected `outline-style: solid` on `.outline` class made a 1px border appear 3px thick
- Tag color mapping must be cross-verified against the design's actual HTML instance rows (not just inferred from CSS class list). design/dataset_v1.html row 1518-1521 hard-codes the usage→color mapping: GENERAL→blue, ANNOTATION→orange, GT→purple, TRAINING→green
- Header DOM structure must mirror design's `.detail-header > (.top-row + .detail-meta)` pattern. Nesting meta inside heading-content shrinks meta-bar to title-row's content width (only 75% of card width)
- Font stack differences (SF Pro vs PingFang SC) can cause perceived color depth differences even with identical hex values
- line-height 数值继承特性 + design match 时用 devtools 实测每个子元素高度，不要只看 CSS 字面值
- Using local `validClips` state for MANUAL dataset creation validation caused false 'no valid clips' errors; must use `previewOverview.passCount` from backend instead
- Missing `flex: 1` on parent container causes child elements with `width: 100%` to collapse, leading to content like '计划共享链接' being squeezed into a narrow space
- Vue Router reuses component instances when switching between same-component routes with different query parameters (e.g., ?id=1 → ?id=2), requiring explicit watch on route.query.id to reload data
- Relative path navigation from cross-domain sub-applications results in 404 errors; must use Wujie bus for SPA navigation within main application domain
- Table height calculation must account for asynchronous data loading and DOM layout completion. Use `nextTick` and `doLayout()` to ensure scrollbars appear correctly on initial page load
# Final Review Fixes

Apply these fixes to address the final review findings:

### Fix 1: VersionFlow active index (Critical)
File: `src/views/label/workbench/components/VersionFlow.vue`
Change: `:active="steps.filter(s => s.active).length"` → `:active="steps.findIndex(s => s.active)"`

### Fix 2: StatCard undefined values (Important)
File: `src/views/label/workbench/index.vue`
Change 4 StatCard `:value` bindings to use `?? 0` fallback:
- `:value="data?.stats.labelCatalogCount"` → `:value="data?.stats.labelCatalogCount ?? 0"`
- `:value="data?.stats.labeledDataCount"` → `:value="data?.stats.labeledDataCount ?? 0"`
- `:value="data?.stats.labelVersionCount"` → `:value="data?.stats.labelVersionCount ?? 0"`
- `:value="data?.stats.relatedSceneCount"` → `:value="data?.stats.relatedSceneCount ?? 0"`

### Fix 3: Line width > 100 (Important)
File: `src/views/label/workbench/components/RecentTimeline.vue`
Break the long color binding line into a shorter expression or extract to a computed.

File: `src/views/label/workbench/components/StatCard.vue`
Break the long trend icon ternary into multiple lines or extract to a computed.

### Fix 4: Unused request import (Minor)
File: `src/api/label/workbench.ts`
Remove the unused `import request from './request'` line (the real API call is commented out for future use; import will be added back when switching to real backend).

### Fix 5: Redundant trend: undefined (Minor)
File: `src/views/label/workbench/components/StatCard.vue`
Remove `trend: undefined` from withDefaults (it's the implicit default).

## Verification
After all fixes, run:
```bash
git add -A && git commit -m "fix(label): address review findings"
pnpm.CMD ts:check
```

## 1. 版本化标签解码

- [x] 1.1 在 `LeadVehicles` 的 synthetic marker 构建路径中从当前 prediction 消息解析集中式 taxonomy context，并以该 context 解码内嵌 EM obstacle 的 type/sub_type；验证 legacy、v2 和不可识别版本均满足 `lead-vehicle-layer` spec 的 label 语义且不改变选车、几何或时间逻辑。

## 2. 定向回归覆盖与轻量校验

- [x] 2.1 为 `LeadVehicles` 添加最小 prediction/PSC fixture，断言同一 subtype 在 legacy 与 v2 下分别显示正确类别，并断言非法、预发布或未登记版本回退 legacy；验证测试文件覆盖独立 synthetic layer 而非仅通用 converter。
- [ ] 2.2 对受影响 TypeScript 文件运行定向 `tsc --noEmit -p packages/suite-base/tsconfig.json` 或等价轻量编译检查，并运行目标文件的 ESLint 检查；验证无新增类型或 lint 错误。

## 3. 长期文档同步

- [x] 3.1 更新 `docs/features/lead-vehicle-layer/{README,design,impl}.md`，必要时同步 `docs/features/perception-3d-visualization/` 的 taxonomy 覆盖范围和各自 `last_updated`；确认 `docs/INDEX.md` 无需新增条目后，分别运行 `bash scripts/check-feature-docs.sh lead-vehicle-layer` 及适用的 `perception-3d-visualization` 文档检查并验证通过。

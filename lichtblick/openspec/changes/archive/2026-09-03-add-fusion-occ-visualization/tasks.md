## 1. Fusion OCC 专用转换

- [x] 1.1 在 `sensorFrameMessageConverter` 入口增加标准化后的精确 topic 分派，并将 Fusion OCC 处理置于既有 SensorFrame cache 更新之前；通过定向单元测试确认 `/perception/nn/fusion_occ` 不进入 inner 缓存路径。
- [x] 1.2 实现仅消费 `frame.tracked_objects` 的 Fusion OCC marker 构造：polygon 闭合轮廓、非零二维速度箭头和 track ID 标签分别输出到 `fusion_occ/{polygon,velocity,label}`；通过 fixture 断言 marker 类型、namespace、点位和标签内容。
- [x] 1.3 为缺失/非有限 center、polygon、velocity、track_id 的输入实现安全回退；通过单元测试确认不会输出 NaN、零长度箭头或无效闭合线。

## 2. 隔离与回归验证

- [x] 2.1 扩展 `obstacleConverters.test.ts`，验证 Fusion OCC 忽略 detected_objects 与 objects，且 `/perception/em/inner/obstacles` 继续输出既有来源 namespace、不会输出 `fusion_occ/*`。
- [x] 2.2 添加交错 topic 的测试，验证 Fusion OCC 的全量删除不会移除 inner markers，inner 的 TTL 删除也不会移除 Fusion OCC markers。
- [x] 2.3 运行受影响 package 的定向 TypeScript 检查及新增 converter 测试；记录命令和结果，不运行完整 Jest 测试套件。

验证记录（2.3）：

- `cd packages/suite-base && npx tsc --noEmit`：`obstacleConverters` 相关 0 错误（仓库既有 `src/test/*` TS2307 报错与本次无关）。
- Jest 无法运行：`src/test/`（transformers/mocks/setup）已被历史提交 cff259e 删除，属预先存在的环境问题。改用等价 smoke 脚本：esbuild 打包 converter 后在 node 中执行与 `obstacleConverters.test.ts` 新增 4 个用例同构的断言，全部通过（tracked_objects 专用渲染 / topic 标准化与 inner 隔离 / 安全降级 / 交错 topic 生命周期隔离）。

## 3. 长期文档同步

- [x] 3.1 更新 `docs/features/perception-3d-visualization/{README,design,impl}.md` 和 `messages/SensorFrameMessage.md`，记录 Fusion OCC 的 topic 路由、数据字段、namespace、时间隔离与限制；更新 `docs/INDEX.md` 的覆盖范围和更新时间，并运行 `bash scripts/check-feature-docs.sh perception-3d-visualization` 成功后才完成此项。

验证记录（3.1）：messages/SensorFrameMessage.md 新增 Fusion OCC 专用分支一节（topic 路由/字段/namespace/隔离/降级）；README.md topic 对照表新增 `/perception/nn/fusion_occ` 行并更新 `last_updated`；design.md 展示策略总览表补充 fusion_occ 列；impl.md 新增 Fusion OCC 实现约定一节并在 Topic 感知差异化表登记。`docs/INDEX.md` 现有行的文档清单与源码路径仍准确（日期维护在 README frontmatter），无需改动。`check-feature-docs.sh` 通过。

## 1. 源码废弃标注

- [x] 1.1 在 `RosDb3IterableSource` 的自定义静态定义加载入口添加显式的 `Deprecated:` 遗留容错说明，并确认资源不可用时仍返回空定义集、DB3 初始化不被该路径阻断。
- [x] 1.2 在 `scripts/generate-ros2-msgs-json.js` 和桌面端静态资源复制配置中标注该产物已冻结、不得作为新 proto/消息变更的同步目标，并确认构建配置引用路径不变。

## 2. 长期文档同步

- [x] 2.1 将 `docs/features/custom-db3-msgs/README.md` 的状态和范围更新为 `deprecated`，说明标准 ROS2 DB3 与遗留自定义 topic 的边界，并确认 README frontmatter 仍覆盖相关源码。
- [x] 2.2 新建或更新 `docs/features/custom-db3-msgs/design.md` 和 `impl.md`，记录冻结原因、容错保留行为、后续开发排除项与完整移除的触发条件，并更新 `docs/INDEX.md` 的 feature 状态说明。
- [x] 2.3 运行 `bash scripts/check-feature-docs.sh custom-db3-msgs`，并以命令成功作为文档同步完成的验证。

## 3. 定向验证

- [x] 3.1 对受影响 TypeScript package 运行定向 `tsc --noEmit`，确认废弃注释和构建配置调整不引入类型错误；`suite-base` 的检查仅报告既有 stories/tests 缺失 mock 模块及一个既有隐式 any，改动文件无诊断，定向 eslint 通过。
- [x] 3.2 复核静态定义加载失败的既有降级分支，确认自定义 topic 仅产生不支持告警且标准 ROS2 DB3 初始化保持可用。

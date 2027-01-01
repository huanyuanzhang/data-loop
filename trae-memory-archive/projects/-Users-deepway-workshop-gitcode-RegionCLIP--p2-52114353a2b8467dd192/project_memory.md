## Lessons Learned
- 在 arm64 macOS 纯 CPU 环境下编译内置 Detectron2 时会触发模板特化编译错误，必须传入 `-Wno-invalid-specialization` 编译参数才能通过
- Pillow 9.5.0 以上版本移除了 `Image.LINEAR` 常量，RegionCLIP 旧代码依赖该常量，必须降级 Pillow 到 9.5.0 才能正常运行
- RegionCLIP 官方 LVIS 标注 CDN 网络不稳定，无法正常下载，需改用 S3 镜像源获取标注文件
- RegionCLIP 零样本检测模式下，若使用预计算的类别文本嵌入，语言编码器权重不会被加载，属于预期正常行为
- 独立于主项目的 Web 推理演示页必须放在完全独立的兄弟目录中，不能污染原有 RegionCLIP 仓库的 git 状态，且不得引入任何额外第三方依赖
## Hard Constraints
- 推送代码到 GitHub 时，若遇到 GitHub 密钥检测拦截，禁止直接放行上传真实密钥，必须先将提交中的密钥替换为占位符，避免密钥泄露
- 配置文件中替换为占位符后，需要对本地文件设置 git update-index --skip-worktree 保护，防止后续误提交真实密钥

## Lessons Learned
- 空 Git 仓库在没有任何提交时，git branch 命令输出为空，此时处于 unborn branch 状态，首次提交后分支才会正式生成
- Git 直连 GitHub 超时的场景下，可单独为 GitHub 配置代理（http.https://github.com.proxy），该配置仅对 GitHub 生效，不会影响内网仓库的访问
- 嵌套多个独立子 Git 仓库的父目录误执行 git init 后，直接删除外层 .git 不会影响子项目的独立 Git 仓库，子项目分支和历史数据会保持完整
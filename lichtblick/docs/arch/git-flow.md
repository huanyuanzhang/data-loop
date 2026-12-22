# 推送到 gitcode

## 问题

本项目 Git 历史中使用了 Git LFS（大文件存储）。在推送到 gitcode 时，gitcode 的 GitLab pre-receive hook 会检查所有推送提交中引用的 LFS 对象是否存在。由于 LFS 对象在服务端缺失，推送被拒绝。

## 解决方法

使用 `git filter-repo` 重写 Git 历史，将 LFS 指针文件替换为空内容。当前 HEAD 的文件已经是普通 Git 对象（非 LFS），不受影响。重写后历史中不再有 LFS 引用，可以正常推送。

### 操作步骤

```bash
# 1. 创建临时克隆，避免污染本地仓库
git clone --no-checkout <本地仓库路径> /tmp/lichtblick-gitcode
cd /tmp/lichtblick-gitcode
git checkout <分支名>

# 2. 安装 git-filter-repo（如未安装）
brew install git-filter-repo

# 3. 重写指定分支的历史，移除 LFS 指针
git filter-repo --refs <分支名> --force --blob-callback '
if blob.data.startswith(b"version https://git-lfs.github.com/spec/v1\n"):
    blob.data = b""
'

# 4. 添加 gitcode 远程仓库并推送
git remote add gitcode <gitcode-remote-url>
GIT_LFS_SKIP_PUSH=true git push gitcode <分支名> --force
```

### 说明

- `git filter-repo` 会重写历史，所有 commit hash 会改变，只应在临时克隆中操作
- `GIT_LFS_SKIP_PUSH=true` 跳过 LFS 对象上传（gitcode 已关闭 LFS 支持）
- 如果需要推送 develop 等其他分支，在每个分支上重复步骤 3-4
- 当前 HEAD 的文件正常（已经是普通 Git blob），clone 后可正常编译运行
- 历史版本中原来的 LFS 文件（图片、字体等）已被替换为空文件，检出老版本时可能不完整

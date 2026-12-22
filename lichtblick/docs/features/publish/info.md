# Web 与帮助中心发布脚本

> 桌面端安装包（.deb 等）的上传见 [desktop-artifact-upload.md](./desktop-artifact-upload.md)。

线上发布需要同时构建主 Web 应用和 Rspress 帮助中心。最终镜像内的目录对应关系为：

```text
web/.webpack/          → /data/web/   → /
docs-site/doc_build/   → /data/help/  → /help/
```

## Jenkins 编译脚本

`#!/bin/bash` 必须紧跟在 Groovy 三引号后，前面不能留空行，否则 Jenkins 可能使用 `/bin/sh` 执行脚本。

```groovy
sh '''#!/bin/bash
set -e

# Web 构建不下载 Electron
export ELECTRON_SKIP_BINARY_DOWNLOAD=1

export NVM_DIR="$HOME/.nvm"
if [ -s "$NVM_DIR/nvm.sh" ]; then
    . "$NVM_DIR/nvm.sh"
fi

nvm install v22.22
nvm use v22.22

corepack enable

NPM_REGISTRY="http://nexus.deepway-inc.com/repository/npm-group/"
npm config set registry "$NPM_REGISTRY"

# 安装主项目依赖
yarn config set nodeLinker node-modules
yarn install

# docs-site 是独立项目，不属于 Yarn workspace
npm ci --prefix docs-site --registry="$NPM_REGISTRY"

BUILD_ENV="${env:-}"

case "$BUILD_ENV" in
    dev01)
        echo "开始构建开发环境 Web"
        yarn web:build:dev
        ;;
    test02)
        echo "开始构建测试环境 Web"
        yarn web:build:test
        ;;
    online01)
        echo "开始构建生产环境 Web"
        yarn web:build:prod
        ;;
    *)
        echo "未识别环境：${BUILD_ENV:-空}，默认构建开发环境"
        yarn web:build:dev
        ;;
esac

echo "开始构建帮助中心"
yarn docs:build

# 构建结果校验
test -f web/.webpack/index.html
test -f docs-site/doc_build/index.html
test -f docs-site/doc_build/releases/index.html

echo "Web 与帮助中心编译完成"
'''

echo '编译成功'
```

## Dockerfile

Docker 构建上下文必须是仓库根目录，以便同时复制 Web 和帮助中心产物。

```dockerfile
FROM ccr-2y0e3osa-pub.cnc.bj.baidubce.com/deepway-ops/nginx:static-v5

COPY web/.webpack/ /data/web/
COPY docs-site/doc_build/ /data/help/
COPY nginx.conf /etc/nginx/conf.d/default.conf

RUN test -f /data/web/index.html \
    && test -f /data/help/index.html \
    && test -f /data/help/releases/index.html
```

## Docker 构建上下文

`.dockerignore` 不能排除上述两个构建目录。当前若存在 `.webpack/` 排除规则，需要删除它，或者增加明确的反向规则：

```dockerignore
!web/.webpack/
!web/.webpack/**
!docs-site/doc_build/
!docs-site/doc_build/**
```

## 上线检查

镜像启动后检查以下地址：

```bash
curl -I http://服务地址/
curl -I http://服务地址/help/
curl -I http://服务地址/help/releases/
```

主页面、帮助中心和版本列表应返回 `200`；访问 `/help` 时应返回跳转到 `/help/` 的 `301`。

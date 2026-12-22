# Jenkins Pipeline for `submodule` Deployment

当前仓库已经把 `pipeline-platform` 作为 Git submodule 挂载在：

```text
vendor/pipeline-platform
```

其中需要构建的子前端目录是：

```text
vendor/pipeline-platform/frontend
```

## 1. Checkout

`checkout` 需要显式打开 submodule 拉取，并继承主仓库凭据：

```groovy
checkout([
  $class: 'GitSCM',
  branches: [[name: "${version}" != "HEAD" ? "${version}" : "*/${branch}"]],
  userRemoteConfigs: [[
    credentialsId: 'jenkins-gitlab',
    url: "${gitRepo}"
  ]],
  extensions: [[
    $class: 'SubmoduleOption',
    disableSubmodules: false,
    parentCredentials: true,
    recursiveSubmodules: true,
    trackingSubmodules: false,
    timeout: 30
  ]]
])
```

## 2. Build

下面这段脚本保留了你原来的 `nvm`、`corepack` 和环境分支逻辑，只把构建命令切到了当前仓库已经提供的 `build:all:*` 脚本。

```groovy
sh '''
#!/bin/bash
set -e

# 只打 web 时不下载 Electron 二进制
export ELECTRON_SKIP_BINARY_DOWNLOAD=1

export NVM_DIR="$HOME/.nvm"
[ -s "$NVM_DIR/nvm.sh" ] && . "$NVM_DIR/nvm.sh"

nvm install v22.22
nvm use v22.22

corepack enable

npm config set registry http://nexus.deepway-inc.com/repository/npm-group/

git submodule sync --recursive
git submodule update --init --recursive

pnpm install

env="${env:-}"

if [ "${env}" = "dev01" ]; then
    npm run build:all:dev
elif [ "${env}" = "test02" ]; then
    npm run build:all:test
elif [ "${env}" = "online01" ]; then
    npm run build:all:prod
else
    npm run build:all:dev
fi
'''
echo '编译成功'
```

## 3. Full Example

```groovy
stage('Checkout') {
    checkout([
      $class: 'GitSCM',
      branches: [[name: "${version}" != "HEAD" ? "${version}" : "*/${branch}"]],
      userRemoteConfigs: [[
        credentialsId: 'jenkins-gitlab',
        url: "${gitRepo}"
      ]],
      extensions: [[
        $class: 'SubmoduleOption',
        disableSubmodules: false,
        parentCredentials: true,
        recursiveSubmodules: true,
        trackingSubmodules: false,
        timeout: 30
      ]]
    ])
}

stage('Build') {
    sh '''
    #!/bin/bash
    set -e

    export ELECTRON_SKIP_BINARY_DOWNLOAD=1

    export NVM_DIR="$HOME/.nvm"
    [ -s "$NVM_DIR/nvm.sh" ] && . "$NVM_DIR/nvm.sh"

    nvm install v22.22
    nvm use v22.22

    corepack enable
    npm config set registry http://nexus.deepway-inc.com/repository/npm-group/

    git submodule sync --recursive
    git submodule update --init --recursive

    pnpm install

    env="${env:-}"

    if [ "${env}" = "dev01" ]; then
        npm run build:all:dev
    elif [ "${env}" = "test02" ]; then
        npm run build:all:test
    elif [ "${env}" = "online01" ]; then
        npm run build:all:prod
    else
        npm run build:all:dev
    fi
    '''

    echo '编译成功'
}
```

## 4. Artifacts

执行成功后产物目录分别是：

```text
主应用: dist/
子应用: vendor/pipeline-platform/frontend/dist/
```

如果需要部署到 nginx：

```text
/data/web/                     <- 主应用 dist
/data/web/pipeline/            <- 子应用 dist
```

对应 nginx 配置已经在：

```text
nginx.conf
```

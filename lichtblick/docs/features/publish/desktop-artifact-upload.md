# 桌面端制品上传脚本

`scripts/upload-artifact.sh` 用于在本地 electron 打包完成后，一步完成「把安装包打成 `.tar.gz`」和「用 `do-cli` 上传到制品库」。它会自动识别文件名中的版本、系统和架构信息并补齐上传参数，无需手动传版本号。

## 它做了什么

1. 确定安装包：使用传入的路径，或不传路径时在 `dist/` 中按修改时间选取最新的安装包（`.deb/.rpm/.AppImage/.exe/.dmg/.pkg`）。
2. 解析文件名 `<name>-<version>-<os>-<arch>.<ext>`（如 `dviz-1.25.5-linux-amd64.deb`），得到版本、系统、架构；架构自动映射 `amd64/x64 → x86_64`、`arm64 → aarch64`。
3. 打包：在安装包所在目录执行 `tar -zcvf ./<包>.tar.gz ./<包>`（如果传入的已经是 `.tar.gz` 则跳过打包）。
4. 去重：按应用名、成熟度、版本、系统、架构和构建类型查询本地制品；如果已有同版本制品，先删除再上传。
5. 上传：执行 `do-cli artifact upload <包>.tar.gz --app-name foxglove-studio --version <版本> --maturity prod --artifact-type full --arch <架构>`，失败时提示可用 `--resume` 续传。

## 基本用法

```sh
# 自动选取 dist/ 下最新的安装包并上传
./scripts/upload-artifact.sh

# 指定安装包路径
./scripts/upload-artifact.sh ./dist/dviz-1.25.5-linux-amd64.deb

# 覆盖应用名、仓库环境，或透传 do-cli 参数
./scripts/upload-artifact.sh ./dist/dviz-1.25.5-linux-amd64.deb --app-name myapp --maturity dev --resume

# 只查看将要执行的命令，不真正打包/上传
./scripts/upload-artifact.sh --dry-run

# 上传成功后删除生成的 .tar.gz
./scripts/upload-artifact.sh --clean
```

## 常用选项

| 选项                  | 说明                              | 默认值                    |
| --------------------- | --------------------------------- | ------------------------- |
| `--app-name <name>`   | 上传的应用名                      | `foxglove-studio`         |
| `--maturity <level>`  | 制品仓库 `dev/test/stable/prod`   | `prod`                    |
| `--artifact-type <t>` | 制品种类                          | `full`                    |
| `--os <os>`           | 查询重复制品时的系统过滤条件      | 从文件名识别              |
| `--build-type <type>` | 查询重复制品时的构建类型          | `release`                 |
| `--arch <arch>`       | 覆盖自动解析的架构                | 自动解析                  |
| `--version <ver>`     | 覆盖自动解析的版本                | 自动解析                  |
| `--dist-dir <dir>`    | 自动查找安装包的目录              | `<项目>/dist`             |
| `--keep` / `--clean`  | 上传后保留 / 删除生成的 `.tar.gz` | 保留                      |
| `--dry-run`           | 只打印命令，不执行                | 关闭                      |
| `-c, --config <file>` | 指定 `do-cli` 配置文件            | `/etc/do-cli/config.yaml` |
| `-h, --help`          | 显示帮助                          | -                         |

其余未知参数会原样透传给 `do-cli artifact upload`（如 `--resume`、`--description`、`--tag`）。

也可用环境变量提供默认值：`DO_CLI_APP_NAME`、`DO_CLI_MATURITY`、`DO_CLI_ARTIFACT_TYPE`、`DO_CLI_OS`、`DO_CLI_BUILD_TYPE`、`DO_CLI_ARCH`、`DO_CLI_DIST_DIR`、`DO_CLI_BIN`、`DO_CLI_CONFIG`。

## 注意事项

- 制品库配置 `authed_api: true` 时需要先执行 `do-cli login`，脚本不会自动登录。
- 仓库环境请用 `--maturity` 指定；`--artifact-type` 是制品种类而非环境，桌面安装包默认使用 `full`，不要把 `prod` 传给 `--artifact-type`。
- 删除动作按完整归档文件名删除同成熟度下的重复制品，不会主动清理同版本的其他架构变体。
- 上传大文件被中断时，重新执行并加上 `--resume` 可断点续传。

---
title: 下载安装与首次启动
order: 1
---

# 下载安装与首次启动

DVIZ 提供 Web 版和桌面版两种使用方式。第一次使用时，先根据你的场景选择入口：

| 使用场景 | 推荐入口 | 说明 |
| --- | --- | --- |
| 临时查看数据、不想安装软件 | [打开 Web 版 ](https://traffic-viewer.deepway-inc.com) | 在浏览器中直接使用，无需安装客户端,ubuntu 上存在h265不能查看的问题 |
| 经常查看本地录包、需要桌面端能力 | [下载桌面客户端](https://do.deepway-inc.com/app-manage/product-manage?appId=259&unitCode=unit57d818d72c6d43228a28a46ba8618245&devMode=10) | 在最新版本的 **Assets** 中选择与你的操作系统和 CPU 架构匹配的安装包。 |

如果你使用的是公司或团队部署的 Web 地址，请优先打开管理员提供的地址；上面的链接是公开版入口。桌面安装包也可能由组织内部制品库分发，此时以内部发布页为准。

## 使用 Web 版

1. 打开 [Web 版 Lichtblick](https://traffic-viewer.deepway-inc.com)。
2. 推荐使用最新版 Chrome 或其他 Chromium 浏览器；运行环境要求见[浏览器支持](../browser-support)。
3. 进入应用后，使用“打开连接…”接入实时数据，或使用“打开文件…”选择本地录包。具体界面区域见[界面总览导览](./tour)。

Web 版适合快速查看和团队统一部署。浏览器页面关闭或清理站点数据后，未导出的本地布局可能丢失；重要布局请导出文件或登录后同步。

## 下载桌面客户端

打开 [ Releases](https://do.deepway-inc.com/app-manage/product-manage?appId=259&unitCode=unit57d818d72c6d43228a28a46ba8618245&devMode=10)，进入制品管理，然后下载最新版本的文件，解压后运行

```sh
sudo apt install ./dviz-对应版本的.deb
```
安装，目前只支持ubuntu.

![alt text](./release.png)


## 首次启动后做什么

1. 启动 **Dviz**，需要中文时打开设置，将语言切换为 **简体中文**。
2. 使用“打开连接…”连接在线数据源，或通过“打开文件…”加载本地录包。
3. 选择或调整布局；默认布局和面板的使用方式见[布局管理](../layouts/)。
4. 如需查看帮助，在应用菜单中打开 **帮助 → 文档**；桌面端会在应用内打开帮助中心，Web 端会打开同域的 `/help/` 文档页面。

## 看不到页面或无法启动时

- Web 版打不开：确认使用的是完整 Web 地址，并优先换用 Chrome/Chromium；浏览器要求见[浏览器支持](../browser-support)。
- Linux 启动失败：优先改用 `.deb`；如果使用 `.tar.gz`，根据终端提示补齐系统依赖。
- 安装后找不到客户端：Windows 查看开始菜单，macOS 查看“应用程序”，Linux 查看应用菜单或直接从安装目录运行。

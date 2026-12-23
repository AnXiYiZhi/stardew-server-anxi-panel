---
title: 用一键脚本部署 AnxiPanel
kind: 开服入门
description: 在 Linux 服务器或 NAS 上启动面板，打开管理页并创建第一个管理员。
example: 在脚本菜单输入 0
keywords: 一键安装 部署 Docker Compose Linux NAS 飞牛 Windows run.sh 8090 初始化
cover: 1
---

# 用一键脚本部署 AnxiPanel

{{ $frontmatter.description }}

## 打开服务器终端

选一台能在朋友联机时保持开机的设备。三四个人一起玩，可以从 2 核、4 GB 内存和 40 GB 磁盘起步。打算装大量 Mod 时，先对照[系统要求](../../deploy/requirements.md)估算用量。

- **Linux 或 NAS** 用户通过 SSH 登录要开服的那台机器。NAS 需要先在系统设置里启用 SSH。
- **Windows** 用户先按 [Docker Desktop 配置指南](../../deploy/windows.md)启用 WSL2 集成，再打开 WSL2 的 Linux 终端。

## 运行安装脚本

下面两条命令都安装 v0.8.7，任选一条复制到终端执行。

**GitHub 官方发布（首选）**

```bash
curl -fsSL -o run.sh https://github.com/anxiyizhi/stardew-server-anxi-panel/releases/download/v0.8.7/run.sh && chmod +x run.sh && PANEL_VERSION=0.8.7 bash run.sh
```

**国内加速（AnxiPanel 官网）**　GitHub 下载慢时，改用下面这条命令。

```bash
curl -fsSL -o run.sh https://anxipanel.cc.cd/run.sh && chmod +x run.sh && PANEL_VERSION=0.8.7 bash run.sh
```

看到菜单后，输入 `0` 并回车，选择「下载/检查环境并启动面板」。如果 Linux 提示缺少 Docker，确认允许安装后输入 `y`。等脚本拉取镜像，直到终端显示访问地址。要自定义端口，请看[一键脚本部署](../../deploy/quick-start.md#安装)。

## 创建第一个管理员

从可信内网打开面板。假设服务器的内网 IP 是 `192.168.1.50`，使用默认端口时就访问 `http://192.168.1.50:8090`。在本机用 WSL2 部署时，打开 `http://localhost:8090`。

首次打开会进入初始化页。填写管理员用户名，设置并确认独立的强密码。提交后会自动登录，看到游戏库里的「星露谷物语」就可以[安装游戏](./install.md)了。

如果浏览器连不上，在下载脚本的目录执行 `bash run.sh`。用菜单 `11` 查面板状态，`13` 查访问地址。面板已经运行时，可以按[浏览器打不开面板怎么办](../fix/access.md)逐项检查。

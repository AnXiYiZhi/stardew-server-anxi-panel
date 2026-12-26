---
title: 用一键脚本部署 AnxiPanel
cardTitle: 一键部署 AnxiPanel
answer: 在 Linux 或 WSL2 终端运行官方安装脚本，菜单输入 0。用浏览器打开服务器内网地址的 8090 端口，创建首个管理员。
kind: 开服入门
description: 在 Linux 服务器或 NAS 上启动面板，打开管理页并创建第一个管理员。
example: 在脚本菜单输入 0
keywords: 一键安装 部署 Docker Compose Linux NAS 飞牛 Windows run.sh 8090 初始化
cover: 1
---

<script setup>
import GuideShot from '../../.vitepress/theme/blog/GuideShot.vue'
import menu from '../../guide/run-sh-menu-swap.png'
import ready from '../../guide/run-sh-install-done.png'
</script>

# 用一键脚本部署 AnxiPanel

{{ $frontmatter.description }}

## 打开服务器终端

选一台能在朋友联机时保持开机的设备。三四个人一起玩，可以从 2 核、4 GB 内存和 40 GB 磁盘起步。打算装大量 Mod 时，先对照[系统要求](../../deploy/requirements.md)估算用量。

- **Linux 或 NAS** 用户通过 SSH 登录要开服的那台机器。NAS 需要先在系统设置里启用 SSH。
- **Windows** 用户先按 [Docker Desktop 配置指南](../../deploy/windows.md)启用 WSL2 集成，再打开 WSL2 的 Linux 终端。

## 运行安装脚本

下面两条命令都安装 v0.8.8，任选一条复制到终端执行。

**GitHub 官方发布（首选）**

```bash
curl -fsSL -o run.sh https://github.com/anxiyizhi/stardew-server-anxi-panel/releases/download/v0.8.8/run.sh && chmod +x run.sh && PANEL_VERSION=0.8.8 bash run.sh
```

**国内加速（AnxiPanel 官网）**　GitHub 下载慢时，改用下面这条命令。

```bash
curl -fsSL -o run.sh https://anxipanel.cc.cd/run.sh && chmod +x run.sh && PANEL_VERSION=0.8.8 bash run.sh
```

看到菜单后，输入 `0` 并回车，选择「下载/检查环境并启动面板」。如果 Linux 提示缺少 Docker，确认允许安装后输入 `y`。等脚本拉取镜像，直到终端显示访问地址。要自定义端口，请看[一键脚本部署](../../deploy/quick-start.md#安装)。

<GuideShot :src="menu" :width="1129" :height="799"
  alt="脚本菜单中 0 启动面板，9 设置虚拟内存"
  caption="选 0 启动面板。内存较小的机器可以先按图中示例选 9 设置虚拟内存。"
  :focus-at="[0.13, 0.10]" :alternate-focus="{ at: [0.14, 0.48], label: '看虚拟内存', backLabel: '看启动选项' }" />

## 创建第一个管理员

从可信内网打开面板。假设服务器的内网 IP 是 `192.168.1.50`，使用默认端口时就访问 `http://192.168.1.50:8090`。在本机用 WSL2 部署时，打开 `http://localhost:8090`。

<GuideShot :src="ready" :width="1129" :height="799"
  alt="终端显示容器 Running、面板访问地址和端口提醒"
  caption="在 Running 下方找访问地址。图中的地址仅作示例，请核对自己服务器的 IP。"
  :focus-at="[0.16, 0.65]" />

首次打开会进入初始化页。填写管理员用户名，设置并确认独立的强密码。提交后会自动登录，看到游戏库里的「星露谷物语」就可以[安装游戏](./install.md)了。

如果浏览器连不上，在下载脚本的目录执行 `bash run.sh`。用菜单 `11` 查面板状态，`13` 查访问地址。面板已经运行时，可以按[浏览器打不开面板怎么办](../fix/access.md)逐项检查。

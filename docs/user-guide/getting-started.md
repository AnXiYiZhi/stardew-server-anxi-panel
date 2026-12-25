# 新手使用指南

本文写给只想把面板部署到自己服务器/NAS 上使用的普通用户，不需要看源码。如果你想参与开发，请看 [项目总纲](../01-project-overview.md)。

## 一、部署前确认

- 一台 Linux 服务器（云服务器）、支持 Docker 的 NAS（飞牛、群晖、绿联、威联通等），或安装了 WSL2 与 Docker Desktop 的 x86_64 Windows 10/11 电脑。
- Linux/NAS 已安装 Docker Engine 24+ 和 Docker Compose V2（或使用 NAS 自带的 Docker/Container Manager 应用）；Windows 已让 Docker Desktop 使用 WSL2 backend、Linux containers，并启用对应发行版的 WSL Integration。
- 最低 2 核 2 GB 内存、20 GB 可用磁盘；推荐 2 核 4 GB 以上。详细配置建议见 [README 系统要求](../../README.md#系统要求)。
- 云服务器需要能开放公网端口；NAS 家用场景至少要能在局域网访问。

## 二、一键部署（Linux 云服务器 / NAS 推荐）

**GitHub 官方发布（首选）**

```bash
curl -fsSL -o run.sh https://github.com/anxiyizhi/stardew-server-anxi-panel/releases/download/v0.8.8/run.sh && chmod +x run.sh && PANEL_VERSION=0.8.8 bash run.sh
```

**国内加速（AnxiPanel 官网）**　GitHub 下载慢时，改用下面这条命令。

```bash
curl -fsSL -o run.sh https://anxipanel.cc.cd/run.sh && chmod +x run.sh && PANEL_VERSION=0.8.8 bash run.sh
```

运行后会出现菜单，按提示一步步选择即可：安装 Docker/Compose（如缺失）、选择镜像源、启动面板。脚本会自动生成 `~/.anxi-panel/.env`、`docker-compose.yml` 和数据目录 `~/.anxi-panel/data`。

安装完成后访问：

```text
http://服务器公网IP:8090
```

### Windows + Docker Desktop

Windows 用户先按[官网的 Windows + Docker Desktop 独立部署说明](https://anxiyizhi.github.io/stardew-server-anxi-panel/deploy/windows)完成 WSL2、Linux containers、WSL Integration、安装目录和防火墙设置。确认 `docker version`、`docker compose version` 可用后，在 WSL2 Linux 终端运行上面同一条部署命令，完成后访问 `http://localhost:8090`。

Windows 支持的是 WSL2 + Docker Desktop 中的 Linux 容器，不是原生 `.exe` 或 Windows Service。建议把 `~/.anxi-panel` 留在 WSL2 Linux 文件系统中并保持 Docker Desktop 运行；长期 24 小时服务仍优先推荐 Linux/NAS。

## 三、NAS 部署选择

NAS 用户也优先推荐在系统设置中开启 SSH，并运行上面同一条一键部署命令。脚本会自动生成和检查配置，后续更新与维护也更省心。

只有已经非常熟悉 NAS 的 Docker / Container Manager / 项目 / 应用栈界面，能够自行正确处理宿主机路径、Docker Socket、端口、挂载和环境变量时，才建议使用[官网的 NAS 图形化部署（进阶）](https://anxiyizhi.github.io/stardew-server-anxi-panel/deploy/nas)。

## 四、首次进入面板

1. 打开浏览器访问面板地址，首次会进入管理员初始化页，设置用户名和**强密码**。
2. 登录后在游戏库点击「星露谷物语」，填写 Steam 账号、Steam 密码和 VNC 密码，点击「开始安装」。
3. 面板拉取镜像并用 SteamCMD 下载游戏。如果 Steam 需要二次验证，按提示在手机 App 批准或输入验证码。
4. 安装完成后，点「世界列表」进入默认世界 `Stardew Valley`。只有需要第二个独立服务器时才点「新建世界」。
5. 在「存档」页为当前世界准备农场存档。
   - **创建并启动**。填写名字、农场名字，选择地图等设置，点击「确认并创建存档」。
   - **上传并启动**。选择本地 Stardew 存档 ZIP，核对游戏时间、地图和玩家等信息后确认导入。
6. 服务器启动后，在「总览」复制「局域网直连」地址，发给能访问该地址的朋友。已授权的世界也可以分享 Steam 邀请码。

新世界默认隐藏 Steam 邀请码。v0.8.8 起，管理员在目标世界的电脑端「设置」或手机端「更多」打开[世界设置](../../website/docs/handbook/settings.md#邀请码入口)里的「在首页显示 Steam 邀请码」，停服后回到「总览」点「启用」。完成授权后启动服务器，等生成邀请码再分享。

## 五、开放端口提醒

云服务器安全组 / 路由器端口转发必须放行：

```text
TCP 8090      面板访问
UDP 24642     Stardew 游戏端口
UDP 27015     查询端口
```

按需放行 `TCP 5800`（VNC/noVNC，浏览器看游戏画面）。**不要**把 `TCP 8080`（Junimo 内部 API）开放到公网。完整安全组说明见 [README 云服务器安全组](../../README.md#云服务器安全组)。

## 六、下一步

- 部署或使用中遇到问题：看 [故障排查](troubleshooting.md)。
- 想了解更新、备份、Mod 管理等日常操作：看 [日常维护](maintenance.md)。

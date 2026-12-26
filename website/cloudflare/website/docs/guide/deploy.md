# 部署安装

有了服务器之后（参见[服务器选择](/guide/choose-server)），在服务器终端里跑一键脚本即可完成部署。

Windows 10/11 用户请先按 [Windows + Docker Desktop](/deploy/windows) 完成 WSL2 与 Linux containers 设置，再在 WSL2 的 Linux 终端运行本页脚本。

## 一键部署（Linux 云服务器 / NAS 推荐）

**GitHub 官方发布（首选）**

```bash
curl -fsSL -o run.sh https://github.com/anxiyizhi/stardew-server-anxi-panel/releases/download/v0.8.8/run.sh && chmod +x run.sh && PANEL_VERSION=0.8.8 bash run.sh
```

**国内加速（AnxiPanel 官网）**　GitHub 下载慢时，改用下面这条命令。

```bash
curl -fsSL -o run.sh https://anxipanel.cc.cd/run.sh && chmod +x run.sh && PANEL_VERSION=0.8.8 bash run.sh
```

运行后会出现菜单：

```text
[0] 下载/检查环境并启动面板（推荐）
[1] 安装/修复 Docker 与 Compose
[2] 启动/恢复面板
[3] 停止面板
[4] 重启面板
[5] 更新面板镜像并重建容器
[6] 强制更新面板镜像
[7] 切换镜像源/加速节点
[8] 更新 run.sh 启动脚本
[9] 设置虚拟内存
[10] 设置开机自启
[11] 查看面板状态
[12] 查看面板日志
[13] 显示访问地址
[14] 退出
```

当前正式版为 `v0.8.8`，上方新装命令使用 v0.8.8 脚本和镜像，游戏默认采用 Junimo `.140` 与正式 Auth `1.5.0-preview.140-anxi.1`。已有服务器需要脚本更新时先用菜单 `8` 更新脚本。`v0.7.2` 及更早版本先完成 `v0.7.3` 准备，再在 Web 更新中心更新面板至 `v0.8.8`。页面刷新后，在新版本更新中心阅读提示、检查范围并确认需要迁移的游戏组。三仓 Docker `latest` 指向 v0.8.8，GitHub latest Release 保持 v0.7.3。具体步骤见 [更新面板与游戏实例](/maintain/update)。

建议先输入 `9` 回车，给内存较小的服务器开一个 2-4 GB 的 swap 虚拟内存，避免安装或运行过程中因为内存不够被系统杀掉进程：

![run.sh 菜单，选项 9 设置虚拟内存，输入大小后回车继续](./run-sh-menu-swap.png)

设置完成按回车键回到菜单，再输入 `0` 回车，开始下载/检查环境并启动面板：

- 如果服务器还没装 Docker，会提示"安装/修复 Docker"，输入 `y` 回车即可，脚本会自动安装 Docker 和 Compose。
- 如果安装过程中提示选择镜像源，直接回车用默认选项 `1`（国内最快）即可。
- 安装完成后会自动启动容器，显示访问地址和端口提醒：

![run.sh 安装完成，显示本机访问/公网访问地址和端口提醒](./run-sh-install-done.png)

## 安全地打开面板

在同一可信局域网内，打开 `http://服务器内网IP:8090`。远程管理云服务器时，建议先连接私有网络或 VPN。打开后立即创建首个管理员并设置强密码。

若管理页面打不开，核对防火墙及云控制台中的安全组。将 `TCP 8090` 的来源限制在管理员使用的可信地址范围内。游戏联机使用的端口单独设置。详见[端口与安全组](/deploy/ports)和[阿里云安全组说明](https://help.aliyun.com/zh/ecs/user-guide/start-using-security-groups)。

更完整的一键脚本用法（更新、强制更新、镜像源切换等）见 [一键脚本部署](/deploy/quick-start)。NAS 用户也优先通过 SSH 使用这套脚本；只有非常熟悉 Docker 图形界面时，才建议改用 [NAS 图形化部署（进阶）](/deploy/nas)。

## 下一步

- 打开面板后要做什么：看 [首次进入面板](/guide/first-login)。
- 部署遇到问题：看 [常见问题](/blog/)。

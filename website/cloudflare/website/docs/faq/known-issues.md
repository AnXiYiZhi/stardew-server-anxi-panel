# 已知问题（上游 JunimoServer）

以下记录来自 [JunimoServer](https://github.com/stardew-valley-dedicated-server/server/issues)。请在「诊断」里核对当前世界的组件版本。仅更新面板时，已有世界可能仍在使用旧组件。

## 高风险数据问题

- [#343](https://github.com/stardew-valley-dedicated-server/server/issues/343) 服务器崩溃后存档可能回退到初始状态，重启时可能自动加载错误存档。
- [#342](https://github.com/stardew-valley-dedicated-server/server/issues/342) Podman 环境中，服务器每次重启可能丢失 farmhand 存档。

## 游戏进度和小屋问题

::: tip [v0.8.0 已解决](/changelog#v0-8-0) · 其他玩家能选走已绑定的角色
从此版开始，AnxiPanel 默认搭配 Junimo `.140`。世界已升级到 `.140` 且开启默认角色归属校验时，已绑定的角色只有归属账号能选。IP 直连创建的角色仍由直连玩家共用。详见[上游问题 #2](https://github.com/stardew-valley-dedicated-server/server/issues/2) 和[修复说明](https://github.com/stardew-valley-dedicated-server/server/pull/506)。
:::

**仍需留意的小屋问题**

v0.4.16 起，面板隐藏了 `FarmhouseStack` 的新设置入口。沿用旧设置的世界仍可能遇到 #347 和 #348。

- [#347](https://github.com/stardew-valley-dedicated-server/server/issues/347) FarmhouseStack 下普通玩家无法正常读取邮箱，可能卡住冒险者工会等进度。
- [#348](https://github.com/stardew-valley-dedicated-server/server/issues/348) FarmhouseStack 离开房屋时可能被传送到地图外。
- [#340](https://github.com/stardew-valley-dedicated-server/server/issues/340) 普通玩家无法打开虚拟主机小屋内的箱子。
- [#29](https://github.com/stardew-valley-dedicated-server/server/issues/29) CabinStack 移动小屋后的默认位置缺少正确占位表现。

## 节日和跨日问题

- [#345](https://github.com/stardew-valley-dedicated-server/server/issues/345) 花舞节可能无法开始或结束，虚拟主机传送卡住。
- [#372](https://github.com/stardew-valley-dedicated-server/server/issues/372) 夏威夷宴会倒计时中使用 `!event`，可能把同一个铱星杨桃投入汤里两次。
- [#46](https://github.com/stardew-valley-dedicated-server/server/issues/46) 第三方 Mod 可能让服务器睡眠/跨日无限等待。

## 建议

- 高风险数据问题（#343、#342）影响存档安全，建议参考 [存档与备份](/maintain/saves-backup) 保持定期备份习惯，降低崩溃或重启导致的存档回退/丢失影响。
- 其余问题多为特定场景触发，遇到对应现象时可先确认是否命中上述已知问题，再决定是否需要反馈或等待上游修复。

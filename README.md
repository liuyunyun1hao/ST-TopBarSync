# ST-TopBarSync

SillyTavern 1.19 前端扩展：让自定义顶栏跟随当前角色卡，并驱动顶栏两步交互。

## 功能

1. **头像/名字跟随角色卡**：切换角色或聊天时，把当前角色名和头像写入顶栏 CSS 变量（`--tb-name` / `--tb-avatar-src`）。
2. **两步顶栏交互**：静息显示装饰顶栏（图一）；点顶栏任意位置 → 只浮出抽屉图标行（`body.tb-icons-on`）；点哪个图标开哪个面板；关闭面板 → 自动收起回到图一。
3. **自愈**：内置 TopBar v2 CSS 并注入；若发现 `power_user.custom_css` 被旧版覆盖，自动修复并保存。

## 安装

把本目录放到 `data/default-user/extensions/ST-TopBarSync/`，或通过酒馆「扩展 → 安装扩展」：
`https://github.com/liuyunyun1hao/ST-TopBarSync.git`

要求 SillyTavern >= 1.19.0。

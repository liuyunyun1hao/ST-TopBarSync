# TopBar Sync

SillyTavern 1.19 的手机端界面扩展：两步顶栏、底部浮动输入栏、自定义消息背景、
角色卡 / 用户设定卡网格、开场动画。

## 安装

1. 酒馆 → 扩展（Extensions）→ 安装扩展（Install extension）
2. 填仓库地址：

```
https://github.com/liuyunyun1hao/ST-TopBarSync
```

3. 刷新页面，扩展列表里会出现 **TopBar Sync**

> 私有仓库需要在酒馆所在机器配置 git 凭据，建议公开仓库。

## 开场动画

开场在第一帧就要画出来，必须在扩展加载之前生效，所以需要手动加一行：

编辑 `SillyTavern/public/css/user.css`，内容换成：

```css
@import url("/scripts/extensions/third-party/ST-TopBarSync/splash.css");
```

不加也可以：其他功能正常，开场保留酒馆默认样式。

## 设置

扩展设置 → **TopBar Sync 设置 · 壁纸**：

- 开场壁纸：链接 / 本地图片 / 恢复默认（上传到 `/backgrounds/tb-splash.jpg`）
- 角色消息背景、用户消息背景：链接 / 本地图片 / 恢复默认

## 其它

- 角色卡名字超过 6 个字会截断加 …
- 用户设定点卡片进入详情，「返回列表」退出
- 顶栏头像随角色切换，替换头像后自动刷新

## 许可

代码 MIT。字体 Great Vibes 为 SIL Open Font License。
`splash.jpg`、`welcome-icon.jpg` 只是纯色占位图，请用自己的图替换。

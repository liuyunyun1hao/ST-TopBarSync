# TopBar Sync

SillyTavern 1.19 的手机端界面扩展：两步顶栏、底部浮动输入栏、自定义消息背景、
角色卡 / 用户设定卡网格、白色最近聊天列表、开场动画。

## 安装

1. 酒馆 → 扩展（Extensions）→ 安装扩展（Install extension）
2. 填：

```
https://github.com/liuyunyun1hao/ST-TopBarSync
```

3. 刷新页面，扩展列表里出现 **TopBar Sync**

> 私有仓库需要在酒馆所在机器配置 git 凭据，建议公开仓库。

## 开场动画

开场需要在扩展加载前就生效，所以手动加一行：

编辑 `SillyTavern/public/css/user.css`，内容换成：

```css
@import url("/scripts/extensions/third-party/ST-TopBarSync/splash.css");
```

不加也可以：其他功能正常，开场保留酒馆默认样式。

## 功能

- 两步顶栏：点头栏浮出图标行，再点收起；头像与名字跟随当前角色
- 底部浮动胶囊输入栏
- 设置面板：开场壁纸、欢迎页图标、角色消息背景、用户消息背景（链接 / 本地图片 / 恢复默认）
- 角色卡 3 列竖版封面，名字超过 6 字截断
- 用户设定 3 列封面，点卡片进设定页，可返回列表
- 最近聊天：白色面板 + 细线列表
- 开场：壁纸清晰 → 模糊成毛玻璃 → 手写体打出 SillyTavern

## 自定义

- 名字字数、预加载数量、轮询间隔：`index.js` 顶部 `CONFIG`
- 列数、封面比例：CSS 变量 `--角色列表列数`、`--角色封面比例`
- 开场壁纸：设置面板上传，或替换扩展目录里的 `splash.jpg`

## 许可

代码 MIT。字体 Great Vibes 为 SIL Open Font License。
`splash.jpg`、`welcome-icon.jpg` 为纯色示例图，可自行替换。

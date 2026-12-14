// TopBar Sync for SillyTavern 1.19 — v3.7.3
// 1) 顶栏：头像 / 名字跟随当前角色；两步交互（点顶栏唤出图标行）。
// 2) 底栏：浮动白色胶囊输入栏。
// 3) 其余界面使用用户提供的自定义主题 CSS。
// 4) 不再改写 power_user.custom_css，避免覆盖酒馆「自定义 CSS」里的内容。
import { getContext } from '../../../st-context.js';

/* ================================================================
   0. 脚本级常量：想调的东西都在这里
   ================================================================ */
const VERSION = '3.7.3';
const SETTINGS_VERSION = 2;

const CONFIG = {
    // 角色卡名字最多显示几个字，超出加 …
    nameMaxChars: 6,
    // 启动时预加载的封面原图数量（数量越多，首次打开越不糊，但更吃内存）
    coverPrefetch: 24,
    personaPrefetch: 30,
    // 兜底轮询
    syncIntervalMs: 2000,
    // 顶栏抽屉状态轮询
    drawerPollMs: 150,
};

/* ---------- 轻量模式：小屏 / 低内存设备自动开启 ---------- */
const TB_LITE = (() => {
    try {
        const smallScreen = window.matchMedia('(max-width: 400px) and (max-height: 740px)').matches;
        const lowMemory = typeof navigator.deviceMemory === 'number' && navigator.deviceMemory <= 4;
        const fewCores = typeof navigator.hardwareConcurrency === 'number' && navigator.hardwareConcurrency <= 4;
        return smallScreen || lowMemory || fewCores;
    } catch {
        return false;
    }
})();

if (TB_LITE) {
    try {
        document.body.classList.add('tb-lite');
        CONFIG.coverPrefetch = Math.min(CONFIG.coverPrefetch, 8);
        CONFIG.personaPrefetch = Math.min(CONFIG.personaPrefetch, 10);
    } catch { /* ignore */ }
}

/* 统一清理：禁用/重载时把注入的样式、定时器收干净 */
const cleanups = [];
function onCleanup(fn) {
    if (typeof fn === 'function') cleanups.push(fn);
}
function runCleanups() {
    while (cleanups.length) {
        try { cleanups.pop()(); } catch (err) { console.warn('[TopBar Sync] cleanup failed', err); }
    }
}

/* ================================================================
   A. 字体（@import 必须排在样式表最前）
   ================================================================ */
const FONTS_CSS = `
@import url("https://fontsapi.zeoseven.com/512/main/result.css");
@import url("https://fontsapi.zeoseven.com/467/main/result.css");
@import url("https://fontsapi.zeoseven.com/53/main/result.css");
@import url("https://fontsapi.zeoseven.com/615/main/result.css");
`;

/* ================================================================
   B. 顶栏 / 底栏（本扩展自带样式，保持不变）
   ================================================================ */
const CHROME_CSS = `
/* ============================================================
   酒馆顶栏 · 仿制 v2（对照 87870.png，修复 ST 1.19 兼容）
   ------------------------------------------------------------
   v1 → v2 变更：
   ① 头像/名字/副标题挂载点从 #logo_block（ST 1.19 无此元素）
     改为接管 #top-bar 装饰层（1.19 里它是真实存在的空 div）
   ② 双层结构：
      #top-settings-holder = 功能层（原生抽屉图标，z 3000）
      #top-bar            = 装饰层（箭头/头像/名字/副标题/电话/
                            视频，z 3001，pointer-events 穿透）
   ③ 静息时连 .drawer 一起断事件：第一次点顶栏只负责"唤出图标"，
     第二次点图标才开抽屉，消灭隐形按钮盲点
   ④ 补 #chat 顶部留白，长顶栏不再吃掉第一行正文

   顶栏三态：
     ① 静息：装饰层可见（返回箭头+头像+名字/副标题+电话+视频）
     ② 点顶栏任意位置：直接打开 AI 设置抽屉，原生抽屉图标行浮现
        （API / 扩展 / 壁纸 / 世界书…）
     ③ 点其他图标切换抽屉；再点当前图标收起抽屉
        → 图标行立即消失、装饰层回归静息
        （不靠 hover 判定，手机点按后不会粘住）

   用法：User Settings → Custom CSS，整段替换掉 v1
   换角色：改下面 --tb-avatar-src / --tb-name 两行即可
   ============================================================ */

:root {
  /* ——— 尺寸 ——— */
  --tb-h: 52px;             /* 顶栏高度 */
  --tb-avatar: 32px;        /* 头像直径 */
  --tb-pad-x: 14px;         /* 左右内边距 */

  /* ——— 颜色（照 87870 取色） ——— */
  --tb-bg: #F7F7F7;         /* 顶栏底色 */
  --tb-line: rgba(0, 0, 0, .06);  /* 底部分隔线 */
  --tb-ink: #1A1A1A;        /* 主文字 / 图标 */
  --tb-sub: #B4B4B4;        /* 副标题 */

  /* ——— 内容（换角色改这里；头像用 ST 缩略图端点，比直链原图更轻） ——— */
  --tb-avatar-src: url("/thumbnail?type=avatar&file=%E5%90%8C%E4%BA%BA%E6%A8%A1%E6%8B%9F%E5%99%A8.png");
  --tb-name: "同人模拟器";
  /* 角色名颜色：想更醒目就改这里，如 #8B4513 深褐 / #2C3E50 墨蓝 / #B03A2E 砖红 */
  --tb-name-color: #000000;
  /* 下面自定义名签（副标题那一行） */
  --tb-sub-text: "在线中";
  --tb-name-size: 17px;
  --tb-sub-size: 11px;
}

/* ============================================================
   ★【内容区】头像 / 角色名 / 自定义名签 —— 全部集中在这里，改完即生效
   ------------------------------------------------------------
   换头像：改上面 :root 的 --tb-avatar-src
   换名字：改 --tb-name；字号 --tb-name-size；颜色 --tb-name-color
   换名签：改 --tb-sub-text；想上下移动改名签规则的 top
   ============================================================ */

/* 头像：独立正圆块 */
#top-bar::before {
  content: "";
  position: absolute;
  left: calc(var(--tb-pad-x) + 22px + 10px);
  top: calc((var(--tb-h) - var(--tb-avatar)) / 2);
  width: var(--tb-avatar);
  height: var(--tb-avatar);
  box-sizing: border-box;
  border-radius: 50% !important;
  background-color: #E9E9E9;
  background-image: var(--tb-avatar-src);
  background-repeat: no-repeat;
  background-position: center center;
  background-size: cover;
  box-shadow: inset 0 0 0 1px rgba(0, 0, 0, .05);
  pointer-events: none;
}

/* 角色名：纯黑粗体（字号/颜色见 :root 变量） */
#top-bar::after {
  content: var(--tb-name);
  position: absolute;
  left: calc(var(--tb-pad-x) + 22px + 10px + var(--tb-avatar) + 10px);
  top: 6px;
  white-space: nowrap;
  font-family: -apple-system, "PingFang SC", "Noto Sans SC", sans-serif;
  font-size: var(--tb-name-size);
  line-height: 1.2;
  font-weight: 700;
  letter-spacing: .2px;
  color: var(--tb-name-color);
  pointer-events: none;
}

/* 自定义名签（副标题）：想上下移动改 top，想换字号改 --tb-sub-size */
#top-settings-holder::before {
  content: var(--tb-sub-text);
  position: absolute;
  left: calc(var(--tb-pad-x) + 22px + 10px + var(--tb-avatar) + 10px);
  top: 31px;
  display: block;
  max-width: calc(100vw - calc(var(--tb-pad-x) * 2 + 22px + 10px + var(--tb-avatar) + 10px) - 92px);
  overflow: hidden;
  white-space: nowrap;
  font-family: -apple-system, "PingFang SC", "Noto Sans SC", sans-serif;
  font-size: var(--tb-sub-size);
  line-height: 1.3;
  font-weight: 400;
  letter-spacing: .2px;
  color: var(--tb-sub);
  pointer-events: none;
  transition: opacity .18s ease !important;
}

/* 名签跟随装饰层淡出：图标浮现/抽屉打开时隐藏，避免残留在图标下面 */
#top-settings-holder:has(.drawer-icon.openIcon)::before,
body:has(.drawer-content.openDrawer) #top-settings-holder::before,
body.tb-icons-on #top-settings-holder::before {
  opacity: 0 !important;
}

/* ---------- 1. 功能层：顶栏壳（fixed 白底 + 抽屉图标） ---------- */
#top-settings-holder {
  position: fixed !important;
  top: 0 !important;
  left: 0 !important;
  right: 0 !important;
  z-index: 3000;
  display: flex !important;
  align-items: center;
  justify-content: space-around !important;
  height: var(--tb-h) !important;
  min-height: var(--tb-h) !important;
  max-height: var(--tb-h) !important;
  padding: 0 2px !important;
  overflow: visible !important;
  background: var(--tb-bg) !important;
  border: 0 !important;
  border-bottom: 1px solid var(--tb-line) !important;
  border-radius: 0 !important;
  box-shadow: none !important;
  backdrop-filter: none !important;
  -webkit-backdrop-filter: none !important;
  box-sizing: border-box;
}

/* 抽屉展开时 ST 可能改 holder 内边距/高度，这里锁住，保证图标 32px 在 52px 内居中 */
body:has(.drawer-content.openDrawer) #top-settings-holder {
  height: var(--tb-h) !important;
  min-height: var(--tb-h) !important;
  max-height: var(--tb-h) !important;
  padding: 0 !important;
}

/* ★ 关键修复：抽屉面板的落点也要跟着顶栏一起下移。
   官方 .drawer-content 的 top 是 var(--topBarBlockSize)=35px（图标 30px+边距 5px），
   而我们把这排图标抬到了 52px —— 不修的话面板从 35px 落下，正好盖住图标行下半截，
   表现就是"点开抽屉时图标被截断、变小、顶到最上面"。 */
#top-settings-holder .drawer-content {
  top: calc(var(--tb-h) + 1px) !important;
  max-height: calc(100dvh - var(--tb-h) - 40px) !important;
}

/* 抽屉槽基础：等宽均分，静息默认不接事件 */
#top-settings-holder .drawer,
#top-settings-holder .drawer-toggle {
  height: 100% !important;
  flex: 1 1 0 !important;   /* 9 个槽等宽均分，图标才不会挤在左边 */
  min-width: 0 !important;
  margin: 0 !important;
  display: flex !important;
  align-items: center !important;
  justify-content: center !important;
  padding: 0 !important;
  pointer-events: none !important;
}

/* 图标所在的槽层要高于下面的透明入口：点图标位置直达对应面板，
   点图标以外的空白/名字区域才落到透明入口 */
#top-settings-holder .drawer {
  position: relative !important;
  z-index: 2 !important;
}

/* ★ 两步交互（v2.2，由扩展 TopBarSync v1.0.1 驱动）：
   静息=图一（装饰层可见）；
   点顶栏任意位置 → 扩展给 body 加 .tb-icons-on → 只浮现图标行，不打开任何面板；
   点哪个图标 → 打开哪个面板（ST 原生行为）；
   再点同一图标关闭抽屉 → 扩展移除 .tb-icons-on → 图标行收起、回到图一。 */
/* 抽屉图标：静息隐身（只管显隐与点击，不碰背景/字形，
   以兼容其他主题给抽屉换的图标）。
   尺寸必须钉死：主题常把字号放大到 30px+，不钉就会撑破 52px 顶栏并被裁切。 */
#top-settings-holder .drawer-icon {
  opacity: 0 !important;
  /* 静息不可见也不可点：点击穿透到顶栏壳，由扩展先唤出图标行 */
  visibility: visible !important;
  pointer-events: none !important;
  transition: opacity .18s ease !important;
  font-size: 16px !important;
  line-height: 1 !important;
  width: 28px !important;
  height: 28px !important;
  min-width: 28px !important;
  min-height: 28px !important;
  max-height: 28px !important;
  flex: 0 0 28px !important;
  display: inline-flex !important;
  align-items: center !important;
  justify-content: center !important;
  padding: 0 !important;
  margin: 0 !important;
  overflow: visible !important;
  background-size: 16px 16px !important;
  box-sizing: border-box !important;
}

/* 字形本体（FontAwesome 走 ::before，部分主题用 i 元素）也要跟着缩小 */
#top-settings-holder .drawer-icon::before,
#top-settings-holder .drawer-icon i {
  font-size: 16px !important;
  line-height: 1 !important;
  display: inline-block !important;
}

/* ---------- 2. 装饰层：接管 #top-bar ---------- */
#top-bar {
  position: fixed !important;
  top: 0 !important;
  left: 0 !important;
  right: 0 !important;
  width: 100% !important;
  margin: 0 !important;
  display: block !important;
  height: var(--tb-h) !important;
  box-sizing: border-box;
  z-index: 3001;
  /* 白底由功能层 #top-settings-holder 承担；装饰层透明，
     这样下层 holder::before 里的名签文字不会被白底盖住 */
  background-color: transparent !important;
  /* 三张装饰图：左返回箭头 / 右视频 / 再右电话 */
  background-image:
    url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%231A1A1A' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpolyline points='15 18 9 12 15 6'/%3E%3C/svg%3E"),
    url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%231A1A1A' stroke-width='1.7' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpolygon points='23 7 16 12 23 17 23 7'/%3E%3Crect x='1' y='5' width='15' height='14' rx='2.5'/%3E%3C/svg%3E"),
    url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%231A1A1A' stroke-width='1.7' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z'/%3E%3C/svg%3E") !important;
  background-repeat: no-repeat !important;
  background-size:
    22px 22px,
    24px 24px,
    24px 24px !important;
  background-position:
    left var(--tb-pad-x) center,
    right var(--tb-pad-x) center,
    right calc(var(--tb-pad-x) + 24px + 12px) center !important;
  border: 0 !important;
  border-bottom: 1px solid var(--tb-line) !important;
  border-radius: 0 !important;
  box-shadow: none !important;
  backdrop-filter: none !important;
  -webkit-backdrop-filter: none !important;
  clip-path: none !important;
  -webkit-mask-image: none !important;
  mask-image: none !important;
  transform: none !important;
  animation: none !important;
  max-width: none !important;
  opacity: 1 !important;
  pointer-events: none !important;   /* 点击穿透到功能层 */
  transition: opacity .18s ease !important;
}

/* 关掉主题画在功能层上的装饰伪元素：::before 留给自定义名签，::after 关闭
   （装饰图全部在 #top-bar 层，避免双箭头/双图标） */
#top-settings-holder::after {
  content: none !important;
  display: none !important;
}

/* ---------- 5. 三态：装饰层淡出 ---------- */
/* 只由「抽屉真的打开」驱动。手机上 :hover 触摸后会粘住、:focus-within
   也会一直挂住不释放，用它们判断会造成关闭抽屉后装饰顶栏不回来。 */
body:has(.drawer-icon.openIcon) #top-bar,
body:has(.drawer-content.openDrawer) #top-bar,
body.tb-icons-on #top-bar {
  opacity: 0 !important;
}

/* ---------- 6. 图标浮现：只由「抽屉真的打开」驱动 ----------
   不用 :hover/:active 判定。手机点按后 :hover 会一直粘住，
   抽屉关掉后图标行还挂在顶栏上，和图一的装饰顶栏叠在一起（图二现象）。 */
#top-settings-holder:has(.drawer-icon.openIcon) .drawer,
#top-settings-holder:has(.drawer-icon.openIcon) .drawer-toggle,
body:has(.drawer-content.openDrawer) #top-settings-holder .drawer,
body:has(.drawer-content.openDrawer) #top-settings-holder .drawer-toggle,
body.tb-icons-on #top-settings-holder .drawer,
body.tb-icons-on #top-settings-holder .drawer-toggle {
  pointer-events: auto !important;
}

#top-settings-holder:has(.drawer-icon.openIcon) .drawer-icon,
body:has(.drawer-content.openDrawer) #top-settings-holder .drawer-icon,
body.tb-icons-on #top-settings-holder .drawer-icon {
  opacity: .9 !important;
  visibility: visible !important;
  pointer-events: auto !important;
}

/* ---------- 7. 主舞台让位：整体下移 + 顶部留白 ---------- */
body:not(.waifuMode) #sheld,
#sheld {
  top: var(--tb-h) !important;
  height: calc(100dvh - var(--tb-h)) !important;
  max-height: calc(100dvh - var(--tb-h)) !important;
}

#chat {
  padding-top: 16px !important;
  scroll-padding-top: 16px !important;
}

/* ============================================================
   ★【输入栏 · 对照 87870 仿制】底部浮动白色胶囊
   —— 左=相机按钮 / 中=发消息… / 右=图片+发送
   —— 想改胶囊离底距离改 padding 最后一项；想改圆角改 border-radius
   ============================================================ */
#form_sheld {
  position: absolute !important;
  top: auto !important;
  left: 0 !important;
  right: 0 !important;
  bottom: 0 !important;
  width: 100% !important;
  height: auto !important;
  z-index: 50 !important;
  padding: 0 10px calc(10px + env(safe-area-inset-bottom, 0px)) !important;
  background: transparent !important;
  background-color: transparent !important;
  border: 0 !important;
  box-shadow: none !important;
  backdrop-filter: none !important;
  -webkit-backdrop-filter: none !important;
  box-sizing: border-box !important;
}

#send_form {
  background: #FFFFFF !important;
  border: 0 !important;
  border-radius: 24px !important;
  box-shadow: 0 2px 10px rgba(0, 0, 0, 0.08) !important;
  height: auto !important;
  min-height: 48px !important;
  max-height: 160px !important;
  padding: 0 6px 0 8px !important;
  display: block !important;
  align-items: center !important;
  flex-wrap: nowrap !important;
  backdrop-filter: none !important;
  -webkit-backdrop-filter: none !important;
  overflow: visible !important;
}

#nonQRFormItems {
  position: relative !important;
  flex: 1 1 auto !important;
  width: 100% !important;
  height: auto !important;
  min-height: 48px !important;
  display: flex !important;
  flex-direction: row !important;
  align-items: center !important;
  gap: 8px !important;
  column-gap: 8px !important;
  padding: 0 !important;
  box-sizing: border-box !important;
}

/* 输入框自定义占位：对齐输入框左侧（微信「发消息…」） */
#nonQRFormItems::before {
  content: "发消息…" !important;
  position: absolute !important;
  top: 50% !important;
  left: 84px !important;
  transform: translateY(-50%) !important;
  color: #B4B4B4 !important;
  font-size: 15px !important;
  line-height: 1 !important;
  pointer-events: none !important;
  z-index: 1 !important;
}

#nonQRFormItems:has(#send_textarea:not(:placeholder-shown))::before {
  display: none !important;
}

/* 左右两组透明化：子按钮直接排进输入行，左相机 / 中输入 / 右图片+发送 */
#leftSendForm,
#rightSendForm {
  display: contents !important;
}

/* 中间：输入框（透明融入胶囊） */
#send_textarea::placeholder {
  color: transparent !important;
  opacity: 0 !important;
}

#send_textarea {
  order: 3 !important;
  flex: 1 1 auto !important;
  width: auto !important;
  min-width: 0 !important;
  height: auto !important;
  min-height: 40px !important;
  max-height: 120px !important;
  margin: 0 !important;
  padding: 9px 8px 9px 10px !important;
  border: 0 !important;
  border-radius: 20px !important;
  background: transparent !important;
  color: #1A1A1A !important;
  font-size: 15px !important;
  line-height: 22px !important;
  box-shadow: none !important;
  outline: none !important;
  resize: none !important;
  overflow-y: auto !important;
  box-sizing: border-box !important;
}

/* 输入框内不显示滚动条，避免文字右侧出现灰色竖条 */
#send_textarea::-webkit-scrollbar {
  width: 0 !important;
  height: 0 !important;
  display: none !important;
}

/* 左侧：相机按钮（灰圆底 + 深灰线条，映射酒馆选项按钮） */
#options_button {
  order: 1 !important;
  flex: 0 0 32px !important;
  width: 32px !important;
  height: 32px !important;
  display: flex !important;
  align-items: center !important;
  justify-content: center !important;
  margin: 0 !important;
  padding: 0 !important;
  border-radius: 50% !important;
  background: #F0F0F0 !important;
  color: transparent !important;
  font-size: 0 !important;
  line-height: 0 !important;
}

#options_button::before {
  content: "" !important;
  display: block !important;
  width: 21px !important;
  height: 21px !important;
  background: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%236B6B6B' stroke-width='1.7' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M4.5 8H7l1.6-2.2h6.8L17 8h2.5A1.5 1.5 0 0 1 21 9.5V18a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18V9.5A1.5 1.5 0 0 1 4.5 8z'/%3E%3Ccircle cx='12' cy='13.2' r='3.4'/%3E%3C/svg%3E") center / contain no-repeat !important;
}

/* 右侧：图片按钮（黑色线条款，映射扩展菜单按钮） */
/* 相机右侧：QuickPersona 小头像（32px，与图标行同尺寸） */
#quickPersona {
  order: 2 !important;
  flex: 0 0 28px !important;
  width: 28px !important;
  height: 28px !important;
  min-width: 28px !important;
  min-height: 28px !important;
  display: flex !important;
  align-items: center !important;
  justify-content: center !important;
  position: relative !important;
  margin: 0 !important;
  padding: 0 !important;
  border-radius: 50% !important;
  overflow: hidden !important;
  background: #F0F0F0 !important;
  cursor: pointer !important;
}

#quickPersona img,
#quickPersonaImg {
  width: 100% !important;
  height: 100% !important;
  display: block !important;
  object-fit: cover !important;
  object-position: center !important;
  border-radius: 50% !important;
  border: 0 !important;
  box-shadow: none !important;
  outline: 0 !important;
}

/* 头像上不叠任何小箭头/文字 */
#quickPersonaCaret {
  display: none !important;
}

/* 点开的角色列表：白卡片圆角，滚动条隐藏 */
#quickPersonaMenu {
  z-index: 30000 !important;
  background: #FFFFFF !important;
  border-radius: 14px !important;
  box-shadow: 0 6px 24px rgba(0, 0, 0, 0.14) !important;
  padding: 8px !important;
}

#quickPersonaMenu ul {
  margin: 0 !important;
  padding: 0 !important;
  gap: 8px !important;
  max-height: 60vh !important;
  overflow-y: auto !important;
  scrollbar-width: none !important;
}

#quickPersonaMenu .list-group-item {
  border: 0 !important;
  background: transparent !important;
  padding: 0 !important;
  width: 44px !important;
  height: 44px !important;
  min-width: 44px !important;
  min-height: 44px !important;
}

#quickPersonaMenu .quickPersonaMenuImg {
  width: 44px !important;
  height: 44px !important;
  border-radius: 50% !important;
  object-fit: cover !important;
  border: 2px solid transparent !important;
  box-shadow: none !important;
}

#quickPersonaMenu .quickPersonaMenuImg.selected {
  border-color: #07C160 !important;
  outline: 0 !important;
}

#extensionsMenuButton {
  order: 4 !important;
  flex: 0 0 32px !important;
  width: 32px !important;
  height: 32px !important;
  display: flex !important;
  align-items: center !important;
  justify-content: center !important;
  color: transparent !important;
  font-size: 0 !important;
  line-height: 0 !important;
  opacity: 1 !important;
  margin: 0 !important;
  padding: 0 !important;
  background: transparent !important;
  cursor: pointer !important;
}

#extensionsMenuButton::before {
  content: "" !important;
  display: block !important;
  width: 25px !important;
  height: 25px !important;
  background: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%231A1A1A' stroke-width='1.7' stroke-linecap='round' stroke-linejoin='round'%3E%3Crect x='3' y='4' width='18' height='16' rx='3.5'/%3E%3Ccircle cx='8.8' cy='9.6' r='1.5'/%3E%3Cpath d='M6.5 17.5l4.3-4.3 3.2 3.2 3-3 3.5 3.5'/%3E%3C/svg%3E") center / contain no-repeat !important;
}

/* 隐藏这排里用不到的按钮：脚本控制、继续/扮演 */
#stscript_continue,
#stscript_pause,
#stscript_stop,
#mes_impersonate,
#mes_continue {
  display: none !important;
}

/* 发送按钮：无底色黑色线条圆圈加号（有字时变绿底白纸飞机） */
#send_but {
  order: 5 !important;
  flex: 0 0 32px !important;
  width: 32px !important;
  height: 32px !important;
  display: flex !important;
  align-items: center !important;
  justify-content: center !important;
  border-radius: 50% !important;
  background: transparent !important;
  color: transparent !important;
  font-size: 0 !important;
  line-height: 0 !important;
  margin: 0 !important;
  padding: 0 !important;
  opacity: 1 !important;
}

#send_but::before {
  content: "" !important;
  display: block !important;
  width: 26px !important;
  height: 26px !important;
  background: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%231A1A1A' stroke-width='1.7' stroke-linecap='round'%3E%3Ccircle cx='12' cy='12' r='9'/%3E%3Cpath d='M12 7.5v9M7.5 12h9'/%3E%3C/svg%3E") center / contain no-repeat !important;
}

/* 发送按钮 = 黑线圆圈加号：不管有没有字都保持同一个图标，不随状态变化 */
#nonQRFormItems:has(#send_textarea:not(:placeholder-shown)) #send_but {
  background: transparent !important;
}

#nonQRFormItems:has(#send_textarea:not(:placeholder-shown)) #send_but::before {
  width: 26px !important;
  height: 26px !important;
  background: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%231A1A1A' stroke-width='1.7' stroke-linecap='round'%3E%3Ccircle cx='12' cy='12' r='9'/%3E%3Cpath d='M12 7.5v9M7.5 12h9'/%3E%3C/svg%3E") center / contain no-repeat !important;
}

/* 停止按钮在请求中才出现，保持原样但排到发送后面 */
#mes_stop {
  order: 6 !important;
}

/* 聊天区底部给浮动输入栏留出空间 */
#chat {
  padding-bottom: calc(80px + env(safe-area-inset-bottom, 0px)) !important;
}
`;

/* ================================================================
   C. 用户主题（消息、排版、弹窗、面板、控件…）
   ================================================================ */
const CONTENT_CSS = `
/* ================================================================
   用户主题 · 字体与变量
   ================================================================ */

body {
    font-family: "NanoOldSong-A";
    font-weight: normal;
}

:root {
    /* --- 用户名字位置 --- */
    --user名字上下: 20%;
    --user名字左右: 65%;

    /* --- 角色名字位置 --- */
    --char名字上下: 20%;
    --char名字左右: 25%;

    /* --- 名字字体 --- */
    --user名字字体: '平方星辰体', sans-serif;
    --char名字字体: '平方星辰体', serif;

    /* --- 楼层位置（角色） --- */
    --char楼层左右: 9.5%;
    --char楼层上下: 10%;

    /* --- 楼层位置（用户） --- */
    --user楼层左右: 90.5%;
    --user楼层上下: 10%;

    /* --- 楼层字体 --- */
    --楼层字体: '平方星辰体', sans-serif;

    /* --- 角色列表：列数与封面比例 --- */
    --角色列表列数: 3;
    --角色封面比例: 3 / 4;

    /* --- 思维链可视高度（超出后框内滚动） --- */
    --思维链高度: 240px;

    /* --- 输入框占位文案（当前输入栏由扩展绘制，此项保留备用） --- */
    --输入框文案: "不可思议的黑影挣扎扭动";
}

/* ================================================================
   全局重置与滚动条
   ================================================================ */
* {
    box-shadow: none !important;
    text-shadow: none !important;
    filter: none !important;
}

#chat {
    backdrop-filter: none !important;
    -webkit-backdrop-filter: none !important;
    scrollbar-width: none !important;
    -ms-overflow-style: none !important;

    /* 只补安全区；输入栏的让位交给 .mes 的 90px 外边距，
       避免底部留白过大把最后一条消息顶到顶栏下面 */
    padding-bottom: env(safe-area-inset-bottom, 0px) !important;
}

#chat::-webkit-scrollbar {
    display: none !important;
    width: 0 !important;
    background: transparent !important;
}

body::-webkit-scrollbar {
    display: none !important;
}

.mes_block {
    transform: none !important;
    order: 2 !important;
}

.mes.selected {
    background-color: rgba(255, 255, 255, 0.1) !important;
}

.last_mes .mesAvatarWrapper {
    padding-bottom: 0 !important;
}

.last_mes .mes_block {
    margin-top: 0 !important;
}

/* 类名权重高于 .mes，最后一条消息的底部留白单独放宽 */
.mes.last_mes {
    margin-bottom: 90px !important;
}


/* ================================================================
   基础排版与特殊修饰（浅棕 / 毛玻璃）
   ================================================================ */
.mes_text, p {
    font-family: 'Georgia', 'Times New Roman', 'Songti SC', serif;
    color: #3d322b;
    line-height: 1.7;
    letter-spacing: 0.3px;
    text-shadow: none;
}

/* 斜体：太妃糖色 + 底部细点线（限定在正文内，避免影响图标字体） */
#chat .mes_text em,
#chat .mes_text i,
.italic-text {
    color: #a87c5e;
    font-weight: 500;
    font-style: italic;
    display: inline-block;
    position: relative;
    padding-bottom: 2px;
    margin: 0 2px;
    border-bottom: 1px dotted #c9a78b;
    background-image: none;
    transition: all 0.2s ease;
}

#chat .mes_text em:hover,
#chat .mes_text i:hover,
.italic-text:hover {
    color: #6b4f3c;
    border-bottom-color: #a87c5e;
    text-shadow: none;
    cursor: inherit;
}

/* 粗体：深咖色 */
strong, b {
    color: #3d2b1f;
    font-weight: 700;
    text-decoration: none;
    background: none;
    padding: 0 1px;
    border-radius: 0;
}

/* 删除线：灰褐色 */
s, strike, del {
    color: #a08e7e;
    text-decoration-color: #bfaa96;
    text-decoration-thickness: 1.5px;
}

/* 引用：奶油底 + 暖色描边 */
q, .quote-text {
    display: inline-block;
    color: #a08e7e !important;
    font-family: 'Georgia', serif;
    background-color: rgba(255, 255, 255, 0.5) !important;
    backdrop-filter: blur(6px);
    -webkit-backdrop-filter: blur(6px);
    border: 0.9px solid rgba(180, 160, 140, 0.4);
    border-radius: 5px;
    padding: 4px 12px;
    margin: 2px 4px;
    background-image: none;
    box-shadow: none;
}

/* 行内代码：米白磨砂玻璃 */
code, .inline-code {
    font-family: 'Courier New', 'Consolas', 'Menlo', monospace;
    color: #3d322b;
    background: rgba(245, 240, 235, 0.75);
    backdrop-filter: blur(6px);
    -webkit-backdrop-filter: blur(6px);
    border: 1px solid rgba(180, 160, 140, 0.4);
    border-radius: 6px;
    display: inline-block;
    padding: 2px 8px;
    margin-left: 4px;
    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.03);
    transition: all 0.2s ease;
}

code:hover, .inline-code:hover {
    background: rgba(235, 225, 215, 0.9);
    color: #2b1e14;
    border-color: rgba(140, 120, 100, 0.6);
    text-shadow: none;
    box-shadow: 0 2px 6px rgba(0, 0, 0, 0.06);
    cursor: text;
}

/* ================================================================
   聊天界面布局与消息气泡
   ================================================================ */
.mes {
    display: flex !important;
    flex-direction: column !important;
    align-items: center !important;
    width: 95% !important;
    padding: 30px 0 !important;
    margin-top: 0 !important;
    margin-left: 9.3px !important;
    border: 0.5px solid rgba(76, 68, 63, 0.7);
    background: rgba(255, 255, 255, 0.8);
    border-radius: 10px;
    backdrop-filter: blur(10px) !important;
    -webkit-backdrop-filter: blur(10px) !important;
    box-shadow: none !important;
    overflow: visible !important;
    margin-bottom: 90px !important;
    z-index: 1;
}

/* 名字 / 楼层用绝对定位，需要 .mes 作为定位父级 */
#chat .mes {
    position: relative !important;
}

.mes:hover {
    z-index: 10 !important;
}

.mes[is_user="true"] .mes_text {
    line-height: 15px;
    padding: 0 5px;
    margin: 0 10px 0 0 !important;
}

.mes[is_user="false"] .mes_text {
    line-height: 15px;
    padding: 0 5px;
    margin: 0 10px 0 0 !important;
}

/* ================================================================
   消息背景装饰（头像上方图片遮罩）
   ================================================================ */
.mes[is_user="true"]::after {
    content: '';
    position: absolute;
    background-image: var(--tb-user-bg, url('https://i.postimg.cc/fbDn147J/Camera-1040g3k831p3qc0gq2s705ol9b0omshdvta49k6o.jpg'));
    background-size: cover;
    background-repeat: no-repeat;
    background-position: center;
    width: 100% !important;
    height: 150px;
    top: 0;
    left: 50%;
    border-radius: 10px 10px 0 0;
    transform: translateX(-50%);
    z-index: -10;
    pointer-events: none;
    -webkit-mask-image: linear-gradient(to bottom, black 70%, transparent 100%);
    mask-image: linear-gradient(to bottom, black 70%, transparent 100%);
}

.mes[is_user="false"]::after {
    content: '';
    position: absolute;
    background-image: var(--tb-char-bg, url('https://i.postimg.cc/LsYLxMd5/Camera-XHS-17572191702911040g00831dqf0u5ugs4g5pe3125jfhg3u071qs8.jpg'));
    background-size: cover;
    background-repeat: no-repeat;
    background-position: center;
    width: 100% !important;
    height: 150px;
    top: 0;
    left: 50%;
    border-radius: 10px 10px 0 0;
    transform: translateX(-50%);
    z-index: -10;
    pointer-events: none;
    -webkit-mask-image: linear-gradient(to bottom, black 70%, transparent 100%);
    mask-image: linear-gradient(to bottom, black 70%, transparent 100%);
}

/* ================================================================
   暗黑圆形头像框
   ================================================================ */
.mes[is_user="true"] .mesAvatarWrapper {
    margin-left: 220px;
}

.mes[is_user="false"] .mesAvatarWrapper {
    margin-right: 220px;
}

.mes .avatar {
    position: relative !important;
    overflow: visible !important;
    width: 50px;
    height: 50px;
    border-radius: 45% !important;
    margin: 8px !important;
    pointer-events: none;
}

.mes .avatar img {
    width: 100%;
    height: 100%;
    border-radius: 45% !important;
    object-fit: cover;
    border: 1px solid rgba(255, 255, 255, 0.5);
    box-shadow:
        2px -2px 2px rgba(255, 255, 255, 0.2),
        -2px 2px 2px rgba(255, 255, 255, 0.2),
        2px 2px 2px rgba(255, 255, 255, 0.2),
        -2px -2px 2px rgba(255, 255, 255, 0.2) !important;
}

.mes[is_user="false"] .avatar::after,
.mes[is_user="true"] .avatar::after {
    content: '';
    position: absolute;
    width: 100%;
    height: 100%;
    top: 0;
    left: 0;
    border-radius: 45%;
    box-shadow:
        inset -2px -2px 2px rgba(0, 0, 0, 0.3),
        inset 2px 2px 2px rgba(255, 255, 255, 0.7) !important;
    pointer-events: none;
    background: transparent;
}

/* ================================================================
   名字样式
   ================================================================ */
.name_text {
    position: absolute !important;
    display: flex !important;
    justify-content: center !important;
    align-items: center !important;
    white-space: nowrap;
    font-size: 15px !important;
    color: rgba(0, 0, 0, 0.5) !important;
    letter-spacing: 0.2px;
    top: 0;
    z-index: 100;
    font-weight: 900 !important;
    text-decoration: underline;
    text-decoration-color: #fff;
    text-decoration-thickness: 1px;
}

.mes[is_user="true"] .name_text {
    margin-top: var(--user名字上下) !important;
    left: var(--user名字左右) !important;
    transform: none !important;
    font-family: var(--user名字字体) !important;
}

.mes[is_user="false"] .name_text {
    margin-top: var(--char名字上下) !important;
    left: var(--char名字左右) !important;
    transform: none !important;
    font-family: var(--char名字字体) !important;
}

/* ================================================================
   楼层数样式（原生数字 + 背景图片装饰）
   ================================================================ */
.mesIDDisplay {
    position: absolute !important;
    overflow: visible;
    top: 0;
    z-index: 100;
    font-size: 14px !important;
    font-weight: 500;
    font-family: var(--楼层字体, '平方星辰体', sans-serif);
    color: rgba(0, 0, 0, 0.5) !important;
    white-space: nowrap;
    background: none !important;
    opacity: 1 !important;
    padding: 8px 12px 4px 12px;
    border-radius: 12px;
    letter-spacing: 0.5px;
}

.mesIDDisplay::after {
    content: "";
    position: absolute;
    top: 0;
    left: 0;
    right: 0;
    bottom: 0;
    background-repeat: no-repeat;
    background-size: 100% 100%;
    background-position: center;
    border-radius: inherit;
    z-index: -1;
    opacity: 1 !important;
    filter: none !important;
}

.mes[is_user="false"] .mesIDDisplay {
    left: var(--char楼层左右, 35%) !important;
    margin-top: var(--char楼层上下, 18%) !important;
    transform: translateX(-50%) !important;
}

.mes[is_user="false"] .mesIDDisplay::after {
    background-image: url('https://i.postimg.cc/c12TDY3w/IMG-20260607-141120.png');
}

.mes[is_user="true"] .mesIDDisplay {
    left: var(--user楼层左右, 65%) !important;
    margin-top: var(--user楼层上下, 18%) !important;
    transform: translateX(-50%) !important;
}

.mes[is_user="true"] .mesIDDisplay::after {
    background-image: url('https://i.postimg.cc/c12TDY3w/IMG-20260607-141120.png');
    transform: scaleX(-1);
}

/* ================================================================
   思维链样式
   ================================================================ */
.mes_reasoning {
    background-color: rgba(204, 231, 250, 0.3) !important;
    padding: 10px;
    border-radius: 10px;
    /* 上下边框：标出这块可以在固定高度内上下滚动 */
    border-top: 1px solid rgba(145, 203, 251, 0.55);
    border-bottom: 1px solid rgba(145, 203, 251, 0.55);

    /* 固定可视高度，超出部分在框内上下滚动 */
    max-height: var(--思维链高度, 240px);
    overflow-y: auto;
    overscroll-behavior: contain;
    -webkit-overflow-scrolling: touch;
    scrollbar-width: thin;
    scrollbar-color: rgba(145, 203, 251, 0.55) transparent;
}

/* 框内滚动条：细蓝条，不占太多宽度 */
.mes_reasoning::-webkit-scrollbar {
    width: 4px;
    height: 4px;
}

.mes_reasoning::-webkit-scrollbar-thumb {
    background: rgba(145, 203, 251, 0.55);
    border-radius: 4px;
}

.mes_reasoning::-webkit-scrollbar-track {
    background: transparent;
}

#chat .mes .mes_reasoning_header {
    background: none !important;
    border: none !important;
    box-shadow: none !important;
    border-radius: 0;
    backdrop-filter: none !important;
    -webkit-backdrop-filter: none !important;
    padding: 0 !important;
    margin-top: -10px !important;
    margin-bottom: 0 !important;
    color: #5f7484 !important;
    font-size: 0.9em !important;
    display: inline-flex !important;
    align-items: center !important;
    transition: none !important;
}

.mes_reasoning_arrow {
    display: none !important;
}

.mes_reasoning_header_title::before {
    content: "₊⁺ ꒰১ 𝒦𝒾𝓉𝓉𝑒𝓃 𝒩𝑒𝒷𝓊𝓁𝒶 ໒꒱ ⁺₊";
    font-size: var(--mainFontSize);
}

.mes_reasoning_header_title {
    font-size: 0;
}

/* ================================================================
   弹窗美化（浅棕 / 毛玻璃）
   ================================================================ */
#toast-container > .toast {
    top: 25px !important;
    margin: 10px auto !important;
    width: 270px !important;
    min-height: 40px;
    background: rgba(250, 245, 240, 0.78) !important;
    backdrop-filter: blur(20px) !important;
    -webkit-backdrop-filter: blur(20px) !important;
    border: 1px solid rgba(190, 170, 150, 0.5) !important;
    border-radius: 16px !important;
    box-shadow:
        0 4px 16px rgba(0, 0, 0, 0.06),
        0 0 0 0.5px rgba(255, 250, 245, 0.6) inset !important;
    color: #3d322b !important;
    font-family: -apple-system, 'Georgia', 'Times New Roman', serif;
    padding: 12px 18px !important;
    background-image: none !important;
}

.toast-title {
    color: #3d2b1f !important;
    font-weight: 600;
    letter-spacing: 0.2px;
    text-transform: none !important;
    margin-bottom: 4px !important;
    text-shadow: none !important;
    font-size: 1em;
}

.toast-message {
    color: #5c4b3b;
    font-style: normal;
    border-left: none;
    padding-left: 0;
    line-height: 1.5;
}

.toast .fa-times {
    color: rgba(140, 120, 100, 0.7);
    transition: all 0.2s;
    font-size: 14px;
}

.toast .fa-times:hover {
    color: #3d2b1f;
    text-shadow: none;
    cursor: pointer;
}

.dialog-cover .dialog {
    background: rgba(250, 245, 240, 0.92) !important;
    backdrop-filter: blur(25px) !important;
    -webkit-backdrop-filter: blur(25px) !important;
    border: 1px solid rgba(190, 170, 150, 0.5) !important;
    border-radius: 20px !important;
    box-shadow:
        0 8px 32px rgba(0, 0, 0, 0.08),
        0 0 0 1px rgba(255, 250, 245, 0.6) inset !important;
    color: #3d322b !important;
    font-family: -apple-system, 'Georgia', serif;
    padding: 20px;
}

.dialog .dialog-title {
    color: #3d2b1f !important;
    border-bottom: 1px solid #ece0d1;
    padding-bottom: 10px;
    font-weight: 600;
    font-size: 1.1em;
    text-shadow: none;
}

.dialog .dialog-button {
    background: rgba(235, 225, 215, 0.9) !important;
    backdrop-filter: blur(10px);
    border: 1px solid rgba(180, 160, 140, 0.6) !important;
    color: #3d322b !important;
    text-shadow: none;
    padding: 6px 18px;
    border-radius: 10px;
    font-weight: 500;
    transition: all 0.2s ease;
}

.dialog .dialog-button:hover {
    background: rgba(220, 210, 195, 0.95) !important;
    border-color: rgba(150, 130, 110, 0.8);
    color: #2b1e14 !important;
    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.05);
}

.popup::-webkit-scrollbar,
.dialog::-webkit-scrollbar {
    width: 4px;
    background: rgba(240, 235, 225, 0.5);
    border-radius: 4px;
}

.popup::-webkit-scrollbar-thumb,
.dialog::-webkit-scrollbar-thumb {
    background: rgba(180, 160, 140, 0.6);
    border-radius: 4px;
}

/* ================================================================
   面板 / 抽屉背景与内部控件
   ================================================================ */
.drawer-content {
    background-image: url('');
    background-size: cover;
    background-position: center;
    background-repeat: no-repeat;
}

input[type="range"]::-webkit-slider-thumb {
    -webkit-appearance: none;
    appearance: none;
    width: 20px;
    height: 20px;
    background: transparent url('https://i.postimg.cc/bJz3Gnc2/t-1yhkzc.png') center / cover no-repeat;
    border: none;
    border-radius: 0;
    box-shadow: none;
    cursor: ew-resize;
    position: relative;
    z-index: 1;
}

textarea {
    background: transparent !important;
    backdrop-filter: blur(3px);
    background-color: rgba(255, 255, 255, 0.1) !important;
    color: rgba(0, 52, 77, 1);
    font-weight: 300;
    border: 0.5px solid rgba(0, 0, 0, 0.2);
    border-radius: 5px;
}

.drawer-content select {
    background: transparent !important;
    appearance: none;
    -webkit-appearance: none;
    -moz-appearance: none;
    background-image: url("https://files.catbox.moe/z01rem.gif");
    background-repeat: no-repeat;
    background-position: right 10px center;
    background-size: 25px;
    background-color: rgba(255, 255, 255, 0.6) !important;
    backdrop-filter: blur(3px) !important;
    border: 0.5px solid rgba(0, 0, 0, 0.2);
    border-radius: 5px;
    font-size: 13px;
    color: #000;
    letter-spacing: 0.5px;
    font-weight: 300;
    text-align: center;
    text-align-last: center;
    font-family: 'youyou-yisong', serif;
    padding: 5px 0 !important;
    margin: 3px 5px !important;
    cursor: pointer;
    transition: all 0.2s ease;
}

.drawer-content select:hover {
    border-color: rgba(163, 184, 196, 0.7);
    background-color: rgba(255, 255, 255, 0.15);
}

.drawer-content select:focus {
    outline: none;
    border-color: #6b8b9d;
    box-shadow: 0 0 5px rgba(107, 139, 157, 0.3);
}

input:not([type="file"], [type="image"], [type="checkbox"], [type="radio"]) {
    background-color: rgba(255, 255, 255, 0.6);
    backdrop-filter: blur(3px);
    border: 0.5px solid rgba(0, 0, 0, 0.2);
    border-radius: 5px;
    padding: 0.3rem 0.6rem;
    box-shadow: none !important;
    color: #000;
    font-size: 13px;
    font-weight: 300;
    text-align: center;
    text-align-last: center;
    font-family: 'youyou-yisong', serif;
}

.header-style,
#extensions_settings .inline-drawer-toggle.inline-drawer-header,
#extensions_settings2 .inline-drawer-toggle.inline-drawer-header,
#user-settings-block h4,
.standoutHeader {
    background: rgba(255, 255, 255, 0.2);
    backdrop-filter: blur(3px);
    margin-bottom: 0.5rem;
    border-radius: 5px;
    padding: 0.15rem 0.5rem;
    border: 0.5px solid rgba(0, 0, 0, 0.2);
    box-shadow: none;
    transition: all 0.3s ease;
}

/* ================================================================
   预设管理页面（Prompt Manager）
   ================================================================ */
#completion_prompt_manager_list {
    padding: 8px !important;
    background: rgba(255, 248, 240, 0.65) !important;
    backdrop-filter: blur(8px) !important;
    -webkit-backdrop-filter: blur(8px) !important;
    border: 1px solid rgba(180, 160, 140, 0.5) !important;
    outline: 1.5px solid rgba(255, 250, 245, 0.7) !important;
    box-shadow: 0 2px 12px rgba(0, 0, 0, 0.06) !important;
    border-radius: 8px !important;
}

.completion_prompt_manager_header {
    color: #3d322b !important;
    font-weight: 500;
}

.prompt-manager-inspect-action {
    color: #6b5a4a !important;
}

#completion_prompt_manager #completion_prompt_manager_list .completion_prompt_manager_prompt .completion_prompt_manager_prompt_name .fa-solid {
    color: rgba(100, 70, 50, 0.6) !important;
    font-size: 0.85em;
}

.completion_prompt_manager_prompt {
    overflow: visible !important;
    padding-top: 6px !important;
    padding-bottom: 6px !important;
    margin: 6px 0 !important;
    background-image:
        linear-gradient(rgba(255, 248, 240, 0.4), rgba(255, 248, 240, 0.4)),
        url("https://pic1.imgdb.cn/item/6a4a5fd656011c55398ea0e4.png") !important;
    background-repeat: repeat-y;
    background-position: center 50%;
    background-size: 100%, 100% !important;
    background-blend-mode: normal;
    border: 1px solid rgba(180, 160, 140, 0.5) !important;
    outline: 1.5px solid rgba(255, 250, 245, 0.5) !important;
    box-shadow: 0 1px 4px rgba(0, 0, 0, 0.06) !important;
    border-radius: 6px !important;
    font-size: 0.95em;
    color: #3d322b !important;
}

.completion_prompt_manager_prompt div,
.completion_prompt_manager_prompt span,
.completion_prompt_manager_prompt small {
    color: #3d322b !important;
}

.completion_prompt_manager_prompt_disabled {
    opacity: 0.65 !important;
    color: #b5a898 !important;
}

.completion_prompt_manager_prompt_disabled div,
.completion_prompt_manager_prompt_disabled span,
.completion_prompt_manager_prompt_disabled small {
    color: #b5a898 !important;
}

/* ================================================================
   复选框与单选框（毛玻璃浅棕）
   —— 原生 input 不渲染 ::before，勾/圆点改用 background-image
   ================================================================ */
input[type='checkbox'] {
    appearance: none !important;
    -webkit-appearance: none !important;
    width: 16px !important;
    height: 16px !important;
    border-radius: 4px !important;
    margin: 3px 6px 3px 0;
    vertical-align: middle;
    background: rgba(255, 248, 240, 0.5) !important;
    background-repeat: no-repeat !important;
    background-position: center !important;
    background-size: 70% 70% !important;
    backdrop-filter: blur(6px) !important;
    -webkit-backdrop-filter: blur(6px) !important;
    border: 1px solid rgba(180, 160, 140, 0.5) !important;
    box-shadow:
        inset 0 1px 2px rgba(255, 255, 255, 0.3),
        0 2px 4px rgba(0, 0, 0, 0.04) !important;
    transition: all 0.2s ease !important;
    cursor: pointer !important;
}

input[type='checkbox']:hover {
    background-color: rgba(255, 248, 240, 0.75) !important;
    border-color: rgba(160, 140, 120, 0.7) !important;
}

input[type='checkbox']:checked {
    background-color: rgba(200, 180, 160, 0.6) !important;
    background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23b8a088' stroke-width='3' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpolyline points='20 6 9 17 4 12'%3E%3C/polyline%3E%3C/svg%3E") !important;
    border-color: rgba(160, 130, 110, 0.8) !important;
    box-shadow:
        inset 0 1px 3px rgba(255, 255, 255, 0.2),
        0 2px 6px rgba(100, 70, 50, 0.15) !important;
}

input[type="radio"] {
    appearance: none !important;
    -webkit-appearance: none !important;
    width: 16px !important;
    height: 16px !important;
    margin: 3px 6px 3px 0;
    border-radius: 50% !important;
    background: rgba(255, 248, 240, 0.5) !important;
    backdrop-filter: blur(6px) !important;
    -webkit-backdrop-filter: blur(6px) !important;
    border: 1px solid rgba(180, 160, 140, 0.5) !important;
    box-shadow:
        inset 0 1px 2px rgba(255, 255, 255, 0.3),
        0 2px 4px rgba(0, 0, 0, 0.04) !important;
    transition: all 0.2s ease !important;
    cursor: pointer !important;
}

input[type="radio"]:hover {
    background-color: rgba(255, 248, 240, 0.75) !important;
    border-color: rgba(160, 140, 120, 0.7) !important;
}

input[type="radio"]:checked {
    background-color: rgba(200, 180, 160, 0.6) !important;
    background-image: radial-gradient(circle, #b8a088 0%, #b8a088 34%, transparent 38%) !important;
    border-color: rgba(160, 130, 110, 0.8) !important;
    box-shadow:
        inset 0 1px 3px rgba(255, 255, 255, 0.2),
        0 2px 6px rgba(100, 70, 50, 0.15) !important;
}

/* ================================================================
   开场加载：先留空白（图标 / 文案 / 动画都去掉，样式后面再补）
   ================================================================ */
#loader.splash-screen .splash-logo,
#loader.splash-screen .splash-message,
#loader.splash-screen h2,
#loader.splash-screen #load-spinner {
    display: none !important;
}

/* ================================================================
   角色列表 · 竖版封面卡（3 列）
   ================================================================ */
body.charListGrid #rm_print_characters_block {
    display: grid !important;
    grid-template-columns: repeat(var(--角色列表列数, 3), minmax(0, 1fr)) !important;
    gap: 16px 10px !important;
    padding: 12px 8px 40px !important;
    align-content: flex-start !important;
    grid-auto-rows: max-content !important;
    align-items: start !important;
    overflow-y: auto !important;
    scrollbar-width: none !important;
}

body.charListGrid #rm_print_characters_block::-webkit-scrollbar {
    width: 0 !important;
    height: 0 !important;
}

body.charListGrid #rm_print_characters_block :is(.character_select, .group_select, .bogus_folder_select) {
    width: 100% !important;
    max-width: none !important;
    height: auto !important;
    min-height: 0 !important;
    display: flex !important;
    flex-direction: column !important;
    align-items: center !important;
    justify-content: flex-start !important;
    padding: 0 !important;
    margin: 0 !important;
    background: transparent !important;
    border: 0 !important;
    border-radius: 0 !important;
    box-shadow: none !important;
    overflow: visible !important;
}

body.charListGrid #rm_print_characters_block :is(.character_select, .group_select, .bogus_folder_select) .avatar {
    width: 100% !important;
    height: auto !important;
    aspect-ratio: var(--角色封面比例, 3 / 4) !important;
    max-width: none !important;
    max-height: none !important;
    margin: 0 !important;
    padding: 0 !important;
    border-radius: 12px !important;
    background: #ECECEC !important;
    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.10) !important;
    overflow: hidden !important;
    position: relative !important;
    transition: transform 0.18s ease, box-shadow 0.18s ease !important;
}

body.charListGrid #rm_print_characters_block :is(.character_select, .group_select, .bogus_folder_select) .avatar img {
    width: 100% !important;
    height: 100% !important;
    object-fit: cover !important;
    object-position: center top !important;
    border-radius: 0 !important;
    border: 0 !important;
    box-shadow: none !important;
}

body.charListGrid #rm_print_characters_block :is(.character_select, .group_select, .bogus_folder_select):is(:hover, :active) .avatar {
    transform: translateY(-2px);
    box-shadow: 0 6px 16px rgba(0, 0, 0, 0.18) !important;
}

body.charListGrid #rm_print_characters_block :is(.character_select_container, .character_name_block, .group_name_block) {
    width: 100% !important;
    max-width: none !important;
    margin: 0 !important;
    padding: 6px 2px 0 !important;
    display: flex !important;
    flex-direction: column !important;
    align-items: center !important;
    gap: 1px !important;
    overflow: visible !important;
}

body.charListGrid #rm_print_characters_block .character_name_block .ch_name,
body.charListGrid #rm_print_characters_block .group_name_block .ch_name,
body.charListGrid #rm_print_characters_block .ch_name {
    display: -webkit-box !important;
    -webkit-box-orient: vertical !important;
    -webkit-line-clamp: 2 !important;
    width: 100% !important;
    max-width: 100% !important;
    margin: 0 !important;
    text-align: center !important;
    font-size: 13px !important;
    font-weight: 500 !important;
    line-height: 1.35 !important;
    white-space: normal !important;
    overflow: hidden !important;
    text-overflow: clip !important;
    letter-spacing: 0.2px !important;
    color: #3d322b !important;
    min-height: calc(13px * 1.35 * 2);
}

/* 角色卡名字：由 data-tb-name 渲染，超过 5 字截断加省略号 */
body.charListGrid #rm_print_characters_block .character_select .ch_name {
    display: none !important;
}

body.charListGrid #rm_print_characters_block .character_select .character_select_container,
body.charListGrid #rm_print_characters_block .character_select .character_name_block {
    padding: 0 !important;
    min-height: 0 !important;
    margin: 0 !important;
}

body.charListGrid #rm_print_characters_block .character_select::after {
    content: attr(data-tb-name);
    display: block !important;
    width: 100%;
    margin-top: 7px;
    text-align: center;
    font-size: 13px;
    font-weight: 500;
    line-height: 1.35;
    letter-spacing: 0.2px;
    color: #3d322b;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    pointer-events: none;
}

/* 收藏角色：封面描边，不抢封面 */
body.charListGrid #rm_print_characters_block :is(.character_select.is_fav, .group_select.is_fav) .avatar {
    box-shadow: 0 0 0 2px rgba(90, 151, 208, 0.55), 0 2px 8px rgba(0, 0, 0, 0.10) !important;
}

/* ================================================================
   用户设定 · 竖版封面卡（3 列，与角色列表一致）
   ================================================================ */
#user_avatar_block {
    display: grid !important;
    grid-template-columns: repeat(3, minmax(0, 1fr)) !important;
    gap: 16px 10px !important;
    padding: 10px 4px 20px !important;
    align-content: flex-start !important;
}

#user_avatar_block .avatar-container {
    width: 100% !important;
    max-width: none !important;
    height: auto !important;
    display: flex !important;
    flex-direction: column !important;
    align-items: center !important;
    padding: 0 !important;
    margin: 0 !important;
    background: transparent !important;
    border: 0 !important;
    border-radius: 0 !important;
    box-shadow: none !important;
    overflow: visible !important;
}

#user_avatar_block .avatar-container .avatar {
    width: 100% !important;
    max-width: none !important;
    height: auto !important;
    aspect-ratio: 3 / 4 !important;
    margin: 0 !important;
    padding: 0 !important;
    border-radius: 12px !important;
    outline: none !important;
    background: #ECECEC !important;
    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.10) !important;
    overflow: hidden !important;
    position: relative !important;
    align-self: stretch !important;
}

#user_avatar_block .avatar-container .avatar img {
    width: 100% !important;
    height: 100% !important;
    object-fit: cover !important;
    object-position: center top !important;
    border-radius: 0 !important;
    border: 0 !important;
    box-shadow: none !important;
}

#user_avatar_block .avatar-container .character_select_container,
#user_avatar_block .avatar-container .character_name_block {
    width: 100% !important;
    max-width: none !important;
    margin: 0 !important;
    padding: 6px 2px 0 !important;
    display: flex !important;
    flex-direction: column !important;
    align-items: center !important;
    gap: 1px !important;
    overflow: visible !important;
}

#user_avatar_block .avatar-container .ch_name {
    display: -webkit-box !important;
    -webkit-box-orient: vertical !important;
    -webkit-line-clamp: 2 !important;
    width: 100% !important;
    max-width: 100% !important;
    margin: 0 !important;
    text-align: center !important;
    font-size: 13px !important;
    font-weight: 500 !important;
    line-height: 1.35 !important;
    white-space: normal !important;
    overflow: hidden !important;
    text-overflow: clip !important;
    color: #3d322b !important;
    min-height: calc(13px * 1.35 * 2);
}

#user_avatar_block .avatar-container .ch_additional_info {
    width: 100% !important;
    text-align: center !important;
    font-size: 11px !important;
    color: #8a7a6a !important;
    white-space: nowrap !important;
    overflow: hidden !important;
    text-overflow: ellipsis !important;
}

#user_avatar_block .avatar-container .ch_description,
#user_avatar_block .avatar-container .avatar_container_states {
    display: none !important;
}

#user_avatar_block .avatar-container:is(:hover, :active) .avatar {
    transform: translateY(-2px);
    box-shadow: 0 6px 16px rgba(0, 0, 0, 0.18) !important;
}

#user_avatar_block .avatar-container.selected .avatar {
    box-shadow: 0 0 0 2px rgba(90, 151, 208, 0.75), 0 4px 12px rgba(0, 0, 0, 0.14) !important;
}

#user_avatar_block .avatar-container.default_persona .avatar {
    box-shadow: 0 0 0 2px rgba(210, 170, 90, 0.85), 0 2px 8px rgba(0, 0, 0, 0.10) !important;
}

#user_avatar_block .avatar_upload {
    width: 100% !important;
    height: auto !important;
    max-width: none !important;
    aspect-ratio: 3 / 4 !important;
    border-radius: 12px !important;
    border: 1px dashed rgba(0, 0, 0, 0.18) !important;
    background: rgba(255, 255, 255, 0.5) !important;
    display: flex !important;
    align-items: center !important;
    justify-content: center !important;
}

/* 用户设定面板：高度与角色面板一致，铺到屏幕底部，避免聊天内容从下面漏出来 */
#PersonaManagement.openDrawer {
    /* 与角色面板同高：顶栏 52px + 底部预留 40px */
    height: calc(100dvh - var(--tb-h, 52px) - 40px) !important;
    max-height: calc(100dvh - var(--tb-h, 52px) - 40px) !important;
    overflow-y: auto !important;
}

/* 用户设定：默认只看列表，点卡片才进详情 */
#persona-management-block .persona_management_right_column {
    display: none !important;
}

#persona-management-block.tb-persona-detail .persona_management_left_column {
    display: none !important;
}

#persona-management-block.tb-persona-detail .persona_management_right_column {
    display: block !important;
}

#tb-persona-back {
    display: none;
    align-items: center;
    gap: 6px;
    width: fit-content;
    margin: 0 0 10px;
    padding: 6px 12px;
    border-radius: 999px;
    background: #FFFFFF !important;
    border: 1px solid rgba(0, 0, 0, 0.12) !important;
    color: #3d322b !important;
    font-size: 13px;
    line-height: 1;
    cursor: pointer;
}

#tb-persona-back i {
    font-size: 12px;
}

#persona-management-block.tb-persona-detail #tb-persona-back {
    display: inline-flex !important;
}

/* ================================================================
   扩展设置面板 · 消息背景图
   ================================================================ */
#tb-bg-drawer {
    font-size: 13px;
}

#tb-bg-drawer .tb-bg-row {
    padding: 10px 2px 14px;
}

#tb-bg-drawer .tb-bg-row + .tb-bg-row {
    border-top: 1px dashed rgba(120, 100, 80, 0.18);
}

#tb-bg-drawer .tb-bg-title {
    font-size: 14px;
    font-weight: 600;
    color: #3d322b;
    margin-bottom: 8px;
    letter-spacing: 0.2px;
}

#tb-bg-drawer .tb-bg-preview {
    height: 72px;
    border-radius: 10px;
    border: 1px solid rgba(0, 0, 0, 0.10);
    background-color: rgba(255, 255, 255, 0.55);
    background-size: cover;
    background-position: center top;
    background-repeat: no-repeat;
}

#tb-bg-drawer .tb-bg-preview.tb-bg-custom {
    border-color: rgba(90, 151, 208, 0.65);
    box-shadow: 0 0 0 2px rgba(90, 151, 208, 0.18) !important;
}

#tb-bg-drawer .tb-bg-url-row,
#tb-bg-drawer .tb-bg-actions {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-top: 8px;
}

#tb-bg-drawer .tb-bg-url {
    flex: 1 1 auto;
    min-width: 0;
    height: 34px !important;
    padding: 0 10px !important;
    margin: 0 !important;
    font-size: 13px !important;
    text-align: left !important;
    border-radius: 9px !important;
}

#tb-bg-drawer .tb-bg-btn {
    flex: 0 0 auto;
    width: 82px;
    height: 34px;
    min-height: 34px;
    margin: 0 !important;
    padding: 0 8px !important;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    white-space: nowrap;
    font-size: 13px;
    line-height: 1;
    border-radius: 9px;
    box-sizing: border-box;
}

#tb-bg-drawer .tb-bg-url-row .tb-bg-btn {
    width: 60px;
}

#tb-bg-drawer .tb-bg-actions .tb-bg-btn {
    flex: 1 1 0;
    width: auto;
}

#tb-bg-drawer .tb-bg-hint {
    display: block;
    margin: 4px 2px 2px;
    font-size: 12px;
    line-height: 1.6;
    opacity: 0.65;
}

/* ================================================================
   滚动到底部悬浮按钮 + 新消息计数
   ================================================================ */
#tb-scroll-bottom {
    position: fixed;
    right: 14px;
    bottom: calc(84px + env(safe-area-inset-bottom, 0px));
    width: 40px;
    height: 40px;
    border-radius: 50%;
    background: rgba(255, 255, 255, 0.92);
    color: #3d322b;
    box-shadow: 0 2px 10px rgba(0, 0, 0, 0.16) !important;
    display: flex;
    align-items: center;
    justify-content: center;
    z-index: 2500;
    opacity: 0;
    transform: translateY(8px);
    pointer-events: none;
    transition: opacity 0.18s ease, transform 0.18s ease;
    cursor: pointer;
}

#tb-scroll-bottom.tb-visible {
    opacity: 1;
    transform: none;
    pointer-events: auto;
}

#tb-scroll-bottom svg {
    width: 18px;
    height: 18px;
}

#tb-scroll-bottom .tb-unread {
    position: absolute;
    top: -5px;
    right: -5px;
    min-width: 18px;
    height: 18px;
    padding: 0 4px;
    border-radius: 9px;
    background: #e4584b;
    color: #fff;
    font-size: 11px;
    font-weight: 600;
    line-height: 18px;
    text-align: center;
    display: none;
    box-sizing: border-box;
}

#tb-scroll-bottom .tb-unread.tb-show {
    display: block;
}

/* ================================================================
   最近聊天：隐藏每行的置顶 / 改名 / 删除按钮
   ================================================================ */
.welcomePanel .recentChat .chatActions {
    display: none !important;
}

/* ================================================================
   顶栏右侧挂件：可替换图片 + 摆动动画
   ================================================================ */
#top-bar {
    overflow: visible !important;
}

#tb-charm {
    position: absolute;
    top: 10px;
    right: 6px;
    width: var(--tb-charm-w, 108px);
    height: var(--tb-charm-h, 162px);
    background-image: var(--tb-charm-image, none);
    background-size: contain;
    background-repeat: no-repeat;
    background-position: top center;
    transform-origin: top center;
    pointer-events: none;
    z-index: 3002;
    animation: tb-charm-swing 6s ease-in-out infinite;
}

#tb-charm:not([style*="--tb-charm-image"]) {
    display: none;
}

@keyframes tb-charm-swing {
    0%, 100% { transform: rotate(-9deg); }
    50% { transform: rotate(9deg); }
}

/* ================================================================
   其他开场白：横向滑动卡片（第一条消息 + 其他开场白）
   ================================================================ */
.alternate_greetings_list.tb-greet-carousel {
    display: flex !important;
    flex-direction: row !important;
    gap: 12px !important;
    overflow-x: auto !important;
    overflow-y: hidden !important;
    scroll-snap-type: x mandatory !important;
    scroll-behavior: smooth;
    padding: 2px 2px 12px !important;
    -webkit-overflow-scrolling: touch;
    scrollbar-width: thin;
    scrollbar-color: rgba(0, 0, 0, 0.28) transparent;
}

/* 多个开场白时显示左右滚动条 */
.alternate_greetings_list.tb-greet-carousel::-webkit-scrollbar {
    display: block;
    height: 4px;
}

.alternate_greetings_list.tb-greet-carousel::-webkit-scrollbar-thumb {
    background: rgba(0, 0, 0, 0.28);
    border-radius: 2px;
}

.tb-greet-carousel .alternate_greeting {
    flex: 0 0 100% !important;
    overflow: hidden !important;
    max-width: 100% !important;
    scroll-snap-align: center !important;
    display: flex !important;
    flex-direction: column !important;
    box-sizing: border-box !important;
    min-height: 52vh;
    padding: 10px 12px 12px !important;
    border-radius: 16px !important;
    background: rgba(255, 255, 255, 0.88) !important;
    border: 1px solid rgba(255, 255, 255, 0.75) !important;
    box-shadow: 0 6px 20px rgba(0, 0, 0, 0.08) !important;
}

.tb-greet-carousel .alternate_greeting details {
    flex: 1 1 auto !important;
    display: flex !important;
    flex-direction: column !important;
    min-height: 0 !important;
}

.tb-greet-carousel .alternate_greeting textarea {
    width: 100% !important;
    max-width: 100% !important;
    box-sizing: border-box !important;
    overflow-wrap: anywhere !important;
    word-break: break-word !important;
    flex: 1 1 auto !important;
    height: auto !important;
    min-height: 260px !important;
    resize: none !important;
    margin-top: 6px !important;
}

.tb-greet-carousel .tb-first-greeting strong {
    color: #C97A98;
}

.tb-greet-dots {
    display: flex;
    justify-content: center;
    align-items: center;
    gap: 6px;
    padding: 8px 0 2px;
}

.tb-greet-dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: rgba(0, 0, 0, 0.18);
    transition: all 0.2s ease;
    cursor: pointer;
}

.tb-greet-dot.active {
    width: 18px;
    border-radius: 3px;
    background: #C97A98;
}

/* ================================================================
   轻量模式（小屏 / 低内存自动开启）：少用模糊和重阴影
   ================================================================ */
/* 只关掉列表/卡片的动效，别误伤开场动画 */
body.tb-lite .mes,
body.tb-lite .mes *,
body.tb-lite .character_select,
body.tb-lite .character_select *,
body.tb-lite .welcomePanel,
body.tb-lite .welcomePanel *,
body.tb-lite .drawer-content,
body.tb-lite .drawer-content *,
body.tb-lite .alternate_greetings_list,
body.tb-lite .alternate_greetings_list * {
    animation-duration: 0.01s !important;
    transition-duration: 0.01s !important;
}

body.tb-lite #tb-charm {
    animation: none !important;
}

body.tb-lite .mes_text {
    -webkit-backdrop-filter: none !important;
    backdrop-filter: none !important;
    background: rgba(255, 255, 255, 0.94) !important;
    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.08) !important;
}

body.tb-lite .drawer-content,
body.tb-lite #top-bar,
body.tb-lite .welcomePanel,
body.tb-lite .popup,
body.tb-lite .popper-modal {
    -webkit-backdrop-filter: none !important;
    backdrop-filter: none !important;
}

body.tb-lite .welcomePanel {
    box-shadow: 0 4px 14px rgba(0, 0, 0, 0.10) !important;
}

body.tb-lite .character_select .avatar,
body.tb-lite .recentChat .avatar,
body.tb-lite .avatar img {
    box-shadow: none !important;
}

body.tb-lite #loader.splash-screen::before {
    animation-duration: 1.1s !important;
}

body.tb-lite .mes,
body.tb-lite .character_select,
body.tb-lite .recentChat {
    will-change: auto !important;
}

/* ================================================================
   角色编辑页：开场白内联左右滑动
   ================================================================ */
#tb-inline-greet {
    width: 100%;
    margin: 6px 0 0 !important;
}

.tb-inline-track {
    display: flex !important;
    gap: 12px !important;
    overflow-x: auto !important;
    overflow-y: hidden !important;
    scroll-snap-type: x mandatory !important;
    scrollbar-width: none;
    padding-bottom: 2px !important;
    -webkit-overflow-scrolling: touch;
}

.tb-inline-track::-webkit-scrollbar {
    display: none;
}

.tb-inline-slide {
    flex: 0 0 100% !important;
    min-width: 100% !important;
    scroll-snap-align: center !important;
    box-sizing: border-box !important;
    display: flex !important;
    flex-direction: column !important;
}

.tb-inline-slide textarea {
    width: 100% !important;
    max-width: 100% !important;
    box-sizing: border-box !important;
    min-height: 240px !important;
    flex: 1 1 auto !important;
    resize: none !important;
    overflow-wrap: anywhere !important;
    word-break: break-word !important;
}

.tb-inline-head {
    display: flex !important;
    align-items: center !important;
    justify-content: space-between !important;
    padding: 2px 4px 6px !important;
    font-size: 12px !important;
    color: #C97A98 !important;
}

.tb-inline-del {
    color: #C25B6E !important;
    cursor: pointer;
    padding: 2px 6px;
}

.tb-inline-bar {
    height: 8px !important;
    margin: 8px 2px 0 !important;
    background: rgba(0, 0, 0, 0.08) !important;
    border-radius: 4px !important;
    position: relative !important;
    touch-action: none;
}

.tb-inline-thumb {
    position: absolute !important;
    left: 0;
    top: 1px;
    height: 6px !important;
    width: 40px;
    border-radius: 3px !important;
    background: rgba(201, 122, 152, 0.85) !important;
    cursor: grab;
    touch-action: none;
}

.tb-inline-add-slide {
    justify-content: center !important;
    align-items: center !important;
    min-height: 240px;
}

.tb-inline-add {
    width: auto !important;
    padding: 10px 18px !important;
    border-radius: 14px !important;
}
`;

/* ================================================================
   D. 欢迎页 / 最近聊天（白色面板 + 细线列表）
   ================================================================ */
const WELCOME_CSS = `
/* ============================================================
   最近聊天：微信风 · 简约白色
   标题 / 图标仍由用户自定义 CSS 控制，这里只做布局与配色
   ============================================================ */

/* 白色面板：宽度留边、高度跟着内容走 */
.welcomePanel {
    width: calc(100% - 16px) !important;
    max-width: calc(100% - 16px) !important;
    margin: 10px auto 18px !important;
    padding: 12px 8px 4px !important;
    border-radius: 18px !important;
    background: #FFFFFF !important;
    border: none !important;
    box-shadow: 0 10px 30px rgba(0, 0, 0, 0.16) !important;
    box-sizing: border-box !important;
    height: auto !important;
    min-height: 0 !important;
    max-height: none !important;
    flex: 0 0 auto !important;
    overflow: hidden !important;
    --welcome-text: #111111;
    --welcome-sub: #8A8A8A;
    --welcome-line: #F2F2F2;
}

/* 高度：防止被父级 flex 拉伸 */
#chat > .welcomePanel {
    flex: 0 0 auto !important;
    height: auto !important;
    min-height: 0 !important;
    max-height: none !important;
}

/* 内部也不许撑高 */
.welcomePanel .welcomeHeader,
.welcomePanel .welcomeRecent,
.welcomePanel .recentChatList {
    height: auto !important;
    min-height: 0 !important;
    max-height: none !important;
    flex: 0 0 auto !important;
}

/* 顶部：图标 / 标题 / 齿轮 / 关闭 */
.welcomePanel .welcomeHeaderTitle {
    display: flex !important;
    align-items: center !important;
    gap: 10px !important;
    padding: 2px 6px 8px !important;
}

.welcomePanel .welcomeHeaderLogo {
    content: var(--tb-welcome-icon, url("/scripts/extensions/third-party/ST-TopBarSync/welcome-icon.jpg")) !important;
    width: 40px !important;
    height: 40px !important;
    border-radius: 10px !important;
    object-fit: cover !important;
    box-shadow: none !important;
}

.welcomePanel .welcomeHeaderTitle .mes_button {
    width: 30px !important;
    height: 30px !important;
    display: inline-flex !important;
    align-items: center !important;
    justify-content: center !important;
    color: #BFBFBF !important;
    opacity: 1 !important;
}

/* 第二行：最近的聊天 + 快捷入口 */
.welcomePanel .welcomeHeader {
    display: flex !important;
    align-items: center !important;
    justify-content: space-between !important;
    gap: 8px !important;
    padding: 0 6px 6px !important;
}

.welcomePanel .recentChatsTitle {
    font-size: 12px !important;
    font-weight: 400 !important;
    letter-spacing: 0.08em !important;
    color: #B2B2B2 !important;
}

.welcomePanel .welcomeShortcuts {
    display: flex !important;
    align-items: center !important;
    gap: 6px !important;
}

.welcomePanel .welcomeShortcuts .menu_button {
    width: 28px !important;
    height: 28px !important;
    padding: 0 !important;
    display: inline-flex !important;
    align-items: center !important;
    justify-content: center !important;
    border-radius: 9px !important;
    background: #F6F6F6 !important;
    border: none !important;
    box-shadow: none !important;
    color: #8A8A8A !important;
}

.welcomePanel .welcomeShortcuts .menu_button span {
    display: none !important;
}

.welcomePanel .welcomeShortcuts .openTemporaryChat {
    width: auto !important;
    padding: 0 10px !important;
    gap: 6px !important;
}

.welcomePanel .welcomeShortcuts .openTemporaryChat span {
    display: inline !important;
    font-size: 12px !important;
    color: #777777 !important;
}

.welcomePanel .welcomeShortcutsSeparator {
    display: none !important;
}

/* 列表：无卡片，细线分隔 */
.welcomePanel .recentChatList {
    display: flex !important;
    flex-direction: column !important;
    gap: 0 !important;
}

.welcomePanel .recentChat {
    position: relative !important;
    display: flex !important;
    align-items: flex-start !important;
    gap: 12px !important;
    padding: 12px 6px !important;
    margin: 0 !important;
    background: transparent !important;
    border: none !important;
    border-bottom: 1px solid var(--welcome-line) !important;
    border-radius: 0 !important;
    box-shadow: none !important;
}

.welcomePanel .recentChat:last-child {
    border-bottom: none !important;
}

.welcomePanel .recentChat:active {
    background: #FAFAFA !important;
}

/* 头像：微信式圆角方形 */
.welcomePanel .recentChat .avatar {
    width: 50px !important;
    height: 50px !important;
    flex: 0 0 50px !important;
    margin: 0 !important;
    border-radius: 10px !important;
    overflow: hidden !important;
    background: #F2F2F2 !important;
    border: none !important;
    box-shadow: none !important;
}

.welcomePanel .recentChat .avatar img {
    width: 100% !important;
    height: 100% !important;
    object-fit: cover !important;
    border-radius: 0 !important;
    border: 0 !important;
}

.welcomePanel .recentChat .recentChatInfo {
    flex: 1 1 auto !important;
    min-width: 0 !important;
    padding: 0 0 2px 0 !important;
}

/* 名字 + 日期 */
.welcomePanel .recentChat .chatNameContainer {
    display: flex !important;
    align-items: baseline !important;
    gap: 8px !important;
}

.welcomePanel .recentChat .chatName {
    flex: 1 1 auto !important;
    min-width: 0 !important;
    font-size: 15px !important;
    line-height: 1.3 !important;
    color: var(--welcome-text) !important;
    white-space: nowrap !important;
    overflow: hidden !important;
    text-overflow: ellipsis !important;
}

.welcomePanel .recentChat .chatName strong {
    color: var(--welcome-text) !important;
    font-weight: 500 !important;
}

.welcomePanel .recentChat .chatName span {
    color: #B2B2B2 !important;
}

.welcomePanel .recentChat .chatDate {
    flex: 0 0 auto !important;
    font-size: 11px !important;
    color: #B2B2B2 !important;
}

/* 预览：单行 */
.welcomePanel .recentChat .chatMessageContainer {
    margin-top: 3px !important;
}

.welcomePanel .recentChat .chatMessage {
    display: block !important;
    white-space: nowrap !important;
    overflow: hidden !important;
    text-overflow: ellipsis !important;
    font-size: 13px !important;
    line-height: 1.5 !important;
    color: var(--welcome-sub) !important;
    padding-right: 66px !important;
}

/* 条数 / 大小隐藏，更干净 */
.welcomePanel .recentChat .chatStats {
    display: none !important;
}

/* 操作按钮：右下角小灰图标 */
.welcomePanel .recentChat .chatActions {
    position: absolute !important;
    right: 2px !important;
    bottom: 10px !important;
    display: flex !important;
    align-items: center !important;
    gap: 2px !important;
    opacity: 0.45 !important;
}

.welcomePanel .recentChat .chatActions .menu_button {
    width: 22px !important;
    height: 22px !important;
    padding: 0 !important;
    display: inline-flex !important;
    align-items: center !important;
    justify-content: center !important;
    background: transparent !important;
    border: none !important;
    box-shadow: none !important;
    color: #999999 !important;
    font-size: 11px !important;
}

.welcomePanel .recentChat .chatActions .menu_button:active {
    color: #C97A98 !important;
    transform: scale(0.9) !important;
}

/* 置顶图钉 */
.welcomePanel .recentChat .recentChatPinned {
    position: absolute !important;
    top: 15px !important;
    left: 2px !important;
    z-index: 3 !important;
    width: 16px !important;
    height: 16px !important;
    border-radius: 50% !important;
    background: #FF9FBE !important;
    display: flex !important;
    align-items: center !important;
    justify-content: center !important;
    color: #FFFFFF !important;
    font-size: 8px !important;
}

/* 空状态 */
.welcomePanel .noRecentChat {
    padding: 26px 0 !important;
    text-align: center !important;
    color: #B2B2B2 !important;
}

/* 隐藏的最近聊天不能占位（否则会留出一大块空白） */
.welcomePanel .recentChat.hidden {
    display: none !important;
    visibility: hidden !important;
    height: 0 !important;
    min-height: 0 !important;
    margin: 0 !important;
    padding: 0 !important;
    border: 0 !important;
    overflow: hidden !important;
}

/* 隐藏「最近的聊天」右侧的 Docs / GitHub / Discord / 临时聊天 */
.welcomePanel .welcomeShortcuts {
    display: none !important;
}
`;

const TB_CSS = FONTS_CSS + '\n' + CHROME_CSS + '\n' + CONTENT_CSS + '\n' + WELCOME_CSS;
const STYLE_ID = 'tb-ext-style';

function injectStyle() {
    let el = document.getElementById(STYLE_ID);
    if (!el) {
        el = document.createElement('style');
        el.id = STYLE_ID;
        document.head.appendChild(el);
    }
    el.textContent = TB_CSS;
    if (!injectStyle.cleanupBound) {
        injectStyle.cleanupBound = true;
        onCleanup(() => document.getElementById(STYLE_ID)?.remove());
    }
}

let destroyed = false;

function destroy() {
    if (destroyed) return;
    destroyed = true;
    runCleanups();
    document.getElementById(STYLE_ID)?.remove();
    document.body.classList.remove('tb-icons-on');
    document.documentElement.style.removeProperty('--tb-avatar-src');
    document.documentElement.style.removeProperty('--tb-name');
    document.documentElement.style.removeProperty('--tb-user-bg');
    document.documentElement.style.removeProperty('--tb-char-bg');
    console.log('[TopBar Sync] destroyed');
}

/* ---------- 顶栏头像 / 名字同步 ---------- */
const AVATAR_VAR = '--tb-avatar-src';
const NAME_VAR = '--tb-name';

let lastKey = '';
const avatarVersion = Object.create(null);

function syncTopBar(force = false) {
    try {
        const ctx = getContext();
        const ch = ctx.characters?.[ctx.characterId];
        const name = (ctx.name2 || ch?.name || '').trim();
        const avatarFile = ch?.avatar || '';
        const key = `${name}|${avatarFile}`;
        if (!force && key === lastKey && document.documentElement.style.getPropertyValue(NAME_VAR)) {
            return;
        }
        lastKey = key;
        const root = document.documentElement.style;
        if (avatarFile) {
            // 头像被替换时文件名不变，浏览器会拿缓存；给这张头像记一个版本号，
            // 之后切走再切回来也仍然取新图
            if (force) avatarVersion[avatarFile] = Date.now();
            const version = avatarVersion[avatarFile];
            const url = `/thumbnail?type=avatar&file=${encodeURIComponent(avatarFile)}${version ? `&t=${version}` : ''}`;
            root.setProperty(AVATAR_VAR, `url("${url}")`);
        }
        if (name) {
            // CSS content: var(--tb-name) 需要带引号的合法字符串
            root.setProperty(NAME_VAR, JSON.stringify(name));
        }
    } catch (err) {
        console.warn('[TopBar Sync] sync failed', err);
    }
}

function bindEvents() {
    try {
        const ctx = getContext();
        const es = ctx.eventSource;
        const et = ctx.eventTypes;
        if (!es || !et) return;
        const events = ['CHARACTER_SELECTED', 'CHAT_CHANGED', 'CHAT_CREATED', 'GROUP_UPDATED', 'GROUP_CHAT_DELETED'];
        for (const key of events) {
            if (et[key]) {
                es.on(et[key], () => syncTopBar());
            }
        }
        // 角色被编辑（含替换头像）时强制刷新；同名头像必须绕开缓存
        for (const key of ['CHARACTER_EDITED', 'CHARACTER_RENAMED']) {
            if (et[key]) {
                es.on(et[key], () => syncTopBar(true));
            }
        }
        // 滚动条不在底部时，新消息累计成角标
        for (const key of ['MESSAGE_RECEIVED', 'MESSAGE_SENT']) {
            if (et[key]) es.on(et[key], onNewMessage);
        }
        if (et.CHAT_CHANGED) es.on(et.CHAT_CHANGED, resetUnread);
    } catch (err) {
        console.warn('[TopBar Sync] bind failed', err);
    }
}

/* ---------- 最近聊天面板：强制按内容高度，别被父级拉伸 ---------- */
function fixWelcomePanel() {
    document.querySelectorAll('.welcomePanel').forEach((panel) => {
        panel.style.setProperty('flex', '0 0 auto', 'important');
        panel.style.setProperty('height', 'auto', 'important');
        panel.style.setProperty('min-height', '0', 'important');
        panel.style.setProperty('max-height', 'none', 'important');
        panel.style.setProperty('width', 'calc(100% - 16px)', 'important');
        panel.style.setProperty('margin-left', 'auto', 'important');
        panel.style.setProperty('margin-right', 'auto', 'important');
        panel.querySelectorAll('.welcomeHeader, .welcomeRecent, .recentChatList').forEach((el) => {
            el.style.setProperty('flex', '0 0 auto', 'important');
            el.style.setProperty('height', 'auto', 'important');
            el.style.setProperty('min-height', '0', 'important');
            el.style.setProperty('max-height', 'none', 'important');
        });
    });
}

function bootWelcomePanelFix(retries = 0) {
    const chat = document.getElementById('chat');
    if (!chat) {
        if (retries < 40) setTimeout(() => bootWelcomePanelFix(retries + 1), 250);
        return;
    }
    fixWelcomePanel();
    const mo = new MutationObserver(() => fixWelcomePanel());
    mo.observe(chat, { childList: true, subtree: true });
    onCleanup(() => mo.disconnect());
}

/* ---------- 顶栏图标：最后注入，压过任何后加载的主题样式 ---------- */
const ICON_CSS = `
body #top-settings-holder .drawer-icon {
    background-image: none !important;
    color: #1A1A1A !important;
    -webkit-text-fill-color: currentColor !important;
}
body #top-settings-holder .drawer-icon::before {
    font-family: "Font Awesome 6 Free" !important;
    font-weight: 900 !important;
    font-style: normal !important;
    color: #1A1A1A !important;
    -webkit-text-fill-color: currentColor !important;
}
body #top-settings-holder #leftNavDrawerIcon::before { content: "\\f5ad" !important; }
body #top-settings-holder #WI-SP-button .drawer-icon::before { content: "\\f02d" !important; }
body #top-settings-holder #user-settings-button .drawer-icon::before { content: "\\f015" !important; }
body #top-settings-holder #backgrounds-drawer-toggle .drawer-icon::before,
body #top-settings-holder #logo_block .drawer-icon::before { content: "\\f03e" !important; }
body #top-settings-holder #extensions-settings-button .drawer-icon::before { content: "\\f552" !important; }
body #top-settings-holder #persona-management-button .drawer-icon::before { content: "\\f5a4" !important; }
body #top-settings-holder #rightNavDrawerIcon::before { content: "\\f2b9" !important; }
`;

function ensureIconStyle() {
    let el = document.getElementById('tb-icon-style');
    if (!el) {
        el = document.createElement('style');
        el.id = 'tb-icon-style';
        onCleanup(() => el.remove());
    }
    el.textContent = ICON_CSS;
    // 每次都挪到 head 末尾，保证在其它主题样式之后
    document.head.appendChild(el);
}

/* ---------- 顶栏两步交互 ---------- */
let wasOpen = false;

function syncTopBarUi() {
    const anyOpen = !!document.querySelector('.drawer-icon.openIcon');
    if (anyOpen) {
        if (!document.body.classList.contains('tb-icons-on')) {
            document.body.classList.add('tb-icons-on');
        }
        wasOpen = true;
    } else if (wasOpen) {
        document.body.classList.remove('tb-icons-on');
        wasOpen = false;
    }
}

function bindTopBarUi() {
    const holder = document.getElementById('top-settings-holder');
    if (!holder) return false;
    holder.addEventListener('click', (e) => {
        // 点抽屉图标交给 ST 原生处理，不切换图标行状态
        if (e.target.closest('.drawer-toggle')) return;
        // 有抽屉打开时，点顶栏空白不做事
        if (document.querySelector('.drawer-icon.openIcon')) return;
        // 静息点击顶栏任意位置 → 浮现图标行；再点一次 → 收起
        document.body.classList.toggle('tb-icons-on');
        if (document.body.classList.contains('tb-icons-on')) ensureIconStyle();
    });
    const uiTimer = setInterval(syncTopBarUi, CONFIG.drawerPollMs);
    onCleanup(() => clearInterval(uiTimer));
    return true;
}

function bootTopBarUi(retries = 0) {
    try { ensureIconStyle(); } catch (e) { console.warn('[TB] icon style', e); }
    try { ensureCharmEl(); } catch (e) { console.warn('[TB] charm', e); }
    try { bootGreetingCarousel(); } catch (e) { console.warn('[TB] greet popup', e); }
    try { bootInlineGreetings(); } catch (e) { console.warn('[TB] inline', e); }
    try { bootWelcomePanelFix(); } catch (e) { console.warn('[TB] welcome', e); }
    if (bindTopBarUi()) return;
    if (retries > 40) return;
    setTimeout(() => bootTopBarUi(retries + 1), 500);
}


/* ---------- 消息背景图（链接 / 本地图片） ---------- */
const BG_DEFAULTS = {
    user: 'https://i.postimg.cc/fbDn147J/Camera-1040g3k831p3qc0gq2s705ol9b0omshdvta49k6o.jpg',
    char: 'https://i.postimg.cc/LsYLxMd5/Camera-XHS-17572191702911040g00831dqf0u5ugs4g5pe3125jfhg3u071qs8.jpg',
};
const BG_STORE_KEY = 'TopBarSync';
const BG_FIELDS = { user: 'userBg', char: 'charBg' };

function bgStore() {
    try {
        const ctx = getContext();
        if (!ctx || !ctx.extensionSettings) return null;
        if (!ctx.extensionSettings[BG_STORE_KEY] || typeof ctx.extensionSettings[BG_STORE_KEY] !== 'object') {
            ctx.extensionSettings[BG_STORE_KEY] = {};
        }
        const store = ctx.extensionSettings[BG_STORE_KEY];
        migrateStore(store);
        return store;
    } catch {
        return null;
    }
}

function migrateStore(store) {
    if (store.version === SETTINGS_VERSION) return;
    // v1：背景图可能只存在 localStorage，搬进扩展设置
    for (const [kind, field] of Object.entries(BG_FIELDS)) {
        if (!store[field]) {
            try {
                const legacy = localStorage.getItem('tb-bg-' + kind);
                if (legacy) store[field] = legacy;
            } catch { /* ignore */ }
        }
    }
    // 旧的毛玻璃开关已移除，清掉残留
    delete store.topGlass;
    delete store.bottomGlass;
    try {
        localStorage.removeItem('tb-glass-top');
        localStorage.removeItem('tb-glass-bottom');
    } catch { /* ignore */ }
    store.version = SETTINGS_VERSION;
    try { getContext().saveSettingsDebounced?.(); } catch { /* ignore */ }
}

function readBg(kind) {
    const store = bgStore();
    if (store && typeof store[BG_FIELDS[kind]] === 'string') return store[BG_FIELDS[kind]];
    try { return localStorage.getItem('tb-bg-' + kind) || ''; } catch { return ''; }
}

function applyBgVar(kind, value) {
    const prop = kind === 'user' ? '--tb-user-bg' : '--tb-char-bg';
    const root = document.documentElement.style;
    if (value) {
        root.setProperty(prop, 'url("' + String(value).replace(/"/g, '%22') + '")');
    } else {
        root.removeProperty(prop);
    }
}

function paintPreview(kind) {
    const el = document.getElementById('tb-bg-preview-' + kind);
    if (!el) return;
    const v = readBg(kind);
    el.style.backgroundImage = 'url("' + (v || BG_DEFAULTS[kind]).replace(/"/g, '%22') + '")';
    el.classList.toggle('tb-bg-custom', !!v);
}

function writeBg(kind, value) {
    const v = String(value || '').trim();
    applyBgVar(kind, v);
    const store = bgStore();
    if (store) {
        store[BG_FIELDS[kind]] = v;
        try { getContext().saveSettingsDebounced?.(); } catch { /* ignore */ }
    } else {
        try {
            if (v) localStorage.setItem('tb-bg-' + kind, v);
            else localStorage.removeItem('tb-bg-' + kind);
        } catch { /* ignore */ }
    }
    const input = document.getElementById('tb-bg-url-' + kind);
    if (input) input.value = v.startsWith('data:') ? '' : v;
    paintPreview(kind);
}

function loadMessageBgs() {
    for (const kind of ['char', 'user']) {
        const v = readBg(kind);
        if (v) applyBgVar(kind, v);
    }
}

async function fileToCompressedDataUrl(file) {
    const raw = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(file);
    });
    const img = await new Promise((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error('image decode failed'));
        image.src = raw;
    });
    const maxSide = 1000;
    const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
    if (scale >= 1 && raw.length < 400000) return raw;
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.width * scale));
    canvas.height = Math.max(1, Math.round(img.height * scale));
    const g = canvas.getContext('2d');
    g.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.82);
}

function bgRowHtml(kind, label) {
    return '<div class="tb-bg-row">' +
        '<div class="tb-bg-title">' + label + '</div>' +
        '<div class="tb-bg-preview" id="tb-bg-preview-' + kind + '"></div>' +
        '<div class="tb-bg-url-row">' +
        '<input type="text" class="text_pole tb-bg-url" id="tb-bg-url-' + kind + '" placeholder="粘贴图片链接后回车">' +
        '<div class="menu_button tb-bg-btn" id="tb-bg-apply-' + kind + '">应用</div>' +
        '</div>' +
        '<div class="tb-bg-actions">' +
        '<div class="menu_button tb-bg-btn" id="tb-bg-pick-' + kind + '">本地图片</div>' +
        '<div class="menu_button tb-bg-btn" id="tb-bg-reset-' + kind + '">恢复默认</div>' +
        '</div>' +
        '<input type="file" accept="image/*" id="tb-bg-file-' + kind + '" style="display:none">' +
        '</div>';
}

function bindBgRow(kind) {
    const pick = document.getElementById('tb-bg-pick-' + kind);
    const file = document.getElementById('tb-bg-file-' + kind);
    const apply = document.getElementById('tb-bg-apply-' + kind);
    const reset = document.getElementById('tb-bg-reset-' + kind);
    const url = document.getElementById('tb-bg-url-' + kind);
    if (!pick || !file || !apply || !reset || !url) return;

    pick.addEventListener('click', () => {
        file.value = '';
        file.click();
    });
    file.addEventListener('change', async () => {
        const f = file.files && file.files[0];
        if (!f) return;
        if (f.size > 12 * 1024 * 1024) {
            if (window.toastr) toastr.warning('图片超过 12MB，请换一张');
            return;
        }
        try {
            const dataUrl = await fileToCompressedDataUrl(f);
            writeBg(kind, dataUrl);
        } catch (err) {
            console.warn('[TopBar Sync] local image failed', err);
            if (window.toastr) toastr.error('本地图片读取失败');
        }
    });
    apply.addEventListener('click', () => writeBg(kind, url.value));
    url.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') writeBg(kind, url.value);
    });
    reset.addEventListener('click', () => {
        url.value = '';
        writeBg(kind, '');
    });
}


/* ---------- 开场壁纸：上传到 /backgrounds/tb-splash.jpg，splash.css 直接读它 ---------- */
const SPLASH_BG_NAME = 'tb-splash.jpg';
const SPLASH_DEFAULT_URL = '/scripts/extensions/third-party/ST-TopBarSync/splash.jpg';

function splashRowHtml() {
    return '<div class="tb-bg-row">' +
        '<div class="tb-bg-title">开场壁纸</div>' +
        '<div class="tb-bg-preview" id="tb-splash-preview"></div>' +
        '<div class="tb-bg-url-row">' +
        '<input type="text" class="text_pole tb-bg-url" id="tb-splash-url" placeholder="粘贴图片链接后回车">' +
        '<div class="menu_button tb-bg-btn" id="tb-splash-apply">应用</div>' +
        '</div>' +
        '<div class="tb-bg-actions">' +
        '<div class="menu_button tb-bg-btn" id="tb-splash-pick">本地图片</div>' +
        '<div class="menu_button tb-bg-btn" id="tb-splash-reset">恢复默认</div>' +
        '</div>' +
        '<input type="file" accept="image/*" id="tb-splash-file" style="display:none">' +
        '</div>';
}

function paintSplashPreview() {
    const el = document.getElementById('tb-splash-preview');
    if (!el) return;
    const stamp = Date.now();
    const probe = new Image();
    probe.onload = () => {
        el.style.backgroundImage = 'url("/backgrounds/' + SPLASH_BG_NAME + '?t=' + stamp + '")';
        el.classList.add('tb-bg-custom');
    };
    probe.onerror = () => {
        el.style.backgroundImage = 'url("' + SPLASH_DEFAULT_URL + '")';
        el.classList.remove('tb-bg-custom');
    };
    probe.src = '/backgrounds/' + SPLASH_BG_NAME + '?t=' + stamp;
}

function splashHeaders(json) {
    try {
        const ctx = getContext();
        return json ? ctx.getRequestHeaders() : ctx.getRequestHeaders({ omitContentType: true });
    } catch {
        return {};
    }
}

async function uploadBgBlob(blob, name) {
    const fd = new FormData();
    fd.append('avatar', blob, name);
    const res = await fetch('/api/backgrounds/upload', {
        method: 'POST',
        headers: splashHeaders(false),
        body: fd,
        cache: 'no-cache',
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
}


/* ---------- 角色编辑页：开场白内联左右滑动 ---------- */
/* 读取角色编辑当前 chid：ST 用 jQuery.data 存，不一定在 data-* 属性上 */
function greetingChid() {
    const btn = document.querySelector('.open_alternate_greetings');
    if (!btn) return undefined;
    if (btn.dataset && btn.dataset.chid !== undefined) return btn.dataset.chid;
    try {
        if (window.jQuery) {
            const v = window.jQuery(btn).data('chid');
            if (v !== undefined) return v;
        }
    } catch { /* ignore */ }
    return undefined;
}

/* 临时诊断标签：确认新代码是否真的在跑 */
function tbGreetBadge(text, ok) {
    try {
        if (tbGreetBadge._last === text && Date.now() - (tbGreetBadge._at || 0) < 6000) return;
        tbGreetBadge._last = text;
        tbGreetBadge._at = Date.now();
        let el = document.getElementById('tb-greet-badge');
        if (!el) {
            el = document.createElement('div');
            el.id = 'tb-greet-badge';
            el.style.cssText = 'position:fixed;left:12px;bottom:96px;z-index:99999;padding:5px 10px;border-radius:12px;font-size:11px;color:#fff;pointer-events:none;opacity:.92;box-shadow:0 2px 8px rgba(0,0,0,.2);';
            document.body.appendChild(el);
        }
        el.style.background = ok ? 'rgba(201,122,152,.92)' : 'rgba(190,60,70,.95)';
        el.textContent = text;
        clearTimeout(tbGreetBadge._t);
        tbGreetBadge._t = setTimeout(() => { try { el.remove(); } catch { /* ignore */ } }, 5000);
    } catch { /* ignore */ }
}

function bootInlineGreetings() {
    const ensure = () => {
        try {
            const pop = document.getElementById('character_popup');
            if (!pop) return;
            const popVisible = getComputedStyle(pop).display !== 'none' && pop.getBoundingClientRect().width > 0;
            if (!popVisible) return;
            const wrapper = document.getElementById('firstMessageWrapper');
            const ta = document.getElementById('firstmessage_textarea');
            const btn = document.querySelector('.open_alternate_greetings');
            if (!wrapper || !ta || !btn) return;

            let chid = greetingChid();
            const nameEl = document.getElementById('character_popup-button-h3');
            const popName = nameEl ? nameEl.textContent.trim() : '';
            const ctx = getContext();
            if ((chid === undefined || chid === null || chid === '') && popName && popName !== 'Create character') {
                const list = ctx.characters || [];
                const idx = list.findIndex((c) => c && c.name === popName);
                if (idx >= 0) chid = idx;
            }
            if (chid === undefined || chid === null || chid === '') return;

            const data = ctx.characters && ctx.characters[chid] && ctx.characters[chid].data;
            if (!data) return;
            if (!Array.isArray(data.alternate_greetings)) data.alternate_greetings = [];
            const arr = data.alternate_greetings;

            let root = document.getElementById('tb-inline-greet');
            if (!root) {
                root = document.createElement('div');
                root.id = 'tb-inline-greet';
                root.innerHTML =
                    '<div class="tb-inline-track"></div>' +
                    '<div class="tb-inline-bar"><div class="tb-inline-thumb"></div></div>';
                const title = document.getElementById('first_message_div');
                if (title && title.parentElement === wrapper) wrapper.insertBefore(root, title.nextSibling);
                else wrapper.appendChild(root);

                const track = root.querySelector('.tb-inline-track');
                const bar = root.querySelector('.tb-inline-bar');
                const thumb = root.querySelector('.tb-inline-thumb');

                const sync = () => {
                    const max = track.scrollWidth - track.clientWidth;
                    const barW = bar.clientWidth;
                    const thW = max > 0 ? Math.max(36, Math.round(barW * (track.clientWidth / track.scrollWidth))) : barW;
                    thumb.style.width = thW + 'px';
                    const ratio = max > 0 ? track.scrollLeft / max : 0;
                    thumb.style.transform = 'translateX(' + Math.round(ratio * Math.max(0, barW - thW)) + 'px)';
                };
                root._tbSync = sync;
                track.addEventListener('scroll', () => {
                    sync();
                    if (root._tbPaintWindow) {
                        if (root._tbRaf) cancelAnimationFrame(root._tbRaf);
                        root._tbRaf = requestAnimationFrame(() => root._tbPaintWindow());
                    }
                });

                thumb.addEventListener('pointerdown', (e) => {
                    e.preventDefault();
                    thumb.setPointerCapture(e.pointerId);
                    const startX = e.clientX;
                    const startScroll = track.scrollLeft;
                    const max = track.scrollWidth - track.clientWidth;
                    const barW = bar.clientWidth;
                    const thW = thumb.offsetWidth;
                    const move = (ev) => {
                        if (max <= 0 || barW - thW <= 0) return;
                        track.scrollLeft = startScroll + (max / (barW - thW)) * (ev.clientX - startX);
                    };
                    const up = () => {
                        thumb.removeEventListener('pointermove', move);
                        thumb.removeEventListener('pointerup', up);
                        thumb.removeEventListener('pointercancel', up);
                    };
                    thumb.addEventListener('pointermove', move);
                    thumb.addEventListener('pointerup', up);
                    thumb.addEventListener('pointercancel', up);
                });

                bar.addEventListener('pointerdown', (e) => {
                    if (e.target === thumb) return;
                    const rect = bar.getBoundingClientRect();
                    const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
                    track.scrollLeft = (track.scrollWidth - track.clientWidth) * ratio;
                });

                const onResize = () => sync();
                window.addEventListener('resize', onResize);
                onCleanup(() => window.removeEventListener('resize', onResize));
            }

            const track = root.querySelector('.tb-inline-track');
            let first = track.querySelector('.tb-inline-slide[data-kind="first"]');
            if (!first) {
                first = document.createElement('div');
                first.className = 'tb-inline-slide';
                first.dataset.kind = 'first';
                track.insertBefore(first, track.firstChild);
            }
            if (ta.parentElement !== first) first.appendChild(ta);

            const buildSlide = (i) => {
                const slide = document.createElement('div');
                slide.className = 'tb-inline-slide';
                slide.dataset.alt = String(i);
                const head = document.createElement('div');
                head.className = 'tb-inline-head';
                const label = document.createElement('span');
                label.textContent = '开场白 #' + (i + 1);
                const del = document.createElement('span');
                del.className = 'tb-inline-del';
                del.textContent = '删除';
                del.addEventListener('click', () => {
                    arr.splice(i, 1);
                    root.dataset.count = String(arr.length);
                    rebuild();
                });
                head.appendChild(label);
                head.appendChild(del);
                slide.appendChild(head);
                const area = document.createElement('textarea');
                area.className = 'text_pole textarea_compact alternate_greeting_text tb-inline-alt';
                area.setAttribute('name', 'alternate_greetings');
                area.value = arr[i] || '';
                area.addEventListener('input', () => { arr[i] = area.value; });
                slide.appendChild(area);
                return slide;
            };

            const placeholder = (i) => {
                const slide = document.createElement('div');
                slide.className = 'tb-inline-slide';
                slide.dataset.alt = String(i);
                slide.dataset.ph = '1';
                const head = document.createElement('div');
                head.className = 'tb-inline-head';
                const label = document.createElement('span');
                label.textContent = '开场白 #' + (i + 1);
                head.appendChild(label);
                slide.appendChild(head);
                return slide;
            };

            const paintWindow = () => {
                const w = track.clientWidth || 1;
                const active = Math.round(track.scrollLeft / w);
                const lo = Math.max(0, active - 1);
                const hi = Math.min(arr.length - 1, active + 1);
                track.querySelectorAll('.tb-inline-slide[data-alt]').forEach((slide) => {
                    const i = Number(slide.dataset.alt);
                    const shouldPaint = i >= lo && i <= hi;
                    if (shouldPaint && slide.dataset.ph === '1') {
                        const nu = buildSlide(i);
                        slide.replaceWith(nu);
                    }
                });
            };
            root._tbPaintWindow = paintWindow;

            const rebuild = () => {
                track.querySelectorAll('.tb-inline-slide[data-alt], .tb-inline-add-slide').forEach((el) => el.remove());
                for (let i = 0; i < arr.length; i++) {
                    track.appendChild(i < 2 ? buildSlide(i) : placeholder(i));
                }
                const addSlide = document.createElement('div');
                addSlide.className = 'tb-inline-slide tb-inline-add-slide';
                const addBtn = document.createElement('div');
                addBtn.className = 'menu_button tb-inline-add';
                addBtn.textContent = '+ 添加开场白';
                addBtn.addEventListener('click', () => {
                    arr.push('');
                    root.dataset.count = String(arr.length);
                    rebuild();
                });
                addSlide.appendChild(addBtn);
                track.appendChild(addSlide);
                requestAnimationFrame(() => root._tbSync && root._tbSync());
            };

            if (root.dataset.chid !== String(chid) || root.dataset.count !== String(arr.length)) {
                root.dataset.chid = String(chid);
                root.dataset.count = String(arr.length);
                rebuild();
            } else {
                paintWindow();
            }

            if (root.dataset.badgeShown !== '1') {
                root.dataset.badgeShown = '1';
                tbGreetBadge('开场白滑动已启用 · v' + VERSION, true);
            }
            btn.style.display = 'none';
            requestAnimationFrame(() => root._tbSync && root._tbSync());
        } catch (err) {
            console.warn('[TopBar Sync] inline greetings failed', err);
            tbGreetBadge('开场白增强失败：' + (err && err.message ? err.message : err), false);
        }
    };

    ensure();
    const timer = setInterval(ensure, 800);
    onCleanup(() => clearInterval(timer));
}

/* ---------- 其他开场白：横向滑动卡片 ---------- */
function upgradeGreetingPopup(list) {
    if (!list || list.dataset.tbCarousel) return;
    if (!list.parentElement || list.getBoundingClientRect().width === 0) return;
    list.dataset.tbCarousel = '1';
    list.classList.add('tb-greet-carousel');

    if (!list.querySelector('.tb-first-greeting')) {
        const src = document.getElementById('firstmessage_textarea');
        const chid = greetingChid();
        const ctx = getContext();
        let firstValue = src && typeof src.value === 'string' ? src.value : '';
        if (!firstValue && chid !== undefined && ctx.characters && ctx.characters[chid]) {
            firstValue = (ctx.characters[chid].data && ctx.characters[chid].data.first_mes) || '';
        }
        const block = document.createElement('div');
        block.className = 'alternate_greeting tb-first-greeting';
        block.innerHTML =
            '<details open>' +
            '<summary><div class="title_restorable gap5px"><div class="flex-container alignItemsCenter"><strong>第一条消息</strong></div></div></summary>' +
            '<textarea class="text_pole textarea_compact tb-first-text mdHotkeys" rows="12"></textarea>' +
            '</details>';
        const ta = block.querySelector('textarea');
        ta.value = firstValue;
        ta.addEventListener('input', () => {
            if (src) {
                src.value = ta.value;
                src.dispatchEvent(new Event('input', { bubbles: true }));
            }
            if (chid !== undefined && ctx.characters && ctx.characters[chid] && ctx.characters[chid].data) {
                ctx.characters[chid].data.first_mes = ta.value;
            }
        });
        list.prepend(block);
        // 有些流程里第一条消息是弹窗打开后才填进输入框的，补一次
        setTimeout(() => {
            if (!ta.value && src && src.value) ta.value = src.value;
        }, 200);
    }

    let dots = list.parentElement.querySelector('.tb-greet-dots');
    if (!dots) {
        dots = document.createElement('div');
        dots.className = 'tb-greet-dots';
        list.parentElement.insertBefore(dots, list.nextSibling);
    }

    const cards = () => [...list.querySelectorAll('.alternate_greeting')];
    const paint = () => {
        const all = cards();
        const width = list.clientWidth || 1;
        const active = Math.round(list.scrollLeft / width);
        dots.innerHTML = '';
        all.forEach((card, i) => {
            const dot = document.createElement('span');
            dot.className = 'tb-greet-dot' + (i === active ? ' active' : '');
            dot.addEventListener('click', () => card.scrollIntoView({ inline: 'center', behavior: 'smooth' }));
            dots.appendChild(dot);
        });
    };

    if (!list.dataset.tbDotsBound) {
        list.dataset.tbDotsBound = '1';
        list.addEventListener('scroll', () => {
            const width = list.clientWidth || 1;
            const active = Math.round(list.scrollLeft / width);
            [...dots.children].forEach((d, i) => d.classList.toggle('active', i === active));
        });
        const mo = new MutationObserver(paint);
        mo.observe(list, { childList: true });
        onCleanup(() => mo.disconnect());
    }
    paint();
}

function bootGreetingCarousel() {
    const tryUpgrade = () => {
        document.querySelectorAll('.alternate_greetings_list').forEach(upgradeGreetingPopup);
    };
    tryUpgrade();
    const mo = new MutationObserver(tryUpgrade);
    mo.observe(document.body, { childList: true, subtree: true });
    onCleanup(() => mo.disconnect());
}
/* ---------- 顶栏挂件：可替换 + 摆动 ---------- */
const CHARM_BG_NAME = 'tb-topbar-charm.png';

function ensureCharmEl() {
    const bar = document.getElementById('top-bar');
    if (!bar) return null;
    let el = document.getElementById('tb-charm');
    if (!el) {
        el = document.createElement('div');
        el.id = 'tb-charm';
        bar.appendChild(el);
        onCleanup(() => el.remove());
    }
    return el;
}

function setCharmVar(url) {
    const root = document.documentElement;
    const el = ensureCharmEl();
    if (url) {
        root.style.setProperty('--tb-charm-image', 'url("' + url + '")');
        if (el) el.style.setProperty('--tb-charm-image', 'url("' + url + '")');
    } else {
        root.style.removeProperty('--tb-charm-image');
        if (el) el.style.removeProperty('--tb-charm-image');
    }
}

function refreshCharm() {
    const stamp = Date.now();
    const probe = new Image();
    probe.onload = () => setCharmVar('/backgrounds/' + CHARM_BG_NAME + '?t=' + stamp);
    probe.onerror = () => setCharmVar(null);
    probe.src = '/backgrounds/' + CHARM_BG_NAME + '?t=' + stamp;
}

function paintCharmPreview() {
    const el = document.getElementById('tb-charm-preview');
    if (!el) return;
    const stamp = Date.now();
    const probe = new Image();
    probe.onload = () => { el.style.backgroundImage = 'url("/backgrounds/' + CHARM_BG_NAME + '?t=' + stamp + '")'; el.classList.add('tb-bg-custom'); };
    probe.onerror = () => { el.style.backgroundImage = 'none'; el.classList.remove('tb-bg-custom'); };
    probe.src = '/backgrounds/' + CHARM_BG_NAME + '?t=' + stamp;
}

function charmRowHtml() {
    return '<div class="tb-bg-row">' +
        '<div class="tb-bg-title">顶栏挂件</div>' +
        '<div class="tb-bg-preview" id="tb-charm-preview"></div>' +
        '<div class="tb-bg-url-row">' +
        '<input type="text" class="text_pole tb-bg-url" id="tb-charm-url" placeholder="粘贴图片链接后回车（建议透明 PNG）">' +
        '<div class="menu_button tb-bg-btn" id="tb-charm-apply">应用</div>' +
        '</div>' +
        '<div class="tb-bg-actions">' +
        '<div class="menu_button tb-bg-btn" id="tb-charm-pick">本地图片</div>' +
        '<div class="menu_button tb-bg-btn" id="tb-charm-reset">恢复默认</div>' +
        '</div>' +
        '<input type="file" accept="image/*" id="tb-charm-file" style="display:none">' +
        '</div>';
}

function bindCharmRow() {
    const pick = document.getElementById('tb-charm-pick');
    const file = document.getElementById('tb-charm-file');
    const apply = document.getElementById('tb-charm-apply');
    const reset = document.getElementById('tb-charm-reset');
    const url = document.getElementById('tb-charm-url');
    if (!pick || !file || !apply || !reset || !url || pick.dataset.bound) return;
    pick.dataset.bound = '1';

    pick.addEventListener('click', () => { file.value = ''; file.click(); });
    file.addEventListener('change', async () => {
        const f = file.files && file.files[0];
        if (!f) return;
        try {
            const dataUrl = await fileToCompressedDataUrl(f);
            const blob = await (await fetch(dataUrl)).blob();
            await uploadBgBlob(blob, CHARM_BG_NAME);
            refreshCharm();
            paintCharmPreview();
            if (window.toastr) toastr.success('顶栏挂件已更新');
        } catch (err) {
            console.warn('[TopBar Sync] charm upload failed', err);
            if (window.toastr) toastr.error('挂件上传失败');
        }
    });
    apply.addEventListener('click', async () => {
        const value = url.value.trim();
        if (!value) return;
        try {
            const res = await fetch(value, { cache: 'no-cache' });
            if (!res.ok) throw new Error('HTTP ' + res.status);
            const blob = await res.blob();
            if (!blob.type || !blob.type.startsWith('image/')) throw new Error('not an image');
            await uploadBgBlob(blob, CHARM_BG_NAME);
            refreshCharm();
            paintCharmPreview();
            if (window.toastr) toastr.success('顶栏挂件已更新');
        } catch (err) {
            console.warn('[TopBar Sync] charm url failed', err);
            if (window.toastr) toastr.error('链接读取失败（防盗链或跨域），先存到手机再用「本地图片」');
        }
    });
    reset.addEventListener('click', async () => {
        try {
            await fetch('/api/backgrounds/delete', {
                method: 'POST',
                headers: splashHeaders(true),
                body: JSON.stringify({ bg: CHARM_BG_NAME }),
            });
        } catch (err) {
            console.warn('[TopBar Sync] charm reset failed', err);
        }
        refreshCharm();
        paintCharmPreview();
        if (window.toastr) toastr.info('已移除顶栏挂件');
    });
    paintCharmPreview();
}

/* ---------- 欢迎页图标：默认扩展内置，可替换 ---------- */
const WICON_BG_NAME = 'tb-welcome-icon.jpg';
const WICON_DEFAULT_URL = '/scripts/extensions/third-party/ST-TopBarSync/welcome-icon.jpg';

function welcomeIconRowHtml() {
    return '<div class="tb-bg-row">' +
        '<div class="tb-bg-title">欢迎页图标</div>' +
        '<div class="tb-bg-preview" id="tb-wicon-preview"></div>' +
        '<div class="tb-bg-url-row">' +
        '<input type="text" class="text_pole tb-bg-url" id="tb-wicon-url" placeholder="粘贴图片链接后回车">' +
        '<div class="menu_button tb-bg-btn" id="tb-wicon-apply">应用</div>' +
        '</div>' +
        '<div class="tb-bg-actions">' +
        '<div class="menu_button tb-bg-btn" id="tb-wicon-pick">本地图片</div>' +
        '<div class="menu_button tb-bg-btn" id="tb-wicon-reset">恢复默认</div>' +
        '</div>' +
        '<input type="file" accept="image/*" id="tb-wicon-file" style="display:none">' +
        '</div>';
}

function setWelcomeIconVar(url) {
    const root = document.documentElement;
    if (url) root.style.setProperty('--tb-welcome-icon', 'url("' + url + '")');
    else root.style.removeProperty('--tb-welcome-icon');
}

function refreshWelcomeIcon() {
    const stamp = Date.now();
    const probe = new Image();
    probe.onload = () => setWelcomeIconVar('/backgrounds/' + WICON_BG_NAME + '?t=' + stamp);
    probe.onerror = () => setWelcomeIconVar(null);
    probe.src = '/backgrounds/' + WICON_BG_NAME + '?t=' + stamp;
}

function paintWelcomeIconPreview() {
    const el = document.getElementById('tb-wicon-preview');
    if (!el) return;
    const stamp = Date.now();
    const probe = new Image();
    probe.onload = () => {
        el.style.backgroundImage = 'url("/backgrounds/' + WICON_BG_NAME + '?t=' + stamp + '")';
        el.classList.add('tb-bg-custom');
    };
    probe.onerror = () => {
        el.style.backgroundImage = 'url("' + WICON_DEFAULT_URL + '")';
        el.classList.remove('tb-bg-custom');
    };
    probe.src = '/backgrounds/' + WICON_BG_NAME + '?t=' + stamp;
}

function bindWelcomeIconRow() {
    const pick = document.getElementById('tb-wicon-pick');
    const file = document.getElementById('tb-wicon-file');
    const apply = document.getElementById('tb-wicon-apply');
    const reset = document.getElementById('tb-wicon-reset');
    const url = document.getElementById('tb-wicon-url');
    if (!pick || !file || !apply || !reset || !url || pick.dataset.bound) return;
    pick.dataset.bound = '1';

    pick.addEventListener('click', () => {
        file.value = '';
        file.click();
    });
    file.addEventListener('change', async () => {
        const f = file.files && file.files[0];
        if (!f) return;
        try {
            const dataUrl = await fileToCompressedDataUrl(f);
            const blob = await (await fetch(dataUrl)).blob();
            await uploadBgBlob(blob, WICON_BG_NAME);
            refreshWelcomeIcon();
            paintWelcomeIconPreview();
            if (window.toastr) toastr.success('欢迎页图标已更新');
        } catch (err) {
            console.warn('[TopBar Sync] welcome icon upload failed', err);
            if (window.toastr) toastr.error('图标上传失败');
        }
    });
    apply.addEventListener('click', async () => {
        const value = url.value.trim();
        if (!value) return;
        try {
            const res = await fetch(value, { cache: 'no-cache' });
            if (!res.ok) throw new Error('HTTP ' + res.status);
            const blob = await res.blob();
            if (!blob.type || !blob.type.startsWith('image/')) throw new Error('not an image');
            await uploadBgBlob(blob, WICON_BG_NAME);
            refreshWelcomeIcon();
            paintWelcomeIconPreview();
            if (window.toastr) toastr.success('欢迎页图标已更新');
        } catch (err) {
            console.warn('[TopBar Sync] welcome icon url failed', err);
            if (window.toastr) toastr.error('链接读取失败（防盗链或跨域），先存到手机再用「本地图片」');
        }
    });
    reset.addEventListener('click', async () => {
        try {
            await fetch('/api/backgrounds/delete', {
                method: 'POST',
                headers: splashHeaders(true),
                body: JSON.stringify({ bg: WICON_BG_NAME }),
            });
        } catch (err) {
            console.warn('[TopBar Sync] welcome icon reset failed', err);
        }
        refreshWelcomeIcon();
        paintWelcomeIconPreview();
        if (window.toastr) toastr.info('已恢复默认图标');
    });
    paintWelcomeIconPreview();
}

function bindSplashRow() {
    const pick = document.getElementById('tb-splash-pick');
    const file = document.getElementById('tb-splash-file');
    const apply = document.getElementById('tb-splash-apply');
    const reset = document.getElementById('tb-splash-reset');
    const url = document.getElementById('tb-splash-url');
    if (!pick || !file || !apply || !reset || !url || pick.dataset.bound) return;
    pick.dataset.bound = '1';

    pick.addEventListener('click', () => {
        file.value = '';
        file.click();
    });
    file.addEventListener('change', async () => {
        const f = file.files && file.files[0];
        if (!f) return;
        try {
            const dataUrl = await fileToCompressedDataUrl(f);
            const blob = await (await fetch(dataUrl)).blob();
            await uploadBgBlob(blob, SPLASH_BG_NAME);
            paintSplashPreview();
            if (window.toastr) toastr.success('开场壁纸已更新，刷新生效');
        } catch (err) {
            console.warn('[TopBar Sync] splash upload failed', err);
            if (window.toastr) toastr.error('开场壁纸上传失败');
        }
    });
    apply.addEventListener('click', async () => {
        const value = url.value.trim();
        if (!value) return;
        try {
            const res = await fetch(value, { cache: 'no-cache' });
            if (!res.ok) throw new Error('HTTP ' + res.status);
            const blob = await res.blob();
            if (!blob.type || !blob.type.startsWith('image/')) throw new Error('not an image');
            await uploadBgBlob(blob, SPLASH_BG_NAME);
            paintSplashPreview();
            if (window.toastr) toastr.success('开场壁纸已更新，刷新生效');
        } catch (err) {
            console.warn('[TopBar Sync] splash url failed', err);
            if (window.toastr) toastr.error('链接读取失败（防盗链或跨域），先存到手机再用「本地图片」');
        }
    });
    reset.addEventListener('click', async () => {
        try {
            await fetch('/api/backgrounds/delete', {
                method: 'POST',
                headers: splashHeaders(true),
                body: JSON.stringify({ bg: SPLASH_BG_NAME }),
            });
        } catch (err) {
            console.warn('[TopBar Sync] splash reset failed', err);
        }
        paintSplashPreview();
        if (window.toastr) toastr.info('已恢复默认开场壁纸，刷新生效');
    });
    paintSplashPreview();
}

function ensureBgPanel() {
    if (document.getElementById('tb-bg-drawer')) return true;
    const host = document.getElementById('extensions_settings2') || document.getElementById('extensions_settings');
    if (!host) return false;
    const wrap = document.createElement('div');
    wrap.className = 'inline-drawer';
    wrap.id = 'tb-bg-drawer';
    wrap.innerHTML =
        '<div class="inline-drawer-toggle inline-drawer-header">' +
        '<b>TopBar Sync 设置 · 壁纸</b>' +
        '<div class="inline-drawer-icon fa-solid fa-circle-chevron-down ui-draggable-handle"></div>' +
        '</div>' +
        '<div class="inline-drawer-content">' +
        splashRowHtml() +
        welcomeIconRowHtml() +
        charmRowHtml() +
        bgRowHtml('char', '角色消息背景') +
        bgRowHtml('user', '用户消息背景') +
        '<small class="tb-bg-hint">v' + VERSION + ' · 头像后面那张图。可粘贴图片链接，或从手机选本地图片（自动压缩）；「恢复默认」用回内置图。</small>' +
        '</div>';
    host.appendChild(wrap);

    bindSplashRow();
    bindWelcomeIconRow();
    bindCharmRow();
    refreshCharm();
    refreshWelcomeIcon();
    for (const kind of ['char', 'user']) {
        bindBgRow(kind);
        const v = readBg(kind);
        const input = document.getElementById('tb-bg-url-' + kind);
        if (input && v && !v.startsWith('data:')) input.value = v;
        paintPreview(kind);
    }
    return true;
}

function bootBgPanel(retries = 0) {
    if (ensureBgPanel()) return;
    if (retries > 40) return;
    setTimeout(() => bootBgPanel(retries + 1), 500);
}


/* ---------- 滚动到底部 / 新消息提示 ---------- */
const SCROLL_BTN_ID = 'tb-scroll-bottom';
let unreadCount = 0;

function getChatElement() {
    return document.getElementById('chat');
}

function isChatAtBottom() {
    const el = getChatElement();
    if (!el) return true;
    return el.scrollHeight - el.scrollTop - el.clientHeight <= 80;
}

function paintScrollButton() {
    const btn = document.getElementById(SCROLL_BTN_ID);
    if (!btn) return;
    btn.classList.toggle('tb-visible', !isChatAtBottom());
    const badge = btn.querySelector('.tb-unread');
    if (badge) {
        badge.textContent = unreadCount > 99 ? '99+' : String(unreadCount);
        badge.classList.toggle('tb-show', unreadCount > 0);
    }
}

function resetUnread() {
    unreadCount = 0;
    paintScrollButton();
}

function onNewMessage() {
    if (isChatAtBottom()) return;
    unreadCount += 1;
    paintScrollButton();
}

function scrollChatToBottom() {
    const el = getChatElement();
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
    resetUnread();
}

function ensureScrollButton() {
    if (document.getElementById(SCROLL_BTN_ID)) return true;
    const btn = document.createElement('div');
    btn.id = SCROLL_BTN_ID;
    btn.setAttribute('role', 'button');
    btn.setAttribute('aria-label', '滚动到底部');
    btn.innerHTML =
        '<div class="tb-unread">0</div>' +
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"></polyline></svg>';
    btn.addEventListener('click', scrollChatToBottom);
    document.body.appendChild(btn);

    const chat = getChatElement();
    if (chat) {
        chat.addEventListener('scroll', () => {
            if (isChatAtBottom()) unreadCount = 0;
            paintScrollButton();
        }, { passive: true });
    }
    paintScrollButton();
    return true;
}

function bootScrollButton(retries = 0) {
    if (ensureScrollButton()) return;
    if (retries > 40) return;
    setTimeout(() => bootScrollButton(retries + 1), 500);
}


/* ---------- 角色列表：封面改用原图 + 预加载（96×144 缩略图放大必糊） ---------- */
const coverPreload = new Map();

function coverFileFromImg(img) {
    const src = img.getAttribute('src') || '';
    const m = /\/thumbnail\?type=avatar&file=([^&"')]+)/.exec(src);
    return m ? decodeURIComponent(m[1]) : '';
}

function preloadCover(file) {
    if (!file || coverPreload.has(file)) return;
    const im = new Image();
    im.decoding = 'async';
    im.src = '/characters/' + encodeURIComponent(file);
    coverPreload.set(file, im);
    if (coverPreload.size > CONFIG.coverPrefetch) {
        const oldest = coverPreload.keys().next().value;
        coverPreload.delete(oldest);
    }
}

function prefetchCovers(attempt = 0) {
    const ctx = getContext();
    const list = Array.isArray(ctx.characters) ? ctx.characters : [];
    if (!list.length && attempt < 10) {
        setTimeout(() => prefetchCovers(attempt + 1), 800);
        return;
    }
    list.slice(0, CONFIG.coverPrefetch).forEach((ch, i) => {
        const file = ch && ch.avatar;
        if (!file) return;
        if (i < Math.min(9, CONFIG.coverPrefetch)) preloadCover(file);
        else setTimeout(() => preloadCover(file), 400 + i * 120);
    });
}

function upgradeCover(img) {
    if (!img) return;
    const file = coverFileFromImg(img);
    if (!file) return;
    const target = '/characters/' + encodeURIComponent(file);
    if (img.dataset.tbHires === target) return;
    img.dataset.tbHires = target;
    const thumb = img.getAttribute('src') || '';
    img.loading = 'lazy';
    img.decoding = 'async';
    img.addEventListener('error', function onError() {
        img.removeEventListener('error', onError);
        if (thumb && img.getAttribute('src') !== thumb) img.src = thumb;
    });
    preloadCover(file);
    img.src = target;
}

function decorateCharNames() {
    const ctx = getContext();
    const block = document.getElementById('rm_print_characters_block');
    if (!block) return;
    block.querySelectorAll('.character_select').forEach((card) => {
        const chid = card.getAttribute('chid');
        let name = '';
        if (chid !== null && ctx.characters && ctx.characters[chid]) {
            name = ctx.characters[chid].name || '';
        }
        if (!name) {
            const el = card.querySelector('.ch_name');
            name = (el && el.textContent ? el.textContent : '').trim();
        }
        if (!name) return;
        const chars = Array.from(name);
        const maxChars = CONFIG.nameMaxChars;
        const short = chars.length > maxChars ? chars.slice(0, maxChars).join('') + '…' : name;
        if (card.dataset.tbName !== short) card.dataset.tbName = short;
    });
}

function scanCovers() {
    if (!document.body.classList.contains('charListGrid')) return;
    const block = document.getElementById('rm_print_characters_block');
    if (!block) return;
    block.querySelectorAll('img').forEach(upgradeCover);
    decorateCharNames();
}

function bootCovers(retries = 0) {
    const block = document.getElementById('rm_print_characters_block');
    if (!block) {
        if (retries < 60) setTimeout(() => bootCovers(retries + 1), 500);
        return;
    }
    if (!bootCovers.watching) {
        bootCovers.watching = true;
        // 连 src 变化一起观察：ST 先塞缩略图再改 src 时，能在同一帧换成原图
        new MutationObserver(() => scanCovers()).observe(block, {
            childList: true,
            subtree: true,
            attributes: true,
            attributeFilter: ['src'],
        });
        const panel = document.getElementById('right-nav-panel');
        if (panel) {
            new MutationObserver(() => scanCovers()).observe(panel, {
                attributes: true,
                attributeFilter: ['class'],
            });
        }
    }
    scanCovers();
}


/* ---------- 用户设定：卡片化 + 原图（与角色列表同一套） ---------- */
const personaPreload = new Map();

function personaFileFromImg(img) {
    const src = img.getAttribute('src') || '';
    const m = /\/thumbnail\?type=persona&file=([^&"')]+)/.exec(src);
    return m ? decodeURIComponent(m[1]) : '';
}

function personaOriginalUrl(file) {
    return '/User%20Avatars/' + encodeURIComponent(file);
}

function preloadPersona(file) {
    if (!file || personaPreload.has(file)) return;
    const im = new Image();
    im.decoding = 'async';
    im.src = personaOriginalUrl(file);
    personaPreload.set(file, im);
    if (personaPreload.size > CONFIG.personaPrefetch) {
        const oldest = personaPreload.keys().next().value;
        personaPreload.delete(oldest);
    }
}

function prefetchPersonas(attempt = 0) {
    const ctx = getContext();
    const map = (ctx.power_user && ctx.power_user.personas) || {};
    const files = Object.keys(map);
    if (!files.length && attempt < 10) {
        setTimeout(() => prefetchPersonas(attempt + 1), 800);
        return;
    }
    files.slice(0, CONFIG.personaPrefetch).forEach((file, i) => {
        if (i < 9) preloadPersona(file);
        else setTimeout(() => preloadPersona(file), 400 + i * 100);
    });
}

function upgradePersona(img) {
    if (!img) return;
    const file = personaFileFromImg(img);
    if (!file) return;
    const target = personaOriginalUrl(file);
    if (img.dataset.tbPersonaHires === target) return;
    img.dataset.tbPersonaHires = target;
    const thumb = img.getAttribute('src') || '';
    img.loading = 'lazy';
    img.decoding = 'async';
    img.addEventListener('error', function onError() {
        img.removeEventListener('error', onError);
        if (thumb && img.getAttribute('src') !== thumb) img.src = thumb;
    });
    preloadPersona(file);
    img.src = target;
}

function scanPersonas() {
    const block = document.getElementById('user_avatar_block');
    if (!block) return;
    block.querySelectorAll('.avatar img').forEach(upgradePersona);
}

function ensurePersonaGridClass() {
    const block = document.getElementById('user_avatar_block');
    if (block && !block.classList.contains('gridView')) block.classList.add('gridView');
}

function bindPersonaDetail() {
    const block = document.getElementById('persona-management-block');
    if (!block) return;
    const right = block.querySelector('.persona_management_right_column');
    if (right && !document.getElementById('tb-persona-back')) {
        const back = document.createElement('div');
        back.id = 'tb-persona-back';
        back.className = 'menu_button';
        back.innerHTML = '<i class="fa-solid fa-chevron-left"></i><span>返回列表</span>';
        back.addEventListener('click', () => {
            block.classList.remove('tb-persona-detail');
            const mgmt = document.getElementById('PersonaManagement');
            if (mgmt) mgmt.scrollTop = 0;
        });
        right.prepend(back);
    }
    if (!block.dataset.tbDetailBound) {
        block.dataset.tbDetailBound = '1';
        block.addEventListener('click', (e) => {
            const card = e.target.closest('#user_avatar_block .avatar-container');
            if (!card) return;
            block.classList.add('tb-persona-detail');
            const mgmt = document.getElementById('PersonaManagement');
            if (mgmt) mgmt.scrollTop = 0;
        });
    }
}

function bootPersonas(retries = 0) {
    const block = document.getElementById('user_avatar_block');
    if (!block) {
        if (retries < 60) setTimeout(() => bootPersonas(retries + 1), 500);
        return;
    }
    ensurePersonaGridClass();
    bindPersonaDetail();
    if (!bootPersonas.watching) {
        bootPersonas.watching = true;
        new MutationObserver(() => {
            ensurePersonaGridClass();
            scanPersonas();
        }).observe(block, {
            childList: true,
            subtree: true,
            attributes: true,
            attributeFilter: ['src'],
        });
        const panel = document.getElementById('PersonaManagement');
        if (panel) {
            new MutationObserver(() => {
                ensurePersonaGridClass();
                bindPersonaDetail();
                scanPersonas();
                const open = panel.classList.contains('openDrawer');
                const block = document.getElementById('persona-management-block');
                if (open && !bootPersonas.wasOpen && block) {
                    block.classList.remove('tb-persona-detail');
                }
                bootPersonas.wasOpen = open;
            }).observe(panel, { attributes: true, attributeFilter: ['class'] });
        }
    }
    scanPersonas();
}

function safe(label, fn) {
    try {
        fn();
    } catch (err) {
        console.warn('[TopBar Sync] ' + label + ' failed', err);
    }
}

jQuery(async () => {
    // 清掉旧版本（v2.x）可能残留的主题 / 风格 class
    document.body.classList.remove('tb-dark', 'tb-style-ios', 'tb-style-ins');

    safe('style', injectStyle);
    safe('message backgrounds', loadMessageBgs);
    safe('top bar sync', syncTopBar);
    safe('events', bindEvents);

    // 兜底：切换角色最终都会反映到名字变化上；顺便刷新回到底部按钮
    const syncTimer = setInterval(() => {
        safe('sync tick', () => {
            syncTopBar();
            paintScrollButton();
            scanCovers();
            ensurePersonaGridClass();
            scanPersonas();
        });
    }, CONFIG.syncIntervalMs);
    onCleanup(() => clearInterval(syncTimer));

    safe('top bar ui', bootTopBarUi);
    safe('settings panel', bootBgPanel);
    safe('scroll button', bootScrollButton);
    safe('cover upgrade', bootCovers);
    safe('cover prefetch', prefetchCovers);
    safe('persona cards', bootPersonas);
    safe('persona prefetch', prefetchPersonas);

    // 页面真正卸载时回收（bfcache 返回时不清理）
    window.addEventListener('pagehide', (event) => {
        if (!event.persisted) runCleanups();
    });

    // 方便在控制台排查：TopBarSync.version / TopBarSync.destroy()
    window.TopBarSync = { version: VERSION, destroy, scanCovers, scanPersonas };

    console.log('[TopBar Sync] loaded (v' + VERSION + ')');
});

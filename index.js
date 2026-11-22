// TopBar Sync extension for SillyTavern 1.19 (v1.0.2)
// 1) Keeps top bar avatar & name in sync with the active character card.
// 2) Two-step top bar interaction (body.tb-icons-on) driven by this extension.
// 3) Self-healing: injects the bundled TopBar v2 CSS and repairs power_user.custom_css
//    whenever another window / an old autosave overwrites it (the 11523-byte old build).
import { getContext } from '../../../st-context.js';

const TB_CSS = `/* ============================================================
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
  --tb-sub-text: "在昏黄其余昏黄大厅中不可思议的黑影挣扎扭动。";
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
`;

const MARKER = 'tb-icons-on';
const STYLE_ID = 'tb-ext-style';

function injectStyle() {
    let el = document.getElementById(STYLE_ID);
    if (!el) {
        el = document.createElement('style');
        el.id = STYLE_ID;
        document.head.appendChild(el);
    }
    el.textContent = TB_CSS;
    console.log('[TopBar Sync] CSS injected', TB_CSS.length, 'chars');
}

function healSettings() {
    try {
        const ctx = getContext();
        const pu = ctx.power_user;
        if (!pu) return;
        const css = pu.custom_css || '';
        if (css.includes(MARKER)) return;
        pu.custom_css = TB_CSS;
        if (typeof ctx.saveSettingsDebounced === 'function') {
            ctx.saveSettingsDebounced();
        }
        console.log('[TopBar Sync] custom_css healed ->', TB_CSS.length, 'chars');
    } catch (err) {
        console.warn('[TopBar Sync] heal failed', err);
    }
}

const AVATAR_VAR = '--tb-avatar-src';
const NAME_VAR = '--tb-name';

let lastKey = '';

function syncTopBar() {
    try {
        const ctx = getContext();
        const ch = ctx.characters?.[ctx.characterId];
        const name = (ctx.name2 || ch?.name || '').trim();
        const avatarFile = ch?.avatar || '';
        const key = `${name}|${avatarFile}`;
        if (key === lastKey && document.documentElement.style.getPropertyValue(NAME_VAR)) {
            return;
        }
        lastKey = key;
        const root = document.documentElement.style;
        if (avatarFile) {
            const url = `/thumbnail?type=avatar&file=${encodeURIComponent(avatarFile)}`;
            root.setProperty(AVATAR_VAR, `url("${url}")`);
        }
        if (name) {
            // CSS content: var(--tb-name) needs the value quoted to be a valid CSS string.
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
                es.on(et[key], syncTopBar);
            }
        }
    } catch (err) {
        console.warn('[TopBar Sync] bind failed', err);
    }
}

/* ---------- top bar two-step interaction ---------- */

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
    });
    setInterval(syncTopBarUi, 150);
    return true;
}

function bootTopBarUi(retries = 0) {
    if (bindTopBarUi()) return;
    if (retries > 40) return;
    setTimeout(() => bootTopBarUi(retries + 1), 500);
}

jQuery(async () => {
    injectStyle();
    healSettings();
    syncTopBar();
    bindEvents();
    // Light safety net: character switching via UI always ends up in a name change.
    setInterval(syncTopBar, 2000);
    bootTopBarUi();
    console.log('[TopBar Sync] loaded (v1.0.2)');
});

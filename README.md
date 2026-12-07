# 双轨日历 · Work & Life（iOS 主屏幕 PWA 应用）

极简苹果风「工作与生活双轨日历及 To-Do」iPhone 移动应用，**纯静态零构建**，支持离线使用、iPhone 灵动岛/底部安全区与深浅色模式适配，以及 **Google Calendar 双向同步** 和 **`.ics` 导入/导出**。

---

## 一、如何装进 iPhone 桌面（约 1 分钟，免费且永不过期）

iOS PWA 必须通过 **HTTPS 网址** 安装，推荐以下任意一种免费方式：

### 方式 1：Netlify Drop（最简单，30 秒完成）
1. 在电脑浏览器打开 [app.netlify.com/drop](https://app.netlify.com/drop)（免费注册/登录）。
2. 直接把整个 `worklife-ios-pwa` 文件夹拖进页面，等待几秒即生成专属 `https://xxx.netlify.app` 网址。

### 方式 2：Cloudflare Pages / Vercel / GitHub Pages
- 将本文件夹上传到 GitHub 仓库后开启 Pages，或直接上传到 Cloudflare Pages，即可获得免费 HTTPS 链接。

### 在 iPhone 上安装到主屏幕
1. 用 iPhone 自带的 **Safari 浏览器** 打开你的 HTTPS 网址。
2. 点击屏幕底部中间的 **「分享」按钮**（方框向上箭头）。
3. 向下滑动，点击 **「添加到主屏幕」** → 右上角 **「添加」**。
4. 桌面即出现专属「双轨日历」App 图标，点开即为无浏览器地址栏的全屏 iOS 应用，且支持离线访问。

---

## 二、开启 Google Calendar 双向同步（可选，免费）

如果你只想轻量互通，可以直接在 App 的 **「同步」Tab** 使用 **`.ics` 导入/导出**（零配置）。
若希望一键 **双向同步** Google Calendar（自动拉取近期日程、推送本地新增/修改/删除，并支持将工作和生活分别映射到两个谷歌日历），只需按以下步骤获取一个免费的个人 OAuth Client ID：

1. 打开 [Google Cloud Console](https://console.cloud.google.com/)，创建一个免费项目（例如 `WorkLifeCalendar`）。
2. 在左侧菜单 **API 和服务 → 库** 中搜索并启用 **Google Calendar API**。
3. 进入 **API 和服务 → OAuth 同意屏幕**：
   - 用户类型选择 **外部（External）**；
   - 填写应用名称后保存；
   - 在 **测试用户（Test users）** 中添加你自己的 Gmail 邮箱。
4. 进入 **API 和服务 → 凭据 → 创建凭据 → OAuth 客户端 ID**：
   - 应用类型选 **Web 应用**；
   - 在 **已获授权的 JavaScript 来源（Authorized JavaScript origins）** 中填入你的 PWA 部署域名（例如 `https://your-app.netlify.app`，末尾不带斜杠）。
5. 复制生成的 **客户端 ID**（形如 `xxxx.apps.googleusercontent.com`）。
6. 打开手机上的「双轨日历」→ 底部 **「同步」** Tab → 粘贴 Client ID → 点击 **「连接 Google 账号」** → **「立即双向同步」**。

---

## 三、目录结构

- `index.html` — iOS PWA 入口与底部 Tab / 弹窗结构
- `styles.css` — 苹果 HIG 风格移动端样式表（零外部依赖，支持浅色/深色自动切换与安全区适配）
- `app.js` — 今日聚焦、月/周双轨日历、待办清单、设置与本地持久化
- `google-sync.js` — Google Identity Services + Google Calendar API v3 客户端双向同步引擎
- `ics.js` — RFC 5545 `.ics` 日历导出与解析导入模块
- `manifest.webmanifest` & `sw.js` — PWA 配置清单与离线缓存 Service Worker
- `icons/` — 180×180（iOS 桌面图标）、192×192、512×512 高清 PNG 图标

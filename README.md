# 双轨日历 · Work & Life（iOS 主屏幕 PWA 应用）

极简苹果风「工作与生活双轨日历及 To-Do」iPhone 移动应用，托管于 GitHub Pages（零水印、永久免费），支持离线使用与 **Google Apps Script 极简云同步**（双向同步 Google Calendar + 自动备份全量数据到你自己的 Google Drive，换设备 1 秒平移）。

## 一、装进 iPhone 桌面
1. 用 iPhone **Safari** 打开你的 GitHub Pages 网址。
2. 点击底部「分享」→ **「添加到主屏幕」** →「添加」。

## 二、2 分钟开启 Google 日历双向同步与跨设备云漫游（免 Cloud Console）
1. 打开 [script.google.com](https://script.google.com)（使用你的 Gmail 登录）→ 点击 **「新项目」**。
2. 清空编辑器里的默认代码，将本项目 `google-apps-script/Code.gs` 中的完整代码粘贴进去。
3. 修改第 12 行 `SECRET_KEY`，改成你自己的私有访问口令（如 `MyCal2026!`），按 `Ctrl+S` 保存。
4. 点击右上角 **「部署 → 新建部署」**：
   - 类型选择 **「Web 应用」**
   - **执行身份** 选择 **「我」**
   - **谁可以访问** 选择 **「任何人」**
   - 点击 **「部署」**，按提示点击授权访问你自己的 Google 日历与云端硬盘（若出现「Google 尚未验证此应用」，点左下角「高级 → 转至未命名项目（不安全）」即可，因为这是你自己账号下的私有脚本）。
5. 复制生成的 `https://script.google.com/macros/s/.../exec` 网址，回到手机 App 底部 **「同步」** Tab，填入该网址与同一口令，点击 **「测试连接」** 和 **「立即双向同步」** 即可。

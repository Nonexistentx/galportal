# Galgame Jump

一个轻量、高性能的 Galgame 跨站跳转与资源直下油猴脚本，统一打通 **VNDB / 2DFan / KunGal / TouchGal / Hitomi**。

> 基于 GreasyFork 脚本 [VNDB & 2DFan 互连互通及 Hitomi 搜索 (#539412)](https://greasyfork.org/zh-CN/scripts/539412)（原著 `swordmitri`，MIT 协议）二次开发与全面重构。

## 主要功能

- **按需智能直达详情页**：页面加载零额外请求，仅在点击按钮时按需查询目标站接口；高置信度直接打开作品详情页，多候选弹出列表供选择，未命中自动回退搜索页。
- **日文原名自动检索**：在 KunGal / 2DFan 等中文标题页面跳转 TouchGal、2DFan、VNDB、Hitomi 时，自动提取或反查日文原名进行匹配，大幅提升命中率。
- **TouchGal 官方资源与网盘直下**：
  - 点击 `TouchGal` 旁的下载按钮（`↓`），后台静默解析官方推荐下载卡片（完整保留语言/平台 Tag，不抢占当前标签页焦点）；
  - 自动解析 `pan.touchgal.*` 资源盘并抓取签名直链，支持多文件直链自动拼成 **一行一个** 一键复制、直接推送到 **Rayburst** 本地接口，或浏览器逐个防漏下载。
- **2DFan / KunGal 实用增强**：
  - 详情页标题悬停自动选中、点击一键复制；
  - 2DFan 列表页（`/subjects`、`/lists/*` 等）每个作品标题后自动附加轻量 `Kun` 快捷跳转按钮。
- **深色模式 & Dark Reader 适配**：采用 CSS 变量双主题，自动适配各站原生深色主题及 Dark Reader。

## 安装与配置

1. 安装浏览器扩展 [Tampermonkey](https://www.tampermonkey.net/) 或 [Violentmonkey](https://violentmonkey.github.io/)。
2. 通过 SleazyFork 或直接点击本仓库的 [galgame-jump.user.js](./galgame-jump.user.js)（Raw 链接）安装脚本。

### 获取并配置 TouchGal API Token（推荐）

TouchGal 的智能直达详情页与社区资源列表需要个人开发者 Token（不填 Token 不影响其他站点跳转与标题复制）：

1. 访问 TouchGal 开发者平台：`https://developer.touchgal.com`，使用 TouchGal 账号登录。
2. 在控制台新建一个 API Token（形如 `tgal_live_...`，个人账户默认包含每分钟 60 次 / 每日 5,000 次免费额度）。
3. 点击浏览器右上角油猴图标 → **「设置 TouchGal API Token」** → 粘贴保存即可。

> 若刚切换至 `touchgal.pro` 且浏览器尚未访问过该域名，建议先手动打开一次 `https://www.touchgal.pro` 完成站点验证/Cookie 初始化。

### 配置 Rayburst 本地直推（可选）

如果你使用 **Rayburst** 下载器：

1. 在 Rayburst 桌面端的连接设置中查看 Extension API 端口（默认 `29110`）和 Secret。
2. 在油猴菜单点击 **「配置 Rayburst 直推接口（可选）」** 填入端口与 Secret，可选择开启「直链自动直推 Rayburst」。

## 隐私与安全

- 本脚本不收集任何用户数据，所有 API Token、Rayburst 密钥及跳转缓存仅保存在本地油猴存储（`GM_setValue`）中。
- 所有外站检索均为点击触发，页面正常浏览时不会在后台发送外站请求。

## 开源协议

本项目沿用 [MIT License](./LICENSE)。

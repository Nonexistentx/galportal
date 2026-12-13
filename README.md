# GalPortal

**Galgame 跨站传送门**：打通 **2DFan / KunGal / TouchGal** 三站互跳，实现「找条目 → 看资料与 CG → 拿本体直链 → 找汉化补丁」一条龙体验。

> 基于 GreasyFork 脚本 [VNDB & 2DFan 互连互通及 Hitomi 搜索 (#539412)](https://greasyfork.org/zh-CN/scripts/539412)（原著 `swordmitri`，MIT 协议）全面重构升级。

---

## 一眼看懂怎么用

装好脚本即可**零配置开箱即用**，在 2DFan、KunGal、TouchGal（及 VNDB）的作品页标题下方都会出现一条清爽工具栏：

```text
[ 2DFan / KunGal / TouchGal 互跳 ]  |  [ ↓ 下载 ]  [ 补丁 ]  [ ⚙ ]
```

1. **三站精准互跳**：在 2DFan / KunGal 找条目与看攻略 → 一键直达 KunGal 浏览详细资料、宣传图与 CG → 一键跳 TouchGal 或返回 2DFan。页面浏览零多余请求，点击才按需精准定位详情页。
2. **「↓ 下载」直下官方本体**：自动后台解析 TouchGal 官方推荐本体与 `pan.touchgal.*` 资源盘签名直链（社区备选默认折叠不刷屏）。支持一键推送 **Aria2 / Motrix RPC**、复制「一行一个」通用直链（IDM / NDM / 迅雷 / FDM 通吃）或浏览器直接下载。
3. **「补丁」聚合两家汉化**：免登录直抓 **2DFan** 汉化/免DVD/存档补丁，并可同时聚合 **TouchGal** 补丁，一站看全。
4. **顺手的小增强**：
   - 三站详情页标题**悬停自动选中、点击一键复制**；
   - 2DFan 列表页与搜索页自动附加轻量 **`Kun`** 与 **`TG↓`** 快捷按钮；
   - 2DFan 攻略/话题页自动识别所属游戏；
   - 设置面板支持按需开启 **VNDB / Bangumi / Hitomi / Steam** 扩展外站（默认关闭保持界面清爽）；
   - 自适应浅色 / 深色模式与 Dark Reader。

---

## 快速安装

1. 安装浏览器扩展 [Tampermonkey](https://www.tampermonkey.net/) 或 [Violentmonkey](https://violentmonkey.github.io/)。
2. 点击安装脚本：[galgame-jump.user.js（Raw 直装）](https://raw.githubusercontent.com/Nonexistentx/galgame-jump/main/galgame-jump.user.js)。
3. 打开 2DFan、KunGal 或 TouchGal 任意作品页即可开始使用；需要进阶配置时点击工具栏右侧的 **`⚙`** 图标即可。

---

## 可选进阶配置

不配置任何选项也能正常使用三站互跳、2DFan 补丁聚合、直链复制与浏览器下载。如需解锁完整自动化体验，展开下方对应步骤：

<details>
<summary><strong>1. 配置 TouchGal API Token（解锁跨站智能直达 TouchGal 本体与补丁）</strong></summary>

1. 访问 [TouchGal 开发者平台](https://developer.touchgal.com) 并登录账号。
2. 在控制台创建一个个人 API Token（形如 `tgal_live_...`，个人账户默认提供免费额度）。
3. 点击页面工具栏的 **`⚙`**（或油猴菜单「打开 GalPortal 设置」），粘贴 Token，点击 **「测效」** 验证并 **「保存」** 即可。

> 若浏览器尚未访问过 `touchgal.pro`，首次解析前建议先手动打开一次完成站点验证。

</details>

<details>
<summary><strong>2. 配置 Aria2 / Motrix JSON-RPC（一键推送下载，免装下载器扩展）</strong></summary>

1. 启动本地 **Aria2**、**Motrix** 或局域网 NAS 上的 Aria2 服务并开启 JSON-RPC。
2. 点击工具栏 **`⚙`** → 找到「Aria2 / Motrix JSON-RPC 下载推送」：
   - 点选一键预设：**Aria2 (`127.0.0.1:6800`)**、**Motrix (`127.0.0.1:16800`)** 或填写 **自定义 / NAS 地址**；
   - 如客户端设置了密钥，填入 **RPC Secret**（未设可留空）；
   - 可选勾选 **「获取直链后自动直推」** 与 **「按作品名自动建子目录」**（基础下载目录可留空，留空时直接沿用下载器默认目录，开启子目录则自动在默认或指定目录下按作品名建文件夹）。
3. 点击 **「测试连接」** 确认版本与鉴权通过后保存。

> 即使未配置 RPC，下载面板也始终提供 **「一键复制直链（一行一个）」** 和 **「浏览器下载」** 零配置兜底。

</details>

---

## 隐私与开源协议

- 所有 Token、RPC 密钥与匹配缓存均仅存于本地油猴存储（`GM_setValue`），不向第三方上传任何个人数据。
- 本项目基于 [MIT License](./LICENSE) 开源。

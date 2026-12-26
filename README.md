# 荒野小镖客

一款可以在浏览器和 Android 上玩的西部酒馆桌游。一个人能和 AI 打牌，朋友来齐了就开一桌。只有手机时，也能用 Android 直接当局域网房主。

**v2.7.0** · Android 8.0 及以上 · 11 种本地玩法 · 8 种联机玩法

**[从 Gitee 下载 APK](https://gitee.com/gupc/western-style-poker-lan/releases/download/v2.7.0/HuangYeXiaoBiaoKe-v2.7.0-android.apk)**　·　[GitHub 备用下载](https://github.com/gupc135/Western-style-Poker-LAN/releases/download/v2.7.0/HuangYeXiaoBiaoKe-v2.7.0-android.apk)　·　[版本说明](https://gitee.com/gupc/western-style-poker-lan/releases)

| 酒馆入口 | 掼蛋 · 选牌提示 | 桥牌 · 叫牌 |
| :---: | :---: | :---: |
| ![黄昏峡谷与三个主菜单入口](docs/screenshots/home.jpg) | ![掼蛋双排手牌和候选牌型](docs/screenshots/guandan.jpg) | ![桥牌四家叫牌和定约选择](docs/screenshots/bridge.jpg) |

## 开一桌

- **自己玩**　点「本地游玩」，选一种玩法。下次打开同一种玩法，点「继续上局」接着打。
- **朋友在异地**　Android 进入「联机游玩」后默认连接公网服。房主创建房间，把四位房号发给朋友。其他人连接同一服务器，输入房号并准备。也可以在「联机设置」中手动换服。
- **大家坐在一起**　连入同一个允许设备互访的 Wi-Fi 或手机热点。房主打开「联机游玩」→「联机设置」→「开启手机房主 (建房)」，再创建房间。好友在 App 里选择发现的房主，或手动输入房主显示的地址。也能用浏览器打开这个地址，再输入房号。

手机开房期间请保留房主服务。若能上网却搜不到彼此，先试手动输入地址。仍然超时时，可换用允许互访的私人热点或公网房间。

## 有哪些玩法

| 玩法 | 本地 | 公网和局域网 |
| --- | :---: | :---: |
| 德州扑克、欢乐斗地主、明牌斗牛、炸金花、拖拉机 | ✓ | ✓ |
| 升级 80 分、掼蛋、桥牌 | ✓ | ✓ · 四人对家 |
| 经典 21 点、快刀戳指缝、多米诺骨牌 | ✓ | — |

**本版新增联机桥牌**，掼蛋和桥牌都能用手机开房，空位由 AI 补齐。掼蛋支持进贡、还贡和升级。桥牌首攻后明手亮牌，由庄家操作两手牌，打完 13 墩按定约计分，不结算金币。

在「我的酒馆」里，可以换招牌、挂墙饰、布置牌桌，也可以从自己的酒馆开房邀请朋友。游戏内金币仅用于虚拟玩法和装饰。

## 存档和断线续局

| 场景 | 如何继续 |
| --- | --- |
| 游客本地游玩 | 每种玩法独立自动保存。回到原设备的同一 App 或浏览器继续。 |
| 登录后本地游玩 | 等到显示「已同步云端」，在另一台设备登录同一服务器上的同一账号。两端都有新进度时，按牌局摘要选择保留哪一份。 |
| 公网掼蛋、桥牌娱乐房 | 看到「已云存」后，返回主菜单可保留座位。其他人在线时由 AI 托管，全员断线后暂停。4 小时内用原账号在联机列表点「继续牌局」。 |
| 手机局域网房间 | 牌局保存在房主手机的内存中，停止房主服务后结束。 |

想保留公网座位时，请用「返回主菜单」。**主动点「退出房间」会放弃座位。** 纯游客房和金币房不享受 4 小时保留。

## 在电脑上开服

安装 Node.js 20 或更高版本。Windows 可以双击根目录的 `启动局域网服务.bat`，也可以在仓库根目录运行以下命令。

```sh
npm ci
npm start
```

本机打开 [http://127.0.0.1:3000](http://127.0.0.1:3000)，其他设备打开终端打印的局域网地址。默认使用 TCP 3000 提供网页和 WebSocket，UDP 3001 用于局域网发现。

<details>
<summary>开发、构建和备份</summary>

运行 `npm test` 检查规则、房间、存档和经济系统。单独验证掼蛋与桥牌可运行 `node server/partnership.test.js`。

Android 使用 JDK 21 和 Android SDK 36。Windows 下运行以下命令，其他平台将 `gradlew.bat` 换为 `sh ./gradlew`。

```bat
cd android
gradlew.bat :app:testDebugUnitTest :app:assembleRelease
```

构建会自动将 `web/` 同步到 App。默认产物为 `android/app/build/outputs/apk/release/app-release-unsigned.apk`，自行分发前需签名。签名文件和口令请留在仓库外。

自建服务器的账号与牌局默认保存在 `data/`，可通过 `DATA_DIR` 指定私有目录。部署到公网时使用 HTTPS/WSS。详见[部署与备份](docs/CLOUD_DEPLOY_AND_BACKUP.md)和[基础联机协议](docs/ARCHITECTURE_AND_PROTOCOL.md)。

</details>

规则参考 [竞技掼蛋规则试行版（转载）](https://gd.lingti.com/rules/jingji-guandan-2022) 和 [ACBL 复式桥牌规则（协会原文）](https://cdn.acbl.org/documentLibrary/play/Laws-of-Duplicate-Bridge.pdf#page=116)。

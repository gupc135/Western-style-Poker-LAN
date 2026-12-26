# 荒野小镖客（Web + Android App）v2.0 重构架构与协议契约

> 本文档为全项目**唯一协议与目录基准源**。PC 端 Node.js 服务端、Web 原生 ESM 前端、Android Kotlin 内置房主与测试夹具均严格对齐本契约。

---

## 1. 目录结构（v2.0 重构目标）

```text
Western-style-Poker-LAN/
├── package.json
├── .gitignore
├── 启动局域网服务.bat            # Windows 一键启动并打开浏览器
├── docs/
│   └── ARCHITECTURE_AND_PROTOCOL.md   # 本文档（v2.0 协议契约）
├── shared/
│   └── fixtures/
│       └── poker-golden.json    # JS + Kotlin 跨端共享回归测试夹具
├── engine/                      # 纯 JS 2~8 人德州规则引擎（Node.js 服务端调用）
│   ├── evaluator.js
│   ├── sidepot.js
│   ├── ai.js
│   ├── holdemEngine.js
│   └── engine.test.js           # 含 poker-golden.json 跨端校验
├── server/                      # Node.js HTTP + WS 局域网服务端（模式 1）
│   ├── config.js                # 统一配置常量（端口/心跳/超时/限流）
│   ├── roomManager.js           # 房间管理 + 房间列表 + 超时托管 + 离场防死锁 + 跑马步进
│   ├── index.js                 # 静态托管 web/ + /api/health + /api/rooms + /ws + UDP 信标
│   └── smoke-test.js            # 端到端冒烟与异常回归测试
├── web/                         # 前端静态资源（原 西部扑克/ 迁移，原生 ES Modules，零构建）
│   ├── index.html
│   ├── icon-180.png
│   ├── styles.css
│   ├── lan/lan.css              # 局域网大厅、2~8 人动态布局、倒计时、表情气泡样式
│   └── js/
│       ├── app.js               # ESM 外壳入口（21点 / 德州单机 / 局域网德州切换）
│       ├── shared/
│       │   ├── audio.js         # 统一 Web Audio 音效引擎
│       │   └── cards.js         # 统一卡牌 DOM 渲染与增量翻牌/飞牌组件（修复红牌/牌背 Bug）
│       ├── blackjack.js         # 保留 21 点
│       ├── holdem.js            # 保留单机德州
│       └── lan/
│           ├── wsClient.js      # 自动指数退避重连 + 心跳超时 + 持久化会话
│           └── lanHoldem.js     # 房间列表 + 大厅 + 2~8人动态桌 + 倒计时 + 表情气泡 + 跑马演出
└── android/                     # Android 原生容器 + 模式 2 内置房主（兼容模式 1）
    └── app/src/main/kotlin/com/gupc/westernpokerlan/
        ├── MainActivity.kt      # Compose 外壳 + BackHandler + 悬浮联机面板 + 二维码/复制IP
        └── lan/
            ├── HoldemEngine.kt  # 与 JS 引擎 1:1 对齐（共用 poker-golden.json 校验）
            ├── LanRoomManager.kt# 与 Node.js 同构的 v2 房间协议 + 超时托管 + 跑马步进
            ├── LanStaticHost.kt # 嵌入式 HTTP + RFC 6455 WS（限流/帧长上限/心跳/WLAN 优选）
            ├── LanHostService.kt# ForegroundService 后台保活 + 常驻通知栏
            ├── LanDiscovery.kt  # UDP 3001 自动广播与发现（支持地址复用）
            └── QrCodeGenerator.kt# 局域网访问地址二维码生成
```

---

## 2. WebSocket 通信协议 v2.0（路径：`/ws`）

消息格式：`{ "type": "...", "payload": { ... }, "reqId"?: "..." }`

### 2.1 客户端 → 服务端（C2S）

| `type` | `payload` | 说明 |
| --- | --- | --- |
| `list_rooms` | `{}` | 获取当前局域网房间列表（同时提供 `GET /api/rooms`） |
| `create_room` | `{ nickname, avatar?, maxSeats?, smallBlind?, bigBlind?, startingChips?, fillWithAI?, aiCount?, turnTimeoutSec? }` | 建房（`maxSeats`: `2..8`，`turnTimeoutSec`: `0` 或 `10..120`，默认 `30`） |
| `join_room` | `{ roomCode, nickname, avatar?, reconnectToken? }` | 进房或断线重连 |
| `leave_room` | `{}` | 离开房间；若牌局进行中同步标记弃牌离桌并推进轮次（防卡死） |
| `update_room_config` | `{ maxSeats?, smallBlind?, bigBlind?, startingChips?, fillWithAI?, aiCount?, turnTimeoutSec? }` | 房主在大厅修改配置（缩容安全重排座位不撞座） |
| `toggle_ready` | `{ ready?: boolean }` | 切换准备态 |
| `start_game` | `{}` | 房主开局 |
| `player_action` | `{ action: "fold" \| "check" \| "call" \| "raise" \| "allin", raiseTo?: number }` | 提交牌局动作 |
| `next_hand` | `{}` | 开启下一手（若房主断线超过宽限期将自动顺延房主） |
| `rebuy` | `{}` | 筹码不足大盲时局间补码（**累加** `startingChips`，不吞剩余零钱） |
| `send_emote` | `{ emoji, text? }` | 发送牌桌快捷表情/短语气泡（服务端限频与安全截断） |
| `ping` | `{ ts?: number }` | 应用层心跳 |

### 2.2 服务端 → 客户端（S2C）

| `type` | `payload` 核心字段 | 说明 |
| --- | --- | --- |
| `connected` | `{ serverVersion, limits: { minSeats: 2, maxSeats: 8 } }` | 握手完成 |
| `room_list` | `{ rooms: [{ roomCode, hostNickname, status, humanCount, totalSeated, maxSeats, smallBlind, bigBlind, fillWithAI }] }` | 局域网大厅房间列表 |
| `room_joined` | `{ roomCode, playerId, seatIndex, reconnectToken, reconnected, room }` | 进房/重连成功 |
| `room_state` | `{ room }` | 房间大厅状态广播 |
| `game_state` | 含 v1 全部字段，新增 `turnDeadlineTs`（ms 或 `null`）、`turnTimeoutSec`、`runout`（全下逐街跑马标志） | 按观察者严格脱敏的牌桌状态 |
| `emote` | `{ playerId, seatIndex, nickname, emoji, text, ts }` | 牌桌快捷表情广播 |
| `action_ack` | `{ reqId?, ok: true }` | 动作受理确认 |
| `error` | `{ code, message, reqId? }` | 结构化错误提示 |
| `pong` | `{ ts, serverTs }` | 心跳响应 |

---

## 3. P0 稳定性硬规则（Node.js 与 Kotlin 双端必须一致）

1. **超时与断线托管**：轮到真人行动时启动 `turnTimeoutSec` 倒计时（默认 30s）；若玩家已断线则缩短为 5s 宽限期；到期未操作自动执行 `check`（若可过牌）否则 `fold`，并标明 `超时过牌` / `超时弃牌` / `断线弃牌`。
2. **局中离场防死锁**：`leave_room` 时若正在局中，立即在引擎中将该玩家标记 `folded + sittingOut`，若正值其回合立即推进下一位或结束本局；若局中剩余可玩玩家 `< 2` 自动结算。
3. **房主防卡死顺延**：房主主动离开立即移交房主；房主断线时若处于大厅或结算态（`ended`）超过宽限期自动顺延给下一个在线真人。
4. **全下逐街跑马**：当全下触发跑马（`actors.length <= 1` 且 `board.length < 5`）时，引擎暴露步进方法 `stepRunout()`，服务端每隔 `1100ms` 依次亮牌发 `Flop` → `Turn` → `River` → `Showdown`，不再一步跳过。
5. **非连续座位与资金守恒**：`oddChipRank` 使用非负取模 `((diff % span) + span) % span`；`rebuy` 累加不吞零钱；全双端通过 `shared/fixtures/poker-golden.json` 回归断言。

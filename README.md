# 广西烟三 · 4 人实时联机扑克

## v0.1.10 记牌器与自由拖牌版

- 本次保留版本名 `0.1.10` 和版本码 `11`。安装 [广西烟三v0.1.10-记牌器与自由拖牌版.apk](./广西烟三v0.1.10-记牌器与自由拖牌版.apk)，同桌玩家及房主请使用同一份新包。原包仍留在根目录。
- [自由拖牌](docs/ui-v0.1.10/drag.png)随时可用。左右拖动调序，轻点选牌，上提后横滑连选。从已选牌上提横滑可取消整段。回牌时也可拖动。
- [记牌器](docs/ui-v0.1.10/counter.png)默认关闭，点手牌上方的按钮切换。按 3、2、A 至 4 显示其他三家余牌，观战时显示全场。只在本机保存开关，计数每局重新开始。
- [快捷用语](docs/ui-v0.1.10/quick.png)可从聊天栏直接发送，保留输入框的文字。[头顶气泡](docs/ui-v0.1.10/bubble.png)与聊天记录都能看到消息。
- 身份显示为「黑」「白」「独狼」。[本次操作和验证记录](docs/ui-v0.1.10/table-update.md)。
- 顺子和同花顺均为 4 至 A 范围内连续五个点数，共七组，最大 `10JQKA`。2 和 3 不参与连顺。混合花色的 `JQKA2` 与 `QKA23` 都无效，五张同一花色时仍按普通同花处理。
- [大厅](docs/ui-v0.1.10/lobby.png)一屏显示主要操作。点「规则」展开[玩法说明](docs/ui-v0.1.10/rules.png)，点「声音」调整音量或试听。关闭后保留已输入的昵称和房间码。
- 「热点开房」确认后直接进入[等候房间](docs/ui-v0.1.10/room.png)。点房间码即可复制，点二维码可以放大。已有座位时从大厅直接返回。
- [牌桌](docs/ui-v0.1.10/table.png)高亮当前出牌者。选到无效组合时会显示[牌型提示](docs/ui-v0.1.10/limit.png)，无法提交无效的牌。
- [新版界面与验证记录](docs/ui-v0.1.10/README.md) · [山水背景素材说明](docs/ui-v0.1.10/artwork.md)

## 热点邀请与互动

- 房间码改为四位数字。点等待页的「复制房间码」或牌桌左上角的房间码即可复制，保留开头的零。
- 安卓房主创建房间后，好友连接同一热点，打开游戏停在联机设置页或大厅，核对[附近房间](docs/nearby-v0.1.10.png)并点「加入房间」。开局、真人坐满或房主离开时停止显示邀请。未收到邀请时可扫码。
- 点其他玩家座位，在[小菜单](docs/items-v0.1.10.png)中选送花、番茄、[鸡蛋](docs/egg-v0.1.10.png)或[拖鞋](docs/slipper-v0.1.10.png)。每 0.1 秒可发一次。继续点道具可以连发，点其他玩家换目标，点空白处收起。
- 在牌桌顶部直接输入消息。新消息在发言者座位上方显示，长消息会滚动。右上角的聊天按钮用来回看记录。
- 房主和客人都要更新。电脑开房请在此目录运行 `pnpm build` 后重新启动 `pnpm start`，使用扫码或同服房间码加入。
- 下方旧版开发记录以本节和当前规则引擎为准。

> 五张牌从小到大为顺子、同花、三带二、四带一、同花顺。跟牌必须同张数，普通同花先比花色。个人积分按名次依次为 +3、+1、−1、−3。可以直接拖动手牌。点「换位」后依次点两张牌可交换位置，点「一键整理」恢复排序。安卓端按竖屏布局设计。

**Android 客户端**：[构建、安装、服务器设置、扫码、四机验收与签名](docs/android.md)。`pnpm android:debug` 构建含手机主机的调试版。个人热点 → 热点开房 → 创建房间 → 好友连热点接受邀请或扫码，全程无需电脑。`pnpm start` 仍可单独启动支持浏览器和回放的电脑主机。

> TypeScript 全栈 monorepo：独立规则引擎（无 I/O）+ 服务端权威状态机（Express + Socket.IO + `node:sqlite` 回放）+ React/Vite 前端。
> 原创规则复刻自用户提供的《广西♠A♠3》玩法：去掉大小王 52 张牌、4 人各 13 张、♠A/♠3 身份、8 种牌型、胜负表、贡牌/回牌/独狼、借风、报单、跨局洗牌与先出。

- 📋 规则歧义与默认假设（含 16 项待确认清单）：[docs/rules-ambiguities.md](docs/rules-ambiguities.md)
- 🔌 Socket.IO 协议与脱敏视图：[docs/socket-protocol.md](docs/socket-protocol.md)

---

## 1. 项目结构

```
guangxi-a3/
├─ package.json                 # 根脚本：dev / build / start / test / typecheck / e2e
├─ pnpm-workspace.yaml          # packages/* + apps/*；允许 esbuild 构建脚本
├─ tsconfig.base.json
├─ .env.example                 # 环境变量说明
├─ Dockerfile / docker-compose.yml / .dockerignore
├─ docs/
│  ├─ rules-ambiguities.md      # 规则歧义清单：假设 + 影响 + 待确认
│  └─ socket-protocol.md        # Socket.IO 事件协议 / 视图结构 / 状态迁移
├─ packages/rules/              # @gx-a3/rules 规则引擎（纯函数 + 状态机，无 I/O）
│  ├─ src/config.ts             # ★ 配置表：点数/花色/牌型等级/顺子序列/胜负表/贡牌参数
│  ├─ src/types.ts              # 公共类型（RoundState 仅服务端持有）
│  ├─ src/cards.ts              # 52 张牌表示、牌力、排序
│  ├─ src/patterns.ts           # 牌型识别、比较器 canBeat、可压牌枚举
│  ├─ src/win.ts                # 独立胜负判定函数 judgeWin / judgeWinPrefix
│  ├─ src/tribute.ts            # 贡牌/回牌计划（含独狼声明、独狼、2v2）
│  ├─ src/borrowWind.ts         # 借风归属（同阵营 / 下家）
│  ├─ src/roundState.ts         # 单局权威状态机 + 超时自动动作 + 跨局 MatchState
│  ├─ src/rng.ts                # 可注入随机源（mulberry32 测试）
│  └─ test/*.test.ts            # 87 个单测（牌型、比较、胜负表全排列、贡牌、借风、报单、随机整局）
├─ apps/server/                 # @gx-a3/server 联机服务端
│  ├─ src/config.ts             # 环境变量配置
│  ├─ src/server.ts             # Express + Socket.IO 事件层 + HTTP API
│  ├─ src/roomManager.ts        # 房间/座位/准备/开始/离开/重连/观战/清理
│  ├─ src/gameSession.ts        # 对局会话：回合计时器、超时托管、回放落盘
│  ├─ src/views.ts              # 脱敏视图（造成员可见手牌、公开身份、隐藏贡牌）
│  ├─ src/roomViews.ts          # 按连接生成 PlayerView / SpectatorView
│  ├─ src/text.ts               # 昵称/聊天过滤、房间码规范化
│  ├─ src/rateLimit.ts          # 滑动窗口限流
│  ├─ src/replay.ts             # node:sqlite 回放日志
│  ├─ src/rulesInfo.ts          # /api/rules 公开规则摘要
│  └─ test/*.test.ts            # 15 个服务端测试（真实 Socket.IO 联机流程）
├─ apps/web/                    # @gx-a3/web 前端（React 19 + Vite 8 + react-router）
│  ├─ src/pages/Lobby.tsx       # 大厅：昵称、创建/加入房间、会话恢复
│  ├─ src/pages/Room.tsx        # 房间：4 座位、准备、房主开始、观战入口
│  ├─ src/pages/Table.tsx       # 牌桌：逆时针座位、本人手牌、出牌区、倒计时、弹窗、结算、聊天
│  ├─ src/pages/Rules.tsx       # 规则说明（读取规则引擎配置 + /api/rules）
│  ├─ src/socket.ts             # Socket.IO 封装、localStorage 会话、ack
│  ├─ src/types.ts              # 前端视图类型（与服务端对齐）
│  ├─ src/gameUtils.ts          # 操作提示、相对方位
│  └─ src/styles.css            # 牌桌/大厅/弹窗样式（响应式）
├─ scripts/e2e-4clients.ts      # 4 客户端联机 E2E（seed 固定，真实 Socket.IO）
└─ data/                        # SQLite 数据目录（运行时创建，.gitignore）
```

## 2. 环境要求与安装

- **Node.js ≥ 24**（使用内置 `node:sqlite`；本机验证版本 v24.22.1）
- **pnpm 12**（本机验证 12.14.0；`pnpm-workspace.yaml` 中 `allowBuilds.esbuild: true` 为 Vite 所需）
- 可选：Docker / Docker Compose（本机未安装，Docker 文件已交付但未在本机实测，见 §7）

```bash
cd guangxi-a3
pnpm install
```

## 3. 启动与验证

### 3.1 开发模式（服务端 8787 + 前端 Vite 5173）

```bash
cp .env.example .env        # 可选；提供默认值
pnpm dev
```

- 打开 http://localhost:5173 ：输入昵称 → 创建房间 → 把房间码/链接发给 4 个浏览器标签（或 4 个玩家）→ 加入 → 全部点“准备” → 房主“开始对局”。
- Vite 将 `/api` 与 `/socket.io` 代理到 `SERVER_URL`（默认 `http://127.0.0.1:8787`）。
- 同一浏览器多标签：每个标签有独立 localStorage，可各作为 1 名玩家（真实多人请用不同设备/浏览器配置）。

### 3.2 生产构建（单进程托管前端 + 后端）

```bash
pnpm build                  # 构建 apps/web/dist（含 tsc 类型检查）
pnpm start                  # 服务端自动托管 apps/web/dist（若存在）
# 打开 http://localhost:8787
```

服务端在 `apps/web/dist` 存在时自动托管静态站点，并对非 `/api`、非 `/socket.io` 路径回退 `index.html`（SPA 深链可刷新）。

#### 让别的设备加入游戏（局域网）

服务端默认监听 `0.0.0.0:8787`（所有网卡），前端用相对地址连接 Socket.IO，因此别人只要能访问你的机器即可联机：

1. 先 `pnpm build && pnpm start`（保持运行）。
2. 查本机局域网 IP，例如 `ipconfig` 里的 IPv4（如 `192.168.1.20`）。
3. 把地址发给朋友：`http://<你的局域网IP>:8787`（同一 WiFi/局域网；手机连同一 WiFi 也可）。
4. 朋友打开后输入昵称 → 加入你创建的房间码（或你自己创建房间后点房间页“复制房间码”发给他）。
5. Windows 防火墙需允许 `node.exe` 入站（通常首次运行会弹窗允许；若没弹可在“高级设置 → 入站规则 → 新建规则 → 端口 8787 TCP → 允许”）。
6. 人数不够时房主可在房间页点“+ 添加人机”凑满 4 人。
   - 若朋友在不同网络（不在同一局域网），需要端口映射/内网穿透（如把 8787 映射到公网，或用 Radmin VPN / ZeroTier 组虚拟局域网后直连虚拟 IP）。
   - 客户端连接的是页面所在主机：`http://<你的IP>:8787` 打开页面时 socket 自动连回该 IP，无需额外配置。

### 3.3 测试

```bash
pnpm test                   # 规则引擎 92 项 + 服务端 15 项（真实 socket 测试约 10s）
pnpm typecheck              # 三个包 tsc --noEmit
pnpm build                  # 前端构建
pnpm e2e                    # 4 客户端联机 E2E（创建→加入→准备→开始→2 局→重连→回放→观战）
```

**已验证结果（本机）**：`pnpm test` 87 + 15 全绿；`pnpm typecheck` 无错误；`pnpm build` 成功；`pnpm e2e` 通过（见下）。

E2E 覆盖：
1. 创建房间 / 4 人加入 / 未准备不能开始 / 准备 / 开始；4 家各 13 张、并集 52 张无重复；每名玩家视图不泄露他人未公开手牌。
2. 第 1 局由 4 个客户端依据**自己的视图与公开信息**自动合法出牌直至结算；4 家看到一致结果；结果与 SQLite 回放日志一致。
3. 房主再来一局：局号递增、重新发牌、跨局状态（洗牌者、上一局名次）生效并完成第 2 局。
4. 断线重连：`playerId + resumeToken` 恢复原座位与手牌；错误令牌被拒；其余玩家看到掉线/上线标记。
5. 回放 HTTP 接口 `/api/replay/:room`、`/api/replay/:room/:handNo`。
6. 观战视角成功且不含手牌。

可用环境变量调整 E2E：`E2E_SEED=20261215`、`E2E_HANDS=2`。

## 4. 环境变量

| 变量 | 默认 | 说明 |
|---|---|---|
| `PORT` / `HOST` | `8787` / `0.0.0.0` | 服务端监听 |
| `TURN_TIMEOUT_MS` | `30000` | 每步决策超时；超时服务端自动过牌/出最小合法牌/贡牌/回牌/声明独狼 |
| `AUTO_PLAY_AFTER_TIMEOUTS` | `2` | 连续超时次数 → 本局进入托管（自动代打） |
| `AUTO_PLAY_DELAY_MS` | `800` | 托管玩家轮到时的自动动作延迟 |
| `ROOM_TTL_MS` | `1800000`（30 分钟） | 房间无人连接后的保留时长 |
| `RATE_LIMIT_WINDOW_MS` / `RATE_LIMIT_MAX` | `10000` / `30` | 按 IP 的建房/加入/观战/重连/聊天限流 |
| `SQLITE_PATH` | `data/gx-a3.sqlite` | 回放日志 SQLite 路径；置空（`SQLITE_PATH=`）禁用持久化；`:memory:` 仅测试 |
| `GX_A3_ALLOW_CLIENT_SEED` | `0` | 生产禁止客户端在 `room:create/start` 指定 seed；E2E/测试可用 `1`（Docker 固定 `0`） |
| `CORS_ORIGIN` | `*` | Socket.IO 允许来源（生产建议改为站点域名） |
| `WEB_DIST` | 自动检测 `apps/web/dist` | 服务端托管的静态前端目录；不存在则不托管 |
| `SERVER_URL` / `WEB_PORT`（仅 Vite） | `http://127.0.0.1:8787` / `5173` | 前端开发代理目标 / 端口 |

## 5. 安全与公平实现要点

- **服务端权威**：客户端只发意图（`game:play/pass/tribute/return/declareDouble`），全部在服务端校验：连接身份（不信任载荷中的座位/身份）、阶段、是否轮到、手牌归属、牌 id 合法且无重复、牌型合法、首手 ♦4、能否压、贡牌必须等于规则计算值。非法输入返回错误码且不改变状态。
- **手牌脱敏**：`room:state` 按每个 socket 单独生成：只有 `you.hand`；`players[]` 无 hand 字段；`revealed` 只含已公开身份；`giveTasks[].cards` 其他人未公开时为 `null`；观战者无手牌。服务端**不**向客户端发送 `RoundState`（含全部手牌/身份）。
- 打出首张关键牌时公开为「黑」。独狼打出两张关键牌后才公开为「独狼」。
- **输入过滤**：昵称 1–12 字、禁尖括号/控制字符/敏感词；聊天 200 字 + 敏感词；房间码仅 4 位数字；socket 单包上限 64KB；JSON body 32KB。
- **限流**：房间码创建/加入/观战/重连/聊天按 IP 滑动窗口限流；4 位数字房间码分配时跳过正在使用的号码。
- **重连安全**：`playerId + resumeToken` 双因子；错误令牌拒绝；新连接顶掉旧连接。
- **随机性**：生产从 `crypto.randomInt` 取随机源；seed 仅当 `GX_A3_ALLOW_CLIENT_SEED=1` 才被接受（Docker 固定 0）。所有对局状态由服务端持有，重启后内存房间丢失（回放日志留在 SQLite）。

## 6. 规则实现摘要（详见 `docs/rules-ambiguities.md`，2026-12-15 第四轮 Q9 已落实）

- 牌库：52 张（无大小王），4 人各 13 张。点数 `4<5<6<7<8<9<10<J<Q<K<A<2<3`；花色 `方块<梅花<红心<黑桃`。
- 分别拿到 ♠A 和 ♠3 的两人为「黑」，另两人为「白」。同一人拿到这两张牌时，独狼对战三位「白」。
- 牌型：单张、一对、三个不带、顺子、同花、三带二、四带一、同花顺。跟牌必须同张数，只有五张牌型可跨型比较。顺子与同花顺共 7 组，最小 `45678`，最大 `10JQKA`，不允许带 2、3。`JQKA2`、`QKA23` 等同一花色的五张牌按普通同花处理。
- 发牌与先出：**不用骰子**；从座位 0 起逆时针发 13 轮。**手内拥有 ♦4 的玩家先出——不论贡牌、不论上一局输赢**；**每局第一次领出必须包含 ♦4**（第三轮确认，不只首局；该次领出后本局不再要求）。
- 报单/报双：出牌后剩 1 张必须“报单”、剩 2 张必须“报双”（服务端自动标记广播）。
- 胜负：独立函数按名次前缀匹配 8 条表（合并重复），可判定即结束，未完成按剩余手牌张数补齐名次。**独狼第 3/4 名判白胜**（已确认）。
- 贡牌（2v2）：输方各贡“除 ♠A/♠3 外最大”1 张**入牌池**（最大牌若是关键牌则顺位往下）；赢家按名次依次挑选（第 1 名挑 1 张，最后一名自动得剩余）；每个赢家回一张任意手牌给**自己所收贡牌的原贡牌者**。
- 贡牌（独狼输）：独狼向牌池贡最大 3 张；三位「白」按名次各挑 1 张（第 3 名自动得剩余），各回一张给独狼。
- 独狼胜时，三位「白」各贡一张。独狼收下三张后，依次向每位贡牌者回一张。
- 回牌限制：**不能回 ♠A 与 ♠3**；允许回刚收到的贡牌。
- 借风（Q13）：出完者未结算时其余有牌玩家依次接/不接；有人接手则继续此轮；**无人接手（全部过牌）→ 出完者的下家获得出牌权，领出新一轮**（不再区分身份）。
- 洗牌：首局房主；此后每局由上一局拿到 ♠A 的玩家洗牌（不再作为骰子基准）。
- 身份公开（Q6+第三轮）：**独狼发牌也不公开**；2v2 与独狼都只在打出 ♠A/♠3 时公开出牌者。独狼先打出一张关键牌时对外显示“黑”，两张都打出后才公开为“独狼”。

## 7. 手机网页版、热点/局域网联机与音效（第五轮优化）

### 7.1 手机浏览器体验
- `viewport-fit=cover` + `env(safe-area-inset-bottom)` 安全区适配；禁止双击缩放与误触选中。
- 移动端牌桌：底部手牌横向滚动、操作栏 sticky 贴安全区上方；贡牌/回牌/独狼/结算以底部抽屉呈现。
- 按钮触控区 ≥48px；牌面为本地 CSS/SVG 绘制，不依赖任何外链图片/字体/CDN。
- 断线重连、超时托管、房主离开转移/关房沿用原有服务端权威逻辑。

### 7.2 热点 / 局域网 4 人联机（无外网可用）
- 服务端监听 `0.0.0.0:8787`（`PORT`/`HOST` 可配），启动时在控制台打印本机非回环 IPv4 地址。
- 房主房间页显示“局域网/热点联机”面板：可访问地址列表 + **本地生成的二维码**（`qrcode` 打包进前端，无外部 API）。
- 使用步骤：主机（Windows 笔记本 / Termux）运行 `pnpm build && pnpm start` 并开启热点 → 4 台手机连同一热点 → 浏览器打开 `http://<主机IP>:8787` → 输入昵称/房间码或扫二维码加入。
- 前端全部资源本地打包；构建产物经扫描无外部 CDN/字体/图片引用（仅 React 内部命名空间字符串）。
- 非同一局域网时用 Radmin VPN / ZeroTier 组虚拟网，或内网穿透映射 8787。
- Termux 提示：安装 Node.js 24（`pkg install nodejs` 或 nvm）、`corepack enable && pnpm install && pnpm build && pnpm start`，手机热点网段通常为 `192.168.43.x`，本人热点 IP 即 `192.168.43.1`。

### 7.3 音效与语音播报（离线合法）
- 服务端把规则事件通过 `game:event` 广播给房间内**所有**连接（出牌带 `cards` + `kind`），所有客户端都会播放对应牌型音效。
- 音效架构：`public/sounds/<slot>.{mp3,ogg,wav}` 本地音效优先 → 缺则 Web Audio 合成兜底（不报错、离线可用）。槽位与语音槽位见 `apps/web/public/sounds/manifest.json`。
- 语音：`public/sounds/voice/single/{suit}_{rank}.mp3`、`voice/pair/{rank}.mp3` 优先 → 缺则 Web Speech API 中文播报。规则：单张“花色+点数”（方块4）；对子“对+点数”（对K，不报花色）；其他按牌型名；过牌“不要”；报单“报单”；独狼“双地”。
  - 仅选用本地中文 TTS；WebView 未提供时只有合成音效。需要跨设备一致的人声时，将获授权的录音放入槽位后重新打包。
  - `game:event` 的 `play` 携带 `cards`、`kind`、`cardType`、`strength`，后两者由服务端根据牌型计算。
- 大厅提供音效/语音开关、音量滑块、试听按钮（方块4、对K、三带二、顺子、同花顺、报单）；设置存 `localStorage`。
- 首次点击解锁 AudioContext；切后台回来自动恢复；不内置任何商业游戏音频。

## 8. Docker 部署

> ⚠️ 本机未安装 Docker，Dockerfile / docker-compose.yml 已按 pnpm workspace 结构编写但**未实测**；若构建失败请以上文 `pnpm build && pnpm start` 为准。

```bash
docker compose up -d --build
# 打开 http://localhost:8787
docker compose logs -f
```

- 镜像：`node:24-bookworm-slim` 多阶段（corepack 启用 pnpm 12.14.0 → 安装依赖 → 构建前端 → 运行 `tsx apps/server/src/index.ts`）。
- 端口：`${PORT:-8787}:8787`；数据卷 `gx-a3-data:/repo/data` 持久化 SQLite 回放；健康检查 `/api/health`。
- 额外环境变量可按 §4 通过 compose 覆盖（`GX_A3_ALLOW_CLIENT_SEED` 固定为 `0`）。

## 9. 分阶段验证记录（对应交付要求“每阶段给出可运行验证方式”）

| 阶段 | 交付 | 验证方式 | 结果 |
|---|---|---|---|
| 0 | 设计文档、语义澄清清单 | `docs/rules-ambiguities.md`、`docs/socket-protocol.md` 审阅 | 已交付 |
| 1 | 规则引擎包 + 单测 | `pnpm --filter @gx-a3/rules test` | 7 文件 92 项通过 |
| 2 | 服务端（房间/对局/超时/重连/回放/人机/事件广播） | `pnpm --filter @gx-a3/server test` | 2 文件 19 项通过 |
| 3 | 前端（大厅/房间/牌桌/结算/规则/聊天） | `pnpm build` + 浏览器手工 | 构建通过；真实浏览器手工步骤见 §3.1 |
| 4 | 4 客户端 E2E、Docker、README | `pnpm e2e` | 通过（2 局 + 重连 + 回放 + 观战） |
| 5 | 手机端 UI/UX、热点联机（IPv4+本地二维码）、离线音效/语音、事件广播 | `pnpm typecheck` / `pnpm test` / `pnpm build` / `pnpm e2e` + headless 布局几何检查（1280×720、390×844：无横向溢出/无竖排/无面板重叠）+ 实机 socket 冒烟 | 规则 92 项、服务端 19 项全通过；`/api/network` 返回本机 IPv4；`game:event` 广播到玩家与观战者 |

复现全部：

```bash
pnpm install
pnpm test
pnpm typecheck
pnpm build
pnpm e2e
```

## 10. 已知限制与 TODO

- Q12 已确认：仅上局输家本局持双关键牌触发声明免贡。后续局暂按已实现的每局 ♦4 先出；若改按贡牌/名次，请先明确优先级和例外。
- **单进程内存房间**：不引入 Redis；重启服务后进行中的房间丢失（回放日志在 SQLite）。水平扩展需 socket.io Redis adapter + 共享房间状态（未实现）。
- **Docker 未在本机实测**（本机无 Docker）；Dockerfile 构建逻辑与本地 `pnpm build`/`pnpm start` 一致。
- **前端浏览器自动化**：本机无浏览器自动化 CLI，UI 由 `tsc + vite build` 与协议层 socket 测试/E2E 覆盖；未做截图级视觉回归。可用 4 个浏览器标签按 §3.1 手工验证。
- **聊天与昵称敏感词**为基础内置词表，可按需在 `apps/server/src/text.ts` 扩充。
- **UI 美化**：优先规则正确与联机稳定；当前为功能性响应式样式（牌桌 / 弹窗 / 倒计时 / 结算 / 聊天）。
- **回放**：提供 API 读取事件日志用于调试；前端暂未实现回放播放器。
- 对局进行中不可离开房间（只能断线/重连，超时自动托管）；如需要“认输/退出并托管”可后续添加。


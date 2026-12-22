# Socket.IO 协议文档（v1）

服务端权威：客户端**只发送意图**（出哪几张牌、过牌、贡牌、挑牌、回牌、声明独狼），合法性由服务端校验。
服务端仅通过 `room:state` 广播**脱敏视图**（手牌仅本人可见；未公开身份不出现；贡牌任务仅贡牌者可见自己的牌）。

- 连接地址：同源 `/socket.io`（开发环境 Vite 代理到 `SERVER_URL`）。
- 传输：WebSocket（降级 polling 可用）。
- 事件名与载荷均为 JSON。

## 1. 通用

### 1.1 客户端 → 服务端（带 ack 回调）

所有请求事件最后一个参数为 ack 回调：`{ ok: true, ...data }` 或 `{ ok: false, code: string, message: string }`。
常用错误码：

| code | 说明 |
|---|---|
| `INVALID_NAME` | 昵称空/过长/含敏感词或非法字符 |
| `INVALID_CODE` / `ROOM_NOT_FOUND` | 房间码格式错误 / 房间不存在 |
| `ROOM_FULL` | 房间已满 4 人 |
| `ROOM_IN_PROGRESS` | 对局进行中（不可加入/离开/改准备） |
| `NOT_ALL_READY` / `NOT_ENOUGH_PLAYERS` | 未全员准备 / 人数不足 4 |
| `NOT_HOST` | 非房主不能开始 |
| `NOT_IN_ROOM` | 连接未认证到任何房间 |
| `INVALID_RESUME` | 重连 playerId/resumeToken 不匹配 |
| `RATE_LIMITED` | 房间码创建/加入等触发限流 |
| `INVALID_ARGS` | 载荷类型/格式错误 |
| `WRONG_PHASE` / `NOT_YOUR_TURN` / `SETTLED` / `ALREADY_DONE` | 阶段或轮次不合法（规则引擎） |
| `CARD_NOT_IN_HAND` / `DUPLICATE_CARD` / `INVALID_CARD` | 牌不属于本人手牌/重复/未知 |
| `INVALID_PATTERN` / `CANNOT_BEAT` / `MUST_INCLUDE_CARD` / `MUST_LEAD` | 牌型非法/压不过/首手缺 ♦4/领出不能过牌 |
| `NOT_YOUR_DECLARATION` / `TRIBUTE_MISMATCH` / `NOT_YOUR_TRIBUTE` / `NOT_YOUR_RETURN` / `NOT_YOUR_PICK` / `CARD_NOT_IN_POOL` / `AUTO_PICK` | 独狼/贡牌/挑牌/回牌校验失败 |
| `INVALID_CHAT` | 聊天内容为空/过长/敏感词 |
| `SEED_NOT_ALLOWED` | 生产环境禁止客户端指定 seed（仅 `GX_A3_ALLOW_CLIENT_SEED=1` 测试用） |

### 1.2 服务端 → 客户端（推送）

| 事件 | 载荷 | 说明 |
|---|---|---|
| `session:info` | `{ roomCode, playerId, resumeToken }`（玩家）或 `{ roomCode, spectatorId }`（观战） | 认证成功后推送；玩家凭证用于重连（客户端存 localStorage） |
| `room:state` | `PlayerView` / `SpectatorView`（见第 3 节） | 房间/对局权威脱敏视图；任何变化后向房间内每个连接**单独**生成并推送 |
| `room:chat` | `{ id, seat, name, text, at, system? }` | 聊天与系统消息广播 |
| `room:interact` | `{ from, target, kind }` | 同房玩家和观众实时接收。按各自牌桌方位从发起座位飞向目标座位，不写入快照或回放。 |
| `game:event` | `{ handNo, events: RoundEvent[] }` | 规则事件广播给房间内**所有**连接（玩家与观战者），供音效/语音播报使用。`play` 事件含 `seat, cards, kind, cardType, strength, leading`（`cardType` 与旧字段 `kind` 一致，`strength` 为牌型比较键；只发送公开事件，不透传回放或手牌）；`settle` 含 `outcome, ranks, winnerSeats, loserSeats`；还有 `pass`、`reportedOne`、`reportedTwo`、`borrowWind`、`declareDouble`、`tribute*` 等 |

## 2. 客户端意图事件

### 2.1 房间

`code` 和 `roomCode` 均为四位数字字符串，包含前导零，例如 `"0037"`。

| 事件 | 载荷 | 说明 |
|---|---|---|
| `room:create` | `{ name: string, seed?: number }` | 创建房间，成为房主（座位 0）。`seed` 仅测试/E2E 且服务端允许时有效。ack：`{ roomCode }` |
| `room:join` | `{ code, name }` | 加入房间（按座位 1→2→3 顺延，需 `status=waiting`）。ack：`{ roomCode, seat }` |
| `room:spectate` | `{ code, name }` | 以观战身份进入（不占座位，看不到任何手牌）。ack：`{ roomCode }` |
| `room:resume` | `{ code, playerId, resumeToken }` | 断线/刷新后恢复玩家会话（座位、手牌、当前阶段）。新连接会顶掉该玩家旧连接。ack：`{ roomCode, seat }` |
| `room:leave` | `{}` | 离开房间（仅等待阶段或已结算；对局中拒绝，`ROOM_IN_PROGRESS`）。房主离开时房主顺延给下一个非空座位 |
| `room:ready` | `{ ready: boolean }` | 准备/取消准备（仅等待阶段） |
| `room:start` | `{ seed?: number }` | 房主开始：等待阶段 → 需 4 人满且全员准备，创建 `GameSession` 开始第 1 局；已结算（`status=settled`）→ 开始下一局（跨局：洗牌者=上局 ♠A 持有者、贡牌/挑牌/回牌计划；先出者=本局手内拥有 ♦4 的玩家）。`seed` 同 create |
| `room:chat` | `{ text: string }` | 发送聊天（玩家/观战者均可；过滤 200 字、敏感词） |
| `room:interact` | `{ target: 0..3, kind: "flower" / "tomato" / "egg" / "slipper" }` | 已入座玩家局内可向其他座位送花、丢番茄、扔鸡蛋或扔拖鞋，含人机。服务端确定发起座位，每人间隔至少 0.1 秒。 |

### 2.2 游戏意图（服务端先校验身份/阶段/轮次/手牌/牌型）

| 事件 | 载荷 | 说明 |
|---|---|---|
| `game:play` | `{ cards: string[] }` | 出牌（`cards` 为本人手牌中的牌 id，如 `["D4"]`；**1..5 张**）。服务端校验牌型、**本局首手 ♦4**、与上家**同牌型同张数**且更大（不跨牌型、不跨张数） |
| `game:pass` | `{}` | 过牌/要不起/不要接（仅跟牌时可过；领出不能过） |
| `game:tribute` | `{ cards: string[] }` | 贡牌：把“除 ♠A/♠3 外最大的牌”投入牌池；必须与服务端预先计算的任务完全一致，否则 `TRIBUTE_MISMATCH` |
| `game:pick` | `{ cards: [string] }` | 收贡挑选：赢家按名次依次从牌池挑 1 张；只有非最后一名需要调用（最后一名自动获得剩余牌，手动调用返回 `AUTO_PICK`） |
| `game:return` | `{ cards: [string] }` | 回牌（2v2 / 农民胜）：回一张任意手牌给“自己所收贡牌的原贡牌者”；**不能回 ♠A/♠3**（返回 `INVALID_CARD`） |
| `game:returnGive` | `{ cards: [string] }` | **Q9 独狼胜**：独狼收下三张贡牌后，从手牌选 `returnGiveCount`（通常 3）张放入回牌池；不能选 ♠A/♠3 |
| `game:returnPick` | `{ cards: [string] }` | **Q9 独狼胜**：三农民按各自贡牌大小（大者先）依次从回牌池挑 1 张；最后一名自动得剩余（手动调用返回 `AUTO_PICK`） |
| `game:declareDouble` | `{}` | 在 `declareDouble` 阶段声明“独狼”，本局免贡 |
| `game:cancelAuto` | `{}` | 取消自己的托管（本局内重新手动操作） |

## 3. 视图数据结构

### 3.1 `RoomStateView`（公共部分）

```ts
{
  roomCode: string;
  status: "waiting" | "playing" | "settled";
  hostSeat: Seat | null;                // 座位 0..3
  viewers: number;
  players: (PublicPlayerView | null)[]; // 固定长度 4，下标=座位号
  spectators: number;
  round: RoundView | null;              // 未开局为 null
  chat: ChatMessageView[];              // 最近 ≤50 条
  serverTime: number;
}
```

`PublicPlayerView`：`{ seat, playerId, name, connected, ready, role(仅已公开), rank(已完赛名次|null), handCount, reportedOne, reportedTwo, autoPlay, isHost }`。
**不含** `hand`（手牌内容）。

`RoundView`（公共，不含任何未公开手牌）：

```ts
{
  handNo: number;
  firstRound: boolean;
  phase: "dealing" | "declareDouble" | "tributeGive" | "tributePick" | "tributeReturn" | "tributeReturnGive" | "tributeReturnPick" | "playing" | "settled";
  shufflerSeat: Seat;               // 本局洗牌者（首局房主；之后=上局 ♠A 持有者）
  current: Seat | null;             // 当前行动/须行动者
  leader: Seat | null;              // 当前墩领出者
  lastPlay: { seat, cards, kind } | null; // 需要压过的牌（null=领出）
  trickPlays: { seat, cards }[];    // 当前墩已出的牌
  passed: Seat[];                   // 当前墩已过牌者
  finished: Seat[];                 // 已完赛（第 1→n 名）
  reported: Seat[];                 // 报单者（剩 1 张，服务端自动标记）
  reportedTwo: Seat[];              // 报双者（剩 2 张，服务端自动标记）
  revealed: { seat, role }[];       // 已公开的对外身份（不随发牌公开；打出 ♠A/♠3 时公开出牌者；独狼两张关键牌都打出后才显示 doubleLandlord，之前显示 landlord）
  mustInclude: CardId | null;       // 本局第一次领出必须包含的牌（"D4"；每局都有，成功后清空）
  borrowWind: { from: Seat, recipient: Seat } | null; // 无人接手 → 出完者的下家领出新一轮
  tribute: {
    exempt: boolean;                // 当前免贡生效
    exemptionApplied: boolean;
    declareSeat: Seat | null;       // 公共视图固定为 null；声明阶段两处 current 也为 null，仅本人收到 you.task；贡齐前 returnPickTasks 为空
    giveTasks: { giver, done, cards: CardId[]|null }[]; // 贡牌任务；cards=null 表示非本人未公开
    pool: CardId[];                 // 已贡入牌池、待挑走的牌（公开）
    pickTasks: { seat, done, cards: CardId[]|null }[]; // 收贡顺序（赢家按名次）；最后一名自动得剩余
    returnTasks: { giver, receiver, done, card }[];    // 回牌给“原贡牌者”（2v2 / 农民胜）
    returnGiveSeat: Seat | null;      // Q9 独狼胜：该座位（独狼）负责选回牌
    returnGiveCount: number;          // Q9 独狼胜：需选回牌张数（通常 3）
    returnPool: CardId[];             // Q9 回牌池（独狼选出，三农民按贡牌大小依次挑选）
    returnPickTasks: { seat, tributeCard, done, card }[]; // Q9 回牌挑选顺序（按 tributeCard 降序）；最后一名自动得剩余
    current: Seat | null;           // 当前贡牌/挑牌/回牌行动者
  };
  result: { outcome, ranks, winnerSeats, loserSeats } | null; // 结算
  match: { handNo, shufflerSeat, prevOutcome, prevRanks };
  deadline: number | null;          // 当前行动者超时时刻（epoch ms）
  autoPlay: boolean[];              // 各座位托管状态（长度 4）
}
```

`PlayerView` = `RoomStateView & { you: { seat, playerId, hand: CardId[], task } }`：

```ts
task =
  | { kind: "declareDouble" }
  | { kind: "tribute"; cards: CardId[] }
  | { kind: "pick"; pool: CardId[] }
  | { kind: "return"; receiver: Seat }
  | { kind: "returnGive"; count: number; pool: CardId[] }   // Q9 独狼胜：独狼选 count 张回牌
  | { kind: "returnPick"; pool: CardId[] }                  // Q9 独狼胜：农民按贡牌大小顺序挑回牌
  | { kind: "play"; mustInclude: CardId|null; leading: boolean; lastPlay: LastPlayView|null }
  | { kind: "pass"; lastPlay: LastPlayView|null }
  | { kind: "wait" };
```

`SpectatorView` = `RoomStateView & { you: { spectator: true } }`（无 `hand`、无 `task`、无 `seat`）。

**脱敏规则**：
- `players[].hand` 不存在；只有 `you.hand` 是自己的手牌；
- `round.revealed` 只含已公开的对外身份（**不随发牌公开**；打出 ♠A/♠3 时公开出牌者；**独狼先打出一张时显示地主，两张都打出后才显示独狼**）；
- `giveTasks[].cards`：仅当该任务已完成、已结算、或查看者就是该任务贡牌者时才给出具体牌，否则为 `null`；
- `tribute.pool` 与 `pickTasks[].cards` 为公开信息（贡牌入池、挑牌结果所有人可见）；
- `tribute.returnPool` 与 `returnPickTasks[].tributeCard` 为公开信息（独狼选出的回牌、各农民所贡牌用于决定挑选顺序）；
- 观战者不收任何 `hand` 字段；
- `getSocket()` 收到的每个 `room:state` 都是服务端按该连接身份单独生成，不存在“带全量手牌再前端裁剪”的做法。

### 3.2 牌 id 约定

- 花色前缀：`D` 方块、`C` 梅花、`H` 红心、`S` 黑桃；点数后缀：`4 5 6 7 8 9 10 J Q K A 2 3`。
- 例：`D4`=方块4，`SA`=黑桃A，`S3`=黑桃3，`H10`=红心10。

## 4. 阶段与状态迁移（服务端）

```
room:start
  → dealing（发牌：不用骰子，从座位 0 起逆时针 13 轮 → 身份/♦4/上一局信息 → 贡牌计划）
  → declareDouble?  （上一局输家同时持 ♠A 与 ♠3：仅该玩家可声明；超时自动声明；声明→免贡）
  → tributeGive?    （按贡牌任务顺序逐人贡牌；贡牌入池，不直接给赢家；超时自动贡规定牌）
  → [独狼胜] 三张贡牌收齐 → 独狼收下（tributeCollected）→ tributeReturnGive（独狼选 3 张手牌放回牌池，不能选 ♠A/♠3）
       → tributeReturnPick（三农民按各自贡牌大小顺序依次从回牌池挑 1 张；最后一名自动得剩余）→ playing
  → [2v2 / 农民胜] tributePick?（赢家按名次依次从牌池挑 1 张；最后一名自动获得剩余牌；超时自动挑最小）
       → tributeReturn?（赢家按收贡顺序逐人回任意一张给原贡牌者，不能回 ♠A/♠3；超时自动回最小牌）
  → playing         （领出者：手内拥有 ♦4 的玩家——不论贡牌/输赢；**每局**第一次领出必须含 ♦4）
      出牌 → 剩 2 张自动报双、剩 1 张自动报单 → 出完者完赛 → 前缀判定（可判定→settled；否则其余有牌玩家依次接/过）
      一墩结束：最大牌者领出；若最大牌者已完赛且其余有牌玩家都过（无人接手）→ 借风：出完者的下家领出新一轮
  → settled（写入回放日志；房主 room:start → 下一局：洗牌者=本局 ♠A 持有者，贡牌/挑牌/回牌按上一局结果）
```

## 5. 重连与断线

1. 客户端创建/加入成功后保存 `session:info` 的 `{ roomCode, playerId, resumeToken }`。
2. 断线：服务端 `markDisconnected` 将玩家标记 `connected=false`，保留座位、手牌、阶段；超时计时继续（自动走默认动作/托管）。
3. 重连：客户端 `room:resume { code, playerId, resumeToken }`（新 socket）；服务端校验令牌、顶掉旧连接、重新推送 `room:state` 与 `session:info`。
4. 同一玩家重复 resume 幂等（旧 socket 被 disconnect，新 socket 获得视图）。

## 6. HTTP 接口

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/health` | `{ ok: true, service, time, rooms }` |
| GET | `/api/rules` | 公开规则配置摘要（牌型/顺子表/胜负表/贡牌参数），不泄露对局状态 |
| GET | `/api/network` | 本机非回环 IPv4 地址与端口（热点/局域网联机展示 + 本地二维码），只含网络地址，不含对局状态 |
| GET | `/api/replay/:room` | 该房间最近 100 局回放摘要列表 |
| GET | `/api/replay/:room/:handNo` | 单局回放：`{ outcome, ranks, events[], finishedAt }` |

生产环境服务端同时托管 `apps/web/dist` 静态站点（`WEB_DIST` 指向时）。

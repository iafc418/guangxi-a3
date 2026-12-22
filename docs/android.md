# 广西烟三 · Android v0.1.10

## 手机开房

1. 所有人安装 `广西烟三v0.1.10-记牌器与自由拖牌版.apk`。本次保留 v0.1.10（版本码 11），同桌设备需要使用同一份新包。由新版房主开房，记牌器可在重连时恢复整局出牌数。
2. 房主打开个人热点或连接 Wi-Fi，在大厅点「热点开房」，确认昵称和开房网络后点「创建房间」。系统直接进入等候房间。主机保持前台。
3. 好友连上同一热点，打开游戏，在大厅等待几秒。核对四位房间码，填入昵称，点「加入房间」。已入座的玩家不会被邀请打断。
4. 找不到邀请时用「扫码加入」。点房间二维码可放大。已连接同一主机的玩家也可在大厅输入四位房间码，保留开头的零。等候页和牌桌上均可点房间码复制。
5. 手机主机用 TCP 8787 处理游戏，用 UDP 8787 回应同网段的房间发现请求。只公布仍能加入的等待房间的四位码，不含昵称、座位凭证或手牌。系统限制局域网访问、网络隔离或防火墙可能影响发现。请使用可信网络。

## 电脑开服（可选，支持浏览器）

包名 `cn.gxa3.poker`，最低 API 23，目标 API 35。调试包支持局域网明文连接。

1. 复制 APK 到手机，在文件管理器打开，按提示允许本次来源安装，安装后可关闭该授权。或开启 USB 调试、授权电脑后，在项目根目录运行 `adb install -r apps/web/android/app/build/outputs/apk/debug/app-debug.apk`。不同签名不能直接覆盖；卸载会丢失本机重连凭证，先结束对局。
2. **仅电脑模式需要以下服务。** 在电脑或已有兼容环境的 Termux/服务器上，进入 guangxi-a3，使用 Node 24、pnpm 12。首次 `pnpm install --frozen-lockfile`，然后 `pnpm build`、`pnpm start`。保持进程运行，默认监听 0.0.0.0:8787。重启进程会丢失进行中的房间，SQLite 回放不会恢复房间。
3. 同一 WiFi/热点，选主机实际联网网卡的 IPv4，例如 `http://192.168.1.20:8787`，不要填手机 localhost、0.0.0.0、虚拟网卡或照抄示例 IP。先用手机浏览器打开该地址的 `/api/health`；不通则核对端口、专用网络防火墙和热点客户端隔离。若浏览器可用而 App 不通，检查 WebSocket 升级和系统 WebView 混合内容限制，可换可信 HTTPS。仅可信局域网使用 Debug HTTP，明文会传输手牌和会话凭证。
4. 点大厅左上角的联机按钮，展开「手动设置服务器」，输入地址并测试连接，成功后点「保存并连接」。填写昵称，创建房间。房主是游戏管理员，不是网络主机。其余三台用 App 扫房间二维码，核对服务器与四位数字房间码，再确认连接、填写昵称并作为玩家加入；也可先选相同服务器再手输四位数字码。拒绝相机权限不影响手动加入。扫码不自动打开外部页面。四人准备后房主开始；可加人机补位。浏览器玩家可直接打开相同的 Web 地址。
5. 手动配置用完整源地址，不加路径、账号或参数。公网用 `https://game.example.org` 或等价 `wss://game.example.org`，反代 `/socket.io/` 支持 WebSocket Upgrade，证书链受设备信任；允许 App 源 `https://localhost`。不要公开未受保护的回放或内部网络接口。Debug 仅在客户端允许 10/8、172.16/12、192.168/16 的 HTTP IPv4；Release 只接受 HTTPS/WSS。二维码仅接受 HTTP(S) 的 `/room/四位数字码`。切换服务器不会转移凭证；连接测试只验证 Socket.IO 握手，不证明对方可信或版本一致。

## 可复现构建

根目录执行。首次安装和构建需联网获取依赖；运行时 UI、二维码和解码器均在本地。此电脑的 PowerShell 环境如下，其他机器换成自己的 JDK 21 和 Android SDK 35（含 Build Tools 35.0.0、34.0.0、Platform Tools）。

```powershell
$r='E:\gx-a3-toolchain-1621'
$env:ANDROID_HOME="$r\sdk"
$env:JAVA_HOME="$r\jdk"
$env:GRADLE_USER_HOME="$r\gradle-home"
$env:TEMP=$r; $env:TMP=$r
$env:PATH="$env:JAVA_HOME\bin;$env:ANDROID_HOME\platform-tools;$env:PATH"
pnpm install --frozen-lockfile
pnpm typecheck
pnpm test
pnpm e2e
pnpm android:debug
pnpm build
pnpm start
```

`pnpm android:sync` 仅执行调试前端构建与 Capacitor 同步；`pnpm android:debug` 自动执行上述步骤并调用 Gradle Wrapper 8.11.1。不要同时执行 Web 与 Android 构建，两者共用 dist。Web 单独发布运行 `pnpm build`，更新服务端需另外部署并重启；改 APK 内页面/音频须重打包安装，App 不从远端加载网页。新旧客户端与服务器应保持协议兼容。

## 正式签名（未用个人密钥实际发布）

增加 app/build.gradle 的 versionCode、更新 versionName，运行 `pnpm android:release` 以关闭 LAN 明文并同步正式资源。可用 Android Studio 打开 apps/web/android，Build → Generate Signed Bundle / APK，选择 release、自己的密钥和别名；或在根目录执行下列命令。首次才生成密钥，存放于仓库外并离线备份，密码交互输入，后续更新必须使用原密钥。

```powershell
$b="$env:ANDROID_HOME\build-tools\35.0.0"
$ks="$env:USERPROFILE\gx-a3-release.jks"
if (!(Test-Path $ks)) { keytool -genkeypair -keystore $ks -alias gxa3 -keyalg RSA -keysize 3072 -validity 10000 }
& "$b\zipalign.exe" -f -v 4 apps/web/android/app/build/outputs/apk/release/app-release-unsigned.apk gx-aligned.apk
& "$b\apksigner.bat" sign --ks $ks --ks-key-alias gxa3 --out gx-release.apk gx-aligned.apk
& "$b\apksigner.bat" verify --verbose --print-certs gx-release.apk
```

## 四台真机验收清单（待执行）

- 断开外网保留局域网，冷启动检查图标、启动页、竖屏、沉浸栏。A 建房，B 扫码后取消再扫，C 手输，D 拒绝相机再手输；测试相机退出释放，检查房主等待时离开后的顺延。开局后返回先关抽屉，再确认回大厅，回大厅并非退座。
- 四人准备开局，核对每人仅见自己 13 张，旁观者无手牌。窄屏检查长昵称、状态、倒计时、左右拖牌、上提横滑连选、记牌器开关、快捷用语、聊天键盘、手势区和底栏。验证 ♦4 首出、同型同张数压制、关键牌公开、借风、报双报单、结算和下一局贡回牌。沿用每局首手带 ♦4；未改为按上局名次领出。
- 各机首次点按解锁，在大厅的「声音」面板试听方块4、黑桃A、对K、对2、三带二、顺子、同花顺、报单；检查开关、音量、重启保存。实战四机核对单张花色+点数、对子无花色、过牌“不要”、报单及结算。切后台再返回，若系统暂停播放先再点一下。当前没有预录人声；本地音频缺失时效果音用 Web Audio 合成，语音只用 WebView 暴露的本地中文 TTS。设备无此能力时可能只有效果音；可按声音清单放入有授权的本地录音再构建。
- B 断网再连、C 切后台再回、D 强停重开，检查恢复原座与最新手牌、不重复动作；连续两个行动超时（默认每次 30 秒）检查托管。测试临时断网不删除会话，切换服务器不发送原令牌。公网另测 HTTPS/WSS。没有设备实测前不能把这些项目视作通过。

## 改动索引与验证记录

- 构建：根 package.json、pnpm-lock.yaml、scripts/android.mjs、apps/web/package.json、capacitor.config.ts、android/（Gradle、主/调试清单、MainActivity、图标、主题、启动页）。系统权限为 INTERNET、ACCESS_NETWORK_STATE、ACCESS_WIFI_STATE 和 CAMERA；另有 AndroidX 自动声明的应用自身签名权限，不申请录音、定位或存储。
- apps/web/src：main.tsx、App.tsx、styles.css；endpoint.ts、socket.ts、network.ts、qr.ts、serverSettings.css；pages 下 ServerSettings、Lobby、Room、RoomLanPanel、Rules、Table；table-mobile.css、audio.ts、audioEvents.ts。另有 public/sounds/README.md 与 test 下 endpoint、qr 测试。
- apps/server：src/server.ts、src/views.ts、test/socket.test.ts、test/privacy.test.ts；只广播公开事件，隐藏未提交贡牌的预计算顺序与声明者。规则引擎未改。文档见 README、docs/socket-protocol.md、docs/rules-ambiguities.md。
- 已通过：全仓类型检查、Web 生产构建、规则 92 项、服务端 23 项、客户端 6 项（含两种二维码矩阵解码，不含摄像头）、四个 Socket.IO 客户端两局 E2E（恢复、观战、回放）、Debug 构建和 apksigner v1/v2 验签。aapt 核对名称、权限、SDK；包内有本地首页、JS、CSS、jsQR 和音频清单。ADB 未发现设备；未执行真机安装、相机、音频、实际公网和正式签名验证。

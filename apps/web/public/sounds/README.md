# 本地音效包（可选覆盖）

本目录用于放置**可选的**本地音效文件；不放任何文件也能正常运行（缺失时自动使用 Web Audio 合成音效，离线可用）。

- 文件名：`<slot>.mp3`（优先）/ `<slot>.ogg` / `<slot>.wav`
- 槽位：single、pair、triple、triple_pair、straight、flush、four_one、straight_flush、pass、report、double_landlord、tribute、borrow_wind、win、lose、draw、countdown
- 语音槽位：`voice/single/{suit}_{rank}.mp3`（如 `voice/single/D_4.mp3` = 方块4）、`voice/pair/{rank}.mp3`（如 `voice/pair/K.mp3` = 对K）
- 只放你有使用权的音频，不要使用商业游戏音频。
- 背景音乐 BGM：默认是 `src/audio.ts` 用 Web Audio 原创合成的欢快斗地主风格循环旋律（**非腾讯《欢乐斗地主》官方原曲**）。如有自录或已获明确合法授权、允许随应用分发的循环音乐，可放 `bgm/loop.mp3`（或 .ogg/.wav）覆盖；来源与许可请记录在 `bgm/README.md`。BGM 缺失时自动回退到合成循环。

文件随前端构建，网页从同源读取，Android 壳从内置资源读取；更新后需重新构建并同步到壳。音效与录音都按 mp3、ogg、wav 顺序尝试。缺录音时只使用系统明确标记为本地（localService）的中文声音；无本地中文声音或 WebView 不支持语音时，只播放对应的音效，不调用在线 TTS。

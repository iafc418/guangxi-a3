// 仅使用应用内的音频、Web Audio 和明确标为本地的中文语音。
export type SoundSlot =
  | "single" | "pair" | "triple" | "triple_pair" | "straight" | "flush"
  | "four_one" | "straight_flush" | "pass" | "report" | "double_landlord"
  | "tribute" | "borrow_wind" | "win" | "lose" | "draw" | "countdown";

export interface AudioSettings { muted: boolean; voice: boolean; volume: number; bgm: boolean; bgmVolume: number }
const SETTINGS_KEY = "gxa3.audio.settings";
const DEFAULT_SETTINGS: AudioSettings = { muted: false, voice: true, volume: 0.8, bgm: true, bgmVolume: 0.6 };
function clampVolume(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : fallback;
}
function normalize(s: Partial<AudioSettings>): AudioSettings {
  return {
    muted: s.muted === true, voice: s.voice !== false,
    volume: clampVolume(s.volume, DEFAULT_SETTINGS.volume),
    // 旧版本存档没有 bgm 字段：默认开启背景音乐与独立音量。
    bgm: s.bgm !== false,
    bgmVolume: clampVolume(s.bgmVolume, DEFAULT_SETTINGS.bgmVolume),
  };
}
export function loadSettings(): AudioSettings {
  try { return normalize(JSON.parse(localStorage.getItem(SETTINGS_KEY) || "{}")); }
  catch { return { ...DEFAULT_SETTINGS }; }
}
export function saveSettings(s: AudioSettings): void {
  try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(s)); } catch { /* 隐私模式 */ }
}

// 波形、音高、单音时长、起音间隔（秒）
const tones: Record<SoundSlot, [OscillatorType, number[], number, number]> = {
  single: ["triangle", [880], .07, 0], pair: ["triangle", [880,990], .06, .09],
  triple: ["sine", [520], .16, 0], triple_pair: ["sine", [520,760], .12, .12],
  straight: ["triangle", [523,659,784,1047], .09, .06], flush: ["sine", [587,698,880,1175], .09, .065],
  four_one: ["sawtooth", [220,330], .2, .1], straight_flush: ["square", [523,659,784,1047,1319,1568], .09, .05],
  pass: ["sine", [300], .06, 0], report: ["square", [1200,1200], .12, .16],
  double_landlord: ["sawtooth", [440,554,659,880], .09, .08], tribute: ["sine", [392], .14, 0],
  borrow_wind: ["triangle", [440,587,440], .09, .07], win: ["triangle", [523,659,784,1047,1319], .09, .1],
  lose: ["sine", [440,349,294,220], .09, .14], draw: ["sine", [523,523], .09, .12],
  countdown: ["square", [1000], .05, 0],
};

// 背景音乐：本项目原创合成的欢快纸牌/斗地主风格循环旋律（五声音阶 + 低音与打击节奏），
// 不是腾讯《欢乐斗地主》官方原曲，也未采样任何商业游戏音频。
// 可在 public/sounds/bgm/loop.{mp3,ogg,wav} 放自行录制或已获合法授权的音乐覆盖；缺失时用下方合成兜底。
const BGM_PATH = "bgm/loop";
const BGM_BPM = 132;
const BGM_STEP_SECONDS = 30 / BGM_BPM; // 八分音符时长
const BGM_MIX = 0.7; // 再叠加用户设置的 bgmVolume 与总音量
// C 大调五声音阶（C D E G A），8 小节共 64 个八分音符，0 为休止；低音每小节两拍。
const BGM_MELODY: readonly number[] = [
  76, 76, 79, 76, 74, 72, 69, 72,
  74, 74, 76, 74, 72, 69, 67, 69,
  76, 79, 81, 79, 76, 74, 72, 74,
  76, 76, 74, 72, 69, 67, 69, 0,
  79, 79, 76, 79, 81, 81, 79, 76,
  74, 74, 76, 74, 72, 74, 76, 0,
  76, 79, 76, 74, 72, 69, 72, 74,
  76, 74, 72, 69, 67, 69, 72, 0,
];
const BGM_BASS: readonly number[] = [48, 45, 48, 43, 48, 45, 48, 43];
const midiToHz = (midi: number): number => 440 * 2 ** ((midi - 69) / 12);

class AudioEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private settings = loadSettings();
  private buffers = new Map<string, Promise<AudioBuffer | null>>();
  private effects = new Set<AudioScheduledSourceNode>();
  private effectId = 0;
  private voiceId = 0;
  private voiceSource: AudioBufferSourceNode | null = null;
  private utterance: SpeechSynthesisUtterance | null = null;
  private voiceTail = Promise.resolve();
  private finishVoice: (() => void) | null = null;
  // BGM 与 effects/voice 分开管理：静音或切后台时一起暂停，但互不打断。
  private bgmGain: GainNode | null = null;
  private bgmSource: AudioBufferSourceNode | null = null;
  private bgmVoices = new Set<OscillatorNode>();
  private bgmTimer: ReturnType<typeof setInterval> | null = null;
  private bgmActive = false;
  private bgmToken = 0;
  private bgmNextTime = 0;
  private bgmStep = 0;

  constructor() {
    if (typeof document !== "undefined") document.addEventListener("visibilitychange", () => {
      if (document.hidden) {
        this.stopAll();
        void this.ctx?.suspend().catch(() => {});
      } else this.resumeOnForeground();
    });
  }

  private get audible(): boolean {
    return !this.settings.muted && this.settings.volume > 0 && !document.hidden;
  }
  private get bgmAudible(): boolean {
    return !this.settings.muted && this.settings.bgm && this.settings.volume > 0
      && this.settings.bgmVolume > 0 && !document.hidden;
  }
  getSettings(): AudioSettings { return { ...this.settings }; }
  updateSettings(patch: Partial<AudioSettings>): void {
    this.settings = normalize({ ...this.settings, ...patch });
    saveSettings(this.settings);
    if (this.master) this.master.gain.value = this.settings.muted ? 0 : this.settings.volume;
    if (!this.audible) {
      this.stopAll();
    } else {
      // 只调整对应通道，背景音乐开关/音量不影响正在播放的出牌音效与语音。
      if (!this.settings.voice || (this.utterance && patch.volume !== undefined)) this.stopVoice();
      this.syncBgm();
    }
  }

  unlock(): void {
    if (!this.ctx || this.ctx.state === "closed") {
      try {
        const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const ctx = new Ctor();
        const master = ctx.createGain();
        master.gain.value = this.settings.muted ? 0 : this.settings.volume;
        master.connect(ctx.destination);
        this.ctx = ctx;
        this.master = master;
        this.bgmGain = null;
        this.stopBgm();
      } catch { return; }
      try { window.speechSynthesis?.getVoices(); } catch { /* Android WebView 可能没有 TTS */ }
    }
    this.resumeOnForeground();
  }
  get isUnlocked(): boolean { return this.ctx?.state === "running"; }
  resumeOnForeground(): void {
    if (document.hidden || !this.ctx || this.ctx.state === "closed") return;
    if (this.ctx.state === "running") { this.syncBgm(); return; }
    void this.ctx.resume().then(() => this.syncBgm()).catch(() => {});
  }

  /** 大厅“试听背景音乐”：开启 BGM 并从头播放（仍受总静音/音量与切后台规则约束）。 */
  restartBgm(): void {
    this.unlock();
    if (!this.settings.bgm) this.updateSettings({ bgm: true });
    this.stopBgm();
    if (this.ctx && this.ctx.state === "running") this.syncBgm();
  }

  // 复用在途加载；SPA/WebView 缺文件时可能返回 200 + index.html，不能只检查 HEAD。
  private load(path: string): Promise<AudioBuffer | null> {
    const cached = this.buffers.get(path);
    if (cached) return cached;
    const pending = this.decode(path);
    this.buffers.set(path, pending);
    return pending;
  }
  private async decode(path: string): Promise<AudioBuffer | null> {
    const ctx = this.ctx;
    if (!ctx || !/^[a-zA-Z0-9_]+(?:\/[a-zA-Z0-9_]+)*$/.test(path)) return null;
    for (const ext of ["mp3", "ogg", "wav"]) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 900);
      try {
        const response = await fetch(`${import.meta.env?.BASE_URL || "/"}sounds/${path}.${ext}`, {
          mode: "same-origin", redirect: "error", signal: controller.signal,
        });
        if (!response.ok || response.headers.get("content-type")?.includes("text/html")) continue;
        return await ctx.decodeAudioData(await response.arrayBuffer());
      } catch { /* 不支持或文件缺失，试下一种编码 */ }
      finally { clearTimeout(timeout); }
    }
    return null;
  }

  private stopEffects(): void {
    this.effectId++;
    for (const node of this.effects) {
      node.disconnect();
      try { node.stop(); } catch { /* 已结束 */ }
    }
    this.effects.clear();
  }
  private stopAll(): void { this.stopVoice(); this.stopEffects(); this.stopBgm(); }

  // ── 背景音乐（独立于 effects/voice 的循环通道）────────────────────────────
  private stopBgm(): void {
    this.bgmToken++;
    this.bgmActive = false;
    if (this.bgmTimer !== null) { clearInterval(this.bgmTimer); this.bgmTimer = null; }
    const source = this.bgmSource;
    this.bgmSource = null;
    if (source) { source.onended = null; source.disconnect(); try { source.stop(); } catch { /* 已结束 */ } }
    for (const osc of this.bgmVoices) { osc.onended = null; osc.disconnect(); try { osc.stop(); } catch { /* 已结束 */ } }
    this.bgmVoices.clear();
    this.bgmSource = null;
  }
  /** 根据设置/前后台/解锁状态启动或停止循环 BGM（幂等，可由 App 多次调用）。 */
  private syncBgm(): void {
    const ctx = this.ctx, master = this.master;
    if (!ctx || !master) return;
    if (!this.bgmAudible || ctx.state !== "running") { this.stopBgm(); return; }
    if (!this.bgmGain) {
      this.bgmGain = ctx.createGain();
      this.bgmGain.connect(master);
    }
    this.bgmGain.gain.value = this.settings.bgmVolume * BGM_MIX;
    if (this.bgmActive) return;
    this.bgmActive = true;
    const token = ++this.bgmToken;
    void this.load(BGM_PATH).then(buffer => {
      if (token !== this.bgmToken || !this.bgmAudible || !this.bgmGain || !this.ctx) return;
      if (buffer) this.startBgmBuffer(buffer, token);
      else this.startBgmSynth(token);
    }).catch(() => { if (token === this.bgmToken) this.stopBgm(); });
  }
  private startBgmBuffer(buffer: AudioBuffer, token: number): void {
    const ctx = this.ctx, gain = this.bgmGain;
    if (!ctx || !gain || token !== this.bgmToken || !this.bgmAudible) return;
    try {
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.loop = true;
      src.connect(gain);
      src.onended = () => { if (this.bgmSource === src) { this.bgmSource = null; this.bgmActive = false; } };
      this.bgmSource = src;
      src.start();
    } catch { this.startBgmSynth(token); }
  }
  // 无本地文件时合成：132 BPM 五声音阶旋律 + 低音 + 轻打击，8 小节无缝循环。
  private startBgmSynth(token: number): void {
    const ctx = this.ctx;
    if (!ctx || token !== this.bgmToken || !this.bgmAudible) return;
    this.bgmStep = 0;
    this.bgmNextTime = ctx.currentTime + 0.06;
    const tick = () => {
      if (token !== this.bgmToken || !this.bgmAudible || !this.ctx || this.ctx.state !== "running" || !this.bgmGain) return;
      const now = this.ctx.currentTime;
      // 若音频时钟被系统暂停过，避免恢复时一次性补播一大串音符。
      if (this.bgmNextTime < now - 0.1) this.bgmNextTime = now + 0.05;
      let guard = 0;
      while (this.bgmNextTime < now + 0.3 && guard++ < 8) {
        this.scheduleBgmStep(this.bgmStep, this.bgmNextTime);
        this.bgmStep = (this.bgmStep + 1) % BGM_MELODY.length;
        this.bgmNextTime += BGM_STEP_SECONDS;
      }
    };
    tick();
    this.bgmTimer = setInterval(tick, 40);
  }
  private scheduleBgmStep(step: number, when: number): void {
    const gain = this.bgmGain;
    if (!gain) return;
    const bar = Math.floor(step / 8) % BGM_BASS.length;
    const inBar = step % 8;
    const melody = BGM_MELODY[step];
    if (melody) this.bgmTone("triangle", midiToHz(melody), when, 0.24, 0.16, 0.012, gain);
    if (inBar === 0 || inBar === 4) {
      this.bgmTone("sine", midiToHz(BGM_BASS[bar]), when, 0.32, 0.17, 0.015, gain);
      this.bgmTone("sine", 90, when, 0.1, 0.09, 0.006, gain);
    } else if (inBar === 2 || inBar === 6) {
      this.bgmTone("triangle", midiToHz(BGM_BASS[bar] + 7), when, 0.22, 0.1, 0.012, gain);
    }
    if (inBar % 2 === 0) this.bgmTone("square", 1300, when, 0.04, 0.028, 0.004, gain);
  }
  private bgmTone(type: OscillatorType, freq: number, when: number, duration: number, peak: number, attack: number, out: GainNode): void {
    const ctx = this.ctx;
    if (!ctx) return;
    try {
      const osc = ctx.createOscillator(), gain = ctx.createGain();
      osc.type = type;
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, when);
      gain.gain.exponentialRampToValueAtTime(peak, when + attack);
      gain.gain.exponentialRampToValueAtTime(0.0001, when + duration);
      osc.connect(gain);
      gain.connect(out);
      this.bgmVoices.add(osc);
      osc.onended = () => { this.bgmVoices.delete(osc); gain.disconnect(); };
      osc.start(when);
      osc.stop(when + duration + 0.02);
    } catch { /* 解码/时钟异常时保持静音，不影响出牌 */ }
  }
  private track(node: AudioScheduledSourceNode): void {
    this.effects.add(node);
    node.onended = () => this.effects.delete(node);
  }
  play(slot: SoundSlot): void {
    if (!this.audible) return;
    this.unlock();
    if (!this.ctx || !this.master) return;
    // A single batch may contain play + report + settle. Do not cancel earlier cues.
    const id = this.effectId;
    void this.load(slot).then(buffer => {
      if (id !== this.effectId || !this.audible || !this.ctx || !this.master) return;
      if (buffer) {
        const node = this.ctx.createBufferSource();
        node.buffer = buffer;
        node.connect(this.master);
        this.track(node);
        node.start();
      } else this.synthesize(slot);
    }).catch(() => {});
  }
  private synthesize(slot: SoundSlot): void {
    const ctx = this.ctx, master = this.master;
    if (!ctx || !master) return;
    const [type, notes, duration, gap] = tones[slot];
    notes.forEach((freq, index) => {
      const start = ctx.currentTime + index * gap;
      const osc = ctx.createOscillator(), gain = ctx.createGain();
      osc.type = type;
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(.0001, start);
      gain.gain.exponentialRampToValueAtTime(.22, start + .01);
      gain.gain.exponentialRampToValueAtTime(.0001, start + duration);
      osc.connect(gain); gain.connect(master);
      this.track(osc);
      osc.start(start); osc.stop(start + duration + .02);
    });
  }

  // 新报牌打断旧报牌，同一动作附带的报单/报双排在牌型之后。
  speak(text: string, slotPath?: string, append = false): void {
    if (!this.audible || !this.settings.voice || !text) return;
    this.unlock();
    if (!append) this.stopVoice();
    const id = this.voiceId;
    this.voiceTail = this.voiceTail.then(async () => {
      if (id !== this.voiceId) return;
      const buffer = slotPath ? await this.load(`voice/${slotPath.replace(/\.(mp3|ogg|wav)$/i, "")}`) : null;
      if (id !== this.voiceId || !this.audible || !this.settings.voice) return;
      await this.say(text, buffer);
    }).catch(() => {});
  }
  private say(text: string, buffer: AudioBuffer | null): Promise<void> {
    return new Promise(resolve => {
      // 防止 WebView 漏发结束事件而卡住后续队列。
      const timer = setTimeout(() => this.cancelVoice(), Math.max(4000, (buffer?.duration ?? 0) * 1000 + 500));
      const finish = () => {
        if (this.finishVoice !== finish) return;
        clearTimeout(timer);
        this.finishVoice = this.voiceSource = this.utterance = null;
        resolve();
      };
      this.finishVoice = finish;
      if (buffer && this.ctx && this.master) {
        try {
          const src = this.ctx.createBufferSource();
          src.buffer = buffer;
          src.connect(this.master);
          src.onended = finish;
          src.start();
          this.voiceSource = src;
          return;
        } catch { /* 继续尝试本地中文声音 */ }
      }
      try {
        const synth = window.speechSynthesis;
        const voice = synth?.getVoices().find(v => v.localService === true && /^zh(?:[-_]|$)/i.test(v.lang));
        // 不用浏览器默认或联网声音；事件已同步调用 play()，保留本地提示音。
        if (!voice) return finish();
        const utter = new SpeechSynthesisUtterance(text);
        utter.voice = voice;
        utter.lang = voice.lang;
        utter.rate = 1.05;
        utter.volume = this.settings.volume;
        utter.onend = utter.onerror = finish;
        this.utterance = utter;
        synth.speak(utter);
      } catch { finish(); }
    });
  }
  private cancelVoice(): void {
    const src = this.voiceSource, utter = this.utterance;
    this.finishVoice?.();
    if (src) { src.disconnect(); try { src.stop(); } catch { /* 已结束 */ } }
    if (utter) { try { window.speechSynthesis.cancel(); } catch { /* 已关闭 */ } }
  }
  stopVoice(): void {
    this.voiceId++;
    this.voiceTail = Promise.resolve();
    this.cancelVoice();
  }
}
export const audio = new AudioEngine();

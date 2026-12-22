import { useState } from "react";
import { audio } from "../audio.js";
import { preview } from "../audioEvents.js";

const samples = [
  ["single", "方块4"], ["spadeA", "黑桃A"], ["pair", "对K"], ["pair2", "对2"],
  ["triple_pair", "三带二"], ["straight", "顺子"], ["straight_flush", "同花顺"], ["report", "报单"],
] as const;

export function AudioSettingsPanel() {
  const [settings, setSettings] = useState(audio.getSettings());
  const update = (patch: Partial<typeof settings>) => {
    audio.unlock();
    audio.updateSettings(patch);
    setSettings(audio.getSettings());
  };
  return (
    <div className="audio-panel">
      {([["muted", "游戏音效"], ["voice", "语音播报"], ["bgm", "背景音乐"]] as const).map(([key, label]) =>
        <label key={key} className="audio-toggle">
          {label}
          <input type="checkbox" role="switch" checked={key === "muted" ? !settings.muted : settings[key]}
            onChange={e => update({ [key]: key === "muted" ? !e.target.checked : e.target.checked })} />
        </label>
      )}
      {([["volume", "音效音量"], ["bgmVolume", "音乐音量"]] as const).map(([key, label]) =>
        <label key={key} className="audio-volume">
          <span>{label}</span>
          <input type="range" min="0" max="1" step="0.05" value={settings[key]}
            onChange={e => update({ [key]: Number(e.target.value) })} />
          <span>{Math.round(settings[key] * 100)}%</span>
        </label>
      )}
      <button className="btn ghost" onClick={() => { audio.unlock(); audio.restartBgm(); setSettings(audio.getSettings()); }}>
        试听背景音乐
      </button>
      <details>
        <summary>试听报牌</summary>
        <div className="audio-samples">{samples.map(([kind, text]) =>
          <button key={kind} className="btn small" onClick={() => { audio.unlock(); preview(kind); }}>{text}</button>
        )}</div>
      </details>
    </div>
  );
}

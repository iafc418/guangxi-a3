import { describe, expect, it } from "vitest";
import { validateName, validateChat, normalizeRoomCode, cleanText } from "../src/text.js";
import { RateLimiter } from "../src/rateLimit.js";

describe("昵称过滤", () => {
  it("合法昵称", () => {
    expect(validateName("  小明_01  ")).toEqual({ ok: true, name: "小明_01" });
    expect(validateName("Player·A-1").ok).toBe(true);
  });
  it("拒绝空、超长、敏感词、尖括号、控制字符、非法符号", () => {
    expect(validateName("").ok).toBe(false);
    expect(validateName("   ").ok).toBe(false);
    expect(validateName("一二三四五六七八九十十一十二").ok).toBe(false); // 13 字符 > 12
    expect(validateName("我是管理员").ok).toBe(false);
    expect(validateName("Admin").ok).toBe(false);
    expect(validateName("<script>").ok).toBe(false);
    expect(validateName("abc<script>").ok).toBe(false);
    expect(validateName("fuck").ok).toBe(false);
    expect(validateName("abc@def").ok).toBe(false);
    expect(validateName(null).ok).toBe(false);
    expect(validateName(123).ok).toBe(false);
  });
  it("cleanText 去掉控制字符与零宽字符", () => {
    expect(cleanText("a\u0000b\u200bc  d", 20)).toBe("abc d");
  });
});

describe("聊天过滤", () => {
  it("合法消息与超长/敏感拒绝", () => {
    expect(validateChat("  快出牌！ ")).toEqual({ ok: true, text: "快出牌！" });
    expect(validateChat("").ok).toBe(false);
    expect(validateChat("x".repeat(201)).ok).toBe(false);
    expect(validateChat("fuck you").ok).toBe(false);
  });
});

describe("房间码规范化", () => {
  it("4 位纯数字，保留前导零", () => {
    expect(normalizeRoomCode(" 0037 ")).toBe("0037");
    expect(normalizeRoomCode("0000")).toBe("0000");
    for (const bad of [1234, "1-234", "0 123", "123", "12345", "12a4", "AB1234", "123456"]) {
      expect(normalizeRoomCode(bad)).toBeNull();
    }
    expect(normalizeRoomCode(null)).toBeNull();
    expect(normalizeRoomCode("中文房间码")).toBeNull();
  });
});

describe("限流", () => {
  it("窗口内超过上限即拒绝，窗口过后恢复", () => {
    const rl = new RateLimiter(1000, 3);
    expect(rl.allow("ip", 0)).toBe(true);
    expect(rl.allow("ip", 1)).toBe(true);
    expect(rl.allow("ip", 2)).toBe(true);
    expect(rl.allow("ip", 3)).toBe(false);
    expect(rl.allow("ip2", 3)).toBe(true); // 独立 key
    expect(rl.allow("ip", 2000)).toBe(true); // 窗口滑出
    rl.prune(3000);
  });
});

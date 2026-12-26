/**
 * Web Audio API 西部扑克质感音效合成器 + BGM 协同管理（ESM 版本）
 *
 * v2.1 零底噪净化架构：
 * - 统一 Master 总线：warmLowpass(9200Hz) -> DynamicsCompressorNode 防削波限幅 -> destination
 * - 所有音效与 BGM 均带平滑 anti-click 起音与严格的 0.0 归零尾音，彻底杜绝滋滋声与数字爆音
 * - 共享平滑过滤噪声缓冲与低开销木桌空间反射总线
 */
import { BgmPlayer } from "./bgm.js";

export class SoundEngine {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.unlocked = false;
    this.masterBus = null;
    this.masterCompressor = null;
    this.sfxBus = null;
    this.noiseBuffer = null;
    this.softNoiseBuffer = null;
    this.bgm = new BgmPlayer(this);
    this.installUnlockHandlers();
  }

  installUnlockHandlers() {
    if (typeof document === "undefined") return;

    const events = ["pointerdown", "touchstart", "click", "keydown"];
    const handler = () => {
      if (this.muted) return;
      const ctx = this.unlock(true);
      if (ctx && ctx.state === "running") {
        this.bgm.onAudioUnlocked();
      }
    };
    events.forEach((evt) =>
      document.addEventListener(evt, handler, { capture: true, passive: true })
    );

    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible" && this.ctx && this.ctx.state !== "running") {
        this.unlock(false);
      }
    });
  }

  unlock(allowStartBgm = false) {
    if (typeof window === "undefined") return null;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;

    if (!this.ctx) {
      try {
        this.ctx = new AudioCtx();
      } catch {
        return null;
      }
    }
    const ctx = this.ctx;

    if (ctx.state !== "running" && ctx.state !== "closed") {
      const p = ctx.resume();
      if (p && typeof p.then === "function") {
        p.then(() => {
          this.primeSilence(ctx);
          if (allowStartBgm && !this.muted) this.bgm.onAudioUnlocked();
        }).catch(() => {});
      }
    } else if (ctx.state === "running") {
      this.primeSilence(ctx);
      if (allowStartBgm && !this.muted) this.bgm.onAudioUnlocked();
    }
    return ctx;
  }

  tryStartBgm() {
    if (this.muted) return;
    this.unlock(true);
  }

  primeSilence(ctx) {
    if (this.unlocked) return;
    this.unlocked = true;
    try {
      const buf = ctx.createBuffer(1, 1, 22050);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(ctx.destination);
      if (typeof src.start === "function") src.start(0);
      else if (typeof src.noteOn === "function") src.noteOn(0);
    } catch {
      /* 静默降级 */
    }
  }

  ensureContext() {
    if (this.muted) return null;
    const ctx = this.unlock(false);
    if (!ctx) return null;
    if (ctx.state !== "running" && ctx.state !== "closed") {
      const p = ctx.resume();
      if (p && typeof p.catch === "function") p.catch(() => {});
    }
    return ctx;
  }

  /**
   * 统一 Master 总线（高频柔化 + 防削波动态限幅）
   * 彻底杜绝多声部同时发声引发的数字削波与滋滋毛刺
   */
  ensureMasterBus(ctx) {
    if (this.masterBus && this.masterBus.context === ctx) return this.masterBus;

    const input = ctx.createGain();
    input.gain.setValueAtTime(0.88, ctx.currentTime);

    const warmth = ctx.createBiquadFilter();
    warmth.type = "lowpass";
    warmth.frequency.setValueAtTime(9200, ctx.currentTime);
    warmth.Q.value = 0.55;

    if (typeof ctx.createDynamicsCompressor === "function") {
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.setValueAtTime(-10, ctx.currentTime);
      comp.knee.setValueAtTime(14, ctx.currentTime);
      comp.ratio.setValueAtTime(8, ctx.currentTime);
      comp.attack.setValueAtTime(0.004, ctx.currentTime);
      comp.release.setValueAtTime(0.14, ctx.currentTime);
      input.connect(warmth);
      warmth.connect(comp);
      comp.connect(ctx.destination);
      this.masterCompressor = comp;
    } else {
      input.connect(warmth);
      warmth.connect(ctx.destination);
    }

    this.masterBus = input;
    return input;
  }

  /** 共享 0.6s 温和粉红化噪声缓冲（削弱刺耳高频嘶声） */
  ensureNoiseBuffer(ctx) {
    if (this.noiseBuffer && this.noiseBuffer.sampleRate === ctx.sampleRate) {
      return this.noiseBuffer;
    }
    const len = Math.max(1024, Math.floor(ctx.sampleRate * 0.6));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const ch = buf.getChannelData(0);
    // 简易一阶粉红/柔化滤波，消除生硬数字白噪刺耳感
    let prev = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      prev = prev * 0.52 + white * 0.48;
      ch[i] = prev * 1.15;
    }
    this.noiseBuffer = buf;
    return buf;
  }

  /** 带极轻木桌空间反射的 SFX 总线（汇入 Master 限幅总线） */
  ensureSfxBus(ctx) {
    if (this.sfxBus && this.sfxBus.context === ctx) return this.sfxBus;
    const master = this.ensureMasterBus(ctx);
    const bus = ctx.createGain();
    bus.gain.setValueAtTime(0.92, ctx.currentTime);

    const slap = ctx.createDelay(0.15);
    slap.delayTime.value = 0.038;
    const slapFilter = ctx.createBiquadFilter();
    slapFilter.type = "lowpass";
    slapFilter.frequency.value = 1450;
    const slapGain = ctx.createGain();
    slapGain.gain.value = 0.14;

    bus.connect(master);
    bus.connect(slap);
    slap.connect(slapFilter);
    slapFilter.connect(slapGain);
    slapGain.connect(master);

    this.sfxBus = bus;
    return bus;
  }

  toggleMute() {
    this.muted = !this.muted;
    if (!this.muted) this.unlock(false);
    this.bgm.onMasterMuteChanged(this.muted);
    return this.muted;
  }

  toggleBgm() {
    return this.bgm.toggle();
  }

  nextBgm() {
    return this.bgm.nextTrack();
  }

  setBgmTheme(theme) {
    return this.bgm.setTheme(theme);
  }

  getBgmTheme() {
    return this.bgm.theme;
  }

  getBgmState() {
    return this.bgm.getState();
  }

  setBgmTrackListener(fn) {
    this.bgm.onTrackChange = fn;
  }

  /** 发牌滑行 + 落桌木响 */
  playCardSlideAt(ctx, startTime, intensity = 1) {
    const dest = this.ensureSfxBus(ctx);
    const duration = 0.12;
    const noise = ctx.createBufferSource();
    noise.buffer = this.ensureNoiseBuffer(ctx);

    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    const jitter = 0.92 + Math.random() * 0.16;
    filter.frequency.setValueAtTime(1950 * jitter, startTime);
    filter.frequency.exponentialRampToValueAtTime(780 * jitter, startTime + duration);
    filter.Q.value = 1.35;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(0.19 * intensity, startTime + 0.016);
    gain.gain.exponentialRampToValueAtTime(0.0005, startTime + duration - 0.012);
    gain.gain.linearRampToValueAtTime(0, startTime + duration);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(dest);
    noise.start(startTime, Math.random() * 0.3, duration + 0.01);

    const thud = ctx.createOscillator();
    const thudGain = ctx.createGain();
    const t0 = startTime + 0.062;
    thud.type = "sine";
    thud.frequency.setValueAtTime(142 * jitter, t0);
    thud.frequency.exponentialRampToValueAtTime(52, t0 + 0.055);
    thudGain.gain.setValueAtTime(0.0001, t0);
    thudGain.gain.linearRampToValueAtTime(0.09 * intensity, t0 + 0.006);
    thudGain.gain.exponentialRampToValueAtTime(0.0005, t0 + 0.058);
    thudGain.gain.linearRampToValueAtTime(0, t0 + 0.068);

    thud.connect(thudGain);
    thudGain.connect(dest);
    thud.start(t0);
    thud.stop(t0 + 0.075);
  }

  playCardSlide() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    this.playCardSlideAt(ctx, ctx.currentTime + 0.004);
  }

  playCardDeal() {
    this.playCardSlide();
  }

  /** 温暖木质轻按声（通用 UI 按钮） */
  playClick() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const dest = this.ensureSfxBus(ctx);
    const now = ctx.currentTime + 0.003;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(420, now);
    osc.frequency.exponentialRampToValueAtTime(195, now + 0.036);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.08, now + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.0005, now + 0.036);
    gain.gain.linearRampToValueAtTime(0, now + 0.044);

    osc.connect(gain);
    gain.connect(dest);
    osc.start(now);
    osc.stop(now + 0.05);
  }

  /** 德州过牌：真实双敲红木牌桌声（咚-咚） */
  playCheck() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const dest = this.ensureSfxBus(ctx);
    const base = ctx.currentTime + 0.005;

    [0, 0.135].forEach((offset, idx) => {
      const t = base + offset;
      const body = ctx.createOscillator();
      const bodyGain = ctx.createGain();
      body.type = "sine";
      body.frequency.setValueAtTime(idx === 0 ? 185 : 205, t);
      body.frequency.exponentialRampToValueAtTime(76, t + 0.065);
      bodyGain.gain.setValueAtTime(0.0001, t);
      bodyGain.gain.linearRampToValueAtTime(idx === 0 ? 0.22 : 0.26, t + 0.005);
      bodyGain.gain.exponentialRampToValueAtTime(0.0005, t + 0.072);
      bodyGain.gain.linearRampToValueAtTime(0, t + 0.082);
      body.connect(bodyGain);
      bodyGain.connect(dest);
      body.start(t);
      body.stop(t + 0.09);

      // 指关节轻击木面温暖瞬态
      const src = ctx.createBufferSource();
      src.buffer = this.ensureNoiseBuffer(ctx);
      const bp = ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.value = 760;
      bp.Q.value = 2.0;
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.0001, t);
      ng.gain.linearRampToValueAtTime(0.15, t + 0.003);
      ng.gain.exponentialRampToValueAtTime(0.0005, t + 0.024);
      ng.gain.linearRampToValueAtTime(0, t + 0.028);
      src.connect(bp);
      bp.connect(ng);
      ng.connect(dest);
      src.start(t, Math.random() * 0.3, 0.032);
    });
  }

  /** 德州弃牌：卡牌推向弃牌堆的绒布轻刷声 */
  playFold() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const dest = this.ensureSfxBus(ctx);
    const now = ctx.currentTime + 0.004;
    const dur = 0.185;
    const src = ctx.createBufferSource();
    src.buffer = this.ensureNoiseBuffer(ctx);
    const lp = ctx.createBiquadFilter();
    lp.type = "bandpass";
    lp.frequency.setValueAtTime(1320, now);
    lp.frequency.exponentialRampToValueAtTime(340, now + dur);
    lp.Q.value = 1.15;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(0.19, now + 0.026);
    g.gain.exponentialRampToValueAtTime(0.0005, now + dur - 0.015);
    g.gain.linearRampToValueAtTime(0, now + dur);
    src.connect(lp);
    lp.connect(g);
    g.connect(dest);
    src.start(now, Math.random() * 0.25, dur + 0.01);
  }

  /** 暗牌 3D 翻牌清脆弹纸声 */
  playCardFlip() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const dest = this.ensureSfxBus(ctx);
    const now = ctx.currentTime + 0.004;
    const dur = 0.072;
    const src = ctx.createBufferSource();
    src.buffer = this.ensureNoiseBuffer(ctx);
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.setValueAtTime(2200, now);
    bp.frequency.exponentialRampToValueAtTime(980, now + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(0.16, now + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0005, now + dur - 0.008);
    g.gain.linearRampToValueAtTime(0, now + dur);
    src.connect(bp);
    bp.connect(g);
    g.connect(dest);
    src.start(now, Math.random() * 0.3, dur + 0.01);

    const snap = ctx.createOscillator();
    const sg = ctx.createGain();
    snap.type = "triangle";
    snap.frequency.setValueAtTime(360, now);
    snap.frequency.exponentialRampToValueAtTime(660, now + 0.056);
    sg.gain.setValueAtTime(0.0001, now);
    sg.gain.linearRampToValueAtTime(0.065, now + 0.005);
    sg.gain.exponentialRampToValueAtTime(0.0005, now + 0.064);
    sg.gain.linearRampToValueAtTime(0, now + 0.072);
    snap.connect(sg);
    sg.connect(dest);
    snap.start(now);
    snap.stop(now + 0.08);
  }

  /** 单枚/单次陶瓷筹码碰撞（带微随机音高与二次微弹，避免机械重复） */
  playChipAt(ctx, startTime, pitchOffset = 0, volScale = 1) {
    const dest = this.ensureSfxBus(ctx);
    const jitter = (Math.random() - 0.5) * 140;
    const clampedOffset = Math.max(-500, Math.min(800, Number(pitchOffset) || 0));
    const partials = [
      { freq: 2280 + clampedOffset + jitter, gain: 0.115 * volScale, dur: 0.066, type: "sine" },
      { freq: 3860 + clampedOffset * 1.05 + jitter, gain: 0.072 * volScale, dur: 0.05, type: "triangle" },
      { freq: 5600 + clampedOffset * 0.8 + jitter, gain: 0.03 * volScale, dur: 0.034, type: "sine" },
    ];

    partials.forEach((p) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = p.type;
      osc.frequency.setValueAtTime(Math.max(500, p.freq), startTime);
      osc.frequency.exponentialRampToValueAtTime(Math.max(420, p.freq * 0.95), startTime + p.dur);
      g.gain.setValueAtTime(0.0001, startTime);
      g.gain.linearRampToValueAtTime(p.gain, startTime + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0005, startTime + p.dur - 0.006);
      g.gain.linearRampToValueAtTime(0, startTime + p.dur);
      osc.connect(g);
      g.connect(dest);
      osc.start(startTime);
      osc.stop(startTime + p.dur + 0.008);
    });
  }

  playChip(pitchOffset = 0) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime + 0.004;
    this.playChipAt(ctx, now, pitchOffset, 1);
    this.playChipAt(ctx, now + 0.048, pitchOffset + 120, 0.45);
  }

  /** 全下 All-In：整叠筹码哗啦推入底池 + 低沉温暖西部张力和弦 */
  playAllIn() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const dest = this.ensureSfxBus(ctx);
    const base = ctx.currentTime + 0.006;

    for (let i = 0; i < 7; i++) {
      this.playChipAt(ctx, base + i * 0.038 + Math.random() * 0.01, -110 + i * 65, 0.72 - i * 0.045);
    }

    // 温暖深沉的 D 小调低音和弦（triangle 替代刺耳锯齿，避免破音）
    [73.42, 110.0, 174.61].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const lp = ctx.createBiquadFilter();
      const g = ctx.createGain();
      const t0 = base + 0.04;
      osc.type = "triangle";
      osc.frequency.setValueAtTime(freq, t0);
      lp.type = "lowpass";
      lp.frequency.setValueAtTime(640, t0);
      lp.frequency.exponentialRampToValueAtTime(210, t0 + 0.62);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(idx === 0 ? 0.14 : 0.075, t0 + 0.035);
      g.gain.exponentialRampToValueAtTime(0.0005, t0 + 0.62);
      g.gain.linearRampToValueAtTime(0, t0 + 0.66);
      osc.connect(lp);
      lp.connect(g);
      g.connect(dest);
      osc.start(t0);
      osc.stop(t0 + 0.7);
    });
  }

  /** 真实洗牌：快速交叉拨牌沙沙声 */
  playShuffle() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const base = ctx.currentTime + 0.006;
    for (let i = 0; i < 10; i++) {
      const step = i * 0.032 + i * i * 0.0008;
      this.playCardSlideAt(ctx, base + step, 0.48 + (i % 3) * 0.1);
    }
  }

  /** 轮到自己行动：温和双音铜铃提醒 */
  playTurnNotify() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const dest = this.ensureSfxBus(ctx);
    const base = ctx.currentTime + 0.004;
    [587.33, 880.0].forEach((freq, i) => {
      const t = base + i * 0.085;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.085, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0005, t + 0.21);
      g.gain.linearRampToValueAtTime(0, t + 0.23);
      osc.connect(g);
      g.connect(dest);
      osc.start(t);
      osc.stop(t + 0.24);
    });
  }

  /** 倒计时最后 5 秒怀表滴答声 */
  playTick(urgent = false) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const dest = this.ensureSfxBus(ctx);
    const now = ctx.currentTime + 0.003;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(urgent ? 1240 : 940, now);
    osc.frequency.exponentialRampToValueAtTime(urgent ? 620 : 480, now + 0.028);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(urgent ? 0.1 : 0.055, now + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0005, now + 0.03);
    g.gain.linearRampToValueAtTime(0, now + 0.036);
    osc.connect(g);
    g.connect(dest);
    osc.start(now);
    osc.stop(now + 0.042);
  }

  /** 表情气泡轻弹出声 */
  playEmote() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const dest = this.ensureSfxBus(ctx);
    const now = ctx.currentTime + 0.003;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(480, now);
    osc.frequency.exponentialRampToValueAtTime(760, now + 0.07);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(0.075, now + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0005, now + 0.078);
    g.gain.linearRampToValueAtTime(0, now + 0.088);
    osc.connect(g);
    g.connect(dest);
    osc.start(now);
    osc.stop(now + 0.095);
  }

  /** 获胜：西部吉他明快分解和弦 + 筹码收池 */
  playWin() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const dest = this.ensureSfxBus(ctx);
    const base = ctx.currentTime + 0.005;
    const notes = [293.66, 369.99, 440.0, 587.33];
    notes.forEach((freq, i) => {
      const start = base + i * 0.068;
      const osc = ctx.createOscillator();
      const lp = ctx.createBiquadFilter();
      const gain = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(freq, start);
      lp.type = "lowpass";
      lp.frequency.setValueAtTime(2400, start);
      lp.frequency.exponentialRampToValueAtTime(860, start + 0.4);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(0.13, start + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0005, start + 0.42);
      gain.gain.linearRampToValueAtTime(0, start + 0.46);
      osc.connect(lp);
      lp.connect(gain);
      gain.connect(dest);
      osc.start(start);
      osc.stop(start + 0.48);
    });
    this.playChipAt(ctx, base + 0.16, 160, 0.65);
    this.playChipAt(ctx, base + 0.24, 280, 0.55);
  }

  /** Blackjack 3:2 华丽凯旋 */
  playBlackjack() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const dest = this.ensureSfxBus(ctx);
    const base = ctx.currentTime + 0.005;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, i) => {
      const start = base + i * 0.072;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(0.135, start + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0005, start + 0.4);
      gain.gain.linearRampToValueAtTime(0, start + 0.44);
      osc.connect(gain);
      gain.connect(dest);
      osc.start(start);
      osc.stop(start + 0.46);
    });
    this.playChipAt(ctx, base + 0.18, 220, 0.72);
    this.playChipAt(ctx, base + 0.26, 360, 0.62);
  }

  /** 输牌 / 爆牌：低沉西部贝斯小调叹息 */
  playLose() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const dest = this.ensureSfxBus(ctx);
    const base = ctx.currentTime + 0.005;
    [220.0, 196.0, 146.83].forEach((freq, i) => {
      const start = base + i * 0.105;
      const osc = ctx.createOscillator();
      const lp = ctx.createBiquadFilter();
      const gain = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(freq, start);
      lp.type = "lowpass";
      lp.frequency.value = 600;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(0.115, start + 0.014);
      gain.gain.exponentialRampToValueAtTime(0.0005, start + 0.27);
      gain.gain.linearRampToValueAtTime(0, start + 0.3);
      osc.connect(lp);
      lp.connect(gain);
      gain.connect(dest);
      osc.start(start);
      osc.stop(start + 0.32);
    });
  }

  /* =========================================================
     中式棋牌音效：欢乐斗地主 & 明牌斗牛（全走 SFX -> Master 防削波总线）
     ========================================================= */

  /** 内部辅助：中式五声清脆弹拨单音 */
  _playPentatonicPluckAt(ctx, dest, freq, start, peak = 0.11, dur = 0.26) {
    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const mix2 = ctx.createGain();
    const lp = ctx.createBiquadFilter();
    const g = ctx.createGain();
    const end = start + dur;

    osc1.type = "triangle";
    osc2.type = "sine";
    osc1.frequency.setValueAtTime(freq, start);
    osc2.frequency.setValueAtTime(freq * 2.0, start);
    mix2.gain.value = 0.26;

    lp.type = "lowpass";
    lp.frequency.setValueAtTime(Math.min(3600, freq * 4.5), start);
    lp.frequency.exponentialRampToValueAtTime(Math.max(600, freq * 1.6), end);
    lp.Q.value = 1.0;

    g.gain.setValueAtTime(0.0001, start);
    g.gain.linearRampToValueAtTime(peak, start + 0.007);
    g.gain.exponentialRampToValueAtTime(0.0006, end - 0.014);
    g.gain.linearRampToValueAtTime(0, end);

    osc1.connect(lp);
    osc2.connect(mix2);
    mix2.connect(lp);
    lp.connect(g);
    g.connect(dest);

    osc1.start(start);
    osc2.start(start);
    osc1.stop(end + 0.014);
    osc2.stop(end + 0.014);
  }

  /** 斗地主叫分：0=柔和下行，1/2=欢快上扬五声铃，3=喜庆三连音抢地主号角 */
  playDdzBid(score = 0) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const dest = this.ensureSfxBus(ctx);
    const base = ctx.currentTime + 0.004;
    const s = Number(score) || 0;

    if (s <= 0) {
      [392.0, 311.13].forEach((freq, i) => {
        const t = base + i * 0.075;
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(freq, t);
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(0.09, t + 0.008);
        g.gain.exponentialRampToValueAtTime(0.0006, t + 0.14);
        g.gain.linearRampToValueAtTime(0, t + 0.16);
        osc.connect(g);
        g.connect(dest);
        osc.start(t);
        osc.stop(t + 0.17);
      });
      return;
    }

    if (s === 1) {
      this._playPentatonicPluckAt(ctx, dest, 523.25, base, 0.11, 0.22);
      this._playPentatonicPluckAt(ctx, dest, 659.25, base + 0.07, 0.12, 0.26);
      return;
    }

    if (s === 2) {
      this._playPentatonicPluckAt(ctx, dest, 587.33, base, 0.115, 0.22);
      this._playPentatonicPluckAt(ctx, dest, 783.99, base + 0.068, 0.13, 0.28);
      return;
    }

    // 3 分（抢地主）：喜庆四音上扬号角
    [523.25, 659.25, 783.99, 1046.5].forEach((freq, i) => {
      this._playPentatonicPluckAt(ctx, dest, freq, base + i * 0.06, 0.13, i === 3 ? 0.42 : 0.24);
    });
  }

  /** 斗地主出牌：根据牌型分派炸弹/王炸/顺子/飞机/常规脆响拍牌 */
  playDdzPlay(playType = "single") {
    const type = String(playType || "single").toLowerCase();
    if (type === "bomb") {
      this.playDdzBomb();
      return;
    }
    if (type === "rocket") {
      this.playDdzRocket();
      return;
    }

    const ctx = this.ensureContext();
    if (!ctx) return;
    const dest = this.ensureSfxBus(ctx);
    const base = ctx.currentTime + 0.004;

    if (type === "straight" || type === "pair_straight") {
      // 清脆五声音阶上行琵琶滑音
      const notes = type === "pair_straight"
        ? [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5]
        : [523.25, 587.33, 659.25, 783.99, 880.0];
      notes.forEach((freq, i) => {
        this._playPentatonicPluckAt(ctx, dest, freq, base + i * 0.044, 0.115, 0.25);
      });
      this.playCardSlideAt(ctx, base, 0.85);
      return;
    }

    if (type === "airplane" || type === "airplane_single" || type === "airplane_pair") {
      // 轻盈呼啸气流声 + 明亮上升大三和弦
      const dur = 0.28;
      const noise = ctx.createBufferSource();
      noise.buffer = this.ensureNoiseBuffer(ctx);
      const bp = ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.setValueAtTime(780, base);
      bp.frequency.exponentialRampToValueAtTime(2200, base + 0.16);
      bp.frequency.exponentialRampToValueAtTime(1100, base + dur);
      bp.Q.value = 1.6;
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.0001, base);
      ng.gain.linearRampToValueAtTime(0.18, base + 0.05);
      ng.gain.exponentialRampToValueAtTime(0.0006, base + dur - 0.02);
      ng.gain.linearRampToValueAtTime(0, base + dur);
      noise.connect(bp);
      bp.connect(ng);
      ng.connect(dest);
      noise.start(base, Math.random() * 0.2, dur + 0.01);

      [659.25, 783.99, 1046.5].forEach((freq, i) => {
        this._playPentatonicPluckAt(ctx, dest, freq, base + 0.04 + i * 0.055, 0.125, 0.3);
      });
      return;
    }

    // 常规牌型（单/对/三/三带/四带）：干脆拍牌 + 轻木板脆响
    this.playCardSlideAt(ctx, base, 1.05);
    const tap = ctx.createOscillator();
    const tg = ctx.createGain();
    tap.type = "sine";
    tap.frequency.setValueAtTime(250, base + 0.015);
    tap.frequency.exponentialRampToValueAtTime(110, base + 0.075);
    tg.gain.setValueAtTime(0.0001, base + 0.015);
    tg.gain.linearRampToValueAtTime(0.14, base + 0.022);
    tg.gain.exponentialRampToValueAtTime(0.0006, base + 0.078);
    tg.gain.linearRampToValueAtTime(0, base + 0.088);
    tap.connect(tg);
    tg.connect(dest);
    tap.start(base + 0.015);
    tap.stop(base + 0.095);
  }

  /** 斗地主「不要」：诙谐轻快双音下行小噗声 */
  playDdzPass() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const dest = this.ensureSfxBus(ctx);
    const base = ctx.currentTime + 0.004;

    const notes = [
      { f0: 440, f1: 390, offset: 0, dur: 0.085 },
      { f0: 330, f1: 245, offset: 0.078, dur: 0.13 },
    ];
    notes.forEach((n) => {
      const t = base + n.offset;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(n.f0, t);
      osc.frequency.exponentialRampToValueAtTime(n.f1, t + n.dur);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.1, t + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0006, t + n.dur - 0.012);
      g.gain.linearRampToValueAtTime(0, t + n.dur);
      osc.connect(g);
      g.connect(dest);
      osc.start(t);
      osc.stop(t + n.dur + 0.012);
    });
  }

  /** 斗地主「炸弹」：浑厚低频冲击 + 温暖滤波爆裂（经 Master 压缩器绝不削波） */
  playDdzBomb() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const dest = this.ensureSfxBus(ctx);
    const base = ctx.currentTime + 0.005;

    // 低频冲击波
    const sub = ctx.createOscillator();
    const subGain = ctx.createGain();
    sub.type = "sine";
    sub.frequency.setValueAtTime(125, base);
    sub.frequency.exponentialRampToValueAtTime(34, base + 0.34);
    subGain.gain.setValueAtTime(0.0001, base);
    subGain.gain.linearRampToValueAtTime(0.32, base + 0.012);
    subGain.gain.exponentialRampToValueAtTime(0.0008, base + 0.36);
    subGain.gain.linearRampToValueAtTime(0, base + 0.4);
    sub.connect(subGain);
    subGain.connect(dest);
    sub.start(base);
    sub.stop(base + 0.42);

    // 温暖过滤爆裂声
    const burstDur = 0.34;
    const noise = ctx.createBufferSource();
    noise.buffer = this.ensureNoiseBuffer(ctx);
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(1550, base);
    lp.frequency.exponentialRampToValueAtTime(240, base + burstDur);
    lp.Q.value = 0.9;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.0001, base);
    ng.gain.linearRampToValueAtTime(0.24, base + 0.014);
    ng.gain.exponentialRampToValueAtTime(0.0008, base + burstDur - 0.02);
    ng.gain.linearRampToValueAtTime(0, base + burstDur);
    noise.connect(lp);
    lp.connect(ng);
    ng.connect(dest);
    noise.start(base, Math.random() * 0.15, burstDur + 0.02);

    // 翻倍清脆铜铃余韵
    this._playPentatonicPluckAt(ctx, dest, 523.25, base + 0.06, 0.11, 0.28);
    this._playPentatonicPluckAt(ctx, dest, 783.99, base + 0.11, 0.11, 0.32);
  }

  /** 斗地主「王炸」：经典升空哨音 + 双响震撼礼炮 */
  playDdzRocket() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const dest = this.ensureSfxBus(ctx);
    const base = ctx.currentTime + 0.005;

    // 火箭升空啸叫（柔和正弦扫频，绝不刺耳）
    const whistle = ctx.createOscillator();
    const wg = ctx.createGain();
    whistle.type = "sine";
    whistle.frequency.setValueAtTime(520, base);
    whistle.frequency.exponentialRampToValueAtTime(1680, base + 0.22);
    wg.gain.setValueAtTime(0.0001, base);
    wg.gain.linearRampToValueAtTime(0.12, base + 0.03);
    wg.gain.exponentialRampToValueAtTime(0.0006, base + 0.22);
    wg.gain.linearRampToValueAtTime(0, base + 0.24);
    whistle.connect(wg);
    wg.connect(dest);
    whistle.start(base);
    whistle.stop(base + 0.25);

    // 双响爆破 + 金色和弦
    [0.2, 0.34].forEach((offset, idx) => {
      const t = base + offset;
      const sub = ctx.createOscillator();
      const sg = ctx.createGain();
      sub.type = "sine";
      sub.frequency.setValueAtTime(idx === 0 ? 130 : 108, t);
      sub.frequency.exponentialRampToValueAtTime(32, t + 0.32);
      sg.gain.setValueAtTime(0.0001, t);
      sg.gain.linearRampToValueAtTime(idx === 0 ? 0.28 : 0.34, t + 0.012);
      sg.gain.exponentialRampToValueAtTime(0.0008, t + 0.34);
      sg.gain.linearRampToValueAtTime(0, t + 0.38);
      sub.connect(sg);
      sg.connect(dest);
      sub.start(t);
      sub.stop(t + 0.4);

      const noise = ctx.createBufferSource();
      noise.buffer = this.ensureNoiseBuffer(ctx);
      const lp = ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.setValueAtTime(1750, t);
      lp.frequency.exponentialRampToValueAtTime(260, t + 0.28);
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.0001, t);
      ng.gain.linearRampToValueAtTime(0.22, t + 0.014);
      ng.gain.exponentialRampToValueAtTime(0.0008, t + 0.28);
      ng.gain.linearRampToValueAtTime(0, t + 0.31);
      noise.connect(lp);
      lp.connect(ng);
      ng.connect(dest);
      noise.start(t, Math.random() * 0.2, 0.32);
    });

    [523.25, 659.25, 783.99, 1046.5].forEach((freq, i) => {
      this._playPentatonicPluckAt(ctx, dest, freq, base + 0.34 + i * 0.045, 0.12, 0.36);
    });
  }

  /** 斗地主报单/报双警报：经典两连拍「嘀嘟嘀嘟」提示 */
  playDdzAlert() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const dest = this.ensureSfxBus(ctx);
    const base = ctx.currentTime + 0.004;
    const seq = [880.0, 659.25, 880.0, 659.25];
    seq.forEach((freq, i) => {
      const t = base + i * 0.105;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.105, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0006, t + 0.088);
      g.gain.linearRampToValueAtTime(0, t + 0.098);
      osc.connect(g);
      g.connect(dest);
      osc.start(t);
      osc.stop(t + 0.106);
    });
  }

  /** 斗地主获胜：欢快五声中式胜利凯旋（春天追加华丽高音琶音） */
  playDdzWin(isSpring = false) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const dest = this.ensureSfxBus(ctx);
    const base = ctx.currentTime + 0.005;
    const notes = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5];
    notes.forEach((freq, i) => {
      this._playPentatonicPluckAt(ctx, dest, freq, base + i * 0.068, 0.135, i === notes.length - 1 ? 0.52 : 0.28);
    });
    this.playChipAt(ctx, base + 0.22, 180, 0.65);
    this.playChipAt(ctx, base + 0.32, 320, 0.58);
    if (isSpring) {
      [1046.5, 1318.51, 1567.98].forEach((freq, i) => {
        this._playPentatonicPluckAt(ctx, dest, freq, base + 0.42 + i * 0.075, 0.12, 0.44);
      });
    }
  }

  /** 斗地主落败：俏皮下行二胡/长号滑音叹气 */
  playDdzLose() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const dest = this.ensureSfxBus(ctx);
    const base = ctx.currentTime + 0.005;
    const notes = [329.63, 311.13, 293.66, 261.63];
    notes.forEach((freq, i) => {
      const t = base + i * 0.12;
      const dur = i === notes.length - 1 ? 0.36 : 0.13;
      const osc = ctx.createOscillator();
      const lp = ctx.createBiquadFilter();
      const g = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(freq, t);
      if (i === notes.length - 1) {
        osc.frequency.exponentialRampToValueAtTime(freq * 0.86, t + dur);
      }
      lp.type = "lowpass";
      lp.frequency.value = 920;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.115, t + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0006, t + dur - 0.018);
      g.gain.linearRampToValueAtTime(0, t + dur);
      osc.connect(lp);
      lp.connect(g);
      g.connect(dest);
      osc.start(t);
      osc.stop(t + dur + 0.015);
    });
  }

  /** 斗牛开牌结算音效：0=无牛闷响，1~6=铜钱清音，7~9=双金铃，10+=牛牛/特殊牌铜锣金声 */
  playNiuniuBull(rank = 0) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const dest = this.ensureSfxBus(ctx);
    const base = ctx.currentTime + 0.005;
    const r = Number(rank) || 0;

    if (r <= 0) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(148, base);
      osc.frequency.exponentialRampToValueAtTime(64, base + 0.16);
      g.gain.setValueAtTime(0.0001, base);
      g.gain.linearRampToValueAtTime(0.18, base + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0006, base + 0.16);
      g.gain.linearRampToValueAtTime(0, base + 0.18);
      osc.connect(g);
      g.connect(dest);
      osc.start(base);
      osc.stop(base + 0.2);
      return;
    }

    if (r <= 6) {
      this._playPentatonicPluckAt(ctx, dest, 587.33, base, 0.115, 0.24);
      this._playPentatonicPluckAt(ctx, dest, 880.0, base + 0.07, 0.11, 0.28);
      this.playChipAt(ctx, base + 0.05, 120, 0.72);
      return;
    }

    if (r <= 9) {
      [659.25, 987.77].forEach((freq, i) => {
        this._playPentatonicPluckAt(ctx, dest, freq, base + i * 0.085, 0.135, 0.36);
      });
      this.playChipAt(ctx, base + 0.04, 180, 0.8);
      this.playChipAt(ctx, base + 0.13, 300, 0.72);
      return;
    }

    // rank >= 10：牛牛 / 五花牛 / 炸弹牛 / 五小牛 -> 浑厚中式铜锣 + 金色五声和弦
    const gongPartials = [
      { freq: 146.83, gain: 0.2, dur: 0.72 },
      { freq: 295.0, gain: 0.12, dur: 0.58 },
      { freq: 438.0, gain: 0.08, dur: 0.45 },
      { freq: 622.0, gain: 0.05, dur: 0.34 },
    ];
    gongPartials.forEach((p) => {
      const osc = ctx.createOscillator();
      const lp = ctx.createBiquadFilter();
      const g = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(p.freq, base);
      osc.frequency.exponentialRampToValueAtTime(p.freq * 0.985, base + p.dur);
      lp.type = "lowpass";
      lp.frequency.value = 2400;
      g.gain.setValueAtTime(0.0001, base);
      g.gain.linearRampToValueAtTime(p.gain, base + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0006, base + p.dur - 0.02);
      g.gain.linearRampToValueAtTime(0, base + p.dur);
      osc.connect(lp);
      lp.connect(g);
      g.connect(dest);
      osc.start(base);
      osc.stop(base + p.dur + 0.015);
    });

    [523.25, 659.25, 783.99, 1046.5].forEach((freq, i) => {
      this._playPentatonicPluckAt(ctx, dest, freq, base + 0.05 + i * 0.055, 0.13, 0.44);
    });
    this.playChipAt(ctx, base + 0.12, 220, 0.82);
    this.playChipAt(ctx, base + 0.22, 360, 0.74);
  }

  /** 炸金花比牌：清脆金属交锋 + 低沉定音重击 */
  playZjhCompare() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const dest = this.ensureSfxBus(ctx);
    const base = ctx.currentTime + 0.004;

    // 低频重击
    const thump = ctx.createOscillator();
    const thumpGain = ctx.createGain();
    thump.type = "sine";
    thump.frequency.setValueAtTime(148, base);
    thump.frequency.exponentialRampToValueAtTime(42, base + 0.22);
    thumpGain.gain.setValueAtTime(0.0001, base);
    thumpGain.gain.linearRampToValueAtTime(0.28, base + 0.008);
    thumpGain.gain.exponentialRampToValueAtTime(0.0006, base + 0.23);
    thumpGain.gain.linearRampToValueAtTime(0, base + 0.26);
    thump.connect(thumpGain);
    thumpGain.connect(dest);
    thump.start(base);
    thump.stop(base + 0.28);

    // 金属碰撞泛音（双频瞬态交锋）
    const clashPartials = [
      { freq: 1420, endFreq: 1180, gain: 0.11, dur: 0.22, type: "triangle" },
      { freq: 2680, endFreq: 2150, gain: 0.085, dur: 0.19, type: "sine" },
      { freq: 3920, endFreq: 3180, gain: 0.055, dur: 0.14, type: "sine" },
      { freq: 5280, endFreq: 4200, gain: 0.032, dur: 0.1, type: "triangle" },
    ];
    clashPartials.forEach((p) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = p.type;
      osc.frequency.setValueAtTime(p.freq, base);
      osc.frequency.exponentialRampToValueAtTime(p.endFreq, base + p.dur);
      g.gain.setValueAtTime(0.0001, base);
      g.gain.linearRampToValueAtTime(p.gain, base + 0.003);
      g.gain.exponentialRampToValueAtTime(0.0005, base + p.dur - 0.008);
      g.gain.linearRampToValueAtTime(0, base + p.dur);
      osc.connect(g);
      g.connect(dest);
      osc.start(base);
      osc.stop(base + p.dur + 0.01);
    });

    // 高频清脆擦击噪点
    const dur = 0.095;
    const src = ctx.createBufferSource();
    src.buffer = this.ensureNoiseBuffer(ctx);
    const hp = ctx.createBiquadFilter();
    hp.type = "bandpass";
    hp.frequency.setValueAtTime(3400, base);
    hp.frequency.exponentialRampToValueAtTime(1650, base + dur);
    hp.Q.value = 2.4;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.0001, base);
    ng.gain.linearRampToValueAtTime(0.16, base + 0.004);
    ng.gain.exponentialRampToValueAtTime(0.0005, base + dur - 0.008);
    ng.gain.linearRampToValueAtTime(0, base + dur);
    src.connect(hp);
    hp.connect(ng);
    ng.connect(dest);
    src.start(base, Math.random() * 0.2, dur + 0.01);
  }

  /** 拖拉机亮主 / 毙牌：明亮庄重铜钟与上行五声号角 */
  playTractorTrump() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const dest = this.ensureSfxBus(ctx);
    const base = ctx.currentTime + 0.004;

    // 亮丽铜钟泛音和弦
    const bellNotes = [
      { freq: 523.25, offset: 0, gain: 0.14, dur: 0.48 },
      { freq: 659.25, offset: 0.06, gain: 0.13, dur: 0.48 },
      { freq: 783.99, offset: 0.12, gain: 0.15, dur: 0.56 },
    ];
    bellNotes.forEach((n) => {
      const t = base + n.offset;
      const fundamental = ctx.createOscillator();
      const overtone = ctx.createOscillator();
      const og = ctx.createGain();
      const lp = ctx.createBiquadFilter();
      const g = ctx.createGain();

      fundamental.type = "triangle";
      fundamental.frequency.setValueAtTime(n.freq, t);
      overtone.type = "sine";
      overtone.frequency.setValueAtTime(n.freq * 2.004, t);
      og.gain.value = 0.28;

      lp.type = "lowpass";
      lp.frequency.setValueAtTime(4200, t);
      lp.frequency.exponentialRampToValueAtTime(1400, t + n.dur);

      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(n.gain, t + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0006, t + n.dur - 0.018);
      g.gain.linearRampToValueAtTime(0, t + n.dur);

      fundamental.connect(lp);
      overtone.connect(og);
      og.connect(lp);
      lp.connect(g);
      g.connect(dest);
      fundamental.start(t);
      overtone.start(t);
      fundamental.stop(t + n.dur + 0.015);
      overtone.stop(t + n.dur + 0.015);
    });

    // 清脆高音五声收尾
    this._playPentatonicPluckAt(ctx, dest, 1046.5, base + 0.16, 0.12, 0.42);
  }
}

export default SoundEngine;

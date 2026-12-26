/**
 * 双主题零底噪 BGM 播放器（v2.2 西部酒馆 + 中式欢乐斗地主双主题纯净版）
 *
 * 1. 支持 theme = "western"（默认 5 首荒野西部程序化原声）与 theme = "chinese"（3 首经典欢乐斗地主欢快茶馆原声）；
 * 2. 优先探测对应主题外置歌单（western -> audio/bgm/playlist.json；chinese -> audio/bgm/doudizhu/playlist.json），
 *    本地 file:// 协议跳过探测，无缝回退到内置程序化原声随机轮播；
 * 3. 完整保留 v2.1 零底噪音频工程架构：
 *    - 全部接入 SoundEngine.ensureMasterBus() 防削波压缩限幅总线
 *    - 标准 Web Audio Lookahead 调度器（35ms 轮询 / 140ms 硬件时钟预排，卡顿掉帧不爆音补发）
 *    - 无刺耳锯齿/方波毛刺、无 >4kHz 高频白噪、严格防咔哒起音与末尾 linearRampToValueAtTime(0, stopTime) 彻底归零
 */

const NOTE_FREQ = {
  C2: 65.41, D2: 73.42, E2: 82.41, F2: 87.31, G2: 98.0, A2: 110.0, Bb2: 116.54, B2: 123.47,
  C3: 130.81, D3: 146.83, E3: 164.81, F3: 174.61, Fs3: 185.0, G3: 196.0, Ab3: 207.65, A3: 220.0, Bb3: 233.08, B3: 246.94,
  C4: 261.63, Cs4: 277.18, D4: 293.66, Eb4: 311.13, E4: 329.63, F4: 349.23, Fs4: 369.99, G4: 392.0, Ab4: 415.3, A4: 440.0, Bb4: 466.16, B4: 493.88,
  C5: 523.25, D5: 587.33, E5: 659.25, F5: 698.46, Fs5: 739.99, G5: 783.99, A5: 880.0, B5: 987.77,
  C6: 1046.5, D6: 1174.66, E6: 1318.51,
};

/** 5 首风格鲜明的荒野西部程序化 BGM（每首循环 4 遍后自动随机切歌） */
const BUILTIN_WESTERN_TRACKS = [
  {
    id: "valentine_dusk",
    title: "瓦伦丁黄昏 · Valentine Dusk",
    style: "western",
    bpm: 78,
    loopsBeforeSwitch: 4,
    leadVoice: "guitar",
    bass: ["D3", null, null, null, "A2", null, null, null, "Bb2", null, null, null, "A2", null, "C3", null],
    chord: [
      ["D3", "A3", "D4", "F4"],
      ["A2", "E3", "A3", "Cs4"],
      ["Bb2", "F3", "Bb3", "D4"],
      ["A2", "E3", "A3", "C4"],
    ],
    melody: [
      "A4", null, "F4", "E4", "D4", null, null, "F4",
      "E4", null, "D4", "C4", "A3", null, null, null,
      "D4", null, "F4", "A4", "G4", null, "F4", "E4",
      "D4", null, "E4", "C4", "D4", null, null, null,
    ],
    percussion: true,
  },
  {
    id: "blackwater_midnight",
    title: "黑水镇午夜 · Blackwater Midnight",
    style: "western",
    bpm: 70,
    loopsBeforeSwitch: 4,
    leadVoice: "harmonica",
    bass: ["E2", null, "B2", null, "E2", null, "G2", null, "A2", null, "E2", null, "B2", null, "A2", null],
    chord: [
      ["E3", "B3", "E4", "G4"],
      ["E3", "B3", "D4", "G4"],
      ["A2", "E3", "A3", "C4"],
      ["B2", "Fs3", "B3", "D4"],
    ],
    melody: [
      "E4", null, null, "G4", "A4", null, "Bb4", "A4",
      "G4", null, "E4", null, null, null, "D4", null,
      "E4", null, "G4", null, "A4", "G4", "E4", null,
      "Fs4", null, "D4", null, "E4", null, null, null,
    ],
    percussion: false,
  },
  {
    id: "redwood_revolver",
    title: "红木与左轮 · Redwood & Revolver",
    style: "western",
    bpm: 92,
    loopsBeforeSwitch: 4,
    leadVoice: "tremolo",
    bass: ["A2", null, "A2", "E3", "A2", null, "G2", null, "F2", null, "F2", "C3", "E2", null, "G2", null],
    chord: [
      ["A2", "E3", "A3", "C4"],
      ["G2", "D3", "G3", "B3"],
      ["F2", "C3", "F3", "A3"],
      ["E2", "B2", "E3", "Ab3"],
    ],
    melody: [
      "A4", null, "E4", null, "A4", "B4", "C5", null,
      "B4", null, "G4", null, "D4", null, null, null,
      "A4", null, "F4", null, "C5", "B4", "A4", null,
      "Ab4", null, "E4", null, "E4", null, null, null,
    ],
    percussion: true,
  },
  {
    id: "saint_denis_saloon",
    title: "圣丹尼斯老钢琴 · Saint Denis Saloon",
    style: "western",
    bpm: 100,
    loopsBeforeSwitch: 4,
    leadVoice: "piano",
    bass: ["C3", null, "G2", null, "A2", null, "E2", null, "F2", null, "C3", null, "G2", null, "G2", null],
    chord: [
      ["C3", "E3", "G3", "C4"],
      ["A2", "E3", "A3", "C4"],
      ["F2", "C3", "F3", "A3"],
      ["G2", "D3", "G3", "B3"],
    ],
    melody: [
      "E4", "G4", "C5", null, "A4", "G4", "E4", null,
      "C4", "E4", "A4", null, "G4", "E4", "D4", null,
      "F4", "A4", "C5", null, "A4", "F4", "E4", null,
      "D4", "G4", "B4", null, "G4", null, null, null,
    ],
    percussion: true,
  },
  {
    id: "campfire_drifter",
    title: "荒野篝火 · Campfire Drifter",
    style: "western",
    bpm: 74,
    loopsBeforeSwitch: 4,
    leadVoice: "guitar",
    bass: ["G2", null, null, "D3", "E2", null, null, "B2", "C3", null, null, "G2", "D3", null, "A2", null],
    chord: [
      ["G2", "D3", "G3", "B3"],
      ["E2", "B2", "E3", "G3"],
      ["C3", "G3", "C4", "E4"],
      ["D3", "A3", "D4", "Fs4"],
    ],
    melody: [
      "B4", null, "A4", "G4", "D4", null, null, "G4",
      "E4", null, "G4", "B4", "A4", null, null, null,
      "C5", null, "B4", "A4", "G4", null, "E4", "D4",
      "Fs4", null, "A4", null, "G4", null, null, null,
    ],
    percussion: false,
  },
];

/** 3 首经典欢乐斗地主 / 中式欢快茶馆五声音阶 BGM（琵琶 + 竹笛 + 跳跃低音 + 轻木鱼梆子） */
const BUILTIN_CHINESE_TRACKS = [
  {
    id: "ddz_happy_opening",
    title: "欢乐斗地主 · 欢快开局",
    style: "chinese",
    bpm: 126,
    loopsBeforeSwitch: 6,
    leadVoice: "pipa",
    bass: ["C3", null, "G2", null, "A2", null, "E2", null, "F2", null, "C3", null, "G2", null, "G2", "B2"],
    chord: [
      ["C4", "E4", "G4"],
      ["A3", "C4", "E4"],
      ["F3", "A3", "C4"],
      ["G3", "B3", "D4"],
    ],
    melody: [
      "G4", "A4", "C5", "A4", "G4", "E4", "G4", null,
      "A4", "C5", "D5", "C5", "A4", "G4", "E4", null,
      "D5", "E5", "G5", "E5", "D5", "C5", "A4", "G4",
      "E4", "G4", "A4", "G4", "C5", null, "G4", null,
    ],
    percussion: true,
  },
  {
    id: "ddz_teahouse_festive",
    title: "茶馆抢地主 · 喜气洋洋",
    style: "chinese",
    bpm: 120,
    loopsBeforeSwitch: 6,
    leadVoice: "flute",
    bass: ["G2", null, "D3", null, "E2", null, "B2", null, "C3", null, "G2", null, "D3", null, "D3", "Fs3"],
    chord: [
      ["G3", "B3", "D4"],
      ["E3", "G3", "B3"],
      ["C4", "E4", "G4"],
      ["D4", "Fs4", "A4"],
    ],
    melody: [
      "D5", null, "E5", "D5", "B4", "A4", "G4", null,
      "A4", "B4", "D5", "B4", "A4", null, "G4", null,
      "E5", null, "G5", "E5", "D5", "B4", "A4", "B4",
      "D5", "B4", "A4", "G4", "G4", null, null, null,
    ],
    percussion: true,
  },
  {
    id: "ddz_winning_streak",
    title: "连胜满堂彩 · 雀神茶社",
    style: "chinese",
    bpm: 130,
    loopsBeforeSwitch: 6,
    leadVoice: "pipa",
    bass: ["F2", null, "C3", null, "D3", null, "A2", null, "Bb2", null, "F2", null, "C3", null, "C3", "E3"],
    chord: [
      ["F3", "A3", "C4"],
      ["D3", "F3", "A3"],
      ["Bb3", "D4", "F4"],
      ["C4", "E4", "G4"],
    ],
    melody: [
      "C5", "D5", "F5", "D5", "C5", "A4", "F4", "A4",
      "G4", "A4", "C5", "A4", "G4", "F4", "D4", null,
      "F4", "G4", "A4", "C5", "D5", "C5", "A4", "C5",
      "D5", "C5", "A4", "G4", "F4", null, "C5", null,
    ],
    percussion: true,
  },
];

const BUILTIN_TRACKS = BUILTIN_WESTERN_TRACKS;

const BGM_PREF_KEY = "wsp_bgm_enabled_v1";

export class BgmPlayer {
  constructor(soundEngine) {
    this.sound = soundEngine;
    this.enabled = this.loadPreference();
    this.volume = 0.24;
    this.theme = "western"; // "western" | "chinese"
    this.externalTracksByTheme = { western: null, chinese: null };
    this.probingByTheme = { western: null, chinese: null };
    this.currentMode = "builtin";
    this.currentIndex = -1;
    this.currentTitle = "";
    this.onTrackChange = null;

    this.audioEl = null;

    // Lookahead 精准调度器状态
    this.synthTimer = null;
    this.stepIndex = 0;
    this.loopCount = 0;
    this.nextNoteTime = 0;
    this.bgmBus = null;
    this.dryBus = null;
    this.delayNode = null;
    this.delayFeedback = null;
    this.isPlaying = false;
    this.isStarting = false;
    this.playGen = 0;

    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "hidden") {
          this.pausePlayback();
        } else if (document.visibilityState === "visible" && this.enabled && !this.sound.muted) {
          this.resumePlayback();
        }
      });
    }
  }

  getBuiltinTracks(theme = this.theme) {
    return theme === "chinese" ? BUILTIN_CHINESE_TRACKS : BUILTIN_WESTERN_TRACKS;
  }

  setTheme(theme) {
    const nextTheme = theme === "chinese" ? "chinese" : "western";
    if (nextTheme === this.theme) return this.theme;
    this.theme = nextTheme;
    this.currentIndex = -1;
    const wasActive = this.isPlaying || this.isStarting;
    if (this.enabled && !this.sound.muted && wasActive) {
      this.startRandomTrack(true);
    } else {
      const tracks = this.getBuiltinTracks(nextTheme);
      this.currentTitle = tracks[0] ? tracks[0].title : "";
    }
    return this.theme;
  }

  loadPreference() {
    try {
      const saved = window.localStorage.getItem(BGM_PREF_KEY);
      return saved === null ? true : saved === "1";
    } catch {
      return true;
    }
  }

  savePreference() {
    try {
      window.localStorage.setItem(BGM_PREF_KEY, this.enabled ? "1" : "0");
    } catch {}
  }

  async probeExternalPlaylist(theme = this.theme) {
    const t = theme === "chinese" ? "chinese" : "western";
    if (this.externalTracksByTheme[t] !== null) return this.externalTracksByTheme[t];
    if (typeof window !== "undefined" && window.location && window.location.protocol === "file:") {
      this.externalTracksByTheme[t] = [];
      return [];
    }
    if (this.probingByTheme[t]) {
      return this.probingByTheme[t];
    }
    const playlistUrl =
      t === "chinese" ? "audio/bgm/doudizhu/playlist.json" : "audio/bgm/playlist.json";
    this.probingByTheme[t] = (async () => {
      try {
        if (typeof fetch !== "function") {
          this.externalTracksByTheme[t] = [];
          return [];
        }
        const res = await fetch(playlistUrl, { cache: "no-cache" });
        if (!res.ok) {
          this.externalTracksByTheme[t] = [];
          return [];
        }
        const data = await res.json();
        const tracks = Array.isArray(data && data.tracks)
          ? data.tracks.filter((item) => item && typeof item.file === "string" && item.file.trim())
          : [];
        this.externalTracksByTheme[t] = tracks;
        return tracks;
      } catch {
        this.externalTracksByTheme[t] = [];
        return [];
      } finally {
        this.probingByTheme[t] = null;
      }
    })();
    return this.probingByTheme[t];
  }

  pickNextIndex(total) {
    if (total <= 1) return 0;
    let next = Math.floor(Math.random() * total);
    if (next === this.currentIndex) {
      next = (next + 1 + Math.floor(Math.random() * (total - 1))) % total;
    }
    return next;
  }

  ensureBgmBus(ctx) {
    if (this.bgmBus && this.bgmBus.context === ctx) {
      return { wetInput: this.bgmBus, dryInput: this.dryBus };
    }
    const masterDest = this.sound.ensureMasterBus(ctx);

    const mainGain = ctx.createGain();
    mainGain.gain.setValueAtTime(this.volume, ctx.currentTime);

    // 柔和暖色调总滤波（滤除合成器高频嘶声）
    const warmLp = ctx.createBiquadFilter();
    warmLp.type = "lowpass";
    warmLp.frequency.setValueAtTime(3600, ctx.currentTime);
    warmLp.Q.value = 0.6;

    // 独立暖回声（仅 22% 湿声比例 + 1350Hz 暖低通，绝不堆叠轰鸣）
    const delay = ctx.createDelay(0.5);
    delay.delayTime.value = 0.24;
    const delayLp = ctx.createBiquadFilter();
    delayLp.type = "lowpass";
    delayLp.frequency.value = 1350;
    const fb = ctx.createGain();
    fb.gain.value = 0.2;
    const wetGain = ctx.createGain();
    wetGain.gain.value = 0.22;

    mainGain.connect(warmLp);
    warmLp.connect(masterDest);

    warmLp.connect(delay);
    delay.connect(delayLp);
    delayLp.connect(fb);
    fb.connect(delay);
    delayLp.connect(wetGain);
    wetGain.connect(masterDest);

    // 干声总线：供轻叩节奏/木鱼使用，不进入回声反馈
    const dryGain = ctx.createGain();
    dryGain.gain.setValueAtTime(this.volume, ctx.currentTime);
    dryGain.connect(masterDest);

    this.bgmBus = mainGain;
    this.dryBus = dryGain;
    this.delayNode = delay;
    this.delayFeedback = fb;
    return { wetInput: mainGain, dryInput: dryGain };
  }

  /** 在用户首次手势解锁音频后自动启动 BGM（严格防重入） */
  onAudioUnlocked() {
    if (!this.enabled || this.sound.muted || this.isPlaying || this.isStarting) return;
    this.startRandomTrack(false);
  }

  async startRandomTrack(notify = false) {
    if (!this.enabled || this.sound.muted) return;
    const activeTheme = this.theme;
    const gen = ++this.playGen;
    this.isStarting = true;

    let ext = [];
    try {
      ext = await this.probeExternalPlaylist(activeTheme);
    } catch {
      ext = [];
    }

    if (gen !== this.playGen || activeTheme !== this.theme || !this.enabled || this.sound.muted) {
      if (gen === this.playGen) this.isStarting = false;
      return;
    }

    this.stopCurrentEngine(false);

    if (ext.length > 0) {
      this.currentMode = "external";
      this.currentIndex = this.pickNextIndex(ext.length);
      const item = ext[this.currentIndex];
      this.currentTitle = item.title || item.file;
      this.isStarting = false;
      this.startExternalTrack(item, notify, activeTheme);
      return;
    }

    const tracks = this.getBuiltinTracks(activeTheme);
    this.currentMode = "builtin";
    this.currentIndex = this.pickNextIndex(tracks.length);
    const track = tracks[this.currentIndex];
    this.currentTitle = track.title;
    this.isStarting = false;
    this.startBuiltinTrack(track, notify, gen);
  }

  startExternalTrack(item, notify, theme = this.theme) {
    try {
      if (!this.audioEl) {
        this.audioEl = new Audio();
        this.audioEl.preload = "auto";
        this.audioEl.addEventListener("ended", () => {
          if (this.enabled && !this.sound.muted) {
            this.startRandomTrack(false);
          }
        });
        this.audioEl.addEventListener("error", () => {
          this.externalTracksByTheme[this.theme] = [];
          if (this.enabled && !this.sound.muted) {
            this.startRandomTrack(false);
          }
        });
      }
      const prefix = theme === "chinese" ? "audio/bgm/doudizhu/" : "audio/bgm/";
      const src =
        item.file.startsWith("http") || item.file.startsWith("audio/")
          ? item.file
          : `${prefix}${item.file}`;
      this.audioEl.src = src;
      this.audioEl.volume = Math.min(0.45, this.volume * 1.45);
      const p = this.audioEl.play();
      this.isPlaying = true;
      if (notify && typeof this.onTrackChange === "function") {
        this.onTrackChange(this.currentTitle);
      }
      if (p && typeof p.catch === "function") {
        p.catch(() => {
          this.isPlaying = false;
        });
      }
    } catch {
      this.externalTracksByTheme[theme] = [];
      this.startRandomTrack(notify);
    }
  }

  scheduleStep(ctx, buses, track, s, when, stepSec) {
    const { wetInput, dryInput } = buses;
    const melLen = track.melody.length;
    const barIdx = Math.floor(s / 8) % track.chord.length;
    const beatInBar = s % 8;

    if (track.style === "chinese") {
      // ===== 中式经典欢乐斗地主编制：跳跃低音 + 轻快琵琶和弦反拍 + 琵琶/竹笛主旋律 + 轻木鱼梆子 =====
      const bassNote = track.bass[s % track.bass.length];
      if (bassNote && NOTE_FREQ[bassNote]) {
        this.playBouncyBass(ctx, wetInput, NOTE_FREQ[bassNote], when, stepSec * 1.15);
      }

      const chordNotes = track.chord[barIdx];
      if (chordNotes) {
        if (beatInBar === 2 || beatInBar === 6) {
          chordNotes.forEach((n, idx) => {
            if (NOTE_FREQ[n]) {
              this.playPipaPluck(ctx, wetInput, NOTE_FREQ[n], when + idx * 0.012, 0.036, stepSec * 1.15);
            }
          });
        } else if (beatInBar === 0 && chordNotes[0] && NOTE_FREQ[chordNotes[0]]) {
          this.playPipaPluck(ctx, wetInput, NOTE_FREQ[chordNotes[0]], when, 0.03, stepSec * 0.95);
        }
      }

      const melNote = track.melody[s % melLen];
      if (melNote && NOTE_FREQ[melNote]) {
        const freq = NOTE_FREQ[melNote];
        if (track.leadVoice === "flute") {
          this.playBambooFlute(ctx, wetInput, freq, when, stepSec * 1.65);
        } else {
          this.playPipaPluck(ctx, wetInput, freq, when, 0.095, Math.max(0.24, stepSec * 1.45));
        }
      }

      if (track.percussion) {
        if (beatInBar === 0 || beatInBar === 4) {
          this.playWoodblock(ctx, dryInput, when, true);
        } else if (beatInBar === 2 || beatInBar === 6 || beatInBar === 7) {
          this.playWoodblock(ctx, dryInput, when, false);
        }
      }
      return;
    }

    // ===== 西部酒馆原声编制（完整保留 v2.1） =====
    // 1. 温暖原声低音提琴
    const bassNote = track.bass[s % track.bass.length];
    if (bassNote && NOTE_FREQ[bassNote]) {
      this.playUprightBass(ctx, wetInput, NOTE_FREQ[bassNote], when, stepSec * 2.1);
    }

    // 2. 西部指弹分解和弦（轻柔扫弦）
    const chordNotes = track.chord[barIdx];
    if (chordNotes) {
      if (beatInBar === 0) {
        chordNotes.forEach((n, idx) => {
          if (NOTE_FREQ[n]) {
            this.playGuitarPluck(ctx, wetInput, NOTE_FREQ[n], when + idx * 0.028, 0.044, 0.82);
          }
        });
      } else if (beatInBar === 4 || beatInBar === 6) {
        const pickNote = chordNotes[beatInBar === 4 ? 2 : 1];
        if (pickNote && NOTE_FREQ[pickNote]) {
          this.playGuitarPluck(ctx, wetInput, NOTE_FREQ[pickNote], when, 0.036, 0.52);
        }
      }
    }

    // 3. 主旋律（温暖原声吉他 / 柔美口琴 / 零毛刺颤音吉他 / 酒馆立式钢琴）
    const melNote = track.melody[s % melLen];
    if (melNote && NOTE_FREQ[melNote]) {
      const freq = NOTE_FREQ[melNote];
      const dur = stepSec * 1.85;
      if (track.leadVoice === "harmonica") {
        this.playHarmonica(ctx, wetInput, freq, when, dur);
      } else if (track.leadVoice === "tremolo") {
        this.playTremoloGuitar(ctx, wetInput, freq, when, dur);
      } else if (track.leadVoice === "piano") {
        this.playSaloonPiano(ctx, wetInput, freq, when, dur * 0.88);
      } else {
        this.playGuitarPluck(ctx, wetInput, freq, when, 0.082, Math.max(0.62, dur));
      }
    }

    // 4. 极轻木箱鼓/马蹄轻叩（取代刺耳白噪沙锤，走干声总线不混响）
    if (track.percussion && (beatInBar === 0 || beatInBar === 4)) {
      this.playWarmWoodTap(ctx, dryInput, when, beatInBar === 0);
    }
  }

  startBuiltinTrack(track, notify, gen = this.playGen) {
    this.isPlaying = true;
    this.stepIndex = 0;
    this.loopCount = 0;

    const ctx = this.sound.ensureContext();
    if (!ctx) {
      this.isPlaying = false;
      return;
    }
    this.ensureBgmBus(ctx);

    const stepSec = 60 / track.bpm / 2; // 八分音符步进（秒）
    const lookaheadSec = 0.14;
    const pollMs = 35;
    this.nextNoteTime = ctx.currentTime + 0.08;

    if (notify && typeof this.onTrackChange === "function") {
      this.onTrackChange(track.title);
    }

    const scheduler = () => {
      if (gen !== this.playGen || !this.isPlaying || !this.enabled || this.sound.muted) return;
      const c = this.sound.ensureContext();
      if (!c) {
        this.isPlaying = false;
        return;
      }
      if (c.state !== "running") {
        this.nextNoteTime = c.currentTime + 0.08;
        this.synthTimer = setTimeout(scheduler, 300);
        return;
      }

      // 若页面卡顿或刚从后台切回，直接对齐当前硬件时钟，严禁批量补发引发叠音爆音
      if (this.nextNoteTime < c.currentTime - 0.05) {
        this.nextNoteTime = c.currentTime + 0.05;
      }

      const buses = this.ensureBgmBus(c);
      const melLen = track.melody.length;
      let scheduledInTick = 0;

      while (this.nextNoteTime < c.currentTime + lookaheadSec && scheduledInTick < 3) {
        this.scheduleStep(c, buses, track, this.stepIndex, this.nextNoteTime, stepSec);
        this.nextNoteTime += stepSec;
        this.stepIndex += 1;
        scheduledInTick += 1;

        if (this.stepIndex >= melLen) {
          this.stepIndex = 0;
          this.loopCount += 1;
          if (this.loopCount >= (track.loopsBeforeSwitch || 4)) {
            const waitMs = Math.max(80, Math.round((this.nextNoteTime - c.currentTime) * 1000));
            this.synthTimer = setTimeout(() => {
              if (gen === this.playGen && this.isPlaying && this.enabled && !this.sound.muted) {
                this.startRandomTrack(false);
              }
            }, waitMs);
            return;
          }
        }
      }

      this.synthTimer = setTimeout(scheduler, pollMs);
    };

    scheduler();
  }

  /** 清脆欢快的琵琶 / 古筝弹拨（三角波基频 + 2/3次正弦泛音 + 干净扫频低通，零毛刺） */
  playPipaPluck(ctx, dest, freq, start, peakGain, dur) {
    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const osc3 = ctx.createOscillator();
    const mix2 = ctx.createGain();
    const mix3 = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    const g = ctx.createGain();
    const end = start + Math.max(0.14, dur);

    osc1.type = "triangle";
    osc2.type = "sine";
    osc3.type = "sine";
    osc1.frequency.setValueAtTime(freq, start);
    osc2.frequency.setValueAtTime(freq * 2.001, start);
    osc3.frequency.setValueAtTime(freq * 3.0, start);
    mix2.gain.value = 0.3;
    mix3.gain.value = 0.1;

    filter.type = "lowpass";
    filter.frequency.setValueAtTime(Math.min(3400, freq * 5.2), start);
    filter.frequency.exponentialRampToValueAtTime(Math.max(580, freq * 1.7), end);
    filter.Q.value = 1.2;

    g.gain.setValueAtTime(0.0001, start);
    g.gain.linearRampToValueAtTime(peakGain, start + 0.007);
    g.gain.exponentialRampToValueAtTime(0.0008, end - 0.016);
    g.gain.linearRampToValueAtTime(0, end);

    osc1.connect(filter);
    osc2.connect(mix2);
    mix2.connect(filter);
    osc3.connect(mix3);
    mix3.connect(filter);
    filter.connect(g);
    g.connect(dest);

    osc1.start(start);
    osc2.start(start);
    osc3.start(start);
    osc1.stop(end + 0.014);
    osc2.stop(end + 0.014);
    osc3.stop(end + 0.014);
  }

  /** 明快清亮的竹笛 / 唢呐轻音旋律（纯正弦主音 + 轻柔音高颤音 + 柔和低通，绝无滋滋声） */
  playBambooFlute(ctx, dest, freq, start, dur) {
    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const mix2 = ctx.createGain();
    const vibLfo = ctx.createOscillator();
    const vibDepth = ctx.createGain();
    const lp = ctx.createBiquadFilter();
    const g = ctx.createGain();
    const end = start + Math.max(0.18, dur);
    const sustainAt = start + Math.max(0.06, (end - start) * 0.65);

    osc1.type = "sine";
    osc2.type = "sine";
    osc1.frequency.setValueAtTime(freq * 0.985, start);
    osc1.frequency.linearRampToValueAtTime(freq, start + 0.024);
    osc2.frequency.setValueAtTime(freq * 2.0, start);
    mix2.gain.value = 0.16;

    // 频率微颤音（仅调制音高，绝不调制负增益）
    vibLfo.type = "sine";
    vibLfo.frequency.setValueAtTime(5.5, start);
    vibDepth.gain.setValueAtTime(freq * 0.007, start);
    vibLfo.connect(vibDepth);
    vibDepth.connect(osc1.frequency);

    lp.type = "lowpass";
    lp.frequency.setValueAtTime(Math.min(3100, freq * 4.2), start);
    lp.Q.value = 0.7;

    g.gain.setValueAtTime(0.0001, start);
    g.gain.linearRampToValueAtTime(0.082, start + 0.022);
    g.gain.linearRampToValueAtTime(0.068, sustainAt);
    g.gain.exponentialRampToValueAtTime(0.0008, end - 0.02);
    g.gain.linearRampToValueAtTime(0, end);

    osc1.connect(lp);
    osc2.connect(mix2);
    mix2.connect(lp);
    lp.connect(g);
    g.connect(dest);

    osc1.start(start);
    osc2.start(start);
    vibLfo.start(start);
    osc1.stop(end + 0.015);
    osc2.stop(end + 0.015);
    vibLfo.stop(end + 0.015);
  }

  /** 欢乐斗地主弹性跳跃低音（干净短促三角波低音） */
  playBouncyBass(ctx, dest, freq, start, dur) {
    const osc = ctx.createOscillator();
    const lp = ctx.createBiquadFilter();
    const g = ctx.createGain();
    const end = start + Math.max(0.14, Math.min(0.28, dur));

    osc.type = "triangle";
    osc.frequency.setValueAtTime(freq * 1.02, start);
    osc.frequency.exponentialRampToValueAtTime(freq, start + 0.025);

    lp.type = "lowpass";
    lp.frequency.setValueAtTime(520, start);
    lp.frequency.exponentialRampToValueAtTime(185, end);

    g.gain.setValueAtTime(0.0001, start);
    g.gain.linearRampToValueAtTime(0.145, start + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0008, end - 0.016);
    g.gain.linearRampToValueAtTime(0, end);

    osc.connect(lp);
    lp.connect(g);
    g.connect(dest);
    osc.start(start);
    osc.stop(end + 0.012);
  }

  /** 轻木鱼 / 梆子清脆节拍（纯正弦共振，无噪声零滋滋声，走干声总线） */
  playWoodblock(ctx, dest, start, accent) {
    const osc = ctx.createOscillator();
    const ov = ctx.createOscillator();
    const ovGain = ctx.createGain();
    const g = ctx.createGain();
    const dur = accent ? 0.064 : 0.046;
    const end = start + dur;

    osc.type = "sine";
    ov.type = "sine";
    const baseFreq = accent ? 780 : 1080;
    osc.frequency.setValueAtTime(baseFreq, start);
    osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.82, end);
    ov.frequency.setValueAtTime(baseFreq * 1.52, start);
    ovGain.gain.value = 0.25;

    g.gain.setValueAtTime(0.0001, start);
    g.gain.linearRampToValueAtTime(accent ? 0.068 : 0.036, start + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0006, end - 0.008);
    g.gain.linearRampToValueAtTime(0, end);

    osc.connect(g);
    ov.connect(ovGain);
    ovGain.connect(g);
    g.connect(dest);
    osc.start(start);
    ov.start(start);
    osc.stop(end + 0.01);
    ov.stop(end + 0.01);
  }

  playUprightBass(ctx, dest, freq, start, dur) {
    const osc = ctx.createOscillator();
    const lp = ctx.createBiquadFilter();
    const g = ctx.createGain();
    const end = start + dur;

    osc.type = "triangle";
    osc.frequency.setValueAtTime(freq, start);

    lp.type = "lowpass";
    lp.frequency.setValueAtTime(380, start);
    lp.frequency.exponentialRampToValueAtTime(150, end);

    g.gain.setValueAtTime(0.0001, start);
    g.gain.linearRampToValueAtTime(0.15, start + 0.018);
    g.gain.exponentialRampToValueAtTime(0.0008, end - 0.02);
    g.gain.linearRampToValueAtTime(0, end);

    osc.connect(lp);
    lp.connect(g);
    g.connect(dest);
    osc.start(start);
    osc.stop(end + 0.015);
  }

  playGuitarPluck(ctx, dest, freq, start, peakGain, dur) {
    // 温暖双音色：基频三角波 + 二次泛音正弦，彻底去除生硬锯齿毛刺
    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const mix2 = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    const g = ctx.createGain();
    const end = start + dur;

    osc1.type = "triangle";
    osc2.type = "sine";
    osc1.frequency.setValueAtTime(freq, start);
    osc2.frequency.setValueAtTime(freq * 2.002, start);
    mix2.gain.value = 0.22;

    filter.type = "lowpass";
    filter.frequency.setValueAtTime(Math.min(2600, freq * 4.5), start);
    filter.frequency.exponentialRampToValueAtTime(Math.max(420, freq * 1.5), end);
    filter.Q.value = 0.85;

    g.gain.setValueAtTime(0.0001, start);
    g.gain.linearRampToValueAtTime(peakGain, start + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0008, end - 0.02);
    g.gain.linearRampToValueAtTime(0, end);

    osc1.connect(filter);
    osc2.connect(mix2);
    mix2.connect(filter);
    filter.connect(g);
    g.connect(dest);

    osc1.start(start);
    osc2.start(start);
    osc1.stop(end + 0.015);
    osc2.stop(end + 0.015);
  }

  playTremoloGuitar(ctx, dest, freq, start, dur) {
    // 双级增益分离：tremoloGain 仅做 0.82 ± 0.16 轻颤音，envGain 独立完成 0 -> peak -> 0 归零包络
    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const mix2 = ctx.createGain();
    const lp = ctx.createBiquadFilter();
    const tremoloGain = ctx.createGain();
    const lfo = ctx.createOscillator();
    const lfoDepth = ctx.createGain();
    const envGain = ctx.createGain();
    const end = start + dur;

    osc1.type = "triangle";
    osc2.type = "sine";
    osc1.frequency.setValueAtTime(freq, start);
    osc2.frequency.setValueAtTime(freq * 2.0, start);
    mix2.gain.value = 0.25;

    lp.type = "lowpass";
    lp.frequency.setValueAtTime(1650, start);
    lp.frequency.exponentialRampToValueAtTime(720, end);
    lp.Q.value = 0.9;

    tremoloGain.gain.setValueAtTime(0.82, start);
    lfo.type = "sine";
    lfo.frequency.setValueAtTime(5.6, start);
    lfoDepth.gain.setValueAtTime(0.16, start);

    envGain.gain.setValueAtTime(0.0001, start);
    envGain.gain.linearRampToValueAtTime(0.088, start + 0.022);
    envGain.gain.exponentialRampToValueAtTime(0.0008, end - 0.024);
    envGain.gain.linearRampToValueAtTime(0, end);

    lfo.connect(lfoDepth);
    lfoDepth.connect(tremoloGain.gain);

    osc1.connect(lp);
    osc2.connect(mix2);
    mix2.connect(lp);
    lp.connect(tremoloGain);
    tremoloGain.connect(envGain);
    envGain.connect(dest);

    osc1.start(start);
    osc2.start(start);
    lfo.start(start);
    osc1.stop(end + 0.018);
    osc2.stop(end + 0.018);
    lfo.stop(end + 0.018);
  }

  playHarmonica(ctx, dest, freq, start, dur) {
    // 柔美蓝调口琴：无阶跃全平滑包络 + 轻柔弯音 + 温暖中频泛音
    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const mix2 = ctx.createGain();
    const lp = ctx.createBiquadFilter();
    const g = ctx.createGain();
    const end = start + dur;
    const sustainAt = start + Math.max(0.09, dur * 0.62);

    osc1.type = "triangle";
    osc2.type = "sine";
    osc1.frequency.setValueAtTime(freq * 0.986, start);
    osc1.frequency.linearRampToValueAtTime(freq, start + 0.065);
    osc2.frequency.setValueAtTime(freq * 2.99, start);
    mix2.gain.value = 0.14;

    lp.type = "lowpass";
    lp.frequency.setValueAtTime(Math.min(2200, freq * 3.4), start);
    lp.Q.value = 1.1;

    g.gain.setValueAtTime(0.0001, start);
    g.gain.linearRampToValueAtTime(0.072, start + 0.075);
    g.gain.linearRampToValueAtTime(0.06, sustainAt);
    g.gain.exponentialRampToValueAtTime(0.0008, end - 0.025);
    g.gain.linearRampToValueAtTime(0, end);

    osc1.connect(lp);
    osc2.connect(mix2);
    mix2.connect(lp);
    lp.connect(g);
    g.connect(dest);

    osc1.start(start);
    osc2.start(start);
    osc1.stop(end + 0.018);
    osc2.stop(end + 0.018);
  }

  playSaloonPiano(ctx, dest, freq, start, dur) {
    // 复古酒馆暖色双弦立式钢琴（双微失谐 triangle，彻底移除刺耳方波）
    const end = start + dur;
    [freq * 0.998, freq * 1.0025].forEach((f, i) => {
      const osc = ctx.createOscillator();
      const lp = ctx.createBiquadFilter();
      const g = ctx.createGain();
      osc.type = i === 0 ? "triangle" : "sine";
      osc.frequency.setValueAtTime(f, start);

      lp.type = "lowpass";
      lp.frequency.setValueAtTime(1950, start);
      lp.frequency.exponentialRampToValueAtTime(560, end);

      g.gain.setValueAtTime(0.0001, start);
      g.gain.linearRampToValueAtTime(i === 0 ? 0.072 : 0.036, start + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0008, end - 0.02);
      g.gain.linearRampToValueAtTime(0, end);

      osc.connect(lp);
      lp.connect(g);
      g.connect(dest);
      osc.start(start);
      osc.stop(end + 0.015);
    });
  }

  /** 温暖低频木箱鼓/马蹄轻叩（取代原高频白噪，零滋滋电流感） */
  playWarmWoodTap(ctx, dest, start, accent) {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    const dur = accent ? 0.075 : 0.055;
    const end = start + dur;

    osc.type = "sine";
    osc.frequency.setValueAtTime(accent ? 135 : 220, start);
    osc.frequency.exponentialRampToValueAtTime(accent ? 58 : 110, end);

    g.gain.setValueAtTime(0.0001, start);
    g.gain.linearRampToValueAtTime(accent ? 0.085 : 0.042, start + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0008, end - 0.008);
    g.gain.linearRampToValueAtTime(0, end);

    osc.connect(g);
    g.connect(dest);
    osc.start(start);
    osc.stop(end + 0.01);
  }

  stopCurrentEngine(invalidateGen = true) {
    if (invalidateGen) {
      this.playGen += 1;
      this.isStarting = false;
    }
    this.isPlaying = false;
    if (this.synthTimer) {
      clearTimeout(this.synthTimer);
      this.synthTimer = null;
    }
    if (this.audioEl) {
      try {
        this.audioEl.pause();
      } catch {}
    }
  }

  pausePlayback() {
    this.stopCurrentEngine();
  }

  resumePlayback() {
    if (!this.enabled || this.sound.muted) return;
    if (this.isPlaying) return;
    if (this.currentMode === "external" && this.audioEl && this.audioEl.src) {
      const p = this.audioEl.play();
      this.isPlaying = true;
      if (p && typeof p.catch === "function") p.catch(() => { this.isPlaying = false; });
      return;
    }
    this.startRandomTrack(false);
  }

  toggle() {
    this.enabled = !this.enabled;
    this.savePreference();
    if (!this.enabled) {
      this.stopCurrentEngine(true);
    } else if (!this.sound.muted) {
      this.sound.unlock(false);
      this.startRandomTrack(true);
    }
    return this.enabled;
  }

  nextTrack() {
    if (!this.enabled) {
      this.enabled = true;
      this.savePreference();
    }
    if (this.sound.muted) return this.currentTitle;
    this.sound.unlock(false);
    this.startRandomTrack(true);
    return this.currentTitle;
  }

  onMasterMuteChanged(muted) {
    if (muted) {
      this.pausePlayback();
    } else if (this.enabled) {
      this.resumePlayback();
    }
  }

  getState() {
    const tracks = this.getBuiltinTracks(this.theme);
    return {
      enabled: this.enabled,
      playing: this.isPlaying,
      title: this.currentTitle || (tracks[0] ? tracks[0].title : BUILTIN_TRACKS[0].title),
      mode: this.currentMode,
      theme: this.theme,
    };
  }
}

export default BgmPlayer;

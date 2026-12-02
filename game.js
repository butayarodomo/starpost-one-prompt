/**
 * STARPOST: LAST LIGHT
 * A 2D neon rooftop-courier arcade game built with HTML5 Canvas, Vanilla JS, and Web Audio API.
 */

const LOGICAL_WIDTH = 1280;
const LOGICAL_HEIGHT = 720;
const RUN_DURATION = 45.0;
const MAX_LIVES = 3;
const STORAGE_KEY = 'starpost_last_light_highscore_v1';

const PALETTE = Object.freeze({
  skyTop: '#050819',
  skyMid: '#120f30',
  skyHorizon: '#28174b',
  moonCore: '#fff6da',
  moonRim: '#ffd480',
  cyan: '#29f2ff',
  cyanSoft: 'rgba(41, 242, 255, 0.3)',
  amber: '#ffb830',
  amberBright: '#ffe47a',
  magenta: '#ff3b9a',
  danger: '#ff4477',
  roofDark: '#0b1026',
  roofTop: '#192246',
  ink: '#070a18',
  text: '#f0f7ff',
  mutedText: '#9cb0d9'
});

const STATES = Object.freeze({
  TITLE: 'TITLE',
  PLAYING: 'PLAYING',
  PAUSED: 'PAUSED',
  RESULTS: 'RESULTS'
});

class SoundEngine {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.unlocked = false;
  }

  ensureContext() {
    if (this.muted) return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      try {
        this.ctx = new AudioCtx();
      } catch {
        return null;
      }
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    this.unlocked = true;
    return this.ctx;
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
  }

  playTone(freq, duration, type = 'sine', volume = 0.12, slideTo = null, delay = 0) {
    const ctx = this.ensureContext();
    if (!ctx || this.muted) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (slideTo !== null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, slideTo), now + duration);
    }
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(volume, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  start() {
    this.playTone(392, 0.12, 'triangle', 0.12, 523.25, 0);
    this.playTone(587.33, 0.18, 'sine', 0.12, 783.99, 0.07);
  }

  jump(isDouble) {
    if (isDouble) {
      this.playTone(410, 0.14, 'triangle', 0.14, 780);
      this.playTone(620, 0.12, 'sine', 0.09, 980, 0.03);
    } else {
      this.playTone(250, 0.13, 'triangle', 0.13, 520);
    }
  }

  collect(combo, isExpress) {
    const step = Math.min(12, combo);
    const base = 523.25 * Math.pow(1.059463, step);
    this.playTone(base, 0.14, 'sine', 0.14, base * 1.12);
    this.playTone(base * 1.5, 0.18, 'triangle', 0.11, null, 0.045);
    if (isExpress) {
      this.playTone(base * 2, 0.24, 'sine', 0.12, base * 2.25, 0.09);
    }
  }

  hurt() {
    this.playTone(170, 0.24, 'sawtooth', 0.16, 58);
    this.playTone(115, 0.26, 'square', 0.1, 44, 0.03);
  }

  tick() {
    this.playTone(880, 0.06, 'sine', 0.06, 760);
  }

  complete(survived) {
    if (survived) {
      [523.25, 659.25, 783.99, 1046.5].forEach((freq, idx) => {
        this.playTone(freq, 0.28, 'triangle', 0.13, null, idx * 0.075);
      });
    } else {
      [330, 277.18, 220].forEach((freq, idx) => {
        this.playTone(freq, 0.25, 'sawtooth', 0.1, null, idx * 0.11);
      });
    }
  }
}

function loadHighScore() {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    const parsed = Number.parseInt(raw || '0', 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  } catch {
    return 0;
  }
}

function saveHighScore(score) {
  try {
    window.localStorage.setItem(STORAGE_KEY, String(Math.floor(score)));
  } catch {
    // Ignore storage unavailability in private sandboxes.
  }
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function createSeededRng(seed = 20261202) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

class StarpostGame {
  constructor(canvas, btnPause, btnSound, soundIcon) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.btnPause = btnPause;
    this.btnSound = btnSound;
    this.soundIcon = soundIcon;
    this.sound = new SoundEngine();

    this.dpr = 1;
    this.state = STATES.TITLE;
    this.highScore = loadHighScore();
    this.isNewRecord = false;
    this.rafId = null;
    this.lastFrameTime = 0;

    // Input state
    this.jumpHeld = false;
    this.keysDown = new Set();
    this.resultsLockTimer = 0;
    this.uiRects = {};

    // Visual background layers
    this.rng = createSeededRng(7331);
    this.stars = [];
    this.clouds = [];
    this.farBuildings = [];
    this.midBuildings = [];
    this.nearBuildings = [];
    this.monorail = { x: -400, y: 392, speed: 680, timer: 4.0 };
    this.initBackdrop();

    // Gameplay run state
    this.resetRunState(true);

    this.bindEvents();
    this.resizeCanvas();
    this.syncHudControls();
    this.startLoop();
  }

  initBackdrop() {
    this.stars = Array.from({ length: 95 }, () => ({
      x: this.rng() * LOGICAL_WIDTH,
      y: this.rng() * 440,
      r: 0.7 + this.rng() * 1.9,
      phase: this.rng() * Math.PI * 2,
      speed: 0.8 + this.rng() * 2.2,
      tint: this.rng() > 0.82 ? PALETTE.cyan : this.rng() > 0.72 ? PALETTE.amberBright : '#e4eeff'
    }));

    this.clouds = Array.from({ length: 7 }, (_, i) => ({
      x: i * 240 + this.rng() * 120,
      y: 95 + (i % 4) * 52 + this.rng() * 24,
      w: 160 + this.rng() * 190,
      h: 22 + this.rng() * 20,
      speed: 8 + this.rng() * 12,
      alpha: 0.08 + this.rng() * 0.08
    }));

    this.farBuildings = this.buildSkylineLayer(20, 95, 165, 180, 360, '#0c0d28');
    this.midBuildings = this.buildSkylineLayer(18, 105, 190, 150, 310, '#11163b', true);
    this.nearBuildings = this.buildSkylineLayer(14, 130, 220, 110, 230, '#0a0f26');
    this.monorail = { x: -400, y: 318, speed: 680, timer: 3.5 };
    this.shootingStar = { active: false, x: 0, y: 0, vx: 0, vy: 0, life: 0, cooldown: 3.2 };
  }

  buildSkylineLayer(count, minW, maxW, minH, maxH, color, hasWindows = false) {
    const items = [];
    let cursorX = -60;
    for (let i = 0; i < count; i++) {
      const w = minW + this.rng() * (maxW - minW);
      const h = minH + this.rng() * (maxH - minH);
      const windows = [];
      if (hasWindows) {
        const cols = Math.max(2, Math.floor((w - 22) / 18));
        const rows = Math.max(3, Math.floor((h - 32) / 22));
        for (let r = 0; r < rows; r++) {
          for (let c = 0; c < cols; c++) {
            if (this.rng() > 0.42) {
              windows.push({
                rx: 12 + c * 18,
                ry: 16 + r * 22,
                color: this.rng() > 0.34 ? 'rgba(41, 242, 255, 0.38)' : 'rgba(255, 184, 48, 0.44)'
              });
            }
          }
        }
      }
      items.push({
        x: cursorX,
        w,
        h,
        color,
        spire: this.rng() > 0.62 ? 18 + this.rng() * 38 : 0,
        beaconPhase: this.rng() * Math.PI * 2,
        neonColor: this.rng() > 0.5 ? PALETTE.cyan : PALETTE.magenta,
        hasSign: hasWindows && this.rng() > 0.68,
        windows
      });
      cursorX += w - 6 + this.rng() * 20;
    }
    return items;
  }

  resetRunState(isAttract = false) {
    this.elapsed = 0;
    this.timeLeft = RUN_DURATION;
    this.lastTickSecond = 6;
    this.score = 0;
    this.distanceScoreAcc = 0;
    this.parcelsCollected = 0;
    this.expressCollected = 0;
    this.combo = 0;
    this.bestCombo = 0;
    this.comboTimer = 0;
    this.comboMaxTime = 3.2;
    this.lives = MAX_LIVES;
    this.survivedEnd = false;
    this.isNewRecord = false;
    this.baseSpeed = isAttract ? 360 : 385;
    this.worldSpeed = this.baseSpeed;
    this.scrollDistance = 0;
    this.hitstop = 0;
    this.shake = 0;
    this.flashAlpha = 0;
    this.cameraY = 0;
    this.tutorialTimer = isAttract ? 0 : 4.2;

    // Player physics
    this.player = {
      x: 245,
      y: 440,
      w: 36,
      h: 52,
      vy: 0,
      grounded: true,
      coyoteTimer: 0,
      jumpBuffer: 0,
      airBoosts: 1,
      invulnTimer: 0,
      runCycle: 0,
      squashX: 1,
      squashY: 1,
      tilt: 0,
      scarf: Array.from({ length: 7 }, (_, i) => ({ x: 245 - i * 8, y: 460 })),
      trail: []
    };

    // World entities
    this.roofs = [];
    this.parcels = [];
    this.hazards = [];
    this.drones = [];
    this.particles = [];
    this.popups = [];
    this.nextRoofX = 0;
    this.lastRoofY = 492;
    this.roofPatternCount = 0;

    // Seed safe starter rooftops
    this.addRoof(0, 620, 492, false, true);
    this.addRoof(720, 440, 470, true, false);
    this.addRoof(1265, 420, 446, true, false);
    this.nextRoofX = 1265 + 420;
    this.lastRoofY = 446;

    // Ensure world reaches well past right edge
    while (this.nextRoofX < LOGICAL_WIDTH + 600) {
      this.spawnNextSection(isAttract);
    }
  }

  addRoof(x, width, y, withParcels = true, isStartPad = false) {
    const accent = (this.roofPatternCount % 3 === 0) ? PALETTE.magenta : PALETTE.cyan;
    const roof = {
      x,
      y,
      w: width,
      h: LOGICAL_HEIGHT - y + 120,
      accent,
      signText: isStartPad ? 'STARPOST HUB' : (this.roofPatternCount % 4 === 0 ? 'SECTOR 09' : this.roofPatternCount % 4 === 2 ? 'AIRMAIL' : null),
      ventX: width > 240 ? 45 + ((this.roofPatternCount * 67) % Math.max(40, width - 140)) : null,
      dishX: width > 320 && this.roofPatternCount % 2 === 1 ? width - 78 : null
    };
    this.roofs.push(roof);
    this.roofPatternCount++;

    if (withParcels) {
      const count = width > 360 ? 3 : 2;
      for (let i = 0; i < count; i++) {
        this.parcels.push({
          x: x + 95 + i * 74,
          y: y - 48 - (i % 2) * 14,
          baseY: y - 48 - (i % 2) * 14,
          phase: i * 0.8,
          express: false,
          collected: false
        });
      }
    }
  }

  spawnNextSection(isAttract = false) {
    const progress = clamp(this.elapsed / RUN_DURATION, 0, 1);
    const minGap = 95 + progress * 48;
    const maxGap = 175 + progress * 85;
    const gap = minGap + Math.random() * (maxGap - minGap);

    const deltaY = (Math.random() - 0.5) * 124;
    const nextY = clamp(this.lastRoofY + deltaY, 378, 562);
    const width = (250 - progress * 55) + Math.random() * (240 - progress * 40);
    const roofX = this.nextRoofX + gap;

    this.addRoof(roofX, width, nextY, false, false);

    // Spawn arc parcels over the chasm gap sometimes
    const spawnGapArc = Math.random() < 0.62;
    if (spawnGapArc) {
      const midGapX = this.nextRoofX + gap * 0.5;
      const arcPeakY = Math.min(this.lastRoofY, nextY) - (92 + Math.random() * 44);
      const isHighExpress = !isAttract && progress > 0.12 && Math.random() < 0.34;
      this.parcels.push({
        x: midGapX,
        y: arcPeakY,
        baseY: arcPeakY,
        phase: Math.random() * Math.PI * 2,
        express: isHighExpress,
        collected: false
      });
      if (!isHighExpress && gap > 145) {
        this.parcels.push({
          x: midGapX - 42,
          y: arcPeakY + 26,
          baseY: arcPeakY + 26,
          phase: Math.random() * Math.PI * 2,
          express: false,
          collected: false
        });
        this.parcels.push({
          x: midGapX + 42,
          y: arcPeakY + 26,
          baseY: arcPeakY + 26,
          phase: Math.random() * Math.PI * 2,
          express: false,
          collected: false
        });
      }
    }

    // Place hazards or parcels on rooftop
    const canPlaceHazard = !isAttract && width >= 260 && this.roofPatternCount > 3;
    const placePylon = canPlaceHazard && Math.random() < (0.42 + progress * 0.28);

    if (placePylon) {
      const pylonX = roofX + width * (0.46 + Math.random() * 0.18);
      this.hazards.push({
        x: pylonX,
        y: nextY,
        w: 28,
        h: 46,
        phase: Math.random() * Math.PI * 2,
        hit: false
      });
      // Rewarding jump-over parcel above the pylon
      this.parcels.push({
        x: pylonX,
        y: nextY - 108,
        baseY: nextY - 108,
        phase: Math.random() * Math.PI * 2,
        express: Math.random() < 0.25,
        collected: false
      });
    } else {
      // Safe parcel ribbon along the roof
      const count = width > 330 ? 3 : 2;
      const startOffset = 75;
      for (let i = 0; i < count; i++) {
        this.parcels.push({
          x: roofX + startOffset + i * 68,
          y: nextY - 46 - (i === 1 ? 18 : 0),
          baseY: nextY - 46 - (i === 1 ? 18 : 0),
          phase: i * 0.7,
          express: false,
          collected: false
        });
      }
    }

    // Spawn flying drone either in gap airspace or patrolling high/mid lane
    if (!isAttract && this.roofPatternCount > 3 && Math.random() < (0.45 + progress * 0.35)) {
      const highLane = Math.random() < 0.5;
      const droneX = roofX + (highLane ? width * 0.74 : -gap * 0.35);
      const droneBaseY = highLane ? nextY - 135 : Math.min(this.lastRoofY, nextY) - 68;
      this.drones.push({
        x: droneX,
        y: droneBaseY,
        baseY: droneBaseY,
        r: 20,
        amp: highLane ? 24 : 18,
        freq: 2.3 + progress * 1.4,
        phase: Math.random() * Math.PI * 2,
        speedOffset: 36 + progress * 48,
        hit: false
      });

      // Counter-lane parcel so player can weave high or low
      this.parcels.push({
        x: droneX,
        y: highLane ? nextY - 48 : droneBaseY - 82,
        baseY: highLane ? nextY - 48 : droneBaseY - 82,
        phase: Math.random() * Math.PI * 2,
        express: highLane ? false : true,
        collected: false
      });
    }

    this.nextRoofX = roofX + width;
    this.lastRoofY = nextY;
  }

  bindEvents() {
    this.onResize = () => this.resizeCanvas();
    this.onKeyDown = (e) => {
      if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'KeyW') {
        e.preventDefault();
        if (!this.keysDown.has(e.code)) {
          this.keysDown.add(e.code);
          this.handlePrimaryPress();
        }
      } else if (e.code === 'KeyP' || e.code === 'Escape') {
        e.preventDefault();
        if (!this.keysDown.has(e.code)) {
          this.keysDown.add(e.code);
          this.togglePause();
        }
      } else if (e.code === 'KeyR') {
        if (this.state === STATES.PLAYING || this.state === STATES.PAUSED || this.state === STATES.RESULTS) {
          e.preventDefault();
          this.startNewRun();
        }
      } else if (e.code === 'KeyM') {
        e.preventDefault();
        this.toggleSound();
      }
    };

    this.onKeyUp = (e) => {
      this.keysDown.delete(e.code);
      if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'KeyW') {
        this.handlePrimaryRelease();
      }
    };

    this.onPointerDown = (e) => {
      if (e.button !== undefined && e.button !== 0) return;
      const pt = this.clientToLogical(e.clientX, e.clientY);
      this.handlePointerPress(pt);
    };

    this.onPointerUp = () => {
      this.handlePrimaryRelease();
    };

    this.onBlur = () => {
      this.keysDown.clear();
      this.jumpHeld = false;
      if (this.state === STATES.PLAYING) {
        this.setState(STATES.PAUSED);
      }
    };

    this.onBtnPause = (e) => {
      e.stopPropagation();
      this.togglePause();
    };

    this.onBtnSound = (e) => {
      e.stopPropagation();
      this.toggleSound();
    };

    window.addEventListener('resize', this.onResize);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    this.canvas.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointerup', this.onPointerUp);
    window.addEventListener('pointercancel', this.onPointerUp);
    this.btnPause.addEventListener('click', this.onBtnPause);
    this.btnSound.addEventListener('click', this.onBtnSound);
  }

  destroy() {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    window.removeEventListener('resize', this.onResize);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    this.canvas.removeEventListener('pointerdown', this.onPointerDown);
    window.removeEventListener('pointerup', this.onPointerUp);
    window.removeEventListener('pointercancel', this.onPointerUp);
    this.btnPause.removeEventListener('click', this.onBtnPause);
    this.btnSound.removeEventListener('click', this.onBtnSound);
  }

  resizeCanvas() {
    const rect = this.canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    this.dpr = dpr;
    const w = Math.max(1, Math.round(rect.width * dpr));
    const h = Math.max(1, Math.round(rect.height * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
  }

  clientToLogical(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    const rx = (clientX - rect.left) / Math.max(1, rect.width);
    const ry = (clientY - rect.top) / Math.max(1, rect.height);
    return { x: rx * LOGICAL_WIDTH, y: ry * LOGICAL_HEIGHT };
  }

  hitRect(pt, rect) {
    return rect && pt.x >= rect.x && pt.x <= rect.x + rect.w && pt.y >= rect.y && pt.y <= rect.y + rect.h;
  }

  syncHudControls() {
    const showPause = this.state === STATES.PLAYING || this.state === STATES.PAUSED;
    this.btnPause.hidden = !showPause;
    this.btnPause.querySelector('.btn-icon').textContent = this.state === STATES.PAUSED ? 'PLAY' : 'II';
    this.btnSound.classList.toggle('muted', this.sound.muted);
    this.soundIcon.textContent = this.sound.muted ? 'SFX OFF' : 'SFX ON';
  }

  setState(next) {
    this.state = next;
    this.syncHudControls();
  }

  toggleSound() {
    this.sound.setMuted(!this.sound.muted);
    if (!this.sound.muted) {
      this.sound.ensureContext();
      this.sound.tick();
    }
    this.syncHudControls();
  }

  togglePause() {
    if (this.state === STATES.PLAYING) {
      this.setState(STATES.PAUSED);
    } else if (this.state === STATES.PAUSED) {
      this.lastFrameTime = performance.now();
      this.setState(STATES.PLAYING);
    }
  }

  startNewRun() {
    this.sound.ensureContext();
    this.sound.start();
    this.resetRunState(false);
    this.setState(STATES.PLAYING);
  }

  handlePointerPress(pt) {
    this.sound.ensureContext();
    if (this.state === STATES.PAUSED) {
      if (this.hitRect(pt, this.uiRects.pauseResume)) {
        this.togglePause();
      } else if (this.hitRect(pt, this.uiRects.pauseRestart)) {
        this.startNewRun();
      }
      return;
    }
    if (this.state === STATES.RESULTS) {
      if (this.resultsLockTimer <= 0 && this.hitRect(pt, this.uiRects.resultsRestart)) {
        this.startNewRun();
      }
      return;
    }
    this.handlePrimaryPress();
  }

  handlePrimaryPress() {
    this.sound.ensureContext();
    if (this.state === STATES.TITLE) {
      this.startNewRun();
      return;
    }
    if (this.state === STATES.RESULTS) {
      if (this.resultsLockTimer <= 0) {
        this.startNewRun();
      }
      return;
    }
    if (this.state === STATES.PAUSED) {
      this.togglePause();
      return;
    }
    this.jumpHeld = true;
    this.player.jumpBuffer = 0.12;
    this.tryConsumeJump();
  }

  handlePrimaryRelease() {
    this.jumpHeld = false;
    if (this.state === STATES.PLAYING && this.player.vy < -240) {
      this.player.vy *= 0.58;
    }
  }

  tryConsumeJump() {
    const p = this.player;
    if (p.jumpBuffer <= 0) return;

    if (p.grounded || p.coyoteTimer > 0) {
      p.vy = -655;
      p.grounded = false;
      p.coyoteTimer = 0;
      p.jumpBuffer = 0;
      p.squashX = 0.78;
      p.squashY = 1.26;
      this.sound.jump(false);
      this.spawnBurst(p.x + p.w * 0.4, p.y + p.h, 10, PALETTE.cyan, 130);
    } else if (p.airBoosts > 0) {
      p.airBoosts--;
      p.vy = -605;
      p.jumpBuffer = 0;
      p.squashX = 0.8;
      p.squashY = 1.24;
      this.sound.jump(true);
      this.spawnRing(p.x + p.w * 0.45, p.y + p.h - 4, PALETTE.amberBright);
      this.spawnBurst(p.x + p.w * 0.4, p.y + p.h, 14, PALETTE.amberBright, 175);
    }
  }

  spawnBurst(x, y, count, color, speed = 150) {
    for (let i = 0; i < count; i++) {
      const ang = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.45;
      const spd = speed * (0.4 + Math.random() * 0.75);
      this.particles.push({
        kind: 'spark',
        x,
        y,
        vx: Math.cos(ang) * spd - 40,
        vy: Math.sin(ang) * spd - 35,
        r: 2 + Math.random() * 3.2,
        life: 0.3 + Math.random() * 0.25,
        maxLife: 0.55,
        color
      });
    }
  }

  spawnRing(x, y, color) {
    this.particles.push({
      kind: 'ring',
      x,
      y,
      r: 8,
      maxR: 48,
      life: 0.28,
      maxLife: 0.28,
      color
    });
  }

  addPopup(x, y, text, color = PALETTE.amberBright, scale = 1) {
    let offsetY = 0;
    let offsetX = 0;
    for (const existing of this.popups) {
      if (Math.abs(existing.x - x) < 70 && Math.abs(existing.y - (y + offsetY)) < 26) {
        offsetY -= 24;
        offsetX += (this.popups.length % 2 === 0 ? 12 : -12);
      }
    }
    this.popups.push({
      x: x + offsetX,
      y: y + offsetY,
      vy: -72,
      text,
      color,
      scale,
      life: 0.88,
      maxLife: 0.88
    });
  }

  startLoop() {
    this.lastFrameTime = performance.now();
    const tick = (now) => {
      const rawDt = (now - this.lastFrameTime) / 1000;
      this.lastFrameTime = now;
      const dt = Math.min(0.05, Math.max(0, rawDt));
      this.update(dt);
      this.render();
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  update(dt) {
    if (this.state === STATES.PAUSED) return;

    if (this.state === STATES.RESULTS) {
      this.resultsLockTimer = Math.max(0, this.resultsLockTimer - dt);
      this.updateBackdrop(dt * 0.35);
      this.updateEffects(dt);
      return;
    }

    if (this.hitstop > 0) {
      this.hitstop = Math.max(0, this.hitstop - dt);
      this.shake = Math.max(0, this.shake - dt * 28);
      return;
    }

    const isAttract = this.state === STATES.TITLE;
    if (!isAttract) {
      this.elapsed += dt;
      this.timeLeft = Math.max(0, RUN_DURATION - this.elapsed);

      if (this.timeLeft <= 5.05 && this.timeLeft > 0) {
        const sec = Math.ceil(this.timeLeft);
        if (sec < this.lastTickSecond) {
          this.lastTickSecond = sec;
          this.sound.tick();
        }
      }

      if (this.timeLeft <= 0) {
        this.finishRun(true);
        return;
      }

      if (this.tutorialTimer > 0) {
        this.tutorialTimer = Math.max(0, this.tutorialTimer - dt);
      }

      const progress = clamp(this.elapsed / RUN_DURATION, 0, 1);
      const comboBoost = Math.min(45, this.combo * 3);
      this.worldSpeed = 385 + progress * 175 + comboBoost;
    } else {
      this.elapsed += dt;
      this.worldSpeed = 345;
      this.runAttractAutopilot();
    }

    this.scrollDistance += this.worldSpeed * dt;
    this.updateBackdrop(dt);
    this.updateWorldEntities(dt, isAttract);
    this.updatePlayer(dt, isAttract);
    if (!isAttract) {
      this.checkInteractions();
    }
    this.updateEffects(dt);
  }

  runAttractAutopilot() {
    const p = this.player;
    const pRight = p.x + p.w;
    const currentRoof = this.roofs.find((r) => p.x + p.w * 0.5 >= r.x && p.x + p.w * 0.5 <= r.x + r.w);
    if (currentRoof && p.grounded && currentRoof.x + currentRoof.w - pRight < 52) {
      p.jumpBuffer = 0.1;
      this.tryConsumeJump();
    } else if (!p.grounded && p.vy > 130 && p.airBoosts > 0) {
      const hasGroundBelow = this.roofs.some((r) => p.x + 25 >= r.x && p.x - 10 <= r.x + r.w && p.y < r.y + 40);
      if (!hasGroundBelow || p.y > 460) {
        p.jumpBuffer = 0.1;
        this.tryConsumeJump();
      }
    }
  }

  updateBackdrop(dt) {
    for (const s of this.stars) {
      s.phase += s.speed * dt;
      s.x -= this.worldSpeed * 0.018 * dt;
      if (s.x < -4) s.x = LOGICAL_WIDTH + 4;
    }

    for (const c of this.clouds) {
      c.x -= (c.speed + this.worldSpeed * 0.03) * dt;
      if (c.x + c.w < -40) {
        c.x = LOGICAL_WIDTH + 80 + Math.random() * 140;
      }
    }

    this.scrollSkylineLayer(this.farBuildings, this.worldSpeed * 0.11 * dt);
    this.scrollSkylineLayer(this.midBuildings, this.worldSpeed * 0.26 * dt);
    this.scrollSkylineLayer(this.nearBuildings, this.worldSpeed * 0.45 * dt);

    this.monorail.timer -= dt;
    if (this.monorail.timer <= 0) {
      this.monorail.x += this.monorail.speed * dt;
      if (this.monorail.x > LOGICAL_WIDTH + 420) {
        this.monorail.x = -380;
        this.monorail.timer = 4.5 + Math.random() * 3.5;
      }
    }

    if (this.shootingStar.active) {
      this.shootingStar.x += this.shootingStar.vx * dt;
      this.shootingStar.y += this.shootingStar.vy * dt;
      this.shootingStar.life -= dt;
      if (this.shootingStar.life <= 0) {
        this.shootingStar.active = false;
        this.shootingStar.cooldown = 4.5 + Math.random() * 4.5;
      }
    } else {
      this.shootingStar.cooldown -= dt;
      if (this.shootingStar.cooldown <= 0) {
        this.shootingStar.active = true;
        this.shootingStar.x = 620 + Math.random() * 520;
        this.shootingStar.y = 40 + Math.random() * 120;
        this.shootingStar.vx = -560;
        this.shootingStar.vy = 185;
        this.shootingStar.life = 0.55;
      }
    }
  }

  scrollSkylineLayer(layer, dx) {
    let maxRight = 0;
    for (const b of layer) {
      b.x -= dx;
      b.beaconPhase += 0.04;
      if (b.x + b.w > maxRight) maxRight = b.x + b.w;
    }
    for (const b of layer) {
      if (b.x + b.w < -40) {
        b.x = maxRight - 4 + Math.random() * 18;
        maxRight = b.x + b.w;
      }
    }
  }

  updateWorldEntities(dt, isAttract) {
    const dx = this.worldSpeed * dt;
    this.nextRoofX -= dx;

    for (const r of this.roofs) r.x -= dx;
    this.roofs = this.roofs.filter((r) => r.x + r.w > -180);

    for (const pr of this.parcels) {
      pr.x -= dx;
      pr.phase += dt * 4.2;
      pr.y = pr.baseY + Math.sin(pr.phase) * 7;
    }
    this.parcels = this.parcels.filter((pr) => !pr.collected && pr.x > -100);

    for (const h of this.hazards) {
      h.x -= dx;
      h.phase += dt * 9;
    }
    this.hazards = this.hazards.filter((h) => h.x > -100);

    for (const d of this.drones) {
      d.x -= (this.worldSpeed + d.speedOffset) * dt;
      d.phase += d.freq * dt;
      d.y = d.baseY + Math.sin(d.phase) * d.amp;
    }
    this.drones = this.drones.filter((d) => d.x > -120);

    while (this.nextRoofX < LOGICAL_WIDTH + 600) {
      this.spawnNextSection(isAttract);
    }

    if (!isAttract) {
      this.distanceScoreAcc += dx;
      while (this.distanceScoreAcc >= 36) {
        this.distanceScoreAcc -= 36;
        this.score += 1;
      }

      if (this.combo > 0) {
        this.comboTimer -= dt;
        if (this.comboTimer <= 0) {
          this.combo = 0;
          this.comboTimer = 0;
        }
      }
    }
  }

  updatePlayer(dt, isAttract) {
    const p = this.player;
    const prevBottom = p.y + p.h;

    if (p.invulnTimer > 0) p.invulnTimer = Math.max(0, p.invulnTimer - dt);
    if (p.coyoteTimer > 0) p.coyoteTimer = Math.max(0, p.coyoteTimer - dt);
    if (p.jumpBuffer > 0) p.jumpBuffer = Math.max(0, p.jumpBuffer - dt);

    if (p.grounded) {
      p.coyoteTimer = 0.1;
      p.airBoosts = 1;
    }

    if (p.jumpBuffer > 0) {
      this.tryConsumeJump();
    }

    const gravity = p.vy < 0 && this.jumpHeld ? 1480 : 1960;
    p.vy = Math.min(980, p.vy + gravity * dt);
    p.y += p.vy * dt;

    let landedRoof = null;
    const footLeft = p.x + 8;
    const footRight = p.x + p.w - 8;

    if (p.vy >= 0) {
      for (const r of this.roofs) {
        if (footRight >= r.x && footLeft <= r.x + r.w) {
          if (prevBottom <= r.y + 18 && p.y + p.h >= r.y) {
            landedRoof = r;
            break;
          }
        }
      }
    }

    if (landedRoof) {
      if (!p.grounded && p.vy > 180) {
        p.squashX = 1.22;
        p.squashY = 0.8;
        this.spawnBurst(p.x + p.w * 0.5, landedRoof.y, 6, PALETTE.cyan, 85);
      }
      p.y = landedRoof.y - p.h;
      p.vy = 0;
      p.grounded = true;
      p.coyoteTimer = 0.1;
      p.airBoosts = 1;
    } else {
      p.grounded = false;
    }

    // Chasm fall check
    if (p.y > LOGICAL_HEIGHT + 70) {
      if (isAttract) {
        const safeRoof = this.roofs.find((r) => r.x + r.w > p.x + 60) || this.roofs[0];
        p.y = (safeRoof ? safeRoof.y : 460) - p.h - 40;
        p.vy = -120;
      } else {
        this.applyDamage(true);
      }
    }

    // Smooth animation kinematics
    p.runCycle += dt * (p.grounded ? 16 : 6);
    p.squashX = lerp(p.squashX, 1, clamp(dt * 14, 0, 1));
    p.squashY = lerp(p.squashY, 1, clamp(dt * 14, 0, 1));
    const targetTilt = p.grounded ? 0.11 : clamp(p.vy * 0.0005, -0.24, 0.28);
    p.tilt = lerp(p.tilt, targetTilt, clamp(dt * 12, 0, 1));

    // Dynamic scarf ribbon
    const anchorX = p.x + 12;
    const anchorY = p.y + 22;
    p.scarf[0].x = anchorX;
    p.scarf[0].y = anchorY;
    for (let i = 1; i < p.scarf.length; i++) {
      const prev = p.scarf[i - 1];
      const node = p.scarf[i];
      node.x -= this.worldSpeed * 0.32 * dt;
      node.y += Math.sin(this.elapsed * 14 + i * 0.9) * 38 * dt;
      const dx = node.x - prev.x;
      const dy = node.y - prev.y;
      const dist = Math.hypot(dx, dy) || 1;
      const segLen = 8.5;
      node.x = prev.x + (dx / dist) * segLen;
      node.y = prev.y + (dy / dist) * segLen;
    }

    // Motion trail
    p.trail.unshift({ x: p.x + 14, y: p.y + p.h * 0.65, life: 0.24 });
    for (const tr of p.trail) {
      tr.x -= this.worldSpeed * dt;
      tr.life -= dt;
    }
    p.trail = p.trail.filter((tr) => tr.life > 0);

    // Gentle camera tracking
    const targetCamY = clamp((p.y - 430) * 0.14, -26, 22);
    this.cameraY = lerp(this.cameraY, targetCamY, clamp(dt * 6, 0, 1));
  }

  checkInteractions() {
    const p = this.player;
    const px = p.x + p.w * 0.5;
    const py = p.y + p.h * 0.5;

    // Collect parcels (generous magnet feel)
    for (const pr of this.parcels) {
      if (pr.collected) continue;
      const dist = Math.hypot(px - pr.x, py - pr.y);
      if (dist < 42) {
        pr.collected = true;
        this.parcelsCollected++;
        if (pr.express) this.expressCollected++;
        this.combo++;
        this.bestCombo = Math.max(this.bestCombo, this.combo);
        this.comboTimer = this.comboMaxTime;
        const mult = this.getMultiplier();
        const pts = (pr.express ? 300 : 100) * mult;
        this.score += pts;

        this.sound.collect(this.combo, pr.express);
        const burstColor = pr.express ? PALETTE.magenta : PALETTE.amberBright;
        this.spawnBurst(pr.x, pr.y, pr.express ? 18 : 11, burstColor, pr.express ? 200 : 145);
        if (pr.express) this.spawnRing(pr.x, pr.y, PALETTE.amberBright);
        const label = pr.express ? `EXPRESS +${pts}` : (mult > 1 ? `+${pts} ×${mult}` : `+${pts}`);
        this.addPopup(pr.x, pr.y - 14, label, pr.express ? PALETTE.amberBright : PALETTE.cyan, pr.express ? 1.18 : 1);
      }
    }

    if (p.invulnTimer > 0) return;

    // Rooftop hazards
    const hitLeft = p.x + 7;
    const hitRight = p.x + p.w - 7;
    const hitTop = p.y + 8;
    const hitBottom = p.y + p.h - 4;

    for (const h of this.hazards) {
      if (h.hit) continue;
      const hLeft = h.x - h.w * 0.38;
      const hRight = h.x + h.w * 0.38;
      const hTop = h.y - h.h + 8;
      const hBottom = h.y;
      if (hitRight > hLeft && hitLeft < hRight && hitBottom > hTop && hitTop < hBottom) {
        h.hit = true;
        this.applyDamage(false);
        return;
      }
    }

    // Flying drones
    for (const d of this.drones) {
      if (d.hit) continue;
      const dist = Math.hypot(px - d.x, py - d.y);
      if (dist < d.r + 14) {
        d.hit = true;
        this.applyDamage(false);
        return;
      }
    }
  }

  applyDamage(fellInChasm) {
    this.lives = Math.max(0, this.lives - 1);
    this.combo = 0;
    this.comboTimer = 0;
    this.hitstop = 0.045;
    this.shake = 14;
    this.flashAlpha = 0.42;
    this.sound.hurt();
    this.spawnBurst(this.player.x + 18, this.player.y + 24, 18, PALETTE.danger, 220);

    if (this.lives <= 0) {
      this.finishRun(false);
      return;
    }

    this.player.invulnTimer = 1.45;
    if (fellInChasm) {
      // Glider rescue onto the best safe approaching rooftop
      const targetRoof =
        this.roofs.find((r) => r.x + r.w > this.player.x + 40 && r.x < this.player.x + 360) ||
        this.roofs.find((r) => r.x + r.w > this.player.x) ||
        this.roofs[0];
      if (targetRoof) {
        const safeX = clamp(this.player.x, targetRoof.x + 28, Math.max(targetRoof.x + 28, targetRoof.x + targetRoof.w - 60));
        this.player.y = targetRoof.y - this.player.h - 140;
        this.player.vy = -160;
        this.player.airBoosts = 1;
        this.addPopup(safeX, targetRoof.y - 110, 'GLIDER RESCUE!', PALETTE.cyan, 1.05);
      }
    } else {
      this.player.vy = Math.min(this.player.vy, -240);
      this.addPopup(this.player.x + 18, this.player.y - 16, 'SHIELD HIT!', PALETTE.danger, 1.05);
    }
  }

  finishRun(survived) {
    this.survivedEnd = survived;
    if (survived) {
      const heartBonus = this.lives * 200;
      this.score += heartBonus;
    }
    if (this.score > this.highScore) {
      this.highScore = this.score;
      this.isNewRecord = true;
      saveHighScore(this.highScore);
    }
    this.sound.complete(survived);
    this.resultsLockTimer = 0.45;
    this.jumpHeld = false;
    this.setState(STATES.RESULTS);
  }

  getMultiplier() {
    return Math.min(5, 1 + Math.floor(this.combo / 3));
  }

  getDeliveryRank() {
    if (this.survivedEnd && this.score >= 4200) return 'S';
    if (this.survivedEnd && this.score >= 2800) return 'A';
    if (this.score >= 1600) return 'B';
    return 'C';
  }

  updateEffects(dt) {
    this.shake = Math.max(0, this.shake - dt * 32);
    this.flashAlpha = Math.max(0, this.flashAlpha - dt * 1.8);

    for (const pt of this.particles) {
      pt.life -= dt;
      if (pt.kind === 'spark') {
        pt.x += pt.vx * dt;
        pt.y += pt.vy * dt;
        pt.vy += 290 * dt;
      } else if (pt.kind === 'ring') {
        const progress = 1 - pt.life / pt.maxLife;
        pt.r = lerp(8, pt.maxR, progress);
      }
    }
    this.particles = this.particles.filter((pt) => pt.life > 0);

    for (const pop of this.popups) {
      pop.life -= dt;
      pop.y += pop.vy * dt;
      pop.vy *= 0.94;
    }
    this.popups = this.popups.filter((pop) => pop.life > 0);
  }

  render() {
    const ctx = this.ctx;
    ctx.save();
    ctx.scale(this.canvas.width / LOGICAL_WIDTH, this.canvas.height / LOGICAL_HEIGHT);

    // Apply controlled screen shake and subtle vertical camera follow
    const sx = this.shake > 0.2 ? (Math.random() - 0.5) * this.shake : 0;
    const sy = this.shake > 0.2 ? (Math.random() - 0.5) * this.shake : 0;

    this.drawSkyAndMoon(ctx);

    ctx.save();
    ctx.translate(sx, sy - this.cameraY);
    this.drawSkylineLayer(ctx, this.farBuildings, false);
    this.drawMonorail(ctx);
    this.drawSkylineLayer(ctx, this.midBuildings, true);
    this.drawSkylineLayer(ctx, this.nearBuildings, false);

    this.drawRoofs(ctx);
    this.drawHazards(ctx);
    this.drawParcels(ctx);
    this.drawDrones(ctx);
    this.drawPlayer(ctx);
    this.drawParticles(ctx);
    this.drawPopups(ctx);
    ctx.restore();

    if (this.flashAlpha > 0.01) {
      ctx.fillStyle = `rgba(255, 59, 154, ${this.flashAlpha * 0.45})`;
      ctx.fillRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);
    }

    if (this.state === STATES.PLAYING && (this.getMultiplier() >= 3 || this.timeLeft <= 12)) {
      this.drawSpeedLines(ctx);
    }

    if (this.state === STATES.PLAYING || this.state === STATES.PAUSED) {
      this.drawHud(ctx);
    }
    if (this.state === STATES.TITLE) {
      this.drawTitleOverlay(ctx);
    } else if (this.state === STATES.PAUSED) {
      this.drawPauseOverlay(ctx);
    } else if (this.state === STATES.RESULTS) {
      this.drawResultsOverlay(ctx);
    }

    ctx.restore();
  }

  drawSkyAndMoon(ctx) {
    const progress = this.state === STATES.PLAYING ? clamp(this.elapsed / RUN_DURATION, 0, 1) : 0.15;
    const skyGrad = ctx.createLinearGradient(0, 0, 0, LOGICAL_HEIGHT);
    skyGrad.addColorStop(0, PALETTE.skyTop);
    skyGrad.addColorStop(0.54, PALETTE.skyMid);
    skyGrad.addColorStop(1, progress > 0.65 ? '#3a1d54' : PALETTE.skyHorizon);
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);

    // Subtle horizon last-light amber bloom as timer approaches zero
    if (progress > 0.45) {
      const duskAlpha = clamp((progress - 0.45) / 0.55, 0, 1) * 0.22;
      const horizonGlow = ctx.createLinearGradient(0, 440, 0, LOGICAL_HEIGHT);
      horizonGlow.addColorStop(0, 'rgba(255, 184, 48, 0)');
      horizonGlow.addColorStop(1, `rgba(255, 148, 72, ${duskAlpha})`);
      ctx.fillStyle = horizonGlow;
      ctx.fillRect(0, 440, LOGICAL_WIDTH, LOGICAL_HEIGHT - 440);
    }

    // Subtle twilight aurora band
    const auroraGrad = ctx.createLinearGradient(120, 120, 1140, 390);
    auroraGrad.addColorStop(0, 'rgba(41, 242, 255, 0)');
    auroraGrad.addColorStop(0.45, 'rgba(41, 242, 255, 0.08)');
    auroraGrad.addColorStop(0.7, 'rgba(255, 59, 154, 0.09)');
    auroraGrad.addColorStop(1, 'rgba(255, 184, 48, 0)');
    ctx.fillStyle = auroraGrad;
    ctx.beginPath();
    ctx.moveTo(0, 290);
    ctx.bezierCurveTo(320, 160, 740, 340, LOGICAL_WIDTH, 180);
    ctx.lineTo(LOGICAL_WIDTH, 390);
    ctx.bezierCurveTo(780, 440, 340, 290, 0, 410);
    ctx.closePath();
    ctx.fill();

    // Twinkling stars
    for (const s of this.stars) {
      const alpha = 0.35 + 0.65 * Math.abs(Math.sin(s.phase));
      ctx.globalAlpha = alpha;
      ctx.fillStyle = s.tint;
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // Shooting star wisp
    if (this.shootingStar.active) {
      const a = clamp(this.shootingStar.life / 0.55, 0, 1);
      ctx.save();
      ctx.strokeStyle = `rgba(225, 250, 255, ${a * 0.85})`;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(this.shootingStar.x, this.shootingStar.y);
      ctx.lineTo(this.shootingStar.x - this.shootingStar.vx * 0.09, this.shootingStar.y - this.shootingStar.vy * 0.09);
      ctx.stroke();
      ctx.restore();
    }

    // Atmospheric giant moon
    const moonX = 955;
    const moonY = 172;
    const moonR = 92;

    const halo = ctx.createRadialGradient(moonX, moonY, moonR * 0.5, moonX, moonY, moonR * 2.9);
    halo.addColorStop(0, 'rgba(255, 224, 138, 0.34)');
    halo.addColorStop(0.45, 'rgba(255, 164, 96, 0.14)');
    halo.addColorStop(1, 'rgba(255, 164, 96, 0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(moonX, moonY, moonR * 2.9, 0, Math.PI * 2);
    ctx.fill();

    const moonGrad = ctx.createRadialGradient(moonX - 24, moonY - 26, 12, moonX, moonY, moonR);
    moonGrad.addColorStop(0, '#fffdf0');
    moonGrad.addColorStop(0.68, PALETTE.moonRim);
    moonGrad.addColorStop(1, '#f3a154');
    ctx.fillStyle = moonGrad;
    ctx.beginPath();
    ctx.arc(moonX, moonY, moonR, 0, Math.PI * 2);
    ctx.fill();

    // Clean individual crater discs
    const craters = [
      { cx: moonX + 26, cy: moonY - 12, r: 18 },
      { cx: moonX - 24, cy: moonY + 28, r: 12 },
      { cx: moonX + 10, cy: moonY + 42, r: 8 }
    ];
    ctx.fillStyle = 'rgba(182, 114, 62, 0.16)';
    for (const cr of craters) {
      ctx.beginPath();
      ctx.arc(cr.cx, cr.cy, cr.r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Drifting clouds
    for (const c of this.clouds) {
      ctx.fillStyle = `rgba(195, 178, 255, ${c.alpha})`;
      ctx.beginPath();
      ctx.roundRect(c.x, c.y, c.w, c.h, c.h * 0.5);
      ctx.fill();
    }
  }

  drawSkylineLayer(ctx, layer, detailed) {
    for (const b of layer) {
      const topY = LOGICAL_HEIGHT - b.h;
      ctx.fillStyle = b.color;
      ctx.fillRect(b.x, topY, b.w, b.h + 120);

      if (b.spire > 0) {
        const sx = b.x + b.w * 0.5;
        ctx.fillRect(sx - 2, topY - b.spire, 4, b.spire);
        const blink = 0.35 + 0.65 * Math.max(0, Math.sin(b.beaconPhase));
        ctx.fillStyle = `rgba(255, 59, 154, ${blink})`;
        ctx.beginPath();
        ctx.arc(sx, topY - b.spire, 3.2, 0, Math.PI * 2);
        ctx.fill();
      }

      if (detailed) {
        for (const win of b.windows) {
          ctx.fillStyle = win.color;
          ctx.fillRect(b.x + win.rx, topY + win.ry, 9, 12);
        }
        if (b.hasSign) {
          ctx.fillStyle = b.neonColor;
          ctx.globalAlpha = 0.72;
          ctx.fillRect(b.x + 12, topY + 6, b.w - 24, 4);
          ctx.globalAlpha = 1;
        }
      }
    }
  }

  drawMonorail(ctx) {
    const y = this.monorail.y;
    ctx.fillStyle = 'rgba(15, 22, 54, 0.85)';
    ctx.fillRect(0, y, LOGICAL_WIDTH, 8);
    ctx.fillStyle = 'rgba(41, 242, 255, 0.2)';
    ctx.fillRect(0, y + 1, LOGICAL_WIDTH, 2);

    if (this.monorail.timer <= 0) {
      const mx = this.monorail.x;
      ctx.fillStyle = '#1b2858';
      ctx.beginPath();
      ctx.roundRect(mx, y - 14, 150, 14, 5);
      ctx.fill();
      ctx.fillStyle = PALETTE.cyan;
      for (let i = 0; i < 5; i++) {
        ctx.fillRect(mx + 14 + i * 26, y - 10, 16, 5);
      }
    }
  }

  drawRoofs(ctx) {
    for (const r of this.roofs) {
      const bodyGrad = ctx.createLinearGradient(0, r.y, 0, LOGICAL_HEIGHT + 40);
      bodyGrad.addColorStop(0, PALETTE.roofTop);
      bodyGrad.addColorStop(0.18, PALETTE.roofDark);
      bodyGrad.addColorStop(1, '#040611');
      ctx.fillStyle = bodyGrad;
      ctx.fillRect(r.x, r.y, r.w, r.h);

      // Architectural ledge overhang
      ctx.fillStyle = '#243162';
      ctx.fillRect(r.x - 4, r.y, r.w + 8, 10);

      // Glowing neon top trim
      ctx.save();
      ctx.shadowColor = r.accent;
      ctx.shadowBlur = 14;
      ctx.fillStyle = r.accent;
      ctx.fillRect(r.x - 4, r.y, r.w + 8, 3.5);
      ctx.restore();

      // Rooftop props
      if (r.ventX !== null) {
        const vx = r.x + r.ventX;
        ctx.fillStyle = '#162044';
        ctx.fillRect(vx, r.y - 20, 44, 20);
        ctx.strokeStyle = 'rgba(41, 242, 255, 0.32)';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(vx, r.y - 20, 44, 20);
        for (let i = 0; i < 3; i++) {
          ctx.fillStyle = '#0a1026';
          ctx.fillRect(vx + 6 + i * 12, r.y - 14, 7, 9);
        }
      }

      if (r.dishX !== null) {
        const dx = r.x + r.dishX;
        ctx.strokeStyle = '#6c85bf';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(dx, r.y);
        ctx.lineTo(dx + 8, r.y - 24);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(dx + 12, r.y - 26, 12, Math.PI * 0.75, Math.PI * 1.65);
        ctx.stroke();
      }

      if (r.signText) {
        ctx.save();
        ctx.fillStyle = 'rgba(8, 12, 30, 0.85)';
        ctx.strokeStyle = r.accent;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.roundRect(r.x + 22, r.y + 24, 126, 26, 5);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = r.accent;
        ctx.font = '700 12px ui-monospace, Menlo, monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(r.signText, r.x + 85, r.y + 37);
        ctx.restore();
      }

      // Building facade window glow strips
      const cols = Math.floor((r.w - 48) / 38);
      for (let c = 0; c < cols; c++) {
        for (let row = 0; row < 3; row++) {
          if ((c + row) % 3 !== 0) {
            ctx.fillStyle = (c + row) % 2 === 0 ? 'rgba(41, 242, 255, 0.16)' : 'rgba(255, 184, 48, 0.14)';
            ctx.fillRect(r.x + 26 + c * 38, r.y + 68 + row * 34, 18, 18);
          }
        }
      }
    }
  }

  drawHazards(ctx) {
    for (const h of this.hazards) {
      ctx.save();
      const baseX = h.x;
      const baseY = h.y;

      // Warning base plate
      ctx.fillStyle = '#251435';
      ctx.fillRect(baseX - 16, baseY - 10, 32, 10);

      // Pylon spire
      ctx.fillStyle = '#18102a';
      ctx.strokeStyle = PALETTE.danger;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(baseX - 11, baseY - 10);
      ctx.lineTo(baseX - 5, baseY - h.h);
      ctx.lineTo(baseX + 5, baseY - h.h);
      ctx.lineTo(baseX + 11, baseY - 10);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Pulsing plasma emitter orb
      const pulse = 0.7 + 0.3 * Math.sin(h.phase);
      ctx.shadowColor = PALETTE.danger;
      ctx.shadowBlur = 16;
      ctx.fillStyle = `rgba(255, 68, 119, ${pulse})`;
      ctx.beginPath();
      ctx.arc(baseX, baseY - h.h - 4, 8, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#fff0f5';
      ctx.beginPath();
      ctx.arc(baseX, baseY - h.h - 4, 3.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  drawParcels(ctx) {
    for (const pr of this.parcels) {
      ctx.save();
      ctx.translate(pr.x, pr.y);

      const glowColor = pr.express ? PALETTE.magenta : PALETTE.amber;
      const coreColor = pr.express ? '#fff0a8' : PALETTE.amberBright;

      // Aura halo
      const halo = ctx.createRadialGradient(0, 0, 4, 0, 0, pr.express ? 36 : 28);
      halo.addColorStop(0, pr.express ? 'rgba(255, 59, 154, 0.5)' : 'rgba(255, 184, 48, 0.44)');
      halo.addColorStop(1, 'rgba(255, 184, 48, 0)');
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(0, 0, pr.express ? 36 : 28, 0, Math.PI * 2);
      ctx.fill();

      // Fluttering cyan holo-wings
      const flap = Math.sin(pr.phase * 2.2) * 5;
      ctx.fillStyle = 'rgba(41, 242, 255, 0.85)';
      ctx.beginPath();
      ctx.moveTo(-12, -2);
      ctx.quadraticCurveTo(-26, -12 + flap, -23, 4 + flap * 0.5);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(12, -2);
      ctx.quadraticCurveTo(26, -12 + flap, 23, 4 + flap * 0.5);
      ctx.closePath();
      ctx.fill();

      // Parcel envelope body
      ctx.rotate(Math.sin(pr.phase) * 0.08);
      ctx.fillStyle = glowColor;
      ctx.strokeStyle = '#fff8dc';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(-14, -10, 28, 20, 4);
      ctx.fill();
      ctx.stroke();

      // Envelope flap lines + seal star
      ctx.strokeStyle = '#291506';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(-12, -8);
      ctx.lineTo(0, 2);
      ctx.lineTo(12, -8);
      ctx.stroke();

      ctx.fillStyle = coreColor;
      ctx.beginPath();
      ctx.arc(0, 2, 3.5, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();
    }
  }

  drawDrones(ctx) {
    for (const d of this.drones) {
      ctx.save();
      ctx.translate(d.x, d.y);

      // Scanner beam cone
      const beamGrad = ctx.createLinearGradient(0, 8, 0, 86);
      beamGrad.addColorStop(0, 'rgba(255, 59, 154, 0.28)');
      beamGrad.addColorStop(1, 'rgba(255, 59, 154, 0)');
      ctx.fillStyle = beamGrad;
      ctx.beginPath();
      ctx.moveTo(-8, 10);
      ctx.lineTo(-28, 86);
      ctx.lineTo(28, 86);
      ctx.lineTo(8, 10);
      ctx.closePath();
      ctx.fill();

      // Spinning twin rotor blurs
      const rotorW = 14 + Math.sin(this.elapsed * 45 + d.phase) * 6;
      ctx.fillStyle = 'rgba(41, 242, 255, 0.72)';
      ctx.fillRect(-20 - rotorW * 0.5, -18, rotorW, 3);
      ctx.fillRect(20 - rotorW * 0.5, -18, rotorW, 3);

      // Hexagonal chassis
      ctx.fillStyle = '#191334';
      ctx.strokeStyle = PALETTE.magenta;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(-22, 0);
      ctx.lineTo(-13, -13);
      ctx.lineTo(13, -13);
      ctx.lineTo(22, 0);
      ctx.lineTo(13, 13);
      ctx.lineTo(-13, 13);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Glowing cyclops eye
      ctx.shadowColor = PALETTE.danger;
      ctx.shadowBlur = 12;
      ctx.fillStyle = PALETTE.danger;
      ctx.beginPath();
      ctx.arc(-4, 0, 6.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(-5.5, -1.5, 2.2, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();
    }
  }

  drawPlayer(ctx) {
    const p = this.player;

    // Motion trail ribbon
    if (p.trail.length > 1) {
      ctx.save();
      for (let i = 0; i < p.trail.length - 1; i++) {
        const a = p.trail[i];
        const b = p.trail[i + 1];
        const alpha = clamp(a.life / 0.24, 0, 1) * 0.35;
        ctx.strokeStyle = `rgba(41, 242, 255, ${alpha})`;
        ctx.lineWidth = 6 * (a.life / 0.24);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Invulnerability flicker
    if (p.invulnTimer > 0 && Math.floor(p.invulnTimer * 18) % 2 === 1) {
      ctx.save();
      ctx.globalAlpha = 0.42;
      this.drawCourierBody(ctx, p);
      ctx.restore();
    } else {
      this.drawCourierBody(ctx, p);
    }
  }

  drawCourierBody(ctx, p) {
    // Dynamic flowing scarf behind courier
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.shadowColor = PALETTE.magenta;
    ctx.shadowBlur = 10;
    ctx.strokeStyle = PALETTE.magenta;
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(p.scarf[0].x, p.scarf[0].y);
    for (let i = 1; i < p.scarf.length; i++) {
      ctx.lineTo(p.scarf[i].x, p.scarf[i].y);
    }
    ctx.stroke();

    ctx.strokeStyle = PALETTE.amberBright;
    ctx.lineWidth = 2.5;
    ctx.stroke();
    ctx.restore();

    ctx.save();
    const cx = p.x + p.w * 0.5;
    const bottomY = p.y + p.h;
    ctx.translate(cx, bottomY);
    ctx.rotate(p.tilt);
    ctx.scale(p.squashX, p.squashY);

    // Articulated running / jumping legs
    const stride = p.grounded ? Math.sin(p.runCycle) : 0.65;
    const legA = stride * 10;
    const legB = -stride * 10;

    ctx.lineCap = 'round';
    ctx.strokeStyle = '#18244d';
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(-4, -18);
    ctx.lineTo(-4 + legB * 0.7, -4);
    ctx.stroke();

    ctx.strokeStyle = '#253978';
    ctx.beginPath();
    ctx.moveTo(4, -18);
    ctx.lineTo(4 + legA * 0.7, -4);
    ctx.stroke();

    // Glowing cyan courier boots + midair boost flare
    ctx.fillStyle = PALETTE.cyan;
    ctx.fillRect(-8 + legB * 0.7, -6, 10, 5);
    ctx.fillRect(0 + legA * 0.7, -6, 10, 5);
    if (!p.grounded && p.vy < -120 && p.airBoosts === 0) {
      ctx.fillStyle = 'rgba(255, 228, 122, 0.88)';
      ctx.beginPath();
      ctx.moveTo(-8, -1);
      ctx.lineTo(-2, 16 + Math.random() * 8);
      ctx.lineTo(5, -1);
      ctx.closePath();
      ctx.fill();
    }

    // Mail satchel on back
    ctx.fillStyle = PALETTE.amber;
    ctx.strokeStyle = '#2a1604';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(-17, -34, 15, 16, 4);
    ctx.fill();
    ctx.stroke();

    // Jacket / Torso
    ctx.fillStyle = '#1b2b5e';
    ctx.strokeStyle = PALETTE.cyan;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.roundRect(-9, -37, 20, 21, 6);
    ctx.fill();
    ctx.stroke();

    // Oversized readable helmet
    ctx.fillStyle = '#e8f4ff';
    ctx.beginPath();
    ctx.arc(2, -45, 13.5, 0, Math.PI * 2);
    ctx.fill();

    // Antenna nub on helmet
    ctx.strokeStyle = PALETTE.cyan;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(-4, -56);
    ctx.lineTo(-9, -64);
    ctx.stroke();
    ctx.fillStyle = PALETTE.amberBright;
    ctx.beginPath();
    ctx.arc(-9, -64, 3, 0, Math.PI * 2);
    ctx.fill();

    // Glowing cyan visor
    ctx.save();
    ctx.shadowColor = PALETTE.cyan;
    ctx.shadowBlur = 10;
    ctx.fillStyle = '#09152f';
    ctx.beginPath();
    ctx.roundRect(-1, -51, 15, 11, 5);
    ctx.fill();
    ctx.fillStyle = PALETTE.cyan;
    ctx.fillRect(3, -48, 9, 4);
    ctx.restore();

    ctx.restore();
  }

  drawParticles(ctx) {
    for (const pt of this.particles) {
      const alpha = clamp(pt.life / pt.maxLife, 0, 1);
      ctx.save();
      ctx.globalAlpha = alpha;
      if (pt.kind === 'spark') {
        ctx.fillStyle = pt.color;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, pt.r, 0, Math.PI * 2);
        ctx.fill();
      } else if (pt.kind === 'ring') {
        ctx.strokeStyle = pt.color;
        ctx.lineWidth = 3 * alpha;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, pt.r, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  drawPopups(ctx) {
    for (const pop of this.popups) {
      const alpha = clamp(pop.life / pop.maxLife, 0, 1);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.font = `800 ${Math.round(18 * pop.scale)}px ui-monospace, Menlo, monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.strokeStyle = 'rgba(5, 8, 24, 0.9)';
      ctx.lineWidth = 4;
      ctx.strokeText(pop.text, pop.x, pop.y);
      ctx.fillStyle = pop.color;
      ctx.fillText(pop.text, pop.x, pop.y);
      ctx.restore();
    }
  }

  drawSpeedLines(ctx) {
    const intensity = this.timeLeft <= 12 ? 0.24 : 0.14;
    ctx.save();
    ctx.strokeStyle = `rgba(41, 242, 255, ${intensity})`;
    ctx.lineWidth = 2;
    for (let i = 0; i < 8; i++) {
      const y = 95 + ((i * 83) % 540);
      const phase = (this.elapsed * 950 + i * 211) % (LOGICAL_WIDTH + 300);
      const xStart = LOGICAL_WIDTH - phase;
      const len = 70 + (i % 3) * 45;
      ctx.beginPath();
      ctx.moveTo(xStart, y);
      ctx.lineTo(xStart + len, y);
      ctx.stroke();
    }
    ctx.restore();
  }

  drawHud(ctx) {
    // Top-left: Hearts & Courier indicator
    ctx.save();
    ctx.fillStyle = 'rgba(7, 11, 28, 0.72)';
    ctx.strokeStyle = 'rgba(41, 242, 255, 0.28)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(22, 16, 224, 52, 12);
    ctx.fill();
    ctx.stroke();

    for (let i = 0; i < MAX_LIVES; i++) {
      const hx = 50 + i * 40;
      const hy = 42;
      const active = i < this.lives;
      this.drawHeartIcon(ctx, hx, hy, 13, active);
    }

    // Air-boost charge dot
    ctx.fillStyle = this.player.airBoosts > 0 ? PALETTE.cyan : 'rgba(156, 176, 217, 0.28)';
    ctx.beginPath();
    ctx.arc(178, 42, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = PALETTE.mutedText;
    ctx.font = '700 11px ui-monospace, Menlo, monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText('JET', 191, 42);
    ctx.restore();

    // Top-center: Countdown Timer
    ctx.save();
    const urgent = this.timeLeft <= 10;
    const tBoxW = 200;
    const tBoxX = LOGICAL_WIDTH * 0.5 - tBoxW * 0.5;
    ctx.fillStyle = 'rgba(7, 11, 28, 0.78)';
    ctx.strokeStyle = urgent ? PALETTE.magenta : 'rgba(41, 242, 255, 0.35)';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.roundRect(tBoxX, 14, tBoxW, 56, 12);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = urgent ? PALETTE.magenta : PALETTE.text;
    ctx.font = '800 28px ui-monospace, Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`${this.timeLeft.toFixed(1)}s`, LOGICAL_WIDTH * 0.5, 37);

    // Timer progress bar
    const ratio = clamp(this.timeLeft / RUN_DURATION, 0, 1);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
    ctx.fillRect(tBoxX + 18, 57, tBoxW - 36, 5);
    ctx.fillStyle = urgent ? PALETTE.magenta : PALETTE.cyan;
    ctx.fillRect(tBoxX + 18, 57, (tBoxW - 36) * ratio, 5);
    ctx.restore();

    // Top-right (placed clearly to the left of the HTML Pause/SFX buttons)
    ctx.save();
    ctx.fillStyle = 'rgba(7, 11, 28, 0.74)';
    ctx.strokeStyle = 'rgba(255, 184, 48, 0.35)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(790, 14, 280, 56, 12);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = PALETTE.mutedText;
    ctx.font = '700 11px ui-monospace, Menlo, monospace';
    ctx.textAlign = 'left';
    ctx.fillText('SCORE', 808, 30);
    ctx.fillStyle = PALETTE.amberBright;
    ctx.font = '800 24px ui-monospace, Menlo, monospace';
    ctx.fillText(String(this.score).padStart(5, '0'), 808, 52);

    const mult = this.getMultiplier();
    ctx.textAlign = 'right';
    ctx.fillStyle = mult > 1 ? PALETTE.cyan : PALETTE.mutedText;
    ctx.font = '800 22px ui-monospace, Menlo, monospace';
    ctx.fillText(`×${mult}`, 1052, 38);

    // Combo decay mini-bar
    const comboPct = this.combo > 0 ? clamp(this.comboTimer / this.comboMaxTime, 0, 1) : 0;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.1)';
    ctx.fillRect(962, 54, 90, 4);
    ctx.fillStyle = PALETTE.cyan;
    ctx.fillRect(962, 54, 90 * comboPct, 4);
    ctx.restore();

    // Opening in-run tutorial cue
    if (this.state === STATES.PLAYING && this.tutorialTimer > 0) {
      const alpha = clamp(this.tutorialTimer / 0.8, 0, 1);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = 'rgba(7, 11, 28, 0.84)';
      ctx.strokeStyle = PALETTE.cyan;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(LOGICAL_WIDTH * 0.5 - 290, LOGICAL_HEIGHT - 68, 580, 42, 21);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = PALETTE.text;
      ctx.font = '700 14px ui-monospace, Menlo, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('SPACE / CLICK / TAP TO JUMP  ·  TAP MIDAIR FOR STAR-BOOST', LOGICAL_WIDTH * 0.5, LOGICAL_HEIGHT - 47);
      ctx.restore();
    }
  }

  drawHeartIcon(ctx, x, y, size, filled) {
    ctx.save();
    ctx.translate(x, y);
    ctx.beginPath();
    ctx.moveTo(0, size * 0.72);
    ctx.bezierCurveTo(-size * 1.15, size * 0.05, -size * 1.05, -size * 0.9, 0, -size * 0.35);
    ctx.bezierCurveTo(size * 1.05, -size * 0.9, size * 1.15, size * 0.05, 0, size * 0.72);
    ctx.closePath();
    if (filled) {
      ctx.shadowColor = PALETTE.magenta;
      ctx.shadowBlur = 10;
      ctx.fillStyle = PALETTE.magenta;
      ctx.fill();
    } else {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.1)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
    ctx.restore();
  }

  drawTitleOverlay(ctx) {
    ctx.save();
    const shade = ctx.createLinearGradient(0, 0, 0, LOGICAL_HEIGHT);
    shade.addColorStop(0, 'rgba(5, 8, 24, 0.62)');
    shade.addColorStop(0.55, 'rgba(10, 12, 34, 0.45)');
    shade.addColorStop(1, 'rgba(5, 8, 24, 0.78)');
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);

    // Center hero panel
    const cardW = 680;
    const cardH = 382;
    const cardX = LOGICAL_WIDTH * 0.5 - cardW * 0.5;
    const cardY = 148;

    ctx.fillStyle = 'rgba(8, 12, 32, 0.82)';
    ctx.strokeStyle = 'rgba(41, 242, 255, 0.48)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(cardX, cardY, cardW, cardH, 20);
    ctx.fill();
    ctx.stroke();

    // Kicker badge
    ctx.fillStyle = 'rgba(255, 184, 48, 0.16)';
    ctx.strokeStyle = PALETTE.amber;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.roundRect(LOGICAL_WIDTH * 0.5 - 148, cardY + 28, 296, 28, 14);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = PALETTE.amberBright;
    ctx.font = '700 12px ui-monospace, Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('45s NIGHT SKYLINE PARCEL RUN', LOGICAL_WIDTH * 0.5, cardY + 42);

    // Title
    ctx.save();
    ctx.shadowColor = PALETTE.cyan;
    ctx.shadowBlur = 22;
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 54px ui-sans-serif, system-ui, sans-serif';
    ctx.fillText('STARPOST: LAST LIGHT', LOGICAL_WIDTH * 0.5, cardY + 106);
    ctx.restore();

    ctx.fillStyle = PALETTE.mutedText;
    ctx.font = '500 17px ui-sans-serif, system-ui, sans-serif';
    ctx.fillText('Leap across neon rooftops, snatch winged mail & dodge patrol drones.', LOGICAL_WIDTH * 0.5, cardY + 150);

    // Short visual control tutorial pills
    const pills = [
      { label: 'JUMP / BOOST', value: 'SPACE · W · UP · CLICK' },
      { label: 'GOAL', value: 'CHAIN PARCELS FOR ×5' },
      { label: 'PAUSE', value: 'P / ESC' }
    ];
    pills.forEach((pill, i) => {
      const pw = 196;
      const px = cardX + 34 + i * (pw + 12);
      const py = cardY + 186;
      ctx.fillStyle = 'rgba(20, 29, 68, 0.85)';
      ctx.strokeStyle = 'rgba(41, 242, 255, 0.25)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(px, py, pw, 62, 10);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = PALETTE.cyan;
      ctx.font = '700 11px ui-monospace, Menlo, monospace';
      ctx.fillText(pill.label, px + pw * 0.5, py + 21);
      ctx.fillStyle = PALETTE.text;
      ctx.font = '700 12px ui-monospace, Menlo, monospace';
      ctx.fillText(pill.value, px + pw * 0.5, py + 43);
    });

    // High score badge if > 0
    if (this.highScore > 0) {
      ctx.fillStyle = PALETTE.amberBright;
      ctx.font = '700 14px ui-monospace, Menlo, monospace';
      ctx.fillText(`BEST DELIVERY SCORE: ${this.highScore}`, LOGICAL_WIDTH * 0.5, cardY + 276);
    }

    // Pulsing CTA button
    const pulse = 1 + Math.sin(this.elapsed * 4.5) * 0.025;
    ctx.save();
    ctx.translate(LOGICAL_WIDTH * 0.5, cardY + 328);
    ctx.scale(pulse, pulse);
    ctx.shadowColor = PALETTE.cyan;
    ctx.shadowBlur = 18;
    ctx.fillStyle = PALETTE.cyan;
    ctx.beginPath();
    ctx.roundRect(-170, -24, 340, 48, 12);
    ctx.fill();
    ctx.fillStyle = '#05091a';
    ctx.font = '900 18px ui-monospace, Menlo, monospace';
    ctx.fillText('PRESS SPACE OR CLICK TO RUN', 0, 1);
    ctx.restore();

    ctx.restore();
  }

  drawPauseOverlay(ctx) {
    ctx.save();
    ctx.fillStyle = 'rgba(4, 7, 20, 0.72)';
    ctx.fillRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);

    const bw = 420;
    const bh = 250;
    const bx = LOGICAL_WIDTH * 0.5 - bw * 0.5;
    const by = LOGICAL_HEIGHT * 0.5 - bh * 0.5;

    ctx.fillStyle = 'rgba(10, 15, 38, 0.94)';
    ctx.strokeStyle = PALETTE.cyan;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(bx, by, bw, bh, 18);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.font = '900 32px ui-sans-serif, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('RUN PAUSED', LOGICAL_WIDTH * 0.5, by + 56);

    const resumeRect = { x: bx + 55, y: by + 104, w: bw - 110, h: 48 };
    const restartRect = { x: bx + 55, y: by + 168, w: bw - 110, h: 46 };
    this.uiRects.pauseResume = resumeRect;
    this.uiRects.pauseRestart = restartRect;

    ctx.fillStyle = PALETTE.cyan;
    ctx.beginPath();
    ctx.roundRect(resumeRect.x, resumeRect.y, resumeRect.w, resumeRect.h, 10);
    ctx.fill();
    ctx.fillStyle = '#060a18';
    ctx.font = '800 16px ui-monospace, Menlo, monospace';
    ctx.fillText('RESUME (P / ESC / SPACE)', LOGICAL_WIDTH * 0.5, resumeRect.y + 24);

    ctx.fillStyle = 'rgba(255, 184, 48, 0.16)';
    ctx.strokeStyle = PALETTE.amber;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(restartRect.x, restartRect.y, restartRect.w, restartRect.h, 10);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = PALETTE.amberBright;
    ctx.fillText('RESTART RUN (R)', LOGICAL_WIDTH * 0.5, restartRect.y + 23);

    ctx.restore();
  }

  drawResultsOverlay(ctx) {
    ctx.save();
    ctx.fillStyle = 'rgba(4, 7, 20, 0.78)';
    ctx.fillRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);

    const cw = 620;
    const ch = 430;
    const cx = LOGICAL_WIDTH * 0.5 - cw * 0.5;
    const cy = LOGICAL_HEIGHT * 0.5 - ch * 0.5;

    ctx.fillStyle = 'rgba(9, 13, 35, 0.94)';
    ctx.strokeStyle = this.survivedEnd ? PALETTE.amber : PALETTE.magenta;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.roundRect(cx, cy, cw, ch, 22);
    ctx.fill();
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    ctx.fillStyle = this.survivedEnd ? PALETTE.amberBright : PALETTE.magenta;
    ctx.font = '800 14px ui-monospace, Menlo, monospace';
    ctx.fillText(this.survivedEnd ? 'DELIVERY WINDOW COMPLETE' : 'SIGNAL LOST — OUT OF SHIELDS', LOGICAL_WIDTH * 0.5, cy + 44);

    ctx.fillStyle = '#ffffff';
    ctx.font = '900 42px ui-sans-serif, system-ui, sans-serif';
    ctx.fillText(this.survivedEnd ? 'LAST LIGHT DELIVERED!' : 'COURIER DOWN', LOGICAL_WIDTH * 0.5, cy + 88);

    // Big Score + Rank
    ctx.fillStyle = PALETTE.amberBright;
    ctx.font = '900 54px ui-monospace, Menlo, monospace';
    ctx.fillText(String(this.score), LOGICAL_WIDTH * 0.5 - 48, cy + 162);

    ctx.fillStyle = PALETTE.cyan;
    ctx.strokeStyle = PALETTE.cyan;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(LOGICAL_WIDTH * 0.5 + 102, cy + 130, 66, 64, 12);
    ctx.stroke();
    ctx.font = '900 34px ui-monospace, Menlo, monospace';
    ctx.fillText(this.getDeliveryRank(), LOGICAL_WIDTH * 0.5 + 135, cy + 163);

    if (this.isNewRecord) {
      ctx.fillStyle = PALETTE.magenta;
      ctx.font = '800 14px ui-monospace, Menlo, monospace';
      ctx.fillText('★ NEW HIGH SCORE RECORD! ★', LOGICAL_WIDTH * 0.5, cy + 214);
    } else {
      ctx.fillStyle = PALETTE.mutedText;
      ctx.font = '700 14px ui-monospace, Menlo, monospace';
      ctx.fillText(`HIGH SCORE: ${this.highScore}`, LOGICAL_WIDTH * 0.5, cy + 214);
    }

    const stats = [
      { label: 'PARCELS', value: String(this.parcelsCollected) },
      { label: 'BEST COMBO', value: `×${Math.min(5, 1 + Math.floor(this.bestCombo / 3))} (${this.bestCombo})` },
      { label: 'SURVIVAL BONUS', value: this.survivedEnd ? `+${this.lives * 200}` : '0' }
    ];
    stats.forEach((st, i) => {
      const sw = 172;
      const sx = cx + 38 + i * (sw + 14);
      const sy = cy + 244;
      ctx.fillStyle = 'rgba(20, 28, 66, 0.85)';
      ctx.strokeStyle = 'rgba(41, 242, 255, 0.25)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(sx, sy, sw, 72, 10);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = PALETTE.mutedText;
      ctx.font = '700 11px ui-monospace, Menlo, monospace';
      ctx.fillText(st.label, sx + sw * 0.5, sy + 24);
      ctx.fillStyle = PALETTE.text;
      ctx.font = '800 19px ui-monospace, Menlo, monospace';
      ctx.fillText(st.value, sx + sw * 0.5, sy + 49);
    });

    const restartBtn = { x: LOGICAL_WIDTH * 0.5 - 165, y: cy + 344, w: 330, h: 52 };
    this.uiRects.resultsRestart = restartBtn;

    ctx.fillStyle = PALETTE.cyan;
    ctx.beginPath();
    ctx.roundRect(restartBtn.x, restartBtn.y, restartBtn.w, restartBtn.h, 12);
    ctx.fill();
    ctx.fillStyle = '#05091a';
    ctx.font = '900 18px ui-monospace, Menlo, monospace';
    ctx.fillText('PLAY AGAIN (SPACE / R)', LOGICAL_WIDTH * 0.5, restartBtn.y + 26);

    ctx.restore();
  }
}

const canvas = document.getElementById('game-canvas');
const btnPause = document.getElementById('btn-pause');
const btnSound = document.getElementById('btn-sound');
const soundIcon = document.getElementById('sound-icon');

if (canvas && btnPause && btnSound && soundIcon) {
  window.__starpostGame = new StarpostGame(canvas, btnPause, btnSound, soundIcon);
}

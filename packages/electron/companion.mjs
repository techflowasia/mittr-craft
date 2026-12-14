// Floating manga desktop companion ("Mittr") controller.
//
// Displays a transparent always-on-top character widget when the main desktop
// window is minimized or hidden to the tray. Driven by the same live snapshot
// pushed over `desktop_tray_update` plus native `desktop_notify` events.

import fs from 'node:fs';
import path from 'node:path';
import { app, BrowserWindow, ipcMain, nativeImage, screen } from 'electron';
import {
  COMPANION_MOODS,
  COMPANION_CELEBRATE_TTL_MS,
  COMPANION_NOTIFICATION_TTL_MS as NOTIFICATION_TTL_MS,
  COMPANION_SLEEPY_AFTER_MS as SLEEPY_AFTER_MS,
  deriveCompanionState,
  isCompanionAppWindow,
  parseCompanionAction,
  parseCompanionNotification,
  parseCompanionSnapshot,
  clampCompanionScale,
  resolveCompanionBounds,
  companionGesture,
} from './companion-state.mjs';

const SPRITE_TYPES = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' };
const findSprite = (assetsDir, slot) => Object.keys(SPRITE_TYPES).map((extension) => path.join(assetsDir, `${slot}.${extension}`)).find((file) => fs.existsSync(file));
const loadSpriteDataUrls = (assetsDir, validate = false) => {
  const load = (file) => {
    if (validate) {
      const image = nativeImage.createFromPath(file);
      const size = image.getSize();
      if (image.isEmpty() || !size.width || !size.height || size.width > 1024 || size.height > 1024) throw new Error('Invalid companion picture');
    }
    return `data:${SPRITE_TYPES[path.extname(file).slice(1)]};base64,${fs.readFileSync(file).toString('base64')}`;
  };
  const sprites = {};
  for (const mood of COMPANION_MOODS) {
    const frame1Path = findSprite(assetsDir, mood);
    if (!frame1Path) return null;
    const frame1 = load(frame1Path);
    const frame2Path = findSprite(assetsDir, `${mood}-2`);
    const frame2 = frame2Path
      ? load(frame2Path)
      : frame1;
    sprites[mood] = [frame1, frame2];
  }
  return sprites;
};

const buildCompanionHtml = (scale = 1) => {
  return `<!doctype html>
<html lang="th">
<head>
<meta charset="utf-8" />
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline';" />
<title>Mittr Companion</title>
<style>
  :root {
    --bubble-bg: rgba(255, 255, 255, 0.96);
    --bubble-border: #1e293b;
    --bubble-shadow: rgba(15, 23, 42, 0.22);
    --text-primary: #0f172a;
    --text-secondary: #475569;
    --badge-bg: #e2e8f0;
    --badge-text: #1e293b;
    --btn-allow-bg: #0d9488;
    --btn-allow-text: #ffffff;
    --btn-deny-bg: #f1f5f9;
    --btn-deny-text: #334155;
  }

  @media (prefers-color-scheme: dark) {
    :root {
      --bubble-bg: rgba(24, 28, 36, 0.95);
      --bubble-border: #94a3b8;
      --bubble-shadow: rgba(0, 0, 0, 0.5);
      --text-primary: #f8fafc;
      --text-secondary: #cbd5e1;
      --badge-bg: #334155;
      --badge-text: #f1f5f9;
      --btn-allow-bg: #14b8a6;
      --btn-allow-text: #042f2e;
      --btn-deny-bg: #334155;
      --btn-deny-text: #e2e8f0;
    }
  }

  * { box-sizing: border-box; user-select: none; -webkit-user-select: none; }

  html, body {
    margin: 0;
    padding: 0;
    width: 100%;
    height: 100%;
    overflow: hidden;
    background: transparent;
    font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Noto Sans Thai", "Segoe UI", sans-serif;
  }

  .stage {
    width: 100%;
    height: 100%;
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    justify-content: flex-end;
    padding: 8px 14px 8px;
    gap: 8px;
  }

  .bubble-wrap {
    position: relative;
    width: 100%;
    display: flex;
    justify-content: flex-end;
  }

  .bubble {
    -webkit-app-region: no-drag;
    position: relative;
    max-width: 280px;
    min-width: 184px;
    background: var(--bubble-bg);
    color: var(--text-primary);
    border: 2px solid var(--bubble-border);
    border-radius: 15px;
    padding: 9px 12px;
    box-shadow: 0 8px 22px var(--bubble-shadow);
    cursor: pointer;
    transform-origin: bottom right;
    transition: transform 180ms cubic-bezier(0.22, 1, 0.36, 1), border-color 220ms ease, box-shadow 220ms ease;
  }

  .bubble:hover {
    transform: translateY(-2px);
  }

  .bubble.pop {
    animation: bubble-pop 280ms cubic-bezier(0.34, 1.56, 0.64, 1);
  }

  @keyframes bubble-pop {
    0% { transform: scale(0.94) translateY(4px); }
    100% { transform: scale(1) translateY(0); }
  }

  .bubble::after {
    content: "";
    position: absolute;
    right: 48px;
    bottom: -8px;
    width: 12px;
    height: 12px;
    background: var(--bubble-bg);
    border-right: 2px solid var(--bubble-border);
    border-bottom: 2px solid var(--bubble-border);
    transform: rotate(45deg);
    transition: border-color 220ms ease;
  }

  .bubble-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    margin-bottom: 4px;
  }

  .badge {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    font-size: 11px;
    font-weight: 700;
    padding: 2px 8px;
    border-radius: 999px;
    background: var(--badge-bg);
    color: var(--badge-text);
  }

  .badge-dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: #64748b;
  }

  .stage[data-mood="working"] .badge-dot { background: #06b6d4; animation: dot-pulse 1.2s ease-in-out infinite; }
  .stage[data-mood="asking"] .badge-dot { background: #f59e0b; animation: dot-pulse 0.9s ease-in-out infinite; }
  .stage[data-mood="celebrate"] .badge-dot { background: #10b981; }
  .stage[data-mood="alert"] .badge-dot { background: #ef4444; animation: dot-pulse 0.7s ease-in-out infinite; }
  .stage[data-mood="sleepy"] .badge-dot { background: #8b5cf6; }

  @keyframes dot-pulse {
    0%, 100% { opacity: 1; transform: scale(1); }
    50% { opacity: 0.45; transform: scale(0.75); }
  }

  .typing-dots {
    display: none;
    align-items: center;
    gap: 2px;
    margin-left: 2px;
  }

  .stage[data-mood="working"] .typing-dots {
    display: inline-flex;
  }

  .typing-dots span {
    width: 3px;
    height: 3px;
    border-radius: 50%;
    background: currentColor;
    opacity: 0.4;
    animation: typing-wave 1.1s ease-in-out infinite;
  }

  .typing-dots span:nth-child(2) { animation-delay: 0.16s; }
  .typing-dots span:nth-child(3) { animation-delay: 0.32s; }

  @keyframes typing-wave {
    0%, 60%, 100% { transform: translateY(0); opacity: 0.35; }
    30% { transform: translateY(-2.5px); opacity: 1; }
  }

  .stage[data-mood="asking"] .bubble { border-color: #f59e0b; }
  .stage[data-mood="asking"] .bubble::after { border-color: #f59e0b; }
  .stage[data-mood="alert"] .bubble { border-color: #ef4444; }
  .stage[data-mood="alert"] .bubble::after { border-color: #ef4444; }
  .stage[data-mood="working"] .bubble { border-color: #0891b2; }
  .stage[data-mood="working"] .bubble::after { border-color: #0891b2; }
  .stage[data-mood="celebrate"] .bubble { border-color: #10b981; }
  .stage[data-mood="celebrate"] .bubble::after { border-color: #10b981; }

  .dismiss-btn {
    border: none;
    background: transparent;
    color: var(--text-secondary);
    width: 19px;
    height: 19px;
    border-radius: 50%;
    font-size: 14px;
    line-height: 1;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    opacity: 0.65;
    padding: 0;
  }

  .dismiss-btn:hover {
    opacity: 1;
    background: rgba(148, 163, 184, 0.24);
  }

  .title {
    font-size: 12.5px;
    font-weight: 600;
    line-height: 1.35;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .detail {
    font-size: 11.5px;
    color: var(--text-secondary);
    line-height: 1.38;
    margin-top: 2px;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }

  .actions {
    display: none;
    gap: 6px;
    margin-top: 8px;
  }

  .actions.visible {
    display: flex;
  }

  .action-btn {
    flex: 1;
    border: none;
    border-radius: 8px;
    padding: 5px 8px;
    font-size: 11.5px;
    font-weight: 600;
    cursor: pointer;
    transition: opacity 120ms ease, transform 120ms ease;
  }

  .action-btn:hover { opacity: 0.92; transform: translateY(-0.5px); }
  .action-btn.allow { background: var(--btn-allow-bg); color: var(--btn-allow-text); }
  .action-btn.deny { background: var(--btn-deny-bg); color: var(--btn-deny-text); }

  .character-wrap {
    -webkit-app-region: drag;
    position: relative;
    width: ${128 * scale}px;
    height: ${124 * scale}px;
    display: flex;
    align-items: flex-end;
    justify-content: center;
    cursor: grab;
    touch-action: none;
  }

  .character-wrap:active {
    cursor: grabbing;
  }

  .ground-shadow {
    position: absolute;
    bottom: 2px;
    width: 66px;
    height: 11px;
    border-radius: 50%;
    background: radial-gradient(ellipse at center, rgba(15, 23, 42, 0.34) 0%, rgba(15, 23, 42, 0) 72%);
    pointer-events: none;
    will-change: transform, opacity;
  }

  .vfx-layer {
    position: absolute;
    inset: 0;
    pointer-events: none;
    overflow: visible;
  }

  .sprite-rig {
    position: relative;
    width: ${118 * scale}px;
    height: ${118 * scale}px;
    transform-origin: 50% 94%;
    will-change: transform;
    pointer-events: none;
  }

  .sprite-frame {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: contain;
    filter: drop-shadow(0 5px 8px rgba(15, 23, 42, 0.22));
    transition: opacity 75ms ease-out;
  }

  .sprite-frame.hidden {
    opacity: 0;
  }
  .resize-handle { -webkit-app-region: no-drag; position: absolute; right: 0; bottom: 0; width: 18px; height: 18px; opacity: 0; cursor: nwse-resize; border: 0; border-radius: 4px; background: #64748b; color: white; touch-action: none; }
  .character-wrap:hover .resize-handle { opacity: 1; }
</style>
</head>
<body>
  <div id="stage" class="stage" data-mood="idle">
    <div class="bubble-wrap">
      <div id="bubble" class="bubble" role="button" tabindex="0" title="แตะเพื่อเปิด MittrCraft">
        <div class="bubble-head">
          <span class="badge">
            <span class="badge-dot"></span>
            <span id="badge-text">พร้อมช่วย</span>
            <span class="typing-dots" aria-hidden="true"><span></span><span></span><span></span></span>
          </span>
          <button id="dismiss-btn" class="dismiss-btn" type="button" aria-label="ซ่อนตัวละคร" title="ซ่อนไว้ก่อนจนกว่าจะพับรอบหน้า">×</button>
        </div>
        <div id="title" class="title">Mittr รออยู่ตรงนี้นะ</div>
        <div id="detail" class="detail">แตะเพื่อเปิด MittrCraft กลับมาได้เลย</div>
        <div id="actions" class="actions">
          <button id="allow-btn" class="action-btn allow" type="button">อนุญาต</button>
          <button id="deny-btn" class="action-btn deny" type="button">ปฏิเสธ</button>
        </div>
      </div>
    </div>
    <div id="character" class="character-wrap" title="ลากเพื่อย้าย">
      <div id="shadow" class="ground-shadow"></div>
      <div id="rig" class="sprite-rig">
        <img id="sprite-a" class="sprite-frame" alt="Mittr companion" />
        <img id="sprite-b" class="sprite-frame hidden" alt="" aria-hidden="true" />
      </div>
      <canvas id="vfx" class="vfx-layer" width="256" height="248"></canvas>
    </div>
  </div>
<script>
  let SPRITES = {};
  const api = window.__OPENCHAMBER_COMPANION__;

  const stageEl = document.getElementById('stage');
  const bubbleEl = document.getElementById('bubble');
  const badgeTextEl = document.getElementById('badge-text');
  const titleEl = document.getElementById('title');
  const detailEl = document.getElementById('detail');
  const actionsEl = document.getElementById('actions');
  const allowBtn = document.getElementById('allow-btn');
  const denyBtn = document.getElementById('deny-btn');
  const dismissBtn = document.getElementById('dismiss-btn');
  const characterEl = document.getElementById('character');
  const rigEl = document.getElementById('rig');
  const shadowEl = document.getElementById('shadow');
  const spriteA = document.getElementById('sprite-a');
  const spriteB = document.getElementById('sprite-b');
  const vfxCanvas = document.getElementById('vfx');
  const vfxCtx = vfxCanvas.getContext('2d');

  const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  let currentState = { mood: 'idle', sessionId: '', directory: '', approval: null };
  let activeMood = 'idle';
  let lastBubbleKey = '';

  // Smooth spring-physics state for 60fps organic motion
  let springY = 0;
  let springVy = 0;
  let springSquash = 0;
  let springVsquash = 0;
  let pointerTiltTarget = 0;
  let pointerTilt = 0;

  // Dual-frame animation timer state
  let showingFrame2 = false;
  let nextFrameToggleAt = performance.now() + 3200;

  // Lightweight layered manga VFX particles
  const particles = [];
  let nextParticleAt = 0;

  const setMoodFrames = (mood) => {
    const pair = SPRITES[mood] || SPRITES.idle;
    if (!pair) return;
    if (spriteA.src !== pair[0]) spriteA.src = pair[0];
    if (spriteB.src !== pair[1]) spriteB.src = pair[1];
  };

  const setFrameIndex = (useFrame2) => {
    showingFrame2 = useFrame2;
    spriteB.classList.toggle('hidden', !useFrame2);
  };

  const triggerBounce = (strength = 1) => {
    springVy -= 150 * strength;
    springVsquash += 2.2 * strength;
  };

  const scheduleNextFrame = (now) => {
    if (activeMood === 'idle') {
      if (showingFrame2) {
        // End blink quickly
        setFrameIndex(false);
        nextFrameToggleAt = now + 2600 + Math.random() * 2400;
      } else {
        setFrameIndex(true);
        nextFrameToggleAt = now + 170;
      }
      return;
    }

    const cadences = {
      working: 380,
      asking: 760,
      celebrate: 320,
      alert: 260,
      sleepy: 1650,
    };
    setFrameIndex(!showingFrame2);
    nextFrameToggleAt = now + (cadences[activeMood] || 600);
  };

  const spawnParticle = (now) => {
    if (activeMood === 'working') {
      particles.push({
        kind: 'spark',
        x: 155 + (Math.random() - 0.5) * 46,
        y: 118 + (Math.random() - 0.5) * 32,
        vx: (Math.random() - 0.5) * 14,
        vy: -18 - Math.random() * 18,
        size: 3 + Math.random() * 3.5,
        born: now,
        life: 900 + Math.random() * 500,
      });
      nextParticleAt = now + 260 + Math.random() * 260;
    } else if (activeMood === 'celebrate') {
      particles.push({
        kind: 'star',
        x: 128 + (Math.random() - 0.5) * 120,
        y: 150 - Math.random() * 60,
        vx: (Math.random() - 0.5) * 16,
        vy: -24 - Math.random() * 20,
        size: 6 + Math.random() * 5,
        born: now,
        life: 1000 + Math.random() * 450,
      });
      nextParticleAt = now + 220 + Math.random() * 200;
    } else if (activeMood === 'sleepy') {
      particles.push({
        kind: 'z',
        x: 166 + (Math.random() - 0.5) * 18,
        y: 92,
        vx: 7 + Math.random() * 6,
        vy: -16 - Math.random() * 8,
        size: 13 + Math.random() * 6,
        born: now,
        life: 2100,
      });
      nextParticleAt = now + 1150;
    } else {
      nextParticleAt = now + 500;
    }
  };

  const drawStar = (ctx, x, y, r, alpha) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = 'rgba(251, 191, 36, ' + alpha.toFixed(3) + ')';
    ctx.beginPath();
    ctx.moveTo(0, -r);
    ctx.quadraticCurveTo(r * 0.2, -r * 0.2, r, 0);
    ctx.quadraticCurveTo(r * 0.2, r * 0.2, 0, r);
    ctx.quadraticCurveTo(-r * 0.2, r * 0.2, -r, 0);
    ctx.quadraticCurveTo(-r * 0.2, -r * 0.2, 0, -r);
    ctx.fill();
    ctx.restore();
  };

  let lastTs = performance.now();

  const tick = (now) => {
    const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
    lastTs = now;
    const t = now / 1000;

    if (!prefersReducedMotion && now >= nextFrameToggleAt) {
      scheduleNextFrame(now);
    }

    // Spring physics integration (damped harmonic oscillator)
    const stiffness = 190;
    const damping = 14;
    springVy += (-stiffness * springY - damping * springVy) * dt;
    springY += springVy * dt;

    springVsquash += (-210 * springSquash - 16 * springVsquash) * dt;
    springSquash += springVsquash * dt;

    pointerTilt += (pointerTiltTarget - pointerTilt) * Math.min(1, dt * 10);

    // Continuous smooth per-mood harmonic motion
    let y = 0;
    let x = 0;
    let rot = 0;
    let breath = 0;

    if (!prefersReducedMotion) {
      if (activeMood === 'idle') {
        y = Math.sin(t * 2.1) * 2.2;
        rot = Math.sin(t * 1.05) * 1.1;
        breath = Math.sin(t * 2.1) * 0.018;
      } else if (activeMood === 'working') {
        y = Math.sin(t * 6.4) * 2.0 + Math.sin(t * 12.8) * 0.6;
        rot = Math.sin(t * 3.2) * 1.6;
        breath = Math.sin(t * 6.4) * 0.016;
      } else if (activeMood === 'asking') {
        y = Math.sin(t * 3.4) * 3.2;
        rot = Math.sin(t * 2.2) * 2.8;
        breath = Math.sin(t * 3.4) * 0.022;
      } else if (activeMood === 'celebrate') {
        const hop = Math.abs(Math.sin(t * 4.4));
        y = -hop * 9.5;
        rot = Math.sin(t * 4.4) * 2.6;
        breath = (hop - 0.45) * 0.045;
      } else if (activeMood === 'alert') {
        x = Math.sin(t * 22) * 2.4 * Math.max(0, Math.sin(t * 3.0));
        y = -Math.abs(Math.sin(t * 5.2)) * 2.8;
        rot = Math.sin(t * 11) * 1.6;
        breath = Math.sin(t * 6.0) * 0.02;
      } else if (activeMood === 'sleepy') {
        y = Math.sin(t * 1.35) * 1.1;
        rot = Math.sin(t * 0.85) * 1.8;
        breath = Math.sin(t * 1.35) * 0.024;
      }
    }

    const totalY = y + springY;
    const totalSquash = breath + springSquash;
    const scaleY = 1 + totalSquash;
    const scaleX = 1 - totalSquash * 0.72;
    const totalRot = rot + pointerTilt;

    rigEl.style.transform =
      'translate3d(' + x.toFixed(2) + 'px, ' + totalY.toFixed(2) + 'px, 0) ' +
      'rotate(' + totalRot.toFixed(2) + 'deg) ' +
      'scale(' + scaleX.toFixed(4) + ', ' + scaleY.toFixed(4) + ')';

    const liftFactor = Math.max(0, Math.min(1, -totalY / 18));
    const shadowScale = 1 - liftFactor * 0.25;
    shadowEl.style.transform = 'scale(' + shadowScale.toFixed(3) + ')';
    shadowEl.style.opacity = (0.95 - liftFactor * 0.35).toFixed(3);

    // Render lightweight manga VFX layer
    if (vfxCtx) {
      vfxCtx.clearRect(0, 0, vfxCanvas.width, vfxCanvas.height);
      if (!prefersReducedMotion && now >= nextParticleAt) {
        spawnParticle(now);
      }
      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        const age = now - p.born;
        if (age >= p.life) {
          particles.splice(i, 1);
          continue;
        }
        const progress = age / p.life;
        const alpha = progress < 0.2 ? progress / 0.2 : Math.max(0, 1 - (progress - 0.2) / 0.8);
        p.x += p.vx * dt;
        p.y += p.vy * dt;

        if (p.kind === 'spark') {
          vfxCtx.fillStyle = 'rgba(34, 211, 238, ' + (alpha * 0.9).toFixed(3) + ')';
          vfxCtx.beginPath();
          vfxCtx.arc(p.x, p.y, p.size * (1 - progress * 0.4), 0, Math.PI * 2);
          vfxCtx.fill();
        } else if (p.kind === 'star') {
          drawStar(vfxCtx, p.x, p.y, p.size * (0.7 + Math.sin(progress * Math.PI) * 0.5), alpha);
        } else if (p.kind === 'z') {
          vfxCtx.save();
          vfxCtx.font = '700 ' + Math.round(p.size) + 'px -apple-system, sans-serif';
          vfxCtx.fillStyle = 'rgba(139, 92, 246, ' + (alpha * 0.85).toFixed(3) + ')';
          vfxCtx.fillText('Z', p.x + Math.sin(progress * 5) * 4, p.y);
          vfxCtx.restore();
        }
      }
    }

    requestAnimationFrame(tick);
  };

  const applyState = (next) => {
    if (!next || typeof next !== 'object') return;
    currentState = next;
    const mood = typeof next.mood === 'string' && SPRITES[next.mood] ? next.mood : 'idle';
    const moodChanged = mood !== activeMood;
    activeMood = mood;
    stageEl.dataset.mood = mood;
    setMoodFrames(mood);

    if (moodChanged) {
      setFrameIndex(false);
      nextFrameToggleAt = performance.now() + (mood === 'idle' ? 2200 : 320);
      triggerBounce(mood === 'celebrate' || mood === 'alert' ? 1.15 : 0.75);
    }

    const bubbleKey = (next.badge || '') + '|' + (next.title || '') + '|' + (next.detail || '');
    badgeTextEl.textContent = next.badge || 'พร้อมช่วย';
    titleEl.textContent = next.title || 'Mittr รออยู่ตรงนี้นะ';
    detailEl.textContent = next.detail || '';
    const hasPermission = Boolean(next.approval && next.approval.kind === 'permission');
    actionsEl.classList.toggle('visible', hasPermission);

    if (bubbleKey !== lastBubbleKey) {
      lastBubbleKey = bubbleKey;
      bubbleEl.classList.remove('pop');
      void bubbleEl.offsetWidth;
      bubbleEl.classList.add('pop');
    }
  };

  const openApp = () => {
    triggerBounce(0.9);
    api?.sendAction({
      type: 'open',
      sessionId: currentState.sessionId || '',
      directory: currentState.directory || '',
    });
  };

  characterEl.addEventListener('mousemove', (event) => {
    const rect = characterEl.getBoundingClientRect();
    const norm = ((event.clientX - rect.left) / rect.width - 0.5) * 2;
    pointerTiltTarget = Math.max(-1, Math.min(1, norm)) * 4.5;
  });

  characterEl.addEventListener('mouseleave', () => {
    pointerTiltTarget = 0;
  });

  characterEl.addEventListener('mousedown', () => {
    triggerBounce(0.6);
  });

  bubbleEl.addEventListener('click', (event) => {
    if (event.target.closest('button')) return;
    openApp();
  });

  bubbleEl.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      openApp();
    }
  });

  const resizeHandle = document.createElement('button');
  resizeHandle.className = 'resize-handle';
  resizeHandle.textContent = '↘';
  resizeHandle.setAttribute('aria-label', 'Resize companion');
  characterEl.appendChild(resizeHandle);
  let gesturePointer = null;
  resizeHandle.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    event.preventDefault();
    gesturePointer = event.pointerId;
    resizeHandle.setPointerCapture(event.pointerId);
    api?.gesture({ phase: 'start', mode: 'resize' });
  });
  resizeHandle.addEventListener('pointermove', (event) => {
    if (gesturePointer === event.pointerId) api?.gesture({ phase: 'move' });
  });
  resizeHandle.addEventListener('pointerup', (event) => {
    if (gesturePointer !== event.pointerId) return;
    gesturePointer = null;
    api?.gesture({ phase: 'end' });
  });
  resizeHandle.addEventListener('pointercancel', () => {
    gesturePointer = null;
    api?.gesture({ phase: 'cancel' });
  });

  dismissBtn.addEventListener('click', (event) => {
    event.stopPropagation();
    api?.sendAction({ type: 'dismiss' });
  });

  allowBtn.addEventListener('click', (event) => {
    event.stopPropagation();
    if (!currentState.approval) return;
    triggerBounce(0.8);
    api?.sendAction({
      type: 'respond-permission',
      id: currentState.approval.id,
      sessionId: currentState.approval.sessionId,
      response: 'once',
    });
  });

  denyBtn.addEventListener('click', (event) => {
    event.stopPropagation();
    if (!currentState.approval) return;
    api?.sendAction({
      type: 'respond-permission',
      id: currentState.approval.id,
      sessionId: currentState.approval.sessionId,
      response: 'reject',
    });
  });

  api?.onSprites((sprites) => {
    SPRITES = sprites;
    setMoodFrames(currentState.mood || 'idle');
  });
  api?.onScale((scale) => {
    characterEl.style.width = (128 * scale) + 'px';
    characterEl.style.height = (124 * scale) + 'px';
    document.getElementById('rig').style.width = (118 * scale) + 'px';
    document.getElementById('rig').style.height = (118 * scale) + 'px';
  });
  api?.onState(applyState);
  api?.ready();
  requestAnimationFrame(tick);
</script>
</body>
</html>`;
};

export const createCompanionController = ({ assetsDir, preloadPath, onAction, onConfigurationChange, dataDir = process.env.OPENCHAMBER_DATA_DIR }) => {
  const builtinSprites = loadSpriteDataUrls(assetsDir);
  let sprites = builtinSprites;
  if (!sprites) {
    return null;
  }

  let win = null;
  let rendererReady = false;
  let shouldShow = false;
  let hadAppWindow = false;
  let dismissedForCurrentHide = false;
  let lastSnapshot = { sessions: [], approvals: [] };
  let lastNotification = null;
  const completions = new Map();
  const errors = new Map();
  const interruptingErrors = new Set();
  let appActive = BrowserWindow.getAllWindows().filter(isCompanionAppWindow).some(window => window.isFocused?.());
  let idleSinceMs = Date.now();
  let expiryTimer = null;
  let sleepyTimer = null;
  let destroyed = false;
  let enabled = true;
  let characterName = 'Mittr';
  let configurationKey = '';
  let scale = 1;
  let position = null;
  let gesture = null;
  let movedTimer = null;
  const settingsFile = dataDir ? path.join(dataDir, 'companion', 'settings.json') : null;

  const readConfiguration = () => {
    let settings = {};
    try { settings = JSON.parse(fs.readFileSync(settingsFile, 'utf8')); } catch {}
    enabled = settings?.enabled !== false;
    scale = clampCompanionScale(settings.scale);
    position = settings.position && Number.isFinite(settings.position.x) && Number.isFinite(settings.position.y) ? settings.position : null;
    sprites = builtinSprites;
    characterName = 'Mittr';
    if (settings?.character === 'custom' && dataDir) {
      try {
        const customDir = path.join(dataDir, 'companion', 'custom');
        sprites = loadSpriteDataUrls(customDir, true);
        if (!sprites) throw new Error('Missing companion picture');
        characterName = typeof settings.name === 'string' && settings.name.trim() ? settings.name.trim().slice(0, 60) : 'Mittr';
      } catch {
        sprites = builtinSprites;
        characterName = 'Mittr';
      }
    }
  };
  readConfiguration();

  const clearTimers = () => {
    if (expiryTimer) {
      clearTimeout(expiryTimer);
      expiryTimer = null;
    }
    if (sleepyTimer) {
      clearTimeout(sleepyTimer);
      sleepyTimer = null;
    }
  };

  const pushState = () => {
    if (destroyed) return;
    for (const [id, at] of completions) {
      if (Date.now() - at >= COMPANION_CELEBRATE_TTL_MS) {
        completions.delete(id);
        idleSinceMs = Date.now();
      }
    }
    for (const [id, at] of errors) {
      if (Date.now() - at >= COMPANION_CELEBRATE_TTL_MS) {
        errors.delete(id);
        interruptingErrors.delete(id);
        idleSinceMs = Date.now();
      }
    }
    const derived = deriveCompanionState({
      snapshot: lastSnapshot,
      notification: lastNotification,
      completedSessionIds: new Set([...completions].filter(([, at]) => Date.now() - at < COMPANION_CELEBRATE_TTL_MS).map(([id]) => id)),
      erroredSessionIds: new Set(errors.keys()),
      interruptingErrorSessionIds: interruptingErrors,
      idleSinceMs,
      nowMs: Date.now(),
    });
    if (characterName !== 'Mittr') derived.title = derived.title.replace(/^Mittr(?=\s)/, () => characterName);

    clearTimers();
    const deadlines = [...completions.values(), ...errors.values()].map(at => at + COMPANION_CELEBRATE_TTL_MS).filter(at => at > Date.now());
    if (lastNotification && Date.now() - lastNotification.receivedAt < NOTIFICATION_TTL_MS) deadlines.push(lastNotification.receivedAt + NOTIFICATION_TTL_MS + 1);
    if (deadlines.length) expiryTimer = setTimeout(pushState, Math.max(1, Math.min(...deadlines) - Date.now()));

    if (derived.mood === 'idle' && idleSinceMs > 0) {
      const remaining = Math.max(1000, SLEEPY_AFTER_MS - (Date.now() - idleSinceMs) + 100);
      sleepyTimer = setTimeout(() => {
        sleepyTimer = null;
        pushState();
      }, remaining);
    }

    if (win && !win.isDestroyed() && rendererReady) {
      win.webContents.send('openchamber:companion-state', derived);
    }
  };

  const computeInitialPosition = () => {
    const display = screen.getPrimaryDisplay();
    return resolveCompanionBounds({ scale, position }, screen.getAllDisplays?.() || [display], display);
  };

  const ensureWindow = () => {
    if (destroyed) return null;
    if (win && !win.isDestroyed()) return win;

    const pos = computeInitialPosition();
    rendererReady = false;
    win = new BrowserWindow({
      width: pos.width,
      height: pos.height,
      x: pos.x,
      y: pos.y,
      transparent: true,
      frame: false,
      hasShadow: false,
      resizable: false,
      maximizable: false,
      minimizable: false,
      fullscreenable: false,
      alwaysOnTop: true,
      skipTaskbar: true,
      acceptFirstMouse: true,
      show: false,
      focusable: false,
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        // ESM .mjs preloads require sandbox: false in Electron (same as early-startup.mjs).
        sandbox: false,
        preload: preloadPath,
      },
    });
    win.__ocCompanion = true;
    win.on('moved', () => {
      if (movedTimer) clearTimeout(movedTimer);
      movedTimer = setTimeout(() => {
        movedTimer = null;
        if (!win || win.isDestroyed() || destroyed) return;
        const bounds = win.getBounds();
        position = { x: bounds.x, y: bounds.y, displayId: screen.getDisplayMatching(bounds).id };
        persistGeometry();
        configurationKey = JSON.stringify({ enabled, characterName, sprites, scale, position });
      }, 150);
    });

    if (process.platform === 'darwin') {
      try {
        win.setAlwaysOnTop(true, 'floating');
        win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
      } catch {
      }
    }

    win.on('closed', () => {
      win = null;
      rendererReady = false;
    });

    const html = buildCompanionHtml(scale).replace('alt="Mittr companion"', `alt="${characterName.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;')}"`);
    void win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
    return win;
  };

  const syncVisibility = () => {
    if (destroyed) return;
    if (enabled && !app.isHidden?.() && shouldShow && !dismissedForCurrentHide) {
      const target = ensureWindow();
      if (target && !target.isDestroyed() && !target.isVisible()) {
        target.setBounds?.(computeInitialPosition(), false);
        target.showInactive();
      }
      pushState();
      return;
    }

    if (win && !win.isDestroyed() && win.isVisible()) {
      win.hide();
    }
  };

  const syncAppWindows = () => {
    if (destroyed) return;
    const windows = BrowserWindow.getAllWindows().filter(isCompanionAppWindow);
    hadAppWindow ||= windows.length > 0;
    appActive = windows.some(window => window.isFocused() && window.isVisible() && !window.isMinimized());
    if (appActive) {
      completions.clear();
      errors.clear();
      interruptingErrors.clear();
      lastNotification = null;
      idleSinceMs = Date.now();
    }
    shouldShow = hadAppWindow && !appActive;
    if (!shouldShow) dismissedForCurrentHide = false;
    syncVisibility();
  };

  const watchAppWindow = (window) => {
    if (!isCompanionAppWindow(window)) return;
    for (const event of ['show', 'hide', 'minimize', 'restore', 'closed', 'focus', 'blur']) {
      window.on(event, syncAppWindows);
    }
  };
  const handleWindowCreated = (_event, window) => queueMicrotask(() => {
    if (destroyed) return;
    watchAppWindow(window);
    syncAppWindows();
  });
  app.on('browser-window-created', handleWindowCreated);
  app.on('hide', syncAppWindows);
  app.on('show', syncAppWindows);
  app.on('browser-window-focus', syncAppWindows);
  app.on('browser-window-blur', syncAppWindows);
  app.on('activate', syncAppWindows);
  const handleDisplayRemoved = () => {
    if (win && !win.isDestroyed()) win.setBounds(computeInitialPosition(), false);
  };
  screen.on?.('display-removed', handleDisplayRemoved);
  for (const window of BrowserWindow.getAllWindows()) watchAppWindow(window);
  syncAppWindows();

  const reloadConfiguration = () => {
    if (destroyed) return;
    readConfiguration();
    const nextKey = JSON.stringify({ enabled, characterName, sprites, scale, position });
    if (configurationKey === nextKey) return;
    configurationKey = nextKey;
    onConfigurationChange?.();
    if (win && !win.isDestroyed()) win.destroy();
    syncAppWindows();
  };
  configurationKey = JSON.stringify({ enabled, characterName, sprites, scale, position });
  const watchedFiles = settingsFile ? [settingsFile, ...COMPANION_MOODS.flatMap((mood) => ['', '-2'].flatMap((suffix) => Object.keys(SPRITE_TYPES).map((extension) => path.join(dataDir, 'companion', 'custom', `${mood}${suffix}.${extension}`))))] : [];
  for (const file of watchedFiles) fs.watchFile(file, { interval: 250, persistent: false }, reloadConfiguration);

  const handleReady = (event) => {
    if (!win || win.isDestroyed() || event.sender !== win.webContents) return;
    rendererReady = true;
    win.webContents.send('openchamber:companion-sprites', sprites);
    pushState();
  };

  const handleAction = (event, rawAction) => {
    if (!win || win.isDestroyed() || event.sender !== win.webContents) return;
    const action = parseCompanionAction(rawAction);
    if (!action) return;
    if (action.type === 'dismiss') {
      dismissedForCurrentHide = true;
      syncVisibility();
      return;
    }
    onAction?.(action);
  };

  ipcMain.on('openchamber:companion-ready', handleReady);
  ipcMain.on('openchamber:companion-action', handleAction);
  const persistGeometry = () => {
    if (!settingsFile) return;
    let settings = {};
    try { settings = JSON.parse(fs.readFileSync(settingsFile, 'utf8')); } catch {}
    fs.mkdirSync(path.dirname(settingsFile), { recursive: true });
    const temporary = `${settingsFile}.geometry.tmp`;
    fs.writeFileSync(temporary, JSON.stringify({ ...settings, scale, position }), { mode: 0o600 });
    fs.renameSync(temporary, settingsFile);
  };
  const handleGesture = (event, value) => {
    if (!win || win.isDestroyed() || event.sender !== win.webContents) return;
    if (!['start', 'move', 'end', 'cancel'].includes(value?.phase)) return;
    if (value?.phase === 'start' && value.mode === 'resize') {
      gesture = { cursor: screen.getCursorScreenPoint(), bounds: win.getBounds(), scale, mode: value.mode, dragged: false };
      return;
    }
    if (!gesture) return;
    const next = companionGesture(gesture, screen.getCursorScreenPoint());
    gesture.dragged = next.dragged;
    if (next.dragged) {
      scale = next.scale;
      const bounds = resolveCompanionBounds({ scale, position: gesture.bounds }, screen.getAllDisplays(), screen.getPrimaryDisplay());
      win.setBounds(bounds, false);
      win.webContents.send('openchamber:companion-scale', scale);
    }
    if (!['end', 'cancel'].includes(value?.phase)) return;
    gesture = null;
    if (next.dragged) {
      const bounds = win.getBounds();
      position = { x: bounds.x, y: bounds.y, displayId: screen.getDisplayMatching(bounds).id };
      persistGeometry();
      configurationKey = JSON.stringify({ enabled, characterName, sprites, scale, position });
    }
  };
  ipcMain.on('openchamber:companion-gesture', handleGesture);

  return {
    menuItem: () => ({
      label: 'Show companion',
      type: 'checkbox',
      checked: enabled,
      click: (item) => {
        if (!settingsFile) return;
        let settings = {};
        try { settings = JSON.parse(fs.readFileSync(settingsFile, 'utf8')); } catch {}
        fs.mkdirSync(path.dirname(settingsFile), { recursive: true });
        const temporary = `${settingsFile}.toggle.tmp`;
        fs.writeFileSync(temporary, JSON.stringify({ ...settings, enabled: item.checked === true }), { mode: 0o600 });
        fs.renameSync(temporary, settingsFile);
        reloadConfiguration();
      },
    }),
    updateSnapshot: (rawSnapshot) => {
      if (destroyed) return;
      const next = parseCompanionSnapshot(rawSnapshot);
      const previous = new Map(lastSnapshot.sessions.map(session => [session.id, session]));
      if (next.sessions.some(session => (session.status === 'busy' || session.status === 'retry') && !['busy', 'retry'].includes(previous.get(session.id)?.status))) {
        interruptingErrors.clear();
        lastNotification = null;
      }
      for (const session of next.sessions) {
        const before = previous.get(session.id);
        if (!appActive && before && session.hasError && (!before.hasError || before.status === 'busy' || before.status === 'retry')) {
          errors.set(session.id, Date.now());
          interruptingErrors.add(session.id);
        }
        if (!session.hasError || session.status !== 'idle') {
          errors.delete(session.id);
          interruptingErrors.delete(session.id);
        }
        if (!appActive && before && !session.hasError && session.status === 'idle' && (before.status === 'busy' || before.status === 'retry')) completions.set(session.id, Date.now());
        if (!session.unseen || session.status !== 'idle' || session.hasError) completions.delete(session.id);
      }
      const hasActivity =
        next.approvals.length > 0 ||
        next.sessions.some((s) => s.status === 'busy' || s.status === 'retry') || errors.size > 0;
      if (hasActivity) {
        idleSinceMs = 0;
      } else if (idleSinceMs === 0) {
        idleSinceMs = Date.now();
      }
      lastSnapshot = next;
      pushState();
    },

    notify: (payload) => {
      if (destroyed) return;
      const parsed = parseCompanionNotification(payload, Date.now());
      if (!parsed) return;
      if (appActive) return;
      lastNotification = parsed;
      idleSinceMs = 0;
      pushState();
    },

    setMainWindowHidden: (hidden) => {
      if (destroyed) return;
      shouldShow = Boolean(hidden);
      if (!shouldShow) {
        dismissedForCurrentHide = false;
      }
      syncVisibility();
    },

    destroy: () => {
      if (destroyed) return;
      destroyed = true;
      if (movedTimer) clearTimeout(movedTimer);
      for (const file of watchedFiles) fs.unwatchFile(file, reloadConfiguration);
      clearTimers();
      app.removeListener('browser-window-created', handleWindowCreated);
      app.removeListener('hide', syncAppWindows);
      app.removeListener('show', syncAppWindows);
      app.removeListener('browser-window-focus', syncAppWindows);
      app.removeListener('browser-window-blur', syncAppWindows);
      app.removeListener('activate', syncAppWindows);
      screen.removeListener?.('display-removed', handleDisplayRemoved);
      for (const window of BrowserWindow.getAllWindows().filter(isCompanionAppWindow)) {
        for (const event of ['show', 'hide', 'minimize', 'restore', 'closed', 'focus', 'blur']) {
          window.removeListener(event, syncAppWindows);
        }
      }
      ipcMain.removeListener('openchamber:companion-ready', handleReady);
      ipcMain.removeListener('openchamber:companion-action', handleAction);
      ipcMain.removeListener('openchamber:companion-gesture', handleGesture);
      if (win && !win.isDestroyed()) {
        try {
          win.destroy();
        } catch {
        }
      }
      win = null;
    },
  };
};

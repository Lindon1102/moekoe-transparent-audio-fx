/* MoeKoe 透明音效插件 6.0 - Manifest V3 (world: MAIN)
 * 透明无损信号链，复用 v6 调音参数，通过官方插件机制接管播放器音频。
 */
(function () {
  'use strict';

  if (window.__MoeKoeAudioFX && window.__MoeKoeAudioFX.__plugin) return;

  const STORAGE_KEY = 'moekoe_audio_fx';
  const FX_VERSION = 6;
  const BANDS = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];

  // EQ 频段：31 62 125 250 500 1k 2k 4k 8k 16k
  // 推荐档只做小幅宽峰调整，保留原动态和全频段；不带常驻失真与过度混响
  // 常规 7 档参数保持用户认可的原值
  const PRESETS = {
    vocalSpace: { name: '人声空间（推荐）', eq: [-0.5, 0, 0.5, -0.5, 0, 0.5, 1, 0.5, 1, 0.5],   bass: 0,  reverb: 10, width: 110, preamp: 0,  ir: 'vocal' },
    pureVocal:  { name: '纯净人声 · 蝰蛇',  eq: [-1, -0.5, 0, -1, 0.5, 1, 1.5, 0.5, 1, 0.5],     bass: 0,  reverb: 0,  width: 100, preamp: 0,  ir: 'tight' },
    spatial:    { name: '全景环绕 · 3D',    eq: [-2, -2, -1.5, -1.5, -1, 0, 1, 2, 3, 3.5],       bass: 4,  reverb: 45, width: 165, preamp: 1.5, ir: 'space' },
    live:       { name: '现场律动 · 演唱会', eq: [1.5, 1, 0, -2, -3, -1.5, 0.5, 2, 2.5, 2],      bass: 20, reverb: 68, width: 155, preamp: 0,  ir: 'space' },
    superBass:  { name: '超重低音',         eq: [6, 5, 4, 1.5, -2, -2.5, -1.5, -1, 0, 0],       bass: 70, reverb: 0,  width: 100, preamp: -3, ir: 'tight' },
    hifi:       { name: 'HiFi 现场',        eq: [1, 0.5, 0, -0.5, 0, 0.5, 1, 1.5, 2, 2.5],       bass: 5,  reverb: 16, width: 125, preamp: 0,  ir: 'space' },
    flat:       { name: '原声',             eq: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],                   bass: 0,  reverb: 0,  width: 100, preamp: 0,  ir: 'tight' },
    pop:        { name: '流行',             eq: [3, 2, 0, -1, 1, 2, 2, 1, 0, -1],                bass: 30, reverb: 16, width: 120, preamp: -1, ir: 'tight' },
    rock:       { name: '摇滚',             eq: [5, 4, 2, -2, -3, 0, 2, 4, 4, 3],                bass: 45, reverb: 20, width: 135, preamp: -2, ir: 'tight' },
    classical:  { name: '古典',             eq: [3, 2, 1, 0, -1, -1, 0, 1, 3, 3.5],              bass: 10, reverb: 65, width: 175, preamp: 0,  ir: 'space' },
    electronic: { name: '电子',             eq: [7, 5, 2, -1, -2, 1, 3, 4, 4, 3],                bass: 60, reverb: 30, width: 160, preamp: -2, ir: 'tight' },
    folk:       { name: '民谣',             eq: [2, 2, 1, 0, 1, 2, 1, 0, -1, -2],                bass: 12, reverb: 28, width: 125, preamp: 0,  ir: 'tight' },
    night:      { name: '夜听',             eq: [1, 0.5, 0, 0, 0, -0.5, -1, -2, -4, -5],         bass: 15, reverb: 18, width: 110, preamp: -1, ir: 'tight' }
  };
  const FEATURED = ['vocalSpace', 'pureVocal', 'spatial', 'live', 'superBass', 'hifi'];

  function defaultSettings() {
    const p = PRESETS.vocalSpace;
    return {
      fxVersion: FX_VERSION,
      enabled: true,
      preset: 'vocalSpace',
      eq: p.eq.slice(),
      preamp: p.preamp,
      bass: p.bass,
      reverb: p.reverb,
      width: p.width,
      balance: 0,
      compressor: false,
      ir: p.ir,
      panelPos: null,
      open: false
    };
  }

  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, Number(v) || 0));
  }

  function loadSettings() {
    const base = defaultSettings();
    try {
      const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
      if (!raw || typeof raw !== 'object') return base;
      if (raw.fxVersion !== FX_VERSION) {
        return Object.assign(base, {
          enabled: true,
          open: !!raw.open,
          panelPos: raw.panelPos || null,
          compressor: false
        });
      }
      const s = Object.assign(base, raw);
      if (!Array.isArray(s.eq) || s.eq.length !== BANDS.length) s.eq = base.eq;
      s.eq = s.eq.map(v => clamp(v, -12, 12));
      s.preamp = clamp(s.preamp, -12, 6);
      s.bass = clamp(s.bass, 0, 100);
      s.reverb = clamp(s.reverb, 0, 100);
      s.width = clamp(s.width, 50, 200);
      s.balance = clamp(s.balance, -100, 100);
      s.enabled = s.enabled !== false;
      s.compressor = !!s.compressor;
      if (!PRESETS[s.preset]) s.preset = 'vocalSpace';
      if (s.ir !== 'tight' && s.ir !== 'space' && s.ir !== 'vocal') s.ir = 'tight';
      return s;
    } catch (e) {
      return base;
    }
  }

  let settings = loadSettings();
  let audioCtx = null;
  let chain = null;
  let claimed = null;
  let srcNode = null;
  let analyser = null;
  let nativeTargets = [];
  let ui = null;
  let rafId = 0;
  let audioLevel = 0;
  let audioBands = { low: 0, mid: 0, high: 0 };
  let hookState = { how: '-', err: '' };

  function saveSettings() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    } catch (e) {
      console.warn('[AudioFX] 保存设置失败', e);
    }
  }

  function dbToGain(db) {
    return Math.pow(10, db / 20);
  }

  // 单位能量归一化：不同长度的混响切换时音量不会突变
  // predelayMs 让人声先到、空间尾音后到，避免早期反射糊住人声
  function makeImpulse(ctx, seconds, decay, lpCoef, predelayMs) {
    const rate = ctx.sampleRate;
    const pre = Math.floor(rate * (predelayMs || 0) / 1000);
    const len = Math.floor(rate * seconds) + pre;
    const body = len - pre;
    const buf = ctx.createBuffer(2, len, rate);
    for (let ch = 0; ch < 2; ch++) {
      const data = buf.getChannelData(ch);
      let lp = 0;
      let energy = 0;
      for (let i = 0; i < body; i++) {
        const t = i / body;
        const env = Math.pow(1 - t, decay);
        const white = Math.random() * 2 - 1;
        lp = lp * lpCoef + white * (1 - lpCoef);
        data[pre + i] = lp * env;
        energy += data[pre + i] * data[pre + i];
      }
      const scale = energy > 0 ? 1 / Math.sqrt(energy) : 1;
      for (let i = 0; i < body; i++) data[pre + i] *= scale;
    }
    return buf;
  }

  // 透明峰值保护：0.92 以下严格线性，不产生谐波失真；仅极端过载时软拐防削波
  function makePeakGuardCurve() {
    const n = 4096;
    const knee = 0.92;
    const curve = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const x = (i / (n - 1)) * 2 - 1;
      const a = Math.abs(x);
      if (a <= knee) {
        curve[i] = x;
      } else {
        const over = (a - knee) / (1 - knee);
        curve[i] = (x < 0 ? -1 : 1) * (knee + (1 - knee) * Math.tanh(over));
      }
    }
    return curve;
  }

  function buildChain(ctx) {
    const input = ctx.createGain();
    const bypass = ctx.createGain();
    const output = ctx.createGain();
    const volume = ctx.createGain();
    const pre = ctx.createGain();
    const bass = ctx.createBiquadFilter();
    bass.type = 'lowshelf';
    bass.frequency.value = 90;

    const eqs = BANDS.map((freq, idx) => {
      const f = ctx.createBiquadFilter();
      f.type = 'peaking';
      f.frequency.value = freq;
      f.Q.value = idx < 2 ? 0.7 : 0.9;
      return f;
    });

    // 声道平衡用左右独立增益实现，不经过 StereoPannerNode。
    // StereoPannerNode 会把立体声下混为单声道，带来 0.707 倍衰减并损失宽度。
    const forceStereo = node => {
      node.channelCount = 2;
      node.channelCountMode = 'explicit';
      return node;
    };
    // 单声道音源先上混为 L=R，避免只进左声道或下混衰减
    const balSplitter = forceStereo(ctx.createChannelSplitter(2));
    const balL = ctx.createGain();
    const balR = ctx.createGain();
    const balMerger = ctx.createChannelMerger(2);
    const splitter = forceStereo(ctx.createChannelSplitter(2));
    const merger = ctx.createChannelMerger(2);

    // 标准 Mid/Side 宽度矩阵：L' = a*L + b*R，R' = b*L + a*R
    // a = (1+W)/2，b = (1-W)/2。W=1 时严格单位增益，单声道内容不衰减。
    // 每个求和节点显式固定为单声道，避免 Web Audio 自动扩展成双声道导致 -3 dB。
    const mono = () => {
      const g = ctx.createGain();
      g.channelCount = 1;
      g.channelCountMode = 'explicit';
      g.channelInterpretation = 'speakers';
      return g;
    };
    const gLL = mono(), gLR = mono(), gRL = mono(), gRR = mono();
    const lOut = mono(), rOut = mono();

    const dry = ctx.createGain();
    const wet = ctx.createGain();
    const wetLP = ctx.createBiquadFilter();
    wetLP.type = 'lowpass';
    wetLP.frequency.value = 6500;
    wetLP.Q.value = 0.7;
    const convolver = ctx.createConvolver();
    const impulses = {
      tight: makeImpulse(ctx, 0.38, 4.0, 0.45, 0),
      space: makeImpulse(ctx, 1.8, 2.2, 0.76, 0),
      vocal: makeImpulse(ctx, 0.32, 4.2, 0.5, 18)
    };
    convolver.buffer = impulses[settings.ir] || impulses.tight;

    // 动态压缩关闭时物理旁通，不经过 DynamicsCompressorNode
    const direct = ctx.createGain();
    const compIn = ctx.createGain();
    const comp = ctx.createDynamicsCompressor();
    const peakGuard = ctx.createWaveShaper();
    peakGuard.curve = makePeakGuardCurve();
    peakGuard.oversample = '4x';
    const fx = ctx.createGain();
    analyser = ctx.createAnalyser();
    analyser.fftSize = 256;
    analyser.smoothingTimeConstant = 0.75;

    input.connect(bypass);
    bypass.connect(output);

    input.connect(pre);
    pre.connect(bass);
    let node = bass;
    for (const f of eqs) {
      node.connect(f);
      node = f;
    }
    node.connect(balSplitter);
    balSplitter.connect(balL, 0);
    balSplitter.connect(balR, 1);
    balL.connect(balMerger, 0, 0);
    balR.connect(balMerger, 0, 1);
    balMerger.connect(splitter);
    splitter.connect(gLL, 0);
    splitter.connect(gLR, 1);
    splitter.connect(gRL, 0);
    splitter.connect(gRR, 1);
    gLL.connect(lOut);
    gLR.connect(lOut);
    gRL.connect(rOut);
    gRR.connect(rOut);
    lOut.connect(merger, 0, 0);
    rOut.connect(merger, 0, 1);

    merger.connect(dry);
    merger.connect(wetLP);
    wetLP.connect(convolver);
    convolver.connect(wet);
    dry.connect(direct);
    wet.connect(direct);
    dry.connect(compIn);
    wet.connect(compIn);
    direct.connect(fx);
    compIn.connect(comp);
    comp.connect(fx);
    fx.connect(peakGuard);
    peakGuard.connect(analyser);
    analyser.connect(output);
    output.connect(volume);

    chain = { input, bypass, output, volume, pre, bass, eqs, balL, balR, balMerger, gLL, gLR, gRL, gRR, lOut, rOut, convolver, impulses, dry, wet, direct, compIn, comp, fx };
    applyToChain();
    syncVolume();
    return chain;
  }

  function applyToChain() {
    if (!chain || !audioCtx) return;
    const t = audioCtx.currentTime;
    const ramp = (param, value) => {
      try { param.setTargetAtTime(value, t, 0.015); }
      catch (e) { param.value = value; }
    };

    const active = settings.enabled;
    ramp(chain.bypass.gain, active ? 0 : 1);
    ramp(chain.fx.gain, active ? 1 : 0);
    ramp(chain.pre.gain, dbToGain(settings.preamp));
    ramp(chain.bass.gain, settings.bass * 0.13);
    settings.eq.forEach((db, i) => ramp(chain.eqs[i].gain, db));
    const bal = settings.balance / 100;
    ramp(chain.balL.gain, 1 - Math.max(0, bal));
    ramp(chain.balR.gain, 1 - Math.max(0, -bal));
    const W = settings.width / 100;
    ramp(chain.gLL.gain, (1 + W) / 2);
    ramp(chain.gLR.gain, (1 - W) / 2);
    ramp(chain.gRL.gain, (1 - W) / 2);
    ramp(chain.gRR.gain, (1 + W) / 2);

    const targetImpulse = chain.impulses[settings.ir] || chain.impulses.tight;
    if (chain.convolver.buffer !== targetImpulse) {
      ramp(chain.wet.gain, 0);
      chain.convolver.buffer = targetImpulse;
    }
    ramp(chain.dry.gain, 1);
    ramp(chain.wet.gain, (settings.reverb / 100) * 0.55);

    if (settings.compressor) {
      ramp(chain.direct.gain, 0);
      ramp(chain.compIn.gain, 1);
      ramp(chain.comp.threshold, -20);
      ramp(chain.comp.knee, 12);
      ramp(chain.comp.ratio, 2.0);
      ramp(chain.comp.attack, 0.006);
      ramp(chain.comp.release, 0.18);
    } else {
      ramp(chain.direct.gain, 1);
      ramp(chain.compIn.gain, 0);
    }
  }

  // Chromium 的 MediaElementAudioSourceNode 已经应用 audio.volume 和 audio.muted。
  // 插件输出端保持单位增益，避免把音量乘两次造成平方衰减。
  function syncVolume() {
    if (!chain || !audioCtx) return;
    try { chain.volume.gain.setTargetAtTime(1, audioCtx.currentTime, 0.01); }
    catch (e) { chain.volume.gain.value = 1; }
  }

  /* ---------------- 接管播放器 audio ---------------- */

  // 主程序开启「响度规格化」时会自己建 AudioContext 与 MediaElementSourceNode。
  // 记录它与下游目标节点，插件直接插在 source 和原下游之间，避免重复建 source 报错。
  const nativeSourceMap = new WeakMap();
  let pendingNative = null;

  const origConnect = AudioNode.prototype.connect;
  AudioNode.prototype.connect = function (...args) {
    const ret = origConnect.apply(this, args);
    if (pendingNative && this === pendingNative.node) {
      if (args[0] && pendingNative.targets.indexOf(args[0]) < 0) {
        pendingNative.targets.push(args[0]);
      }
      pendingNative = null;
    }
    return ret;
  };

  if (typeof AudioContext !== 'undefined') {
    const origCreateMES = AudioContext.prototype.createMediaElementSource;
    AudioContext.prototype.createMediaElementSource = function (el) {
      const node = origCreateMES.call(this, el);
      const entry = { ctx: this, node, targets: [] };
      nativeSourceMap.set(el, entry);
      pendingNative = entry;
      return node;
    };
  }

  function hookProp(el, name, onChange) {
    try {
      const desc = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, name);
      if (!desc || !desc.set) return;
      let value = el[name];
      Object.defineProperty(el, name, {
        configurable: true,
        enumerable: true,
        get() { return desc.get.call(this); },
        set(v) {
          const changed = value !== v;
          value = v;
          desc.set.call(this, v);
          if (changed) onChange(v);
        }
      });
    } catch (e) {}
  }

  function installSetSinkHook(el) {
    const orig = el.setSinkId;
    if (typeof orig !== 'function') return;
    el.setSinkId = function () {
      const r = orig.apply(this, arguments);
      if (audioCtx && typeof audioCtx.setSinkId === 'function') {
        try { audioCtx.setSinkId(arguments[0]); } catch (e) {}
      }
      return r;
    };
  }

  function resume() {
    if (audioCtx && audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
  }

  function claim(el) {
    if (claimed === el && chain) return;
    try {
      claimed = el;
      const native = nativeSourceMap.get(el);
      if (native) {
        audioCtx = native.ctx;
        nativeTargets = native.targets.length ? native.targets.slice() : [audioCtx.destination];
        hookState.how = 'native';
      } else {
        const AC = window.AudioContext || window.webkitAudioContext;
        audioCtx = new AC();
        nativeTargets = [audioCtx.destination];
        hookState.how = 'plugin';
      }
      buildChain(audioCtx);
      if (native) {
        const node = native.node;
        try { node.disconnect(); } catch (e) {}
        node.connect(chain.input);
        nativeTargets.forEach(t => {
          try { chain.volume.connect(t); } catch (e) {}
        });
        srcNode = node;
      } else {
        srcNode = audioCtx.createMediaElementSource(el);
        srcNode.connect(chain.input);
        chain.volume.connect(audioCtx.destination);
      }
      installSetSinkHook(el);
      el.addEventListener('play', resume, true);
      resume();
      setTimeout(resume, 300);
      setTimeout(resume, 1000);
      applyToChain();
      syncVolume();
      console.log('[AudioFX] 音效链已接入', hookState.how, BANDS.length + '段EQ');
    } catch (e) {
      hookState.err = String(e && e.message || e);
      console.error('[AudioFX] 接入音效链失败', e);
      claimed = null;
      chain = null;
    }
  }

  function maybeClaim(el) {
    if (!el || claimed || !el.crossOrigin || el.crossOrigin !== 'anonymous') return;
    if (el.preload === 'metadata') return;
    claim(el);
  }

  const origPlay = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function (...args) {
    if (this.tagName === 'AUDIO' && !claimed) maybeClaim(this);
    return origPlay.apply(this, args);
  };

  if (typeof window.Audio === 'function') {
    const OrigAudio = window.Audio;
    const WrappedAudio = function Audio(...args) {
      const el = new OrigAudio(...args);
      hookProp(el, 'crossOrigin', v => { if (v === 'anonymous') maybeClaim(el); });
      hookProp(el, 'preload', v => {
        // 播放器里存在 preload='metadata' 的时长探测音频，不能接管
        if (v === 'metadata' && claimed === el && srcNode && hookState.how === 'plugin') {
          try { srcNode.disconnect(); } catch (e) {}
          claimed = null;
          srcNode = null;
          chain = null;
        }
      });
      return el;
    };
    WrappedAudio.prototype = OrigAudio.prototype;
    try { Object.setPrototypeOf(WrappedAudio, OrigAudio); } catch (e) {}
    window.Audio = WrappedAudio;
  }

  function applyPreset(key) {
    const p = PRESETS[key];
    if (!p) return;
    settings.preset = key;
    settings.eq = p.eq.slice();
    settings.bass = p.bass;
    settings.reverb = p.reverb;
    settings.width = p.width;
    settings.preamp = p.preamp;
    settings.ir = p.ir || 'tight';
    // 动态压缩是独立开关，切换预设不改变用户的选择
    saveSettings();
    applyToChain();
    syncUI();
  }

  function updateSetting(key, value) {
    if (key === 'eq') {
      settings.eq = value.slice();
    } else {
      settings[key] = value;
    }
    if (key === 'eq' || key === 'bass' || key === 'reverb' || key === 'width' || key === 'preamp') {
      settings.preset = 'custom';
    }
    saveSettings();
    applyToChain();
    syncUI();
  }

  /* ---------------- 界面 ---------------- */

  function renderUI() {
    if (ui || !document.body) return;

    const btn = document.createElement('button');
    btn.className = 'mkfx-trigger';
    btn.type = 'button';
    btn.title = '音效增强 (Alt+Shift+F)';
    btn.innerHTML = '<span class="mkfx-trigger-icon">&#9881;</span><span>音效</span><i class="mkfx-dot"></i>';

    const panel = document.createElement('div');
    panel.className = 'mkfx-panel';
    panel.innerHTML = [
      '<div class="mkfx-header" data-drag="1">',
      '  <div class="mkfx-title"><span class="mkfx-title-icon">&#127911;</span> 音效增强</div>',
      '  <div class="mkfx-header-actions">',
      '    <label class="mkfx-switch" title="音效总开关"><input type="checkbox" class="mkfx-enable"><span class="mkfx-slider"></span></label>',
      '    <button type="button" class="mkfx-close" title="收起">&times;</button>',
      '  </div>',
      '</div>',
      '<div class="mkfx-body">',
      '  <div class="mkfx-preset-row"><select class="mkfx-preset"></select><button type="button" class="mkfx-reset" title="恢复全部默认参数">恢复默认</button></div>',
      '  <div class="mkfx-status">实时生效 · 切换预设无需重启歌曲</div>',
      '  <canvas class="mkfx-spectrum" width="340" height="42"></canvas>',
      '  <div class="mkfx-section-title">10 段均衡器 <span class="mkfx-hint">dB</span></div>',
      '  <div class="mkfx-eq"></div>',
      '  <div class="mkfx-extras"></div>',
      '</div>'
    ].join('');

    const presetSel = panel.querySelector('.mkfx-preset');
    const gFeatured = document.createElement('optgroup');
    gFeatured.label = '推荐音效';
    const gNormal = document.createElement('optgroup');
    gNormal.label = '常规音效';
    for (const [key, p] of Object.entries(PRESETS)) {
      const opt = document.createElement('option');
      opt.value = key;
      opt.textContent = p.name;
      (FEATURED.includes(key) ? gFeatured : gNormal).appendChild(opt);
    }
    presetSel.append(gFeatured, gNormal);
    const customOpt = document.createElement('option');
    customOpt.value = 'custom';
    customOpt.textContent = '自定义';
    presetSel.appendChild(customOpt);
    presetSel.addEventListener('change', () => {
      if (presetSel.value !== 'custom') applyPreset(presetSel.value);
    });
    panel.querySelector('.mkfx-reset').addEventListener('click', () => {
      const wasOpen = settings.open;
      settings = defaultSettings();
      settings.open = wasOpen;
      saveSettings();
      applyToChain();
      renderOpenState();
      syncUI();
      if (settings.open) startSpectrum();
    });

    const eqWrap = panel.querySelector('.mkfx-eq');
    const eqInputs = BANDS.map((freq, i) => {
      const col = document.createElement('div');
      col.className = 'mkfx-band';
      const val = document.createElement('span');
      val.className = 'mkfx-band-val';
      const inp = document.createElement('input');
      inp.type = 'range';
      inp.min = '-12';
      inp.max = '12';
      inp.step = '0.5';
      inp.className = 'mkfx-band-slider';
      inp.setAttribute('aria-label', freq + 'Hz');
      inp.addEventListener('input', () => {
        const next = settings.eq.slice();
        next[i] = Number(inp.value);
        updateSetting('eq', next);
      });
      const lab = document.createElement('span');
      lab.className = 'mkfx-band-lab';
      lab.textContent = freq >= 1000 ? (freq / 1000) + 'k' : String(freq);
      col.append(val, inp, lab);
      eqWrap.appendChild(col);
      return { inp, val };
    });

    const extras = [
      { key: 'preamp',     label: '前级增益', min: -12, max: 6,   step: 0.5, fmt: v => (v > 0 ? '+' : '') + v + ' dB' },
      { key: 'bass',       label: '低音增强', min: 0,   max: 100, step: 1,   fmt: v => v + '%' },
      { key: 'reverb',     label: '空间混响', min: 0,   max: 100, step: 1,   fmt: v => v + '%' },
      { key: 'width',      label: '立体声宽度', min: 50,max: 200, step: 5,   fmt: v => v + '%' },
      { key: 'balance',    label: '声道平衡', min: -100,max: 100, step: 1,   fmt: v => v === 0 ? '居中' : (v < 0 ? '左 ' : '右 ') + Math.abs(v) + '%' }
    ];
    const extraWrap = panel.querySelector('.mkfx-extras');
    const extraInputs = {};
    for (const ex of extras) {
      const row = document.createElement('div');
      row.className = 'mkfx-extra-row';
      const lab = document.createElement('span');
      lab.className = 'mkfx-extra-label';
      lab.textContent = ex.label;
      const inp = document.createElement('input');
      inp.type = 'range';
      inp.min = ex.min;
      inp.max = ex.max;
      inp.step = ex.step;
      const out = document.createElement('span');
      out.className = 'mkfx-extra-val';
      inp.addEventListener('input', () => updateSetting(ex.key, Number(inp.value)));
      row.append(lab, inp, out);
      extraWrap.appendChild(row);
      extraInputs[ex.key] = { inp, out, fmt: ex.fmt };
    }

    const compRow = document.createElement('label');
    compRow.className = 'mkfx-comp-row';
    compRow.title = '独立开关，不随预设改变';
    const compCheck = document.createElement('input');
    compCheck.type = 'checkbox';
    compCheck.className = 'mkfx-comp';
    compCheck.addEventListener('change', () => updateSetting('compressor', compCheck.checked));
    compRow.append(compCheck, document.createTextNode(' 动态压缩'));
    extraWrap.appendChild(compRow);

    const enableCheck = panel.querySelector('.mkfx-enable');
    enableCheck.addEventListener('change', () => updateSetting('enabled', enableCheck.checked));
    const statusEl = panel.querySelector('.mkfx-status');

    const setOpen = open => {
      settings.open = !!open;
      renderOpenState();
      saveSettings();
      if (settings.open) startSpectrum();
    };
    btn.addEventListener('click', e => {
      e.stopPropagation();
      setOpen(!settings.open);
    });
    panel.querySelector('.mkfx-close').addEventListener('click', () => setOpen(false));

    // 点击面板与按钮以外的空白区域，或按 Esc，收起面板
    document.addEventListener('mousedown', e => {
      if (!settings.open || !e.target || !e.target.closest) return;
      if (e.target.closest('.mkfx-panel, .mkfx-trigger')) return;
      setOpen(false);
    });
    document.addEventListener('keydown', e => {
      if (e.altKey && e.shiftKey && e.code === 'KeyF') {
        e.preventDefault();
        setOpen(!settings.open);
        return;
      }
      if (e.key === 'Escape' && settings.open) setOpen(false);
    });
    window.addEventListener('mkfx-open-panel', () => setOpen(true));

    // 拖动面板
    const header = panel.querySelector('.mkfx-header');
    let drag = null;
    header.addEventListener('mousedown', e => {
      if (e.target.closest('.mkfx-header-actions')) return;
      const rect = panel.getBoundingClientRect();
      drag = { dx: e.clientX - rect.left, dy: e.clientY - rect.top };
      panel.classList.add('mkfx-dragging');
      e.preventDefault();
    });
    document.addEventListener('mousemove', e => {
      if (!drag) return;
      const w = panel.offsetWidth || 364;
      const h = panel.offsetHeight || 400;
      const x = Math.max(4, Math.min(window.innerWidth - w - 4, e.clientX - drag.dx));
      const y = Math.max(4, Math.min(window.innerHeight - h - 4, e.clientY - drag.dy));
      panel.style.left = x + 'px';
      panel.style.top = y + 'px';
      panel.style.right = 'auto';
      panel.style.bottom = 'auto';
      settings.panelPos = { x, y };
    });
    document.addEventListener('mouseup', () => {
      if (!drag) return;
      drag = null;
      panel.classList.remove('mkfx-dragging');
      saveSettings();
    });

    document.body.appendChild(panel);
    document.body.appendChild(btn);
    ui = {
      btn, panel, presetSel, eqInputs, extraInputs, enableCheck, compCheck, statusEl,
      canvas: panel.querySelector('.mkfx-spectrum')
    };
    applyPanelPos();
    renderOpenState();
    syncUI();
    startSpectrum();
  }

  function applyPanelPos() {
    if (!ui || !settings.panelPos) return;
    const { x, y } = settings.panelPos;
    if (typeof x !== 'number' || typeof y !== 'number') return;
    const w = ui.panel.offsetWidth || 364;
    const h = ui.panel.offsetHeight || 400;
    ui.panel.style.left = Math.max(4, Math.min(window.innerWidth - w - 4, x)) + 'px';
    ui.panel.style.top = Math.max(4, Math.min(window.innerHeight - h - 4, y)) + 'px';
    ui.panel.style.right = 'auto';
    ui.panel.style.bottom = 'auto';
  }

  function renderOpenState() {
    if (!ui) return;
    ui.panel.classList.toggle('mkfx-open', !!settings.open);
    ui.btn.classList.toggle('mkfx-active', !!settings.enabled);
  }

  function syncUI() {
    if (!ui) return;
    ui.enableCheck.checked = !!settings.enabled;
    ui.compCheck.checked = !!settings.compressor;
    ui.presetSel.value = settings.preset;
    const active = document.activeElement;
    settings.eq.forEach((db, i) => {
      const ref = ui.eqInputs[i];
      if (ref.inp !== active) ref.inp.value = db;
      ref.val.textContent = (db > 0 ? '+' : '') + (Number.isInteger(db) ? db : db.toFixed(1));
    });
    for (const [key, ex] of Object.entries(ui.extraInputs)) {
      if (ex.inp !== active) ex.inp.value = settings[key];
      ex.out.textContent = ex.fmt(settings[key]);
    }
    ui.btn.classList.toggle('mkfx-active', !!settings.enabled);
    ui.statusEl.textContent = settings.enabled ? '实时生效 · 切换预设无需重启歌曲' : '音效已关闭';
    ui.statusEl.classList.toggle('is-off', !settings.enabled);
  }

  function startSpectrum() {
    if (rafId) return;
    const canvas = ui.canvas;
    const g = canvas.getContext('2d');
    const bins = new Uint8Array(128);
    const bars = 42;
    const draw = () => {
      if (!settings.open) {
        rafId = 0;
        return;
      }
      rafId = requestAnimationFrame(draw);
      g.clearRect(0, 0, canvas.width, canvas.height);
      const root = getComputedStyle(document.documentElement);
      const color = root.getPropertyValue('--primary-color').trim() || '#ff69b4';
      if (!analyser || !settings.enabled) {
        g.globalAlpha = 1;
        g.font = '11px sans-serif';
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillStyle = root.getPropertyValue('--text-color').trim() || '#888';
        g.fillText(settings.enabled ? '播放音乐后显示频谱' : '音效已关闭', canvas.width / 2, canvas.height / 2);
        return;
      }
      analyser.getByteFrequencyData(bins);
      let sum = 0, low = 0, mid = 0, high = 0;
      const w = canvas.width / bars;
      for (let i = 0; i < bars; i++) {
        const idx = Math.floor(Math.pow(i / bars, 1.4) * 100);
        const v = bins[idx] / 255;
        sum += v;
        if (i < 10) low += v;
        else if (i < 28) mid += v;
        else high += v;
        const h = Math.max(2, v * canvas.height);
        g.fillStyle = color;
        g.globalAlpha = 0.35 + v * 0.65;
        g.fillRect(i * w + 1, canvas.height - h, Math.max(2, w - 2), h);
      }
      g.globalAlpha = 1;
      audioLevel = sum / bars;
      audioBands = { low: low / 10, mid: mid / 18, high: high / 14 };
    };
    draw();
  }

  // document_start 注入时 body 尚未创建，等它出现再挂界面
  function waitBody() {
    if (document.body) { renderUI(); return; }
    document.addEventListener('DOMContentLoaded', renderUI, { once: true });
    setTimeout(renderUI, 200);
  }
  waitBody();

  window.__MoeKoeAudioFX = {
    __plugin: true,
    insert: claim,
    applyPreset,
    updateSetting,
    getProbe: () => ({ input: chain && chain.input, output: chain && chain.volume, analyser, ctx: audioCtx, audio: claimed, chain }),
    getSettings: () => Object.assign({}, settings, { eq: settings.eq.slice() }),
    getStatus: () => ({
      inserted: !!(chain && claimed),
      hook: hookState.how,
      err: hookState.err,
      ctxState: audioCtx ? audioCtx.state : 'none',
      level: audioLevel,
      bands: Object.assign({}, audioBands),
      settings: Object.assign({}, settings, { eq: settings.eq.slice() })
    }),
    presets: PRESETS
  };
})();

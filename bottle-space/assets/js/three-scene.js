// ============================================================
// Three.js 3D 场景 — 漂流瓶空间视觉效果
// 海面波浪 + 多主题粒子系统 + 月光照明 + 相机自动环绕
// 漂浮漂流瓶 + 投掷动画 + 水花粒子 + 多情绪主题切换
// ============================================================

// ★ 瓶子皮肤配置
const BOTTLE_SKINS = {
  classic: {
    glassColor: 0x88ccff,
    glassOpacity: 0.3,
    emissive: 0x112244,
    emissiveIntensity: 0.1,
    particles: null,
  },
  starry: {
    glassColor: 0x2244aa,
    glassOpacity: 0.35,
    emissive: 0x112244,
    emissiveIntensity: 0.2,
    particles: { color: 0xffffff, size: 0.04, count: 30, speed: 0.3 },
  },
  rose: {
    glassColor: 0xff8899,
    glassOpacity: 0.3,
    emissive: 0x331122,
    emissiveIntensity: 0.15,
    particles: { color: 0xffaacc, size: 0.05, count: 20, speed: 0.5, fall: true },
  },
  ghost: {
    glassColor: 0xccccff,
    glassOpacity: 0.15,
    emissive: 0x222244,
    emissiveIntensity: 0.05,
    particles: { color: 0xffffff, size: 0.06, count: 15, speed: 0.2, fog: true },
  },
  golden: {
    glassColor: 0xffcc00,
    glassOpacity: 0.35,
    emissive: 0x332200,
    emissiveIntensity: 0.3,
    particles: { color: 0xffdd66, size: 0.04, count: 25, speed: 0.4, glow: true },
  },
};

// ★ 情绪粒子配置
const EMOTION_PARTICLES = {
  joy: { color: 0xffcc44, count: 20, size: 0.05, speed: 1.5, mode: 'jump' },
  sadness: { color: 0x4488cc, count: 15, size: 0.04, speed: 0.8, mode: 'fall' },
  anxiety: { color: 0x9966cc, count: 25, size: 0.03, speed: 2.0, mode: 'spin', fog: true },
  anger: { color: 0xff3344, count: 15, size: 0.04, speed: 1.2, mode: 'flash' },
  calm: { color: 0xffffff, count: 12, size: 0.05, speed: 0.4, mode: 'float' },
};

const ThreeScene = (() => {
  let scene, camera, renderer, clock;
  let ocean, stars, moonLight, coolLight, ambientLight;
  let animationId;
  let cameraAngle = 0;
  let oceanBasePositions;
  let glowTexture;
  let lighthouseGroup = null;  // 灯塔组
  let lighthouseGlow = null;   // 灯塔发光球体
  let lighthouseSprite = null; // 灯塔光晕 Sprite
  let lighthouseActive = false; // 灯塔激活状态
  // ★ 灯塔光束系统
  let lighthouseBeamGroup = null;    // 光束组（旋转）
  let lighthouseBeamCones = [];      // 两个旋转光束锥体
  let lighthouseBeamAngle = 0;       // 光束旋转角度
  let lighthousePeriodicBeams = [];  // 周期性上升光束 { group, startTime, textSprite }
  let lighthouseSpecialBeam = null;  // 特殊金色光束
  let lighthouseSpecialText = null;  // 特殊光束文字
  let onlineCount = 0;              // 当前在线人数
  let lighthouseBeamTimer = 0;      // 周期性光束计时器
  let beamMessageCallback = null;   // 光束留言回调
  let bottles = [];           // 漂浮中的瓶子
  let fallingBottle = null;   // 正在投掷的瓶子
  let splashEffects = [];     // 活跃的水花粒子效果
  let themeParticles = null;  // 主题粒子系统（萤火虫/雨滴/花瓣/云朵）
  let currentTheme = 'night';  // 当前主题
  let targetTheme = 'night';   // 目标主题
  let themeProgress = 1.0;     // 过渡进度 0=旧主题, 1=目标主题
  let _prevRawTime = 0;        // 上一帧时间
  let _frameCount = 0;         // 帧计数器
  let currentMode = 'full';   // 'full' | 'lite'
  let soundMapMode = false;  // ★ 声音地图视角模式
  const defaultCameraPos = new THREE.Vector3(0, 3, 8);
  const defaultCameraLook = new THREE.Vector3(0, 0, 0);
  const soundMapCameraPos = new THREE.Vector3(0, 8, 2);
  const soundMapCameraLook = new THREE.Vector3(0, 0, 0);

  // ---- 预分配颜色对象（避免每帧 GC） ----
  const _lerpColorA = new THREE.Color();
  const _lerpColorB = new THREE.Color();

  // ============================================================
  // 主题配置表
  // ============================================================
  const THEMES = {
    day: {
      name: '白天',
      emoji: '☀️',
      sky: 0x87CEEB,
      ambientColor: 0x8899aa,
      ambientIntensity: 0.9,
      moonColor: 0xffe8c8,
      moonIntensity: 0.2,
      coolColor: 0x8899cc,
      coolIntensity: 0.3,
      fogColor: 0x87CEEB,
      fogDensity: 0.00008,
      oceanColor: 0x2a7a9a,
      starsOpacity: 0.1,
      particles: 'clouds',
      // UI 色调
      glassBg: 'rgba(135, 190, 210, 0.45)',
      glassBgHeavy: 'rgba(135, 190, 210, 0.7)',
      glassBgLight: 'rgba(135, 190, 210, 0.35)',
      glassBorder: 'rgba(255, 255, 255, 0.12)',
      glassBorderActive: 'rgba(255, 255, 255, 0.22)',
      bodyBg: 'linear-gradient(135deg, #87CEEB 0%, #a8d8ea 30%, #7ec8e0 60%, #8ecde6 100%)',
      textColor: '#2a4a5a',
      linkColor: '#3a7ca5',
      accentColor: '#3a7ca5',
      navBg: 'rgba(135, 190, 210, 0.75)',
      navText: '#2a4a5a',
    },
    night: {
      name: '黑夜',
      emoji: '🌙',
      sky: 0x0a1628,
      ambientColor: 0x1a2a4a,
      ambientIntensity: 0.6,
      moonColor: 0xffe8c8,
      moonIntensity: 1.5,
      coolColor: 0x4466aa,
      coolIntensity: 0.8,
      fogColor: 0x0a1628,
      fogDensity: 0.00025,
      oceanColor: 0x0d3a4a,
      starsOpacity: 0.8,
      particles: 'stars',
      glassBg: 'rgba(15, 30, 50, 0.65)',
      glassBgHeavy: 'rgba(15, 30, 50, 0.85)',
      glassBgLight: 'rgba(20, 38, 60, 0.5)',
      glassBorder: 'rgba(255, 255, 255, 0.08)',
      glassBorderActive: 'rgba(255, 255, 255, 0.15)',
      bodyBg: 'linear-gradient(135deg, #0a1628 0%, #0d2137 30%, #102a40 60%, #0a1e33 100%)',
      textColor: '#e0e8f0',
      linkColor: '#7cb8d4',
      accentColor: '#3a7ca5',
      navBg: 'rgba(15, 30, 50, 0.85)',
      navText: '#b0c8d8',
    },
    warm: {
      name: '温馨',
      emoji: '🌸',
      sky: 0x4a2a3a,
      ambientColor: 0xcc7799,
      ambientIntensity: 0.7,
      moonColor: 0xffaacc,
      moonIntensity: 2.0,
      coolColor: 0xcc6688,
      coolIntensity: 0.5,
      fogColor: 0xff8899,
      fogDensity: 0.00015,
      oceanColor: 0x3a2a3a,
      starsOpacity: 0.3,
      particles: 'fireflies',
      glassBg: 'rgba(85, 40, 60, 0.55)',
      glassBgHeavy: 'rgba(85, 40, 60, 0.78)',
      glassBgLight: 'rgba(85, 40, 60, 0.38)',
      glassBorder: 'rgba(255, 170, 200, 0.12)',
      glassBorderActive: 'rgba(255, 170, 200, 0.22)',
      bodyBg: 'linear-gradient(135deg, #3a1a2a 0%, #4a2a3a 30%, #5a3040 60%, #3a1a2a 100%)',
      textColor: '#f0d8e0',
      linkColor: '#f0a0b8',
      accentColor: '#e888a0',
      navBg: 'rgba(85, 40, 60, 0.8)',
      navText: '#e0b8c8',
    },
    melancholy: {
      name: '忧郁',
      emoji: '🌧️',
      sky: 0x2a3038,
      ambientColor: 0x3a3a4a,
      ambientIntensity: 0.5,
      moonColor: 0x8899aa,
      moonIntensity: 0.5,
      coolColor: 0x556688,
      coolIntensity: 0.4,
      fogColor: 0x3a4a5a,
      fogDensity: 0.00035,
      oceanColor: 0x2a3a4a,
      starsOpacity: 0.2,
      particles: 'rain',
      glassBg: 'rgba(40, 50, 60, 0.6)',
      glassBgHeavy: 'rgba(40, 50, 60, 0.82)',
      glassBgLight: 'rgba(40, 50, 60, 0.42)',
      glassBorder: 'rgba(180, 190, 200, 0.08)',
      glassBorderActive: 'rgba(180, 190, 200, 0.15)',
      bodyBg: 'linear-gradient(135deg, #1a2028 0%, #2a3038 30%, #2a3840 60%, #1a2228 100%)',
      textColor: '#c0c8d0',
      linkColor: '#7a8a9a',
      accentColor: '#6a7a8a',
      navBg: 'rgba(40, 50, 60, 0.85)',
      navText: '#a0a8b0',
    },
    romantic: {
      name: '浪漫',
      emoji: '💜',
      sky: 0x3a2a4a,
      ambientColor: 0x8866aa,
      ambientIntensity: 0.65,
      moonColor: 0xffaacc,
      moonIntensity: 1.8,
      coolColor: 0x9966cc,
      coolIntensity: 0.6,
      fogColor: 0x8866aa,
      fogDensity: 0.00015,
      oceanColor: 0x2a2a4a,
      starsOpacity: 0.5,
      particles: 'petals',
      glassBg: 'rgba(60, 40, 70, 0.55)',
      glassBgHeavy: 'rgba(60, 40, 70, 0.78)',
      glassBgLight: 'rgba(60, 40, 70, 0.38)',
      glassBorder: 'rgba(200, 150, 220, 0.12)',
      glassBorderActive: 'rgba(200, 150, 220, 0.22)',
      bodyBg: 'linear-gradient(135deg, #2a1a3a 0%, #3a2a4a 30%, #4a3050 60%, #2a1a3a 100%)',
      textColor: '#e8d8f0',
      linkColor: '#c8a0e0',
      accentColor: '#b080d0',
      navBg: 'rgba(60, 40, 70, 0.8)',
      navText: '#d0b8e0',
    },
  };

  const THEME_NAMES = Object.keys(THEMES);

  // ---- 可调参数 ----
  const CONFIG = {
    // 海面
    oceanSize: 80,
    oceanSegments: 150,
    oceanY: -4,
    oceanColor: 0x0d3a4a,
    oceanOpacity: 0.88,

    // 波浪
    waveSpeed: 0.5,
    waveAmplitude: 0.5,

    // 星空（基础粒子）
    starCount: 2000,
    starRotationSpeed: 0.0001,

    // 相机
    cameraHeight: 8,
    cameraDistance: 25,
    cameraLookY: -2,
    cameraOrbitSpeed: 0.00025,

    // 灯光（黑夜默认值）
    moonColor: 0xffe8c8,
    moonIntensity: 1.5,
    moonPosition: [10, 15, -5],
    coolColor: 0x4466aa,
    coolIntensity: 0.8,
    coolPosition: [-8, 8, 10],
    ambientColor: 0x1a2a4a,
    ambientIntensity: 0.6,

    // 漂流瓶
    bottleCount: 20,
    bottleFloatAmplitude: 0.25,
    bottleFloatSpeed: 0.8,
    bottleRotateSpeedMin: 0.002,
    bottleRotateSpeedMax: 0.008,
    bottleGlowOpacity: 0.5,
    bottleGlowSize: 2.5,
    bottleSpawnMargin: 0.75,
    bottleGlassOpacity: 0.35,

    // 空瓶视觉
    emptyGlassColor: 0x556677,
    emptyGlassOpacity: 0.2,
    emptyCorkColor: 0x5a4a3a,
    emptyPaperColor: 0xcccccc,
    // 有内容瓶视觉
    activeGlassColor: 0x88bbcc,
    activeGlassOpacity: 0.35,
    activeCorkColor: 0x8b6914,
    activePaperColor: 0xfffff5,
    // 闪烁（emissive 正弦波，金色调）
    bottleBlinkSpeed: 3.5,
    bottleBlinkEmissiveR: 1.0,
    bottleBlinkEmissiveG: 0.7,
    bottleBlinkEmissiveB: 0.05,

    // 语音瓶闪烁（青绿色调）
    voiceBlinkEmissiveR: 0.0,
    voiceBlinkEmissiveG: 0.9,
    voiceBlinkEmissiveB: 0.5,
    voiceGlowOpacity: 0.55,
    voiceGlowSize: 2.8,
    voiceTrembleAmount: 0.025,
    voiceRingPulseSpeed: 2.2,

    // 视频瓶闪烁（蓝紫色调）-- 视频上传功能新增
    videoBlinkEmissiveR: 0.3,
    videoBlinkEmissiveG: 0.2,
    videoBlinkEmissiveB: 0.9,
    videoGlowOpacity: 0.6,
    videoGlowSize: 3.0,
    videoRingPulseSpeed: 2.5,

    // ★ 匿名瓶配置
    anonymousGlassColor: 0x8899aa,
    anonymousGlassOpacity: 0.25,
    anonymousFogColor: 0xaaaaee,
    anonymousFogOpacity: 0.3,
    anonymousFogSize: 0.5,

    // 投掷动画
    bottleFallStartY: 18,
    bottleFallDuration: 1.8,
    splashParticleCount: 60,
    splashMaxLife: 2.5,

    // 主题过渡速度
    themeTransitionSpeed: 0.025,

    // 主题粒子数量
    fireflyCount: 80,
    rainCount: 300,
    petalCount: 60,
    cloudCount: 15,
  };

  // ============================================================
  // 初始化
  // ============================================================
  function init(options = {}) {
    const container = document.getElementById('three-container');
    if (!container) return;

    currentMode = options.mode || 'full';
    const isLite = currentMode === 'lite';

    // 应用初始主题
    if (options.theme && THEMES[options.theme]) {
      currentTheme = options.theme;
      targetTheme = options.theme;
    }

    clock = new THREE.Clock();

    const oceanSegs = isLite ? 80 : CONFIG.oceanSegments;
    const starCount = isLite ? 800 : CONFIG.starCount;
    const camOrbitSpeed = isLite ? 0.00008 : CONFIG.cameraOrbitSpeed;

    // ---- 场景 ----
    scene = new THREE.Scene();
    const defaultTheme = THEMES[currentTheme];
    scene.background = new THREE.Color(defaultTheme.sky);
    scene.fog = new THREE.FogExp2(defaultTheme.fogColor, defaultTheme.fogDensity);

    // ---- 相机 ----
    camera = new THREE.PerspectiveCamera(
      60, window.innerWidth / window.innerHeight, 0.1, 200
    );
    camera.position.set(0, CONFIG.cameraHeight, CONFIG.cameraDistance);
    camera.lookAt(0, CONFIG.cameraLookY, 0);

    // ---- 渲染器 ----
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    renderer.setSize(window.innerWidth, window.innerHeight);
    const isMobile = window.innerWidth < 768;
    renderer.setPixelRatio(isMobile ? Math.min(window.devicePixelRatio, 1.5) : Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = !isLite;
    container.appendChild(renderer.domElement);

    // ---- 光晕纹理 ----
    glowTexture = createGlowTexture();

    // ---- 灯光 ----
    createLights();

    // ---- 海面 ----
    createOcean(oceanSegs);

    // ---- 星空（基础星星，始终存在） ----
    createStars(starCount);

    // ---- 主题粒子 ----
    createThemeParticles(currentTheme);

    // ---- 漂流瓶 ----
    if (!isLite) {
      createBottles();
    }

    // ---- 灯塔 ----
    createLighthouse();

    // ---- 响应式 ----
    window.addEventListener('resize', onResize);

    // ---- 动画循环 ----
    animate(camOrbitSpeed);
    console.log('Three.js 3D 场景已初始化 (' + currentMode + ' 模式, 主题: ' + currentTheme + ')');
  }

  function initLite() {
    init({ mode: 'lite' });
  }

  // ============================================================
  // 光晕纹理
  // ============================================================
  function createGlowTexture() {
    const size = 128;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    gradient.addColorStop(0, 'rgba(255, 240, 200, 0.9)');
    gradient.addColorStop(0.15, 'rgba(255, 240, 200, 0.6)');
    gradient.addColorStop(0.4, 'rgba(255, 220, 160, 0.2)');
    gradient.addColorStop(0.7, 'rgba(200, 180, 140, 0.04)');
    gradient.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, size, size);
    return new THREE.CanvasTexture(canvas);
  }

  // ============================================================
  // 灯光
  // ============================================================
  function createLights() {
    ambientLight = new THREE.AmbientLight(CONFIG.ambientColor, CONFIG.ambientIntensity);
    scene.add(ambientLight);

    moonLight = new THREE.PointLight(CONFIG.moonColor, CONFIG.moonIntensity, 60, 1.5);
    moonLight.position.set(...CONFIG.moonPosition);
    scene.add(moonLight);

    coolLight = new THREE.PointLight(CONFIG.coolColor, CONFIG.coolIntensity, 50, 1.5);
    coolLight.position.set(...CONFIG.coolPosition);
    scene.add(coolLight);
  }

  // ============================================================
  // 海面
  // ============================================================
  function createOcean(segments = CONFIG.oceanSegments) {
    const geometry = new THREE.PlaneGeometry(
      CONFIG.oceanSize, CONFIG.oceanSize,
      segments, segments
    );
    geometry.rotateX(-Math.PI / 2);

    const positions = geometry.attributes.position;
    oceanBasePositions = new Float32Array(positions.count * 2);
    for (let i = 0; i < positions.count; i++) {
      oceanBasePositions[i * 2]     = positions.getX(i);
      oceanBasePositions[i * 2 + 1] = positions.getZ(i);
    }

    const material = new THREE.MeshPhongMaterial({
      color: CONFIG.oceanColor,
      specular: 0x335566,
      shininess: 30,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: CONFIG.oceanOpacity,
      flatShading: false,
    });

    ocean = new THREE.Mesh(geometry, material);
    ocean.position.y = CONFIG.oceanY;
    ocean.receiveShadow = true;
    scene.add(ocean);
  }

  // ============================================================
  // 星空（基础粒子，始终保留）
  // ============================================================
  function createStars(count = CONFIG.starCount) {
    const geometry = new THREE.BufferGeometry();
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);

    for (let i = 0; i < count; i++) {
      const i3 = i * 3;
      const radius = 30 + Math.random() * 40;
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);

      positions[i3]     = radius * Math.sin(phi) * Math.cos(theta);
      positions[i3 + 1] = Math.abs(radius * Math.sin(phi) * Math.sin(theta));
      positions[i3 + 2] = radius * Math.cos(phi);

      const c = Math.random();
      if (c < 0.6) {
        colors[i3] = 0.8 + Math.random() * 0.2;
        colors[i3 + 1] = 0.85 + Math.random() * 0.15;
        colors[i3 + 2] = 0.9 + Math.random() * 0.1;
      } else if (c < 0.85) {
        colors[i3] = 0.5 + Math.random() * 0.3;
        colors[i3 + 1] = 0.6 + Math.random() * 0.3;
        colors[i3 + 2] = 0.8 + Math.random() * 0.2;
      } else {
        colors[i3] = 0.9 + Math.random() * 0.1;
        colors[i3 + 1] = 0.7 + Math.random() * 0.2;
        colors[i3 + 2] = 0.5 + Math.random() * 0.3;
      }
    }

    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    const material = new THREE.PointsMaterial({
      size: 0.15,
      vertexColors: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      transparent: true,
      opacity: THEMES[currentTheme].starsOpacity,
    });

    stars = new THREE.Points(geometry, material);
    scene.add(stars);
  }

  // ============================================================
  // 主题粒子系统
  // ============================================================
  function removeThemeParticles() {
    if (themeParticles) {
      // 云朵是 Group，需要遍历子元素清理
      if (themeParticles.isGroup) {
        themeParticles.traverse(child => {
          if (child.geometry) child.geometry.dispose();
          if (child.material) child.material.dispose();
        });
      } else {
        if (themeParticles.geometry) themeParticles.geometry.dispose();
        if (themeParticles.material) themeParticles.material.dispose();
      }
      scene.remove(themeParticles);
      themeParticles = null;
    }
  }

  function createThemeParticles(themeName) {
    removeThemeParticles();
    const theme = THEMES[themeName];
    if (!theme) return;

    switch (theme.particles) {
      case 'fireflies':
        createFireflies();
        break;
      case 'rain':
        createRain();
        break;
      case 'petals':
        createPetals();
        break;
      case 'clouds':
        createClouds();
        break;
      case 'stars':
        // ★ 黑夜主题：创建流星系统
        createMeteors();
        break;
      default:
        // 使用基础星空，不创建额外粒子
        break;
    }
  }

  // ---- 萤火虫（温馨主题） ----
  function createFireflies() {
    const count = CONFIG.fireflyCount;
    const geometry = new THREE.BufferGeometry();
    const positions = new Float32Array(count * 3);
    const _meta = { velocities: new Float32Array(count * 3), phases: new Float32Array(count) };

    const halfOcean = CONFIG.oceanSize / 2;
    for (let i = 0; i < count; i++) {
      const i3 = i * 3;
      positions[i3] = (Math.random() - 0.5) * halfOcean * 1.5;
      positions[i3 + 1] = 1 + Math.random() * 8;
      positions[i3 + 2] = (Math.random() - 0.5) * halfOcean * 1.5;
      _meta.velocities[i3] = (Math.random() - 0.5) * 0.02;
      _meta.velocities[i3 + 1] = (Math.random() - 0.5) * 0.015;
      _meta.velocities[i3 + 2] = (Math.random() - 0.5) * 0.02;
      _meta.phases[i] = Math.random() * Math.PI * 2;
    }

    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));

    const material = new THREE.PointsMaterial({
      color: 0xff88aa,
      size: 0.25,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      transparent: true,
      opacity: 0.8,
    });

    themeParticles = new THREE.Points(geometry, material);
    themeParticles._meta = _meta;
    scene.add(themeParticles);
  }

  // ---- 雨滴（忧郁主题） ----
  function createRain() {
    const count = CONFIG.rainCount;
    const geometry = new THREE.BufferGeometry();
    const positions = new Float32Array(count * 3);
    const _meta = { speeds: new Float32Array(count) };

    const spread = CONFIG.oceanSize * 0.8;
    for (let i = 0; i < count; i++) {
      const i3 = i * 3;
      positions[i3] = (Math.random() - 0.5) * spread;
      positions[i3 + 1] = Math.random() * 20 - 5;
      positions[i3 + 2] = (Math.random() - 0.5) * spread;
      _meta.speeds[i] = 0.08 + Math.random() * 0.2;
    }

    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));

    const material = new THREE.PointsMaterial({
      color: 0x8899bb,
      size: 0.08,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      transparent: true,
      opacity: 0.5,
    });

    themeParticles = new THREE.Points(geometry, material);
    themeParticles._meta = _meta;
    scene.add(themeParticles);
  }

  // ---- 花瓣（浪漫主题） ----
  function createPetals() {
    const count = CONFIG.petalCount;
    const geometry = new THREE.BufferGeometry();
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const _meta = { speeds: new Float32Array(count * 3), phases: new Float32Array(count) };

    const spread = CONFIG.oceanSize * 0.6;
    for (let i = 0; i < count; i++) {
      const i3 = i * 3;
      positions[i3] = (Math.random() - 0.5) * spread;
      positions[i3 + 1] = 5 + Math.random() * 12;
      positions[i3 + 2] = (Math.random() - 0.5) * spread;
      _meta.speeds[i3] = (Math.random() - 0.5) * 0.01;
      _meta.speeds[i3 + 1] = -(0.008 + Math.random() * 0.025);
      _meta.speeds[i3 + 2] = (Math.random() - 0.5) * 0.01;
      _meta.phases[i] = Math.random() * Math.PI * 2;
      // 粉/白/浅紫颜色
      const colorChoice = Math.random();
      if (colorChoice < 0.5) {
        colors[i3] = 1.0; colors[i3 + 1] = 0.7; colors[i3 + 2] = 0.75;
      } else if (colorChoice < 0.8) {
        colors[i3] = 1.0; colors[i3 + 1] = 0.85; colors[i3 + 2] = 0.9;
      } else {
        colors[i3] = 0.8; colors[i3 + 1] = 0.55; colors[i3 + 2] = 0.9;
      }
    }

    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    const material = new THREE.PointsMaterial({
      size: 0.35,
      vertexColors: true,
      blending: THREE.NormalBlending,
      depthWrite: false,
      transparent: true,
      opacity: 0.75,
    });

    themeParticles = new THREE.Points(geometry, material);
    themeParticles._meta = _meta;
    scene.add(themeParticles);
  }

  // ---- 云朵（白天主题） ----
  function createClouds() {
    const count = CONFIG.cloudCount;
    const group = new THREE.Group();
    const _meta = [];
    const spread = CONFIG.oceanSize * 0.7;

    const cloudMaterial = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
    });

    for (let i = 0; i < count; i++) {
      const cloud = new THREE.Group();
      // 几个球体组成云朵形状
      const parts = 3 + Math.floor(Math.random() * 4);
      for (let j = 0; j < parts; j++) {
        const size = 1.5 + Math.random() * 3.5;
        const geo = new THREE.SphereGeometry(size, 8, 6);
        const mesh = new THREE.Mesh(geo, cloudMaterial);
        mesh.position.set((Math.random() - 0.5) * 4, (Math.random() - 0.5) * 1.5, (Math.random() - 0.5) * 4);
        cloud.add(mesh);
      }
      cloud.position.set(
        (Math.random() - 0.5) * spread,
        10 + Math.random() * 8,
        (Math.random() - 0.5) * spread
      );
      group.add(cloud);
      _meta.push({
        mesh: cloud,
        speedX: (Math.random() - 0.5) * 0.04,
        speedZ: (Math.random() - 0.5) * 0.04,
        baseY: cloud.position.y,
        boundsX: spread,
        boundsZ: spread,
      });
    }

    themeParticles = group;
    themeParticles._meta = _meta;
    scene.add(themeParticles);
  }

  // ---- ★ 流星（黑夜主题） ----
  function createMeteors() {
    // 流星：快速移动的粒子线，偶尔出现
    const count = 5;  // 同时最多5颗流星
    const geometry = new THREE.BufferGeometry();
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const _meta = {
      velocities: new Float32Array(count * 3),
      lifetimes: new Float32Array(count),
      cooldowns: new Float32Array(count),
    };

    const spread = CONFIG.oceanSize * 0.6;
    for (let i = 0; i < count; i++) {
      const i3 = i * 3;
      // 初始位置：天空高处
      positions[i3] = (Math.random() - 0.5) * spread;
      positions[i3 + 1] = 10 + Math.random() * 10;
      positions[i3 + 2] = (Math.random() - 0.5) * spread;
      // 速度：斜向下
      _meta.velocities[i3] = -0.15 - Math.random() * 0.3;
      _meta.velocities[i3 + 1] = -0.1 - Math.random() * 0.2;
      _meta.velocities[i3 + 2] = (Math.random() - 0.5) * 0.05;
      _meta.lifetimes[i] = 0;
      _meta.cooldowns[i] = Math.random() * 8; // 随机初始冷却
      // 白色/淡金色
      colors[i3] = 1.0;
      colors[i3 + 1] = 0.85 + Math.random() * 0.15;
      colors[i3 + 2] = 0.7 + Math.random() * 0.3;
    }

    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    const material = new THREE.PointsMaterial({
      size: 0.3,
      vertexColors: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      transparent: true,
      opacity: 0.9,
    });

    themeParticles = new THREE.Points(geometry, material);
    themeParticles._meta = _meta;
    scene.add(themeParticles);
  }

  // ============================================================
  // 主题切换
  // ============================================================
  function applyTheme(themeName) {
    if (!THEMES[themeName]) return;
    if (targetTheme === themeName) return;
    targetTheme = themeName;
    themeProgress = 0.0; // 开始过渡
    console.log('主题切换:', currentTheme, '→', themeName);
  }

  function getCurrentTheme() {
    return currentTheme;
  }

  function getThemeNames() {
    return THEME_NAMES;
  }

  function getThemeInfo(name) {
    const t = THEMES[name];
    if (!t) return null;
    return { name: t.name, emoji: t.emoji };
  }

  // ============================================================
  // 瓶子模型
  // ============================================================
  function createBottleModel(isEmpty = true, isAnonymous = false) {
    const glassColor = isAnonymous ? CONFIG.anonymousGlassColor
      : (isEmpty ? CONFIG.emptyGlassColor : CONFIG.activeGlassColor);
    const glassOpacity = isAnonymous ? CONFIG.anonymousGlassOpacity
      : (isEmpty ? CONFIG.emptyGlassOpacity : CONFIG.activeGlassOpacity);
    const corkColor = isEmpty ? CONFIG.emptyCorkColor : CONFIG.activeCorkColor;
    const paperColor = isEmpty ? CONFIG.emptyPaperColor : CONFIG.activePaperColor;

    const group = new THREE.Group();
    const glassMaterial = new THREE.MeshPhongMaterial({
      color: glassColor,
      specular: isEmpty ? 0x666666 : 0xffffff,
      shininess: isEmpty ? 30 : 100,
      transparent: true,
      opacity: glassOpacity,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    const body = new THREE.Mesh(new THREE.SphereGeometry(0.35, 32, 24), glassMaterial);
    body.scale.set(1, 1.6, 1);
    group.add(body);

    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 0.45, 16), glassMaterial);
    neck.position.y = 0.65;
    group.add(neck);

    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.025, 8, 16), glassMaterial);
    rim.position.y = 0.875;
    group.add(rim);

    const cork = new THREE.Mesh(
      new THREE.CylinderGeometry(0.07, 0.08, 0.18, 12),
      new THREE.MeshPhongMaterial({
        color: corkColor,
        specular: isEmpty ? 0x222222 : 0x332211,
        shininess: isEmpty ? 4 : 8,
      })
    );
    cork.position.y = 0.98;
    group.add(cork);

    const paper = new THREE.Mesh(
      new THREE.PlaneGeometry(0.25, 0.45),
      new THREE.MeshBasicMaterial({ color: paperColor, side: THREE.DoubleSide })
    );
    paper.position.y = 0.05;
    paper.rotation.x = -0.2;
    paper.rotation.z = 0.15;
    group.add(paper);

    // ★ 匿名瓶：添加薄雾粒子环绕
    if (isAnonymous) {
      const fogGeo = new THREE.SphereGeometry(CONFIG.anonymousFogSize, 16, 16);
      const fogMat = new THREE.MeshBasicMaterial({
        color: CONFIG.anonymousFogColor,
        transparent: true,
        opacity: CONFIG.anonymousFogOpacity,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const fogMesh = new THREE.Mesh(fogGeo, fogMat);
      fogMesh.userData.isFogParticle = true;
      group.add(fogMesh);
    }

    // ★ 声音地图：波形平面（初始隐藏，通过 setWaveformPlane 设置）
    const waveformPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(0.3, 0.5),
      new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide, transparent: true, opacity: 0, depthWrite: false })
    );
    waveformPlane.position.y = 0.05;
    waveformPlane.rotation.x = -0.2;
    waveformPlane.rotation.z = 0.15;
    waveformPlane.name = 'waveformPlane';
    waveformPlane.visible = false;
    group.add(waveformPlane);

    // 检查是否需要好友光晕
    if (group.userData && group.userData.isFriendBottle) {
      const glowGeo = new THREE.RingGeometry(0.8, 1.0, 32);
      const glowMat = new THREE.MeshBasicMaterial({
        color: 0xffaa00,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.4,
      });
      const glow = new THREE.Mesh(glowGeo, glowMat);
      glow.position.y = -0.1;
      glow.rotation.x = -Math.PI / 2;
      glow.name = 'friendGlow';
      group.add(glow);
    }

    return group;
  }

  // ============================================================
  // 批量生成漂流瓶
  // ============================================================
  function createBottles() {
    const halfSize = (CONFIG.oceanSize / 2) * CONFIG.bottleSpawnMargin;

    for (let i = 0; i < CONFIG.bottleCount; i++) {
      const baseX = (Math.random() - 0.5) * halfSize * 2;
      const baseZ = (Math.random() - 0.5) * halfSize * 2;
      const model = createBottleModel(true);
      const scaleVar = 0.85 + Math.random() * 0.3;
      model.scale.setScalar(scaleVar);
      model.rotation.set(
        (Math.random() - 0.5) * 0.3,
        Math.random() * Math.PI * 2,
        (Math.random() - 0.5) * 0.2
      );
      model.position.set(baseX, 0, baseZ);

      scene.add(model);

      bottles.push({
        group: model,
        glow: null,
        bodyMesh: null,
        ring: null,
        baseX, baseZ,
        originalScale: scaleVar,
        floatPhase: Math.random() * Math.PI * 2,
        rotateSpeed: CONFIG.bottleRotateSpeedMin +
          Math.random() * (CONFIG.bottleRotateSpeedMax - CONFIG.bottleRotateSpeedMin),
        tiltAmount: (Math.random() - 0.5) * 0.15,
        isEmpty: true,
        bottleType: 'empty',
      });
    }
  }

  // ============================================================
  // 文字 Sprite（用于光束中的留言片段）
  // ============================================================
  function createTextSprite(text, color = '#ffe8b0', fontSize = 48) {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');
    ctx.font = `bold ${fontSize}px "PingFang SC", "Microsoft YaHei", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    // 描边增强可读性
    ctx.strokeStyle = 'rgba(0,0,0,0.5)';
    ctx.lineWidth = 4;
    ctx.strokeText(text, 256, 64);
    ctx.fillStyle = color;
    ctx.fillText(text, 256, 64);
    const texture = new THREE.CanvasTexture(canvas);
    texture.minFilter = THREE.LinearFilter;
    const spriteMat = new THREE.SpriteMaterial({
      map: texture,
      transparent: true,
      opacity: 1,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const sprite = new THREE.Sprite(spriteMat);
    sprite.scale.set(6, 1.5, 1);
    return sprite;
  }

  // ============================================================
  // 灯塔模型
  // ============================================================
  function createLighthouse() {
    lighthouseGroup = new THREE.Group();
    lighthouseGroup.userData.isLighthouse = true;

    // 底座
    const baseGeo = new THREE.CylinderGeometry(0.6, 0.65, 0.3, 24);
    const baseMat = new THREE.MeshPhongMaterial({ color: 0x555555, specular: 0x222222, shininess: 10 });
    const base = new THREE.Mesh(baseGeo, baseMat);
    base.position.y = 0.15;
    lighthouseGroup.add(base);

    // 塔身
    const towerGeo = new THREE.CylinderGeometry(0.3, 0.35, 2.5, 24);
    const towerMat = new THREE.MeshPhongMaterial({ color: 0x888888, specular: 0x333333, shininess: 15 });
    const tower = new THREE.Mesh(towerGeo, towerMat);
    tower.position.y = 1.55;
    lighthouseGroup.add(tower);

    // 塔顶
    const roofGeo = new THREE.ConeGeometry(0.4, 0.6, 24);
    const roofMat = new THREE.MeshPhongMaterial({ color: 0x666666, specular: 0x222222, shininess: 10 });
    const roof = new THREE.Mesh(roofGeo, roofMat);
    roof.position.y = 2.95;
    lighthouseGroup.add(roof);

    // 发光球体
    const glowGeo = new THREE.SphereGeometry(0.22, 16, 16);
    const glowMat = new THREE.MeshPhongMaterial({
      color: 0xffcc44,
      emissive: 0xffaa00,
      emissiveIntensity: 0.8,
      specular: 0x111111,
      shininess: 5,
    });
    lighthouseGlow = new THREE.Mesh(glowGeo, glowMat);
    lighthouseGlow.position.y = 3.3;
    lighthouseGroup.add(lighthouseGlow);

    // ★ 旋转光束组
    lighthouseBeamGroup = new THREE.Group();
    lighthouseBeamGroup.position.y = 3.3;
    lighthouseGroup.add(lighthouseBeamGroup);

    // 两个交叉旋转的光束锥体（半透明）
    const beamGeo = new THREE.ConeGeometry(0.08, 3.5, 8, 1, true);
    for (let i = 0; i < 2; i++) {
      const beamMat = new THREE.MeshBasicMaterial({
        color: i === 0 ? 0xffdd88 : 0xffcc44,
        transparent: true,
        opacity: 0.15,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const beam = new THREE.Mesh(beamGeo, beamMat);
      beam.rotation.x = Math.PI / 2; // 水平指向
      beam.rotation.z = i * Math.PI / 2; // 两个光束垂直交叉
      beam.position.y = 1.75;
      lighthouseBeamCones.push(beam);
      lighthouseBeamGroup.add(beam);
    }

    // 位置
    lighthouseGroup.position.set(-18, 0, -15);

    scene.add(lighthouseGroup);
  }

  function setLighthouseActive(active) {
    lighthouseActive = active;
    if (!lighthouseGlow) return;

    if (active) {
      lighthouseGlow.material.emissive.set(0xffcc00);
      lighthouseGlow.material.emissiveIntensity = 1.5;

      if (!lighthouseSprite && lighthouseGroup && glowTexture) {
        lighthouseSprite = new THREE.Sprite(new THREE.SpriteMaterial({
          map: glowTexture,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          transparent: true,
          opacity: 0.7,
        }));
        lighthouseSprite.scale.set(2.0, 2.0, 1);
        lighthouseSprite.position.y = 3.3;
        lighthouseGroup.add(lighthouseSprite);
      }
    } else {
      lighthouseGlow.material.emissive.set(0x000000);
      lighthouseGlow.material.emissiveIntensity = 0;

      if (lighthouseSprite) {
        lighthouseGroup.remove(lighthouseSprite);
        lighthouseSprite.material.dispose();
        lighthouseSprite = null;
      }
    }
  }

  function isLighthouseActive() {
    return lighthouseActive;
  }

  // ============================================================
  // 周期性光束：创建上升光束 + 文字 Sprite
  // ============================================================
  function createPeriodicBeam(text) {
    if (!lighthouseGroup) return;
    const beamGroup = new THREE.Group();
    // 从灯塔顶部开始
    beamGroup.position.copy(lighthouseGroup.position);
    beamGroup.position.y += 3.3;

    // 光柱（细圆柱）
    const pillarGeo = new THREE.CylinderGeometry(0.06, 0.06, 4, 8);
    const pillarMat = new THREE.MeshBasicMaterial({
      color: 0xffdd88,
      transparent: true,
      opacity: 0.3,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    pillarMat.userData = { baseOpacity: 0.3 };
    const pillar = new THREE.Mesh(pillarGeo, pillarMat);
    pillar.position.y = 2;
    beamGroup.add(pillar);

    // 文字 Sprite
    const sprite = createTextSprite(text, '#ffe8b0', 40);
    sprite.position.y = 4.5;
    sprite.material.userData = { baseOpacity: 0.8 };
    sprite.scale.set(5, 1.2, 1);
    beamGroup.add(sprite);

    scene.add(beamGroup);
    lighthousePeriodicBeams.push({
      group: beamGroup,
      startTime: clock.getElapsedTime(),
    });
  }

  // ============================================================
  // 外部控制：设置在线人数
  // ============================================================
  function setOnlineCount(count) {
    onlineCount = count;
  }

  // ============================================================
  // 外部控制：触发特殊金色光束
  // ============================================================
  function triggerSpecialBeam(text, username) {
    if (!lighthouseGroup) return;
    // 如果已有特殊光束，先移除
    if (lighthouseSpecialBeam) {
      scene.remove(lighthouseSpecialBeam.group);
      lighthouseSpecialBeam.group.traverse(c => {
        if (c.geometry) c.geometry.dispose();
        if (c.material) { if (c.material.map) c.material.map.dispose(); c.material.dispose(); }
      });
      lighthouseSpecialBeam = null;
    }
    if (lighthouseSpecialText) {
      scene.remove(lighthouseSpecialText);
      if (lighthouseSpecialText.material) {
        if (lighthouseSpecialText.material.map) lighthouseSpecialText.material.map.dispose();
        lighthouseSpecialText.material.dispose();
      }
      lighthouseSpecialText = null;
    }

    // 金色光束
    const beamGroup = new THREE.Group();
    beamGroup.position.copy(lighthouseGroup.position);
    beamGroup.position.y += 3.3;

    const pillarGeo = new THREE.CylinderGeometry(0.12, 0.12, 6, 8);
    const pillarMat = new THREE.MeshBasicMaterial({
      color: 0xffcc00,
      transparent: true,
      opacity: 0.5,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    pillarMat.userData = { baseOpacity: 0.5 };
    const pillar = new THREE.Mesh(pillarGeo, pillarMat);
    pillar.position.y = 3;
    beamGroup.add(pillar);

    // 光晕粒子环绕
    const particlesGeo = new THREE.BufferGeometry();
    const pCount = 40;
    const pPositions = new Float32Array(pCount * 3);
    for (let i = 0; i < pCount; i++) {
      const angle = Math.random() * Math.PI * 2;
      const r = 0.3 + Math.random() * 0.5;
      pPositions[i * 3] = Math.cos(angle) * r;
      pPositions[i * 3 + 1] = Math.random() * 6;
      pPositions[i * 3 + 2] = Math.sin(angle) * r;
    }
    particlesGeo.setAttribute('position', new THREE.BufferAttribute(pPositions, 3));
    const particlesMat = new THREE.PointsMaterial({
      color: 0xffdd44,
      size: 0.08,
      transparent: true,
      opacity: 0.6,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    particlesMat.userData = { baseOpacity: 0.6 };
    const particles = new THREE.Points(particlesGeo, particlesMat);
    beamGroup.add(particles);

    scene.add(beamGroup);
    lighthouseSpecialBeam = { group: beamGroup, startTime: clock.getElapsedTime() };

    // 屏幕中央大字
    const textSprite = createTextSprite(text, '#ffdd44', 56);
    textSprite.position.set(0, 1.5, 0);
    textSprite.scale.set(8, 2, 1);
    textSprite.material.opacity = 0;
    scene.add(textSprite);
    lighthouseSpecialText = textSprite;

    console.log('特殊光束触发:', text, '来自:', username);
  }

  // ============================================================
  // 外部控制：设置光束留言获取回调
  // ============================================================
  function setBeamMessageFetcher(callback) {
    beamMessageCallback = callback;
  }

  // ============================================================
  // 激活瓶子
  // ============================================================
  function activateBottle(index, bottleType = 'text', isAnonymous = false) {
    if (index < 0 || index >= bottles.length) return;
    const b = bottles[index];
    if (!b.isEmpty) return;

    b.isEmpty = false;
    b.bottleType = bottleType;
    b.isAnonymous = isAnonymous;  // ★ 匿名标记

    const glassColor = isAnonymous ? CONFIG.anonymousGlassColor : CONFIG.activeGlassColor;
    const glassOpacity = isAnonymous ? CONFIG.anonymousGlassOpacity : CONFIG.activeGlassOpacity;

    b.group.traverse((child) => {
      if (!child.isMesh || !child.material) return;
      const mats = Array.isArray(child.material) ? child.material : [child.material];
      mats.forEach((m) => {
        if (m.transparent && m.opacity !== undefined) {
          m.color.set(glassColor);
          if (m.specular) m.specular.set(isAnonymous ? 0x6688aa : 0xffffff);
          m.shininess = isAnonymous ? 50 : 100;
          m.opacity = glassOpacity;
        } else if (m.color && m.color.isColor && !m.transparent) {
          m.color.set(CONFIG.activeCorkColor);
          if (m.specular) m.specular.set(0x332211);
          m.shininess = 8;
        }
      });
    });

    b.group.children.forEach((child) => {
      if (child.isMesh && child.geometry.type === 'SphereGeometry') {
        child.material.emissive = new THREE.Color(0x000000);
        child.material.emissiveIntensity = 0;
        b.bodyMesh = child;
      }
      if (child.isMesh && child.material.isMeshBasicMaterial) {
        child.material.color.set(CONFIG.activePaperColor);
      }
    });

    const glowOpacity = bottleType === 'voice' ? CONFIG.voiceGlowOpacity
      : (bottleType === 'video' ? CONFIG.videoGlowOpacity : CONFIG.bottleGlowOpacity);
    const glowSize = bottleType === 'voice' ? CONFIG.voiceGlowSize
      : (bottleType === 'video' ? CONFIG.videoGlowSize : CONFIG.bottleGlowSize);

    const glow = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glowTexture,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      transparent: true,
      opacity: isAnonymous ? glowOpacity * 0.5 : glowOpacity,
    }));
    glow.scale.set(glowSize, glowSize, 1);
    glow.position.y = -0.15;
    b.group.add(glow);
    b.glow = glow;

    if (bottleType === 'voice') {
      const ringGeo = new THREE.TorusGeometry(0.45, 0.015, 8, 32);
      const ringMat = new THREE.MeshBasicMaterial({
        color: 0x00ffcc,
        transparent: true,
        opacity: 0.4,
        depthWrite: false,
      });
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = -0.1;
      b.group.add(ring);
      b.ring = ring;
    }

    // 视频瓶：蓝紫色光环 + 胶片图标 Sprite -- 视频上传功能新增
    if (bottleType === 'video') {
      const ringGeo = new THREE.TorusGeometry(0.45, 0.015, 8, 32);
      const ringMat = new THREE.MeshBasicMaterial({
        color: 0x6644cc,
        transparent: true,
        opacity: 0.5,
        depthWrite: false,
      });
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = -0.1;
      b.group.add(ring);
      b.ring = ring;

      // 胶片图标浮标
      const filmCanvas = document.createElement('canvas');
      filmCanvas.width = 64; filmCanvas.height = 64;
      const ctx = filmCanvas.getContext('2d');
      ctx.font = '36px serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('🎥', 32, 32);
      const filmTex = new THREE.CanvasTexture(filmCanvas);
      const filmSprite = new THREE.Sprite(new THREE.SpriteMaterial({
        map: filmTex,
        blending: THREE.NormalBlending,
        depthWrite: false,
        transparent: true,
        opacity: 0.85,
      }));
      filmSprite.scale.set(0.6, 0.6, 1);
      filmSprite.position.y = 0.9;
      b.group.add(filmSprite);
      b.filmIcon = filmSprite;
    }
  }

  // ============================================================
  // 投掷新瓶子
  // ============================================================
  function startFallingBottle(messageId, bottleType = 'text') {
    const halfSize = (CONFIG.oceanSize / 2) * CONFIG.bottleSpawnMargin;
    const targetX = (Math.random() - 0.5) * halfSize * 2;
    const targetZ = (Math.random() - 0.5) * halfSize * 2;
    const model = createBottleModel(false);
    const scaleVar = 0.9 + Math.random() * 0.2;
    model.scale.setScalar(scaleVar);
    model.position.set(targetX, CONFIG.bottleFallStartY, targetZ);
    model.rotation.set(Math.random() * 0.5, Math.random() * Math.PI * 2, Math.random() * 0.5);

    const glowOpacity = bottleType === 'voice' ? CONFIG.voiceGlowOpacity
      : (bottleType === 'video' ? CONFIG.videoGlowOpacity : CONFIG.bottleGlowOpacity);
    const glowSize = bottleType === 'voice' ? CONFIG.voiceGlowSize
      : (bottleType === 'video' ? CONFIG.videoGlowSize : CONFIG.bottleGlowSize);

    const glow = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glowTexture,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      transparent: true,
      opacity: glowOpacity * 1.5,
    }));
    glow.scale.set(glowSize, glowSize, 1);
    glow.position.y = -0.15;
    model.add(glow);

    // 视频瓶光环 + 胶片图标 -- 视频上传功能新增
    let ring = null;
    let filmIcon = null;
    if (bottleType === 'video') {
      const ringGeo = new THREE.TorusGeometry(0.45, 0.015, 8, 32);
      const ringMat = new THREE.MeshBasicMaterial({
        color: 0x6644cc,
        transparent: true,
        opacity: 0.5,
        depthWrite: false,
      });
      ring = new THREE.Mesh(ringGeo, ringMat);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = -0.1;
      model.add(ring);

      const filmCanvas = document.createElement('canvas');
      filmCanvas.width = 64; filmCanvas.height = 64;
      const ctx = filmCanvas.getContext('2d');
      ctx.font = '36px serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('🎥', 32, 32);
      const filmTex = new THREE.CanvasTexture(filmCanvas);
      filmIcon = new THREE.Sprite(new THREE.SpriteMaterial({
        map: filmTex,
        blending: THREE.NormalBlending,
        depthWrite: false,
        transparent: true,
        opacity: 0.85,
      }));
      filmIcon.scale.set(0.6, 0.6, 1);
      filmIcon.position.y = 0.9;
      model.add(filmIcon);
    }

    scene.add(model);

    fallingBottle = {
      group: model,
      glow,
      ring,          // 视频上传功能新增
      filmIcon,      // 视频上传功能新增
      targetX, targetZ,
      startTime: clock.getElapsedTime(),
      fallStartY: CONFIG.bottleFallStartY,
      phase: 'falling',
      messageId,
      bottleType,
      splashCreated: false,
      originalScale: scaleVar,
      floatPhase: Math.random() * Math.PI * 2,
      rotateSpeed: CONFIG.bottleRotateSpeedMin +
        Math.random() * (CONFIG.bottleRotateSpeedMax - CONFIG.bottleRotateSpeedMin),
      tiltAmount: (Math.random() - 0.5) * 0.15,
    };
    console.log('投掷瓶子动画开始:', messageId, '类型:', bottleType);
  }

  // ============================================================
  // 水花粒子效果
  // ============================================================
  function createSplashEffect(x, y, z) {
    const count = CONFIG.splashParticleCount;
    const geometry = new THREE.BufferGeometry();
    const positions = new Float32Array(count * 3);
    const velocities = new Float32Array(count * 3);
    const lifetimes = new Float32Array(count);

    for (let i = 0; i < count; i++) {
      const i3 = i * 3;
      positions[i3] = x;
      positions[i3 + 1] = y;
      positions[i3 + 2] = z;

      const angle = Math.random() * Math.PI * 2;
      const speed = 0.08 + Math.random() * 0.45;
      velocities[i3] = Math.cos(angle) * speed;
      velocities[i3 + 1] = 0.15 + Math.random() * 0.55;
      velocities[i3 + 2] = Math.sin(angle) * speed;

      lifetimes[i] = 0.6 + Math.random() * 1.2;
    }

    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));

    const material = new THREE.PointsMaterial({
      color: 0xaaddff,
      size: 0.12,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      transparent: true,
      opacity: 0.85,
    });

    const points = new THREE.Points(geometry, material);
    scene.add(points);

    splashEffects.push({
      points, velocities, lifetimes, count,
      startTime: clock.getElapsedTime(),
      maxLife: CONFIG.splashMaxLife,
    });
  }

  // ============================================================
  // 瓶子高亮
  // ============================================================
  function highlightBottle(index) {
    if (index < 0 || index >= bottles.length) return;
    const b = bottles[index];
    if (b.isEmpty) return;
    const isVoice = b.bottleType === 'voice';
    const isVideo = b.bottleType === 'video';
    const glowOpacity = isVoice ? CONFIG.voiceGlowOpacity
      : (isVideo ? CONFIG.videoGlowOpacity : CONFIG.bottleGlowOpacity);
    const glowSize = isVoice ? CONFIG.voiceGlowSize
      : (isVideo ? CONFIG.videoGlowSize : CONFIG.bottleGlowSize);
    b.group.scale.setScalar(b.originalScale * 1.18);
    b.glow.material.opacity = glowOpacity * 2.8;
    b.glow.scale.set(glowSize * 1.5, glowSize * 1.5, 1);
    b.group.traverse((child) => {
      if (child.isMesh && child.material && child.material.transparent && child.material.opacity < 0.5) {
        child.material._origOpacity = child.material._origOpacity || child.material.opacity;
        child.material.opacity = Math.min(child.material._origOpacity * 1.6, 0.7);
      }
    });
  }

  function unhighlightBottle(index) {
    if (index < 0 || index >= bottles.length) return;
    const b = bottles[index];
    if (b.isEmpty) return;
    const isVoice = b.bottleType === 'voice';
    const isVideo = b.bottleType === 'video';
    const glowOpacity = isVoice ? CONFIG.voiceGlowOpacity
      : (isVideo ? CONFIG.videoGlowOpacity : CONFIG.bottleGlowOpacity);
    const glowSize = isVoice ? CONFIG.voiceGlowSize
      : (isVideo ? CONFIG.videoGlowSize : CONFIG.bottleGlowSize);
    b.group.scale.setScalar(b.originalScale);
    b.glow.material.opacity = glowOpacity;
    b.glow.scale.set(glowSize, glowSize, 1);
    b.group.traverse((child) => {
      if (child.isMesh && child.material && child.material._origOpacity !== undefined) {
        child.material.opacity = child.material._origOpacity;
      }
    });
  }

  // ============================================================
  // 波浪高度计算
  // ============================================================
  function getWaveHeight(x, z, time) {
    const A = CONFIG.waveAmplitude;
    return (
      Math.sin(x * 0.3 + time * 0.8) * A * 1.0 +
      Math.cos(z * 0.4 + time * 0.6) * A * 0.8 +
      Math.sin((x + z) * 0.25 + time * 1.1) * A * 0.6 +
      Math.cos((x - z) * 0.35 + time * 0.7) * A * 0.5 +
      Math.sin(x * 0.15 + z * 0.2 + time * 0.45) * A * 0.35
    );
  }

  // ============================================================
  // 动画循环
  // ============================================================
  function animate(camOrbitSpeed = CONFIG.cameraOrbitSpeed) {
    animationId = requestAnimationFrame(() => animate(camOrbitSpeed));

    const rawTime = clock.getElapsedTime();
    const time = rawTime * CONFIG.waveSpeed;
    const dt = Math.min(rawTime - _prevRawTime, 0.1);
    _prevRawTime = rawTime;

    // ---- 主题过渡 ----
    themeProgress += (1.0 - themeProgress) * CONFIG.themeTransitionSpeed;
    const p = Math.min(themeProgress, 1.0);

    if (p >= 0.995 && currentTheme !== targetTheme) {
      // 过渡完成，切换主题并进行粒子交换
      currentTheme = targetTheme;
      themeProgress = 1.0;
      createThemeParticles(currentTheme);
    }

    const fromTheme = THEMES[currentTheme];
    const toTheme = THEMES[targetTheme];

    if (fromTheme && toTheme) {
      // 天空
      _lerpColorA.set(fromTheme.sky);
      _lerpColorB.set(toTheme.sky);
      scene.background.copy(_lerpColorA.lerp(_lerpColorB, p));

      // 雾气
      _lerpColorA.set(fromTheme.fogColor);
      _lerpColorB.set(toTheme.fogColor);
      scene.fog.color.copy(_lerpColorA.lerp(_lerpColorB, p));
      scene.fog.density = fromTheme.fogDensity + (toTheme.fogDensity - fromTheme.fogDensity) * p;

      // 灯光
      ambientLight.intensity = fromTheme.ambientIntensity +
        (toTheme.ambientIntensity - fromTheme.ambientIntensity) * p;
      _lerpColorA.set(fromTheme.ambientColor);
      _lerpColorB.set(toTheme.ambientColor);
      ambientLight.color.copy(_lerpColorA.lerp(_lerpColorB, p));

      moonLight.intensity = fromTheme.moonIntensity +
        (toTheme.moonIntensity - fromTheme.moonIntensity) * p;
      _lerpColorA.set(fromTheme.moonColor);
      _lerpColorB.set(toTheme.moonColor);
      moonLight.color.copy(_lerpColorA.lerp(_lerpColorB, p));

      coolLight.intensity = fromTheme.coolIntensity +
        (toTheme.coolIntensity - fromTheme.coolIntensity) * p;
      _lerpColorA.set(fromTheme.coolColor);
      _lerpColorB.set(toTheme.coolColor);
      coolLight.color.copy(_lerpColorA.lerp(_lerpColorB, p));

      // 星空
      if (stars) {
        stars.material.opacity = fromTheme.starsOpacity +
          (toTheme.starsOpacity - fromTheme.starsOpacity) * p;
      }

      // 海面
      if (ocean) {
        _lerpColorA.set(fromTheme.oceanColor);
        _lerpColorB.set(toTheme.oceanColor);
        ocean.material.color.copy(_lerpColorA.lerp(_lerpColorB, p));
      }
    }

    // ---- 主题粒子动画 ----
    if (themeParticles && currentTheme === targetTheme) {
      animateThemeParticles(currentTheme, rawTime, dt);
    }

    // ---- 海面波浪 ----
    if (ocean && oceanBasePositions) {
      const positions = ocean.geometry.attributes.position;
      for (let i = 0; i < positions.count; i++) {
        const x = oceanBasePositions[i * 2];
        const z = oceanBasePositions[i * 2 + 1];
        positions.setY(i, getWaveHeight(x, z, time));
      }
      positions.needsUpdate = true;
      _frameCount++;
      if (_frameCount % 2 === 0) {
        ocean.geometry.computeVertexNormals();
      }
    }

    // ---- 星空旋转 ----
    if (stars) {
      stars.rotation.y += CONFIG.starRotationSpeed;
      stars.rotation.x += CONFIG.starRotationSpeed * 0.4;
    }

    // ---- 投掷动画 ----
    if (fallingBottle) {
      const fb = fallingBottle;
      const elapsed = rawTime - fb.startTime;

      if (fb.phase === 'falling') {
        const t = Math.min(elapsed / CONFIG.bottleFallDuration, 1);
        const easedT = t * t;
        fb.group.position.set(
          fb.targetX,
          fb.fallStartY - easedT * (fb.fallStartY - CONFIG.oceanY),
          fb.targetZ
        );
        fb.group.rotation.x += 0.06;
        fb.group.rotation.z += 0.04;
        fb.group.rotation.y += 0.02;

        if (t >= 1) {
          fb.phase = 'splash';
          createSplashEffect(fb.targetX, CONFIG.oceanY, fb.targetZ);
        }
      }

      else if (fb.phase === 'splash') {
        const sElapsed = elapsed - CONFIG.bottleFallDuration;
        const bobY = Math.sin(sElapsed * 8) * Math.exp(-sElapsed * 2.5) * 0.5;
        fb.group.position.y = CONFIG.oceanY + bobY;
        fb.group.rotation.x *= 0.92;
        fb.group.rotation.z *= 0.92;
        if (sElapsed > 0.7) fb.phase = 'settling';
      }

      else if (fb.phase === 'settling') {
        const seElapsed = elapsed - CONFIG.bottleFallDuration - 0.7;
        const waveY = getWaveHeight(fb.targetX, fb.targetZ, time);
        const floatY = Math.sin(rawTime * CONFIG.bottleFloatSpeed + fb.floatPhase) * CONFIG.bottleFloatAmplitude;
        const targetY = CONFIG.oceanY + waveY + floatY + 0.3;
        fb.group.position.x = fb.targetX;
        fb.group.position.z = fb.targetZ;
        fb.group.position.y += (targetY - fb.group.position.y) * 0.08;
        fb.group.rotation.x += (0 - fb.group.rotation.x) * 0.08;
        fb.group.rotation.z += (0 - fb.group.rotation.z) * 0.08;
        fb.group.rotation.y += fb.rotateSpeed;

        if (seElapsed > 1.0) {
          const newBottle = {
            group: fb.group,
            glow: fb.glow,
            ring: fb.ring || null,        // 视频上传功能新增
            filmIcon: fb.filmIcon || null, // 视频上传功能新增
            baseX: fb.targetX,
            baseZ: fb.targetZ,
            originalScale: fb.originalScale,
            floatPhase: fb.floatPhase,
            rotateSpeed: fb.rotateSpeed,
            tiltAmount: fb.tiltAmount,
            isEmpty: false,
            bottleType: fb.bottleType || 'text',
            bodyMesh: null,
          };
          fb.group.children.forEach((child) => {
            if (child.isMesh && child.geometry.type === 'SphereGeometry') {
              child.material.emissive = new THREE.Color(0x000000);
              newBottle.bodyMesh = child;
            }
          });
          bottles.push(newBottle);
          fb.group.userData = {
            messageId: fb.messageId,
            hasData: true,
            isNew: true,
            isEmpty: false,
          };
          fallingBottle = null;
        }
      }
    }

    // ---- 水花粒子更新 ----
    for (let i = splashEffects.length - 1; i >= 0; i--) {
      const effect = splashEffects[i];
      const eElapsed = rawTime - effect.startTime;
      const positions = effect.points.geometry.attributes.position;
      let allDead = true;

      for (let j = 0; j < effect.count; j++) {
        if (effect.lifetimes[j] <= 0) continue;
        allDead = false;
        effect.lifetimes[j] -= dt;
        const j3 = j * 3;
        effect.velocities[j3 + 1] -= 0.015;
        positions.array[j3]     += effect.velocities[j3];
        positions.array[j3 + 1] += effect.velocities[j3 + 1];
        positions.array[j3 + 2] += effect.velocities[j3 + 2];
      }
      positions.needsUpdate = true;
      effect.points.material.opacity = Math.max(0, (1 - eElapsed / effect.maxLife) * 0.85);

      if (allDead || eElapsed > effect.maxLife) {
        effect.points.geometry.dispose();
        effect.points.material.dispose();
        scene.remove(effect.points);
        splashEffects.splice(i, 1);
      }
    }

    // ---- 漂浮瓶动画 ----
    for (const bottle of bottles) {
      const waveY = getWaveHeight(bottle.baseX, bottle.baseZ, time);
      const floatY = Math.sin(rawTime * CONFIG.bottleFloatSpeed + bottle.floatPhase)
        * CONFIG.bottleFloatAmplitude;
      bottle.group.position.set(
        bottle.baseX,
        CONFIG.oceanY + waveY + floatY + 0.3,
        bottle.baseZ
      );
      bottle.group.rotation.y += bottle.rotateSpeed;
      bottle.group.rotation.z = Math.sin(rawTime * 0.6 + bottle.floatPhase) * bottle.tiltAmount;
      bottle.group.rotation.x = Math.cos(rawTime * 0.5 + bottle.floatPhase) * bottle.tiltAmount * 0.7;
      // ★ 情绪粒子更新
      updateEmotionParticles(bottle.group, dt, rawTime);
    }

    // ---- 有内容瓶子闪烁 ----
    for (const bottle of bottles) {
      if (bottle.isEmpty) continue;
      // ★ 匿名瓶不闪烁
      if (bottle.isAnonymous) {
        if (bottle.glow) {
          bottle.glow.material.opacity = (bottle.bottleType === 'voice' ? CONFIG.voiceGlowOpacity
            : (bottle.bottleType === 'video' ? CONFIG.videoGlowOpacity : CONFIG.bottleGlowOpacity)) * 0.4;
        }
        continue;
      }
      const blink = (Math.sin(rawTime * CONFIG.bottleBlinkSpeed + bottle.floatPhase) * 0.5 + 0.5);

      if (bottle.bottleType === 'voice') {
        if (bottle.bodyMesh && bottle.bodyMesh.material.emissive) {
          bottle.bodyMesh.material.emissive.setRGB(
            blink * CONFIG.voiceBlinkEmissiveR,
            blink * CONFIG.voiceBlinkEmissiveG,
            blink * CONFIG.voiceBlinkEmissiveB
          );
        }
        if (bottle.glow) {
          bottle.glow.material.opacity = CONFIG.voiceGlowOpacity * (0.7 + blink * 0.6);
        }
        bottle.group.position.x += Math.sin(rawTime * 18 + bottle.floatPhase) * CONFIG.voiceTrembleAmount;
        bottle.group.position.z += Math.cos(rawTime * 21 + bottle.floatPhase) * CONFIG.voiceTrembleAmount;
        if (bottle.ring) {
          const ringPhase = (rawTime * CONFIG.voiceRingPulseSpeed + bottle.floatPhase) % (Math.PI * 2);
          bottle.ring.scale.setScalar(0.85 + Math.sin(ringPhase) * 0.4);
          bottle.ring.material.opacity = 0.35 + Math.sin(ringPhase) * 0.3;
        }
      } else if (bottle.bottleType === 'video') {
        // 视频瓶：蓝紫色闪烁 + 光环脉冲 -- 视频上传功能新增
        if (bottle.bodyMesh && bottle.bodyMesh.material.emissive) {
          bottle.bodyMesh.material.emissive.setRGB(
            blink * CONFIG.videoBlinkEmissiveR,
            blink * CONFIG.videoBlinkEmissiveG,
            blink * CONFIG.videoBlinkEmissiveB
          );
        }
        if (bottle.glow) {
          bottle.glow.material.opacity = CONFIG.videoGlowOpacity * (0.7 + blink * 0.6);
        }
        if (bottle.ring) {
          const ringPhase = (rawTime * CONFIG.videoRingPulseSpeed + bottle.floatPhase) % (Math.PI * 2);
          bottle.ring.scale.setScalar(0.85 + Math.sin(ringPhase) * 0.4);
          bottle.ring.material.opacity = 0.4 + Math.sin(ringPhase) * 0.35;
        }
        // 胶片图标轻微浮动
        if (bottle.filmIcon) {
          bottle.filmIcon.position.y = 0.9 + Math.sin(rawTime * 2.5 + bottle.floatPhase) * 0.08;
        }
      } else {
        if (bottle.bodyMesh && bottle.bodyMesh.material.emissive) {
          bottle.bodyMesh.material.emissive.setRGB(
            blink * CONFIG.bottleBlinkEmissiveR,
            blink * CONFIG.bottleBlinkEmissiveG,
            blink * CONFIG.bottleBlinkEmissiveB
          );
        }
        if (bottle.glow) {
          bottle.glow.material.opacity = CONFIG.bottleGlowOpacity * (0.7 + blink * 0.6);
        }
      }
    }

    // ---- 灯塔动画 ----
    if (lighthouseGroup) {
      // ★ 光束旋转
      if (lighthouseBeamGroup) {
        lighthouseBeamAngle += 0.008;
        lighthouseBeamGroup.rotation.y = lighthouseBeamAngle;
      }

      // ★ 在线人数 → 发光强度
      if (lighthouseGlow) {
        let intensity;
        let glowColor;
        if (onlineCount <= 0) {
          intensity = 0.3;
          glowColor = new THREE.Color(0xffcc44);
        } else if (onlineCount <= 10) {
          intensity = 0.5 + (onlineCount / 10) * 0.7; // 0.5-1.2 暖黄
          glowColor = new THREE.Color(0xffcc44);
        } else if (onlineCount <= 50) {
          intensity = 1.2 + ((onlineCount - 10) / 40) * 1.3; // 1.2-2.5 金光
          glowColor = new THREE.Color(0xffaa00);
        } else {
          intensity = 2.5 + Math.min((onlineCount - 50) / 50, 1.0) * 1.0; // 2.5-3.5 强光
          glowColor = new THREE.Color(0xff8800);
        }
        // 呼吸效果
        const breathe = Math.sin(rawTime * 1.5) * 0.15 + 0.85;
        lighthouseGlow.material.emissive.copy(glowColor);
        lighthouseGlow.material.emissiveIntensity = intensity * breathe;
        lighthouseGlow.material.color.copy(glowColor);
      }

      // ★ 灯塔通知激活（有未读回复时额外闪烁）
      if (lighthouseActive && lighthouseGlow) {
        const wave = Math.sin(rawTime * Math.PI) * 0.5 + 0.5;
        lighthouseGlow.material.emissiveIntensity += wave * 0.8;
        if (lighthouseSprite) {
          const s = 1.5 + wave * 1.0;
          lighthouseSprite.scale.set(s, s, 1);
        }
      }

      // ★ 周期性光束：每 30 秒发射一次
      lighthouseBeamTimer += dt;
      if (lighthouseBeamTimer >= 30 && beamMessageCallback) {
        lighthouseBeamTimer = 0;
        beamMessageCallback().then(texts => {
          if (texts && texts.length > 0) {
            createPeriodicBeam(texts[0]);
          }
        }).catch(() => {});
      }

      // ★ 更新周期性光束（上升 + 淡出）
      for (let i = lighthousePeriodicBeams.length - 1; i >= 0; i--) {
        const beam = lighthousePeriodicBeams[i];
        const elapsed = rawTime - beam.startTime;
        const duration = 4.0; // 4 秒生命周期

        if (elapsed > duration) {
          // 移除
          scene.remove(beam.group);
          beam.group.traverse(c => {
            if (c.geometry) c.geometry.dispose();
            if (c.material) {
              if (c.material.map) c.material.map.dispose();
              c.material.dispose();
            }
          });
          lighthousePeriodicBeams.splice(i, 1);
          continue;
        }

        const progress = elapsed / duration;
        // 上升
        beam.group.position.y += 0.02;
        // 淡出
        const opacity = progress < 0.2
          ? progress / 0.2
          : (1 - (progress - 0.2) / 0.8);
        beam.group.traverse(c => {
          if (c.material && c.material.opacity !== undefined) {
            c.material.opacity = Math.max(0, opacity * (c.userData?.baseOpacity || 0.3));
          }
        });
      }

      // ★ 特殊金色光束
      if (lighthouseSpecialBeam) {
        const elapsed = rawTime - lighthouseSpecialBeam.startTime;
        const duration = 5.0;

        if (elapsed > duration) {
          // 移除特殊光束
          scene.remove(lighthouseSpecialBeam.group);
          lighthouseSpecialBeam.group.traverse(c => {
            if (c.geometry) c.geometry.dispose();
            if (c.material) {
              if (c.material.map) c.material.map.dispose();
              c.material.dispose();
            }
          });
          lighthouseSpecialBeam = null;
          // 移除特殊文字
          if (lighthouseSpecialText) {
            scene.remove(lighthouseSpecialText);
            if (lighthouseSpecialText.material) {
              if (lighthouseSpecialText.material.map) lighthouseSpecialText.material.map.dispose();
              lighthouseSpecialText.material.dispose();
            }
            lighthouseSpecialText = null;
          }
        } else {
          const progress = elapsed / duration;
          const opacity = progress < 0.15
            ? progress / 0.15
            : progress > 0.7
              ? (1 - (progress - 0.7) / 0.3)
              : 1;
          lighthouseSpecialBeam.group.position.y += 0.03;
          lighthouseSpecialBeam.group.traverse(c => {
            if (c.material && c.material.opacity !== undefined) {
              c.material.opacity = Math.max(0, opacity * (c.userData?.baseOpacity || 0.5));
            }
          });
          // 特殊文字淡入淡出
          if (lighthouseSpecialText) {
            lighthouseSpecialText.material.opacity = Math.max(0, opacity);
            lighthouseSpecialText.position.y += 0.01;
          }
        }
      }
    }

    // ---- 相机 ----
    cameraAngle += camOrbitSpeed;
    camera.position.x = Math.sin(cameraAngle) * CONFIG.cameraDistance;
    camera.position.z = Math.cos(cameraAngle) * CONFIG.cameraDistance;
    camera.position.y = CONFIG.cameraHeight;
    camera.lookAt(0, CONFIG.cameraLookY, 0);

    // ---- 月光微动 ----
    if (moonLight) {
      moonLight.position.x = 10 + Math.sin(time * 0.1) * 3;
      moonLight.position.y = 15 + Math.cos(time * 0.15) * 2;
    }

    // ★ 声音地图：相机平滑过渡
    if (camera) {
      const targetPos = soundMapMode ? soundMapCameraPos : defaultCameraPos;
      const targetLook = soundMapMode ? soundMapCameraLook : defaultCameraLook;
      const lerpSpeed = 0.05;
      camera.position.lerp(targetPos, lerpSpeed);
      // 平滑 lookAt
      const currentLook = new THREE.Vector3();
      camera.getWorldDirection(currentLook);
      camera.lookAt(
        camera.position.x + (targetLook.x - camera.position.x) * 0.1,
        camera.position.y + (targetLook.y - camera.position.y) * 0.1,
        camera.position.z + (targetLook.z - camera.position.z) * 0.1
      );
    }

    renderer.render(scene, camera);
  }

  // ============================================================
  // 主题粒子动画
  // ============================================================
  function animateThemeParticles(themeName, rawTime, dt) {
    if (!themeParticles) return;

    switch (themeName) {
      case 'fireflies': {
        const meta = themeParticles._meta;
        if (!meta) return;
        const pos = themeParticles.geometry.attributes.position;
        const halfOcean = CONFIG.oceanSize / 2;
        for (let i = 0; i < CONFIG.fireflyCount; i++) {
          const i3 = i * 3;
          const floatY = Math.sin(rawTime * 2 + meta.phases[i]) * 0.02;
          pos.array[i3]     += meta.velocities[i3] + Math.cos(rawTime * 1.5 + meta.phases[i]) * 0.008;
          pos.array[i3 + 1] += meta.velocities[i3 + 1] + floatY;
          pos.array[i3 + 2] += meta.velocities[i3 + 2] + Math.sin(rawTime * 1.7 + meta.phases[i]) * 0.008;
          // 边界反弹
          if (Math.abs(pos.array[i3]) > halfOcean * 0.8) meta.velocities[i3] *= -1;
          if (pos.array[i3 + 1] > 12 || pos.array[i3 + 1] < 0.5) meta.velocities[i3 + 1] *= -1;
          if (Math.abs(pos.array[i3 + 2]) > halfOcean * 0.8) meta.velocities[i3 + 2] *= -1;
        }
        pos.needsUpdate = true;
        // 萤火虫发光脉冲
        themeParticles.material.opacity = 0.6 + Math.sin(rawTime * 3) * 0.2;
        break;
      }

      case 'rain': {
        const meta = themeParticles._meta;
        if (!meta) return;
        const pos = themeParticles.geometry.attributes.position;
        const spread = CONFIG.oceanSize * 0.8;
        for (let i = 0; i < CONFIG.rainCount; i++) {
          const i3 = i * 3;
          pos.array[i3 + 1] -= meta.speeds[i];
          if (pos.array[i3 + 1] < -5) {
            pos.array[i3 + 1] = 15 + Math.random() * 5;
            pos.array[i3] = (Math.random() - 0.5) * spread;
            pos.array[i3 + 2] = (Math.random() - 0.5) * spread;
          }
        }
        pos.needsUpdate = true;
        break;
      }

      case 'petals': {
        const meta = themeParticles._meta;
        if (!meta) return;
        const pos = themeParticles.geometry.attributes.position;
        const spread = CONFIG.oceanSize * 0.6;
        for (let i = 0; i < CONFIG.petalCount; i++) {
          const i3 = i * 3;
          pos.array[i3]     += meta.speeds[i3] + Math.sin(rawTime * 0.8 + meta.phases[i]) * 0.012;
          pos.array[i3 + 1] += meta.speeds[i3 + 1];
          pos.array[i3 + 2] += meta.speeds[i3 + 2] + Math.cos(rawTime * 0.9 + meta.phases[i]) * 0.012;
          if (pos.array[i3 + 1] < -2) {
            pos.array[i3 + 1] = 12 + Math.random() * 5;
            pos.array[i3] = (Math.random() - 0.5) * spread;
            pos.array[i3 + 2] = (Math.random() - 0.5) * spread;
          }
          if (Math.abs(pos.array[i3]) > spread) pos.array[i3] = -pos.array[i3] * 0.5;
          if (Math.abs(pos.array[i3 + 2]) > spread) pos.array[i3 + 2] = -pos.array[i3 + 2] * 0.5;
        }
        pos.needsUpdate = true;
        break;
      }

      case 'clouds': {
        const meta = themeParticles._meta;
        if (!meta) return;
        for (const cloud of meta) {
          cloud.mesh.position.x += cloud.speedX;
          cloud.mesh.position.z += cloud.speedZ;
          if (Math.abs(cloud.mesh.position.x) > cloud.boundsX) cloud.speedX *= -1;
          if (Math.abs(cloud.mesh.position.z) > cloud.boundsZ) cloud.speedZ *= -1;
          cloud.mesh.position.y = cloud.baseY + Math.sin(rawTime * 0.3 + cloud.mesh.position.x * 0.1) * 0.8;
        }
        break;
      }

      case 'stars': {
        // ★ 流星动画
        const meta = themeParticles._meta;
        if (!meta) return;
        const pos = themeParticles.geometry.attributes.position;
        const spread = CONFIG.oceanSize * 0.6;
        for (let i = 0; i < 5; i++) {
          const i3 = i * 3;
          if (meta.lifetimes[i] <= 0) {
            // 冷却中
            meta.cooldowns[i] -= dt;
            if (meta.cooldowns[i] <= 0) {
              // 激活新流星
              pos.array[i3] = (Math.random() - 0.5) * spread;
              pos.array[i3 + 1] = 10 + Math.random() * 10;
              pos.array[i3 + 2] = (Math.random() - 0.5) * spread;
              meta.velocities[i3] = -0.15 - Math.random() * 0.3;
              meta.velocities[i3 + 1] = -0.1 - Math.random() * 0.2;
              meta.velocities[i3 + 2] = (Math.random() - 0.5) * 0.05;
              meta.lifetimes[i] = 1.5 + Math.random() * 2.5;
            }
          } else {
            // 流星飞行中
            meta.lifetimes[i] -= dt;
            pos.array[i3] += meta.velocities[i3];
            pos.array[i3 + 1] += meta.velocities[i3 + 1];
            pos.array[i3 + 2] += meta.velocities[i3 + 2];
            if (meta.lifetimes[i] <= 0) {
              // 熄灭，设置冷却时间
              meta.cooldowns[i] = 3 + Math.random() * 8;
              pos.array[i3 + 1] = -10; // 移到屏幕外
            }
          }
        }
        pos.needsUpdate = true;
        break;
      }

      default:
        break;
    }
  }

  // ============================================================
  // 窗口响应
  // ============================================================
  function onResize() {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  }

  // ============================================================
  // 销毁
  // ============================================================
  function destroy() {
    if (animationId) cancelAnimationFrame(animationId);
    if (renderer) renderer.dispose();
    if (ocean) { ocean.geometry.dispose(); ocean.material.dispose(); }
    if (stars) { stars.geometry.dispose(); stars.material.dispose(); }
    removeThemeParticles();

    for (const b of bottles) {
      b.group.traverse(c => {
        if (c.geometry) c.geometry.dispose();
        if (c.material) {
          Array.isArray(c.material) ? c.material.forEach(m => m.dispose()) : c.material.dispose();
        }
      });
      scene.remove(b.group);
    }
    bottles = [];

    if (fallingBottle) {
      fallingBottle.group.traverse(c => {
        if (c.geometry) c.geometry.dispose();
        if (c.material) {
          Array.isArray(c.material) ? c.material.forEach(m => m.dispose()) : c.material.dispose();
        }
      });
      scene.remove(fallingBottle.group);
      fallingBottle = null;
    }

    for (const e of splashEffects) {
      e.points.geometry.dispose();
      e.points.material.dispose();
      scene.remove(e.points);
    }
    splashEffects = [];

    // 灯塔
    if (lighthouseGroup) {
      lighthouseGroup.traverse(c => {
        if (c.geometry) c.geometry.dispose();
        if (c.material) {
          Array.isArray(c.material) ? c.material.forEach(m => m.dispose()) : c.material.dispose();
        }
      });
      scene.remove(lighthouseGroup);
      lighthouseGroup = null;
      lighthouseGlow = null;
      lighthouseSprite = null;
      lighthouseActive = false;
      lighthouseBeamGroup = null;
      lighthouseBeamCones = [];
    }

    // 清理周期性光束
    for (const beam of lighthousePeriodicBeams) {
      beam.group.traverse(c => {
        if (c.geometry) c.geometry.dispose();
        if (c.material) {
          if (c.material.map) c.material.map.dispose();
          c.material.dispose();
        }
      });
      scene.remove(beam.group);
    }
    lighthousePeriodicBeams = [];

    // 清理特殊光束
    if (lighthouseSpecialBeam) {
      lighthouseSpecialBeam.group.traverse(c => {
        if (c.geometry) c.geometry.dispose();
        if (c.material) {
          if (c.material.map) c.material.map.dispose();
          c.material.dispose();
        }
      });
      scene.remove(lighthouseSpecialBeam.group);
      lighthouseSpecialBeam = null;
    }
    if (lighthouseSpecialText) {
      if (lighthouseSpecialText.material) {
        if (lighthouseSpecialText.material.map) lighthouseSpecialText.material.map.dispose();
        lighthouseSpecialText.material.dispose();
      }
      scene.remove(lighthouseSpecialText);
      lighthouseSpecialText = null;
    }

    if (glowTexture) glowTexture.dispose();

    const container = document.getElementById('three-container');
    if (container) container.innerHTML = '';
  }

  // ============================================================
  // 好友瓶子金色光晕
  // ============================================================
  function setBottleGlow(bottle, active) {
    if (!bottle || !bottle.userData) return;
    bottle.userData.isFriendBottle = active;
    if (active) {
      // 添加金色光晕
      const glowGeo = new THREE.RingGeometry(0.8, 1.0, 32);
      const glowMat = new THREE.MeshBasicMaterial({
        color: 0xffaa00,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.4,
      });
      const glow = new THREE.Mesh(glowGeo, glowMat);
      glow.position.y = -0.1;
      glow.rotation.x = -Math.PI / 2;
      glow.name = 'friendGlow';
      bottle.add(glow);
    } else {
      // 移除金色光晕
      const existing = bottle.getObjectByName('friendGlow');
      if (existing) {
        bottle.remove(existing);
        existing.geometry.dispose();
        existing.material.dispose();
      }
    }
  }

  // ★ 获取当前用户皮肤
  function getCurrentSkin() {
    const user = Auth.getUser ? Auth.getUser() : null;
    return user?.bottleSkin || 'classic';
  }

  // ★ 根据皮肤获取瓶子材质配置
  function getSkinConfig(skinKey) {
    return BOTTLE_SKINS[skinKey] || BOTTLE_SKINS.classic;
  }

  // ★ 为瓶子应用皮肤
  function applyBottleSkin(bottleGroup, skinKey) {
    if (!bottleGroup) return;
    const config = BOTTLE_SKINS[skinKey] || BOTTLE_SKINS.classic;

    // 查找瓶子玻璃材质
    bottleGroup.traverse((child) => {
      if (child.isMesh && child.material && child.material.transparent && child.material.color) {
        // 检查是否为玻璃材质（通过透明度判断）
        if (child.material.opacity < 0.5) {
          child.material.color.set(config.glassColor);
          child.material.opacity = config.glassOpacity;
          if (child.material.emissive) {
            child.material.emissive.set(config.emissive);
            child.material.emissiveIntensity = config.emissiveIntensity;
          }
        }
      }
    });

    // 添加皮肤粒子
    if (config.particles) {
      const existingParticles = bottleGroup.getObjectByName('skinParticles');
      if (existingParticles) {
        bottleGroup.remove(existingParticles);
        existingParticles.geometry.dispose();
        existingParticles.material.dispose();
      }

      const p = config.particles;
      const particlesGeo = new THREE.BufferGeometry();
      const count = p.count;
      const positions = new Float32Array(count * 3);
      for (let i = 0; i < count; i++) {
        const angle = Math.random() * Math.PI * 2;
        const r = 0.6 + Math.random() * 0.4;
        positions[i * 3] = Math.cos(angle) * r;
        positions[i * 3 + 1] = (Math.random() - 0.5) * 1.5;
        positions[i * 3 + 2] = Math.sin(angle) * r;
      }
      particlesGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      const particlesMat = new THREE.PointsMaterial({
        color: p.color,
        size: p.size,
        transparent: true,
        opacity: p.glow ? 0.8 : 0.6,
        blending: p.glow ? THREE.AdditiveBlending : THREE.NormalBlending,
      });
      const particles = new THREE.Points(particlesGeo, particlesMat);
      particles.name = 'skinParticles';
      particles.userData = { skinConfig: p };
      bottleGroup.add(particles);
    }
  }

  // ★ 更新皮肤粒子动画（在 animate 循环中调用）
  function updateSkinParticles(bottleGroup, delta) {
    if (!bottleGroup) return;
    const particles = bottleGroup.getObjectByName('skinParticles');
    if (!particles) return;
    const config = particles.userData.skinConfig;
    if (!config) return;

    if (config.fall) {
      // 花瓣/雪花下落
      const pos = particles.geometry.attributes.position.array;
      for (let i = 0; i < pos.length / 3; i++) {
        pos[i * 3 + 1] -= config.speed * delta;
        if (pos[i * 3 + 1] < -0.8) pos[i * 3 + 1] = 0.8;
      }
      particles.geometry.attributes.position.needsUpdate = true;
    } else if (config.fog) {
      // 雾气漂浮
      particles.rotation.y += delta * config.speed * 0.5;
      particles.rotation.x += delta * config.speed * 0.3;
    } else {
      // 星星/光点旋转
      particles.rotation.y += delta * config.speed;
    }
  }

  // ★ 为瓶子添加情绪粒子
  function applyEmotionParticles(bottleGroup, emotion) {
    if (!bottleGroup || !emotion) return;
    const config = EMOTION_PARTICLES[emotion];
    if (!config) return;

    // 移除旧的情绪粒子
    const existing = bottleGroup.getObjectByName('emotionParticles');
    if (existing) {
      bottleGroup.remove(existing);
      existing.geometry.dispose();
      existing.material.dispose();
    }

    const particlesGeo = new THREE.BufferGeometry();
    const count = config.count;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const r = 0.5 + Math.random() * 0.5;
      positions[i * 3] = Math.cos(angle) * r;
      positions[i * 3 + 1] = (Math.random() - 0.5) * 1.2;
      positions[i * 3 + 2] = Math.sin(angle) * r;
    }
    particlesGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));

    const particlesMat = new THREE.PointsMaterial({
      color: config.color,
      size: config.size,
      transparent: true,
      opacity: 0.7,
      blending: config.mode === 'flash' ? THREE.AdditiveBlending : THREE.NormalBlending,
    });

    const particles = new THREE.Points(particlesGeo, particlesMat);
    particles.name = 'emotionParticles';
    particles.userData = { emotionConfig: config };
    bottleGroup.add(particles);
  }

  // ★ 更新情绪粒子动画
  function updateEmotionParticles(bottleGroup, delta, time) {
    if (!bottleGroup) return;
    const particles = bottleGroup.getObjectByName('emotionParticles');
    if (!particles) return;
    const config = particles.userData.emotionConfig;
    if (!config) return;

    const pos = particles.geometry.attributes.position.array;
    const count = pos.length / 3;

    switch (config.mode) {
      case 'jump':
        // 跳跃
        for (let i = 0; i < count; i++) {
          pos[i * 3 + 1] = Math.abs(Math.sin(time * config.speed + i * 0.5)) * 0.8 - 0.4;
        }
        particles.geometry.attributes.position.needsUpdate = true;
        break;
      case 'fall':
        // 下落
        for (let i = 0; i < count; i++) {
          pos[i * 3 + 1] -= config.speed * delta;
          if (pos[i * 3 + 1] < -0.6) pos[i * 3 + 1] = 0.6;
        }
        particles.geometry.attributes.position.needsUpdate = true;
        break;
      case 'spin':
        particles.rotation.y += delta * config.speed;
        particles.rotation.z += delta * config.speed * 0.7;
        break;
      case 'flash':
        particles.material.opacity = 0.4 + Math.sin(time * config.speed * 3) * 0.4;
        break;
      case 'float':
        particles.rotation.y += delta * config.speed;
        for (let i = 0; i < count; i++) {
          pos[i * 3 + 1] += Math.sin(time * 0.5 + i) * 0.003;
        }
        particles.geometry.attributes.position.needsUpdate = true;
        break;
    }
  }

  return {
    init, initLite, destroy, CONFIG,
    getBottles: () => bottles,
    getCamera: () => camera,
    getRenderer: () => renderer,
    highlightBottle, unhighlightBottle,
    activateBottle,
    getBottleMeshes: () => bottles.map(b => b.group),
    startFallingBottle,
    // 主题系统
    applyTheme,
    getCurrentTheme,
    getThemeNames,
    getThemeInfo,
    THEMES,
    isFallingBottle: () => !!fallingBottle,
    getMode: () => currentMode,
    // ★ 灯塔相关
    getLighthouseGroup: () => lighthouseGroup,
    setLighthouseActive,
    setOnlineCount,
    triggerSpecialBeam,
    setBeamMessageFetcher,
    // ★ 好友光晕
    setBottleGlow,
    // ★ 瓶子皮肤系统
    getCurrentSkin,
    getSkinConfig,
    applyBottleSkin,
    updateSkinParticles,
    // ★ 情绪粒子系统
    applyEmotionParticles,
    updateEmotionParticles,
    // ★ 声音地图：设置瓶子波形平面
    setWaveformPlane: (bottleGroup, waveformData) => {
      if (!bottleGroup || !waveformData || !Array.isArray(waveformData)) return;
      const plane = bottleGroup.getObjectByName('waveformPlane');
      if (!plane) return;

      const canvas = document.createElement('canvas');
      canvas.width = 256;
      canvas.height = 400;
      const ctx = canvas.getContext('2d');
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      const data = waveformData;
      const len = data.length;
      const w = canvas.width;
      const h = canvas.height;
      const midY = h / 2;
      const maxVal = Math.max(...data, 0.01);

      // 绘制波形线
      ctx.beginPath();
      ctx.strokeStyle = '#4488cc';
      ctx.lineWidth = 2;
      ctx.lineJoin = 'round';
      for (let i = 0; i < len; i++) {
        const x = (i / (len - 1)) * w;
        const y = midY - (data[i] / maxVal) * (midY - 20);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();

      // 镜像下半部分（填充）
      ctx.lineTo(w, midY + (data[len - 1] / maxVal) * (midY - 20));
      for (let i = len - 1; i >= 0; i--) {
        const x = (i / (len - 1)) * w;
        const y = midY + (data[i] / maxVal) * (midY - 20);
        ctx.lineTo(x, y);
      }
      ctx.closePath();
      const gradient = ctx.createLinearGradient(0, 0, 0, h);
      gradient.addColorStop(0, 'rgba(68, 136, 204, 0.5)');
      gradient.addColorStop(0.5, 'rgba(68, 136, 204, 0.15)');
      gradient.addColorStop(1, 'rgba(68, 136, 204, 0.5)');
      ctx.fillStyle = gradient;
      ctx.fill();

      const texture = new THREE.CanvasTexture(canvas);
      texture.minFilter = THREE.LinearFilter;
      plane.material.map = texture;
      plane.material.opacity = 0.6;
      plane.material.color.set(0xffffff);
      plane.material.needsUpdate = true;
      plane.visible = true;
    },
    // ★ 声音地图：切换视角
    toggleSoundMap: () => {
      soundMapMode = !soundMapMode;
      bottles.forEach(b => {
        const plane = b.group.getObjectByName('waveformPlane');
        const glassMesh = b.group.children.find(c => c.isMesh && c.material.transparent);
        if (soundMapMode) {
          // 进入声音地图模式
          if (plane && plane.material.map) {
            plane.visible = true;
            plane.material.opacity = 0.8;
          }
          if (glassMesh && glassMesh.material) {
            glassMesh.material._origOpacity = glassMesh.material.opacity;
            glassMesh.material.opacity = Math.min(glassMesh.material.opacity, 0.15);
          }
        } else {
          // 退出声音地图模式
          if (plane) {
            plane.visible = false;
            plane.material.opacity = 0;
          }
          if (glassMesh && glassMesh.material && glassMesh.material._origOpacity !== undefined) {
            glassMesh.material.opacity = glassMesh.material._origOpacity;
            delete glassMesh.material._origOpacity;
          }
        }
      });
      return soundMapMode;
    },
    isSoundMapMode: () => soundMapMode,
    // 兼容旧接口
    switchDayNight: () => {},
    isDaytime: () => currentTheme === 'day',
  };
})();
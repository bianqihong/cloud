// ============================================================
// 通用交互逻辑 + 骨架屏工具 + 页面自动检测
// ============================================================

document.addEventListener('DOMContentLoaded', () => {
  // ---- 添加底部提示：数据保存在本地 ----
  addLocalStorageHint();

  // ---- 判断当前页面类型 ----
  const currentPage = window.location.pathname.split('/').pop() || 'index.html';
  const isIndexPage = currentPage === 'index.html' || currentPage === '';

  // ---- 主题系统：加载保存的主题 ----
  initThemeSystem();

  // ---- 初始化 3D 场景 ----
  if (typeof ThreeScene !== 'undefined') {
    if (isIndexPage) {
      ThreeScene.init({ theme: currentThemeKey });
    } else {
      ThreeScene.initLite();
    }
  }

  // 导航栏高亮当前页
  highlightCurrentNav();

  // 检查登录状态，更新导航栏
  updateNavbarAuth();

  // ---- 检测 newMessageId 参数，触发投掷动画（仅首页） ----
  if (isIndexPage) {
    const urlParams = new URLSearchParams(window.location.search);
    const newMessageId = urlParams.get('newMessageId');
    const newMessageType = urlParams.get('newMessageType') || 'text';
    if (newMessageId && typeof ThreeScene !== 'undefined' && !ThreeScene.isFallingBottle()) {
      const checkScene = setInterval(() => {
        if (ThreeScene.isFallingBottle && ThreeScene.startFallingBottle) {
          clearInterval(checkScene);
          ThreeScene.startFallingBottle(newMessageId, newMessageType);
          history.replaceState({}, document.title, window.location.pathname);
        }
      }, 150);
      setTimeout(() => clearInterval(checkScene), 10000);
    }
  }
});

// ============================================================
// 骨架屏工具函数
// ============================================================

/**
 * 在指定容器中渲染骨架屏卡片
 * @param {string} containerId - 容器元素 ID
 * @param {number} count - 骨架卡片数量
 */
function renderSkeletonCards(containerId, count = 3) {
  const container = document.getElementById(containerId);
  if (!container) return;
  container.style.display = 'grid';
  container.innerHTML = Array.from({ length: count }, () => `
    <div class="skeleton-card">
      <div class="skeleton skeleton-title"></div>
      <div class="skeleton skeleton-text long"></div>
      <div class="skeleton skeleton-text"></div>
      <div class="skeleton skeleton-text short"></div>
      <div class="skeleton skeleton-btn" style="margin-top: 20px;"></div>
    </div>
  `).join('');
}

/**
 * 在指定容器中渲染骨架屏列表项
 * @param {string} containerId - 容器元素 ID
 * @param {number} count - 骨架项数量
 */
function renderSkeletonList(containerId, count = 4) {
  const container = document.getElementById(containerId);
  if (!container) return;
  container.innerHTML = Array.from({ length: count }, () => `
    <div class="skeleton-card" style="margin-bottom: 16px; min-height: 100px;">
      <div style="display: flex; align-items: center; gap: 12px; margin-bottom: 12px;">
        <div class="skeleton skeleton-avatar"></div>
        <div class="skeleton skeleton-title" style="margin-bottom: 0; flex: 1;"></div>
      </div>
      <div class="skeleton skeleton-text long"></div>
      <div class="skeleton skeleton-text short"></div>
    </div>
  `).join('');
}

/**
 * 显示全局加载遮罩
 * @returns {HTMLElement} 遮罩元素，可用于后续移除
 */
function showLoadingOverlay() {
  let overlay = document.querySelector('.loading-overlay');
  if (!overlay) {
    overlay = document.createElement('div');
    overlay.className = 'loading-overlay';
    overlay.innerHTML = '<div class="spinner-large"></div>';
    document.body.appendChild(overlay);
  }
  overlay.style.display = 'flex';
  return overlay;
}

/**
 * 隐藏全局加载遮罩
 */
function hideLoadingOverlay() {
  const overlay = document.querySelector('.loading-overlay');
  if (overlay) overlay.style.display = 'none';
}

// ============================================================
// 导航栏工具
// ============================================================

/**
 * 高亮当前页面对应的导航链接
 */
function highlightCurrentNav() {
  const currentPath = window.location.pathname.split('/').pop() || 'index.html';
  const navLinks = document.querySelectorAll('.navbar-links a');

  navLinks.forEach(link => {
    const href = link.getAttribute('href');
    if (href === currentPath) {
      link.classList.add('active');
    }
  });
}

/**
 * 根据登录状态更新导航栏
 */
function updateNavbarAuth() {
  const user = Auth.getUser();
  const authLink = document.getElementById('nav-auth-link');

  if (authLink) {
    // 移除旧事件监听器（克隆节点方式）
    const newLink = authLink.cloneNode(true);
    authLink.parentNode.replaceChild(newLink, authLink);

    if (user) {
      newLink.textContent = '退出';
      newLink.href = '#';
      newLink.addEventListener('click', (e) => {
        e.preventDefault();
        Auth.logout();
      });
    } else {
      newLink.textContent = '登录';
      newLink.href = 'login.html';
    }
  }
}

// ============================================================
// 通用工具函数
// ============================================================

/**
 * 格式化日期
 */
function formatDate(isoString) {
  if (!isoString) return '';
  const date = new Date(isoString);
  const now = new Date();
  const diff = now - date;
  const minutes = Math.floor(diff / 60000);
  const hours = Math.floor(diff / 3600000);
  const days = Math.floor(diff / 86400000);

  if (minutes < 1) return '刚刚';
  if (minutes < 60) return `${minutes} 分钟前`;
  if (hours < 24) return `${hours} 小时前`;
  if (days < 7) return `${days} 天前`;

  return date.toLocaleDateString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
}

/**
 * 格式化录音时长（秒 → MM:SS）
 */
function formatDuration(seconds) {
  if (!seconds && seconds !== 0) return '';
  const s = Math.round(seconds);
  const mins = Math.floor(s / 60);
  const secs = s % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

/**
 * 显示 Toast 提示
 * @param {string} message - 提示文本
 * @param {'success'|'error'|'info'} type - 类型
 * @param {number} duration - 显示时长（毫秒），默认 2500
 */
function showToast(message, type = 'info', duration = 2500) {
  let container = document.querySelector('.toast-container');
  if (!container) {
    container = document.createElement('div');
    container.className = 'toast-container';
    document.body.appendChild(container);
  }

  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;
  toast.textContent = message;
  container.appendChild(toast);

  setTimeout(() => {
    toast.remove();
    if (container.children.length === 0) {
      container.remove();
    }
  }, duration + 300);
}

/**
 * 转义 HTML 特殊字符，防止 XSS
 */
function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

/**
 * 在页面底部添加「数据保存在本地」提示
 */
function addLocalStorageHint() {
  let hint = document.getElementById('local-storage-hint');
  if (!hint) {
    hint = document.createElement('div');
    hint.id = 'local-storage-hint';
    hint.style.cssText = `
      position: fixed; bottom: 0; left: 0; right: 0;
      text-align: center; padding: 6px 12px;
      font-size: 0.7rem; color: rgba(140, 160, 180, 0.6);
      background: rgba(10, 22, 40, 0.5); backdrop-filter: blur(4px);
      z-index: 200; pointer-events: none;
    `;
    hint.textContent = '漂流瓶留言空间 — 把你的心事装进瓶子，扔进星海';
    document.body.appendChild(hint);
  }
}

// ============================================================
// 主题系统：主题切换面板 + localStorage 持久化
// ============================================================

/** 可用主题列表 */
const THEME_LIST = [
  { key: 'day', name: '白天', emoji: '☀️', color: '#87CEEB' },
  { key: 'night', name: '黑夜', emoji: '🌙', color: '#0a1628' },
  { key: 'warm', name: '温馨', emoji: '🌸', color: '#ff88aa' },
  { key: 'melancholy', name: '忧郁', emoji: '🌧️', color: '#556688' },
  { key: 'romantic', name: '浪漫', emoji: '💜', color: '#8866aa' },
];

/** 当前激活的主题 */
let currentThemeKey = 'night';

/**
 * 初始化主题系统
 * - 从 localStorage 读取已保存的主题
 * - 应用到 body class 和 3D 场景
 * - 创建主题切换按钮和面板
 */
function initThemeSystem() {
  // 1. 读取保存的主题
  const savedTheme = localStorage.getItem('bottle_theme');
  if (savedTheme && THEME_LIST.some(t => t.key === savedTheme)) {
    currentThemeKey = savedTheme;
  } else {
    currentThemeKey = 'night';
    localStorage.setItem('bottle_theme', currentThemeKey);
  }

  // 2. 应用到 UI
  applyThemeToUI(currentThemeKey);

  // 3. 创建主题切换 UI
  createThemeToggleUI();

  // 4. 延迟应用 3D 场景主题（等待 ThreeScene 初始化完成）
  applyThemeToScene(currentThemeKey);
}

/**
 * 应用主题到 UI（body class）
 */
function applyThemeToUI(themeKey) {
  // 移除所有主题 class
  document.body.classList.forEach(cls => {
    if (cls.startsWith('theme-')) document.body.classList.remove(cls);
  });
  // 添加目标主题 class
  document.body.classList.add('theme-' + themeKey);
}

/**
 * 应用主题到 3D 场景
 */
function applyThemeToScene(themeKey) {
  if (typeof ThreeScene !== 'undefined' && ThreeScene.applyTheme) {
    ThreeScene.applyTheme(themeKey);
  } else {
    // 如果 ThreeScene 还没初始化，等待
    let attempts = 0;
    const check = setInterval(() => {
      attempts++;
      if (typeof ThreeScene !== 'undefined' && ThreeScene.applyTheme) {
        clearInterval(check);
        ThreeScene.applyTheme(themeKey);
      } else if (attempts > 50) {
        clearInterval(check);
      }
    }, 100);
  }
}

/**
 * 创建主题切换按钮和面板，并绑定事件
 */
function createThemeToggleUI() {
  // 移除旧按钮（如果存在）
  const oldBtn = document.getElementById('day-night-toggle');
  if (oldBtn) oldBtn.remove();

  // 检查是否已有主题按钮
  if (document.getElementById('theme-toggle-btn')) return;

  // ---- 主题切换按钮 ----
  const themeBtn = document.createElement('button');
  themeBtn.id = 'theme-toggle-btn';
  themeBtn.className = 'theme-toggle-btn';
  themeBtn.title = '切换主题';
  const currentTheme = THEME_LIST.find(t => t.key === currentThemeKey);
  themeBtn.innerHTML = `<span class="icon">${currentTheme ? currentTheme.emoji : '🎨'}</span>`;
  document.body.appendChild(themeBtn);

  // ---- 主题面板 ----
  const panel = document.createElement('div');
  panel.id = 'theme-panel';
  panel.className = 'theme-panel';
  panel.innerHTML = `
    <span class="theme-panel-title">选择氛围</span>
    <div class="theme-swatches">
      ${THEME_LIST.map(t => `
        <button class="theme-swatch${t.key === currentThemeKey ? ' active' : ''}"
                data-theme="${t.key}"
                title="${t.name}"
                style="background-color:${t.color};">
          <span>${t.emoji}</span>
          <span class="tooltip">${t.name}</span>
        </button>
      `).join('')}
    </div>
  `;
  document.body.appendChild(panel);

  // ---- 事件：按钮点击切换面板 ----
  themeBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    panel.classList.toggle('active');
  });

  // ---- 事件：点击面板外部关闭 ----
  document.addEventListener('click', (e) => {
    if (panel.classList.contains('active') &&
        !panel.contains(e.target) &&
        e.target !== themeBtn) {
      panel.classList.remove('active');
    }
  });

  // ---- 事件：色块点击切换主题 ----
  panel.querySelectorAll('.theme-swatch').forEach(swatch => {
    swatch.addEventListener('click', (e) => {
      e.stopPropagation();
      const themeKey = swatch.getAttribute('data-theme');
      if (!themeKey || themeKey === currentThemeKey) return;

      // 更新状态
      currentThemeKey = themeKey;
      localStorage.setItem('bottle_theme', themeKey);

      // 更新 UI
      applyThemeToUI(themeKey);

      // 更新按钮图标
      const theme = THEME_LIST.find(t => t.key === themeKey);
      if (theme) {
        themeBtn.querySelector('.icon').textContent = theme.emoji;
      }

      // 更新激活色块
      panel.querySelectorAll('.theme-swatch').forEach(s => s.classList.remove('active'));
      swatch.classList.add('active');

      // 应用到 3D 场景
      applyThemeToScene(themeKey);

      // 关闭面板
      panel.classList.remove('active');
    });
  });
}

// UI优化：页面过渡动画 — 为所有内部导航链接添加淡出效果
(function initPageTransitions() {
  'use strict';
  
  // 页面入场：body 已有 CSS animation pageFadeIn，无需额外处理
  
  // 页面退场：为所有指向 .html 的内部链接添加淡出动画
  document.addEventListener('click', function(e) {
    var link = e.target.closest('a');
    if (!link) return;
    
    var href = link.getAttribute('href');
    // 只处理指向 .html 的内部链接，忽略外链、锚点、javascript: 等
    if (!href || href.startsWith('http') || href.startsWith('//') || 
        href.startsWith('#') || href.startsWith('javascript:') ||
        href.startsWith('mailto:') || href.startsWith('tel:')) return;
    if (!href.endsWith('.html') && href.indexOf('.html?') === -1) return;
    
    // 忽略 target="_blank" 的链接
    if (link.getAttribute('target') === '_blank') return;
    
    e.preventDefault();
    var targetUrl = href;
    
    // 添加退出动画
    document.body.classList.add('page-exit');
    
    // 动画结束后跳转（匹配 CSS animation 时长 0.25s）
    setTimeout(function() {
      window.location.href = targetUrl;
    }, 250);
  }, true); // 使用捕获阶段，确保在其他事件处理器之前触发
})();
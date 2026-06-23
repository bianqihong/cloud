// ============================================================
// 认证模块（远程 API）
// 用户注册/登录调用后端 API，token 存储在 sessionStorage 中
// 会话在关闭标签页后自动失效（sessionStorage 特性）
// ============================================================

const Auth = (() => {
  const API_BASE = (location.hostname === 'localhost' || location.hostname === '127.0.0.1' || location.hostname === '[::1]')
    ? '/api'
    : '/cloud-for-leture/api';
  const SESSION_KEY = 'currentUser';

  // ---- 会话管理 ----

  /**
   * 将登录/注册返回的用户信息和 token 存入 sessionStorage
   * token 同时存储在两个位置确保兼容性：
   *   1. sessionStorage.token（供 db.js 的 getAuthHeaders 直接读取）
   *   2. sessionStorage.currentUser.token（嵌套在用户对象中）
   * @param {object} data - 后端返回的 { id, username, nickname, token }
   */
  function setSession(data) {
    const session = {
      username: data.username,
      nickname: data.nickname,
      uid: data.username,       // 兼容旧代码中 uid === username 的逻辑
      token: data.token,
    };
    // 双写：同时存入 sessionStorage.token 和 sessionStorage.currentUser
    sessionStorage.setItem('token', data.token);
    sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
  }

  /** 清除登录会话 */
  function clearSession() {
    sessionStorage.removeItem('token');
    sessionStorage.removeItem(SESSION_KEY);
  }

  /**
   * 从 sessionStorage 中获取 JWT token，用于需要认证的 API 请求
   * @returns {string|null}
   */
  function getToken() {
    // 优先从 sessionStorage.token 直接读取
    const token = sessionStorage.getItem('token');
    if (token) return token;
    // 兼容旧版：从 currentUser 对象中读取
    try {
      const stored = sessionStorage.getItem(SESSION_KEY);
      if (!stored) return null;
      const session = JSON.parse(stored);
      return session.token || null;
    } catch (_) {
      return null;
    }
  }

  /**
   * 获取认证请求头（供 db.js 调用）
   * @returns {object} { Authorization: 'Bearer <token>' } 或 {}
   */
  function getAuthHeaders() {
    const token = getToken();
    return token ? { 'Authorization': 'Bearer ' + token } : {};
  }

  // ---- 通用 fetch 封装 ----

  /**
   * 发送带认证头的 fetch 请求
   * @param {string}  url     - 请求路径（相对于 API_BASE）
   * @param {object}  options - fetch 选项
   * @returns {Promise<object>} 解析后的 JSON 响应
   */
  async function authFetch(url, options = {}) {
    const token = getToken();
    const headers = { ...options.headers };
    if (token) {
      headers['Authorization'] = 'Bearer ' + token;
    }
    const res = await fetch(API_BASE + url, { ...options, headers });
    const json = await res.json();
    if (!json.success) {
      throw new Error(json.error || '请求失败');
    }
    return json;
  }

  // ============================================================
  // 公开 API
  // ============================================================

  /**
   * 注册新用户
   * POST /api/register
   * @param {string} username - 用户名
   * @param {string} password - 密码
   * @param {string} nickname - 昵称
   * @returns {Promise<object>} 用户信息 { id, username, nickname, token }
   * @throws {Error} 注册失败时抛出错误（含后端返回的错误信息）
   */
  async function register(username, password, nickname) {
    // 客户端参数校验
    if (!username || !username.trim()) throw new Error('用户名不能为空');
    if (!password) throw new Error('密码不能为空');
    if (password.length < 6) throw new Error('密码至少需要6位字符');

    const key = username.trim().toLowerCase();

    const res = await fetch(API_BASE + '/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: key,
        password,
        nickname: nickname || key,
      }),
    });
    const json = await res.json();

    if (!json.success) {
      throw new Error(json.error || '注册失败');
    }

    setSession(json.data);
    return json.data;
  }

  /**
   * 用户登录
   * POST /api/login
   * @param {string} username - 用户名
   * @param {string} password - 密码
   * @returns {Promise<object>} 用户信息 { id, username, nickname, token }
   * @throws {Error} 登录失败时抛出错误
   */
  async function login(username, password) {
    if (!username || !username.trim()) throw new Error('用户名不能为空');
    if (!password) throw new Error('密码不能为空');

    const key = username.trim().toLowerCase();

    const res = await fetch(API_BASE + '/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: key, password }),
    });
    const json = await res.json();

    if (!json.success) {
      throw new Error(json.error || '登录失败');
    }

    setSession(json.data);
    return json.data;
  }

  /**
   * 登出：清除会话并跳转到登录页
   */
  async function logout() {
    clearSession();
    window.location.href = 'login.html';
  }

  /**
   * 获取当前登录用户信息
   * @returns {object|null} { username, nickname, uid, token } 或 null
   */
  function getCurrentUser() {
    try {
      const stored = sessionStorage.getItem(SESSION_KEY);
      return stored ? JSON.parse(stored) : null;
    } catch (_) {
      return null;
    }
  }

  /**
   * 判断是否已登录
   * @returns {boolean}
   */
  function isLoggedIn() {
    return sessionStorage.getItem(SESSION_KEY) !== null;
  }

  // ---- 向后兼容别名 ----
  function getUser()      { return getCurrentUser(); }
  function getUserState() { return getCurrentUser(); }

  /**
   * 认证守卫：未登录时跳转到 login.html
   * 用于需要登录的页面（create.html, my_bottles.html 等）
   * @returns {object} 当前用户信息
   * @throws {Error} 未登录时抛出并重定向
   */
  function initAuthGuard() {
    const user = getCurrentUser();
    if (!user) {
      window.location.href = 'login.html?redirect=' + encodeURIComponent(window.location.href);
      throw new Error('AUTH_GUARD: 未登录，已重定向');
    }
    return user;
  }

  /**
   * 已登录重定向：已登录则跳转首页
   * 用于登录/注册页面
   * @returns {object|null} 当前用户信息（如果已登录）
   */
  function redirectIfAuthenticated() {
    const user = getCurrentUser();
    if (user) window.location.href = 'index.html';
    return user;
  }

  // ============================================================
  // 暴露
  // ============================================================
  const api = {
    register, login, logout,
    getCurrentUser, isLoggedIn,
    getUser, getUserState,
    initAuthGuard, redirectIfAuthenticated,
    getAuthHeaders,
  };

  console.log('[Auth] 远程 API 认证模块已就绪（API: ' + API_BASE + '）');
  return api;
})();

window.Auth = Auth;
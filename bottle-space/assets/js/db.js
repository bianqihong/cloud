// ============================================================
// 漂流瓶数据模块（远程 API）
// 所有数据操作通过后端 REST API 完成，不再使用 IndexedDB
// 所有函数返回 { success: boolean, data?: any, error?: string }
// ============================================================

const DB = (() => {
  const API_BASE = (location.hostname === 'localhost' || location.hostname === '127.0.0.1' || location.hostname === '[::1]')
    ? '/api'
    : '/cloud-for-leture/api';

  // ---- 工具函数 ----

  /** 统一成功响应 */
  function ok(data)  { return { success: true,  data }; }
  /** 统一失败响应 */
  function fail(err) { return { success: false, error: typeof err === 'string' ? err : err.message }; }

  /**
   * 从 sessionStorage 获取 JWT token
   * 优先从 sessionStorage.token 直接读取，兼容 auth.js 的双写策略
   * @returns {string|null}
   */
  function getToken() {
    // 优先直接读取 token
    const token = sessionStorage.getItem('token');
    if (token) return token;
    // 兼容：从 currentUser 对象中读取
    try {
      const stored = sessionStorage.getItem('currentUser');
      if (!stored) return null;
      const session = JSON.parse(stored);
      return session.token || null;
    } catch (_) {
      return null;
    }
  }

  /**
   * 发送带认证头的 fetch 请求
   * @param {string} url     - API 路径（相对于 API_BASE）
   * @param {object} options - fetch 选项
   * @returns {Promise<object>} { success, data/error }
   */
  async function apiFetch(url, options = {}) {
    try {
      const token = getToken();
      const headers = { ...options.headers };
      // 如果传入了 token，则添加 Authorization 头
      if (token) {
        headers['Authorization'] = 'Bearer ' + token;
      }
      // FormData 不需要设置 Content-Type，浏览器会自动设置 boundary
      const res = await fetch(API_BASE + url, { ...options, headers });
      const json = await res.json();
      if (!json.success) {
        return fail(json.error || '请求失败');
      }
      return ok(json.data);
    } catch (err) {
      // 网络错误或 JSON 解析失败
      if (err.message && err.message.includes('Failed to fetch')) {
        return fail('网络连接失败，请检查后端服务是否启动');
      }
      return fail(err.message || '未知错误');
    }
  }

  /**
   * 前端类型值 → 后端 ENUM 值映射
   * 旧代码使用英文：share / question / mood
   * 后端 ENUM：语音留言 / 语音提问 / 语音心情
   */
  const TYPE_MAP = {
    'share':    '语音留言',
    'question': '语音提问',
    'mood':     '语音心情',
    'story':    '故事接力',
  };

  /**
   * 将后端返回的留言数据转换为旧代码兼容格式
   * 后端返回 camelCase 字段（authorUsername, authorNickname, audioPath 等）
   * 旧代码期望 snake_case + Blob 字段（userId, nickname, audioBlob 等）
   */
  function transformMessage(msg) {
    return {
      ...msg,
      userId:     msg.authorUsername,       // 旧代码使用 userId
      nickname:   msg.authorNickname,       // 旧代码使用 nickname
      audioBlob:  null,                     // 旧代码期望 Blob，此处为 null（详情页通过 getMessageById 另行获取）
      audioPath:  msg.audioPath,            // 新增：直接提供音频 URL
      imageBlob:  null,
      imagePath:  msg.imagePath,            // 新增：直接提供图片 URL
      imageType:  null,                     // 旧代码字段
      videoBlob:  null,
      videoPath:  msg.videoPath,            // 新增：直接提供视频 URL
      videoType:  null,                     // 旧代码字段
      hasAudio:   !!msg.audioPath,          // 判断是否有音频
      hasImage:   !!msg.imagePath,          // 判断是否有图片
      hasVideo:   !!msg.videoPath,          // 判断是否有视频
      title:      (msg.content || '语音留言').slice(0, 30),  // 旧代码字段
      deleted:    false,                    // 旧代码软删除标记，API 直接物理删除
      replyCount: msg.replyCount,           // 兼容旧字段名
      storyId: msg.storyId,
      segmentIndex: msg.segmentIndex,
      isStoryCompleted: msg.isStoryCompleted,
      city: msg.city,
      visibleToFriends: msg.visibleToFriends,
      isFriendBottle: msg.is_friend_bottle === 1,
      emotion: msg.emotion || null,
      aiEcho: msg.aiEcho || null,
      isImperfect: msg.isImperfect || msg.is_imperfect === 1,
      waveformData: msg.waveformData ? (typeof msg.waveformData === 'string' ? JSON.parse(msg.waveformData) : msg.waveformData) : null,
      isPoem: msg.isPoem === 1 || msg.is_poem === 1,
      poemKeywords: msg.poemKeywords || msg.poem_keywords || null,
      poemParentId: msg.poemParentId || msg.poem_parent_id || null,
      recyclable: msg.recyclable === 1,
      status: msg.status || 'drifting',
    };
  }

  /**
   * 获取留言详情的完整数据（含媒体 Blob）
   * 将后端返回的文件路径转换为 Blob 对象，兼容旧代码中 audioBlob / imageBlob / videoBlob 的使用
   * @param {object} msg - 后端返回的留言数据
   * @returns {Promise<object>} 增强后的留言数据（含 Blob）
   */
  async function enrichMessageWithBlobs(msg) {
    const enriched = transformMessage(msg);
    // 并行获取音频、图片、视频的 Blob
    const [audioBlob, imageBlob, videoBlob] = await Promise.all([
      msg.audioPath ? fetchBlob(msg.audioPath) : Promise.resolve(null),
      msg.imagePath ? fetchBlob(msg.imagePath) : Promise.resolve(null),
      msg.videoPath ? fetchBlob(msg.videoPath) : Promise.resolve(null),
    ]);
    enriched.audioBlob = audioBlob;
    enriched.imageBlob = imageBlob;
    enriched.videoBlob = videoBlob;
    if (audioBlob) enriched.hasAudio = true;
    if (imageBlob) enriched.hasImage = true;
    if (videoBlob) enriched.hasVideo = true;
    return enriched;
  }

  /**
   * 根据文件路径获取 Blob 对象
   * @param {string} filePath - 文件路径，如 /uploads/audio/xxx.webm
   * @returns {Promise<Blob|null>}
   */
  async function fetchBlob(filePath) {
    try {
      const res = await fetch(filePath);
      if (!res.ok) return null;
      return await res.blob();
    } catch (_) {
      return null;
    }
  }

  // ============================================================
  // 用户操作（兼容旧接口，auth.js 已改为直接调用 API，此处保留空实现）
  // ============================================================

  /** @deprecated 用户数据已由后端管理，auth.js 直接调用 API */
  async function createUser(user) {
    // 旧代码中 auth.js 会调用此方法，现已改为直接调用后端 API
    // 保留此函数避免报错
    console.warn('[DB] createUser 已废弃，请使用 Auth.register()');
    return ok(user);
  }

  /** @deprecated 用户数据已由后端管理 */
  async function getUser(username) {
    console.warn('[DB] getUser 已废弃，请使用 Auth.getCurrentUser()');
    return { success: false, error: '该功能已废弃，请使用 Auth.getCurrentUser()' };
  }

  // ============================================================
  // 留言操作
  // ============================================================

  /**
   * 创建留言（支持音频 + 图片 + 视频上传）
   * POST /api/messages（需登录，multipart/form-data）
   *
   * 保持与旧代码完全相同的参数签名，内部转换为 FormData 上传
   *
   * @param {string}  authorUsername - 作者用户名（后端从 JWT 提取，此处保留兼容）
   * @param {string}  authorNickname - 作者昵称（后端从 JWT 提取，此处保留兼容）
   * @param {string}  [content]      - 文字内容（可选）
   * @param {string}  type           - 留言类型：share | question | mood
   * @param {boolean} isPublic       - 是否公开
   * @param {Blob}    [audioBlob]    - 录音 Blob（可选）
   * @param {number}  [duration]     - 录音时长（秒，可选）
   * @param {Blob}    [imageBlob]    - 图片 Blob（可选）
   * @param {string}  [imageType]    - 图片 MIME 类型（可选，FormData 不需要）
   * @param {Blob}    [videoBlob]    - 视频 Blob（可选）
   * @param {string}  [videoType]    - 视频 MIME 类型（可选，FormData 不需要）
   * @returns {Promise<{success, data?, error?}>}
   */
  async function createMessage(authorUsername, authorNickname, content, type, isPublic, audioBlob, duration, imageBlob, imageType, videoBlob, videoType, isAnonymous, unlockAt, storyId, segmentIndex, city, visibleToFriends, isImperfect, waveformData, isPoem, poemKeywords, poemParentId, recyclable) {
    if (!content && !audioBlob) return fail('留言内容和语音不能同时为空');

    const formData = new FormData();

    // 文字内容
    if (content) {
      formData.append('content', (content || '').trim());
    }

    // 类型映射：前端英文值 → 后端中文 ENUM
    formData.append('type', TYPE_MAP[type] || '语音留言');

    // 是否公开
    formData.append('isPublic', isPublic !== false ? 'true' : 'false');

    // ★ 是否匿名
    if (isAnonymous) {
      formData.append('isAnonymous', 'true');
    }

    // ★ 时间胶囊解锁时间
    if (unlockAt) {
      formData.append('unlockAt', unlockAt);
    }

    // 故事瓶
    if (storyId != null) {
      formData.append('storyId', String(storyId));
    }
    if (segmentIndex != null) {
      formData.append('segmentIndex', String(segmentIndex));
    }
    // 城市位置
    if (city) {
      formData.append('city', city);
    }

    // 好友可见
    if (visibleToFriends) {
      formData.append('visibleToFriends', 'true');
    }

    // 不完美博物馆
    if (isImperfect) {
      formData.append('isImperfect', 'true');
    }

    // ★ 声音地图：波形数据
    if (waveformData) {
      formData.append('waveformData', JSON.stringify(waveformData));
    }

    // ★ AI 诗歌
    if (isPoem) {
      formData.append('isPoem', 'true');
    }
    if (poemKeywords) {
      formData.append('poemKeywords', poemKeywords);
    }
    if (poemParentId) {
      formData.append('poemParentId', String(poemParentId));
    }

    // ★ 反向漂流
    if (recyclable) {
      formData.append('recyclable', 'true');
    }

    // 音频文件
    if (audioBlob) {
      const audioExt = audioBlob.type?.includes('webm') ? 'webm' : 'ogg';
      formData.append('audio', audioBlob, 'recording.' + audioExt);
    }

    // 音频时长
    if (duration != null) {
      formData.append('duration', String(duration));
    }

    // 图片文件
    if (imageBlob) {
      const imgExt = (imageType || imageBlob.type || 'image/png').split('/')[1] || 'png';
      formData.append('image', imageBlob, 'image.' + imgExt);
    }

    // 视频文件
    if (videoBlob) {
      const vidExt = (videoType || videoBlob.type || 'video/mp4').split('/')[1] || 'mp4';
      formData.append('video', videoBlob, 'video.' + vidExt);
    }

    try {
      const token = getToken();
      const res = await fetch(API_BASE + '/messages', {
        method: 'POST',
        headers: token ? { 'Authorization': 'Bearer ' + token } : {},
        body: formData,
      });
      const json = await res.json();
      if (!json.success) {
        return fail(json.error || '创建留言失败');
      }
      return ok(json.data);
    } catch (err) {
      if (err.message && err.message.includes('Failed to fetch')) {
        return fail('网络连接失败，请检查后端服务是否启动');
      }
      return fail(err.message || '创建留言失败');
    }
  }

  /**
   * 获取单条留言详情（含媒体 Blob）
   * GET /api/messages/:id
   *
   * 与旧代码不同：旧代码直接从 IndexedDB 读取 Blob，
   * 新代码先获取 API 数据，再通过 fetch 将媒体文件转为 Blob
   *
   * @param {string|number} messageId - 留言 ID
   * @returns {Promise<{success, data?, error?}>}
   */
  async function getMessageById(messageId) {
    if (!messageId) return fail('留言ID不能为空');

    try {
      const token = getToken();
      const headers = {};
      if (token) headers['Authorization'] = 'Bearer ' + token;
      const res = await fetch(API_BASE + '/messages/' + encodeURIComponent(messageId), { headers });
      const json = await res.json();
      if (!json.success) {
        return fail(json.error || '留言不存在或已被删除');
      }
      // 获取媒体 Blob 以兼容旧代码中 audioBlob / imageBlob / videoBlob 的使用
      const enriched = await enrichMessageWithBlobs(json.data);
      return ok(enriched);
    } catch (err) {
      if (err.message && err.message.includes('Failed to fetch')) {
        return fail('网络连接失败，请检查后端服务是否启动');
      }
      return fail(err.message || '获取留言失败');
    }
  }

  /**
   * 随机获取公开留言列表
   * GET /api/messages/random?count=N
   *
   * 返回的留言数据包含 hasAudio / hasImage / hasVideo 标记，
   * 但不包含实际 Blob（列表页不需要，详情页通过 getMessageById 另行获取）
   *
   * @param {number} count - 获取数量
   * @returns {Promise<{success, data?, error?}>}
   */
  async function getRandomPublicMessages(count) {
    try {
      const token = getToken();
      const headers = {};
      if (token) headers['Authorization'] = 'Bearer ' + token;
      const res = await fetch(API_BASE + '/messages/random?count=' + (count || 10), { headers });
      const json = await res.json();
      if (!json.success) {
        return fail(json.error || '获取留言失败');
      }
      // 转换为旧代码兼容格式
      const messages = (json.data || []).map(transformMessage);
      return ok(messages);
    } catch (err) {
      if (err.message && err.message.includes('Failed to fetch')) {
        return fail('网络连接失败，请检查后端服务是否启动');
      }
      return fail(err.message || '获取留言失败');
    }
  }

  /**
   * 获取当前用户的所有留言
   * GET /api/messages/my（需登录）
   *
   * 后端通过 JWT 识别用户，故 authorUsername 参数保留但不使用
   *
   * @param {string} authorUsername - 用户名（兼容旧接口，后端从 JWT 提取）
   * @returns {Promise<{success, data?, error?}>}
   */
  async function getUserMessages(authorUsername) {
    try {
      const token = getToken();
      if (!token) return fail('请先登录');

      const res = await fetch(API_BASE + '/messages/my', {
        headers: { 'Authorization': 'Bearer ' + token },
      });
      const json = await res.json();
      if (!json.success) {
        return fail(json.error || '获取留言列表失败');
      }
      // 转换为旧代码兼容格式
      const messages = (json.data || []).map(transformMessage);
      return ok(messages);
    } catch (err) {
      if (err.message && err.message.includes('Failed to fetch')) {
        return fail('网络连接失败，请检查后端服务是否启动');
      }
      return fail(err.message || '获取留言列表失败');
    }
  }

  /**
   * 添加回复
   * POST /api/messages/:id/replies（需登录）
   *
   * @param {string|number} messageId      - 留言 ID
   * @param {string}        authorUsername - 回复者用户名（兼容旧接口，后端从 JWT 提取）
   * @param {string}        authorNickname - 回复者昵称（兼容旧接口，后端从 JWT 提取）
   * @param {string}        content        - 回复内容
   * @returns {Promise<{success, data?, error?}>}
   */
  async function addReply(messageId, authorUsername, authorNickname, content) {
    if (!messageId || !content) return fail('参数不完整');
    if (content.length > 500) return fail('回复内容不能超过500字');

    try {
      const token = getToken();
      if (!token) return fail('请先登录');

      const res = await fetch(API_BASE + '/messages/' + encodeURIComponent(messageId) + '/replies', {
        method: 'POST',
        headers: {
          'Authorization': 'Bearer ' + token,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ content: content.trim() }),
      });
      const json = await res.json();
      if (!json.success) {
        return fail(json.error || '添加回复失败');
      }
      return ok(json.data);
    } catch (err) {
      if (err.message && err.message.includes('Failed to fetch')) {
        return fail('网络连接失败，请检查后端服务是否启动');
      }
      return fail(err.message || '添加回复失败');
    }
  }

  /**
   * 获取某留言的所有回复
   * GET /api/messages/:id/replies
   *
   * @param {string|number} messageId - 留言 ID
   * @returns {Promise<{success, data?, error?}>}
   */
  async function getReplies(messageId) {
    if (!messageId) return fail('留言ID不能为空');

    try {
      const res = await fetch(API_BASE + '/messages/' + encodeURIComponent(messageId) + '/replies');
      const json = await res.json();
      if (!json.success) {
        return fail(json.error || '获取回复失败');
      }
      return ok(json.data || []);
    } catch (err) {
      if (err.message && err.message.includes('Failed to fetch')) {
        return fail('网络连接失败，请检查后端服务是否启动');
      }
      return fail(err.message || '获取回复失败');
    }
  }

  /**
   * 删除留言（物理删除，仅作者可删）
   * DELETE /api/messages/:id（需登录）
   *
   * @param {string|number} messageId - 留言 ID
   * @returns {Promise<{success, data?, error?}>}
   */
  async function deleteMessage(messageId) {
    if (!messageId) return fail('留言ID不能为空');

    try {
      const token = getToken();
      if (!token) return fail('请先登录');

      const res = await fetch(API_BASE + '/messages/' + encodeURIComponent(messageId), {
        method: 'DELETE',
        headers: { 'Authorization': 'Bearer ' + token },
      });
      const json = await res.json();
      if (!json.success) {
        return fail(json.error || '删除失败');
      }
      return ok({ id: messageId, deleted: true });
    } catch (err) {
      if (err.message && err.message.includes('Failed to fetch')) {
        return fail('网络连接失败，请检查后端服务是否启动');
      }
      return fail(err.message || '删除失败');
    }
  }

  /**
   * 更新留言字段（兼容旧接口，当前前端未使用）
   * @deprecated 当前页面未调用此方法，保留避免报错
   */
  async function updateMessage(messageId, data) {
    console.warn('[DB] updateMessage 暂未实现远程 API 调用');
    return fail('该功能暂不可用');
  }

  // ============================================================
  // ★ 新增：每日捞瓶次数查询
  // GET /api/user/daily-pickups（需登录）
  // ============================================================
  async function getDailyPickups() {
    try {
      const token = getToken();
      if (!token) return fail('请先登录');
      const res = await fetch(API_BASE + '/user/daily-pickups', {
        headers: { 'Authorization': 'Bearer ' + token },
      });
      const json = await res.json();
      if (!json.success) {
        return fail(json.error || '获取捞瓶次数失败');
      }
      return ok(json.data);
    } catch (err) {
      if (err.message && err.message.includes('Failed to fetch')) {
        return fail('网络连接失败');
      }
      return fail(err.message || '获取捞瓶次数失败');
    }
  }

  // ============================================================
  // ★ 新增：获取留言的旅程日志
  // GET /api/messages/:id/journey
  // ============================================================
  async function getJourneyLogs(messageId) {
    if (!messageId) return fail('留言ID不能为空');
    try {
      const res = await fetch(API_BASE + '/messages/' + encodeURIComponent(messageId) + '/journey');
      const json = await res.json();
      if (!json.success) {
        return fail(json.error || '获取旅程日志失败');
      }
      return ok(json.data || []);
    } catch (err) {
      if (err.message && err.message.includes('Failed to fetch')) {
        return fail('网络连接失败');
      }
      return fail(err.message || '获取旅程日志失败');
    }
  }

  // ============================================================
  // ★ 灯塔通知：获取未读回复数
  // GET /api/user/unread-count（需登录）
  // ============================================================
  async function getUnreadCount() {
    try {
      const token = getToken();
      if (!token) return fail('请先登录');
      const res = await fetch(API_BASE + '/user/unread-count', {
        headers: { 'Authorization': 'Bearer ' + token },
      });
      const json = await res.json();
      if (!json.success) {
        return fail(json.error || '获取未读数失败');
      }
      return ok(json.data);
    } catch (err) {
      if (err.message && err.message.includes('Failed to fetch')) {
        return fail('网络连接失败');
      }
      return fail(err.message || '获取未读数失败');
    }
  }

  // ============================================================
  // ★ 灯塔通知：标记已读
  // POST /api/user/mark-read（需登录）
  // ============================================================
  async function markRead() {
    try {
      const token = getToken();
      if (!token) return fail('请先登录');
      const res = await fetch(API_BASE + '/user/mark-read', {
        method: 'POST',
        headers: { 'Authorization': 'Bearer ' + token },
      });
      const json = await res.json();
      if (!json.success) {
        return fail(json.error || '标记已读失败');
      }
      return ok(json.data);
    } catch (err) {
      if (err.message && err.message.includes('Failed to fetch')) {
        return fail('网络连接失败');
      }
      return fail(err.message || '标记已读失败');
    }
  }

  // ============================================================
  // ★ 收藏：获取收藏列表
  // GET /api/favorites（需登录）
  // ============================================================
  async function getFavorites() {
    try {
      const token = getToken();
      if (!token) return fail('请先登录');
      const res = await fetch(API_BASE + '/favorites', {
        headers: { 'Authorization': 'Bearer ' + token },
      });
      const json = await res.json();
      if (!json.success) {
        return fail(json.error || '获取收藏列表失败');
      }
      // 转换格式兼容旧代码
      const messages = (json.data || []).map(transformMessage);
      return ok(messages);
    } catch (err) {
      if (err.message && err.message.includes('Failed to fetch')) {
        return fail('网络连接失败');
      }
      return fail(err.message || '获取收藏列表失败');
    }
  }

  // ============================================================
  // ★ 收藏：添加收藏
  // POST /api/favorites/:messageId（需登录）
  // ============================================================
  async function addFavorite(messageId) {
    if (!messageId) return fail('留言ID不能为空');
    try {
      const token = getToken();
      if (!token) return fail('请先登录');
      const res = await fetch(API_BASE + '/favorites/' + encodeURIComponent(messageId), {
        method: 'POST',
        headers: { 'Authorization': 'Bearer ' + token },
      });
      const json = await res.json();
      if (!json.success) {
        return fail(json.error || '添加收藏失败');
      }
      return ok(json.data);
    } catch (err) {
      if (err.message && err.message.includes('Failed to fetch')) {
        return fail('网络连接失败');
      }
      return fail(err.message || '添加收藏失败');
    }
  }

  // ============================================================
  // ★ 收藏：取消收藏
  // DELETE /api/favorites/:messageId（需登录）
  // ============================================================
  async function removeFavorite(messageId) {
    if (!messageId) return fail('留言ID不能为空');
    try {
      const token = getToken();
      if (!token) return fail('请先登录');
      const res = await fetch(API_BASE + '/favorites/' + encodeURIComponent(messageId), {
        method: 'DELETE',
        headers: { 'Authorization': 'Bearer ' + token },
      });
      const json = await res.json();
      if (!json.success) {
        return fail(json.error || '取消收藏失败');
      }
      return ok(json.data);
    } catch (err) {
      if (err.message && err.message.includes('Failed to fetch')) {
        return fail('网络连接失败');
      }
      return fail(err.message || '取消收藏失败');
    }
  }

  // ============================================================
  // ★ 收藏：检查收藏状态
  // GET /api/favorites/:messageId/status（需登录）
  // ============================================================
  async function getFavoriteStatus(messageId) {
    if (!messageId) return fail('留言ID不能为空');
    try {
      const token = getToken();
      if (!token) return fail('请先登录');
      const res = await fetch(API_BASE + '/favorites/' + encodeURIComponent(messageId) + '/status', {
        headers: { 'Authorization': 'Bearer ' + token },
      });
      const json = await res.json();
      if (!json.success) {
        return fail(json.error || '获取收藏状态失败');
      }
      return ok(json.data);
    } catch (err) {
      if (err.message && err.message.includes('Failed to fetch')) {
        return fail('网络连接失败');
      }
      return fail(err.message || '获取收藏状态失败');
    }
  }

  // ============================================================
  // ★ 故事瓶：获取故事的所有段落
  // GET /api/messages/story/:storyId
  // ============================================================
  async function getStorySegments(storyId) {
    if (!storyId) return fail('故事ID不能为空');
    try {
      const res = await fetch(API_BASE + '/messages/story/' + encodeURIComponent(storyId));
      const json = await res.json();
      if (!json.success) return fail(json.error || '获取故事段落失败');
      return ok(json.data || []);
    } catch (err) {
      if (err.message && err.message.includes('Failed to fetch')) return fail('网络连接失败');
      return fail(err.message || '获取故事段落失败');
    }
  }

  // ============================================================
  // ★ 故事瓶：续写故事
  // POST /api/messages/:id/continue（需登录）
  // ============================================================
  async function continueStory(messageId, content) {
    if (!messageId || !content) return fail('参数不完整');
    if (content.length > 500) return fail('续写内容不能超过500字');
    try {
      const token = getToken();
      if (!token) return fail('请先登录');
      const res = await fetch(API_BASE + '/messages/' + encodeURIComponent(messageId) + '/continue', {
        method: 'POST',
        headers: {
          'Authorization': 'Bearer ' + token,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ content: content.trim() }),
      });
      const json = await res.json();
      if (!json.success) return fail(json.error || '续写故事失败');
      return ok(json.data);
    } catch (err) {
      if (err.message && err.message.includes('Failed to fetch')) return fail('网络连接失败');
      return fail(err.message || '续写故事失败');
    }
  }

  // ============================================================
  // ★ 故事瓶：完成故事
  // POST /api/messages/:id/complete-story（需登录）
  // ============================================================
  async function completeStory(messageId) {
    if (!messageId) return fail('留言ID不能为空');
    try {
      const token = getToken();
      if (!token) return fail('请先登录');
      const res = await fetch(API_BASE + '/messages/' + encodeURIComponent(messageId) + '/complete-story', {
        method: 'POST',
        headers: { 'Authorization': 'Bearer ' + token },
      });
      const json = await res.json();
      if (!json.success) return fail(json.error || '完成故事失败');
      return ok(json.data);
    } catch (err) {
      if (err.message && err.message.includes('Failed to fetch')) return fail('网络连接失败');
      return fail(err.message || '完成故事失败');
    }
  }

  // ============================================================
  // ★ 好友模块：搜索用户
  // GET /api/users?search=keyword（需登录）
  // ============================================================
  async function searchUsers(keyword) {
    if (!keyword) return fail('搜索关键词不能为空');
    try {
      const token = getToken();
      if (!token) return fail('请先登录');
      const res = await fetch(API_BASE + '/users?search=' + encodeURIComponent(keyword), {
        headers: { 'Authorization': 'Bearer ' + token },
      });
      const json = await res.json();
      if (!json.success) return fail(json.error || '搜索失败');
      return ok(json.data || []);
    } catch (err) {
      if (err.message && err.message.includes('Failed to fetch')) return fail('网络连接失败');
      return fail(err.message || '搜索失败');
    }
  }

  // ============================================================
  // ★ 好友模块：发送好友申请
  // POST /api/friends/request（需登录）
  // ============================================================
  async function sendFriendRequest(friendId) {
    if (!friendId) return fail('请指定好友用户名');
    try {
      const token = getToken();
      if (!token) return fail('请先登录');
      const res = await fetch(API_BASE + '/friends/request', {
        method: 'POST',
        headers: {
          'Authorization': 'Bearer ' + token,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ friendId }),
      });
      const json = await res.json();
      if (!json.success) return fail(json.error || '发送失败');
      return ok(json.data);
    } catch (err) {
      if (err.message && err.message.includes('Failed to fetch')) return fail('网络连接失败');
      return fail(err.message || '发送失败');
    }
  }

  // ============================================================
  // ★ 好友模块：接受好友申请
  // POST /api/friends/accept（需登录）
  // ============================================================
  async function acceptFriendRequest(friendId) {
    if (!friendId) return fail('请指定好友用户名');
    try {
      const token = getToken();
      if (!token) return fail('请先登录');
      const res = await fetch(API_BASE + '/friends/accept', {
        method: 'POST',
        headers: {
          'Authorization': 'Bearer ' + token,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ friendId }),
      });
      const json = await res.json();
      if (!json.success) return fail(json.error || '接受失败');
      return ok(json.data);
    } catch (err) {
      if (err.message && err.message.includes('Failed to fetch')) return fail('网络连接失败');
      return fail(err.message || '接受失败');
    }
  }

  // ============================================================
  // ★ 好友模块：删除好友
  // DELETE /api/friends（需登录）
  // ============================================================
  async function removeFriend(friendId) {
    if (!friendId) return fail('请指定好友用户名');
    try {
      const token = getToken();
      if (!token) return fail('请先登录');
      const res = await fetch(API_BASE + '/friends', {
        method: 'DELETE',
        headers: {
          'Authorization': 'Bearer ' + token,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ friendId }),
      });
      const json = await res.json();
      if (!json.success) return fail(json.error || '删除失败');
      return ok(json.data);
    } catch (err) {
      if (err.message && err.message.includes('Failed to fetch')) return fail('网络连接失败');
      return fail(err.message || '删除失败');
    }
  }

  // ============================================================
  // ★ 好友模块：获取好友列表
  // GET /api/friends（需登录）
  // ============================================================
  async function getFriends() {
    try {
      const token = getToken();
      if (!token) return fail('请先登录');
      const res = await fetch(API_BASE + '/friends', {
        headers: { 'Authorization': 'Bearer ' + token },
      });
      const json = await res.json();
      if (!json.success) return fail(json.error || '获取好友列表失败');
      return ok(json.data);
    } catch (err) {
      if (err.message && err.message.includes('Failed to fetch')) return fail('网络连接失败');
      return fail(err.message || '获取好友列表失败');
    }
  }

  // ============================================================
  // ★ 成就系统：获取成就列表
  // GET /api/achievements（需登录）
  // ============================================================
  async function getAchievements() {
    try {
      const token = getToken();
      if (!token) return fail('请先登录');
      const res = await fetch(API_BASE + '/achievements', {
        headers: { 'Authorization': 'Bearer ' + token },
      });
      const json = await res.json();
      if (!json.success) return fail(json.error || '获取成就列表失败');
      return ok(json.data || []);
    } catch (err) {
      if (err.message && err.message.includes('Failed to fetch')) return fail('网络连接失败');
      return fail(err.message || '获取成就列表失败');
    }
  }

  // ============================================================
  // ★ 瓶中花园：获取花园物品列表
  // GET /api/garden（需登录）
  // ============================================================
  async function getGarden(userId) {
    try {
      const token = getToken();
      if (!token) return fail('请先登录');
      let url = API_BASE + '/garden';
      if (userId) url += '?user=' + encodeURIComponent(userId);
      const res = await fetch(url, {
        headers: { 'Authorization': 'Bearer ' + token },
      });
      const json = await res.json();
      if (!json.success) return fail(json.error || '获取花园失败');
      return ok(json.data);
    } catch (err) {
      if (err.message && err.message.includes('Failed to fetch')) return fail('网络连接失败');
      return fail(err.message || '获取花园失败');
    }
  }

  // ============================================================
  // ★ 定制化瓶子皮肤：获取皮肤列表
  // GET /api/skins（需登录）
  // ============================================================
  async function getSkins() {
    try {
      const token = getToken();
      if (!token) return fail('请先登录');
      const res = await fetch(API_BASE + '/skins', {
        headers: { 'Authorization': 'Bearer ' + token },
      });
      const json = await res.json();
      if (!json.success) return fail(json.error || '获取皮肤列表失败');
      return ok(json.data);
    } catch (err) {
      if (err.message && err.message.includes('Failed to fetch')) return fail('网络连接失败');
      return fail(err.message || '获取皮肤列表失败');
    }
  }

  // ============================================================
  // ★ 定制化瓶子皮肤：兑换皮肤
  // POST /api/skins/:skinKey（需登录）
  // ============================================================
  async function redeemSkin(skinKey) {
    if (!skinKey) return fail('请指定皮肤');
    try {
      const token = getToken();
      if (!token) return fail('请先登录');
      const res = await fetch(API_BASE + '/skins/' + encodeURIComponent(skinKey), {
        method: 'POST',
        headers: { 'Authorization': 'Bearer ' + token },
      });
      const json = await res.json();
      if (!json.success) return fail(json.error || '兑换失败');
      return ok(json.data);
    } catch (err) {
      if (err.message && err.message.includes('Failed to fetch')) return fail('网络连接失败');
      return fail(err.message || '兑换失败');
    }
  }

  // ============================================================
  // ★ 定制化瓶子皮肤：切换皮肤
  // POST /api/settings/skin（需登录）
  // ============================================================
  async function switchSkin(skinKey) {
    if (!skinKey) return fail('请指定皮肤');
    try {
      const token = getToken();
      if (!token) return fail('请先登录');
      const res = await fetch(API_BASE + '/settings/skin', {
        method: 'POST',
        headers: {
          'Authorization': 'Bearer ' + token,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ skinKey }),
      });
      const json = await res.json();
      if (!json.success) return fail(json.error || '切换失败');
      return ok(json.data);
    } catch (err) {
      if (err.message && err.message.includes('Failed to fetch')) return fail('网络连接失败');
      return fail(err.message || '切换失败');
    }
  }

  // ============================================================
  // ★ 用户完整信息：获取用户 Profile
  // GET /api/user/profile（需登录）
  // ============================================================
  async function getUserProfile() {
    try {
      const token = getToken();
      if (!token) return fail('请先登录');
      const res = await fetch(API_BASE + '/user/profile', {
        headers: { 'Authorization': 'Bearer ' + token },
      });
      const json = await res.json();
      if (!json.success) return fail(json.error || '获取用户信息失败');
      return ok(json.data);
    } catch (err) {
      if (err.message && err.message.includes('Failed to fetch')) return fail('网络连接失败');
      return fail(err.message || '获取用户信息失败');
    }
  }

  // ============================================================
  // ★ 年度回顾：获取用户年度数据统计
  // GET /api/user/yearly-review?year=2026（需登录）
  // ============================================================
  async function getYearlyReview(year) {
    try {
      const token = getToken();
      if (!token) return fail('请先登录');
      let url = API_BASE + '/user/yearly-review';
      if (year) url += '?year=' + encodeURIComponent(year);
      const res = await fetch(url, {
        headers: { 'Authorization': 'Bearer ' + token },
      });
      const json = await res.json();
      if (!json.success) return fail(json.error || '获取年度回顾失败');
      return ok(json.data);
    } catch (err) {
      if (err.message && err.message.includes('Failed to fetch')) return fail('网络连接失败');
      return fail(err.message || '获取年度回顾失败');
    }
  }

  // ============================================================
  // ★ 不完美博物馆：获取博物馆瓶子列表
  // GET /api/museum（无需登录）
  // ============================================================
  async function getMuseumMessages() {
    try {
      const res = await fetch(API_BASE + '/museum');
      const json = await res.json();
      if (!json.success) return fail(json.error || '获取博物馆数据失败');
      return ok(json.data || []);
    } catch (err) {
      if (err.message && err.message.includes('Failed to fetch')) return fail('网络连接失败');
      return fail(err.message || '获取博物馆数据失败');
    }
  }

  // ============================================================
  // ★ AI 诗歌生成
  // POST /api/ai/poem（需登录）
  // ============================================================
  async function generatePoem(keywords) {
    try {
      const token = getToken();
      if (!token) return fail('请先登录');
      const res = await fetch(API_BASE + '/ai/poem', {
        method: 'POST',
        headers: {
          'Authorization': 'Bearer ' + token,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ keywords }),
      });
      const json = await res.json();
      if (!json.success) return fail(json.error || '诗歌生成失败');
      return ok(json.data);
    } catch (err) {
      if (err.message && err.message.includes('Failed to fetch')) return fail('网络连接失败');
      return fail(err.message || '诗歌生成失败');
    }
  }

  // ★ 归还瓶子
  async function returnBottle(messageId) {
    try {
      const token = getToken();
      if (!token) return fail('请先登录');
      const res = await fetch(API_BASE + '/messages/' + encodeURIComponent(messageId) + '/return', {
        method: 'POST',
        headers: { 'Authorization': 'Bearer ' + token },
      });
      const json = await res.json();
      if (!json.success) return fail(json.error || '操作失败');
      return ok(json.data);
    } catch (err) {
      if (err.message && err.message.includes('Failed to fetch')) return fail('网络连接失败');
      return fail(err.message || '操作失败');
    }
  }

  // ★ 收藏瓶子
  async function collectBottle(messageId) {
    try {
      const token = getToken();
      if (!token) return fail('请先登录');
      const res = await fetch(API_BASE + '/messages/' + encodeURIComponent(messageId) + '/collect', {
        method: 'POST',
        headers: { 'Authorization': 'Bearer ' + token },
      });
      const json = await res.json();
      if (!json.success) return fail(json.error || '操作失败');
      return ok(json.data);
    } catch (err) {
      if (err.message && err.message.includes('Failed to fetch')) return fail('网络连接失败');
      return fail(err.message || '操作失败');
    }
  }

  // ★ 获取回收站瓶子
  async function getRecycledMessages() {
    try {
      const token = getToken();
      if (!token) return fail('请先登录');
      const res = await fetch(API_BASE + '/messages/recycled', {
        headers: { 'Authorization': 'Bearer ' + token },
      });
      const json = await res.json();
      if (!json.success) return fail(json.error || '获取失败');
      return ok(json.data || []);
    } catch (err) {
      if (err.message && err.message.includes('Failed to fetch')) return fail('网络连接失败');
      return fail(err.message || '获取失败');
    }
  }

  // ============================================================
  // 暴露 API（保持与旧代码完全一致的导出）
  // ============================================================
  const api = {
    createUser, getUser,
    createMessage, getMessageById, getRandomPublicMessages,
    getUserMessages, addReply, getReplies,
    deleteMessage, updateMessage,
    getDailyPickups, getJourneyLogs,
    getUnreadCount, markRead,
    addFavorite, removeFavorite, getFavorites, getFavoriteStatus,
    getStorySegments, continueStory, completeStory,
    searchUsers, sendFriendRequest, acceptFriendRequest, removeFriend, getFriends, getAchievements,
    getGarden, getSkins, redeemSkin, switchSkin, getUserProfile, getYearlyReview, getMuseumMessages,
    generatePoem, returnBottle, collectBottle, getRecycledMessages,
  };

  console.log('[DB] 远程 API 数据模块已就绪（API: ' + API_BASE + '）');
  return api;
})();

window.DB = DB;
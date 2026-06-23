// ============================================================
// 漂流瓶留言空间 — Node.js + Express 后端服务
// 数据库：MySQL（cloud_bottle）
// ============================================================

const express = require('express');
const mysql = require('mysql2/promise');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const multer = require('multer');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const axios = require('axios');
const http = require('http');
const WebSocket = require('ws');

// 加载环境变量（从项目根目录的 .env 文件）
require('dotenv').config({ path: path.join(__dirname, '.env') });

const app = express();
const server = http.createServer(app);
const PORT = process.env.PORT || 3000;

// ============================================================
// 中间件配置
// ============================================================

// 跨域
app.use(cors());

// 解析 JSON 请求体
app.use(express.json());

// 解析 URL-encoded 请求体
app.use(express.urlencoded({ extended: true }));

// ============================================================
// ★ WebSocket 服务器：在线人数实时广播
// ============================================================
const wss = new WebSocket.Server({ server });
const onlineUsers = new Set();

wss.on('connection', (ws) => {
  onlineUsers.add(ws);
  broadcastOnlineCount();

  ws.on('close', () => {
    onlineUsers.delete(ws);
    broadcastOnlineCount();
  });

  ws.on('error', () => {
    onlineUsers.delete(ws);
    broadcastOnlineCount();
  });
});

function broadcastOnlineCount() {
  const count = onlineUsers.size;
  const msg = JSON.stringify({ type: 'online', count });
  wss.clients.forEach(client => {
    if (client.readyState === WebSocket.OPEN) {
      client.send(msg);
    }
  });
}

// ★ 灯塔光柱消息广播
function broadcastLighthouseBeam(data) {
  const msg = JSON.stringify({ type: 'lighthouseBeam', ...data });
  wss.clients.forEach(client => {
    if (client.readyState === WebSocket.OPEN) {
      client.send(msg);
    }
  });
}

// 静态文件服务：托管前端页面
app.use(express.static(path.join(__dirname, '..', 'bottle-space')));

// 静态文件服务：托管 uploads 目录，让前端可以直接访问上传的文件
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

// ============================================================
// 数据库连接池
// ============================================================
const pool = mysql.createPool({
  host:     process.env.DB_HOST || 'localhost',
  port:     parseInt(process.env.DB_PORT) || 3306,
  user:     process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'cloud_bottle',
  waitForConnections: true,
  connectionLimit: 10,
  charset: 'utf8mb4',
});

// ============================================================
// Multer 文件上传配置
// 根据文件类型分别存储到 uploads/audio、uploads/images、uploads/videos
// ============================================================
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    let subDir = 'images';
    if (file.fieldname === 'audio')  subDir = 'audio';
    if (file.fieldname === 'video')  subDir = 'videos';
    const dir = path.join(__dirname, 'uploads', subDir);
    // 确保目录存在
    fs.mkdirSync(dir, { recursive: true });
    cb(null, dir);
  },
  filename: (req, file, cb) => {
    // 文件名：时间戳_随机数.扩展名，避免冲突
    const ext = path.extname(file.originalname) || '';
    const name = Date.now() + '_' + Math.round(Math.random() * 1e9) + ext;
    cb(null, name);
  },
});

const upload = multer({
  storage,
  limits: {
    fileSize: parseInt(process.env.MAX_FILE_SIZE) || 20 * 1024 * 1024, // 默认 20MB
  },
});

// 创建留言时，可同时上传音频、图片、视频
const uploadFields = upload.fields([
  { name: 'audio', maxCount: 1 },
  { name: 'image', maxCount: 1 },
  { name: 'video', maxCount: 1 },
]);

// ============================================================
// 工具函数
// ============================================================

/**
 * 生成 JWT Token
 * @param {object} payload - 要编码的数据（如 { username, nickname }）
 * @returns {string} JWT 字符串
 */
function generateToken(payload) {
  return jwt.sign(payload, process.env.JWT_SECRET, { expiresIn: '7d' });
}

/**
 * 统一成功响应格式
 * @param {object} res  - Express response 对象
 * @param {any}    data - 响应数据
 * @param {number} statusCode - HTTP 状态码，默认 200
 */
function ok(res, data, statusCode = 200) {
  return res.status(statusCode).json({ success: true, data });
}

/**
 * 统一失败响应格式
 * @param {object} res  - Express response 对象
 * @param {string} error - 错误信息
 * @param {number} statusCode - HTTP 状态码，默认 400
 */
function fail(res, error, statusCode = 400) {
  return res.status(statusCode).json({ success: false, error });
}

// ============================================================
// JWT 认证中间件
// 从请求头 Authorization: Bearer <token> 中提取并验证 JWT
// 验证通过后将用户信息挂载到 req.user
// ============================================================
function authMiddleware(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return fail(res, '请先登录', 401);
  }

  const token = authHeader.split(' ')[1];
  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    req.user = decoded; // { username, nickname, iat, exp }
    next();
  } catch (err) {
    return fail(res, '登录已过期，请重新登录', 401);
  }
}

// ============================================================
// API 路由
// ============================================================

// ----------------------------
// 用户注册
// POST /api/register
// Body: { username, password, nickname }
// ----------------------------
app.post('/api/register', async (req, res) => {
  try {
    const { username, password, nickname } = req.body;

    // 参数校验
    if (!username || !password || !nickname) {
      return fail(res, '用户名、密码和昵称不能为空');
    }
    if (username.length < 3 || username.length > 50) {
      return fail(res, '用户名长度需在 3-50 个字符之间');
    }
    if (password.length < 6) {
      return fail(res, '密码长度至少 6 个字符');
    }

    // 检查用户名是否已存在
    const [existing] = await pool.query(
      'SELECT id FROM users WHERE username = ?', [username]
    );
    if (existing.length > 0) {
      return fail(res, '该用户名已被注册');
    }

    // 加密密码
    const passwordHash = await bcrypt.hash(password, 10);

    // 插入用户
    const [result] = await pool.query(
      'INSERT INTO users (username, password_hash, nickname) VALUES (?, ?, ?)',
      [username, passwordHash, nickname]
    );

    // 生成 JWT
    const token = generateToken({ username, nickname });

    return ok(res, {
      id: result.insertId,
      username,
      nickname,
      bottleSkin: 'classic',
      points: 0,
      token,
    }, 201);
  } catch (err) {
    console.error('注册失败:', err);
    return fail(res, '服务器内部错误', 500);
  }
});

// ----------------------------
// 用户登录
// POST /api/login
// Body: { username, password }
// ----------------------------
app.post('/api/login', async (req, res) => {
  try {
    const { username, password } = req.body;

    if (!username || !password) {
      return fail(res, '用户名和密码不能为空');
    }

    // 查找用户
    const [users] = await pool.query(
      'SELECT id, username, password_hash, nickname, bottle_skin AS bottleSkin, points FROM users WHERE username = ?',
      [username]
    );
    if (users.length === 0) {
      return fail(res, '用户名或密码错误', 401);
    }

    const user = users[0];

    // 验证密码
    const isMatch = await bcrypt.compare(password, user.password_hash);
    if (!isMatch) {
      return fail(res, '用户名或密码错误', 401);
    }

    // 生成 JWT
    const token = generateToken({
      username: user.username,
      nickname: user.nickname,
    });

    return ok(res, {
      id: user.id,
      username: user.username,
      nickname: user.nickname,
      bottleSkin: user.bottleSkin || 'classic',
      points: user.points || 0,
      token,
    });
  } catch (err) {
    console.error('登录失败:', err);
    return fail(res, '服务器内部错误', 500);
  }
});

// ----------------------------
// 创建留言（需登录，支持音频/图片/视频文件上传）
// POST /api/messages
// Headers: Authorization: Bearer <token>
// Body (multipart/form-data): content, type, isPublic, audio, image, video, duration
// ----------------------------
app.post('/api/messages', authMiddleware, uploadFields, async (req, res) => {
  try {
    const { username, nickname } = req.user;
    const { content, type, isPublic, isAnonymous, duration, unlockAt, storyId, segmentIndex, city, visibleToFriends, isImperfect, waveformData, isPoem, poemKeywords, poemParentId, recyclable } = req.body;

    // 构建文件路径（相对于 uploads 目录）
    const audioPath = req.files?.audio?.[0]
      ? '/uploads/audio/' + req.files.audio[0].filename
      : null;
    const imagePath = req.files?.image?.[0]
      ? '/uploads/images/' + req.files.image[0].filename
      : null;
    const videoPath = req.files?.video?.[0]
      ? '/uploads/videos/' + req.files.video[0].filename
      : null;

    const isAnon = isAnonymous === 'true' ? 1 : 0;

    // 插入留言
    const [result] = await pool.query(
      `INSERT INTO messages
        (author_username, author_nickname, content, type, is_public, is_anonymous, audio_path, image_path, video_path, duration, unlock_at,
         story_id, segment_index, city, visible_to_friends, is_imperfect, waveform_data, is_poem, poem_keywords, poem_parent_id, recyclable, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        username,
        nickname,
        content || null,
        type || '语音留言',
        isPublic === 'false' ? 0 : 1,
        isAnon,
        audioPath,
        imagePath,
        videoPath,
        duration ? parseFloat(duration) : 0,
        unlockAt || null,
        storyId ? parseInt(storyId) : null,
        segmentIndex ? parseInt(segmentIndex) : 0,
        city || null,
        visibleToFriends === 'true' || visibleToFriends === true ? 1 : 0,
        isImperfect === 'true' || isImperfect === true ? 1 : 0,
        waveformData || null,
        isPoem === 'true' || isPoem === true ? 1 : 0,
        poemKeywords || null,
        poemParentId ? parseInt(poemParentId) : null,
        recyclable === 'true' || recyclable === true ? 1 : 0,
        'drifting',
      ]
    );

    const messageId = result.insertId;

    // ★ 记录旅程日志：创建
    await pool.query(
      'INSERT INTO journey_log (message_id, user_action, nickname, action_type) VALUES (?, ?, ?, ?)',
      [messageId, username, nickname, 'created']
    );

    // ★ 积分 +1
    await pool.query('UPDATE users SET points = points + 1 WHERE username = ?', [username]);

    // ★ 异步情绪分析（不阻塞）
    const textToAnalyze = content || '';
    if (textToAnalyze.trim()) {
      analyzeEmotion(messageId, textToAnalyze).catch(() => {});
    }

    // ★ 成就检查：first_bottle
    const [userMsgCount] = await pool.query(
      'SELECT COUNT(*) AS cnt FROM messages WHERE author_username = ?', [username]
    );
    if (userMsgCount[0].cnt === 1) {
      await pool.query(
        'INSERT IGNORE INTO achievements (user_id, achievement_key) VALUES (?, ?)',
        [username, 'first_bottle']
      );
    }

    // ★ 成就检查：night_owl（凌晨 0-4 点）
    const hour = new Date().getHours();
    if (hour >= 0 && hour < 4) {
      await pool.query(
        'INSERT IGNORE INTO achievements (user_id, achievement_key) VALUES (?, ?)',
        [username, 'night_owl']
      );
    }

    return ok(res, {
      id: messageId,
      authorUsername: username,
      authorNickname: nickname,
      content: content || null,
      type: type || '语音留言',
      isPublic: isPublic !== 'false',
      isAnonymous: isAnon === 1,
      audioPath,
      imagePath,
      videoPath,
      duration: duration ? parseFloat(duration) : 0,
      unlockAt: unlockAt || null,
      storyId: storyId ? parseInt(storyId) : null,
      segmentIndex: segmentIndex ? parseInt(segmentIndex) : 0,
      city: city || null,
      createdAt: new Date().toISOString(),
    }, 201);
  } catch (err) {
    console.error('创建留言失败:', err);
    return fail(res, '服务器内部错误', 500);
  }
});

// ----------------------------
// 随机获取公开留言（不需要登录）
// GET /api/messages/random?count=10
// 如果已登录（携带 Authorization 头），会记录每日捞瓶次数并记录旅程
// ----------------------------
app.get('/api/messages/random', async (req, res) => {
  try {
    const count = parseInt(req.query.count) || 10;
    const dailyPickupLimit = 5; // 每日捞瓶上限

    // ★ 尝试从 JWT 获取用户信息（可选认证）
    let username = null;
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      try {
        const decoded = jwt.verify(authHeader.split(' ')[1], process.env.JWT_SECRET);
        username = decoded.username;
      } catch (_) { /* token 无效时忽略 */ }
    }

    // ★ 如果已登录，检查每日捞瓶次数
    if (username) {
      const today = new Date().toISOString().slice(0, 10);
      const [rows] = await pool.query(
        'SELECT count FROM daily_pickups WHERE username = ? AND pickup_date = ?',
        [username, today]
      );

      if (rows.length > 0 && rows[0].count >= dailyPickupLimit) {
        return fail(res, `今日捞瓶次数已用完（${dailyPickupLimit}/${dailyPickupLimit}），明天再来吧`, 429);
      }
    }

    // ★ 获取好友列表（用于好友瓶子优先展示）
    let friendIds = [];
    if (username) {
      const [friends] = await pool.query(
        `SELECT CASE WHEN user_id = ? THEN friend_id ELSE user_id END AS friend_username
         FROM friendships WHERE (user_id = ? OR friend_id = ?) AND status = 'accepted'`,
        [username, username, username]
      );
      friendIds = friends.map(f => f.friend_username);
    }

    // 随机获取公开留言（排除未解锁的时间胶囊，好友瓶子优先）
    const baseSelect = `SELECT
      id, author_username AS authorUsername, author_nickname AS authorNickname,
      content, type, is_public AS isPublic, is_anonymous AS isAnonymous,
      audio_path AS audioPath, image_path AS imagePath, video_path AS videoPath,
      duration, reply_count AS replyCount, created_at AS createdAt,
      story_id AS storyId, segment_index AS segmentIndex, is_story_completed AS isStoryCompleted, city,
      visible_to_friends AS visibleToFriends,
      emotion, ai_echo AS aiEcho, is_imperfect AS isImperfect, waveform_data AS waveformData,
      is_poem AS isPoem, poem_keywords AS poemKeywords, poem_parent_id AS poemParentId, recyclable, status`;
    const baseWhere = `FROM messages
      WHERE is_public = 1
        AND is_imperfect = 0
        AND status = 'drifting'
        AND (unlock_at IS NULL OR unlock_at <= NOW())`;

    let messages = [];
    if (friendIds.length > 0) {
      const [friendBottles] = await pool.query(
        `${baseSelect}, 1 AS is_friend_bottle ${baseWhere}
          AND visible_to_friends = 1 AND author_username IN (?)
        ORDER BY RAND() LIMIT ?`,
        [friendIds, Math.ceil(count / 2)]
      );
      messages = friendBottles;
    }

    const remaining = count - messages.length;
    if (remaining > 0) {
      let query = `${baseSelect}, 0 AS is_friend_bottle ${baseWhere}`;
      let params = [];
      if (friendIds.length > 0) {
        query += ` AND (visible_to_friends = 0 OR author_username NOT IN (?))`;
        params.push(friendIds);
      }
      query += ` ORDER BY RAND() LIMIT ?`;
      params.push(remaining);
      const [publicBottles] = await pool.query(query, params);
      messages = messages.concat(publicBottles);
    }

    // ★ 匿名瓶：替换作者信息
    const processed = messages.map(msg => {
      if (msg.isAnonymous) {
        msg.authorUsername = '匿名';
        msg.authorNickname = '无名者';
      }
      return msg;
    });

    // ★ 如果已登录，扣减每日捞瓶次数
    if (username) {
      const today = new Date().toISOString().slice(0, 10);
      await pool.query(
        `INSERT INTO daily_pickups (username, pickup_date, count)
         VALUES (?, ?, 1)
         ON DUPLICATE KEY UPDATE count = count + 1`,
        [username, today]
      );

      // ★ 积分 +1（拾取）
      await pool.query('UPDATE users SET points = points + 1 WHERE username = ?', [username]);

      // ★ 成就检查：collector_50（累计拾取 50 个瓶子）
      const [totalPickups] = await pool.query(
        'SELECT SUM(count) AS total FROM daily_pickups WHERE username = ?', [username]
      );
      if (totalPickups[0].total >= 50) {
        await pool.query(
          'INSERT IGNORE INTO achievements (user_id, achievement_key) VALUES (?, ?)',
          [username, 'collector_50']
        );
      }
    }

    return ok(res, processed);
  } catch (err) {
    console.error('获取随机留言失败:', err);
    return fail(res, '服务器内部错误', 500);
  }
});

// ----------------------------
// 我的留言列表（需登录）
// GET /api/messages/my
// Headers: Authorization: Bearer <token>
// 注意：此路由必须在 /api/messages/:id 之前注册，否则 Express 会将 "my" 匹配为 :id 参数
// ----------------------------
app.get('/api/messages/my', authMiddleware, async (req, res) => {
  try {
    const { username } = req.user;

    const [messages] = await pool.query(
      `SELECT
        id, author_username AS authorUsername, author_nickname AS authorNickname,
        content, type, is_public AS isPublic, is_anonymous AS isAnonymous,
        audio_path AS audioPath, image_path AS imagePath, video_path AS videoPath,
        duration, reply_count AS replyCount, unlock_at AS unlockAt, created_at AS createdAt,
        story_id AS storyId, segment_index AS segmentIndex, is_story_completed AS isStoryCompleted, city,
        emotion, ai_echo AS aiEcho, is_imperfect AS isImperfect, waveform_data AS waveformData,
        is_poem AS isPoem, poem_keywords AS poemKeywords, poem_parent_id AS poemParentId, recyclable, status
       FROM messages
       WHERE author_username = ?
       ORDER BY created_at DESC`,
      [username]
    );

    return ok(res, messages);
  } catch (err) {
    console.error('获取我的留言列表失败:', err);
    return fail(res, '服务器内部错误', 500);
  }
});

// ----------------------------
// 获取故事所有段落（v4 新增）
// GET /api/messages/story/:storyId
// 注意：此路由必须在 /api/messages/:id 之前注册
// ----------------------------
app.get('/api/messages/story/:storyId', async (req, res) => {
  try {
    const storyId = parseInt(req.params.storyId);
    if (isNaN(storyId)) return fail(res, '无效的故事ID');

    const [segments] = await pool.query(
      `SELECT 
        id, author_username AS authorUsername, author_nickname AS authorNickname,
        content, type, segment_index AS segmentIndex, 
        is_story_completed AS isStoryCompleted,
        created_at AS createdAt
       FROM messages 
       WHERE story_id = ? 
       ORDER BY segment_index ASC`,
      [storyId]
    );

    if (segments.length === 0) return fail(res, '故事不存在', 404);
    return ok(res, segments);
  } catch (err) {
    console.error('获取故事段落失败:', err);
    return fail(res, '服务器内部错误', 500);
  }
});

// ============================================================
// ★ 获取被归还/收藏的瓶子（回收站）
// GET /api/messages/recycled（需登录）
// 注意：此路由必须在 /api/messages/:id 之前注册
// ============================================================
app.get('/api/messages/recycled', authMiddleware, async (req, res) => {
  try {
    const { username } = req.user;
    const [messages] = await pool.query(
      `SELECT id, author_nickname AS authorNickname, content, type, status, emotion, ai_echo AS aiEcho,
              audio_path AS audioPath, image_path AS imagePath, video_path AS videoPath,
              reply_count AS replyCount, created_at AS createdAt, city, is_poem AS isPoem,
              poem_keywords AS poemKeywords, poem_parent_id AS poemParentId
       FROM messages
       WHERE author_username = ? AND status IN ('returned', 'collected')
       ORDER BY created_at DESC`,
      [username]
    );
    return ok(res, messages);
  } catch (err) {
    console.error('获取回收站失败:', err);
    return fail(res, '服务器内部错误', 500);
  }
});

// ----------------------------
// 单条留言详情
// GET /api/messages/:id
// 如果已登录，记录"被拾取"旅程日志
// ----------------------------
app.get('/api/messages/:id', async (req, res) => {
  try {
    const messageId = parseInt(req.params.id);
    if (isNaN(messageId)) {
      return fail(res, '无效的留言 ID');
    }

    const [messages] = await pool.query(
      `SELECT
        id, author_username AS authorUsername, author_nickname AS authorNickname,
        content, type, is_public AS isPublic, is_anonymous AS isAnonymous,
        audio_path AS audioPath, image_path AS imagePath, video_path AS videoPath,
        duration, reply_count AS replyCount, created_at AS createdAt,
        story_id AS storyId, segment_index AS segmentIndex, is_story_completed AS isStoryCompleted, city,
        emotion, ai_echo AS aiEcho, is_imperfect AS isImperfect, waveform_data AS waveformData,
        is_poem AS isPoem, poem_keywords AS poemKeywords, poem_parent_id AS poemParentId, recyclable, status
       FROM messages
       WHERE id = ?`,
      [messageId]
    );

    if (messages.length === 0) {
      return fail(res, '留言不存在或已被删除', 404);
    }

    const msg = messages[0];

    // ★ 匿名瓶：替换作者信息
    if (msg.isAnonymous) {
      msg.authorUsername = '匿名';
      msg.authorNickname = '无名者';
    }

    // ★ 尝试记录"被拾取"旅程（可选认证）
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      try {
        const decoded = jwt.verify(authHeader.split(' ')[1], process.env.JWT_SECRET);
        // 检查是否已有 picked 记录（避免重复）
        const [existing] = await pool.query(
          'SELECT id FROM journey_log WHERE message_id = ? AND user_action = ? AND action_type = ?',
          [messageId, decoded.username, 'picked']
        );
        if (existing.length === 0) {
          await pool.query(
            'INSERT INTO journey_log (message_id, user_action, nickname, action_type) VALUES (?, ?, ?, ?)',
            [messageId, decoded.username, decoded.nickname, 'picked']
          );
          // ★ 积分 +1（拾取）
          await pool.query('UPDATE users SET points = points + 1 WHERE username = ?', [decoded.username]);
        }
      } catch (_) { /* token 无效时忽略 */ }
    }

    // ★ 成就检查：ocean_crosser
    const [uniquePickers] = await pool.query(
      'SELECT COUNT(DISTINCT user_action) AS cnt FROM journey_log WHERE message_id = ? AND action_type = "picked"',
      [messageId]
    );
    if (uniquePickers[0].cnt >= 5) {
      const [msg] = await pool.query('SELECT author_username FROM messages WHERE id = ?', [messageId]);
      if (msg.length > 0) {
        await pool.query(
          'INSERT IGNORE INTO achievements (user_id, achievement_key) VALUES (?, ?)',
          [msg[0].author_username, 'ocean_crosser']
        );
      }
    }

    return ok(res, msg);
  } catch (err) {
    console.error('获取留言详情失败:', err);
    return fail(res, '服务器内部错误', 500);
  }
});

// ----------------------------
// 续写故事（需登录，v4 新增）
// POST /api/messages/:id/continue
// 注意：此路由必须在 /api/messages/:id/replies 之前注册
// ----------------------------
app.post('/api/messages/:id/continue', authMiddleware, async (req, res) => {
  try {
    const messageId = parseInt(req.params.id);
    const { username, nickname } = req.user;
    const { content } = req.body;

    if (isNaN(messageId)) return fail(res, '无效的留言ID');
    if (!content || !content.trim()) return fail(res, '续写内容不能为空');

    // 获取当前留言信息
    const [messages] = await pool.query(
      'SELECT id, story_id, segment_index, author_username, is_story_completed FROM messages WHERE id = ?',
      [messageId]
    );
    if (messages.length === 0) return fail(res, '留言不存在', 404);

    const msg = messages[0];
    const storyId = msg.story_id || messageId;
    const nextSegmentIndex = (msg.segment_index || 0) + 1;

    // 不能续写自己的故事段落（同一故事不能连续同一人）
    if (msg.author_username === username) {
      return fail(res, '不能续写自己的故事段落，请等待其他人续写后再继续');
    }

    // 检查故事是否已完成
    if (msg.is_story_completed) {
      return fail(res, '故事已完成，无法继续续写');
    }

    // 创建新段落（续写内容作为新留言）
    const [result] = await pool.query(
      `INSERT INTO messages 
        (author_username, author_nickname, content, type, is_public, 
         story_id, segment_index)
       VALUES (?, ?, ?, '故事接力', 1, ?, ?)`,
      [username, nickname, content.trim(), storyId, nextSegmentIndex]
    );

    // 如果达到10段，标记故事完成
    let isCompleted = false;
    if (nextSegmentIndex >= 10) {
      await pool.query(
        'UPDATE messages SET is_story_completed = 1 WHERE story_id = ?',
        [storyId]
      );
      isCompleted = true;
    }

    // 记录旅程
    await pool.query(
      'INSERT INTO journey_log (message_id, user_action, nickname, action_type) VALUES (?, ?, ?, ?)',
      [messageId, username, nickname, 'continued']
    );

    // ★ 积分 +1
    await pool.query('UPDATE users SET points = points + 1 WHERE username = ?', [username]);

    // ★ 成就检查：storyteller（第一次续写故事）
    if (nextSegmentIndex === 2) {
      await pool.query(
        'INSERT IGNORE INTO achievements (user_id, achievement_key) VALUES (?, ?)',
        [username, 'storyteller']
      );
    }

    return ok(res, {
      id: result.insertId,
      storyId,
      segmentIndex: nextSegmentIndex,
      isStoryCompleted: isCompleted,
      content: content.trim(),
      createdAt: new Date().toISOString(),
    }, 201);
  } catch (err) {
    console.error('续写故事失败:', err);
    return fail(res, '服务器内部错误', 500);
  }
});

// ----------------------------
// 手动完成故事（需登录，v4 新增）
// POST /api/messages/:id/complete-story
// 注意：此路由必须在 /api/messages/:id/replies 之前注册
// ----------------------------
app.post('/api/messages/:id/complete-story', authMiddleware, async (req, res) => {
  try {
    const messageId = parseInt(req.params.id);
    const { username } = req.user;

    if (isNaN(messageId)) return fail(res, '无效的留言ID');

    const [messages] = await pool.query(
      'SELECT id, story_id, author_username FROM messages WHERE id = ?',
      [messageId]
    );
    if (messages.length === 0) return fail(res, '留言不存在', 404);

    const msg = messages[0];
    const storyId = msg.story_id || messageId;

    await pool.query(
      'UPDATE messages SET is_story_completed = 1 WHERE story_id = ?',
      [storyId]
    );

    // ★ 花园物品：故事完成 → fish
    await pool.query('INSERT INTO garden_items (user_id, item_type, source_message_id) VALUES (?, ?, ?)',
      [msg[0].author_username, 'fish', messageId]
    );

    return ok(res, { message: '故事已完成' });
  } catch (err) {
    console.error('完成故事失败:', err);
    return fail(res, '服务器内部错误', 500);
  }
});

// ----------------------------
// 获取留言的回复列表
// GET /api/messages/:id/replies
// ----------------------------
app.get('/api/messages/:id/replies', async (req, res) => {
  try {
    const messageId = parseInt(req.params.id);
    if (isNaN(messageId)) {
      return fail(res, '无效的留言 ID');
    }

    const [replies] = await pool.query(
      `SELECT
        id, message_id AS messageId,
        author_username AS authorUsername, author_nickname AS authorNickname,
        content, created_at AS createdAt
       FROM replies
       WHERE message_id = ?
       ORDER BY created_at ASC`,
      [messageId]
    );

    return ok(res, replies);
  } catch (err) {
    console.error('获取回复列表失败:', err);
    return fail(res, '服务器内部错误', 500);
  }
});

// ----------------------------
// 添加回复（需登录）
// POST /api/messages/:id/replies
// Headers: Authorization: Bearer <token>
// Body: { content }
// ----------------------------
app.post('/api/messages/:id/replies', authMiddleware, async (req, res) => {
  try {
    const messageId = parseInt(req.params.id);
    const { username, nickname } = req.user;
    const { content } = req.body;

    if (isNaN(messageId)) {
      return fail(res, '无效的留言 ID');
    }
    if (!content || !content.trim()) {
      return fail(res, '回复内容不能为空');
    }

    // 检查留言是否存在，并获取作者
    const [messages] = await pool.query(
      'SELECT id, author_username FROM messages WHERE id = ?', [messageId]
    );
    if (messages.length === 0) {
      return fail(res, '留言不存在或已被删除', 404);
    }

    const messageAuthor = messages[0].author_username;

    // 插入回复
    const [result] = await pool.query(
      'INSERT INTO replies (message_id, author_username, author_nickname, content) VALUES (?, ?, ?, ?)',
      [messageId, username, nickname, content.trim()]
    );

    // 更新留言的回复计数
    await pool.query(
      'UPDATE messages SET reply_count = reply_count + 1 WHERE id = ?',
      [messageId]
    );

    // ★ 记录旅程日志：被回复
    await pool.query(
      'INSERT INTO journey_log (message_id, user_action, nickname, action_type) VALUES (?, ?, ?, ?)',
      [messageId, username, nickname, 'replied']
    );

    // ★ 更新留言作者的未读回复数
    await pool.query(
      'UPDATE users SET unread_replies = unread_replies + 1 WHERE username = ?',
      [messageAuthor]
    );

    // ★ 积分 +1
    await pool.query('UPDATE users SET points = points + 1 WHERE username = ?', [username]);

    // ★ 花园物品：收到回复 → coral
    await pool.query('INSERT INTO garden_items (user_id, item_type, source_message_id) VALUES (?, ?, ?)',
      [messageAuthor, 'coral', messageId]
    );

    // ★ 成就检查：echo_10（收到 10 条回复）
    const [replyCount] = await pool.query(
      'SELECT COUNT(*) AS cnt FROM replies WHERE message_id = ?', [messageId]
    );
    if (replyCount[0].cnt >= 10) {
      const [msg] = await pool.query('SELECT author_username FROM messages WHERE id = ?', [messageId]);
      if (msg.length > 0) {
        await pool.query(
          'INSERT IGNORE INTO achievements (user_id, achievement_key) VALUES (?, ?)',
          [msg[0].author_username, 'echo_10']
        );
      }
    }

    return ok(res, {
      id: result.insertId,
      messageId,
      authorUsername: username,
      authorNickname: nickname,
      content: content.trim(),
      createdAt: new Date().toISOString(),
    }, 201);
  } catch (err) {
    console.error('添加回复失败:', err);
    return fail(res, '服务器内部错误', 500);
  }
});

// ----------------------------
// 删除留言（需登录，仅作者可删，同时删除关联文件）
// DELETE /api/messages/:id
// Headers: Authorization: Bearer <token>
// ----------------------------
app.delete('/api/messages/:id', authMiddleware, async (req, res) => {
  try {
    const messageId = parseInt(req.params.id);
    const { username } = req.user;

    if (isNaN(messageId)) {
      return fail(res, '无效的留言 ID');
    }

    // 检查留言是否存在，且是否为作者
    const [messages] = await pool.query(
      'SELECT id, author_username, audio_path, image_path, video_path FROM messages WHERE id = ?',
      [messageId]
    );
    if (messages.length === 0) {
      return fail(res, '留言不存在或已被删除', 404);
    }

    const msg = messages[0];
    if (msg.author_username !== username) {
      return fail(res, '无权删除他人的留言', 403);
    }

    // 删除关联的物理文件（音频、图片、视频）
    const filePaths = [msg.audio_path, msg.image_path, msg.video_path].filter(Boolean);
    filePaths.forEach(filePath => {
      const fullPath = path.join(__dirname, filePath);
      if (fs.existsSync(fullPath)) {
        fs.unlinkSync(fullPath);
      }
    });

    // 删除留言（CASCADE 会自动删除关联的回复）
    await pool.query('DELETE FROM messages WHERE id = ?', [messageId]);

    return ok(res, { message: '留言已删除' });
  } catch (err) {
    console.error('删除留言失败:', err);
    return fail(res, '服务器内部错误', 500);
  }
});

// ============================================================
// 新增 API 路由（v2）
// ============================================================

// ----------------------------
// 获取每日剩余捞瓶次数（需登录）
// GET /api/user/daily-pickups
// Headers: Authorization: Bearer <token>
// ----------------------------
app.get('/api/user/daily-pickups', authMiddleware, async (req, res) => {
  try {
    const { username } = req.user;
    const today = new Date().toISOString().slice(0, 10);
    const dailyPickupLimit = 5;

    const [rows] = await pool.query(
      'SELECT count FROM daily_pickups WHERE username = ? AND pickup_date = ?',
      [username, today]
    );

    const used = rows.length > 0 ? rows[0].count : 0;
    const remaining = Math.max(0, dailyPickupLimit - used);

    return ok(res, { used, remaining, limit: dailyPickupLimit });
  } catch (err) {
    console.error('获取每日捞瓶次数失败:', err);
    return fail(res, '服务器内部错误', 500);
  }
});

// ----------------------------
// 获取留言的旅程日志
// GET /api/messages/:id/journey
// ----------------------------
app.get('/api/messages/:id/journey', async (req, res) => {
  try {
    const messageId = parseInt(req.params.id);
    if (isNaN(messageId)) {
      return fail(res, '无效的留言 ID');
    }

    // 先检查留言是否存在
    const [messages] = await pool.query(
      'SELECT id FROM messages WHERE id = ?', [messageId]
    );
    if (messages.length === 0) {
      return fail(res, '留言不存在或已被删除', 404);
    }

    const [logs] = await pool.query(
      `SELECT id, message_id AS messageId,
        user_action AS userAction, nickname, action_type AS actionType,
        created_at AS createdAt
       FROM journey_log
       WHERE message_id = ?
       ORDER BY created_at ASC`,
      [messageId]
    );

    return ok(res, logs);
  } catch (err) {
    console.error('获取旅程日志失败:', err);
    return fail(res, '服务器内部错误', 500);
  }
});

// ----------------------------
// 灯塔通知 — 获取未读回复数（需登录）
// GET /api/user/unread-count
// Headers: Authorization: Bearer <token>
// ----------------------------
app.get('/api/user/unread-count', authMiddleware, async (req, res) => {
  try {
    const { username } = req.user;

    const [rows] = await pool.query(
      'SELECT unread_replies FROM users WHERE username = ?',
      [username]
    );

    const count = rows.length > 0 ? rows[0].unread_replies : 0;
    return ok(res, { count });
  } catch (err) {
    console.error('获取未读回复数失败:', err);
    return fail(res, '服务器内部错误', 500);
  }
});

// ----------------------------
// 灯塔通知 — 标记已读（需登录）
// POST /api/user/mark-read
// Headers: Authorization: Bearer <token>
// ----------------------------
app.post('/api/user/mark-read', authMiddleware, async (req, res) => {
  try {
    const { username } = req.user;

    await pool.query(
      'UPDATE users SET unread_replies = 0 WHERE username = ?',
      [username]
    );

    return ok(res, { message: '已标记为已读' });
  } catch (err) {
    console.error('标记已读失败:', err);
    return fail(res, '服务器内部错误', 500);
  }
});

// ----------------------------
// 收藏 — 检查某留言是否已收藏（需登录）
// GET /api/favorites/:messageId/status
// Headers: Authorization: Bearer <token>
// 注意：此路由必须在 GET /api/favorites 之前注册
// ----------------------------
app.get('/api/favorites/:messageId/status', authMiddleware, async (req, res) => {
  try {
    const { username } = req.user;
    const messageId = parseInt(req.params.messageId);
    if (isNaN(messageId)) {
      return fail(res, '无效的留言 ID');
    }

    const [rows] = await pool.query(
      'SELECT COUNT(*) as count FROM favorites WHERE user_id = ? AND message_id = ?',
      [username, messageId]
    );

    return ok(res, { favorited: rows[0].count > 0 });
  } catch (err) {
    console.error('检查收藏状态失败:', err);
    return fail(res, '服务器内部错误', 500);
  }
});

// ----------------------------
// 收藏 — 收藏留言（需登录）
// POST /api/favorites/:messageId
// Headers: Authorization: Bearer <token>
// ----------------------------
app.post('/api/favorites/:messageId', authMiddleware, async (req, res) => {
  try {
    const { username } = req.user;
    const messageId = parseInt(req.params.messageId);
    if (isNaN(messageId)) {
      return fail(res, '无效的留言 ID');
    }

    // 检查留言是否存在
    const [messages] = await pool.query(
      'SELECT id, author_username FROM messages WHERE id = ?', [messageId]
    );
    if (messages.length === 0) {
      return fail(res, '留言不存在或已被删除', 404);
    }

    try {
      await pool.query(
        'INSERT INTO favorites (user_id, message_id) VALUES (?, ?)',
        [username, messageId]
      );
    } catch (err) {
      // UNIQUE 约束冲突，表示已收藏
      if (err.code === 'ER_DUP_ENTRY') {
        return ok(res, { message: '已收藏' });
      }
      throw err;
    }

    // ★ 花园物品：被收藏 → shell
    const favMsg = messages[0];
    if (favMsg.author_username !== username) {
      await pool.query('INSERT INTO garden_items (user_id, item_type, source_message_id) VALUES (?, ?, ?)',
        [favMsg.author_username, 'shell', messageId]
      );
    }

    return ok(res, { message: '收藏成功' }, 201);
  } catch (err) {
    console.error('收藏留言失败:', err);
    return fail(res, '服务器内部错误', 500);
  }
});

// ----------------------------
// 收藏 — 取消收藏（需登录）
// DELETE /api/favorites/:messageId
// Headers: Authorization: Bearer <token>
// ----------------------------
app.delete('/api/favorites/:messageId', authMiddleware, async (req, res) => {
  try {
    const { username } = req.user;
    const messageId = parseInt(req.params.messageId);
    if (isNaN(messageId)) {
      return fail(res, '无效的留言 ID');
    }

    await pool.query(
      'DELETE FROM favorites WHERE user_id = ? AND message_id = ?',
      [username, messageId]
    );

    return ok(res, { message: '已取消收藏' });
  } catch (err) {
    console.error('取消收藏失败:', err);
    return fail(res, '服务器内部错误', 500);
  }
});

// ----------------------------
// 收藏 — 获取收藏列表（需登录）
// GET /api/favorites
// Headers: Authorization: Bearer <token>
// ----------------------------
app.get('/api/favorites', authMiddleware, async (req, res) => {
  try {
    const { username } = req.user;

    const [favorites] = await pool.query(
      `SELECT m.*, f.created_at AS favorited_at FROM favorites f
       JOIN messages m ON f.message_id = m.id
       WHERE f.user_id = ?
       ORDER BY f.created_at DESC`,
      [username]
    );

    // 转换为 camelCase 别名，与现有格式一致
    const processed = favorites.map(item => ({
      id: item.id,
      authorUsername: item.author_username,
      authorNickname: item.author_nickname,
      content: item.content,
      type: item.type,
      isPublic: item.is_public === 1,
      isAnonymous: item.is_anonymous === 1,
      audioPath: item.audio_path,
      imagePath: item.image_path,
      videoPath: item.video_path,
      duration: item.duration,
      replyCount: item.reply_count,
      unlockAt: item.unlock_at,
      createdAt: item.created_at,
      favoritedAt: item.favorited_at,
    }));

    return ok(res, processed);
  } catch (err) {
    console.error('获取收藏列表失败:', err);
    return fail(res, '服务器内部错误', 500);
  }
});

// ============================================================
// 好友模块 & 成就系统（v5 新增）
// ============================================================

// ----------------------------
// 搜索用户（用于好友申请，需登录）
// GET /api/users?search=keyword
// Headers: Authorization: Bearer <token>
// ----------------------------
app.get('/api/users', authMiddleware, async (req, res) => {
  try {
    const { username } = req.user;
    const search = (req.query.search || '').trim();
    if (!search || search.length < 1) {
      return fail(res, '请输入搜索关键词');
    }
    const [users] = await pool.query(
      'SELECT username, nickname, created_at FROM users WHERE username LIKE ? OR nickname LIKE ? LIMIT 20',
      [`%${search}%`, `%${search}%`]
    );
    return ok(res, users.filter(u => u.username !== username));
  } catch (err) {
    console.error('搜索用户失败:', err);
    return fail(res, '服务器内部错误', 500);
  }
});

// ----------------------------
// 发送好友申请（需登录）
// POST /api/friends/request
// Headers: Authorization: Bearer <token>
// Body: { friendId }
// ----------------------------
app.post('/api/friends/request', authMiddleware, async (req, res) => {
  try {
    const { username } = req.user;
    const { friendId } = req.body;
    if (!friendId) return fail(res, '请指定好友用户名');
    if (friendId === username) return fail(res, '不能添加自己为好友');

    // 检查对方是否存在
    const [users] = await pool.query('SELECT username FROM users WHERE username = ?', [friendId]);
    if (users.length === 0) return fail(res, '用户不存在', 404);

    // 检查是否已有关系
    const [existing] = await pool.query(
      'SELECT * FROM friendships WHERE (user_id=? AND friend_id=?) OR (user_id=? AND friend_id=?)',
      [username, friendId, friendId, username]
    );
    if (existing.length > 0) {
      if (existing[0].status === 'accepted') return fail(res, '已经是好友');
      if (existing[0].user_id === username) return fail(res, '已发送过申请');
      // 对方已向我发送申请，自动接受
      await pool.query(
        'UPDATE friendships SET status = "accepted" WHERE user_id = ? AND friend_id = ?',
        [friendId, username]
      );
      return ok(res, { status: 'accepted', message: '已自动成为好友' });
    }

    await pool.query(
      'INSERT INTO friendships (user_id, friend_id, status) VALUES (?, ?, "pending")',
      [username, friendId]
    );
    return ok(res, { status: 'pending', message: '好友申请已发送' }, 201);
  } catch (err) {
    console.error('发送好友申请失败:', err);
    return fail(res, '服务器内部错误', 500);
  }
});

// ----------------------------
// 接受好友申请（需登录）
// POST /api/friends/accept
// Headers: Authorization: Bearer <token>
// Body: { friendId }
// ----------------------------
app.post('/api/friends/accept', authMiddleware, async (req, res) => {
  try {
    const { username } = req.user;
    const { friendId } = req.body;
    if (!friendId) return fail(res, '请指定好友用户名');

    const [result] = await pool.query(
      'UPDATE friendships SET status = "accepted" WHERE user_id = ? AND friend_id = ? AND status = "pending"',
      [friendId, username]
    );
    if (result.affectedRows === 0) return fail(res, '没有待处理的好友申请', 404);
    return ok(res, { message: '已接受好友申请' });
  } catch (err) {
    console.error('接受好友申请失败:', err);
    return fail(res, '服务器内部错误', 500);
  }
});

// ----------------------------
// 删除好友（需登录）
// DELETE /api/friends
// Headers: Authorization: Bearer <token>
// Body: { friendId }
// ----------------------------
app.delete('/api/friends', authMiddleware, async (req, res) => {
  try {
    const { username } = req.user;
    const { friendId } = req.body;
    if (!friendId) return fail(res, '请指定好友用户名');

    await pool.query(
      'DELETE FROM friendships WHERE (user_id=? AND friend_id=?) OR (user_id=? AND friend_id=?)',
      [username, friendId, friendId, username]
    );
    return ok(res, { message: '已删除好友' });
  } catch (err) {
    console.error('删除好友失败:', err);
    return fail(res, '服务器内部错误', 500);
  }
});

// ----------------------------
// 好友列表（含待处理申请，需登录）
// GET /api/friends
// Headers: Authorization: Bearer <token>
// ----------------------------
app.get('/api/friends', authMiddleware, async (req, res) => {
  try {
    const { username } = req.user;
    // 已接受的好友
    const [accepted] = await pool.query(
      `SELECT u.username, u.nickname, f.created_at AS friendSince
       FROM friendships f JOIN users u ON
         (CASE WHEN f.user_id = ? THEN f.friend_id ELSE f.user_id END) = u.username
       WHERE (f.user_id = ? OR f.friend_id = ?) AND f.status = 'accepted'`,
      [username, username, username]
    );
    // 收到的待处理申请
    const [pending] = await pool.query(
      `SELECT u.username, u.nickname, f.created_at AS requestedAt
       FROM friendships f JOIN users u ON f.user_id = u.username
       WHERE f.friend_id = ? AND f.status = 'pending'`,
      [username]
    );
    return ok(res, { accepted, pending });
  } catch (err) {
    console.error('获取好友列表失败:', err);
    return fail(res, '服务器内部错误', 500);
  }
});

// ----------------------------
// 获取用户成就列表（需登录）
// GET /api/achievements
// Headers: Authorization: Bearer <token>
// ----------------------------
app.get('/api/achievements', authMiddleware, async (req, res) => {
  try {
    const { username } = req.user;
    const [achievements] = await pool.query(
      'SELECT achievement_key AS achievementKey, unlocked_at AS unlockedAt FROM achievements WHERE user_id = ? ORDER BY unlocked_at DESC',
      [username]
    );
    return ok(res, achievements);
  } catch (err) {
    console.error('获取成就失败:', err);
    return fail(res, '服务器内部错误', 500);
  }
});

// ============================================================
// 瓶中花园 & 皮肤 & 积分系统（v6 新增）
// ============================================================

// ----------------------------
// 获取花园物品列表（支持查看他人花园，需登录）
// GET /api/garden?user=xxx
// Headers: Authorization: Bearer <token>
// ----------------------------
app.get('/api/garden', authMiddleware, async (req, res) => {
  try {
    const targetUser = req.query.user || req.user.username;
    const [items] = await pool.query(
      'SELECT id, item_type AS itemType, source_message_id AS sourceMessageId, created_at AS createdAt FROM garden_items WHERE user_id = ? ORDER BY created_at ASC',
      [targetUser]
    );
    // 统计
    const stats = {};
    items.forEach(item => {
      stats[item.itemType] = (stats[item.itemType] || 0) + 1;
    });
    return ok(res, { items, stats });
  } catch (err) {
    console.error('获取花园失败:', err);
    return fail(res, '服务器内部错误', 500);
  }
});

// ----------------------------
// 获取皮肤列表（含兑换状态，需登录）
// GET /api/skins
// Headers: Authorization: Bearer <token>
// ----------------------------
app.get('/api/skins', authMiddleware, async (req, res) => {
  try {
    const { username } = req.user;
    const [user] = await pool.query('SELECT bottle_skin AS currentSkin, points FROM users WHERE username = ?', [username]);
    const points = user[0]?.points || 0;
    const currentSkin = user[0]?.currentSkin || 'classic';

    const [redeemed] = await pool.query('SELECT skin_key AS skinKey FROM skin_redemptions WHERE user_id = ?', [username]);
    const redeemedKeys = new Set(redeemed.map(r => r.skinKey));

    const skins = [
      { key: 'classic', name: '经典玻璃', desc: '透明玻璃瓶，简约经典', price: 0, icon: '🏺' },
      { key: 'starry', name: '星空瓶', desc: '深蓝夜空 + 闪烁星星', price: 30, icon: '🌌' },
      { key: 'rose', name: '玫瑰瓶', desc: '粉色浪漫 + 飘落花瓣', price: 50, icon: '🌹' },
      { key: 'ghost', name: '幽灵瓶', desc: '半透明雾气环绕', price: 40, icon: '👻' },
      { key: 'golden', name: '金色瓶', desc: '金色光芒 + 光环', price: 80, icon: '✨' },
    ];

    const result = skins.map(s => ({
      ...s,
      owned: redeemedKeys.has(s.key) || s.key === 'classic',
      active: currentSkin === s.key,
    }));

    return ok(res, { skins: result, points, currentSkin });
  } catch (err) {
    console.error('获取皮肤列表失败:', err);
    return fail(res, '服务器内部错误', 500);
  }
});

// ----------------------------
// 兑换皮肤（需登录）
// POST /api/skins/:skinKey
// Headers: Authorization: Bearer <token>
// ----------------------------
app.post('/api/skins/:skinKey', authMiddleware, async (req, res) => {
  try {
    const { username } = req.user;
    const { skinKey } = req.params;

    const priceMap = { classic: 0, starry: 30, rose: 50, ghost: 40, golden: 80 };
    const price = priceMap[skinKey];
    if (price === undefined) return fail(res, '无效的皮肤', 400);
    if (skinKey === 'classic') return fail(res, '经典皮肤无需兑换');

    const [user] = await pool.query('SELECT points FROM users WHERE username = ?', [username]);
    if (user[0].points < price) return fail(res, `积分不足，需要 ${price} 积分，当前 ${user[0].points} 积分`);

    // 检查是否已兑换
    const [existing] = await pool.query('SELECT id FROM skin_redemptions WHERE user_id = ? AND skin_key = ?', [username, skinKey]);
    if (existing.length > 0) return fail(res, '已拥有该皮肤');

    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      await conn.query('UPDATE users SET points = points - ? WHERE username = ?', [price, username]);
      await conn.query('INSERT INTO skin_redemptions (user_id, skin_key) VALUES (?, ?)', [username, skinKey]);
      await conn.commit();
      return ok(res, { message: `成功兑换皮肤`, remainingPoints: user[0].points - price });
    } catch (txErr) {
      await conn.rollback();
      throw txErr;
    } finally {
      conn.release();
    }
  } catch (err) {
    console.error('兑换皮肤失败:', err);
    return fail(res, '服务器内部错误', 500);
  }
});

// ----------------------------
// 切换当前使用的皮肤（需登录）
// POST /api/settings/skin
// Headers: Authorization: Bearer <token>
// Body: { skinKey }
// ----------------------------
app.post('/api/settings/skin', authMiddleware, async (req, res) => {
  try {
    const { username } = req.user;
    const { skinKey } = req.body;
    if (!skinKey) return fail(res, '请指定皮肤');

    // 检查是否拥有该皮肤
    if (skinKey !== 'classic') {
      const [redeemed] = await pool.query('SELECT id FROM skin_redemptions WHERE user_id = ? AND skin_key = ?', [username, skinKey]);
      if (redeemed.length === 0) return fail(res, '尚未拥有该皮肤');
    }

    await pool.query('UPDATE users SET bottle_skin = ? WHERE username = ?', [skinKey, username]);
    return ok(res, { bottleSkin: skinKey });
  } catch (err) {
    console.error('切换皮肤失败:', err);
    return fail(res, '服务器内部错误', 500);
  }
});

// ----------------------------
// 获取用户完整信息（含皮肤、积分、花园统计，需登录）
// GET /api/user/profile
// Headers: Authorization: Bearer <token>
// ----------------------------
app.get('/api/user/profile', authMiddleware, async (req, res) => {
  try {
    const { username } = req.user;
    const [user] = await pool.query('SELECT username, nickname, bottle_skin AS bottleSkin, points, created_at AS createdAt FROM users WHERE username = ?', [username]);
    if (user.length === 0) return fail(res, '用户不存在', 404);

    const [gardenCount] = await pool.query('SELECT COUNT(*) AS cnt FROM garden_items WHERE user_id = ?', [username]);
    const [bottleCount] = await pool.query('SELECT COUNT(*) AS cnt FROM messages WHERE author_username = ?', [username]);
    const [achievementCount] = await pool.query('SELECT COUNT(*) AS cnt FROM achievements WHERE user_id = ?', [username]);

    return ok(res, {
      ...user[0],
      gardenItemCount: gardenCount[0].cnt,
      bottleCount: bottleCount[0].cnt,
      achievementCount: achievementCount[0].cnt,
    });
  } catch (err) {
    console.error('获取用户信息失败:', err);
    return fail(res, '服务器内部错误', 500);
  }
});

// ============================================================
// ★ 反向漂流：归还瓶子给主人
// POST /api/messages/:id/return（需登录）
// ============================================================
app.post('/api/messages/:id/return', authMiddleware, async (req, res) => {
  try {
    const { id } = req.params;
    const { username, nickname } = req.user;

    const [messages] = await pool.query('SELECT * FROM messages WHERE id = ?', [id]);
    if (messages.length === 0) return fail(res, '瓶子不存在', 404);
    const msg = messages[0];

    if (msg.status !== 'drifting') return fail(res, '该瓶子已被处理', 400);
    if (!msg.recyclable) return fail(res, '该瓶子不支持回收', 400);

    await pool.query('UPDATE messages SET status = ? WHERE id = ?', ['returned', id]);

    // 记录旅程日志
    await pool.query(
      'INSERT INTO journey_log (message_id, user_action, nickname, action_type) VALUES (?, ?, ?, ?)',
      [id, username, nickname, 'returned']
    );

    return ok(res, { id, status: 'returned' });
  } catch (err) {
    console.error('归还瓶子失败:', err);
    return fail(res, '服务器内部错误', 500);
  }
});

// ============================================================
// ★ 反向漂流：永久收藏瓶子
// POST /api/messages/:id/collect（需登录）
// ============================================================
app.post('/api/messages/:id/collect', authMiddleware, async (req, res) => {
  try {
    const { id } = req.params;
    const { username, nickname } = req.user;

    const [messages] = await pool.query('SELECT * FROM messages WHERE id = ?', [id]);
    if (messages.length === 0) return fail(res, '瓶子不存在', 404);
    const msg = messages[0];

    if (msg.status !== 'drifting') return fail(res, '该瓶子已被处理', 400);
    if (!msg.recyclable) return fail(res, '该瓶子不支持收藏', 400);

    await pool.query('UPDATE messages SET status = ? WHERE id = ?', ['collected', id]);

    // 自动加入收藏
    try {
      await pool.query(
        'INSERT IGNORE INTO favorites (user_id, message_id) VALUES (?, ?)',
        [username, id]
      );
    } catch (_) {}

    // 记录旅程日志
    await pool.query(
      'INSERT INTO journey_log (message_id, user_action, nickname, action_type) VALUES (?, ?, ?, ?)',
      [id, username, nickname, 'collected']
    );

    // 通知主人
    await pool.query(
      'INSERT INTO journey_log (message_id, user_action, nickname, action_type) VALUES (?, ?, ?, ?)',
      [id, msg.author_username, nickname, 'collected']
    );

    return ok(res, { id, status: 'collected' });
  } catch (err) {
    console.error('收藏瓶子失败:', err);
    return fail(res, '服务器内部错误', 500);
  }
});

// ============================================================
// ★ 年度回顾：用户年度数据聚合
// GET /api/user/yearly-review?year=2026（需登录）
// ============================================================
app.get('/api/user/yearly-review', authMiddleware, async (req, res) => {
  try {
    const { username, nickname } = req.user;
    const year = parseInt(req.query.year) || new Date().getFullYear();
    const startDate = `${year}-01-01 00:00:00`;
    const endDate = `${year}-12-31 23:59:59`;

    // 1. 投递瓶子数量
    const [bottleCount] = await pool.query(
      'SELECT COUNT(*) AS cnt FROM messages WHERE author_username = ? AND created_at BETWEEN ? AND ?',
      [username, startDate, endDate]
    );

    // 2. 被拾取总次数
    const [pickupCount] = await pool.query(
      `SELECT COUNT(*) AS cnt FROM journey_log
       WHERE message_id IN (SELECT id FROM messages WHERE author_username = ? AND created_at BETWEEN ? AND ?)
       AND action_type = 'picked'`,
      [username, startDate, endDate]
    );

    // 3. 最常投递时段（按小时统计）
    const [hourlyStats] = await pool.query(
      `SELECT HOUR(created_at) AS hour, COUNT(*) AS cnt
       FROM messages WHERE author_username = ? AND created_at BETWEEN ? AND ?
       GROUP BY HOUR(created_at) ORDER BY cnt DESC LIMIT 1`,
      [username, startDate, endDate]
    );
    const peakHour = hourlyStats.length > 0 ? hourlyStats[0].hour : null;
    const peakHourLabel = peakHour !== null
      ? `${String(peakHour).padStart(2, '0')}:00-${String(peakHour + 1).padStart(2, '0')}:00`
      : '暂无数据';

    // 4. 收到的最暖心回复（随机一条）
    const [warmReply] = await pool.query(
      `SELECT r.content, r.author_nickname AS replyAuthor, r.created_at AS replyTime,
              m.content AS bottleContent
       FROM replies r
       JOIN messages m ON r.message_id = m.id
       WHERE m.author_username = ? AND r.created_at BETWEEN ? AND ?
       ORDER BY RAND() LIMIT 1`,
      [username, startDate, endDate]
    );

    // 5. 成就解锁数量
    const [achievementCount] = await pool.query(
      `SELECT COUNT(*) AS cnt FROM achievements
       WHERE user_id = ? AND unlocked_at BETWEEN ? AND ?`,
      [username, startDate, endDate]
    );

    // 6. 拾取瓶子数量
    const [pickedCount] = await pool.query(
      `SELECT COUNT(*) AS cnt FROM journey_log
       WHERE user_action = ? AND action_type = 'picked' AND created_at BETWEEN ? AND ?`,
      [username, startDate, endDate]
    );

    // 7. 收到回复总数
    const [replyCount] = await pool.query(
      `SELECT COUNT(*) AS cnt FROM replies r
       JOIN messages m ON r.message_id = m.id
       WHERE m.author_username = ? AND r.created_at BETWEEN ? AND ?`,
      [username, startDate, endDate]
    );

    // 8. 最常使用的瓶子类型
    const [typeStats] = await pool.query(
      `SELECT type, COUNT(*) AS cnt FROM messages
       WHERE author_username = ? AND created_at BETWEEN ? AND ?
       GROUP BY type ORDER BY cnt DESC LIMIT 1`,
      [username, startDate, endDate]
    );
    const topType = typeStats.length > 0 ? typeStats[0].type : '暂无数据';

    // 9. 花园物品数量
    const [gardenCount] = await pool.query(
      'SELECT COUNT(*) AS cnt FROM garden_items WHERE user_id = ? AND created_at BETWEEN ? AND ?',
      [username, startDate, endDate]
    );

    return ok(res, {
      year,
      nickname,
      bottleCount: bottleCount[0].cnt,
      pickedCount: pickedCount[0].cnt,
      pickupCount: pickupCount[0].cnt,
      replyCount: replyCount[0].cnt,
      peakHour,
      peakHourLabel,
      warmReply: warmReply.length > 0 ? {
        content: warmReply[0].content,
        replyAuthor: warmReply[0].replyAuthor,
        replyTime: warmReply[0].replyTime,
      } : null,
      achievementCount: achievementCount[0].cnt,
      topType,
      gardenCount: gardenCount[0].cnt,
    });
  } catch (err) {
    console.error('获取年度回顾失败:', err);
    return fail(res, '服务器内部错误', 500);
  }
});

// ============================================================
// ★ 不完美博物馆：获取所有 is_imperfect=1 的瓶子
// GET /api/museum（无需登录）
// ============================================================
app.get('/api/museum', async (req, res) => {
  try {
    const [messages] = await pool.query(
      `SELECT id, author_nickname AS authorNickname, content, type, emotion, ai_echo AS aiEcho,
              audio_path AS audioPath, image_path AS imagePath, video_path AS videoPath,
              duration, reply_count AS replyCount, created_at AS createdAt, city
       FROM messages
       WHERE is_imperfect = 1
         AND (unlock_at IS NULL OR unlock_at <= NOW())
       ORDER BY RAND()
       LIMIT 50`
    );

    // 匿名处理
    const result = messages.map(msg => ({
      ...msg,
      authorNickname: '某人',
    }));

    return ok(res, result);
  } catch (err) {
    console.error('获取博物馆失败:', err);
    return fail(res, '服务器内部错误', 500);
  }
});

// ============================================================
// 全局错误处理
// ============================================================

// 处理 Multer 文件过大错误
app.use((err, req, res, next) => {
  if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
    return fail(res, '文件大小超过限制（最大 20MB）', 413);
  }
  next(err);
});

// 通用错误处理
app.use((err, req, res, next) => {
  console.error('未捕获的错误:', err);
  return fail(res, '服务器内部错误', 500);
});

// ============================================================
// ★ DeepSeek 情绪分析（异步，不阻塞投递）
// ============================================================
const DEEPSEEK_API_KEY = process.env.DEEPSEEK_API_KEY || '';
const DEEPSEEK_API_URL = 'https://api.deepseek.com/chat/completions';

async function analyzeEmotion(messageId, text) {
  if (!DEEPSEEK_API_KEY || !text) return;
  try {
    const response = await axios.post(DEEPSEEK_API_URL, {
      model: 'deepseek-chat',
      messages: [
        {
          role: 'system',
          content: '你是一个温暖的情绪分析师。请分析文本情绪，用英文单词回答：joy/sadness/anxiety/anger/calm；然后生成一句温暖的中文共情回应（不超过20字）。用 JSON 格式回复：{"emotion":"joy","echo":"你的共情回应"}'
        },
        { role: 'user', content: text }
      ],
      max_tokens: 100,
      temperature: 0.7,
    }, {
      headers: {
        'Authorization': 'Bearer ' + DEEPSEEK_API_KEY,
        'Content-Type': 'application/json',
      },
      timeout: 10000,
    });

    const reply = response.data.choices?.[0]?.message?.content || '';
    // 解析 JSON 回复
    let emotion = null, echo = null;
    try {
      const parsed = JSON.parse(reply);
      emotion = parsed.emotion || null;
      echo = parsed.echo || null;
    } catch (_) {
      // 如果解析失败，尝试从文本中提取
      const emotionMatch = reply.match(/(joy|sadness|anxiety|anger|calm)/);
      emotion = emotionMatch ? emotionMatch[0] : null;
      echo = reply.replace(/\{.*\}/s, '').trim().slice(0, 50) || null;
    }

    if (emotion || echo) {
      await pool.query(
        'UPDATE messages SET emotion = ?, ai_echo = ? WHERE id = ?',
        [emotion, echo, messageId]
      );
    }
  } catch (err) {
    console.error('[DeepSeek] 情绪分析失败:', err.message);
  }
}

// ============================================================
// ★ AI 诗歌生成
// POST /api/ai/poem（需登录）
// ============================================================
app.post('/api/ai/poem', authMiddleware, async (req, res) => {
  try {
    const { keywords } = req.body;
    if (!keywords || !keywords.trim()) return fail(res, '请输入关键词', 400);
    if (!DEEPSEEK_API_KEY) return fail(res, 'AI 服务未配置', 503);

    const response = await axios.post(DEEPSEEK_API_URL, {
      model: 'deepseek-chat',
      messages: [
        {
          role: 'system',
          content: '你是一位现代诗人。请根据用户提供的关键词，创作一首3-5行的现代诗。要求：语言优美、意境深远、每行用换行分隔。只输出诗歌内容，不要加任何说明。'
        },
        { role: 'user', content: `关键词：${keywords.trim()}` }
      ],
      max_tokens: 200,
      temperature: 0.9,
    }, {
      headers: {
        'Authorization': 'Bearer ' + DEEPSEEK_API_KEY,
        'Content-Type': 'application/json',
      },
      timeout: 15000,
    });

    const poem = response.data.choices?.[0]?.message?.content || '';
    return ok(res, { poem: poem.trim(), keywords: keywords.trim() });
  } catch (err) {
    console.error('[DeepSeek] 诗歌生成失败:', err.message);
    return fail(res, '诗歌生成失败，请稍后重试', 500);
  }
});

// ============================================================
// ★ 无名灯塔 — 在线人数查询（可选隐藏接口）
// GET /api/online
// ============================================================
app.get('/api/online', (req, res) => {
  return ok(res, { online: onlineUsers.size });
});

// ============================================================
// ★ 无名灯塔 — "我要一束光"（需登录，每日一次）
// POST /api/lighthouse
// Headers: Authorization: Bearer <token>
// ============================================================
app.post('/api/lighthouse', authMiddleware, async (req, res) => {
  try {
    const { username } = req.user;
    const today = new Date().toISOString().slice(0, 10);

    // 检查今日是否已使用
    const [used] = await pool.query(
      'SELECT id FROM daily_pickups WHERE username = ? AND pickup_date = ? AND count = 0',
      [username, today]
    );
    if (used.length > 0) {
      return fail(res, '今天已经索要过一束光了，明天再来吧', 429);
    }

    // 随机选取一条温暖留言（ai_echo 不为空）
    const [warmMessages] = await pool.query(
      `SELECT id, content, ai_echo AS aiEcho, author_nickname AS authorNickname
       FROM messages
       WHERE ai_echo IS NOT NULL AND ai_echo != ''
       ORDER BY RAND() LIMIT 1`
    );

    const warmMessage = warmMessages.length > 0 ? warmMessages[0] : null;
    const echoText = warmMessage
      ? warmMessage.aiEcho
      : '世界或许不完美，但你从不孤单。';

    // 记录使用
    await pool.query(
      'INSERT INTO daily_pickups (username, pickup_date, count) VALUES (?, ?, 0)',
      [username, today]
    );

    // ★ 广播灯塔特殊光束给所有在线用户
    broadcastLighthouseBeam({
      action: 'specialBeam',
      text: echoText,
      username,
    });

    return ok(res, {
      text: echoText,
      source: warmMessage ? warmMessage.authorNickname : '灯塔',
    });
  } catch (err) {
    console.error('灯塔光束请求失败:', err);
    return fail(res, '服务器内部错误', 500);
  }
});

// ============================================================
// ★ 无名灯塔 — 定时广播温暖留言片段（供前端调用，无需登录）
// GET /api/lighthouse/beams
// 返回随机温暖留言片段，用于灯塔周期性光束
// ============================================================
app.get('/api/lighthouse/beams', async (req, res) => {
  try {
    const [messages] = await pool.query(
      `SELECT id, content, ai_echo AS aiEcho
       FROM messages
       WHERE is_public = 1
         AND (content IS NOT NULL AND content != '')
         AND (unlock_at IS NULL OR unlock_at <= NOW())
       ORDER BY RAND() LIMIT 3`
    );

    const texts = messages.map(m => {
      const txt = (m.content || '').slice(0, 40);
      return txt.length < (m.content || '').length ? txt + '...' : txt;
    });

    return ok(res, { texts });
  } catch (err) {
    console.error('获取灯塔光束留言失败:', err);
    return fail(res, '服务器内部错误', 500);
  }
});

// ============================================================
// 启动服务
// ============================================================
server.listen(PORT, () => {
  console.log(`漂流瓶后端服务已启动：http://localhost:${PORT}`);
  console.log('API 接口列表：');
  console.log('  POST   /api/register          — 用户注册');
  console.log('  POST   /api/login             — 用户登录');
  console.log('  POST   /api/messages          — 创建留言（需登录，支持文件上传）');
  console.log('  GET    /api/messages/random   — 随机获取公开留言（含每日捞瓶限制）');
  console.log('  GET    /api/messages/:id      — 留言详情（含旅程记录）');
  console.log('  GET    /api/messages/:id/replies — 留言回复列表');
  console.log('  POST   /api/messages/:id/replies — 添加回复（需登录，含旅程记录）');
  console.log('  GET    /api/messages/my       — 我的留言列表（需登录）');
  console.log('  DELETE /api/messages/:id      — 删除留言（需登录，仅作者）');
  console.log('  GET    /api/messages/story/:storyId — 获取故事所有段落（v4 新增）');
  console.log('  POST   /api/messages/:id/continue — 续写故事（需登录，v4 新增）');
  console.log('  POST   /api/messages/:id/complete-story — 完成故事（需登录，v4 新增）');
  console.log('  GET    /api/messages/:id/journey — 漂流旅程日志（v2 新增）');
  console.log('  GET    /api/user/daily-pickups    — 每日捞瓶次数（需登录，v2 新增）');
  console.log('  GET    /api/user/unread-count    — 未读回复数（需登录，v3 新增）');
  console.log('  POST   /api/user/mark-read      — 标记已读（需登录，v3 新增）');
  console.log('  GET    /api/favorites/:messageId/status — 检查收藏状态（需登录，v3 新增）');
  console.log('  POST   /api/favorites/:messageId — 收藏留言（需登录，v3 新增）');
  console.log('  DELETE /api/favorites/:messageId — 取消收藏（需登录，v3 新增）');
  console.log('  GET    /api/favorites            — 收藏列表（需登录，v3 新增）');
  console.log('  GET    /api/users?search=          — 搜索用户（需登录，v5 新增）');
  console.log('  POST   /api/friends/request       — 发送好友申请（需登录，v5 新增）');
  console.log('  POST   /api/friends/accept        — 接受好友申请（需登录，v5 新增）');
  console.log('  DELETE /api/friends               — 删除好友（需登录，v5 新增）');
  console.log('  GET    /api/friends               — 好友列表（需登录，v5 新增）');
  console.log('  GET    /api/achievements          — 用户成就列表（需登录，v5 新增）');
  console.log('  GET    /api/garden                  — 花园物品列表（需登录，v6 新增）');
  console.log('  GET    /api/skins                  — 皮肤列表（需登录，v6 新增）');
  console.log('  POST   /api/skins/:skinKey         — 兑换皮肤（需登录，v6 新增）');
  console.log('  POST   /api/settings/skin          — 切换皮肤（需登录，v6 新增）');
  console.log('  GET    /api/user/profile           — 用户完整信息（需登录，v6 新增）');
  console.log('  GET    /api/user/yearly-review     — 年度回顾（需登录，v7 新增）');
  console.log('  GET    /api/museum               — 不完美博物馆（v8 新增）');
  console.log('  POST   /api/ai/poem              — AI 诗歌生成（v10 新增）');
  console.log('  POST   /api/messages/:id/return  — 归还瓶子（v10 新增）');
  console.log('  POST   /api/messages/:id/collect — 收藏瓶子（v10 新增）');
  console.log('  GET    /api/messages/recycled    — 回收站（v10 新增）');
  console.log('  GET    /api/online              — 在线人数（v11 新增）');
  console.log('  POST   /api/lighthouse          — 我要一束光（v11 新增）');
  console.log('  GET    /api/lighthouse/beams    — 灯塔光束留言（v11 新增）');
  console.log('  WebSocket 在线人数广播已就绪');
});
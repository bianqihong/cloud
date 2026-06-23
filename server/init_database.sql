-- ============================================================
-- 漂流瓶留言空间 — 完整数据库初始化脚本
-- 数据库名：cloud_bottle
-- 字符集：utf8mb4
-- 用法：sudo mysql < init_database.sql
-- 说明：包含所有阶段（v0~v10）的完整建表语句，已合并所有 ALTER
-- ============================================================

CREATE DATABASE IF NOT EXISTS cloud_bottle
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE cloud_bottle;

-- ============================================================
-- 1. 用户表（users）
-- 阶段：v0 基础 + v3 灯塔通知 + v6 积分/皮肤
-- ============================================================
CREATE TABLE IF NOT EXISTS users (
  id             INT AUTO_INCREMENT PRIMARY KEY,
  username       VARCHAR(50)  NOT NULL UNIQUE COMMENT '用户名，唯一',
  password_hash  VARCHAR(255) NOT NULL          COMMENT 'bcrypt 加密后的密码',
  nickname       VARCHAR(50)  NOT NULL          COMMENT '昵称',
  bottle_skin    VARCHAR(50)  DEFAULT 'classic' COMMENT '当前使用的瓶子皮肤：classic/starry/rose/ghost/golden',
  points         INT          DEFAULT 0         COMMENT '积分',
  unread_replies INT          DEFAULT 0         COMMENT '未读回复数（灯塔通知）',
  created_at     TIMESTAMP    DEFAULT CURRENT_TIMESTAMP COMMENT '注册时间',
  INDEX idx_username (username)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='用户表';

-- ============================================================
-- 2. 留言表（messages）
-- 阶段：v0 基础 + v2 匿名瓶 + v3 时间胶囊 + v4 故事瓶/地理位置
--      + v5 好友可见 + v8 情绪回响/博物馆 + v9 声音地图
--      + v10 AI诗歌/反向漂流
-- ============================================================
CREATE TABLE IF NOT EXISTS messages (
  id                  INT AUTO_INCREMENT PRIMARY KEY,
  author_username     VARCHAR(50)  NOT NULL          COMMENT '作者用户名',
  author_nickname     VARCHAR(50)  NOT NULL          COMMENT '作者昵称',
  content             TEXT                           COMMENT '文字内容（可选）',
  type                VARCHAR(20)  DEFAULT '语音留言'  COMMENT '留言类型：语音留言/语音提问/语音心情/故事接力',
  is_public           TINYINT(1)   DEFAULT 1         COMMENT '是否公开：1=公开，0=私密',
  is_anonymous        TINYINT(1)   DEFAULT 0         COMMENT '是否匿名：1=匿名，0=实名',
  audio_path          VARCHAR(500)                   COMMENT '音频文件路径',
  image_path          VARCHAR(500)                   COMMENT '图片文件路径',
  video_path          VARCHAR(500)                   COMMENT '视频文件路径',
  duration            FLOAT        DEFAULT 0         COMMENT '音频时长（秒）',
  unlock_at           DATETIME     NULL              COMMENT '时间胶囊解锁时间，NULL=立即可见',
  story_id            INT          NULL              COMMENT '故事瓶：关联的故事ID（首个留言的ID）',
  segment_index       INT          DEFAULT 0         COMMENT '故事瓶：段落序号，从1开始',
  is_story_completed  TINYINT(1)   DEFAULT 0         COMMENT '故事瓶：是否已完成（≥10段）',
  city                VARCHAR(100) NULL              COMMENT '真实地理位置（城市名）',
  visible_to_friends  TINYINT(1)   DEFAULT 0         COMMENT '仅好友可见：1=是，0=否',
  is_imperfect        TINYINT(1)   DEFAULT 0         COMMENT '放入不完美博物馆：1=是，0=否',
  waveform_data       JSON         NULL              COMMENT '声音地图波形数据（JSON数组）',
  is_poem             TINYINT(1)   DEFAULT 0         COMMENT 'AI诗歌瓶：1=是，0=否',
  poem_keywords       VARCHAR(200) NULL              COMMENT '诗歌关键词',
  poem_parent_id      INT          NULL              COMMENT '诗歌续写父ID',
  recyclable          TINYINT(1)   DEFAULT 0         COMMENT '允许回收：1=是，0=否',
  status              VARCHAR(20)  DEFAULT 'drifting' COMMENT '瓶子状态：drifting/returned/collected',
  emotion             VARCHAR(20)  NULL              COMMENT '情绪分析：joy/sadness/anxiety/anger/calm',
  ai_echo             VARCHAR(200) NULL              COMMENT 'AI共情回应（≤20字）',
  reply_count         INT          DEFAULT 0         COMMENT '回复数量（冗余，加速查询）',
  created_at          TIMESTAMP    DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  updated_at          TIMESTAMP    DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
  INDEX idx_author (author_username),
  INDEX idx_type (type),
  INDEX idx_public (is_public),
  INDEX idx_unlock_at (unlock_at),
  INDEX idx_story (story_id),
  INDEX idx_city (city),
  INDEX idx_is_imperfect (is_imperfect),
  INDEX idx_status (status),
  INDEX idx_emotion (emotion),
  INDEX idx_poem_parent (poem_parent_id),
  INDEX idx_created (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='留言表';

-- ============================================================
-- 3. 回复表（replies）
-- 阶段：v0 基础
-- ============================================================
CREATE TABLE IF NOT EXISTS replies (
  id               INT AUTO_INCREMENT PRIMARY KEY,
  message_id       INT          NOT NULL          COMMENT '关联的留言 ID',
  author_username  VARCHAR(50)  NOT NULL          COMMENT '回复者用户名',
  author_nickname  VARCHAR(50)  NOT NULL          COMMENT '回复者昵称',
  content          TEXT         NOT NULL          COMMENT '回复内容',
  created_at       TIMESTAMP    DEFAULT CURRENT_TIMESTAMP COMMENT '回复时间',
  FOREIGN KEY (message_id) REFERENCES messages(id) ON DELETE CASCADE,
  INDEX idx_message (message_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='回复表';

-- ============================================================
-- 4. 漂流旅程日志表（journey_log）
-- 阶段：v2 漂流旅程日志
-- ============================================================
CREATE TABLE IF NOT EXISTS journey_log (
  id          INT AUTO_INCREMENT PRIMARY KEY,
  message_id  INT          NOT NULL          COMMENT '关联的留言 ID',
  user_action VARCHAR(50)  NOT NULL          COMMENT '操作用户',
  nickname    VARCHAR(50)  NOT NULL          COMMENT '操作者昵称',
  action_type VARCHAR(20)  NOT NULL          COMMENT '动作类型：created/picked/returned/collected/replied/continued',
  created_at  TIMESTAMP    DEFAULT CURRENT_TIMESTAMP COMMENT '发生时间',
  FOREIGN KEY (message_id) REFERENCES messages(id) ON DELETE CASCADE,
  INDEX idx_message (message_id),
  INDEX idx_user (user_action),
  INDEX idx_action_type (action_type)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='漂流旅程日志';

-- ============================================================
-- 5. 每日捞瓶/操作次数表（daily_pickups）
-- 阶段：v2 每日捞瓶限制 + v10 灯塔光束复用
-- ============================================================
CREATE TABLE IF NOT EXISTS daily_pickups (
  id          INT AUTO_INCREMENT PRIMARY KEY,
  username    VARCHAR(50) NOT NULL          COMMENT '用户名',
  pickup_date DATE        NOT NULL          COMMENT '日期',
  count       INT         DEFAULT 0         COMMENT '当日操作次数',
  UNIQUE KEY uk_user_date (username, pickup_date),
  INDEX idx_username (username)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='每日捞瓶/操作次数表';

-- ============================================================
-- 6. 收藏表（favorites）
-- 阶段：v3 收藏与我的海滩
-- ============================================================
CREATE TABLE IF NOT EXISTS favorites (
  id          INT AUTO_INCREMENT PRIMARY KEY,
  user_id     VARCHAR(50) NOT NULL          COMMENT '收藏者用户名',
  message_id  INT         NOT NULL          COMMENT '被收藏的留言 ID',
  created_at  TIMESTAMP   DEFAULT CURRENT_TIMESTAMP COMMENT '收藏时间',
  UNIQUE KEY uk_user_message (user_id, message_id),
  FOREIGN KEY (user_id)    REFERENCES users(username)    ON DELETE CASCADE,
  FOREIGN KEY (message_id) REFERENCES messages(id)       ON DELETE CASCADE,
  INDEX idx_user (user_id),
  INDEX idx_message (message_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='用户收藏表';

-- ============================================================
-- 7. 好友关系表（friendships）
-- 阶段：v5 好友模块
-- ============================================================
CREATE TABLE IF NOT EXISTS friendships (
  id          INT AUTO_INCREMENT PRIMARY KEY,
  user_id     VARCHAR(50) NOT NULL          COMMENT '发起者用户名',
  friend_id   VARCHAR(50) NOT NULL          COMMENT '目标用户名',
  status      VARCHAR(20) DEFAULT 'pending' COMMENT '状态：pending=待接受, accepted=已接受',
  created_at  TIMESTAMP   DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  updated_at  TIMESTAMP   DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
  UNIQUE KEY uk_friendship (user_id, friend_id),
  FOREIGN KEY (user_id)   REFERENCES users(username) ON DELETE CASCADE,
  FOREIGN KEY (friend_id) REFERENCES users(username) ON DELETE CASCADE,
  INDEX idx_user (user_id),
  INDEX idx_friend (friend_id),
  INDEX idx_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='好友关系表';

-- ============================================================
-- 8. 成就表（achievements）
-- 阶段：v5 成就系统
-- ============================================================
CREATE TABLE IF NOT EXISTS achievements (
  id              INT AUTO_INCREMENT PRIMARY KEY,
  user_id         VARCHAR(50) NOT NULL          COMMENT '用户名',
  achievement_key VARCHAR(50) NOT NULL          COMMENT '成就标识：first_bottle/collector_50/echo_10/night_owl/ocean_crosser/storyteller',
  created_at      TIMESTAMP   DEFAULT CURRENT_TIMESTAMP COMMENT '解锁时间',
  UNIQUE KEY uk_user_achievement (user_id, achievement_key),
  FOREIGN KEY (user_id) REFERENCES users(username) ON DELETE CASCADE,
  INDEX idx_user (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='成就表';

-- ============================================================
-- 9. 瓶中花园物品表（garden_items）
-- 阶段：v6 瓶中花园
-- ============================================================
CREATE TABLE IF NOT EXISTS garden_items (
  id                 INT AUTO_INCREMENT PRIMARY KEY,
  user_id            VARCHAR(50) NOT NULL        COMMENT '用户名',
  item_type          VARCHAR(50) NOT NULL        COMMENT '物品类型：coral/pearl/starfish/shell/seaweed/anemone',
  source_message_id  INT         NULL            COMMENT '来源留言 ID',
  created_at         TIMESTAMP   DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  FOREIGN KEY (user_id)            REFERENCES users(username) ON DELETE CASCADE,
  FOREIGN KEY (source_message_id)  REFERENCES messages(id)  ON DELETE SET NULL,
  INDEX idx_user (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='瓶中花园物品表';

-- ============================================================
-- 10. 瓶子皮肤兑换记录表（skin_redemptions）
-- 阶段：v6 定制化瓶子皮肤
-- ============================================================
CREATE TABLE IF NOT EXISTS skin_redemptions (
  id          INT AUTO_INCREMENT PRIMARY KEY,
  user_id     VARCHAR(50) NOT NULL          COMMENT '用户名',
  skin_key    VARCHAR(50) NOT NULL          COMMENT '皮肤标识：classic/starry/rose/ghost/golden',
  created_at  TIMESTAMP   DEFAULT CURRENT_TIMESTAMP COMMENT '兑换时间',
  UNIQUE KEY uk_user_skin (user_id, skin_key),
  FOREIGN KEY (user_id) REFERENCES users(username) ON DELETE CASCADE,
  INDEX idx_user (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='皮肤兑换记录表';

-- ============================================================
-- ★ 初始化完成
-- 共 10 张表，覆盖所有阶段（v0 基础 → v10 AI诗歌/反向漂流）
-- ============================================================
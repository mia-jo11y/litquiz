-- Quiz và câu hỏi (giữ lại sau khi phòng hết hạn)
CREATE TABLE IF NOT EXISTS quiz (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS question (
  id TEXT PRIMARY KEY,
  quiz_id TEXT NOT NULL,
  position INTEGER NOT NULL,
  content TEXT NOT NULL,
  -- JSON array gồm đúng 4 chuỗi
  options TEXT NOT NULL,
  -- 0..3
  correct_index INTEGER NOT NULL,
  time_limit_sec INTEGER NOT NULL,
  FOREIGN KEY (quiz_id) REFERENCES quiz (id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS question_quiz_idx ON question (quiz_id);

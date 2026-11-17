import type { Migration } from './types.js'
import { seedAreas } from '../../modules/curriculum/default-areas.js'

export const curriculum: Migration = {
  version: 2,
  name: 'curriculum',
  up(db) {
    db.exec(`
   CREATE TABLE curriculum_items (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK(kind IN ('area','subject','course','module','lesson','topic')),
    parent_id TEXT,
    title TEXT NOT NULL CHECK(length(trim(title)) BETWEEN 1 AND 160),
    description TEXT NOT NULL DEFAULT '',
    position INTEGER NOT NULL CHECK(position>=0),
    priority TEXT NOT NULL DEFAULT 'normal' CHECK(priority IN ('low','normal','high','urgent')),
    difficulty TEXT NOT NULL DEFAULT 'beginner' CHECK(difficulty IN ('beginner','intermediate','advanced')),
    estimated_minutes INTEGER NOT NULL DEFAULT 0 CHECK(estimated_minutes BETWEEN 0 AND 600000),
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
    UNIQUE(id,user_id),
    CHECK((kind='area' AND parent_id IS NULL) OR (kind<>'area' AND parent_id IS NOT NULL)),
    FOREIGN KEY(parent_id,user_id) REFERENCES curriculum_items(id,user_id) ON DELETE CASCADE
   );
   CREATE INDEX idx_curriculum_parent ON curriculum_items(user_id,parent_id,position,id);
   CREATE INDEX idx_curriculum_kind ON curriculum_items(user_id,kind);
   CREATE INDEX idx_curriculum_priority ON curriculum_items(user_id,priority);
   CREATE TABLE curriculum_lessons (
    item_id TEXT PRIMARY KEY, user_id TEXT NOT NULL,
    content_json TEXT NOT NULL, plain_text TEXT NOT NULL DEFAULT '',
    FOREIGN KEY(item_id,user_id) REFERENCES curriculum_items(id,user_id) ON DELETE CASCADE
   );
   CREATE TABLE curriculum_topics (
    item_id TEXT PRIMARY KEY, user_id TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'diagnose' CHECK(status IN ('diagnose','studying','mastered','review','paused')),
    topic_type TEXT NOT NULL DEFAULT 'topic' CHECK(topic_type IN ('topic','activity')),
    FOREIGN KEY(item_id,user_id) REFERENCES curriculum_items(id,user_id) ON DELETE CASCADE
   );
   CREATE INDEX idx_curriculum_status ON curriculum_topics(user_id,status);
   CREATE TABLE curriculum_tags (
    id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL COLLATE NOCASE CHECK(length(trim(name)) BETWEEN 1 AND 40),
    UNIQUE(user_id,name), UNIQUE(id,user_id)
   );
   CREATE TABLE curriculum_item_tags (
    item_id TEXT NOT NULL, user_id TEXT NOT NULL, tag_id TEXT NOT NULL,
    PRIMARY KEY(item_id,tag_id),
    FOREIGN KEY(item_id,user_id) REFERENCES curriculum_items(id,user_id) ON DELETE CASCADE,
    FOREIGN KEY(tag_id,user_id) REFERENCES curriculum_tags(id,user_id) ON DELETE CASCADE
   );
   CREATE INDEX idx_curriculum_tag_items ON curriculum_item_tags(user_id,tag_id);
   CREATE TABLE curriculum_lesson_notes (
    lesson_id TEXT NOT NULL, user_id TEXT NOT NULL,
    page_id TEXT NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
    PRIMARY KEY(lesson_id,page_id),
    FOREIGN KEY(lesson_id,user_id) REFERENCES curriculum_items(id,user_id) ON DELETE CASCADE
   );
   CREATE INDEX idx_curriculum_note_pages ON curriculum_lesson_notes(page_id);
   CREATE TABLE curriculum_initialization (
    user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE
   );
   CREATE TRIGGER curriculum_parent_insert BEFORE INSERT ON curriculum_items
   WHEN NEW.kind<>'area' AND NOT EXISTS (
    SELECT 1 FROM curriculum_items p WHERE p.id=NEW.parent_id AND p.user_id=NEW.user_id
    AND p.kind=CASE NEW.kind WHEN 'subject' THEN 'area' WHEN 'course' THEN 'subject'
     WHEN 'module' THEN 'course' WHEN 'lesson' THEN 'module' WHEN 'topic' THEN 'lesson' END
   ) BEGIN SELECT RAISE(ABORT,'Invalid curriculum parent'); END;
   CREATE TRIGGER curriculum_parent_update BEFORE UPDATE OF parent_id,kind,user_id ON curriculum_items
   WHEN NEW.kind<>OLD.kind OR NEW.user_id<>OLD.user_id OR (NEW.kind<>'area' AND NOT EXISTS (
    SELECT 1 FROM curriculum_items p WHERE p.id=NEW.parent_id AND p.user_id=NEW.user_id
    AND p.kind=CASE NEW.kind WHEN 'subject' THEN 'area' WHEN 'course' THEN 'subject'
     WHEN 'module' THEN 'course' WHEN 'lesson' THEN 'module' WHEN 'topic' THEN 'lesson' END
   )) BEGIN SELECT RAISE(ABORT,'Invalid curriculum hierarchy'); END;
   CREATE TRIGGER curriculum_lesson_insert BEFORE INSERT ON curriculum_lessons
   WHEN NOT EXISTS(SELECT 1 FROM curriculum_items WHERE id=NEW.item_id AND user_id=NEW.user_id AND kind='lesson')
   BEGIN SELECT RAISE(ABORT,'Not a lesson'); END;
   CREATE TRIGGER curriculum_topic_insert BEFORE INSERT ON curriculum_topics
   WHEN NOT EXISTS(SELECT 1 FROM curriculum_items WHERE id=NEW.item_id AND user_id=NEW.user_id AND kind='topic')
   BEGIN SELECT RAISE(ABORT,'Not a topic'); END;
   CREATE TRIGGER curriculum_lesson_update BEFORE UPDATE OF item_id,user_id ON curriculum_lessons
   WHEN NOT EXISTS(SELECT 1 FROM curriculum_items WHERE id=NEW.item_id AND user_id=NEW.user_id AND kind='lesson')
   BEGIN SELECT RAISE(ABORT,'Not a lesson'); END;
   CREATE TRIGGER curriculum_topic_update BEFORE UPDATE OF item_id,user_id ON curriculum_topics
   WHEN NOT EXISTS(SELECT 1 FROM curriculum_items WHERE id=NEW.item_id AND user_id=NEW.user_id AND kind='topic')
   BEGIN SELECT RAISE(ABORT,'Not a topic'); END;
   CREATE TRIGGER curriculum_note_insert BEFORE INSERT ON curriculum_lesson_notes
   WHEN NOT EXISTS(SELECT 1 FROM curriculum_items WHERE id=NEW.lesson_id AND user_id=NEW.user_id AND kind='lesson')
    OR NOT EXISTS(SELECT 1 FROM pages WHERE id=NEW.page_id AND user_id=NEW.user_id)
   BEGIN SELECT RAISE(ABORT,'Invalid note ownership'); END;
   CREATE TRIGGER curriculum_note_update BEFORE UPDATE ON curriculum_lesson_notes
   WHEN NOT EXISTS(SELECT 1 FROM curriculum_items WHERE id=NEW.lesson_id AND user_id=NEW.user_id AND kind='lesson')
    OR NOT EXISTS(SELECT 1 FROM pages WHERE id=NEW.page_id AND user_id=NEW.user_id)
   BEGIN SELECT RAISE(ABORT,'Invalid note ownership'); END;
  `)
    for (const user of db.prepare('SELECT id FROM users').all() as { id: string }[])
      seedAreas(db, user.id)
  }
}

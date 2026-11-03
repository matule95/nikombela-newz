import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";

export type Verdict = "same_event" | "related" | "different";

export interface StoredStory {
  ref: string;
  episodeId: string;
  date: string;
  category: string;
  headline: string;
  card: string;
  embedding: Float32Array;
  eventId: number | null;
}

export interface LinkRecord {
  candidateRef: string;
  similarity: number;
  modelVerdict: Verdict;
  finalVerdict: Verdict;
  confident: boolean;
  evidence: string;
  reason: string;
  model: string;
}

export interface EpisodeRecord {
  episodeId: string;
  date: string;
  stories: (Omit<StoredStory, "eventId"> & {
    eventCandidate: string | null;
    // Other same-event stories with no event yet, which join this story's event.
    eventPeers?: string[];
    links: LinkRecord[];
  })[];
}

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS events (
    id INTEGER PRIMARY KEY, title TEXT NOT NULL, first_date TEXT NOT NULL, last_date TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS stories (
    ref TEXT PRIMARY KEY, episode_id TEXT NOT NULL, date TEXT NOT NULL, category TEXT NOT NULL,
    headline TEXT NOT NULL, card TEXT NOT NULL, embedding BLOB NOT NULL,
    event_id INTEGER REFERENCES events(id)
  );
  CREATE TABLE IF NOT EXISTS links (
    story_ref TEXT NOT NULL, candidate_ref TEXT NOT NULL, similarity REAL NOT NULL,
    model_verdict TEXT NOT NULL, final_verdict TEXT NOT NULL, confident INTEGER NOT NULL,
    evidence TEXT NOT NULL, reason TEXT NOT NULL, model TEXT NOT NULL, created_at TEXT NOT NULL,
    PRIMARY KEY (story_ref, candidate_ref)
  );
  CREATE INDEX IF NOT EXISTS stories_date ON stories(date);
`;

interface StoryRow {
  ref: string;
  episode_id: string;
  date: string;
  category: string;
  headline: string;
  card: string;
  embedding: Uint8Array;
  event_id: number | null;
}

function toStory(row: StoryRow): StoredStory {
  return {
    ref: row.ref,
    episodeId: row.episode_id,
    date: row.date,
    category: row.category,
    headline: row.headline,
    card: row.card,
    // Copied, because a blob's bytes may not be aligned for a Float32Array.
    embedding: new Float32Array(new Uint8Array(row.embedding).buffer),
    eventId: row.event_id,
  };
}

export function daysBefore(date: string, days: number): string {
  const time = new Date(`${date}T00:00:00Z`).getTime() - days * 24 * 60 * 60 * 1000;
  return new Date(time).toISOString().slice(0, 10);
}

export class Store {
  private readonly db: DatabaseSync;

  constructor(path: string) {
    mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    this.db.exec(SCHEMA);
  }

  close(): void {
    this.db.close();
  }

  episodeIds(): string[] {
    const rows = this.db.prepare("SELECT DISTINCT episode_id FROM stories ORDER BY episode_id").all();
    return (rows as unknown as { episode_id: string }[]).map((row) => row.episode_id);
  }

  recentStories(beforeDate: string, windowDays: number): StoredStory[] {
    const rows = this.db
      .prepare("SELECT * FROM stories WHERE date < ? AND date >= ? ORDER BY date, ref")
      .all(beforeDate, daysBefore(beforeDate, windowDays)) as unknown as StoryRow[];
    return rows.map(toStory);
  }

  // The stories in this story's event, newest first, or the story alone if it has no event.
  eventStories(ref: string, limit: number): StoredStory[] {
    const story = this.story(ref);
    if (!story) return [];
    if (story.event_id === null) return [toStory(story)];
    const rows = this.db
      .prepare("SELECT * FROM stories WHERE event_id = ? ORDER BY date DESC, ref DESC LIMIT ?")
      .all(story.event_id, limit) as unknown as StoryRow[];
    return rows.map(toStory);
  }

  event(id: number): { id: number; title: string; first_date: string; last_date: string } | undefined {
    return this.db.prepare("SELECT * FROM events WHERE id = ?").get(id) as never;
  }

  linksFor(ref: string): { candidate_ref: string; final_verdict: Verdict }[] {
    return this.db.prepare("SELECT * FROM links WHERE story_ref = ?").all(ref) as never;
  }

  // Returns refs that later stories relied on and that no longer exist after this save.
  saveEpisode(episode: EpisodeRecord): { orphaned: string[] } {
    this.db.exec("BEGIN");
    try {
      const previous = this.removeEpisode(episode.episodeId);
      for (const story of episode.stories) {
        this.insertStory(story);
        this.restoreEvent(story.ref, previous.get(story.ref) ?? null);
      }
      for (const story of episode.stories) {
        for (const link of story.links) this.insertLink(story.ref, link);
        if (story.eventCandidate) this.joinEvent(story.ref, story.eventCandidate);
        for (const peer of story.eventPeers ?? []) this.joinEvent(peer, story.ref);
      }
      const orphaned = [...previous.keys()].filter((ref) => !this.story(ref) && this.isCited(ref));
      for (const ref of orphaned) this.db.prepare("DELETE FROM links WHERE candidate_ref = ?").run(ref);
      this.tidyEvents();
      this.db.exec("COMMIT");
      return { orphaned };
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  private story(ref: string): StoryRow | undefined {
    return this.db.prepare("SELECT * FROM stories WHERE ref = ?").get(ref) as StoryRow | undefined;
  }

  // Links from later stories into this episode are kept, because a story can only look
  // backwards and a rerun could never recreate them.
  private removeEpisode(episodeId: string): Map<string, number | null> {
    const rows = this.db
      .prepare("SELECT ref, event_id FROM stories WHERE episode_id = ?")
      .all(episodeId) as unknown as { ref: string; event_id: number | null }[];
    this.db
      .prepare("DELETE FROM links WHERE story_ref IN (SELECT ref FROM stories WHERE episode_id = ?)")
      .run(episodeId);
    this.db.prepare("DELETE FROM stories WHERE episode_id = ?").run(episodeId);
    return new Map(rows.map((row) => [row.ref, row.event_id]));
  }

  private restoreEvent(ref: string, eventId: number | null): void {
    const needed = this.db
      .prepare("SELECT 1 FROM links WHERE candidate_ref = ? AND final_verdict = 'same_event'")
      .get(ref);
    if (eventId !== null && needed) {
      this.db.prepare("UPDATE stories SET event_id = ? WHERE ref = ?").run(eventId, ref);
    }
  }

  private isCited(ref: string): boolean {
    const cited = this.db
      .prepare("SELECT 1 FROM links WHERE candidate_ref = ? AND final_verdict != 'different'")
      .get(ref);
    return cited !== undefined;
  }

  private insertStory(story: EpisodeRecord["stories"][number]): void {
    const { embedding } = story;
    this.db
      .prepare(
        `INSERT INTO stories (ref, episode_id, date, category, headline, card, embedding)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        story.ref,
        story.episodeId,
        story.date,
        story.category,
        story.headline,
        story.card,
        new Uint8Array(embedding.buffer, embedding.byteOffset, embedding.byteLength),
      );
  }

  private insertLink(storyRef: string, link: LinkRecord): void {
    this.db
      .prepare(
        `INSERT INTO links (story_ref, candidate_ref, similarity, model_verdict, final_verdict,
           confident, evidence, reason, model, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        storyRef,
        link.candidateRef,
        link.similarity,
        link.modelVerdict,
        link.finalVerdict,
        link.confident ? 1 : 0,
        link.evidence,
        link.reason,
        link.model,
        new Date().toISOString(),
      );
  }

  private joinEvent(ref: string, candidateRef: string): void {
    const candidate = this.story(candidateRef);
    if (!candidate) throw new Error(`Unknown story ${candidateRef}`);
    let eventId = candidate.event_id;
    if (eventId === null) {
      const { lastInsertRowid } = this.db
        .prepare("INSERT INTO events (title, first_date, last_date) VALUES (?, ?, ?)")
        .run(candidate.headline, candidate.date, candidate.date);
      eventId = Number(lastInsertRowid);
      this.db.prepare("UPDATE stories SET event_id = ? WHERE ref = ?").run(eventId, candidateRef);
    }
    this.db.prepare("UPDATE stories SET event_id = ? WHERE ref = ?").run(eventId, ref);
  }

  private tidyEvents(): void {
    this.db.exec(`
      UPDATE stories SET event_id = NULL WHERE event_id IN (
        SELECT event_id FROM stories WHERE event_id IS NOT NULL GROUP BY event_id HAVING COUNT(*) < 2
      );
      DELETE FROM events WHERE id NOT IN (SELECT event_id FROM stories WHERE event_id IS NOT NULL);
      UPDATE events SET
        first_date = (SELECT MIN(date) FROM stories WHERE event_id = events.id),
        last_date = (SELECT MAX(date) FROM stories WHERE event_id = events.id);
    `);
  }
}

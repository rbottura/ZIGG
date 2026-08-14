/**
 * The event log (§11).
 *
 * Session state is an append-only list; the scoreboard is a fold over it.
 * Nothing anywhere increments a total. `points` is derived from the injected
 * ScoringRule at append time and re-derived on every amend, so a number the
 * rule can no longer explain never survives in the log.
 *
 * The one exception is `verdict: 'adjustment'` — §12's free-form correction
 * row, whose points are authored by the host by definition.
 */

import type { ScoreEvent, ScoreEventInput } from './types.ts';
import type { ScoringRule } from '../scoring/types.ts';
import { uid } from './id.ts';

export type PlayerScore = {
  playerId: string;
  total: number;
  /** stageId → points contributed by that stage. */
  perStage: Record<string, number>;
  events: ScoreEvent[];
};

export type Scoreboard = {
  /** Sorted by total, descending. */
  rows: PlayerScore[];
  /** Dense rank (1,1,3): index-aligned with `rows`. */
  ranks: number[];
};

export class EventLog {
  private items: ScoreEvent[] = [];
  private rule: ScoringRule;
  private onChange: () => void;

  constructor(rule: ScoringRule, onChange: () => void = () => {}) {
    this.rule = rule;
    this.onChange = onChange;
  }

  get events(): readonly ScoreEvent[] {
    return this.items;
  }

  /** Swapping the rule re-derives every non-manual event. */
  setRule(rule: ScoringRule): void {
    this.rule = rule;
    for (const e of this.items) e.points = this.derive(e);
    this.onChange();
  }

  append(input: ScoreEventInput): ScoreEvent {
    const event: ScoreEvent = { ...input, id: uid('ev'), points: input.points ?? 0 };
    event.points = this.derive(event, input.points);
    this.items.push(event);
    this.onChange();
    return event;
  }

  /** Patch a field and recompute. Used by the correction screen. */
  amend(id: string, patch: Partial<Omit<ScoreEvent, 'id'>>): void {
    const event = this.items.find((e) => e.id === id);
    if (!event) return;
    Object.assign(event, patch);
    // An adjustment's points come from the patch itself; everything else is
    // derived, so an explicit `points` on a derived event is ignored.
    event.points = this.derive(event, patch.points);
    this.onChange();
  }

  remove(id: string): void {
    const i = this.items.findIndex((e) => e.id === id);
    if (i < 0) return;
    this.items.splice(i, 1);
    this.onChange();
  }

  replaceAll(events: ScoreEvent[]): void {
    this.items = events.map((e) => ({ ...e }));
    for (const e of this.items) e.points = this.derive(e);
    this.onChange();
  }

  clear(): void {
    this.items = [];
    this.onChange();
  }

  /** The scoreboard is this, and only this. */
  fold(playerIds: string[]): Scoreboard {
    const byPlayer = new Map<string, PlayerScore>();
    for (const id of playerIds) {
      byPlayer.set(id, { playerId: id, total: 0, perStage: {}, events: [] });
    }

    for (const event of this.items) {
      let row = byPlayer.get(event.playerId);
      if (!row) {
        // An event for a player who has since been removed still counts; the
        // correction screen is the place to reassign or delete it.
        row = { playerId: event.playerId, total: 0, perStage: {}, events: [] };
        byPlayer.set(event.playerId, row);
      }
      row.total += event.points;
      row.perStage[event.stageId] = (row.perStage[event.stageId] ?? 0) + event.points;
      row.events.push(event);
    }

    const rows = [...byPlayer.values()].sort((a, b) => b.total - a.total);
    const ranks: number[] = [];
    rows.forEach((row, i) => {
      ranks.push(i > 0 && row.total === rows[i - 1]!.total ? ranks[i - 1]! : i + 1);
    });
    return { rows, ranks };
  }

  private derive(event: ScoreEvent, manualPoints?: number): number {
    if (event.verdict === 'adjustment') {
      return Math.round(manualPoints ?? event.points ?? 0);
    }
    return this.rule.score({
      basePoints: event.basePoints,
      progress: event.progress,
      hintsUsed: event.hintsUsed,
      correct: event.verdict === 'correct',
    });
  }
}

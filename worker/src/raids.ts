// Colony raids between hosts: the challenge book a defender's room keeps.
// Pure logic (no Cloudflare types) so it can be tested in Node; room.ts stores the book
// in its meta table and does the HTTP and WebSocket parts.
//
//   POST /room/<DEF>/raid                 raider host (its own room's key)  -> { id }            challenge
//   GET  /room/<DEF>/raid/<id>            raider host or defender host      -> RaidChallenge     poll
//   POST /room/<DEF>/raid/<id>/answer     defender host { accept }          -> RaidChallenge     accept / decline
//   POST /room/<DEF>/raid/<id>/result     defender host { outcome, loot }   -> RaidChallenge     finish
//   GET  /room/<DEF>/raid                 defender host                     -> { raids }         list (poll for challenges)
//   POST /room/<DEF>/raid/<id>/claim      defender host { ticket }          -> RaidChallenge     a joined raider shows its ticket
//   POST /room/<DEF>/raid/<id>/collect    raider host                       -> RaidChallenge     take the loot home once
//
// On accept the raiders get a one-time ticket per crew member. They join the defender's room
// (with ?raid=<ticket>, or by join code and then a claim the defender host checks here).

export const RAID_PENDING_MS = 2 * 60 * 1000; // defender has 2 minutes to answer
export const RAID_TICKET_MS = 5 * 60 * 1000; // raiders have 5 minutes to join after accept
export const RAID_MAX_MS = 20 * 60 * 1000; // a raid ends as defended after 20 minutes
export const RAID_MAX_CREW = 5; // the defender host stays, so at most 5 raiders in a 6-player room
export const RAID_MAX_LOOT_KINDS = 20;

export type RaidStatus = "pending" | "accepted" | "declined" | "expired" | "live" | "defended" | "fallen";
export type RaidOutcome = "defended" | "fallen";

export interface RaidChallenge {
  id: string;
  /** Join code of the raiders' home room (checked by the Worker against their host key). */
  fromCode: string;
  fromName: string;
  /** How many raiders will join. */
  crew: number;
  status: RaidStatus;
  createdAt: number;
  answeredAt?: number;
  /** One-time join ticket, only shown to the raiders after accept. */
  ticket?: string;
  ticketUses?: number;
  /** Materials the raiders took (item id -> count). Written by the defender host. */
  loot?: Record<string, number>;
  /** The raider host has collected the loot back home. */
  lootCollected?: boolean;
  finishedAt?: number;
}

export interface RaidBook {
  raids: RaidChallenge[];
}

export type RaidError = { error: string; status: number; message: string };
const err = (status: number, error: string, message: string): RaidError => ({ status, error, message });
export const isRaidError = (x: unknown): x is RaidError => !!x && typeof x === "object" && "error" in x;

export function emptyBook(): RaidBook {
  return { raids: [] };
}

export function parseBook(raw: string | null): RaidBook {
  if (!raw) return emptyBook();
  try {
    const b = JSON.parse(raw) as RaidBook;
    return Array.isArray(b?.raids) ? b : emptyBook();
  } catch {
    return emptyBook();
  }
}

/** Expire stale entries and drop old finished ones (keeps the book small). */
export function sweep(book: RaidBook, now: number): void {
  for (const r of book.raids) {
    if (r.status === "pending" && now - r.createdAt > RAID_PENDING_MS) r.status = "expired";
    if (r.status === "accepted" && now - (r.answeredAt ?? now) > RAID_TICKET_MS) r.status = "expired";
    if (r.status === "live" && now - (r.answeredAt ?? now) > RAID_MAX_MS) {
      r.status = "defended";
      r.finishedAt = now;
      r.loot = {};
    }
  }
  const dayAgo = now - 24 * 60 * 60 * 1000;
  book.raids = book.raids.filter((r) => (r.finishedAt ?? r.createdAt) > dayAgo || (r.loot && !r.lootCollected)).slice(-20);
}

export function find(book: RaidBook, id: string): RaidChallenge | undefined {
  return book.raids.find((r) => r.id === id);
}

/** A raider host challenges this world. The defender host must be online (checked by the room). */
export function challenge(book: RaidBook, args: { id: string; fromCode: string; fromName: unknown; crew: unknown; ownCode: string }, now: number): RaidChallenge | RaidError {
  sweep(book, now);
  if (args.fromCode === args.ownCode) return err(400, "self_raid", "A crew can't raid its own world");
  const crew = typeof args.crew === "number" && Number.isInteger(args.crew) ? args.crew : NaN;
  if (!(crew >= 1 && crew <= RAID_MAX_CREW)) return err(400, "bad_crew", `Raids take 1 to ${RAID_MAX_CREW} players`);
  if (book.raids.some((r) => r.status === "pending" || r.status === "accepted" || r.status === "live")) {
    return err(409, "raid_busy", "This world already has a raid pending or running");
  }
  const name = typeof args.fromName === "string" && args.fromName.trim() ? args.fromName.trim().slice(0, 24) : args.fromCode;
  const r: RaidChallenge = { id: args.id, fromCode: args.fromCode, fromName: name, crew, status: "pending", createdAt: now };
  book.raids.push(r);
  return r;
}

/** Defender host accepts or declines. `freeSlots` is 6 minus everyone connected. */
export function answer(book: RaidBook, id: string, accept: unknown, freeSlots: number, ticket: string, now: number): RaidChallenge | RaidError {
  sweep(book, now);
  const r = find(book, id);
  if (!r) return err(404, "no_raid", "No raid with that id");
  if (r.status !== "pending") return err(409, "raid_not_pending", `The raid is ${r.status}`);
  if (typeof accept !== "boolean") return err(400, "bad_answer", 'Send { "accept": true } or { "accept": false }');
  r.answeredAt = now;
  if (!accept) {
    r.status = "declined";
    return r;
  }
  if (r.crew > freeSlots) return err(409, "room_full", `Only ${freeSlots} free slots for ${r.crew} raiders`);
  r.status = "accepted";
  r.ticket = ticket;
  r.ticketUses = r.crew;
  return r;
}

/** Defender host checks a ticket a joined raider sent over the game connection. */
export function claim(book: RaidBook, id: string, ticket: unknown, now: number): RaidChallenge | RaidError {
  const r = find(book, id);
  if (!r) return err(404, "no_raid", "No raid with that id");
  if (typeof ticket !== "string" || !ticket) return err(400, "bad_ticket", "Send the raider's ticket");
  const used = useTicket(book, ticket, now);
  if (!used || used.id !== r.id) return err(403, "bad_raid_ticket", "That raid ticket isn't valid or has been used");
  return used;
}

/** A raider joining with ?raid=<ticket>. Returns the raid, or null if the ticket isn't valid. */
export function useTicket(book: RaidBook, ticket: string, now: number): RaidChallenge | null {
  sweep(book, now);
  const r = book.raids.find((x) => x.ticket === ticket && (x.status === "accepted" || x.status === "live"));
  if (!r || (r.ticketUses ?? 0) <= 0) return null;
  r.ticketUses = (r.ticketUses ?? 0) - 1;
  r.status = "live";
  return r;
}

/** Defender host reports the end. Loot is materials only: no gear ids are accepted. */
export function finish(book: RaidBook, id: string, outcome: unknown, loot: unknown, now: number): RaidChallenge | RaidError {
  const r = find(book, id);
  if (!r) return err(404, "no_raid", "No raid with that id");
  if (r.status !== "live" && r.status !== "accepted") return err(409, "raid_not_live", `The raid is ${r.status}`);
  if (outcome !== "defended" && outcome !== "fallen") return err(400, "bad_outcome", 'outcome is "defended" or "fallen"');
  const clean: Record<string, number> = {};
  if (loot && typeof loot === "object" && !Array.isArray(loot)) {
    for (const [k, v] of Object.entries(loot as Record<string, unknown>).slice(0, RAID_MAX_LOOT_KINDS)) {
      if (/^(mat|res)\.[a-z0-9-]{1,32}$/.test(k) && typeof v === "number" && Number.isFinite(v) && v > 0) clean[k] = Math.min(9999, Math.floor(v));
    }
  }
  r.status = outcome;
  r.loot = clean;
  r.finishedAt = now;
  r.ticket = undefined;
  r.ticketUses = 0;
  return r;
}

/** Raider host marks the loot as taken home (so it's handed over once). */
export function collect(book: RaidBook, id: string): RaidChallenge | RaidError {
  const r = find(book, id);
  if (!r) return err(404, "no_raid", "No raid with that id");
  if (r.status !== "defended" && r.status !== "fallen") return err(409, "raid_not_finished", `The raid is ${r.status}`);
  if (r.lootCollected) return err(409, "loot_collected", "This raid's loot was already collected");
  r.lootCollected = true;
  return r;
}

/** What each side may see: the ticket only goes to the raiders, and only while it's usable. */
export function view(r: RaidChallenge, who: "raider" | "defender"): RaidChallenge {
  const { ticket, ...rest } = r;
  return who === "raider" && r.status === "accepted" ? { ...rest, ticket } : rest;
}

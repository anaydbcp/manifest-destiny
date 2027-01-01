import type { RaidChallenge } from './types';

type Fetch = typeof fetch;

/** HTTP calls to the room server's raid endpoints. `fetchImpl` can be swapped in tests. */
export class RaidApi {
  constructor(private base: () => string, private fetchImpl: Fetch = (...a) => fetch(...a)) {}

  private async call<T>(path: string, init: RequestInit): Promise<T> {
    const res = await this.fetchImpl(`${this.base()}${path}`, { ...init, headers: { 'Content-Type': 'application/json', ...(init.headers ?? {}) } });
    const body = (await res.json().catch(() => ({}))) as T & { error?: string; message?: string };
    if (!res.ok) throw new Error(body.message ?? body.error ?? `raid request failed (${res.status})`);
    return body;
  }

  private raider(homeCode: string, hostKey: string) {
    return { 'X-Raider-Code': homeCode, Authorization: `Bearer ${hostKey}` };
  }

  /** Raider host: challenge another world. Your own room's code and host key prove who you are. */
  challenge(defCode: string, a: { homeCode: string; hostKey: string; name: string; crew: number }): Promise<RaidChallenge> {
    return this.call(`/room/${defCode}/raid`, { method: 'POST', headers: this.raider(a.homeCode, a.hostKey), body: JSON.stringify({ name: a.name, crew: a.crew }) });
  }
  poll(defCode: string, id: string, a: { homeCode: string; hostKey: string }): Promise<RaidChallenge> {
    return this.call(`/room/${defCode}/raid/${id}`, { method: 'GET', headers: this.raider(a.homeCode, a.hostKey) });
  }
  collect(defCode: string, id: string, a: { homeCode: string; hostKey: string }): Promise<RaidChallenge> {
    return this.call(`/room/${defCode}/raid/${id}/collect`, { method: 'POST', headers: this.raider(a.homeCode, a.hostKey), body: '{}' });
  }

  /** Defender host calls (its own room and key). */
  list(ownCode: string, hostKey: string): Promise<{ raids: RaidChallenge[] }> {
    return this.call(`/room/${ownCode}/raid`, { method: 'GET', headers: { Authorization: `Bearer ${hostKey}` } });
  }
  answer(ownCode: string, hostKey: string, id: string, accept: boolean): Promise<RaidChallenge> {
    return this.call(`/room/${ownCode}/raid/${id}/answer`, { method: 'POST', headers: { Authorization: `Bearer ${hostKey}` }, body: JSON.stringify({ accept }) });
  }
  claim(ownCode: string, hostKey: string, id: string, ticket: string): Promise<RaidChallenge> {
    return this.call(`/room/${ownCode}/raid/${id}/claim`, { method: 'POST', headers: { Authorization: `Bearer ${hostKey}` }, body: JSON.stringify({ ticket }) });
  }
  result(ownCode: string, hostKey: string, id: string, outcome: 'defended' | 'fallen', loot: Record<string, number>): Promise<RaidChallenge> {
    return this.call(`/room/${ownCode}/raid/${id}/result`, { method: 'POST', headers: { Authorization: `Bearer ${hostKey}` }, body: JSON.stringify({ outcome, loot }) });
  }
}

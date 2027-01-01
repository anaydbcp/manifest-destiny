import { loadStarterDefs, rollLoot, scaleGoonCount } from './index';
import { mulberry32 } from '../core/TestScene';

/** Self-test for the registry: `npx tsx src/data/selftest.ts` (also callable from a dev console). */
export function runDataSelfTest(): { ok: boolean; problems: string[] } {
  const reg = loadStarterDefs();
  const problems = reg.validate();
  const thessa = reg.get('planet', 'planet.thessa');
  if (reg.get('chain', thessa.chain).stages.length < 1) problems.push('thessa chain has no stages');
  const rng = mulberry32(42);
  for (const t of reg.all('loot')) rollLoot(reg, t.id, rng);
  const vault = rollLoot(reg, 'loot.vault', rng);
  if (!vault.some((r) => r.item === 'res.fuel')) problems.push('vault missing guaranteed fuel');
  if (scaleGoonCount(8, 6, 0.5) !== 28) problems.push('goon scaling wrong');
  return { ok: problems.length === 0, problems };
}

const proc = (globalThis as { process?: { argv?: string[]; exit(code: number): never } }).process;
if (proc?.argv?.[1]?.includes('selftest')) {
  const r = runDataSelfTest();
  console.log(r.ok ? 'data selftest OK' : `data selftest FAILED:\n${r.problems.join('\n')}`);
  if (!r.ok) proc.exit(1);
}

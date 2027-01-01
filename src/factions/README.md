# src/factions — factions and reputation

```ts
import { reputation } from '../factions';
reputation.attach();                       // once per playing scene: net sync + save id 'factions'
reputation.change('veyari', 10, 'quest');  // host only; clients' calls are ignored
reputation.tier('kolm');                   // 'hostile' | 'wary' | 'neutral' | 'friendly' | 'allied'
reputation.raidChanceMult('aurek');        // for building/: 1.6 hostile … 0.3 allied
reputation.priceMult('authority');         // traders: 1.5 hostile … 0.75 allied
reputation.authorityStock();               // item ids Authority traders sell at this standing
```

Factions: Meridian Expansion Authority (starts 10), Veyari (0), Kolm (0), Aurek (−10), Scrap
Pirates and the Goon Swarm (always hostile, standing never changes).

It listens for `enemies:enemyKilled` (native −3, pirate → Authority +1, goon → every native +0.5)
and `factions:contractDone` (Authority +8). npcs/ changes it for quests (+10), sparing fleeing
natives (+5), defending a village (+6) and burning one (−30). building/ can call
`change(people, ±n, 'colonyHealthy' | 'colonyNeglected')`.

Events: `factions:changed { faction, standing, delta, reason, tier }`, `factions:tierChanged`.

# src/ship/stations — six open ship stations and seat hopping (W5)

Dev scene: `?scene=stations` (offline starts you as pilot). **Tab** shows glowing hotspots on the ship (blue free, orange taken, green yours); click one to take it. Moving takes 1.5 s with no control. **L** (host, test) locks/unlocks seats. Empty seats run on autopilot.

`StationSystem(shipEntity)`: every machine makes one; the host owns the seat map (first come, one player per seat) and steps the ship with the pilot's input.
- Client: `claim(station)` (rejects with a readable message when taken or locked), `send(station, input)` (20 Hz, host keeps the latest), `mySeat()`, `isHopping()`.
- For `src/landing/`: `lockSeats()` / `unlockSeats()` (host) and the `stations:seats { seats, locked }` event (seat → peer id, or `local` offline, or null).
- `targets` (Map of `SpaceTarget`: id, name, kind, radius, `position()`, `damage(n, weak)`, `alive()`): space/ and enemies add fighters, pirates, missiles here; turrets hit them and the navigator sees them.
- `release(peerId)` when a player leaves.

Stations:
- **Pilot:** the W4 flight controls. Autopilot brakes and holds position.
- **Rear gunner:** backward turret (pursuers, missiles). **Top gunner:** dorsal turret for sides and front. Mouse aim, LMB fire, 7 shots/s. Autopilot fires 0.8 shots/s at the nearest target in its arc, at lower damage. Turret part damage and gun power scale damage.
- **Engineer:** power split between engines, guns and shields (sums to 3; 1/2/3 shift power, 0 resets), V vents heat (costs 20% shields), fuel readout. Autopilot splits evenly.
- **Navigator:** radar with clock-bearing threat callouts every 2.5 s, hold LMB on a contact for 1.5 s to mark its weak points for 10 s (gunners do ×1.5), asteroid-ahead path hints. Autopilot radar range halves (400 → 200 m).
- **Damage control:** impacts over 25 damage open breaches (hull breaches leak hull); Space on the green zone of the timing bar patches one (+40 hull or +30 part); F fires countermeasures (8 s cooldown) that destroy incoming missiles. Autopilot patches one breach every 12 s.

Panels (`StationPanel`) use src/ui `ProgressBar` and `TimingBar`. Events: `stations:seats`, `stations:hop`, `stations:turretFire`, `stations:marked`, `stations:countermeasure`, `stations:callout`, `stations:breach`, `stations:patched`.

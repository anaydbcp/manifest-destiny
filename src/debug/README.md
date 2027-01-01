# src/debug — Debug overlay

Add `?debug` to any page (for example `http://localhost:5173/?scene=ship&debug`) for a small overlay in the bottom right:

- **FPS**, averaged over half a second, with the average and worst frame time.
- **Ping:** a client times a round trip to the host through the room (`hostCall('debug:ping')`). The host times a request to the room server. Both update every 2 seconds and show "offline" when not in a room.
- Room code, host or client, player count, draw calls, triangles and JS heap (Chrome only).

Every page answers `debug:ping` as host, so one player can turn the overlay on without the others.

How it loads: `src/debug/scene.ts` is picked up by main.ts like any dev scene, registers no scene, and mounts the overlay when `?debug` is present. Use `DebugOverlay` directly if you want it elsewhere.

Note: `renderer.info` counts the last render call, so with post-processing passes the draw calls shown are for the final pass.

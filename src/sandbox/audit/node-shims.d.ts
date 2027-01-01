// Minimal Node typings for the headless audit (the project has no @types/node).
declare const process: { env: Record<string, string | undefined>; argv: string[]; cwd(): string; exit(code?: number): never };
declare module 'node:fs' { export function writeFileSync(path: string, data: string): void; }
declare module 'node:fs/promises' { export function readFile(path: string): Promise<Uint8Array>; }
declare module 'node:path' { export function join(...parts: string[]): string; }
declare module 'node:buffer' { export function resolveObjectURL(url: string): Blob | undefined; }

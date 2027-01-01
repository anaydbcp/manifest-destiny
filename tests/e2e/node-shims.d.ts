// Just enough Node typing for the e2e client (the repo has no @types/node).
declare module 'node:worker_threads' {
  interface Port {
    postMessage(m: unknown): void;
    on(ev: 'message', fn: (m: Record<string, unknown>) => void): void;
  }
  export const parentPort: Port | null;
  export const workerData: unknown;
}
declare const process: { on(ev: 'unhandledRejection', fn: (e: unknown) => void): void };

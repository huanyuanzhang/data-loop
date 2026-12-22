export interface SharedWorkerLike {
  port: MessagePort;
  onerror: ((event: ErrorEvent) => void) | null;
}

export function supportsSharedWorker(): boolean {
  return typeof SharedWorker !== "undefined";
}

export function createSharedWorkerFallback(workerUrl: URL): SharedWorkerLike {
  const worker = new Worker(workerUrl, { type: "module" });
  const channel = new MessageChannel();

  worker.postMessage({ type: "__sharedworker_polyfill_connect" }, [channel.port2]);

  return {
    port: channel.port1,
    onerror: null,
  };
}

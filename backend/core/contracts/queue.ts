export interface QueueMessage<TPayload extends Record<string, unknown>> {
  name: string;
  payload: TPayload;
  idempotencyKey: string;
}

export interface QueueJob<TPayload extends Record<string, unknown>> {
  id: string;
  name: string;
  payload: TPayload;
  retryCount: number;
}

export interface QueuePort {
  start(): Promise<void>;
  ensureQueue(name: string): Promise<void>;
  publish<TPayload extends Record<string, unknown>>(
    message: QueueMessage<TPayload>,
  ): Promise<string | null>;
  registerWorker<TPayload extends Record<string, unknown>>(
    name: string,
    handler: (job: QueueJob<TPayload>) => Promise<void>,
  ): Promise<string>;
  stop(): Promise<void>;
}

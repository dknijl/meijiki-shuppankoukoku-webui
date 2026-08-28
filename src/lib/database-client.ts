import {
  isDatabaseWorkerResponse,
  type CatalogRecord,
  type DatabaseErrorPhase,
  type DatabaseWorkerRequest,
  type DatabaseWorkerResponse,
  type SearchPage,
} from './types.js';

interface PendingRequest {
  resolve: (response: DatabaseWorkerResponse) => void;
  reject: (error: Error) => void;
}

export class DatabaseClientError extends Error {
  readonly phase: DatabaseErrorPhase | 'protocol';

  constructor(phase: DatabaseErrorPhase | 'protocol', message: string) {
    super(message);
    this.name = 'DatabaseClientError';
    this.phase = phase;
  }
}

function protocolError(message: string): DatabaseClientError {
  return new DatabaseClientError('protocol', message);
}

function responseError(response: DatabaseWorkerResponse): never {
  if (response.type !== 'error') {
    throw protocolError('データベースWorkerから予期しない応答を受信しました。');
  }
  throw new DatabaseClientError(response.phase, response.message);
}

function databaseUrl(): string {
  const baseUrl = new URL(import.meta.env.BASE_URL, document.baseURI);
  return new URL('data/catalog.sqlite', baseUrl).toString();
}

export interface SearchRequest {
  requestId: number;
  promise: Promise<SearchPage>;
}

export class DatabaseClient {
  private readonly worker: Worker;
  private readonly pending = new Map<number, PendingRequest>();
  private nextRequestId = 1;

  constructor() {
    this.worker = new Worker(new URL('./database.worker.ts', import.meta.url), {
      type: 'module',
    });
    this.worker.addEventListener('message', (event: MessageEvent<unknown>) => {
      this.handleMessage(event.data);
    });
    this.worker.addEventListener('error', () => {
      this.rejectPending(new DatabaseClientError('database', 'データベースWorkerが停止しました。'));
    });
  }

  initialize(): Promise<number> {
    const requestId = this.allocateRequestId();
    return this.send({ type: 'initialize', requestId, databaseUrl: databaseUrl() }).then((response) => {
      if (response.type === 'error') responseError(response);
      if (response.type !== 'initialized') {
        throw protocolError('データベース初期化の応答が不正です。');
      }
      return response.total;
    });
  }

  search(query: string, page: number): SearchRequest {
    const requestId = this.allocateRequestId();
    const promise = this.send({ type: 'search', requestId, query, page }).then((response) => {
      if (response.type === 'error') responseError(response);
      if (response.type !== 'search-result') {
        throw protocolError('検索結果の応答が不正です。');
      }
      return response.result;
    });
    return { requestId, promise };
  }

  count(): Promise<number> {
    const requestId = this.allocateRequestId();
    return this.send({ type: 'count', requestId }).then((response) => {
      if (response.type === 'error') responseError(response);
      if (response.type !== 'count-result') {
        throw protocolError('件数の応答が不正です。');
      }
      return response.total;
    });
  }

  getRecord(id: string): Promise<CatalogRecord | null> {
    const requestId = this.allocateRequestId();
    return this.send({ type: 'get-record', requestId, id }).then((response) => {
      if (response.type === 'error') responseError(response);
      if (response.type !== 'record-result') {
        throw protocolError('詳細情報の応答が不正です。');
      }
      return response.record;
    });
  }

  dispose(): void {
    this.rejectPending(new DatabaseClientError('database', 'データベースWorkerを終了しました。'));
    this.worker.terminate();
  }

  private allocateRequestId(): number {
    const requestId = this.nextRequestId;
    if (this.pending.has(requestId)) {
      throw new DatabaseClientError('protocol', 'データベース要求IDが枯渇しました。');
    }
    this.nextRequestId = requestId === Number.MAX_SAFE_INTEGER ? 1 : requestId + 1;
    return requestId;
  }

  private send(request: DatabaseWorkerRequest): Promise<DatabaseWorkerResponse> {
    return new Promise<DatabaseWorkerResponse>((resolve, reject) => {
      this.pending.set(request.requestId, { resolve, reject });
      try {
        this.worker.postMessage(request);
      } catch (error: unknown) {
        this.pending.delete(request.requestId);
        reject(
          new DatabaseClientError(
            'database',
            error instanceof Error ? error.message : 'データベース要求を送信できません。',
          ),
        );
      }
    });
  }

  private handleMessage(value: unknown): void {
    if (!isDatabaseWorkerResponse(value)) {
      this.rejectPending(protocolError('データベースWorkerの応答形式が不正です。'));
      return;
    }

    const pending = this.pending.get(value.requestId);
    if (pending === undefined) return;
    this.pending.delete(value.requestId);
    pending.resolve(value);
  }

  private rejectPending(error: DatabaseClientError): void {
    for (const pending of this.pending.values()) pending.reject(error);
    this.pending.clear();
  }
}

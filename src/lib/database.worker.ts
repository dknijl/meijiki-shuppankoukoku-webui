import sqlite3InitModule from '@sqlite.org/sqlite-wasm';
import wasmUrl from '@sqlite.org/sqlite-wasm/sqlite3.wasm?url';
import {
  isDatabaseWorkerRequest,
  PAGE_SIZE,
  MAX_PAGE,
  type CatalogRecord,
  type DatabaseErrorPhase,
  type DatabaseWorkerRequest,
  type SearchPage,
  type SearchResult,
} from './types.js';
import { buildSearchWhere } from './search.js';

type SqliteModule = Awaited<ReturnType<typeof sqlite3InitModule>>;
type SqliteDatabase = InstanceType<SqliteModule['oo1']['DB']>;
type SqlValue = string | number | bigint | Uint8Array | Int8Array | ArrayBuffer | null;
type SqlRow = Record<string, SqlValue>;
type SqliteInitWithLocateFile = (options: {
  locateFile: (path: string, prefix: string) => string;
}) => Promise<SqliteModule>;

// The package runtime accepts Emscripten options, although its declaration omits them.
const initializeSqlite = sqlite3InitModule as unknown as SqliteInitWithLocateFile;

let sqlite3: SqliteModule | undefined;
let database: SqliteDatabase | undefined;

function postError(requestId: number, phase: DatabaseErrorPhase, message: string): void {
  self.postMessage({ type: 'error', requestId, phase, message });
}

function errorMessage(error: unknown, fallback: string): string {
  const detail = error instanceof Error ? error.message.trim().slice(0, 160) : '';
  return detail === '' ? fallback : `${fallback} ${detail}`;
}

function closeDatabase(): void {
  if (database?.isOpen()) database.close();
  database = undefined;
}

async function fetchDatabase(databaseUrl: string): Promise<Uint8Array> {
  let response: Response;
  try {
    response = await fetch(databaseUrl, { credentials: 'same-origin' });
  } catch (error: unknown) {
    throw new Error(errorMessage(error, 'データベースの取得に失敗しました。'));
  }
  if (!response.ok) {
    throw new Error(`データベースの取得に失敗しました（HTTP ${response.status}）。`);
  }

  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.byteLength === 0) throw new Error('データベースが空です。');
  return bytes;
}

function readRequiredString(row: SqlRow, key: string): string {
  const value = row[key];
  if (typeof value !== 'string') throw new Error(`SQLite列${key}の値が不正です。`);
  return value;
}

function readNullableString(row: SqlRow, key: string): string | null {
  const value = row[key];
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string') throw new Error(`SQLite列${key}の値が不正です。`);
  return value;
}

function readNullableInteger(row: SqlRow, key: string): number | null {
  const value = row[key];
  if (value === null || value === undefined) return null;
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) {
    throw new Error(`SQLite列${key}の値が不正です。`);
  }
  return value;
}

function readCount(row: SqlRow): number {
  const value = row.total;
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    throw new Error('SQLiteの件数が不正です。');
  }
  return value;
}

function getCount(databaseHandle: SqliteDatabase, sql: string, bind: readonly (string | number)[] = []): number {
  const rows = databaseHandle.exec({
    sql,
    bind,
    rowMode: 'object',
    returnValue: 'resultRows',
  });
  const row = rows[0];
  if (row === undefined) throw new Error('SQLiteの件数を取得できません。');
  return readCount(row);
}

function validateDatabase(databaseHandle: SqliteDatabase): number {
  const integrityRows = databaseHandle.exec({
    sql: 'PRAGMA integrity_check',
    rowMode: 'array',
    returnValue: 'resultRows',
  });
  const integrity = integrityRows[0]?.[0];
  if (integrity !== 'ok') throw new Error('SQLite integrity_checkに失敗しました。');

  const recordCount = getCount(databaseHandle, 'SELECT COUNT(*) AS total FROM records');
  const ftsCount = getCount(databaseHandle, 'SELECT COUNT(*) AS total FROM records_fts');
  if (recordCount !== ftsCount) {
    throw new Error(`SQLiteのFTS件数が一致しません（records=${recordCount}, records_fts=${ftsCount}）。`);
  }

  databaseHandle.exec({
    sql: 'SELECT id FROM records_fts WHERE records_fts MATCH ? LIMIT 1',
    bind: ['"abc"'],
    rowMode: 'array',
    returnValue: 'resultRows',
  });
  return recordCount;
}

async function initializeDatabase(databaseUrl: string): Promise<number> {
  const bytes = await fetchDatabase(databaseUrl);
  let module: SqliteModule;
  try {
    module = await initializeSqlite({ locateFile: () => wasmUrl });
  } catch (error: unknown) {
    throw new Error(errorMessage(error, 'SQLite WASMの初期化に失敗しました。'));
  }

  let databaseHandle: SqliteDatabase | undefined;
  let dataPointer: ReturnType<SqliteModule['wasm']['allocFromTypedArray']> | undefined;
  try {
    databaseHandle = new module.oo1.DB(':memory:', 'c');
    dataPointer = module.wasm.allocFromTypedArray(bytes);
    const resultCode = module.capi.sqlite3_deserialize(
      databaseHandle,
      'main',
      dataPointer,
      bytes.byteLength,
      bytes.byteLength,
      module.capi.SQLITE_DESERIALIZE_READONLY | module.capi.SQLITE_DESERIALIZE_FREEONCLOSE,
    );
    if (resultCode !== module.capi.SQLITE_OK) {
      module.wasm.dealloc(dataPointer);
      dataPointer = undefined;
      throw new Error(`SQLiteデータベースを開けません（コード ${resultCode}）。`);
    }
    dataPointer = undefined;
    const total = validateDatabase(databaseHandle);
    closeDatabase();
    sqlite3 = module;
    database = databaseHandle;
    databaseHandle = undefined;
    return total;
  } catch (error: unknown) {
    if (dataPointer !== undefined) module.wasm.dealloc(dataPointer);
    if (databaseHandle?.isOpen()) databaseHandle.close();
    throw error;
  }
}

function toSearchResult(row: SqlRow): SearchResult {
  return {
    id: readRequiredString(row, 'id'),
    adTitle: readRequiredString(row, 'ad_title'),
    publication: readRequiredString(row, 'publication'),
    dateDisplay: readNullableString(row, 'date_display'),
    body: readRequiredString(row, 'body'),
    author: readNullableString(row, 'author'),
    publisher: readNullableString(row, 'publisher'),
    imageUrl: readNullableString(row, 'image_url'),
  };
}

function searchDatabase(databaseHandle: SqliteDatabase, query: string, page: number): SearchPage {
  if (page > MAX_PAGE) throw new Error('ページ番号が範囲外です。');
  const search = buildSearchWhere(query);
  const total = getCount(
    databaseHandle,
    `SELECT COUNT(*) AS total FROM records AS r ${search.where}`,
    search.bind,
  );
  const offset = (page - 1) * PAGE_SIZE;
  const rows = databaseHandle.exec({
    sql: `
      SELECT id, ad_title, publication, date_display, body, author, publisher, image_url
      FROM records AS r
      ${search.where}
      ORDER BY date_sort DESC, id ASC
      LIMIT ? OFFSET ?
    `,
    bind: [...search.bind, PAGE_SIZE, offset],
    rowMode: 'object',
    returnValue: 'resultRows',
  });

  return {
    query,
    page,
    pageSize: PAGE_SIZE,
    total,
    records: rows.map(toSearchResult),
  };
}

function getRecord(databaseHandle: SqliteDatabase, id: string): CatalogRecord | null {
  const rows = databaseHandle.exec({
    sql: `
      SELECT id, ad_title, publication, date_display, date_sort, body, ad_id, title,
        author, newspaper, publisher, era_year, month, western_year,
        newspaper_image_flag, issue_type, page, image_url, image_url_02,
        source_image_url
      FROM records
      WHERE id = ?
    `,
    bind: [id],
    rowMode: 'object',
    returnValue: 'resultRows',
  });
  const row = rows[0];
  if (row === undefined) return null;

  return {
    id: readRequiredString(row, 'id'),
    adTitle: readRequiredString(row, 'ad_title'),
    publication: readRequiredString(row, 'publication'),
    dateDisplay: readNullableString(row, 'date_display'),
    dateSort: readNullableInteger(row, 'date_sort'),
    body: readRequiredString(row, 'body'),
    adId: readNullableString(row, 'ad_id'),
    title: readNullableString(row, 'title'),
    author: readNullableString(row, 'author'),
    newspaper: readNullableString(row, 'newspaper'),
    publisher: readNullableString(row, 'publisher'),
    eraYear: readNullableString(row, 'era_year'),
    month: readNullableString(row, 'month'),
    westernYear: readNullableInteger(row, 'western_year'),
    newspaperImageFlag: readNullableString(row, 'newspaper_image_flag'),
    issueType: readNullableString(row, 'issue_type'),
    page: readNullableString(row, 'page'),
    imageUrl: readNullableString(row, 'image_url'),
    imageUrl02: readNullableString(row, 'image_url_02'),
    sourceImageUrl: readNullableString(row, 'source_image_url'),
  };
}

async function handleRequest(request: DatabaseWorkerRequest): Promise<void> {
  if (request.type === 'initialize') {
    try {
      const total = await initializeDatabase(request.databaseUrl);
      self.postMessage({ type: 'initialized', requestId: request.requestId, total });
    } catch (error: unknown) {
      const phase: DatabaseErrorPhase = error instanceof Error && error.message.includes('WASM') ? 'wasm' : 'database';
      postError(request.requestId, phase, errorMessage(error, 'データベースの初期化に失敗しました。'));
    }
    return;
  }

  if (database === undefined || !database.isOpen()) {
    postError(request.requestId, 'query', 'データベースが初期化されていません。');
    return;
  }

  try {
    if (request.type === 'search') {
      self.postMessage({
        type: 'search-result',
        requestId: request.requestId,
        result: searchDatabase(database, request.query, request.page),
      });
    } else if (request.type === 'count') {
      self.postMessage({
        type: 'count-result',
        requestId: request.requestId,
        total: getCount(database, 'SELECT COUNT(*) AS total FROM records'),
      });
    } else {
      self.postMessage({
        type: 'record-result',
        requestId: request.requestId,
        record: getRecord(database, request.id),
      });
    }
  } catch (error: unknown) {
    postError(request.requestId, 'query', errorMessage(error, 'SQLiteの検索処理に失敗しました。'));
  }
}

self.addEventListener('message', (event: MessageEvent<unknown>) => {
  if (!isDatabaseWorkerRequest(event.data)) {
    console.error('不正なデータベースWorkerメッセージを受信しました。');
    return;
  }
  void handleRequest(event.data);
});

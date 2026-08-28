export const PAGE_SIZE = 50 as const;
export const MAX_PAGE = 1_000_000 as const;
export const MAX_SEARCH_QUERY_LENGTH = 200 as const;
export const MAX_RECORD_ID_LENGTH = 200 as const;

export type NullableString = string | null;

export interface CatalogRecord {
  id: string;
  adTitle: string;
  publication: string;
  dateDisplay: NullableString;
  dateSort: number | null;
  body: string;
  adId: NullableString;
  title: NullableString;
  author: NullableString;
  newspaper: NullableString;
  publisher: NullableString;
  eraYear: NullableString;
  month: NullableString;
  westernYear: number | null;
  newspaperImageFlag: NullableString;
  issueType: NullableString;
  page: NullableString;
  imageUrl: NullableString;
  imageUrl02: NullableString;
  sourceImageUrl: NullableString;
}

export interface SearchResult {
  id: string;
  adTitle: string;
  publication: string;
  dateDisplay: NullableString;
  body: string;
  author: NullableString;
  publisher: NullableString;
  imageUrl: NullableString;
}

export interface SearchPage {
  query: string;
  page: number;
  pageSize: typeof PAGE_SIZE;
  total: number;
  records: SearchResult[];
}

export type DatabaseErrorPhase = 'database' | 'wasm' | 'query';

export type DatabaseWorkerRequest =
  | {
      type: 'initialize';
      requestId: number;
      databaseUrl: string;
    }
  | {
      type: 'search';
      requestId: number;
      query: string;
      page: number;
    }
  | {
      type: 'count';
      requestId: number;
    }
  | {
      type: 'get-record';
      requestId: number;
      id: string;
    };

export type DatabaseWorkerResponse =
  | {
      type: 'initialized';
      requestId: number;
      total: number;
    }
  | {
      type: 'search-result';
      requestId: number;
      result: SearchPage;
    }
  | {
      type: 'count-result';
      requestId: number;
      total: number;
    }
  | {
      type: 'record-result';
      requestId: number;
      record: CatalogRecord | null;
    }
  | {
      type: 'error';
      requestId: number;
      phase: DatabaseErrorPhase;
      message: string;
    };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNullableString(value: unknown): value is NullableString {
  return value === null || typeof value === 'string';
}

function isNullableInteger(value: unknown): value is number | null {
  return value === null || (typeof value === 'number' && Number.isSafeInteger(value));
}

function isRequestId(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

function isPage(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isSafeInteger(value) &&
    value >= 1 &&
    value <= MAX_PAGE
  );
}

function isCatalogRecord(value: unknown): value is CatalogRecord {
  if (!isRecord(value)) return false;

  return (
    typeof value.id === 'string' &&
    value.id.length > 0 &&
    value.id.length <= MAX_RECORD_ID_LENGTH &&
    typeof value.adTitle === 'string' &&
    typeof value.publication === 'string' &&
    isNullableString(value.dateDisplay) &&
    isNullableInteger(value.dateSort) &&
    typeof value.body === 'string' &&
    isNullableString(value.adId) &&
    isNullableString(value.title) &&
    isNullableString(value.author) &&
    isNullableString(value.newspaper) &&
    isNullableString(value.publisher) &&
    isNullableString(value.eraYear) &&
    isNullableString(value.month) &&
    isNullableInteger(value.westernYear) &&
    isNullableString(value.newspaperImageFlag) &&
    isNullableString(value.issueType) &&
    isNullableString(value.page) &&
    isNullableString(value.imageUrl) &&
    isNullableString(value.imageUrl02) &&
    isNullableString(value.sourceImageUrl)
  );
}

function isSearchResult(value: unknown): value is SearchResult {
  if (!isRecord(value)) return false;

  return (
    typeof value.id === 'string' &&
    value.id.length > 0 &&
    typeof value.adTitle === 'string' &&
    typeof value.publication === 'string' &&
    isNullableString(value.dateDisplay) &&
    typeof value.body === 'string' &&
    isNullableString(value.author) &&
    isNullableString(value.publisher) &&
    isNullableString(value.imageUrl)
  );
}

export function isSearchPage(value: unknown): value is SearchPage {
  if (!isRecord(value) || !Array.isArray(value.records)) return false;

  return (
    typeof value.query === 'string' &&
    isPage(value.page) &&
    value.pageSize === PAGE_SIZE &&
    typeof value.total === 'number' &&
    Number.isSafeInteger(value.total) &&
    value.total >= 0 &&
    value.records.every(isSearchResult)
  );
}

export function isDatabaseWorkerRequest(value: unknown): value is DatabaseWorkerRequest {
  if (!isRecord(value) || !isRequestId(value.requestId) || typeof value.type !== 'string') {
    return false;
  }

  switch (value.type) {
    case 'initialize':
      return (
        typeof value.databaseUrl === 'string' &&
        value.databaseUrl.length > 0 &&
        value.databaseUrl.length <= 2_048
      );
    case 'search':
      return (
        typeof value.query === 'string' &&
        value.query.length <= MAX_SEARCH_QUERY_LENGTH &&
        isPage(value.page)
      );
    case 'count':
      return true;
    case 'get-record':
      return (
        typeof value.id === 'string' &&
        value.id.length > 0 &&
        value.id.length <= MAX_RECORD_ID_LENGTH
      );
    default:
      return false;
  }
}

export function isDatabaseWorkerResponse(value: unknown): value is DatabaseWorkerResponse {
  if (!isRecord(value) || !isRequestId(value.requestId) || typeof value.type !== 'string') {
    return false;
  }

  switch (value.type) {
    case 'initialized':
      return typeof value.total === 'number' && Number.isSafeInteger(value.total) && value.total >= 0;
    case 'search-result':
      return isSearchPage(value.result);
    case 'count-result':
      return typeof value.total === 'number' && Number.isSafeInteger(value.total) && value.total >= 0;
    case 'record-result':
      return value.record === null || isCatalogRecord(value.record);
    case 'error':
      return (
        (value.phase === 'database' || value.phase === 'wasm' || value.phase === 'query') &&
        typeof value.message === 'string' &&
        value.message.length > 0
      );
    default:
      return false;
  }
}

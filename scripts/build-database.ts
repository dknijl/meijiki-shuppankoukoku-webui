import { mkdir, readFile, rename, rm } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import Database from 'better-sqlite3';
import { parse } from 'csv-parse/sync';
import { MAX_RECORD_ID_LENGTH, type CatalogRecord } from '../src/lib/types.js';
import { buildSearchText } from '../src/lib/search.js';

export const CSV_HEADERS = [
  '個別広告ID',
  '広告書名',
  '掲載',
  '掲載年月日',
  '掲載年月日_sort',
  '本文',
  '広告ID',
  '書名',
  '著訳者',
  '新聞・雑誌',
  '書肆',
  '掲載年和暦',
  '掲載月',
  '西暦',
  '広告紙面画像',
  '発行区分',
  '掲載面',
  '個別広告画像番号',
  '個別広告画像番号02',
  '典拠画像URL',
] as const;

const DEFAULT_INPUT_PATH = 'sample.csv';
const DEFAULT_OUTPUT_PATH = 'public/data/catalog.sqlite';
const MAX_RECORD_SIZE = 16 * 1024 * 1024;

interface ParsedCsvRow {
  values: string[];
  line: number;
}

export interface BuildOptions {
  inputPath: string;
  outputPath?: string;
  warn?: (message: string) => void;
}

export interface BuildSummary {
  inputPath: string;
  outputPath: string;
  recordCount: number;
}

class CatalogInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CatalogInputError';
  }
}

function decodeUtf8(input: Buffer): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(input);
  } catch {
    throw new CatalogInputError('CSVをUTF-8として読み込めません。');
  }
}

function parseCsvRows(input: string): ParsedCsvRow[] {
  const lines: number[] = [];
  let values: string[][];

  try {
    values = parse(input, {
      bom: true,
      skip_empty_lines: true,
      max_record_size: MAX_RECORD_SIZE,
      relax_column_count: false,
      on_record(record, context) {
        lines.push(context.lines);
        return record;
      },
    });
  } catch (error: unknown) {
    const line = getCsvErrorLine(error);
    const location = line === undefined ? '' : `（${line}行目）`;
    throw new CatalogInputError(`CSVの形式が不正です${location}。`);
  }

  return values.map((row, index) => ({
    values: [...row],
    line: lines[index] ?? index + 1,
  }));
}

function getCsvErrorLine(error: unknown): number | undefined {
  if (typeof error !== 'object' || error === null || !('lines' in error)) return undefined;
  const line = error.lines;
  return typeof line === 'number' && Number.isSafeInteger(line) && line > 0 ? line : undefined;
}

function assertHeader(row: ParsedCsvRow): void {
  if (row.values.length !== CSV_HEADERS.length || !row.values.every((value, index) => value === CSV_HEADERS[index])) {
    throw new CatalogInputError(`CSVヘッダーが不一致です（${row.line}行目）。`);
  }
}

function parseInteger(value: string, fieldName: string, line: number): number | null {
  if (value === '') return null;
  const normalized = value.trim();
  if (!/^[+-]?\d+$/u.test(normalized)) {
    throw new CatalogInputError(`${fieldName}は整数で指定してください（${line}行目）。`);
  }

  const parsed = Number(normalized);
  if (!Number.isSafeInteger(parsed)) {
    throw new CatalogInputError(`${fieldName}の値が範囲外です（${line}行目）。`);
  }
  return parsed;
}

function mapRecord(row: ParsedCsvRow): CatalogRecord {
  if (row.values.length !== CSV_HEADERS.length) {
    throw new CatalogInputError(`列数が20列ではありません（${row.line}行目）。`);
  }

  const value = (index: number): string => row.values[index] ?? '';
  const id = value(0);
  if (id.trim() === '') throw new CatalogInputError(`個別広告IDが空です（${row.line}行目）。`);
  if (id.length > MAX_RECORD_ID_LENGTH) {
    throw new CatalogInputError(`個別広告IDが長すぎます（${row.line}行目）。`);
  }

  return {
    id,
    adTitle: value(1),
    publication: value(2),
    dateDisplay: value(3) || null,
    dateSort: parseInteger(value(4), '掲載年月日_sort', row.line),
    body: value(5),
    adId: value(6) || null,
    title: value(7) || null,
    author: value(8) || null,
    newspaper: value(9) || null,
    publisher: value(10) || null,
    eraYear: value(11) || null,
    month: value(12) || null,
    westernYear: parseInteger(value(13), '西暦', row.line),
    newspaperImageFlag: value(14) || null,
    issueType: value(15) || null,
    page: value(16) || null,
    imageUrl: value(17) || null,
    imageUrl02: value(18) || null,
    sourceImageUrl: value(19) || null,
  };
}

export function parseCatalogCsv(input: string, warn = console.warn): CatalogRecord[] {
  const rows = parseCsvRows(input);
  const header = rows[0];
  if (header === undefined) throw new CatalogInputError('CSVにヘッダーがありません。');
  assertHeader(header);

  const records: CatalogRecord[] = [];
  const seenIds = new Map<string, number>();

  for (const row of rows.slice(1)) {
    if (
      row.values.length === CSV_HEADERS.length &&
      row.values.every((value, index) => value === CSV_HEADERS[index])
    ) {
      warn(`再掲ヘッダーを読み飛ばしました（${row.line}行目）。`);
      continue;
    }
    if (row.values[0] === CSV_HEADERS[0]) {
      throw new CatalogInputError(`CSVヘッダーが不一致です（${row.line}行目）。`);
    }

    const record = mapRecord(row);
    const firstLine = seenIds.get(record.id);
    if (firstLine !== undefined) {
      throw new CatalogInputError(
        `個別広告IDが重複しています（${row.line}行目、最初は${firstLine}行目）。`,
      );
    }
    seenIds.set(record.id, row.line);
    records.push(record);
  }

  return records;
}

function createSchema(database: Database.Database): void {
  database.pragma('journal_mode = DELETE');
  database.exec(`
    CREATE TABLE records (
      id TEXT PRIMARY KEY,
      ad_title TEXT NOT NULL,
      publication TEXT NOT NULL,
      date_display TEXT,
      date_sort INTEGER,
      body TEXT NOT NULL,
      ad_id TEXT,
      title TEXT,
      author TEXT,
      newspaper TEXT,
      publisher TEXT,
      era_year TEXT,
      month TEXT,
      western_year INTEGER,
      newspaper_image_flag TEXT,
      issue_type TEXT,
      page TEXT,
      image_url TEXT,
      image_url_02 TEXT,
      source_image_url TEXT,
      search_text TEXT NOT NULL
    );

    CREATE INDEX records_date_sort_id ON records (date_sort DESC, id ASC);

    CREATE VIRTUAL TABLE records_fts USING fts5(
      id UNINDEXED,
      search_text,
      tokenize = 'trigram'
    );
  `);
}

function insertRecords(database: Database.Database, records: CatalogRecord[]): void {
  const insertRecord = database.prepare(`
    INSERT INTO records (
      id, ad_title, publication, date_display, date_sort, body, ad_id, title,
      author, newspaper, publisher, era_year, month, western_year,
      newspaper_image_flag, issue_type, page, image_url, image_url_02,
      source_image_url, search_text
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertFts = database.prepare(
    'INSERT INTO records_fts (id, search_text) VALUES (?, ?)',
  );

  database.exec('BEGIN');
  try {
    for (const record of records) {
      const searchText = buildSearchText(record);
      insertRecord.run(
        record.id,
        record.adTitle,
        record.publication,
        record.dateDisplay,
        record.dateSort,
        record.body,
        record.adId,
        record.title,
        record.author,
        record.newspaper,
        record.publisher,
        record.eraYear,
        record.month,
        record.westernYear,
        record.newspaperImageFlag,
        record.issueType,
        record.page,
        record.imageUrl,
        record.imageUrl02,
        record.sourceImageUrl,
        searchText,
      );
      insertFts.run(record.id, searchText);
    }
    database.exec('COMMIT');
  } catch (error: unknown) {
    try {
      database.exec('ROLLBACK');
    } catch {
      // The original insertion error is the useful failure for the caller.
    }
    throw error;
  }
}

function readInteger(value: unknown, fieldName: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    throw new Error(`生成したSQLiteの${fieldName}が不正です。`);
  }
  return value;
}

export function validateDatabase(database: Database.Database, expectedCount: number): void {
  const integrity = database.prepare('PRAGMA integrity_check').pluck().get();
  if (integrity !== 'ok') throw new Error('SQLite integrity_checkに失敗しました。');

  const recordCount = readInteger(
    database.prepare('SELECT COUNT(*) FROM records').pluck().get(),
    'レコード件数',
  );
  const ftsCount = readInteger(
    database.prepare('SELECT COUNT(*) FROM records_fts').pluck().get(),
    'FTS件数',
  );
  if (recordCount !== expectedCount || ftsCount !== expectedCount || recordCount !== ftsCount) {
    throw new Error(
      `SQLiteの件数が一致しません（records=${recordCount}, records_fts=${ftsCount}, expected=${expectedCount}）。`,
    );
  }

  database.prepare('SELECT id FROM records_fts WHERE records_fts MATCH ? LIMIT 1').all('"abc"');
}

async function makeTemporaryPath(outputPath: string): Promise<string> {
  const suffix = `${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return `${outputPath}.tmp-${suffix}`;
}

export async function buildDatabase(options: BuildOptions): Promise<BuildSummary> {
  const inputPath = resolve(options.inputPath);
  const outputPath = resolve(options.outputPath ?? DEFAULT_OUTPUT_PATH);
  const input = decodeUtf8(await readFile(inputPath));
  const records = parseCatalogCsv(input, options.warn ?? console.warn);

  await mkdir(dirname(outputPath), { recursive: true });
  const temporaryPath = await makeTemporaryPath(outputPath);
  let database: Database.Database | undefined;

  try {
    database = new Database(temporaryPath);
    createSchema(database);
    insertRecords(database, records);
    validateDatabase(database, records.length);
    database.close();
    database = undefined;
    await rename(temporaryPath, outputPath);
    return { inputPath, outputPath, recordCount: records.length };
  } catch (error: unknown) {
    if (database?.open) database.close();
    await rm(temporaryPath, { force: true });
    throw error;
  }
}

interface CliOptions {
  inputPath: string;
  outputPath: string;
}

function parseCliOptions(args: string[], environment: NodeJS.ProcessEnv): CliOptions {
  let inputPath = environment.CATALOG_CSV ?? DEFAULT_INPUT_PATH;
  let outputPath = DEFAULT_OUTPUT_PATH;

  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index];
    if (argument === '--input' || argument === '--output') {
      const value = args[index + 1];
      if (value === undefined || value.startsWith('--')) {
        throw new Error(`${argument}にはパスが必要です。`);
      }
      if (argument === '--input') inputPath = value;
      else outputPath = value;
      index += 1;
      continue;
    }
    if (argument?.startsWith('--input=')) {
      inputPath = argument.slice('--input='.length);
      continue;
    }
    if (argument?.startsWith('--output=')) {
      outputPath = argument.slice('--output='.length);
      continue;
    }
    if (argument === '--help') {
      throw new Error('使い方: npm run db:build -- [--input path] [--output path]');
    }
    throw new Error(`不明なオプションです: ${argument ?? ''}`);
  }

  return { inputPath, outputPath };
}

async function main(): Promise<void> {
  const options = parseCliOptions(process.argv.slice(2), process.env);
  const summary = await buildDatabase(options);
  console.log(`${summary.recordCount}件のSQLiteデータベースを生成しました: ${summary.outputPath}`);
}

const entryPath = process.argv[1];
if (entryPath !== undefined && import.meta.url === pathToFileURL(resolve(entryPath)).href) {
  main().catch((error: unknown) => {
    const message = error instanceof Error ? error.message : 'データベース生成に失敗しました。';
    console.error(message);
    process.exitCode = 1;
  });
}

import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import Database from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vitest';
import {
  buildDatabase,
  CSV_HEADERS,
  parseCatalogCsv,
} from '../scripts/build-database.js';
import { buildSearchWhere } from '../src/lib/search.js';

const samplePath = join(process.cwd(), 'sample.csv');
let temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(temporaryDirectories.map((directory) => rm(directory, { recursive: true, force: true })));
  temporaryDirectories = [];
});

function makeRow(overrides: Record<number, string> = {}): string[] {
  const row = Array.from({ length: CSV_HEADERS.length }, () => '');
  row[0] = 'IA_TEST';
  row[1] = 'テスト広告';
  row[2] = 'テスト新聞';
  row[3] = '明治1年1月1日';
  row[4] = '18680101';
  row[5] = '本文<BR>二行目';
  row[13] = '1868';
  for (const [index, value] of Object.entries(overrides)) row[Number(index)] = value;
  return row;
}

function csvCell(value: string): string {
  return /[",\r\n]/u.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
}

function makeCsv(rows: string[][]): string {
  return [CSV_HEADERS.join(','), ...rows.map((row) => row.map(csvCell).join(','))].join('\n');
}

async function createTemporaryDirectory(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'meijiki-shuppan-'));
  temporaryDirectories.push(directory);
  return directory;
}

describe('catalog CSV import', () => {
  it('imports the sample without changing display text or image source mapping', async () => {
    const input = await readFile(samplePath, 'utf8');
    const warnings: string[] = [];
    const records = parseCatalogCsv(input, (message) => warnings.push(message));

    expect(records).toHaveLength(39);
    expect(warnings).toEqual(['再掲ヘッダーを読み飛ばしました（22行目）。']);
    expect(records[0]).toMatchObject({
      id: 'IA0005058',
      body: expect.stringContaining('<BR>'),
      imageUrl: 'http://base1.nijl.ac.jp/~meiji_pa/padb/eiri-jiyu/m16/eiri-jiyu_m160111-02.jpg',
    });
    expect(records[20]).toMatchObject({ id: 'IA0000002', imageUrl: null });
  });

  it('preserves quoted commas, empty cells, and Japanese text', () => {
    const [record] = parseCatalogCsv(
      makeCsv([makeRow({ 7: '書名, 第一巻', 8: '著者「甲」', 9: '' })]),
      () => undefined,
    );

    expect(record).toMatchObject({ title: '書名, 第一巻', author: '著者「甲」', newspaper: null });
  });

  it('rejects malformed rows with their source line', () => {
    expect(() => parseCatalogCsv(`${CSV_HEADERS.join(',')}\nonly-one-field`)).toThrow('2行目');
    const wrongHeaders = CSV_HEADERS.map((header, index) => (index === 0 ? 'wrong-header' : header));
    expect(() => parseCatalogCsv(`${wrongHeaders.join(',')}\n${makeRow().join(',')}`)).toThrow('1行目');
    expect(() => parseCatalogCsv(makeCsv([makeRow({ 0: '' })]))).toThrow('個別広告IDが空');
    expect(() => parseCatalogCsv(makeCsv([makeRow(), makeRow()]))).toThrow('重複');
  });

  it('atomically writes a validated database and verifies FTS5', async () => {
    const directory = await createTemporaryDirectory();
    const outputPath = join(directory, 'data', 'catalog.sqlite');
    const summary = await buildDatabase({ inputPath: samplePath, outputPath, warn: () => undefined });

    expect(summary.recordCount).toBe(39);
    const database = new Database(outputPath);
    try {
      expect(database.prepare('SELECT COUNT(*) FROM records').pluck().get()).toBe(39);
      expect(database.prepare('SELECT COUNT(*) FROM records_fts').pluck().get()).toBe(39);
      expect(database.prepare('PRAGMA integrity_check').pluck().get()).toBe('ok');
      expect(
        database.prepare('SELECT COUNT(*) FROM records_fts WHERE records_fts MATCH ?').pluck().get('"西洋血潮"'),
      ).toBe(2);
      const longTerm = buildSearchWhere('西洋血潮');
      expect(database.prepare(`SELECT id FROM records AS r ${longTerm.where}`).all(...longTerm.bind)).toHaveLength(2);
      const shortTerm = buildSearchWhere('仏国');
      expect(database.prepare(`SELECT id FROM records AS r ${shortTerm.where}`).all(...shortTerm.bind).length).toBeGreaterThan(0);
      const hostileTerm = buildSearchWhere('" OR 1=1 --');
      expect(database.prepare(`SELECT id FROM records AS r ${hostileTerm.where}`).all(...hostileTerm.bind).length).toBeLessThanOrEqual(39);
      expect(database.prepare('SELECT image_url FROM records WHERE id = ?').pluck().get('IA0005058')).toContain('.jpg');
      expect(database.prepare('PRAGMA journal_mode').pluck().get()).toBe('delete');
    } finally {
      database.close();
    }
  });

  it('does not replace an existing database when input validation fails', async () => {
    const directory = await createTemporaryDirectory();
    const outputPath = join(directory, 'catalog.sqlite');
    await buildDatabase({ inputPath: samplePath, outputPath, warn: () => undefined });
    const before = await readFile(outputPath);
    const invalidPath = join(directory, 'invalid.csv');
    await writeFile(invalidPath, `${CSV_HEADERS.join(',')}\n${makeRow({ 0: '' }).join(',')}`, 'utf8');

    await expect(buildDatabase({ inputPath: invalidPath, outputPath, warn: () => undefined })).rejects.toThrow(
      '個別広告IDが空',
    );
    expect(await readFile(outputPath)).toEqual(before);
  });
});

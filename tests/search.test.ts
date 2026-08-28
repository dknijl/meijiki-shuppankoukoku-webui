import { describe, expect, it } from 'vitest';
import {
  buildSearchWhere,
  buildSearchText,
  isTrigramSearchTerm,
  makeExcerpt,
  normalizeSearchText,
  splitSearchTerms,
  toDisplayText,
  toFtsPhrase,
} from '../src/lib/search.js';
import type { CatalogRecord } from '../src/lib/types.js';

const record: CatalogRecord = {
  id: 'IA_TEST',
  adTitle: 'ＡＢＣ広告',
  publication: '新聞',
  dateDisplay: '明治1年',
  dateSort: 18680101,
  body: '本文<BR>二行目',
  adId: 'AD_TEST',
  title: '書名',
  author: '著者',
  newspaper: '掲載紙',
  publisher: '書肆',
  eraYear: '明治1',
  month: '01',
  westernYear: 1868,
  newspaperImageFlag: '有',
  issueType: null,
  page: '1',
  imageUrl: null,
  imageUrl02: null,
  sourceImageUrl: null,
};

describe('search normalization', () => {
  it('normalizes only search/display projections and turns BR into line breaks', () => {
    expect(normalizeSearchText('ＡＢＣ<BR>ＤＥＦ')).toBe('ABC\nDEF');
    expect(toDisplayText('ＡＢＣ<BR>ＤＥＦ')).toBe('ＡＢＣ\nＤＥＦ');
    expect(buildSearchText(record)).toContain('ABC広告');
    expect(buildSearchText(record)).toContain('本文\n二行目');
    expect(record.body).toBe('本文<BR>二行目');
  });

  it('splits AND terms and selects trigram versus short-term search', () => {
    expect(splitSearchTerms(' ＡＢＣ  本文 ')).toEqual(['ABC', '本文']);
    expect(isTrigramSearchTerm('ABC')).toBe(true);
    expect(isTrigramSearchTerm('本')).toBe(false);
    expect(isTrigramSearchTerm('二\u0000行')).toBe(false);

    expect(buildSearchWhere('西洋血潮 革命')).toEqual({
      where:
        'WHERE r.id IN (SELECT f.id FROM records_fts AS f WHERE records_fts MATCH ?) AND instr(r.search_text, ?) > 0',
      bind: ['"西洋血潮"', '革命'],
    });
    expect(buildSearchWhere('本').where).toBe('WHERE instr(r.search_text, ?) > 0');
  });

  it('quotes FTS input instead of concatenating SQLite syntax', () => {
    expect(toFtsPhrase('a" OR *')).toBe('"a"" OR *"');
  });

  it('creates a bounded readable excerpt', () => {
    expect(makeExcerpt('一<BR>二')).toBe('一 二');
    expect(makeExcerpt('あいうえお', 3)).toBe('あいう…');
  });
});

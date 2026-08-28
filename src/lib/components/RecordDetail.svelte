<script lang="ts">
  import { searchHash } from '../router.js';
  import { toDisplayText } from '../search.js';
  import { validateImageUrl, type ImageValidation } from '../images.js';
  import type { CatalogRecord } from '../types.js';

  export let record: CatalogRecord;
  export let returnQuery = '';
  export let returnPage = 1;

  let imageFailed = false;

  $: image = imageState(record.imageUrl);
  $: fields = [
    { label: '個別広告ID', value: record.id, kind: 'text' },
    { label: '広告書名', value: record.adTitle, kind: 'text' },
    { label: '掲載', value: record.publication, kind: 'text' },
    { label: '掲載年月日', value: record.dateDisplay, kind: 'text' },
    { label: '掲載年月日_sort', value: record.dateSort === null ? null : String(record.dateSort), kind: 'text' },
    { label: '本文', value: record.body, kind: 'body' },
    { label: '広告ID', value: record.adId, kind: 'text' },
    { label: '書名', value: record.title, kind: 'text' },
    { label: '著訳者', value: record.author, kind: 'text' },
    { label: '新聞・雑誌', value: record.newspaper, kind: 'text' },
    { label: '書肆', value: record.publisher, kind: 'text' },
    { label: '掲載年和暦', value: record.eraYear, kind: 'text' },
    { label: '掲載月', value: record.month, kind: 'text' },
    { label: '西暦', value: record.westernYear === null ? null : String(record.westernYear), kind: 'text' },
    { label: '広告紙面画像', value: record.newspaperImageFlag, kind: 'text' },
    { label: '発行区分', value: record.issueType, kind: 'text' },
    { label: '掲載面', value: record.page, kind: 'text' },
    { label: '個別広告画像番号', value: record.imageUrl, kind: 'text' },
    { label: '個別広告画像番号02', value: record.imageUrl02, kind: 'text' },
    { label: '典拠画像URL', value: record.sourceImageUrl, kind: 'text' },
  ];

  function imageState(value: string | null): ImageValidation {
    return validateImageUrl(value);
  }

  function bodyLines(value: string): string[] {
    return toDisplayText(value).split('\n');
  }

  function displayValue(value: string | null): string {
    return value === null || value === '' ? '記録なし' : value;
  }
</script>

<article class="record-detail">
  <a class="back-link" href={searchHash(returnQuery, returnPage)}>← 検索結果へ戻る</a>
  <header class="detail-header">
    <p class="eyebrow">明治期出版広告 / RECORD</p>
    <h1>{record.adTitle || '（広告書名なし）'}</h1>
    <p class="detail-subtitle">{record.publication}{record.dateDisplay ? ` / ${record.dateDisplay}` : ''}</p>
  </header>

  {#if image.kind === 'valid' && !imageFailed}
    <section class="detail-image-section" aria-labelledby="detail-image-heading">
      <h2 id="detail-image-heading">広告画像</h2>
      <figure class="detail-image-figure">
        <img src={image.url} alt={`${record.adTitle}の広告画像`} onerror={() => (imageFailed = true)} />
        <figcaption><a href={image.url} target="_blank" rel="noreferrer">元画像を開く</a></figcaption>
      </figure>
    </section>
  {:else if image.kind === 'invalid'}
    <section class="detail-image-section detail-image-warning" aria-labelledby="detail-image-warning-heading">
      <h2 id="detail-image-warning-heading">広告画像</h2>
      <p>{image.message}</p>
      <p class="image-source-text">{record.imageUrl}</p>
    </section>
  {:else if imageFailed}
    <section class="detail-image-section detail-image-warning" aria-labelledby="detail-image-failed-heading">
      <h2 id="detail-image-failed-heading">広告画像</h2>
      <p>画像を読み込めませんでした。元画像リンクから再度確認できます。</p>
      {#if record.imageUrl}
        <a href={record.imageUrl} target="_blank" rel="noreferrer">元画像を開く</a>
      {/if}
    </section>
  {/if}

  <dl class="record-fields">
    {#each fields as field}
      <div class:field-body={field.kind === 'body'} class="record-field">
        <dt>{field.label}</dt>
        <dd>
          {#if field.kind === 'body'}
            <div class="record-body">
              {#each bodyLines(field.value ?? '') as line}
                <span>{line}</span>
                <br />
              {/each}
            </div>
          {:else}
            {displayValue(field.value)}
          {/if}
        </dd>
      </div>
    {/each}
  </dl>
</article>

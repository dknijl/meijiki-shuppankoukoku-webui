<script lang="ts">
  import { recordHash } from '../router.js';
  import { makeExcerpt } from '../search.js';
  import { validateImageUrl, type ImageValidation } from '../images.js';
  import type { SearchResult } from '../types.js';

  export let records: SearchResult[] = [];
  export let query = '';
  export let page = 1;

  let failedImages: string[] = [];

  $: failedImages = failedImages.filter((id) => records.some((record) => record.id === id));

  function imageState(value: string | null): ImageValidation {
    return validateImageUrl(value);
  }

  function hasFailedImage(id: string): boolean {
    return failedImages.includes(id);
  }

  function markImageFailed(id: string): void {
    if (!hasFailedImage(id)) failedImages = [...failedImages, id];
  }
</script>

<ol class="result-list" aria-label="検索結果">
  {#each records as record (record.id)}
    {@const image = imageState(record.imageUrl)}
    <li class="result-item">
      <article class="result-card">
        <div class:result-no-image={image.kind === 'none'} class="result-image-column">
          {#if image.kind === 'valid' && !hasFailedImage(record.id)}
            <img
              class="result-image"
              src={image.url}
              alt={`${record.adTitle}の広告画像`}
              loading="lazy"
              onerror={() => markImageFailed(record.id)}
            />
          {:else if image.kind === 'invalid'}
            <p class="image-message image-message-error">{image.message}</p>
          {:else if hasFailedImage(record.id)}
            <div class="image-message image-message-error">
              <span>画像を読み込めません。</span>
              {#if record.imageUrl}
                <a href={record.imageUrl} target="_blank" rel="noreferrer">元画像を開く</a>
              {/if}
            </div>
          {:else}
            <span class="image-unavailable">画像なし</span>
          {/if}
        </div>
        <div class="result-content">
          <p class="result-kicker">{record.publication}{record.dateDisplay ? ` / ${record.dateDisplay}` : ''}</p>
          <h2 class="result-title">
            <a href={recordHash(record.id, query, page)}>{record.adTitle || '（広告書名なし）'}</a>
          </h2>
          <p class="result-id">個別広告ID: <a href={recordHash(record.id, query, page)}>{record.id}</a></p>
          {#if record.author}
            <p class="result-meta"><span>著訳者</span>{record.author}</p>
          {/if}
          {#if record.publisher}
            <p class="result-meta"><span>書肆</span>{record.publisher}</p>
          {/if}
          <p class="result-excerpt">{makeExcerpt(record.body)}</p>
        </div>
      </article>
    </li>
  {/each}
</ol>

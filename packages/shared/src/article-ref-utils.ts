/**
 * In-body “see also” block. Stored HTML keeps only the target id and flags.
 * One or more references sit in `cp-article-refs`: a rule above the stack and
 * a rule below it, with no rule between the articles.
 */

export const ARTICLE_REFERENCE_LABEL = 'VEZI ȘI';
export const ARTICLE_REFERENCE_CLASS = 'cp-article-ref';
export const ARTICLE_REFERENCE_GROUP_CLASS = 'cp-article-refs';

export interface ArticleReferenceTarget {
  title: string;
  href: string;
  imageUrl: string | null;
}

interface StoredArticleReference {
  postId: string;
  showImage: boolean;
  /** When false, the block shows only the article title. */
  showLabel: boolean;
  start: number;
  end: number;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function readAttr(tag: string, name: string): string | null {
  const re = new RegExp(`${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, 'i');
  const match = re.exec(tag);
  return match ? (match[2] ?? match[3] ?? null) : null;
}

function findStoredArticleReferences(html: string): StoredArticleReference[] {
  if (!html.includes(ARTICLE_REFERENCE_CLASS)) return [];
  const re = /<div\b([^>]*\bcp-article-ref\b[^>]*)>\s*<\/div>/gi;
  const found: StoredArticleReference[] = [];
  for (const match of html.matchAll(re)) {
    if (match.index == null) continue;
    const postId = readAttr(match[1] ?? '', 'data-post-id')?.trim() ?? '';
    if (!postId) continue;
    found.push({
      postId,
      showImage: readAttr(match[1] ?? '', 'data-show-image') === 'true',
      showLabel: readAttr(match[1] ?? '', 'data-show-label') !== 'false',
      start: match.index,
      end: match.index + match[0].length,
    });
  }
  return found;
}

export function listArticleReferenceIds(html: string): string[] {
  const ids: string[] = [];
  for (const ref of findStoredArticleReferences(html)) {
    if (!ids.includes(ref.postId)) ids.push(ref.postId);
  }
  return ids;
}

export function renderArticleReferenceHtml(
  postId: string,
  showImage: boolean,
  target: ArticleReferenceTarget | null,
  showLabel = true,
): string {
  const title = target?.title.trim() ?? '';
  const image =
    showImage && title && target?.imageUrl
      ? `<img class="cp-article-ref-image" src="${escapeHtml(target.imageUrl)}" alt="" />`
      : '';
  const label = showLabel
    ? `<span class="cp-article-ref-label">${ARTICLE_REFERENCE_LABEL} : </span>`
    : '';
  const withImage = image ? ' cp-article-ref-with-image' : '';
  const body = title
    ? `<a class="cp-article-ref-hit" href="${escapeHtml(target?.href || '#')}">${image}<span class="cp-article-ref-line">${label}<span class="cp-article-ref-title">${escapeHtml(title)}</span></span></a>`
    : `<span class="cp-article-ref-missing">Articol indisponibil</span>`;
  return (
    `<div class="${ARTICLE_REFERENCE_CLASS}${withImage} not-prose" data-post-id="${escapeHtml(postId)}" data-show-image="${showImage ? 'true' : 'false'}" data-show-label="${showLabel ? 'true' : 'false'}">` +
    `${body}</div>`
  );
}

/** Replace empty reference placeholders with the current title, link, and hero image. */
export function applyArticleReferences(
  html: string,
  resolve: (postId: string) => ArticleReferenceTarget | null,
): string {
  const refs = findStoredArticleReferences(html);
  if (refs.length === 0) return html;
  let output = '';
  let cursor = 0;
  for (const ref of refs) {
    output += html.slice(cursor, ref.start);
    output += renderArticleReferenceHtml(
      ref.postId,
      ref.showImage,
      resolve(ref.postId),
      ref.showLabel,
    );
    cursor = ref.end;
  }
  output += html.slice(cursor);
  return output;
}

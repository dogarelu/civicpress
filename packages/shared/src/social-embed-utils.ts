export type SocialPostProvider = 'x' | 'facebook';

export interface SocialPostEmbed {
  provider: SocialPostProvider;
  /** Normalized https URL of the post. */
  url: string;
  /** Official iframe URL that renders the post preview. */
  embedUrl: string;
}

/** Fallback plugin width before the article column is measured. Display size is 40%, like a small photo. */
export const FACEBOOK_EMBED_WIDTH = 500;
const EMBED_WIDTH = String(FACEBOOK_EMBED_WIDTH);
const MIN_EMBED_HEIGHT = 120;
const MAX_EMBED_HEIGHT = 3000;

const X_STATUS_RE = /^(?:\/i\/web\/status|\/i\/status|\/[A-Za-z0-9_.]{1,50}\/status(?:es)?)\/(\d+)/;

function tidyUrl(url: URL): void {
  url.hash = '';
  url.protocol = 'https:';
  if (url.pathname.length > 1) url.pathname = url.pathname.replace(/\/+$/, '');
  for (const key of [...url.searchParams.keys()]) {
    if (key === 'fbclid' || key.toLowerCase().startsWith('utm_')) url.searchParams.delete(key);
  }
}

function bareHost(hostname: string): string {
  return hostname.toLowerCase().replace(/^(www|mobile|m|web|mbasic)\./, '');
}

function hostIs(hostname: string, root: string): boolean {
  const host = hostname.toLowerCase();
  return host === root || host.endsWith(`.${root}`);
}

function isXHost(hostname: string): boolean {
  const host = bareHost(hostname);
  return host === 'x.com' || host === 'twitter.com' || host === 'platform.twitter.com';
}

function isFacebookHost(hostname: string): boolean {
  const host = bareHost(hostname);
  return host === 'facebook.com' || host === 'fb.com' || host === 'fb.watch';
}

function isStatusId(value: string | null | undefined): value is string {
  return !!value && /^\d{1,25}$/.test(value);
}

function isFacebookId(value: string | null | undefined): value is string {
  return !!value && value.length >= 3 && /^[\w.-]+$/.test(value);
}

function xEmbed(id: string): SocialPostEmbed {
  const params = new URLSearchParams({ id, dnt: 'true', lang: 'ro', theme: 'light' });
  return {
    provider: 'x',
    url: `https://x.com/i/status/${id}`,
    embedUrl: `https://platform.twitter.com/embed/Tweet.html?${params.toString()}`,
  };
}

function parseXPost(url: URL): SocialPostEmbed | null {
  if (!isXHost(url.hostname)) return null;
  const host = bareHost(url.hostname);
  if (host === 'platform.twitter.com') {
    const id = url.searchParams.get('id');
    return isStatusId(id) ? xEmbed(id) : null;
  }
  const path = url.pathname.replace(/\/+$/, '') || '/';
  const match = X_STATUS_RE.exec(path);
  const id = match?.[1];
  return isStatusId(id) ? xEmbed(id) : null;
}

function segmentAfter(path: string, marker: string): string | null {
  const index = path.indexOf(marker);
  if (index === -1) return null;
  const id = path.slice(index + marker.length).split('/')[0];
  return id || null;
}

type FacebookKind = 'post' | 'video';

function classifyFacebook(url: URL): FacebookKind | null {
  const host = bareHost(url.hostname);
  if (host === 'fb.watch') {
    const id = url.pathname.split('/').filter(Boolean)[0];
    return isFacebookId(id) ? 'video' : null;
  }
  if (host !== 'facebook.com' && host !== 'fb.com') return null;

  const path = url.pathname.replace(/\/+$/, '') || '/';
  if (
    path === '/' ||
    path === '/home.php' ||
    path === '/login' ||
    path === '/login.php' ||
    path.startsWith('/sharer') ||
    path.startsWith('/share.php') ||
    path.startsWith('/dialog/') ||
    path.startsWith('/plugins/')
  ) {
    return null;
  }

  if (path === '/watch' || path.startsWith('/watch/')) {
    return isFacebookId(url.searchParams.get('v')) ? 'video' : null;
  }
  if (path === '/permalink.php' || path === '/story.php') {
    return isFacebookId(url.searchParams.get('story_fbid')) ? 'post' : null;
  }
  if (path === '/photo.php' || path === '/photo') {
    return isFacebookId(url.searchParams.get('fbid')) ? 'post' : null;
  }

  const share = /^\/share\/([pvr])\/([^/]+)$/.exec(path);
  if (share) {
    if (!isFacebookId(share[2])) return null;
    return share[1] === 'p' ? 'post' : 'video';
  }

  const reel = segmentAfter(path, '/reel/') || segmentAfter(path, '/reels/');
  if (isFacebookId(reel)) return 'video';
  const video = segmentAfter(path, '/videos/');
  if (isFacebookId(video)) return 'video';
  const post =
    segmentAfter(path, '/posts/') ||
    segmentAfter(path, '/permalink/') ||
    segmentAfter(path, '/activity/');
  if (isFacebookId(post)) return 'post';
  if (path.includes('/photos/') && segmentAfter(path, '/photos/')) return 'post';
  return null;
}

function facebookCanonical(url: URL): string {
  const canonical = new URL(url.href);
  tidyUrl(canonical);
  if (bareHost(canonical.hostname) !== 'fb.watch') canonical.hostname = 'www.facebook.com';
  return canonical.toString();
}

function parseFacebookPost(url: URL): SocialPostEmbed | null {
  if (!isFacebookHost(url.hostname)) return null;
  const host = bareHost(url.hostname);
  if (host === 'facebook.com' || host === 'fb.com') {
    const path = url.pathname.replace(/\/+$/, '') || '/';
    if (path === '/plugins/post.php' || path === '/plugins/video.php') {
      const href = url.searchParams.get('href');
      if (!href || href.includes('/plugins/')) return null;
      return parseSocialPostUrl(href);
    }
  }
  const kind = classifyFacebook(url);
  if (!kind) return null;
  const href = facebookCanonical(url);
  const params = new URLSearchParams({
    href,
    show_text: 'true',
    width: EMBED_WIDTH,
    locale: 'ro_RO',
  });
  const plugin = kind === 'video' ? 'video' : 'post';
  return {
    provider: 'facebook',
    url: href,
    embedUrl: `https://www.facebook.com/plugins/${plugin}.php?${params.toString()}`,
  };
}

/**
 * A single X or Facebook post URL. Profile, homepage, and share-dialog links are ignored.
 * The returned embed URL is always built from the parsed post, never taken from the input.
 */
export function parseSocialPostUrl(input: string): SocialPostEmbed | null {
  let raw = input
    .replace(/\u200b/g, '')
    .replace(/\u200c/g, '')
    .replace(/\u200d/g, '')
    .replace(/\ufeff/g, '')
    .trim();
  if (raw.startsWith('<') && raw.endsWith('>')) raw = raw.slice(1, -1).trim();
  raw = raw.replace(/[)\].,;!?>]+$/g, '');
  if (!raw || /\s/.test(raw)) return null;
  if (!/^https?:\/\//i.test(raw)) {
    if (
      /^(?:www\.|m\.|mobile\.|web\.)?(?:x\.com|twitter\.com|facebook\.com|fb\.com|fb\.watch)\//i.test(
        raw,
      )
    ) {
      raw = `https://${raw}`;
    }
  }
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  tidyUrl(url);
  return parseXPost(url) ?? parseFacebookPost(url);
}

function readHeight(value: unknown): number | null {
  const height =
    typeof value === 'number'
      ? value
      : typeof value === 'string' && value.trim() !== ''
        ? Number(value)
        : NaN;
  if (!Number.isFinite(height)) return null;
  const rounded = Math.round(height);
  if (rounded < MIN_EMBED_HEIGHT || rounded > MAX_EMBED_HEIGHT) return null;
  return rounded;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

export function isSocialEmbedOrigin(origin: string): boolean {
  let hostname: string;
  try {
    hostname = new URL(origin).hostname;
  } catch {
    return false;
  }
  return (
    hostIs(hostname, 'twitter.com') || hostIs(hostname, 'x.com') || hostIs(hostname, 'facebook.com')
  );
}

function heightFromResizeQuery(payload: string): number | null {
  if (!payload.includes('type=resize') || !payload.includes('height=')) return null;
  const params = new URLSearchParams(payload);
  if (params.get('type') !== 'resize') return null;
  return readHeight(params.get('height'));
}

/** Height reported by an official X or Facebook embed iframe, or null. */
export function socialEmbedHeightFromMessage(origin: string, data: unknown): number | null {
  if (!isSocialEmbedOrigin(origin)) return null;
  let payload = data;
  if (typeof payload === 'string') {
    const trimmed = payload.trim();
    const fromQuery = heightFromResizeQuery(trimmed);
    if (fromQuery != null) return fromQuery;
    if (!trimmed.startsWith('{')) return null;
    try {
      payload = JSON.parse(trimmed) as unknown;
    } catch {
      return null;
    }
  }
  const record = asRecord(payload);
  if (!record) return null;

  const twitter = asRecord(record['twttr.embed']);
  if (twitter) {
    const method = String(twitter['method'] ?? '');
    if (method === 'twttr.private.resize' || method.endsWith('.resize')) {
      const params = twitter['params'];
      const first = Array.isArray(params) ? asRecord(params[0]) : null;
      return first ? readHeight(first['height']) : null;
    }
  }

  const type = String(record['type'] ?? record['event'] ?? record['action'] ?? '');
  if (type === 'resize') return readHeight(record['height']);
  return null;
}

function withPluginWidth(src: string, width: string): string {
  const encoded = src.includes('&amp;');
  const raw = encoded ? src.replace(/&amp;/g, '&') : src;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return src;
  }
  if (url.searchParams.get('width') === width) return src;
  url.searchParams.set('width', width);
  const next = url.toString();
  return encoded ? next.replace(/&/g, '&amp;') : next;
}

/**
 * Facebook lays the post out at the `width` query param. Already published
 * articles keep the width they were saved with, so display rewrites it.
 */
export function applyFacebookEmbedWidth(html: string, width = FACEBOOK_EMBED_WIDTH): string {
  if (!html.includes('facebook.com/plugins/')) return html;
  const px = String(width);
  return html.replace(/<iframe\b[^>]*>/gi, (tag) => {
    if (!/facebook\.com\/plugins\/(?:post|video)\.php/i.test(tag)) return tag;
    return tag
      .replace(/https:\/\/www\.facebook\.com\/plugins\/(?:post|video)\.php\?[^"']*/i, (src) =>
        withPluginWidth(src, px),
      )
      .replace(/\bwidth="[^"]*"/i, `width="${px}"`)
      .replace(/width:\s*\d+px/i, `width:${px}px`);
  });
}

const RESIZE_FLAG = '__cpSocialEmbedResize';

/**
 * Listen for official embed resize messages and set the matching iframe height.
 * Pass `window`. Safe to call more than once.
 */
export function installSocialEmbedResize(target: unknown): () => void {
  if (typeof target !== 'object' || target == null) return () => undefined;
  const host = target as {
    document?: { querySelectorAll?: (selector: string) => ArrayLike<unknown> };
    addEventListener?: (
      type: string,
      listener: (event: { origin: string; data: unknown; source: unknown }) => void,
    ) => void;
    removeEventListener?: (
      type: string,
      listener: (event: { origin: string; data: unknown; source: unknown }) => void,
    ) => void;
  };
  const flagged = target as Record<string, unknown>;
  if (flagged[RESIZE_FLAG]) return () => undefined;
  if (
    typeof host.addEventListener !== 'function' ||
    typeof host.document?.querySelectorAll !== 'function'
  ) {
    return () => undefined;
  }

  const onMessage = (event: { origin: string; data: unknown; source: unknown }) => {
    const height = socialEmbedHeightFromMessage(event.origin, event.data);
    if (height == null || event.source == null) return;
    const frames = host.document?.querySelectorAll?.('.cp-social-embed iframe');
    if (!frames) return;
    for (let i = 0; i < frames.length; i++) {
      const frame = frames[i] as {
        contentWindow?: unknown;
        style?: { height: string };
        setAttribute?: (name: string, value: string) => void;
      };
      if (frame.contentWindow !== event.source || !frame.style) continue;
      frame.style.height = `${height}px`;
      frame.setAttribute?.('height', String(height));
    }
  };

  const armFacebookFrames = () => {
    const frames = host.document?.querySelectorAll?.('.cp-social-embed iframe');
    if (!frames) return;
    for (let i = 0; i < frames.length; i++) armFacebookEmbed(frames[i], target);
  };

  flagged[RESIZE_FLAG] = true;
  host.addEventListener('message', onMessage);
  armFacebookFrames();
  const Observer = (
    target as {
      MutationObserver?: new (cb: () => void) => {
        observe: (node: unknown, opts: unknown) => void;
        disconnect: () => void;
      };
    }
  ).MutationObserver;
  const root = (target as { document?: { documentElement?: unknown } }).document?.documentElement;
  const observer = Observer && root ? new Observer(armFacebookFrames) : null;
  observer?.observe(root, { childList: true, subtree: true });
  return () => {
    host.removeEventListener?.('message', onMessage);
    observer?.disconnect();
    delete flagged[RESIZE_FLAG];
  };
}

const FACEBOOK_CHANNEL_FLAG = 'data-cp-fb-channel';

/**
 * A plain plugin iframe never tells the parent how tall the post is, so the
 * card stays at the fallback height and the rest is clipped. Adding Facebook's
 * channel makes the plugin post `type=resize&height=…`.
 */
function armFacebookEmbed(frame: unknown, page: unknown): void {
  const node = frame as {
    getAttribute?: (name: string) => string | null;
    setAttribute?: (name: string, value: string) => void;
    src?: string;
  };
  if (!node.getAttribute || !node.setAttribute) return;
  if (node.getAttribute(FACEBOOK_CHANNEL_FLAG) === '1') return;
  const raw = node.getAttribute('src') || node.src || '';
  if (!raw.includes('facebook.com/plugins/')) return;
  let current: URL;
  try {
    current = new URL(raw);
  } catch {
    return;
  }
  const href = current.searchParams.get('href');
  if (!href) return;
  const location = (page as { location?: { hostname?: string; origin?: string } }).location;
  const hostname = location?.hostname;
  const origin = location?.origin;
  if (!hostname || !origin) return;
  const name = `f${Math.random().toString(16).slice(2)}`;
  const cb = `f${Math.random().toString(16).slice(2)}`;
  const hash = [
    `cb=${cb}`,
    `domain=${hostname}`,
    'is_canvas=false',
    `origin=${encodeURIComponent(`${origin}/${name}`)}`,
    'relation=parent.parent',
  ].join('&');
  const channel = `https://staticxx.facebook.com/x/connect/xd_arbiter/?version=46#${hash}`;
  const plugin = current.pathname.includes('video.php') ? 'video' : 'post';
  const parent = (node as { parentElement?: { clientWidth?: number } }).parentElement;
  const measured = Math.round(parent?.clientWidth ?? 0);
  // The box is 40% of the column, matching a small article photo. Wait until that
  // width is known so Facebook lays the card out at the same size.
  if (measured < 80) return;
  const width = String(measured);
  const next = new URL(`https://www.facebook.com/v21.0/plugins/${plugin}.php`);
  next.searchParams.set('app_id', '');
  next.searchParams.set('channel', channel);
  next.searchParams.set('container_width', width);
  next.searchParams.set('href', href);
  next.searchParams.set('locale', current.searchParams.get('locale') || 'ro_RO');
  next.searchParams.set('sdk', 'joey');
  const showText = current.searchParams.get('show_text');
  if (showText) next.searchParams.set('show_text', showText);
  next.searchParams.set('width', width);
  node.setAttribute(FACEBOOK_CHANNEL_FLAG, '1');
  node.setAttribute('name', name);
  node.src = next.toString();
}

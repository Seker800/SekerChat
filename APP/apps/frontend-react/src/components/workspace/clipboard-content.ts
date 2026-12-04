import { bearerHeader } from '../../lib/api-core';

export type ClipboardPart =
  | { kind: 'text'; text: string }
  | { kind: 'image'; source?: string; file?: File };
export type ResolvedClipboardPart =
  | { kind: 'text'; text: string }
  | { kind: 'image'; file: File }
  | { kind: 'unreadable'; reason: string };

const SUPPORTED_IMAGE_MIME = /^image\/(?:png|jpe?g|gif|webp|bmp|avif|heic|heif|tiff)$/i;
const IMAGE_FETCH_TIMEOUT_MS = 30_000;

function textParts(text: string): ClipboardPart[] {
  const parts: ClipboardPart[] = [];
  let remaining = text.replace(/\u00a0/g, ' ').trim();
  // The existing message API accepts at most 10,000 UTF-16 code units.
  while (remaining) {
    let end = Math.min(10_000, remaining.length);
    if (end < remaining.length && /[\uD800-\uDBFF]/.test(remaining[end - 1]!)) end--;
    parts.push({ kind: 'text', text: remaining.slice(0, end) });
    remaining = remaining.slice(end);
  }
  return parts;
}

function imageFileName(index: number, mimeType: string): string {
  const extension = mimeType.split('/')[1]?.replace(/[^a-z0-9]/gi, '') || 'png';
  return `clipboard-image-${Date.now()}-${index}.${extension}`;
}

// Read synchronously during the paste event; browsers clear DataTransfer afterwards.
// The detached document is only traversed, never inserted into the live DOM.
export function readClipboardContent(data: DataTransfer): ClipboardPart[] | null {
  const files = Array.from(data.files ?? []).filter((file) => file.type.startsWith('image/'));
  if (!files.length) {
    for (const item of Array.from(data.items ?? [])) {
      if (item.kind === 'file' && item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) files.push(file);
      }
    }
  }
  // Rename before mapping so every image part carries an uploadable file name.
  for (let index = 0; index < files.length; index++) {
    const file = files[index]!;
    if (!file.name.trim())
      files[index] = new File([file], imageFileName(index, file.type), { type: file.type });
  }
  const html = data.getData?.('text/html') ?? '';
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc
    .querySelectorAll('script,style,iframe,object,embed,template,noscript')
    .forEach((node) => node.remove());
  const images = Array.from(doc.body.querySelectorAll('img'));
  if (!images.length) {
    if (!files.length) return null;
    const text = data.getData?.('text/plain')?.trim();
    return [...textParts(text ?? ''), ...files.map((file) => ({ kind: 'image' as const, file }))];
  }
  const sources = images.map((image) => image.getAttribute('src') ?? '');
  const uniqueSources = [...new Set(sources)];
  // Clipboard image files are the only bytes a browser can always read, so map them
  // onto the HTML images whenever the counts line up: per distinct source first,
  // then per occurrence for documents that reuse one source for several images.
  const filesBySource = new Map<string, File>();
  const filesByOccurrence: Array<File | undefined> = [];
  if (files.length && files.length === uniqueSources.length) {
    uniqueSources.forEach((source, index) => filesBySource.set(source, files[index]!));
    images.forEach((_, index) => {
      filesByOccurrence[index] = filesBySource.get(sources[index]!);
    });
  } else if (files.length === images.length) {
    images.forEach((_, index) => {
      filesByOccurrence[index] = files[index];
    });
  }
  const parts: ClipboardPart[] = [];
  let text = '';
  let imageIndex = 0;
  const flush = () => {
    parts.push(...textParts(text));
    text = '';
  };
  const blocks = new Set([
    'P',
    'DIV',
    'LI',
    'UL',
    'OL',
    'BLOCKQUOTE',
    'PRE',
    'H1',
    'H2',
    'H3',
    'H4',
    'H5',
    'H6',
    'TR',
  ]);
  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      text += node.textContent ?? '';
      return;
    }
    if (!(node instanceof Element)) return;
    if (node.tagName === 'IMG') {
      flush();
      const file = filesByOccurrence[imageIndex];
      imageIndex++;
      parts.push(
        file ? { kind: 'image', file } : { kind: 'image', source: node.getAttribute('src') ?? '' },
      );
      return;
    }
    if (node.tagName === 'BR') {
      text += '\n';
      return;
    }
    const block = blocks.has(node.tagName);
    if (block && text && !text.endsWith('\n')) text += '\n';
    for (const child of node.childNodes) walk(child);
    if (block && text && !text.endsWith('\n')) text += '\n';
    if (node.tagName === 'TD' || node.tagName === 'TH') text += '\t';
  };
  for (const node of doc.body.childNodes) walk(node);
  flush();
  return parts;
}

function normalizeImageMime(mimeType: string): string | null {
  const value = mimeType.trim().toLowerCase().split(';')[0] ?? '';
  if (value === 'image/jpg') return 'image/jpeg';
  return SUPPORTED_IMAGE_MIME.test(value) ? value : null;
}

function sniffImageType(bytes: Uint8Array): string | null {
  const startsWith = (offset: number, signature: number[]) =>
    signature.every((byte, index) => bytes[offset + index] === byte);
  if (bytes.length >= 3 && startsWith(0, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (bytes.length >= 4 && startsWith(0, [0x89, 0x50, 0x4e, 0x47])) return 'image/png';
  if (bytes.length >= 4 && startsWith(0, [0x47, 0x49, 0x46, 0x38])) return 'image/gif';
  if (
    bytes.length >= 12 &&
    startsWith(0, [0x52, 0x49, 0x46, 0x46]) &&
    startsWith(8, [0x57, 0x45, 0x42, 0x50])
  )
    return 'image/webp';
  if (bytes.length >= 2 && startsWith(0, [0x42, 0x4d])) return 'image/bmp';
  return null;
}

function toAbsoluteUrl(source: string): URL | null {
  const origin = typeof window === 'undefined' ? null : window.location.origin;
  if (!/^[a-z][a-z0-9+.-]*:/i.test(source) && !source.startsWith('//') && !origin) return null;
  try {
    return origin ? new URL(source, origin) : new URL(source);
  } catch {
    return null;
  }
}

interface DecodedImage {
  file?: File;
  reason?: string;
}

function decodeDataUrl(source: string, maxBytes: number): DecodedImage {
  const match = /^data:([^,]*),(.*)$/is.exec(source);
  if (!match) return { reason: '图片数据格式不正确' };
  const header = match[1] ?? '';
  const payload = match[2] ?? '';
  if (/svg/i.test(header)) return { reason: '暂不支持 SVG 图片' };
  const declared = normalizeImageMime(header.split(';')[0] ?? '');
  let bytes: Uint8Array<ArrayBuffer>;
  try {
    if (/;\s*base64/i.test(header)) {
      const encoded = payload
        .replace(/\s+/g, '')
        .replace(/-/g, '+')
        .replace(/_/g, '/');
      bytes = Uint8Array.from(atob(encoded.padEnd(Math.ceil(encoded.length / 4) * 4, '=')), (char) =>
        char.charCodeAt(0),
      );
    } else {
      bytes = new TextEncoder().encode(decodeURIComponent(payload));
    }
  } catch {
    return { reason: '图片数据无法解码' };
  }
  if (bytes.byteLength > maxBytes) return { reason: '剪贴板图片超过附件大小限制' };
  const mimeType = normalizeImageMime(sniffImageType(bytes) ?? '') ?? declared;
  if (!mimeType) return { reason: '图片格式不受支持' };
  return {
    file: new File([bytes], imageFileName(0, mimeType), { type: mimeType }),
  };
}

async function downloadImage(
  url: URL,
  maxBytes: number,
  signal: AbortSignal,
  accessToken: string | undefined,
): Promise<DecodedImage> {
  const sameOrigin = typeof window !== 'undefined' && url.origin === window.location.origin;
  let response: Response;
  try {
    // Same-origin attachments sit behind the app session; other hosts must never
    // receive Chat credentials, even when they answer without CORS headers.
    response = await fetch(url.toString(), {
      credentials: sameOrigin ? 'include' : 'omit',
      headers: sameOrigin ? bearerHeader(accessToken) : undefined,
      referrerPolicy: 'no-referrer',
      signal: AbortSignal.any([signal, AbortSignal.timeout(IMAGE_FETCH_TIMEOUT_MS)]),
    });
  } catch {
    signal.throwIfAborted();
    return { reason: '来源平台禁止跨站读取图片，或图片地址需要登录' };
  }
  if (!response.ok || !response.body) {
    await response.body?.cancel();
    return { reason: '图片地址需要登录或被拒绝访问' };
  }
  if (Number(response.headers.get('content-length')) > maxBytes)
    return { reason: '剪贴板图片超过附件大小限制' };
  const reader = response.body.getReader();
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) return { reason: '剪贴板图片超过附件大小限制' };
      chunks.push(new Uint8Array(value));
    }
  } catch {
    signal.throwIfAborted();
    return { reason: '图片读取中断' };
  } finally {
    reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
  if (!size) return { reason: '图片内容为空' };
  const prefix = new Uint8Array(Math.min(32, size));
  let copied = 0;
  for (const chunk of chunks) {
    if (copied >= prefix.length) break;
    const take = Math.min(chunk.byteLength, prefix.length - copied);
    prefix.set(chunk.subarray(0, take), copied);
    copied += take;
  }
  const mimeType =
    normalizeImageMime(sniffImageType(prefix) ?? '') ??
    normalizeImageMime(response.headers.get('content-type') ?? '');
  if (!mimeType) return { reason: '返回的内容不是图片' };
  const blob = new Blob(chunks, { type: mimeType });
  return {
    file: new File([blob], imageFileName(0, mimeType), { type: mimeType }),
  };
}

async function resolveSource(
  source: string,
  maxBytes: number,
  signal: AbortSignal,
  accessToken: string | undefined,
): Promise<DecodedImage> {
  if (/^data:/i.test(source)) return decodeDataUrl(source, maxBytes);
  const url = toAbsoluteUrl(source);
  if (!url) return { reason: '图片地址无法读取' };
  if (!['http:', 'https:', 'blob:'].includes(url.protocol) || url.username || url.password)
    return { reason: `不支持 ${url.protocol} 形式的图片地址` };
  return downloadImage(url, maxBytes, signal, accessToken);
}

export async function resolveClipboardImages(
  parts: ClipboardPart[],
  maxBytes: number,
  signal: AbortSignal,
  options: { accessToken?: string } = {},
): Promise<ResolvedClipboardPart[]> {
  const result: ResolvedClipboardPart[] = [];
  const resolved = new Map<string, DecodedImage>();
  for (const part of parts) {
    signal.throwIfAborted();
    if (part.kind === 'text') {
      result.push(part);
      continue;
    }
    if (part.file) {
      result.push(
        part.file.size > maxBytes
          ? { kind: 'unreadable', reason: '剪贴板图片超过附件大小限制' }
          : { kind: 'image', file: part.file },
      );
      continue;
    }
    const source = part.source?.trim() ?? '';
    if (!source) {
      result.push({ kind: 'unreadable', reason: '剪贴板图片缺少可读取的内容' });
      continue;
    }
    let image = resolved.get(source);
    if (!image) {
      image = await resolveSource(source, maxBytes, signal, options.accessToken);
      resolved.set(source, image);
    }
    result.push(
      image.file
        ? { kind: 'image', file: image.file }
        : { kind: 'unreadable', reason: image.reason ?? '图片无法读取' },
    );
  }
  return result;
}

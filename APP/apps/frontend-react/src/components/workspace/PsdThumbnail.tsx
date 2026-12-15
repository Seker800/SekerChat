import { useEffect, useState } from 'react';
import { bearerHeader, fetchApi, resolveApiResourceUrl } from '../../lib/api-core';
import { FileIcon } from './FileIcon';

const prefixLimit = 512 * 1024;

export function isPhotoshopDocument(file: { originalName: string; mimeType: string }) {
  return (
    /\.psd$/i.test(file.originalName) ||
    /^image\/(?:vnd\.adobe\.photoshop|x-photoshop|photoshop|x-psd|psd)$/i.test(file.mimeType)
  );
}

// Adobe Photoshop File Formats Specification, Image Resources, resource 1036.
// Read only complete blocks in the prefix. Never decode the composite or layers.
export function embeddedPsdThumbnail(buffer: ArrayBuffer): Blob | null {
  const view = new DataView(buffer);
  if (buffer.byteLength < 34 || view.getUint32(0) !== 0x38425053 || view.getUint16(4) !== 1)
    return null;
  const resources = 30 + view.getUint32(26);
  if (resources + 4 > buffer.byteLength) return null;
  const end = Math.min(buffer.byteLength, resources + 4 + view.getUint32(resources));
  let offset = resources + 4;
  while (offset + 12 <= end && view.getUint32(offset) === 0x3842494d) {
    const id = view.getUint16(offset + 4);
    const nameSize = 1 + view.getUint8(offset + 6);
    const sizeOffset = offset + 6 + nameSize + (nameSize % 2);
    if (sizeOffset + 4 > end) return null;
    const size = view.getUint32(sizeOffset);
    const data = sizeOffset + 4;
    if (data + size > end) return null;
    if (id === 1036 && size >= 30 && view.getUint32(data) === 1) {
      const jpeg = data + 28;
      const length = view.getUint32(data + 20);
      if (length < 2 || length > size - 28 || view.getUint16(jpeg) !== 0xffd8) return null;
      return new Blob([buffer.slice(jpeg, jpeg + length)], { type: 'image/jpeg' });
    }
    offset = data + size + (size % 2);
  }
  return null;
}

export function PsdThumbnail({
  file,
  accessToken,
}: {
  file: { originalName: string; contentUrl: string };
  accessToken?: string;
}) {
  const [src, setSrc] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    let url = '';
    setSrc('');
    async function load() {
      const response = await fetchApi(resolveApiResourceUrl(file.contentUrl), {
        headers: { ...bearerHeader(accessToken), Range: 'bytes=0-' + (prefixLimit - 1) },
        signal: controller.signal,
      });
      if (response.status !== 206 || Number(response.headers.get('content-length')) > prefixLimit) {
        await response.body?.cancel();
        return;
      }
      const blob = embeddedPsdThumbnail(await response.arrayBuffer());
      if (blob && !controller.signal.aborted) {
        url = URL.createObjectURL(blob);
        setSrc(url);
      }
    }
    // The file icon remains usable even if the optional preview is unavailable.
    void load().catch(() => {});
    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [accessToken, file.contentUrl]);
  return src ? (
    <img
      src={src}
      alt=""
      width={42}
      height={42}
      style={{ objectFit: 'contain', borderRadius: 6 }}
      onError={() => setSrc('')}
    />
  ) : (
    <FileIcon filename={file.originalName} />
  );
}

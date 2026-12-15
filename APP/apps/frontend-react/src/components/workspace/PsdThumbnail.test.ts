import { expect, it } from 'vitest';
import { embeddedPsdThumbnail } from './PsdThumbnail';

it('extracts the JPEG from a complete PSD resource and rejects truncated blocks', () => {
  const data = new ArrayBuffer(78);
  const view = new DataView(data);
  view.setUint32(0, 0x38425053);
  view.setUint16(4, 1);
  view.setUint32(30, 44);
  view.setUint32(34, 0x3842494d);
  view.setUint16(38, 1036);
  view.setUint32(42, 32);
  view.setUint32(46, 1);
  view.setUint32(66, 4);
  view.setUint32(74, 0xffd8ffd9);
  expect(embeddedPsdThumbnail(data)).toMatchObject({ type: 'image/jpeg', size: 4 });
  for (let i = 0; i < data.byteLength; i++) {
    expect(embeddedPsdThumbnail(data.slice(0, i))).toBeNull();
  }
  view.setUint32(66, 4096);
  expect(embeddedPsdThumbnail(data)).toBeNull();
});

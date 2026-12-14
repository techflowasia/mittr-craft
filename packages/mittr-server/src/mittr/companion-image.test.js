import assert from 'node:assert/strict';
import test from 'node:test';
import { readCompanionImage } from './companion-image.js';

test('PNG and GIF headers reject missing, zero and oversized dimensions', () => {
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aC2kAAAAASUVORK5CYII=', 'base64');
  const gif = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');
  for (const [bytes, extension, offset, endian] of [[png, 'png', 16, 'BE'], [gif, 'gif', 6, 'LE']]) {
    assert.equal(readCompanionImage(bytes).extension, extension);
    assert.throws(() => readCompanionImage(bytes.subarray(0, 10)));
    for (const value of [0, 1025]) {
      const changed = Buffer.from(bytes);
      if (endian === 'BE') changed.writeUInt32BE(value, offset);
      else changed.writeUInt16LE(value, offset);
      assert.throws(() => readCompanionImage(changed));
    }
  }
});

test('JPEG baseline and progressive SOF dimensions are bounded and truncated segments are refused', () => {
  for (const marker of [0xc0, 0xc2]) {
    const bytes = Buffer.from([0xff, 0xd8, 0xff, marker, 0, 11, 8, 0, 8, 0, 9, 1, 1, 0x11, 0]);
    assert.deepEqual(readCompanionImage(bytes), { type: 'image/jpeg', extension: 'jpg', width: 9, height: 8 });
    assert.throws(() => readCompanionImage(bytes.subarray(0, 10)));
    bytes.writeUInt16BE(1025, 9);
    assert.throws(() => readCompanionImage(bytes));
  }
});

test('WebP VP8, VP8L and VP8X dimensions are read without a decoder', () => {
  for (const [kind, data] of [
    ['VP8 ', Buffer.from([0x10, 0, 0, 0x9d, 1, 0x2a, 9, 0, 8, 0])],
    ['VP8L', Buffer.from([0x2f, 8, 0xc0, 1, 0])],
    ['VP8X', Buffer.from([0, 0, 0, 0, 8, 0, 0, 7, 0, 0])],
  ]) {
    const bytes = Buffer.alloc(20 + data.length + data.length % 2);
    bytes.write('RIFF'); bytes.writeUInt32LE(bytes.length - 8, 4); bytes.write('WEBP', 8);
    bytes.write(kind, 12); bytes.writeUInt32LE(data.length, 16); data.copy(bytes, 20);
    assert.deepEqual(readCompanionImage(bytes), { type: 'image/webp', extension: 'webp', width: 9, height: 8 });
    assert.throws(() => readCompanionImage(bytes.subarray(0, 23)));
    const oversized = Buffer.from(bytes);
    if (kind === 'VP8 ') oversized.writeUInt16LE(1025, 26);
    else if (kind === 'VP8L') oversized.writeUInt32LE(1024, 21);
    else oversized.writeUIntLE(1024, 24, 3);
    assert.throws(() => readCompanionImage(oversized));
  }
});

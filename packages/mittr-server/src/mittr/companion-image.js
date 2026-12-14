export function readCompanionImage(bytes) {
  const invalid = () => { throw new Error('Unreadable picture header'); };
  let type, extension, width, height;
  if (bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) {
    if (bytes.length < 33 || bytes.readUInt32BE(8) !== 13 || bytes.toString('latin1', 12, 16) !== 'IHDR') invalid();
    type = 'image/png'; extension = 'png'; width = bytes.readUInt32BE(16); height = bytes.readUInt32BE(20);
  } else if (['GIF87a', 'GIF89a'].includes(bytes.toString('latin1', 0, 6))) {
    if (bytes.length < 13) invalid();
    type = 'image/gif'; extension = 'gif'; width = bytes.readUInt16LE(6); height = bytes.readUInt16LE(8);
  } else if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    type = 'image/jpeg'; extension = 'jpg';
    let offset = 2;
    while (offset < bytes.length) {
      if (bytes[offset++] !== 0xff) invalid();
      while (bytes[offset] === 0xff) offset++;
      const marker = bytes[offset++];
      if (marker === 0xda || marker === 0xd9 || marker === undefined) invalid();
      if (marker === 1 || (marker >= 0xd0 && marker <= 0xd7)) continue;
      if (offset + 2 > bytes.length) invalid();
      const length = bytes.readUInt16BE(offset);
      if (length < 2 || offset + length > bytes.length) invalid();
      if (marker === 0xc0 || marker === 0xc2) {
        if (length < 8 || length !== 8 + 3 * bytes[offset + 7]) invalid();
        height = bytes.readUInt16BE(offset + 3); width = bytes.readUInt16BE(offset + 5);
        break;
      }
      offset += length;
    }
  } else if (bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.toString('latin1', 8, 12) === 'WEBP') {
    if (bytes.length < 20 || bytes.readUInt32LE(4) + 8 !== bytes.length) invalid();
    type = 'image/webp'; extension = 'webp';
    let offset = 12;
    while (offset + 8 <= bytes.length) {
      const kind = bytes.toString('latin1', offset, offset + 4);
      const length = bytes.readUInt32LE(offset + 4);
      offset += 8;
      if (offset + length + length % 2 > bytes.length) invalid();
      if (kind === 'VP8 ' && length >= 10 && !(bytes[offset] & 1) && bytes.subarray(offset + 3, offset + 6).equals(Buffer.from([157, 1, 42]))) {
        width = bytes.readUInt16LE(offset + 6) & 0x3fff; height = bytes.readUInt16LE(offset + 8) & 0x3fff;
      } else if (kind === 'VP8L' && length >= 5 && bytes[offset] === 0x2f && !(bytes[offset + 4] & 0xe0)) {
        const bits = bytes.readUInt32LE(offset + 1);
        width = (bits & 0x3fff) + 1; height = ((bits >>> 14) & 0x3fff) + 1;
      } else if (kind === 'VP8X' && length === 10) {
        width = bytes.readUIntLE(offset + 4, 3) + 1; height = bytes.readUIntLE(offset + 7, 3) + 1;
      }
      if (width !== undefined) break;
      offset += length + length % 2;
    }
  }
  if (!type || !width || !height || width > 1024 || height > 1024) invalid();
  return { type, extension, width, height };
}

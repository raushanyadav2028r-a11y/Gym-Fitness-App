// Narrow OPC container for AG24 exports. This is not a general ZIP extractor.
// Validate local and central records, sizes, offsets and CRC without extracting paths.
const { deflateRawSync, inflateRawSync, crc32 } = require("node:zlib");
const { check } = require("./excel-db.cjs");
const limit = 128 * 1024 * 1024;
function headers(name, length, crc, size, offset) {
  check(/^[a-zA-Z0-9_.\[\]/]+$/.test(name) && name.length < 100);
  const local = Buffer.alloc(30 + name.length),
    central = Buffer.alloc(46 + name.length);
  local.writeUInt32LE(0x04034b50);
  local.writeUInt16LE(20, 4);
  local.writeUInt16LE(8, 8);
  local.writeUInt16LE(33, 12);
  local.writeUInt32LE(crc, 14);
  local.writeUInt32LE(size, 18);
  local.writeUInt32LE(length, 22);
  local.writeUInt16LE(name.length, 26);
  local.write(name, 30, "ascii");
  central.writeUInt32LE(0x02014b50);
  central.writeUInt16LE(20, 4);
  local.copy(central, 6, 4, 30);
  central.writeUInt32LE(offset, 42);
  central.write(name, 46, "ascii");
  return { local, central };
}
function tail(index, offset) {
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(index.length, 8);
  end.writeUInt16LE(index.length, 10);
  end.writeUInt32LE(
    index.reduce((n, x) => n + x.length, 0),
    12,
  );
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...index, end]);
}
function pack(parts) {
  const pieces = [],
    index = [];
  let offset = 0,
    total = 0;
  for (const [name, xml] of parts) {
    const raw = Buffer.from(xml);
    total += raw.length;
    check(total <= limit, "size");
    const body = deflateRawSync(raw),
      h = headers(name, raw.length, crc32(raw), body.length, offset);
    pieces.push(h.local, body);
    index.push(h.central);
    offset += h.local.length + body.length;
  }
  const out = Buffer.concat([...pieces, tail(index, offset)]);
  check(out.length <= limit, "size");
  return out;
}
function unpack(file) {
  check(file.length <= limit, "size");
  const parts = new Map(),
    index = [];
  let i = 0,
    total = 0;
  while (file.readUInt32LE(i) === 0x04034b50) {
    const length = file.readUInt32LE(i + 22),
      size = file.readUInt32LE(i + 18),
      n = file.readUInt16LE(i + 26);
    total += length;
    check(
      n < 100 &&
        length > 0 &&
        total <= limit &&
        index.length < 32 &&
        i + 30 + n + size <= file.length,
      "size",
    );
    const name = file.toString("ascii", i + 30, i + 30 + n),
      start = i + 30 + n;
    check(!parts.has(name));
    const { buffer: raw, engine } = inflateRawSync(
      file.subarray(start, start + size),
      { maxOutputLength: length, info: true },
    );
    check(raw.length === length && engine.bytesWritten === size);
    const h = headers(name, length, crc32(raw), size, i);
    check(h.local.equals(file.subarray(i, start)));
    index.push(h.central);
    parts.set(name, raw);
    i = start + size;
  }
  check(tail(index, i).equals(file.subarray(i)));
  return parts;
}
module.exports = { pack, unpack, limit };

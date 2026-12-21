import fs from 'node:fs';
import path from 'node:path';

function escapeCsvStr(s) {
  for (let i = 0, l = s.length; i < l; i++) {
    const c = s.charCodeAt(i);
    if (c <= 44 && (c === 44 || c === 34 || c === 10 || c === 13)) {
      if (s.indexOf('"') === -1) return '"' + s + '"';
      return '"' + s.replaceAll('"', '""') + '"';
    }
  }
  return s;
}

function openOutFile(outDir, outPath) {
  try {
    return fs.openSync(outPath, 'w');
  } catch (e) {
    if (e && e.code === 'ENOENT') {
      fs.mkdirSync(outDir, { recursive: true });
      return fs.openSync(outPath, 'w');
    }
    throw e;
  }
}

function writeAllFd(fd, b, start, length) {
  let off = start;
  const end = start + length;
  while (off < end) {
    off += fs.writeSync(fd, b, off, end - off);
  }
}

function writeWholeFile(outDir, outPath, b) {
  const fd = openOutFile(outDir, outPath);
  try {
    writeAllFd(fd, b, 0, b.length);
  } finally {
    fs.closeSync(fd);
  }
}

function processBuffer(buf, outDir, outPath) {
  const len = buf.length;
  let pos = 0;

  function skipWs() {
    while (pos < len) {
      const c = buf[pos];
      if (c > 32) return c;
      pos++;
    }
    return -1;
  }

  // Expect leading '['
  const first = skipWs();
  if (first !== 91) {
    writeWholeFile(outDir, outPath, Buffer.from([10]));
    return;
  }
  pos++;
  if (skipWs() === 93) {
    // Empty array [] -> empty header line (single LF byte)
    writeWholeFile(outDir, outPath, Buffer.from([10]));
    return;
  }

  // Column registry and key trie
  const colNames = [];
  const colMap = new Map();
  const root = {
    prefix: '',
    fullKey: '',
    colId: -1,
    children: new Map(),
    keyBuf: null,
    firstHint: null,
    nextHint: null,
  };

  // Flat cell stream storage:
  // cellLF packs (byteLen << 2) | flags into Uint32:
  //   flags 0: raw slice buf[start .. start+len]
  //   flags 1: wrap buf[start .. start+len] in "..."
  //   flags 2: wrap buf[start .. start+len] in "..." and double internal "
  //   flags 3: raw slice pool[start .. start+len] (already CSV-formatted UTF-8)
  let cap = Math.max(256, (len >> 3) | 0);
  let cellCol = new Int32Array(cap);
  let cellStart = new Int32Array(cap);
  let cellLF = new Uint32Array(cap);
  let cellCount = 0;

  let rowCap = Math.max(64, (len >> 6) | 0);
  let rowEnds = new Int32Array(rowCap);
  let numRows = 0;

  // Single growable UTF-8 pool for unescaped strings / canonicalized arrays & numbers
  let poolCap = Math.max(1024, (len >> 4) | 0);
  let pool = Buffer.allocUnsafe(poolCap);
  let poolPos = 0;

  // Reusable container type stack for parseArrayVal (0 = array, 1 = object)
  const arrContainerStack = new Uint8Array(128);

  function ensurePool(used, extra) {
    if (used + extra <= poolCap) return;
    while (used + extra > poolCap) poolCap *= 2;
    const np = Buffer.allocUnsafe(poolCap);
    pool.copy(np, 0, 0, used);
    pool = np;
  }

  function growCells() {
    const newCap = cap * 2;
    const nc = new Int32Array(newCap);
    nc.set(cellCol);
    cellCol = nc;
    const ns = new Int32Array(newCap);
    ns.set(cellStart);
    cellStart = ns;
    const nl = new Uint32Array(newCap);
    nl.set(cellLF);
    cellLF = nl;
    cap = newCap;
  }

  function pushPoolStr(colId, s) {
    const blen = Buffer.byteLength(s, 'utf8');
    ensurePool(poolPos, blen);
    pool.write(s, poolPos, blen, 'utf8');
    if (cellCount === cap) growCells();
    cellCol[cellCount] = colId;
    cellStart[cellCount] = poolPos;
    cellLF[cellCount] = (blen << 2) | 3;
    cellCount++;
    poolPos += blen;
  }

  function getColId(child) {
    let id = child.colId;
    if (id === -1) {
      id = colMap.get(child.fullKey);
      if (id === undefined) {
        id = colNames.length;
        colMap.set(child.fullKey, id);
        colNames.push(child.fullKey);
      }
      child.colId = id;
    }
    return id;
  }

  function readKeyStr() {
    const start = ++pos; // skip opening "
    let hasEscape = false;
    let isAscii = true;
    while (pos < len) {
      const c = buf[pos];
      if (c === 34) {
        const end = pos++;
        if (!hasEscape) {
          return isAscii ? buf.latin1Slice(start, end) : buf.utf8Slice(start, end);
        }
        return JSON.parse(buf.utf8Slice(start - 1, end + 1));
      }
      if (c === 92) {
        hasEscape = true;
        pos += 2;
        continue;
      }
      if (c >= 128) isAscii = false;
      pos++;
    }
    throw new SyntaxError('Unterminated JSON key string');
  }

  function parseEscapedStringVal(colId, start, firstBsPos, hasCommaInit) {
    const poolStart = poolPos;
    let w = poolStart + 1; // reserve 1 byte for possible leading quote
    let needsQuote = hasCommaInit;
    const prefixLen = firstBsPos - start;
    ensurePool(poolStart, prefixLen + 64);
    if (prefixLen <= 32) {
      for (let i = 0; i < prefixLen; i++) pool[w++] = buf[start + i];
    } else {
      buf.copy(pool, w, start, firstBsPos);
      w += prefixLen;
    }

    let p = firstBsPos;
    while (p < len) {
      if (w + 16 > poolCap) ensurePool(w, 64);
      const c = buf[p++];
      if (c === 34) {
        pos = p;
        let outStart;
        let outLen;
        if (needsQuote) {
          pool[poolStart] = 34;
          pool[w++] = 34;
          outStart = poolStart;
          outLen = w - poolStart;
        } else {
          outStart = poolStart + 1;
          outLen = w - outStart;
        }
        poolPos = w;
        if (cellCount === cap) growCells();
        cellCol[cellCount] = colId;
        cellStart[cellCount] = outStart;
        cellLF[cellCount] = (outLen << 2) | 3;
        cellCount++;
        return;
      }
      if (c === 92) {
        const esc = buf[p++];
        if (esc === 34) {
          // \"
          needsQuote = true;
          pool[w++] = 34;
          pool[w++] = 34;
        } else if (esc === 110) {
          // \n
          needsQuote = true;
          pool[w++] = 10;
        } else if (esc === 114) {
          // \r
          needsQuote = true;
          pool[w++] = 13;
        } else if (esc === 92) {
          // \\
          pool[w++] = 92;
        } else if (esc === 116) {
          // \t
          pool[w++] = 9;
        } else if (esc === 47) {
          // \/
          pool[w++] = 47;
        } else if (esc === 98) {
          // \b
          pool[w++] = 8;
        } else if (esc === 102) {
          // \f
          pool[w++] = 12;
        } else {
          // \uXXXX -> fallback to JSON.parse for exact surrogate/unicode handling
          while (p < len) {
            const cc = buf[p++];
            if (cc === 92) {
              p++;
              continue;
            }
            if (cc === 34) break;
          }
          pos = p;
          const decoded = JSON.parse(buf.utf8Slice(start - 1, p));
          pushPoolStr(colId, escapeCsvStr(decoded));
          return;
        }
      } else {
        if (c === 44) needsQuote = true;
        pool[w++] = c;
      }
    }
    throw new SyntaxError('Unterminated JSON string');
  }

  function parseStringVal(colId) {
    const start = ++pos; // skip opening "
    let hasComma = false;
    while (pos < len) {
      const c = buf[pos];
      if (c === 34) {
        const end = pos++;
        if (cellCount === cap) growCells();
        cellCol[cellCount] = colId;
        cellStart[cellCount] = start;
        cellLF[cellCount] = ((end - start) << 2) | (hasComma ? 1 : 0);
        cellCount++;
        return;
      }
      if (c === 92) {
        parseEscapedStringVal(colId, start, pos, hasComma);
        return;
      }
      if (c === 44) hasComma = true;
      pos++;
    }
    throw new SyntaxError('Unterminated JSON string');
  }

  function parseArrayVal(colId) {
    const start = pos;
    let stackDepth = 0;
    let inStr = false;
    let needCanonical = false;
    let hasQuote = false;
    let hasComma = false;
    let numDigits = 0;
    let prevByte = 0;
    let expectKey = false;
    let keyStart = 0;

    while (pos < len) {
      const c = buf[pos];
      if (inStr) {
        if (c === 92) {
          const nxt = buf[pos + 1];
          if (nxt === 117 || nxt === 47) needCanonical = true;
          pos += 2;
          continue;
        }
        if (c === 34) {
          inStr = false;
          if (expectKey) {
            if (pos > keyStart) {
              const fb = buf[keyStart];
              if (fb >= 48 && fb <= 57) needCanonical = true; // array-index key reordering
            }
            expectKey = false;
          }
        }
        pos++;
      } else {
        if (c === 34) {
          inStr = true;
          hasQuote = true;
          if (expectKey) keyStart = pos + 1;
          numDigits = 0;
          prevByte = c;
          pos++;
        } else if (c === 91) {
          if (stackDepth < 128) arrContainerStack[stackDepth] = 0;
          else needCanonical = true;
          stackDepth++;
          expectKey = false;
          numDigits = 0;
          prevByte = c;
          pos++;
        } else if (c === 93) {
          stackDepth--;
          pos++;
          if (stackDepth === 0) break;
          expectKey = false;
          numDigits = 0;
          prevByte = c;
        } else if (c === 44) {
          hasComma = true;
          expectKey = stackDepth > 0 && stackDepth <= 128 && arrContainerStack[stackDepth - 1] === 1;
          numDigits = 0;
          prevByte = c;
          pos++;
        } else if (c === 123) {
          if (stackDepth < 128) arrContainerStack[stackDepth] = 1;
          else needCanonical = true;
          stackDepth++;
          expectKey = true;
          numDigits = 0;
          prevByte = c;
          pos++;
        } else if (c === 125) {
          stackDepth--;
          expectKey = false;
          numDigits = 0;
          prevByte = c;
          pos++;
        } else if (c === 58) {
          expectKey = false;
          numDigits = 0;
          prevByte = c;
          pos++;
        } else if (c >= 48 && c <= 57) {
          if (c === 48 && prevByte === 45) needCanonical = true; // -0
          if (++numDigits > 15) needCanonical = true;
          prevByte = c;
          pos++;
        } else if (c === 45) {
          numDigits = 0;
          prevByte = c;
          pos++;
        } else if (c <= 32 || c === 46 || c === 101 || c === 69) {
          needCanonical = true;
          numDigits = 0;
          prevByte = c;
          pos++;
        } else {
          numDigits = 0;
          prevByte = c;
          pos++;
        }
      }
    }
    if (!needCanonical) {
      const slen = pos - start;
      if (cellCount === cap) growCells();
      cellCol[cellCount] = colId;
      cellStart[cellCount] = start;
      cellLF[cellCount] = (slen << 2) | (hasQuote ? 2 : hasComma ? 1 : 0);
      cellCount++;
      return;
    }
    const compact = JSON.stringify(JSON.parse(buf.utf8Slice(start, pos)));
    pushPoolStr(colId, escapeCsvStr(compact));
  }

  function parseNumberVal(colId) {
    const start = pos;
    let simple = true;
    let c = buf[pos];
    let neg = false;
    if (c === 45) {
      neg = true;
      pos++;
      c = buf[pos];
    }
    const firstDigit = c;
    if (neg && firstDigit === 48 && buf[pos + 1] !== 46) {
      simple = false;
    }
    let digits = 0;
    let dot = false;
    let afterDotFirst = 0;
    let lastByte = 0;
    while (pos < len) {
      c = buf[pos];
      if (c >= 48 && c <= 57) {
        if (dot && afterDotFirst === 0) afterDotFirst = c;
        digits++;
        lastByte = c;
        pos++;
      } else if (c === 46) {
        dot = true;
        pos++;
      } else if (c === 101 || c === 69 || c === 43 || c === 45) {
        simple = false;
        pos++;
      } else {
        break;
      }
    }
    if (
      simple &&
      digits <= 15 &&
      (!dot || (lastByte !== 48 && (firstDigit !== 48 || afterDotFirst !== 48)))
    ) {
      if (cellCount === cap) growCells();
      cellCol[cellCount] = colId;
      cellStart[cellCount] = start;
      cellLF[cellCount] = (pos - start) << 2;
      cellCount++;
      return;
    }
    const raw = buf.latin1Slice(start, pos);
    pushPoolStr(colId, '' + +raw);
  }

  function matchKeyBuf(cand) {
    const kb = cand.keyBuf;
    const klen = kb.length;
    const endQuotePos = pos + klen + 1;
    if (endQuotePos >= len || buf[endQuotePos] !== 34) return false;
    const start = pos + 1;
    for (let k = 0; k < klen; k++) {
      if (buf[start + k] !== kb[k]) return false;
    }
    pos = endQuotePos + 1;
    return true;
  }

  // Iterative object parser (handles deep nesting cleanly)
  const nodeStack = [];
  const prevStack = [];

  function parseRowObject() {
    let node = root;
    let prevChild = null;
    let depth = 0;
    pos++; // skip '{'
    let c = buf[pos];
    if (c <= 32) c = skipWs();
    if (c === 125) {
      pos++;
      return;
    }

    outer: while (true) {
      while (true) {
        if (buf[pos] <= 32) skipWs();

        // Markov key prediction (+ 1-step skip for omitted optional fields)
        let child = null;
        const hint = prevChild === null ? node.firstHint : prevChild.nextHint;
        if (hint !== null) {
          if (matchKeyBuf(hint)) {
            child = hint;
          } else if (hint.nextHint !== null && matchKeyBuf(hint.nextHint)) {
            child = hint.nextHint;
          }
        }

        if (child === null) {
          const keyStart = pos;
          const key = readKeyStr();
          child = node.children.get(key);
          if (child === undefined) {
            const fullKey = node.prefix + key;
            let hasBs = false;
            const innerStart = keyStart + 1;
            const innerEnd = pos - 1;
            for (let k = innerStart; k < innerEnd; k++) {
              if (buf[k] === 92) {
                hasBs = true;
                break;
              }
            }
            let keyBuf = null;
            if (!hasBs) {
              const rawLen = innerEnd - innerStart;
              keyBuf = Buffer.allocUnsafe(rawLen);
              buf.copy(keyBuf, 0, innerStart, innerEnd);
            }
            child = {
              prefix: fullKey + '.',
              fullKey,
              colId: -1,
              children: new Map(),
              keyBuf,
              firstHint: null,
              nextHint: null,
            };
            node.children.set(key, child);
          }
          if (child.keyBuf !== null) {
            if (prevChild === null) node.firstHint = child;
            else prevChild.nextHint = child;
          }
        }
        prevChild = child;

        // Skip ':'
        if (buf[pos] === 58) pos++;
        else {
          skipWs();
          pos++;
        }

        c = buf[pos];
        if (c <= 32) c = skipWs();

        if (c === 123) {
          // Nested object
          pos++;
          c = buf[pos];
          if (c <= 32) c = skipWs();
          if (c === 125) {
            pos++; // Empty nested object {} names no column
          } else {
            nodeStack[depth] = node;
            prevStack[depth] = prevChild;
            depth++;
            node = child;
            prevChild = null;
            continue;
          }
        } else if (c === 34) {
          parseStringVal(getColId(child));
        } else if (c === 91) {
          parseArrayVal(getColId(child));
        } else if (c === 116) {
          // true
          const id = getColId(child);
          if (cellCount === cap) growCells();
          cellCol[cellCount] = id;
          cellStart[cellCount] = pos;
          cellLF[cellCount] = 16; // (4 << 2) | 0
          cellCount++;
          pos += 4;
        } else if (c === 102) {
          // false
          const id = getColId(child);
          if (cellCount === cap) growCells();
          cellCol[cellCount] = id;
          cellStart[cellCount] = pos;
          cellLF[cellCount] = 20; // (5 << 2) | 0
          cellCount++;
          pos += 5;
        } else if (c === 110) {
          // null: names its column, emits empty cell
          const id = getColId(child);
          if (cellCount === cap) growCells();
          cellCol[cellCount] = id;
          cellStart[cellCount] = 0;
          cellLF[cellCount] = 0;
          cellCount++;
          pos += 4;
        } else {
          parseNumberVal(getColId(child));
        }

        // Expect ',' or '}'
        while (true) {
          c = buf[pos];
          if (c <= 32) c = skipWs();
          pos++;
          if (c === 44) break;
          if (depth === 0) break outer;
          depth--;
          node = nodeStack[depth];
          prevChild = prevStack[depth];
        }
      }
    }
  }

  // Pass 1: parse all top-level row objects
  while (true) {
    if (buf[pos] <= 32) skipWs();
    parseRowObject();
    if (numRows === rowCap) {
      rowCap *= 2;
      const nr = new Int32Array(rowCap);
      nr.set(rowEnds);
      rowEnds = nr;
    }
    rowEnds[numRows++] = cellCount;
    const sep = buf[pos] <= 32 ? skipWs() : buf[pos];
    pos++;
    if (sep === 93) break;
  }

  const numCols = colNames.length;
  if (numCols === 0) {
    // Empty header line + one empty line per row
    writeWholeFile(outDir, outPath, Buffer.alloc(numRows + 1, 10));
    return;
  }

  // Sort unique column names by JavaScript default string order (UTF-16 code units)
  const order = new Int32Array(numCols);
  for (let i = 0; i < numCols; i++) order[i] = i;
  order.sort((a, b) => (colNames[a] < colNames[b] ? -1 : colNames[a] > colNames[b] ? 1 : 0));

  const rankOfCol = new Int32Array(numCols);
  for (let r = 0; r < numCols; r++) rankOfCol[order[r]] = r;

  // Buffered file writer
  const OUT_SIZE = 262144;
  const FLUSH_AT = OUT_SIZE - 65536;
  const outBuf = Buffer.allocUnsafe(OUT_SIZE);
  let outPos = 0;
  let fd = -1;

  function ensureFd() {
    if (fd === -1) fd = openOutFile(outDir, outPath);
  }

  function flush() {
    if (outPos === 0) return;
    ensureFd();
    writeAllFd(fd, outBuf, 0, outPos);
    outPos = 0;
  }

  function emitRawSlice(src, start, slen) {
    if (outPos + slen <= OUT_SIZE) {
      if (slen <= 32) {
        for (let p = 0; p < slen; p++) outBuf[outPos + p] = src[start + p];
      } else {
        src.copy(outBuf, outPos, start, start + slen);
      }
      outPos += slen;
    } else {
      flush();
      if (slen <= OUT_SIZE) {
        src.copy(outBuf, 0, start, start + slen);
        outPos = slen;
      } else {
        ensureFd();
        writeAllFd(fd, src, start, slen);
      }
    }
  }

  try {
    // Write CSV header row
    for (let r = 0; r < numCols; r++) {
      if (r > 0) {
        if (outPos >= OUT_SIZE - 2) flush();
        outBuf[outPos++] = 44;
      }
      const h = escapeCsvStr(colNames[order[r]]);
      const hlen = Buffer.byteLength(h, 'utf8');
      if (outPos + hlen <= OUT_SIZE) {
        outBuf.write(h, outPos, hlen, 'utf8');
        outPos += hlen;
      } else {
        flush();
        if (hlen <= OUT_SIZE) {
          outBuf.write(h, 0, hlen, 'utf8');
          outPos = hlen;
        } else {
          const hb = Buffer.from(h, 'utf8');
          ensureFd();
          writeAllFd(fd, hb, 0, hb.length);
        }
      }
    }
    if (outPos >= OUT_SIZE - 2) flush();
    outBuf[outPos++] = 10;

    // Pass 2: emit rows in input order
    const rowStart = new Int32Array(numCols);
    const rowLF = new Uint32Array(numCols);
    const rowStamp = new Uint32Array(numCols);

    let k = 0;
    for (let i = 0; i < numRows; i++) {
      const endK = rowEnds[i];
      const stamp = i + 1;
      for (; k < endK; k++) {
        const r = rankOfCol[cellCol[k]];
        rowStart[r] = cellStart[k];
        rowLF[r] = cellLF[k];
        rowStamp[r] = stamp;
      }

      for (let r = 0; r < numCols; r++) {
        if (r > 0) {
          if (outPos >= OUT_SIZE - 4) flush();
          outBuf[outPos++] = 44;
        }
        if (rowStamp[r] === stamp) {
          const lf = rowLF[r];
          if (lf !== 0) {
            const slen = lf >>> 2;
            const flags = lf & 3;
            const s = rowStart[r];
            if (flags === 0) {
              if (outPos + slen <= OUT_SIZE) {
                if (slen <= 32) {
                  for (let p = 0; p < slen; p++) outBuf[outPos + p] = buf[s + p];
                } else {
                  buf.copy(outBuf, outPos, s, s + slen);
                }
                outPos += slen;
              } else {
                emitRawSlice(buf, s, slen);
              }
            } else if (flags === 3) {
              if (outPos + slen <= OUT_SIZE) {
                if (slen <= 32) {
                  for (let p = 0; p < slen; p++) outBuf[outPos + p] = pool[s + p];
                } else {
                  pool.copy(outBuf, outPos, s, s + slen);
                }
                outPos += slen;
              } else {
                emitRawSlice(pool, s, slen);
              }
            } else if (flags === 1) {
              if (outPos + slen + 2 <= OUT_SIZE) {
                outBuf[outPos++] = 34;
                if (slen <= 32) {
                  for (let p = 0; p < slen; p++) outBuf[outPos + p] = buf[s + p];
                } else {
                  buf.copy(outBuf, outPos, s, s + slen);
                }
                outPos += slen;
                outBuf[outPos++] = 34;
              } else {
                flush();
                outBuf[outPos++] = 34;
                emitRawSlice(buf, s, slen);
                if (outPos >= OUT_SIZE - 2) flush();
                outBuf[outPos++] = 34;
              }
            } else {
              // flags === 2: wrap in quotes and double internal quotes
              if (outPos + slen * 2 + 2 <= OUT_SIZE) {
                outBuf[outPos++] = 34;
                const endS = s + slen;
                for (let p = s; p < endS; p++) {
                  const b = buf[p];
                  outBuf[outPos++] = b;
                  if (b === 34) outBuf[outPos++] = 34;
                }
                outBuf[outPos++] = 34;
              } else {
                flush();
                outBuf[outPos++] = 34;
                const endS = s + slen;
                for (let p = s; p < endS; p++) {
                  if (outPos >= OUT_SIZE - 4) flush();
                  const b = buf[p];
                  outBuf[outPos++] = b;
                  if (b === 34) outBuf[outPos++] = 34;
                }
                if (outPos >= OUT_SIZE - 2) flush();
                outBuf[outPos++] = 34;
              }
            }
          }
        }
      }

      if (outPos >= OUT_SIZE - 2) flush();
      outBuf[outPos++] = 10;
      if (outPos >= FLUSH_AT) flush();
    }

    flush();
  } finally {
    if (fd !== -1) fs.closeSync(fd);
  }
}

const inDir = process.env.MAKEFUN_INPUT_DIR || '/input';
const outDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';

const entries = fs.readdirSync(inDir);
let inFile = '';
for (let i = 0; i < entries.length; i++) {
  if (entries[i].endsWith('.in')) {
    inFile = entries[i];
    break;
  }
}
if (!inFile) {
  throw new Error(`No .in file found in ${inDir}`);
}

const id = inFile.slice(0, -3);
const inPath = path.join(inDir, inFile);
const outPath = path.join(outDir, id + '.out');
const buf = fs.readFileSync(inPath);
processBuffer(buf, outDir, outPath);

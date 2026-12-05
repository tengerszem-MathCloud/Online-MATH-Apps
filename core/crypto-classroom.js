/* ==========================================================================
   Classroom Mastery Code Generator & Hidden Teacher Decoder
   (core/crypto-classroom.js)
   Base32 single-use code: random 16-bit salt + stream-XOR + 16-bit CRC checksum
   Encodes: studentName, date, accuracy, solvedCount, topicId
   Exposes window.CryptoClassroom
   ========================================================================== */

(function (global) {
  'use strict';

  var BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  var PROTOCOL_VERSION = 1;
  var MASTER_SECRET = 'OMATH-CORE-2026-KEY';

  function utf8Encode(str) {
    if (typeof TextEncoder !== 'undefined') {
      return Array.prototype.slice.call(new TextEncoder().encode(str));
    }
    var bytes = [];
    for (var i = 0; i < str.length; i++) {
      var code = str.charCodeAt(i);
      if (code < 0x80) {
        bytes.push(code);
      } else if (code < 0x800) {
        bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
      } else {
        bytes.push(
          0xe0 | (code >> 12),
          0x80 | ((code >> 6) & 0x3f),
          0x80 | (code & 0x3f)
        );
      }
    }
    return bytes;
  }

  function utf8Decode(bytes) {
    if (typeof TextDecoder !== 'undefined') {
      return new TextDecoder('utf-8', { fatal: false }).decode(new Uint8Array(bytes));
    }
    var out = '';
    var i = 0;
    while (i < bytes.length) {
      var c = bytes[i++];
      if (c < 0x80) {
        out += String.fromCharCode(c);
      } else if (c >= 0xc0 && c < 0xe0 && i < bytes.length) {
        out += String.fromCharCode(((c & 0x1f) << 6) | (bytes[i++] & 0x3f));
      } else if (i + 1 < bytes.length) {
        out += String.fromCharCode(
          ((c & 0x0f) << 12) | ((bytes[i++] & 0x3f) << 6) | (bytes[i++] & 0x3f)
        );
      }
    }
    return out;
  }

  function randomSaltBytes() {
    if (global.crypto && typeof global.crypto.getRandomValues === 'function') {
      var buf = new Uint8Array(2);
      global.crypto.getRandomValues(buf);
      return [buf[0], buf[1]];
    }
    return [Math.floor(Math.random() * 256), Math.floor(Math.random() * 256)];
  }

  // Deterministic stream-XOR keystream derived from 16-bit salt + MASTER_SECRET
  function streamXor(bytes, saltHi, saltLo) {
    var seed = ((saltHi << 8) | saltLo) ^ 0x5a3c;
    for (var k = 0; k < MASTER_SECRET.length; k++) {
      seed = (Math.imul(seed, 31) + MASTER_SECRET.charCodeAt(k)) >>> 0;
    }
    var out = new Array(bytes.length);
    var state = seed || 0x13579bdf;
    for (var i = 0; i < bytes.length; i++) {
      // xorshift32
      state ^= (state << 13) >>> 0;
      state ^= state >>> 17;
      state ^= (state << 5) >>> 0;
      out[i] = bytes[i] ^ (state & 0xff);
    }
    return out;
  }

  // CRC-16/CCITT-FALSE
  function crc16(bytes) {
    var crc = 0xffff;
    for (var i = 0; i < bytes.length; i++) {
      crc ^= (bytes[i] & 0xff) << 8;
      for (var bit = 0; bit < 8; bit++) {
        if (crc & 0x8000) {
          crc = ((crc << 1) ^ 0x1021) & 0xffff;
        } else {
          crc = (crc << 1) & 0xffff;
        }
      }
    }
    return crc;
  }

  function base32Encode(bytes) {
    var bits = 0;
    var value = 0;
    var output = '';
    for (var i = 0; i < bytes.length; i++) {
      value = (value << 8) | (bytes[i] & 0xff);
      bits += 8;
      while (bits >= 5) {
        output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
        bits -= 5;
      }
    }
    if (bits > 0) {
      output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
    }
    return output;
  }

  function base32Decode(str) {
    var cleaned = String(str || '')
      .toUpperCase()
      .replace(/[\s\-_]/g, '');
    if (!cleaned) {
      return null;
    }
    var bits = 0;
    var value = 0;
    var bytes = [];
    for (var i = 0; i < cleaned.length; i++) {
      var idx = BASE32_ALPHABET.indexOf(cleaned[i]);
      if (idx === -1) {
        return null;
      }
      value = (value << 5) | idx;
      bits += 5;
      if (bits >= 8) {
        bytes.push((value >>> (bits - 8)) & 0xff);
        bits -= 8;
      }
    }
    return bytes;
  }

  function formatGrouped(code) {
    return code.replace(/(.{4})(?=.)/g, '$1-');
  }

  // Encode YYYY-MM-DD as days since 2020-01-01 (fits in uint16 for >170 years)
  function encodeDateDays(dateInput) {
    var d = dateInput ? new Date(dateInput) : new Date();
    if (isNaN(d.getTime())) {
      d = new Date();
    }
    var utcNow = Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
    var epoch = Date.UTC(2020, 0, 1);
    var days = Math.floor((utcNow - epoch) / 86400000);
    return Math.max(0, Math.min(65535, days));
  }

  function decodeDateDays(days) {
    var epoch = Date.UTC(2020, 0, 1);
    var d = new Date(epoch + days * 86400000);
    var yyyy = d.getUTCFullYear();
    var mm = String(d.getUTCMonth() + 1).padStart(2, '0');
    var dd = String(d.getUTCDate()).padStart(2, '0');
    return yyyy + '-' + mm + '-' + dd;
  }

  function generateCode(data) {
    var studentName = String((data && data.studentName) || '').trim().slice(0, 36);
    if (!studentName) {
      throw new Error('A diák neve kötelező a kód generálásához.');
    }
    var topicId = String((data && data.topicId) || 'general').trim().slice(0, 20);
    var accuracy = Math.max(0, Math.min(100, Math.round(Number(data.accuracy) || 0)));
    var solvedCount = Math.max(0, Math.min(65535, Math.round(Number(data.solvedCount) || 0)));
    var dateDays = encodeDateDays(data && data.date);

    var nameBytes = utf8Encode(studentName).slice(0, 48);
    var topicBytes = utf8Encode(topicId).slice(0, 24);

    // Plaintext body: [dateHi, dateLo, accuracy, solvedHi, solvedLo, topicLen, ...topic, nameLen, ...name]
    var plain = [
      (dateDays >> 8) & 0xff,
      dateDays & 0xff,
      accuracy & 0xff,
      (solvedCount >> 8) & 0xff,
      solvedCount & 0xff,
      topicBytes.length & 0xff
    ]
      .concat(topicBytes)
      .concat([nameBytes.length & 0xff])
      .concat(nameBytes);

    var salt = randomSaltBytes();
    var cipher = streamXor(plain, salt[0], salt[1]);

    var frame = [PROTOCOL_VERSION, salt[0], salt[1]].concat(cipher);
    var sum = crc16(frame);
    frame.push((sum >> 8) & 0xff, sum & 0xff);

    return formatGrouped(base32Encode(frame));
  }

  function decodeCode(rawCode) {
    var cleaned = String(rawCode || '').trim();
    if (!cleaned) {
      return { valid: false, error: 'Üres kód' };
    }
    var bytes = base32Decode(cleaned);
    if (!bytes || bytes.length < 11) {
      return { valid: false, error: 'Érvénytelen Base32 formátum' };
    }

    var bodyEnd = bytes.length - 2;
    var expectedCrc = (bytes[bodyEnd] << 8) | bytes[bodyEnd + 1];
    var actualCrc = crc16(bytes.slice(0, bodyEnd));
    if (expectedCrc !== actualCrc) {
      return { valid: false, error: 'Hibás ellenőrző összeg (módosított vagy elgépelt kód)' };
    }

    var version = bytes[0];
    if (version !== PROTOCOL_VERSION) {
      return { valid: false, error: 'Nem támogatott kódverzió' };
    }

    var saltHi = bytes[1];
    var saltLo = bytes[2];
    var cipher = bytes.slice(3, bodyEnd);
    var plain = streamXor(cipher, saltHi, saltLo);

    if (plain.length < 7) {
      return { valid: false, error: 'Sérült adatmezők' };
    }

    var dateDays = (plain[0] << 8) | plain[1];
    var accuracy = plain[2];
    var solvedCount = (plain[3] << 8) | plain[4];
    var topicLen = plain[5];
    var cursor = 6;

    if (cursor + topicLen + 1 > plain.length) {
      return { valid: false, error: 'Sérült témakör adat' };
    }
    var topicId = utf8Decode(plain.slice(cursor, cursor + topicLen));
    cursor += topicLen;

    var nameLen = plain[cursor++];
    if (cursor + nameLen !== plain.length) {
      return { valid: false, error: 'Sérült név adat' };
    }
    var studentName = utf8Decode(plain.slice(cursor, cursor + nameLen));

    return {
      valid: true,
      studentName: studentName,
      date: decodeDateDays(dateDays),
      accuracy: accuracy,
      solvedCount: solvedCount,
      topicId: topicId,
      saltHex: ((saltHi << 8) | saltLo).toString(16).toUpperCase().padStart(4, '0'),
      normalizedCode: cleaned.toUpperCase().replace(/[\s\-_]/g, '')
    };
  }

  function decodeBulk(multilineText) {
    var lines = String(multilineText || '').split(/\r?\n/);
    var seenCodes = Object.create(null);
    var results = [];

    for (var i = 0; i < lines.length; i++) {
      var raw = lines[i].trim();
      if (!raw) {
        continue;
      }
      var decoded = decodeCode(raw);
      var duplicate = false;
      if (decoded.valid) {
        if (seenCodes[decoded.normalizedCode]) {
          duplicate = true;
        } else {
          seenCodes[decoded.normalizedCode] = true;
        }
      }
      results.push(
        Object.assign(
          {
            line: i + 1,
            raw: raw,
            duplicate: duplicate
          },
          decoded
        )
      );
    }
    return results;
  }

  global.CryptoClassroom = {
    generateCode: generateCode,
    decodeCode: decodeCode,
    decodeBulk: decodeBulk
  };
})(window);

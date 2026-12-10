/* ==========================================================================
   Classroom Crypto & Hidden Teacher Decoder
   Salted Stream-XOR + 16-bit CRC-CCITT + Base32 (RFC 4648)
   ========================================================================== */

(function (global) {
  "use strict";

  const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const BASE32_LOOKUP = Object.create(null);
  for (let i = 0; i < BASE32_ALPHABET.length; i++) {
    BASE32_LOOKUP[BASE32_ALPHABET[i]] = i;
  }

  const SECRET_KEY = "GYAKORLO#SOROZATOK#2026#HU";
  const PAYLOAD_VERSION = "V1";

  function formatDuration(totalSeconds) {
    const safe = Math.max(0, Math.floor(Number(totalSeconds) || 0));
    const mins = Math.floor(safe / 60);
    const secs = safe % 60;
    return String(mins).padStart(2, "0") + ":" + String(secs).padStart(2, "0");
  }

  function getRandomSalt() {
    const salt = new Uint8Array(2);
    if (global.crypto && typeof global.crypto.getRandomValues === "function") {
      global.crypto.getRandomValues(salt);
    } else {
      salt[0] = Math.floor(Math.random() * 256);
      salt[1] = Math.floor(Math.random() * 256);
    }
    return salt;
  }

  function crc16Ccitt(bytes) {
    let crc = 0xffff;
    for (let i = 0; i < bytes.length; i++) {
      crc ^= bytes[i] << 8;
      for (let bit = 0; bit < 8; bit++) {
        if (crc & 0x8000) {
          crc = ((crc << 1) ^ 0x1021) & 0xffff;
        } else {
          crc = (crc << 1) & 0xffff;
        }
      }
    }
    return crc & 0xffff;
  }

  function generateKeystream(length, salt0, salt1) {
    // Seed a 32-bit state from SECRET_KEY and the 16-bit random salt (FNV-1a)
    let state = 0x811c9dc5;
    for (let i = 0; i < SECRET_KEY.length; i++) {
      state ^= SECRET_KEY.charCodeAt(i);
      state = Math.imul(state, 0x01000193) >>> 0;
    }
    state ^= salt0;
    state = Math.imul(state, 0x01000193) >>> 0;
    state ^= salt1;
    state = Math.imul(state, 0x01000193) >>> 0;

    if (state === 0) {
      state = 0x9e3779b9;
    }

    const stream = new Uint8Array(length);
    for (let i = 0; i < length; i++) {
      // xorshift32
      state ^= (state << 13) >>> 0;
      state ^= state >>> 17;
      state ^= (state << 5) >>> 0;
      state = state >>> 0;
      stream[i] = (state ^ (state >>> 8) ^ (state >>> 16)) & 0xff;
    }
    return stream;
  }

  function base32Encode(bytes) {
    let bits = 0;
    let value = 0;
    let output = "";

    for (let i = 0; i < bytes.length; i++) {
      value = (value << 8) | bytes[i];
      bits += 8;
      while (bits >= 5) {
        output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
        bits -= 5;
      }
    }
    if (bits > 0) {
      output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
    }

    // Group in blocks of 5 characters for readability
    return output.replace(/(.{5})(?=.)/g, "$1-");
  }

  function base32Decode(rawText) {
    const cleaned = String(rawText || "")
      .toUpperCase()
      .replace(/[\s-]+/g, "")
      .replace(/=+$/, "");

    if (cleaned.length < 8) {
      return null;
    }

    let bits = 0;
    let value = 0;
    const out = [];

    for (let i = 0; i < cleaned.length; i++) {
      const ch = cleaned[i];
      const idx = BASE32_LOOKUP[ch];
      if (idx === undefined) {
        return null;
      }
      value = (value << 5) | idx;
      bits += 5;
      if (bits >= 8) {
        out.push((value >>> (bits - 8)) & 0xff);
        bits -= 8;
      }
    }

    // Reject if leftover padding bits are non-zero (detects tail tampering)
    if (bits > 0) {
      const mask = (1 << bits) - 1;
      if ((value & mask) !== 0) {
        return null;
      }
    }

    return new Uint8Array(out);
  }

  function computeChecksumWithSecret(salt0, salt1, payloadBytes) {
    const secretBytes = new TextEncoder().encode(SECRET_KEY);
    const combined = new Uint8Array(2 + payloadBytes.length + secretBytes.length);
    combined[0] = salt0;
    combined[1] = salt1;
    combined.set(payloadBytes, 2);
    combined.set(secretBytes, 2 + payloadBytes.length);
    return crc16Ccitt(combined);
  }

  function encodeVerificationCode(data) {
    const cleanName = String(data.name || "").replace(/\|/g, " ").trim();
    const dateStr = String(data.date || new Date().toISOString().slice(0, 10));
    const solved = Math.max(0, Math.floor(Number(data.solved) || 0));
    const total = Math.max(1, Math.floor(Number(data.total) || 8));
    const accuracy = Math.max(0, Math.min(100, Math.round(Number(data.accuracy) || 0)));
    const elapsedSec = Math.max(0, Math.floor(Number(data.elapsedSec) || 0));

    const payloadString = [
      PAYLOAD_VERSION,
      dateStr,
      solved,
      total,
      accuracy,
      elapsedSec,
      cleanName
    ].join("|");

    const payloadBytes = new TextEncoder().encode(payloadString);
    const salt = getRandomSalt();
    const checksum = computeChecksumWithSecret(salt[0], salt[1], payloadBytes);

    const plain = new Uint8Array(payloadBytes.length + 2);
    plain.set(payloadBytes, 0);
    plain[payloadBytes.length] = (checksum >>> 8) & 0xff;
    plain[payloadBytes.length + 1] = checksum & 0xff;

    const keystream = generateKeystream(plain.length, salt[0], salt[1]);
    const frame = new Uint8Array(2 + plain.length);
    frame[0] = salt[0];
    frame[1] = salt[1];
    for (let i = 0; i < plain.length; i++) {
      frame[2 + i] = plain[i] ^ keystream[i];
    }

    return base32Encode(frame);
  }

  function decodeVerificationCode(code) {
    const frame = base32Decode(code);
    if (!frame || frame.length < 6) {
      return { valid: false };
    }

    const salt0 = frame[0];
    const salt1 = frame[1];
    const cipherLen = frame.length - 2;
    const keystream = generateKeystream(cipherLen, salt0, salt1);

    const plain = new Uint8Array(cipherLen);
    for (let i = 0; i < cipherLen; i++) {
      plain[i] = frame[2 + i] ^ keystream[i];
    }

    const payloadBytes = plain.slice(0, plain.length - 2);
    const embeddedCrc = (plain[plain.length - 2] << 8) | plain[plain.length - 1];
    const expectedCrc = computeChecksumWithSecret(salt0, salt1, payloadBytes);

    if (embeddedCrc !== expectedCrc) {
      return { valid: false };
    }

    let decodedStr;
    try {
      decodedStr = new TextDecoder("utf-8", { fatal: true }).decode(payloadBytes);
    } catch (_err) {
      return { valid: false };
    }

    const parts = decodedStr.split("|");
    if (parts.length < 7 || parts[0] !== PAYLOAD_VERSION) {
      return { valid: false };
    }

    const date = parts[1];
    const solved = Number(parts[2]);
    const total = Number(parts[3]);
    const accuracy = Number(parts[4]);
    const elapsedSec = Number(parts[5]);
    const name = parts.slice(6).join("|").trim();

    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
      !Number.isInteger(solved) ||
      !Number.isInteger(total) ||
      !Number.isInteger(accuracy) ||
      !Number.isInteger(elapsedSec) ||
      solved < 0 ||
      total <= 0 ||
      solved > total ||
      accuracy < 0 ||
      accuracy > 100 ||
      elapsedSec < 0 ||
      !name
    ) {
      return { valid: false };
    }

    return {
      valid: true,
      name: name,
      date: date,
      solved: solved,
      total: total,
      accuracy: accuracy,
      elapsedSec: elapsedSec,
      formattedTime: formatDuration(elapsedSec)
    };
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function initTeacherDecoder(options) {
    const opts = options || {};
    const triggerEl = document.getElementById(opts.triggerId || "app-title-trigger");
    const modalEl = document.getElementById(opts.modalId || "teacher-decoder-modal");
    const textareaEl = document.getElementById(opts.textareaId || "decoder-input");
    const decodeBtn = document.getElementById(opts.decodeBtnId || "decoder-run-btn");
    const closeBtn = document.getElementById(opts.closeBtnId || "decoder-close-btn");
    const closeXBtn = document.getElementById(opts.closeXBtnId || "decoder-close-x");
    const tbodyEl = document.getElementById(opts.tbodyId || "decoder-results-body");
    const tableWrapEl = document.getElementById(opts.tableWrapId || "decoder-table-wrap");

    if (!modalEl) {
      return;
    }

    function openModal() {
      modalEl.classList.remove("hidden");
      modalEl.setAttribute("aria-hidden", "false");
      if (textareaEl) {
        setTimeout(function () {
          textareaEl.focus();
        }, 30);
      }
    }

    function closeModal() {
      modalEl.classList.add("hidden");
      modalEl.setAttribute("aria-hidden", "true");
    }

    // Trigger 1: 5 rapid clicks within 2 seconds on the top-left title
    if (triggerEl) {
      let clickTimes = [];
      triggerEl.addEventListener("click", function () {
        const now = Date.now();
        clickTimes = clickTimes.filter(function (ts) {
          return now - ts <= 2000;
        });
        clickTimes.push(now);
        if (clickTimes.length >= 5) {
          clickTimes = [];
          openModal();
        }
      });
    }

    // Trigger 2: Ctrl + Shift + D
    document.addEventListener("keydown", function (e) {
      if (e.ctrlKey && e.shiftKey && e.key && e.key.toLowerCase() === "d") {
        e.preventDefault();
        if (modalEl.classList.contains("hidden")) {
          openModal();
        } else {
          closeModal();
        }
      } else if (e.key === "Escape" && !modalEl.classList.contains("hidden")) {
        closeModal();
      }
    });

    if (closeBtn) {
      closeBtn.addEventListener("click", closeModal);
    }
    if (closeXBtn) {
      closeXBtn.addEventListener("click", closeModal);
    }
    modalEl.addEventListener("click", function (e) {
      if (e.target === modalEl) {
        closeModal();
      }
    });

    if (decodeBtn && textareaEl && tbodyEl) {
      decodeBtn.addEventListener("click", function () {
        const lines = textareaEl.value
          .split(/\r?\n/)
          .map(function (l) {
            return l.trim();
          })
          .filter(Boolean);

        tbodyEl.innerHTML = "";
        if (tableWrapEl) {
          tableWrapEl.classList.toggle("hidden", lines.length === 0);
        }

        lines.forEach(function (line) {
          const result = decodeVerificationCode(line);
          const tr = document.createElement("tr");

          if (result.valid) {
            tr.innerHTML =
              '<td><span class="status-badge valid">Hiteles</span></td>' +
              "<td>" + escapeHtml(result.name) + "</td>" +
              "<td>" + escapeHtml(result.date) + "</td>" +
              "<td>" + escapeHtml(result.solved + "/" + result.total) + "</td>" +
              "<td>" + escapeHtml(result.accuracy + "%") + "</td>" +
              "<td>" + escapeHtml(result.formattedTime) + "</td>";
          } else {
            tr.innerHTML =
              '<td><span class="status-badge invalid">Hamisított / Hibás</span></td>' +
              "<td>–</td>" +
              "<td>–</td>" +
              "<td>–</td>" +
              "<td>–</td>" +
              "<td>–</td>";
          }

          tbodyEl.appendChild(tr);
        });
      });
    }
  }

  global.ClassroomCrypto = {
    encodeVerificationCode: encodeVerificationCode,
    decodeVerificationCode: decodeVerificationCode,
    formatDuration: formatDuration,
    initTeacherDecoder: initTeacherDecoder
  };
})(window);

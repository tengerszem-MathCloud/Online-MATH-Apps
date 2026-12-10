/* ==========================================================================
   Gyakorlo Engine — Randomized Task Bank, 4-Min Timer & Grokking Feedback
   ========================================================================== */

(function (global) {
  "use strict";

  const STRINGS = {
    placeholderSingle: "Írd be a végeredményt...",
    placeholderTwoRoots: "Add meg mindkét értéket pontosvesszővel (pl. 5; -6)...",
    btnCheck: "Ellenőrzés",
    btnNext: "Következő feladat",
    btnResults: "Eredmények megtekintése",
    btnCopy: "Kód másolása",
    btnCopied: "Másolva!",
    msgCorrect: "Helyes válasz! Szép munka.",
    msgTimeout: "Lejárt a 4 perces időkeret erre a feladatra!",
    msgGenericWrong: "Nem jó válasz. Ellenőrizd a képletet, az előjeleket és a számolást!",
    msgEmptyName: "Kérlek, írd be a teljes nevedet a kód generálásához!"
  };

  function GyakorloEngine(config) {
    this.config = Object.assign(
      {
        taskBankUrl: "tasks/sorozatok_osszeg.json",
        flags: {
          feladatbank_sorsolas: true,
          idozito: true,
          classroom_kod: true,
          adaptiv_fading: false,
          begepeles_teszt: false
        }
      },
      config || {}
    );

    this.timeLimitSec = 240;
    this.sessionTasks = [];
    this.currentIndex = 0;
    this.remainingSec = 240;
    this.timerInterval = null;
    this.taskLocked = false;
    this.codeGenerated = false;

    this.stats = {
      solvedCount: 0,
      totalAttempts: 0,
      totalElapsedSec: 0,
      results: []
    };

    this.els = {};
  }

  GyakorloEngine.prototype.cacheDom = function () {
    this.els = {
      loadingView: document.getElementById("loading-view"),
      practiceView: document.getElementById("practice-view"),
      completionView: document.getElementById("completion-view"),

      progressText: document.getElementById("progress-text"),
      levelBadge: document.getElementById("level-badge"),
      timerBadge: document.getElementById("timer-badge"),
      timerText: document.getElementById("timer-text"),
      progressFill: document.getElementById("progress-fill"),

      taskTypeName: document.getElementById("task-type-name"),
      taskPrompt: document.getElementById("task-prompt"),
      previewValue: document.getElementById("preview-value"),
      answerInput: document.getElementById("answer-input"),
      quickBtns: Array.from(document.querySelectorAll(".quick-btn")),
      feedbackBanner: document.getElementById("feedback-banner"),
      checkBtn: document.getElementById("check-btn"),
      nextBtn: document.getElementById("next-btn"),

      statSolved: document.getElementById("stat-solved"),
      statAccuracy: document.getElementById("stat-accuracy"),
      statTime: document.getElementById("stat-time"),

      studentNameInput: document.getElementById("student-name-input"),
      nameAlert: document.getElementById("name-alert"),
      generateCodeBtn: document.getElementById("generate-code-btn"),
      codeResultBox: document.getElementById("code-result-box"),
      generatedCodeDisplay: document.getElementById("generated-code-display"),
      copyCodeBtn: document.getElementById("copy-code-btn")
    };
  };

  GyakorloEngine.prototype.init = async function () {
    this.cacheDom();
    this.bindEvents();

    if (global.ClassroomCrypto && typeof global.ClassroomCrypto.initTeacherDecoder === "function") {
      global.ClassroomCrypto.initTeacherDecoder();
    }

    try {
      const response = await fetch(this.config.taskBankUrl, { cache: "no-store" });
      if (!response.ok) {
        throw new Error("HTTP " + response.status);
      }
      const bank = await response.json();
      this.setupSession(bank);
    } catch (err) {
      if (this.els.loadingView) {
        this.els.loadingView.textContent = "Hiba történt a feladatbank betöltésekor: " + err.message;
      }
      console.error("Task bank load error:", err);
    }
  };

  GyakorloEngine.prototype.setupSession = function (bank) {
    this.timeLimitSec = Number(bank.feladat_ido_limit_mp) || 240;

    const drawn = [];
    const tipusok = Array.isArray(bank.tipusok) ? bank.tipusok : [];

    tipusok.forEach(function (tipus) {
      if (!tipus.variansok || tipus.variansok.length === 0) {
        return;
      }
      const randomIdx = Math.floor(Math.random() * tipus.variansok.length);
      const chosen = tipus.variansok[randomIdx];
      drawn.push({
        tipus_id: tipus.tipus_id,
        szint: tipus.szint,
        nev: tipus.nev,
        bemenet_tipus: tipus.bemenet_tipus,
        altalanos_hibak: tipus.altalanos_hibak || [],
        varians: chosen
      });
    });

    // Sort ascending by szint (2.1 -> 2.8)
    drawn.sort(function (a, b) {
      return parseFloat(a.szint) - parseFloat(b.szint);
    });

    this.sessionTasks = drawn;
    this.currentIndex = 0;
    this.stats = {
      solvedCount: 0,
      totalAttempts: 0,
      totalElapsedSec: 0,
      results: []
    };

    if (this.els.loadingView) {
      this.els.loadingView.classList.add("hidden");
    }
    if (this.els.practiceView) {
      this.els.practiceView.classList.remove("hidden");
    }

    this.renderCurrentTask();
  };

  GyakorloEngine.prototype.bindEvents = function () {
    const self = this;

    if (this.els.answerInput) {
      this.els.answerInput.addEventListener("input", function () {
        self.updatePreview();
      });

      this.els.answerInput.addEventListener("keydown", function (e) {
        if (e.key === "Enter") {
          e.preventDefault();
          if (!self.taskLocked) {
            self.handleCheck();
          } else if (self.els.nextBtn && !self.els.nextBtn.classList.contains("hidden")) {
            self.handleNext();
          }
        }
      });
    }

    this.els.quickBtns.forEach(function (btn) {
      btn.addEventListener("click", function () {
        if (self.taskLocked || !self.els.answerInput) {
          return;
        }
        const keyVal = btn.getAttribute("data-key");
        if (keyVal === "CLEAR") {
          self.els.answerInput.value = "";
        } else {
          const input = self.els.answerInput;
          const start = typeof input.selectionStart === "number" ? input.selectionStart : input.value.length;
          const end = typeof input.selectionEnd === "number" ? input.selectionEnd : input.value.length;
          const insertText = keyVal === ";" ? "; " : keyVal;
          input.value = input.value.slice(0, start) + insertText + input.value.slice(end);
          const newPos = start + insertText.length;
          if (typeof input.setSelectionRange === "function") {
            input.setSelectionRange(newPos, newPos);
          }
        }
        self.els.answerInput.focus();
        self.updatePreview();
      });
    });

    if (this.els.checkBtn) {
      this.els.checkBtn.addEventListener("click", function () {
        self.handleCheck();
      });
    }

    if (this.els.nextBtn) {
      this.els.nextBtn.addEventListener("click", function () {
        self.handleNext();
      });
    }

    if (this.els.generateCodeBtn) {
      this.els.generateCodeBtn.addEventListener("click", function () {
        self.handleGenerateCode();
      });
    }

    if (this.els.studentNameInput) {
      this.els.studentNameInput.addEventListener("keydown", function (e) {
        if (e.key === "Enter" && !self.codeGenerated) {
          e.preventDefault();
          self.handleGenerateCode();
        }
      });
    }

    if (this.els.copyCodeBtn) {
      this.els.copyCodeBtn.addEventListener("click", function () {
        self.handleCopyCode();
      });
    }
  };

  GyakorloEngine.prototype.formatClock = function (sec) {
    const safe = Math.max(0, Math.floor(sec));
    const m = Math.floor(safe / 60);
    const s = safe % 60;
    return String(m).padStart(2, "0") + ":" + String(s).padStart(2, "0");
  };

  GyakorloEngine.prototype.stopTimer = function () {
    if (this.timerInterval !== null) {
      clearInterval(this.timerInterval);
      this.timerInterval = null;
    }
  };

  GyakorloEngine.prototype.updateTimerDisplay = function () {
    if (this.els.timerText) {
      this.els.timerText.textContent = this.formatClock(this.remainingSec);
    }
    if (this.els.timerBadge) {
      this.els.timerBadge.classList.remove("timer-warning", "timer-danger");
      if (this.remainingSec < 20) {
        this.els.timerBadge.classList.add("timer-danger");
      } else if (this.remainingSec < 60) {
        this.els.timerBadge.classList.add("timer-warning");
      }
    }
  };

  GyakorloEngine.prototype.startTimer = function () {
    this.stopTimer();
    this.remainingSec = this.timeLimitSec;
    this.updateTimerDisplay();

    if (!this.config.flags.idozito) {
      return;
    }

    const self = this;
    this.timerInterval = setInterval(function () {
      self.remainingSec -= 1;
      self.updateTimerDisplay();

      if (self.remainingSec <= 0) {
        self.remainingSec = 0;
        self.updateTimerDisplay();
        self.handleTimeout();
      }
    }, 1000);
  };

  GyakorloEngine.prototype.setInputsDisabled = function (disabled) {
    if (this.els.answerInput) {
      this.els.answerInput.disabled = disabled;
    }
    this.els.quickBtns.forEach(function (btn) {
      btn.disabled = disabled;
    });
    if (this.els.checkBtn) {
      this.els.checkBtn.disabled = disabled;
    }
  };

  GyakorloEngine.prototype.renderCurrentTask = function () {
    const task = this.sessionTasks[this.currentIndex];
    if (!task) {
      this.showCompletion();
      return;
    }

    this.taskLocked = false;
    const total = this.sessionTasks.length;

    if (this.els.progressText) {
      this.els.progressText.textContent = (this.currentIndex + 1) + " / " + total;
    }
    if (this.els.levelBadge) {
      this.els.levelBadge.textContent = "Szint " + task.szint;
    }
    if (this.els.progressFill) {
      this.els.progressFill.style.width = ((this.currentIndex / total) * 100) + "%";
    }
    if (this.els.taskTypeName) {
      this.els.taskTypeName.textContent = task.nev;
    }
    if (this.els.taskPrompt) {
      this.els.taskPrompt.textContent = task.varians.feladat;
    }

    if (this.els.answerInput) {
      this.els.answerInput.value = "";
      this.els.answerInput.placeholder =
        task.bemenet_tipus === "ket_gyok_halmaz"
          ? STRINGS.placeholderTwoRoots
          : STRINGS.placeholderSingle;
    }

    this.setInputsDisabled(false);

    if (this.els.feedbackBanner) {
      this.els.feedbackBanner.className = "feedback-banner hidden";
      this.els.feedbackBanner.textContent = "";
    }

    if (this.els.checkBtn) {
      this.els.checkBtn.classList.remove("hidden");
      this.els.checkBtn.textContent = STRINGS.btnCheck;
    }
    if (this.els.nextBtn) {
      this.els.nextBtn.classList.add("hidden");
      this.els.nextBtn.textContent =
        this.currentIndex === total - 1 ? STRINGS.btnResults : STRINGS.btnNext;
    }

    this.updatePreview();
    this.startTimer();
    this.typesetMath([this.els.taskPrompt]);

    if (this.els.answerInput) {
      this.els.answerInput.focus();
    }
  };

  GyakorloEngine.prototype.normalizeNumericString = function (str) {
    return String(str || "")
      .trim()
      .replace(/\u2212/g, "-")
      .replace(/\s+/g, "")
      .replace(/,/g, ".");
  };

  GyakorloEngine.prototype.parseSingleNumber = function (raw) {
    const normalized = this.normalizeNumericString(raw);
    if (!normalized || !/^[+-]?(\d+(\.\d+)?|\.\d+)$/.test(normalized)) {
      return null;
    }
    const num = Number(normalized);
    return Number.isFinite(num) ? { num: num, normalized: normalized } : null;
  };

  GyakorloEngine.prototype.parseTwoRootTokens = function (raw) {
    const trimmed = String(raw || "").trim().replace(/\u2212/g, "-");
    if (!trimmed) {
      return [];
    }
    let parts;
    if (/[;,]/.test(trimmed)) {
      parts = trimmed.split(/[;,]+/);
    } else {
      parts = trimmed.split(/\s+/);
    }
    return parts
      .map(function (p) {
        return p.trim();
      })
      .filter(Boolean);
  };

  GyakorloEngine.prototype.updatePreview = function () {
    if (!this.els.previewValue || !this.els.answerInput) {
      return;
    }
    const task = this.sessionTasks[this.currentIndex];
    const raw = this.els.answerInput.value.trim();
    if (!raw) {
      this.els.previewValue.textContent = "–";
      return;
    }

    if (task && task.bemenet_tipus === "ket_gyok_halmaz") {
      const tokens = this.parseTwoRootTokens(raw);
      this.els.previewValue.textContent = tokens.join(" ; ");
    } else {
      const parsed = this.parseSingleNumber(raw);
      this.els.previewValue.textContent = parsed ? String(parsed.num).replace(".", ",") : raw;
    }
  };

  GyakorloEngine.prototype.showFeedback = function (type, message) {
    if (!this.els.feedbackBanner) {
      return;
    }
    this.els.feedbackBanner.className = "feedback-banner feedback-" + type;
    this.els.feedbackBanner.textContent = message;
    this.typesetMath([this.els.feedbackBanner]);
  };

  GyakorloEngine.prototype.findGeneralHint = function (task, feltetel) {
    const list = task.altalanos_hibak || [];
    for (let i = 0; i < list.length; i++) {
      if (list[i].feltetel === feltetel) {
        return list[i].uzenet;
      }
    }
    return null;
  };

  GyakorloEngine.prototype.lookupSpecificHint = function (hibajelzesek, rawToken) {
    if (!hibajelzesek) {
      return null;
    }
    const trimmed = String(rawToken || "").trim().replace(/\u2212/g, "-");
    if (Object.prototype.hasOwnProperty.call(hibajelzesek, trimmed)) {
      return hibajelzesek[trimmed];
    }
    const dotForm = trimmed.replace(/,/g, ".");
    if (Object.prototype.hasOwnProperty.call(hibajelzesek, dotForm)) {
      return hibajelzesek[dotForm];
    }
    const commaForm = dotForm.replace(/\./g, ",");
    if (Object.prototype.hasOwnProperty.call(hibajelzesek, commaForm)) {
      return hibajelzesek[commaForm];
    }
    const parsed = this.parseSingleNumber(trimmed);
    if (parsed) {
      const numStr = String(parsed.num);
      if (Object.prototype.hasOwnProperty.call(hibajelzesek, numStr)) {
        return hibajelzesek[numStr];
      }
      const numComma = numStr.replace(".", ",");
      if (Object.prototype.hasOwnProperty.call(hibajelzesek, numComma)) {
        return hibajelzesek[numComma];
      }
    }
    return null;
  };

  GyakorloEngine.prototype.evaluateAnswer = function (task, rawInput) {
    const expectedNums = task.varians.valaszok.map(Number);
    const hibajelzesek = task.varians.hibajelzesek || {};

    if (task.bemenet_tipus === "ket_gyok_halmaz") {
      const tokens = this.parseTwoRootTokens(rawInput);
      if (tokens.length === 0) {
        return { correct: false, hint: STRINGS.msgGenericWrong };
      }

      const parsedNums = [];
      let allValid = true;
      for (let i = 0; i < tokens.length; i++) {
        const p = this.parseSingleNumber(tokens[i]);
        if (!p) {
          allValid = false;
          break;
        }
        parsedNums.push(p.num);
      }

      if (allValid && parsedNums.length === expectedNums.length) {
        const sortedActual = parsedNums.slice().sort(function (a, b) { return a - b; });
        const sortedExpected = expectedNums.slice().sort(function (a, b) { return a - b; });
        let allMatch = true;
        for (let i = 0; i < sortedExpected.length; i++) {
          if (Math.abs(sortedActual[i] - sortedExpected[i]) > 1e-9) {
            allMatch = false;
            break;
          }
        }
        if (allMatch) {
          return { correct: true };
        }
      }

      // Specific hint check (single token or exact raw string)
      if (tokens.length === 1) {
        const specific = this.lookupSpecificHint(hibajelzesek, tokens[0]);
        if (specific) {
          return { correct: false, hint: specific };
        }
        const oneRootHint = this.findGeneralHint(task, "csak_egy_gyok");
        if (oneRootHint) {
          return { correct: false, hint: oneRootHint };
        }
      } else if (allValid && parsedNums.length === 2) {
        // Check if duplicate single root entered (e.g., "5; 5")
        if (Math.abs(parsedNums[0] - parsedNums[1]) <= 1e-9) {
          const specificDup = this.lookupSpecificHint(hibajelzesek, String(parsedNums[0]));
          if (specificDup) {
            return { correct: false, hint: specificDup };
          }
          const oneRootHint = this.findGeneralHint(task, "csak_egy_gyok");
          if (oneRootHint) {
            return { correct: false, hint: oneRootHint };
          }
        }
        // Check if negated roots entered (e.g., "-5; 6" when expected is "5; -6")
        const negatedExpected = expectedNums.map(function (v) { return -v; }).sort(function (a, b) { return a - b; });
        const sortedActual = parsedNums.slice().sort(function (a, b) { return a - b; });
        if (
          Math.abs(sortedActual[0] - negatedExpected[0]) <= 1e-9 &&
          Math.abs(sortedActual[1] - negatedExpected[1]) <= 1e-9
        ) {
          const signHint = this.findGeneralHint(task, "forditott_elojel");
          if (signHint) {
            return { correct: false, hint: signHint };
          }
        }
      }

      const rawSpecific = this.lookupSpecificHint(hibajelzesek, rawInput);
      if (rawSpecific) {
        return { correct: false, hint: rawSpecific };
      }

      return { correct: false, hint: STRINGS.msgGenericWrong };
    }

    // Single-number task ("egyetlen_szam")
    const parsed = this.parseSingleNumber(rawInput);
    const expected = expectedNums[0];

    if (parsed && Math.abs(parsed.num - expected) <= 1e-9) {
      return { correct: true };
    }

    const specificHint = this.lookupSpecificHint(hibajelzesek, rawInput);
    if (specificHint) {
      return { correct: false, hint: specificHint };
    }

    // General heuristics for altalanos_hibak
    if (parsed) {
      const val = parsed.num;
      if (task.tipus_id === 7 && (val <= 0 || !Number.isInteger(val))) {
        const negHint = this.findGeneralHint(task, "negativ_gyok_megadva");
        if (negHint) {
          return { correct: false, hint: negHint };
        }
      }
      if (task.tipus_id === 2 && Math.abs(val - 2 * expected) <= 1e-9) {
        const h = this.findGeneralHint(task, "nem_osztott_kettovel");
        if (h) return { correct: false, hint: h };
      }
      if (task.tipus_id === 3 && Math.abs(val - (expected + 1)) <= 1e-9) {
        const h = this.findGeneralHint(task, "plusz_egy_kitevo");
        if (h) return { correct: false, hint: h };
      }
      if (task.tipus_id === 4) {
        if (Math.abs(val - -expected) <= 1e-9) {
          const h = this.findGeneralHint(task, "pozitiv_elojel_hiba");
          if (h) return { correct: false, hint: h };
        }
        if (Math.abs(val - 2 * expected) <= 1e-9) {
          const h = this.findGeneralHint(task, "felezes_lemaradt");
          if (h) return { correct: false, hint: h };
        }
      }
      if (task.tipus_id === 8 && Math.abs(val - -expected) <= 1e-9) {
        const h = this.findGeneralHint(task, "elojel_hiba");
        if (h) return { correct: false, hint: h };
      }
    }

    return { correct: false, hint: STRINGS.msgGenericWrong };
  };

  GyakorloEngine.prototype.handleCheck = function () {
    if (this.taskLocked || !this.els.answerInput) {
      return;
    }

    const raw = this.els.answerInput.value.trim();
    if (!raw) {
      this.els.answerInput.focus();
      return;
    }

    const task = this.sessionTasks[this.currentIndex];
    this.stats.totalAttempts += 1;

    const evaluation = this.evaluateAnswer(task, raw);
    if (evaluation.correct) {
      this.stopTimer();
      this.taskLocked = true;
      this.setInputsDisabled(true);

      const spentSec = Math.max(1, this.timeLimitSec - this.remainingSec);
      this.stats.solvedCount += 1;
      this.stats.totalElapsedSec += spentSec;
      this.stats.results.push({
        id: task.varians.id,
        solved: true,
        lejart: false,
        spentSec: spentSec
      });

      this.showFeedback("success", STRINGS.msgCorrect);
      if (this.els.checkBtn) {
        this.els.checkBtn.classList.add("hidden");
      }
      if (this.els.nextBtn) {
        this.els.nextBtn.classList.remove("hidden");
        this.els.nextBtn.focus();
      }
    } else {
      this.showFeedback("error", evaluation.hint || STRINGS.msgGenericWrong);
      this.els.answerInput.focus();
    }
  };

  GyakorloEngine.prototype.handleTimeout = function () {
    if (this.taskLocked) {
      return;
    }
    this.stopTimer();
    this.taskLocked = true;
    this.setInputsDisabled(true);

    const task = this.sessionTasks[this.currentIndex];
    this.stats.totalElapsedSec += this.timeLimitSec;
    this.stats.results.push({
      id: task ? task.varians.id : "unknown",
      solved: false,
      lejart: true,
      spentSec: this.timeLimitSec
    });

    this.showFeedback("timeout", STRINGS.msgTimeout);
    if (this.els.checkBtn) {
      this.els.checkBtn.classList.add("hidden");
    }
    if (this.els.nextBtn) {
      this.els.nextBtn.classList.remove("hidden");
      this.els.nextBtn.focus();
    }
  };

  GyakorloEngine.prototype.handleNext = function () {
    this.currentIndex += 1;
    if (this.currentIndex >= this.sessionTasks.length) {
      this.showCompletion();
    } else {
      this.renderCurrentTask();
    }
  };

  GyakorloEngine.prototype.computeAccuracy = function () {
    const total = this.sessionTasks.length || 8;
    const denom = Math.max(total, this.stats.totalAttempts);
    return Math.round((this.stats.solvedCount / denom) * 100);
  };

  GyakorloEngine.prototype.showCompletion = function () {
    this.stopTimer();
    const total = this.sessionTasks.length || 8;
    const accuracy = this.computeAccuracy();

    if (this.els.progressText) {
      this.els.progressText.textContent = total + " / " + total;
    }
    if (this.els.progressFill) {
      this.els.progressFill.style.width = "100%";
    }
    if (this.els.timerBadge) {
      this.els.timerBadge.classList.remove("timer-warning", "timer-danger");
    }

    if (this.els.practiceView) {
      this.els.practiceView.classList.add("hidden");
    }
    if (this.els.completionView) {
      this.els.completionView.classList.remove("hidden");
    }

    if (this.els.statSolved) {
      this.els.statSolved.textContent = this.stats.solvedCount + " / " + total;
    }
    if (this.els.statAccuracy) {
      this.els.statAccuracy.textContent = accuracy + "%";
    }
    if (this.els.statTime) {
      this.els.statTime.textContent = this.formatClock(this.stats.totalElapsedSec);
    }

    if (this.els.studentNameInput && !this.codeGenerated) {
      this.els.studentNameInput.focus();
    }
  };

  GyakorloEngine.prototype.handleGenerateCode = function () {
    if (this.codeGenerated || !this.els.studentNameInput) {
      return;
    }

    const studentName = this.els.studentNameInput.value.trim();
    if (!studentName) {
      if (this.els.nameAlert) {
        this.els.nameAlert.textContent = STRINGS.msgEmptyName;
        this.els.nameAlert.classList.remove("hidden");
      }
      this.els.studentNameInput.focus();
      return;
    }

    if (this.els.nameAlert) {
      this.els.nameAlert.classList.add("hidden");
    }

    const today = new Date();
    const dateStr =
      today.getFullYear() +
      "-" +
      String(today.getMonth() + 1).padStart(2, "0") +
      "-" +
      String(today.getDate()).padStart(2, "0");

    const code = global.ClassroomCrypto.encodeVerificationCode({
      name: studentName,
      date: dateStr,
      solved: this.stats.solvedCount,
      total: this.sessionTasks.length || 8,
      accuracy: this.computeAccuracy(),
      elapsedSec: this.stats.totalElapsedSec
    });

    this.codeGenerated = true;
    this.els.studentNameInput.disabled = true;
    if (this.els.generateCodeBtn) {
      this.els.generateCodeBtn.disabled = true;
    }

    if (this.els.generatedCodeDisplay) {
      this.els.generatedCodeDisplay.textContent = code;
    }
    if (this.els.codeResultBox) {
      this.els.codeResultBox.classList.remove("hidden");
    }
  };

  GyakorloEngine.prototype.handleCopyCode = function () {
    if (!this.els.generatedCodeDisplay || !this.els.copyCodeBtn) {
      return;
    }
    const codeText = this.els.generatedCodeDisplay.textContent.trim();
    if (!codeText) {
      return;
    }

    const btn = this.els.copyCodeBtn;
    const onCopied = function () {
      btn.textContent = STRINGS.btnCopied;
      setTimeout(function () {
        btn.textContent = STRINGS.btnCopy;
      }, 2000);
    };

    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      navigator.clipboard.writeText(codeText).then(onCopied).catch(function () {
        fallbackCopy(codeText, onCopied);
      });
    } else {
      fallbackCopy(codeText, onCopied);
    }
  };

  function fallbackCopy(text, callback) {
    const tmp = document.createElement("textarea");
    tmp.value = text;
    tmp.style.position = "fixed";
    tmp.style.opacity = "0";
    document.body.appendChild(tmp);
    tmp.select();
    try {
      document.execCommand("copy");
      callback();
    } catch (_err) {
      // Ignore copy error
    }
    document.body.removeChild(tmp);
  }

  GyakorloEngine.prototype.typesetMath = function (elements) {
    const validEls = (elements || []).filter(Boolean);
    if (
      validEls.length > 0 &&
      global.MathJax &&
      typeof global.MathJax.typesetPromise === "function"
    ) {
      if (typeof global.MathJax.typesetClear === "function") {
        global.MathJax.typesetClear(validEls);
      }
      global.MathJax.typesetPromise(validEls).catch(function (err) {
        console.warn("MathJax typeset warning:", err);
      });
    }
  };

  global.GyakorloEngine = GyakorloEngine;
})(window);

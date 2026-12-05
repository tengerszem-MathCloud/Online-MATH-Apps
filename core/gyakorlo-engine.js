/* ==========================================================================
   Gyakorlo Independent Student Practice Engine (core/gyakorlo-engine.js)
   Strictly separated from Tabla.
   Public API: window.GyakorloEngine.init(config)
   Flags: { feladatbank_sorsolas, idozito, begepeles_teszt, adaptiv_fading, classroom_kod }
   When a flag is false, it MUST NOT render DOM elements or attach listeners.
   ========================================================================== */

(function (global) {
  'use strict';

  var DEFAULT_QUICK_BUTTONS = [
    { label: 'x²', insert: '^2' },
    { label: 'x³', insert: '^3' },
    { label: '/', insert: '/' },
    { label: '√', insert: '√(' },
    { label: '−', insert: '-' },
    { label: '⌫', action: 'backspace' }
  ];

  function typeset(el) {
    if (global.MathCore && typeof global.MathCore.typeset === 'function') {
      return global.MathCore.typeset(el);
    }
    if (global.MathJax && typeof global.MathJax.typesetPromise === 'function') {
      return global.MathJax.typesetPromise(el ? [el] : undefined).catch(function () {});
    }
    return Promise.resolve();
  }

  function createEl(tag, className, attrs) {
    var el = document.createElement(tag);
    if (className) {
      el.className = className;
    }
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (attrs[k] !== undefined && attrs[k] !== null) {
          el.setAttribute(k, String(attrs[k]));
        }
      });
    }
    return el;
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function shuffleArray(arr) {
    var copy = arr.slice();
    for (var i = copy.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var tmp = copy[i];
      copy[i] = copy[j];
      copy[j] = tmp;
    }
    return copy;
  }

  function insertAtCursor(input, text) {
    if (!input) {
      return;
    }
    var start = typeof input.selectionStart === 'number' ? input.selectionStart : input.value.length;
    var end = typeof input.selectionEnd === 'number' ? input.selectionEnd : input.value.length;
    var before = input.value.slice(0, start);
    var after = input.value.slice(end);
    input.value = before + text + after;
    var nextPos = start + text.length;
    input.focus();
    if (typeof input.setSelectionRange === 'function') {
      input.setSelectionRange(nextPos, nextPos);
    }
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }

  function backspaceAtCursor(input) {
    if (!input) {
      return;
    }
    var start = typeof input.selectionStart === 'number' ? input.selectionStart : input.value.length;
    var end = typeof input.selectionEnd === 'number' ? input.selectionEnd : input.value.length;
    if (start !== end) {
      input.value = input.value.slice(0, start) + input.value.slice(end);
      input.setSelectionRange(start, start);
    } else if (start > 0) {
      input.value = input.value.slice(0, start - 1) + input.value.slice(end);
      input.setSelectionRange(start - 1, start - 1);
    }
    input.focus();
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }

  function formatSeconds(sec) {
    var m = Math.floor(sec / 60);
    var s = sec % 60;
    return String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
  }

  /* ------------------------------------------------------------------------
     Feature Flag Module 1: idozito
     ------------------------------------------------------------------------ */
  function createTimerModule(statusBar) {
    var seconds = 0;
    var paused = false;
    var pill = createEl('span', 'mc-pill', {
      'data-flag': 'idozito',
      'aria-label': 'Eltelt idő'
    });
    pill.textContent = '⏱ 00:00';
    statusBar.appendChild(pill);

    var intervalId = setInterval(function () {
      if (!paused) {
        seconds += 1;
        pill.textContent = '⏱ ' + formatSeconds(seconds);
      }
    }, 1000);

    return {
      pause: function () {
        paused = true;
      },
      resume: function () {
        paused = false;
      },
      getSeconds: function () {
        return seconds;
      },
      destroy: function () {
        clearInterval(intervalId);
        if (pill.parentNode) {
          pill.parentNode.removeChild(pill);
        }
      }
    };
  }

  /* ------------------------------------------------------------------------
     Feature Flag Module 2: adaptiv_fading
     ------------------------------------------------------------------------ */
  function createAdaptiveFadingModule(statusBar, cardEl, levelsConfig) {
    var levelKeys = Object.keys(levelsConfig || {})
      .map(Number)
      .filter(function (n) { return !isNaN(n); })
      .sort(function (a, b) { return a - b; });
    if (levelKeys.length === 0) {
      levelKeys = [1, 2, 3, 4];
    }

    var minLevel = levelKeys[0];
    var maxLevel = levelKeys[levelKeys.length - 1];
    var currentLevel = minLevel;
    var streakCorrect = 0;
    var streakWrong = 0;

    var badge = createEl('span', 'mc-pill', {
      'data-flag': 'adaptiv_fading',
      'aria-label': 'Aktuális szint'
    });
    statusBar.appendChild(badge);

    var hintBanner = createEl('div', 'gyakorlo-formula-hint', {
      'data-flag': 'adaptiv_fading'
    });
    cardEl.insertBefore(hintBanner, cardEl.firstChild);

    function applyLevel() {
      var cfg = (levelsConfig && levelsConfig[String(currentLevel)]) || {};
      var opacity = typeof cfg.gridOpacity === 'number' ? cfg.gridOpacity : 1;
      document.documentElement.style.setProperty('--grid-opacity', String(opacity));

      badge.textContent = 'Szint ' + currentLevel + ' / ' + maxLevel;

      var hint = (cfg.formulaHint || '').trim();
      if (hint) {
        hintBanner.hidden = false;
        hintBanner.innerHTML = '<strong>Képletsegítség:</strong> ' + hint;
        typeset(hintBanner);
      } else {
        hintBanner.hidden = true;
        hintBanner.innerHTML = '';
      }
    }

    applyLevel();

    return {
      getLevel: function () {
        return currentLevel;
      },
      recordResult: function (isCorrect, tasksAtCurrentLevel) {
        if (isCorrect) {
          streakCorrect += 1;
          streakWrong = 0;
          var needed = tasksAtCurrentLevel <= 1 ? 1 : 2;
          if (streakCorrect >= needed && currentLevel < maxLevel) {
            currentLevel += 1;
            streakCorrect = 0;
            applyLevel();
          }
        } else {
          streakWrong += 1;
          streakCorrect = 0;
          if (streakWrong >= 2 && currentLevel > minLevel) {
            currentLevel -= 1;
            streakWrong = 0;
            applyLevel();
          }
        }
      },
      destroy: function () {
        document.documentElement.style.removeProperty('--grid-opacity');
        if (badge.parentNode) {
          badge.parentNode.removeChild(badge);
        }
        if (hintBanner.parentNode) {
          hintBanner.parentNode.removeChild(hintBanner);
        }
      }
    };
  }

  /* ------------------------------------------------------------------------
     Feature Flag Module 3: classroom_kod (Student Generator + Hidden Teacher Decoder)
     ------------------------------------------------------------------------ */
  function createClassroomModule(statusBar, getStats, topicId, onModalToggle) {
    var openBtn = createEl('button', 'mc-btn mc-btn-secondary', {
      type: 'button',
      'data-flag': 'classroom_kod'
    });
    openBtn.style.minHeight = '36px';
    openBtn.style.padding = '0.3rem 0.7rem';
    openBtn.style.fontSize = '0.85rem';
    openBtn.textContent = '📋 Classroom kód';
    statusBar.appendChild(openBtn);

    // Modal DOM
    var backdrop = createEl('div', 'mc-modal-backdrop', {
      hidden: '',
      'data-flag': 'classroom_kod',
      role: 'dialog',
      'aria-modal': 'true'
    });

    var modal = createEl('div', 'mc-modal');
    var modalHeader = createEl('div', 'mc-modal-header');
    var modalTitle = createEl('h2', 'mc-modal-title');
    modalTitle.textContent = 'Google Classroom teljesítési kód';
    var closeBtn = createEl('button', 'mc-btn mc-btn-ghost', { type: 'button' });
    closeBtn.style.minHeight = '36px';
    closeBtn.textContent = '✕';
    modalHeader.appendChild(modalTitle);
    modalHeader.appendChild(closeBtn);

    // Student View
    var studentView = createEl('div');
    studentView.style.display = 'flex';
    studentView.style.flexDirection = 'column';
    studentView.style.gap = '0.75rem';

    var statsSummary = createEl('div', 'mc-pill');
    var nameLabel = createEl('label', 'gyakorlo-input-label', { for: 'mc-classroom-name' });
    nameLabel.textContent = 'Diák neve:';
    var nameInput = createEl('input', 'gyakorlo-input', {
      id: 'mc-classroom-name',
      type: 'text',
      placeholder: 'Pl. Kovács Anna',
      autocomplete: 'name'
    });

    var genRow = createEl('div');
    genRow.style.display = 'flex';
    genRow.style.gap = '0.5rem';
    genRow.style.flexWrap = 'wrap';

    var generateBtn = createEl('button', 'mc-btn mc-btn-primary', { type: 'button' });
    generateBtn.textContent = 'Egyszer használatos kód generálása';

    var copyBtn = createEl('button', 'mc-btn mc-btn-secondary', { type: 'button', hidden: '' });
    copyBtn.textContent = 'Másolás vágólapra';

    genRow.appendChild(generateBtn);
    genRow.appendChild(copyBtn);

    var codeOutput = createEl('div', 'mc-code-output', { hidden: '' });
    var studentMsg = createEl('div', 'gyakorlo-feedback', { hidden: '' });

    var switchTeacherBtn = createEl('button', 'mc-btn mc-btn-ghost', { type: 'button' });
    switchTeacherBtn.style.fontSize = '0.82rem';
    switchTeacherBtn.style.alignSelf = 'flex-end';
    switchTeacherBtn.textContent = '🔒 Tanári dekóder';

    studentView.appendChild(statsSummary);
    studentView.appendChild(nameLabel);
    studentView.appendChild(nameInput);
    studentView.appendChild(genRow);
    studentView.appendChild(codeOutput);
    studentView.appendChild(studentMsg);
    studentView.appendChild(switchTeacherBtn);

    // Hidden Teacher Decoder View
    var teacherView = createEl('div', null, { hidden: '' });
    teacherView.style.display = 'none';
    teacherView.style.flexDirection = 'column';
    teacherView.style.gap = '0.75rem';

    var teacherHint = createEl('p');
    teacherHint.style.margin = '0';
    teacherHint.style.fontSize = '0.92rem';
    teacherHint.textContent =
      'Illeszd be a tanulók Google Classroom kódjait soronként az ellenőrzéshez:';

    var bulkTextarea = createEl('textarea', 'mc-textarea', {
      placeholder: 'XXXX-XXXX-XXXX-...\nYYYY-YYYY-YYYY-...'
    });

    var decodeRow = createEl('div');
    decodeRow.style.display = 'flex';
    decodeRow.style.gap = '0.5rem';

    var decodeBtn = createEl('button', 'mc-btn mc-btn-primary', { type: 'button' });
    decodeBtn.textContent = 'Kódok ellenőrzése';

    var backStudentBtn = createEl('button', 'mc-btn mc-btn-ghost', { type: 'button' });
    backStudentBtn.textContent = '← Vissza a diák nézethez';

    decodeRow.appendChild(decodeBtn);
    decodeRow.appendChild(backStudentBtn);

    var resultsWrap = createEl('div');

    teacherView.appendChild(teacherHint);
    teacherView.appendChild(bulkTextarea);
    teacherView.appendChild(decodeRow);
    teacherView.appendChild(resultsWrap);

    modal.appendChild(modalHeader);
    modal.appendChild(studentView);
    modal.appendChild(teacherView);
    backdrop.appendChild(modal);
    document.body.appendChild(backdrop);

    function showMode(mode) {
      if (mode === 'teacher') {
        modalTitle.textContent = 'Tanári kóddekóder (tömeges ellenőrzés)';
        studentView.style.display = 'none';
        teacherView.style.display = 'flex';
        teacherView.hidden = false;
      } else {
        var st = getStats();
        modalTitle.textContent = 'Google Classroom teljesítési kód';
        statsSummary.textContent =
          'Megoldva: ' + st.solvedCount + ' feladat | Pontosság: ' + st.accuracy + '%';
        studentView.style.display = 'flex';
        teacherView.style.display = 'none';
        teacherView.hidden = true;
      }
    }

    function openModal(mode) {
      showMode(mode || 'student');
      backdrop.hidden = false;
      if (onModalToggle) {
        onModalToggle(true);
      }
      if (mode === 'teacher') {
        bulkTextarea.focus();
      } else {
        nameInput.focus();
      }
    }

    function closeModal() {
      backdrop.hidden = true;
      if (onModalToggle) {
        onModalToggle(false);
      }
    }

    function onGenerate() {
      var name = nameInput.value.trim();
      if (!name) {
        studentMsg.className = 'gyakorlo-feedback is-hint';
        studentMsg.textContent = 'Kérlek, add meg a nevedet a kód elkészítéséhez!';
        studentMsg.hidden = false;
        return;
      }
      if (!global.CryptoClassroom || typeof global.CryptoClassroom.generateCode !== 'function') {
        studentMsg.className = 'gyakorlo-feedback is-error';
        studentMsg.textContent = 'A CryptoClassroom modul nincs betöltve.';
        studentMsg.hidden = false;
        return;
      }
      var st = getStats();
      var code = global.CryptoClassroom.generateCode({
        studentName: name,
        date: new Date(),
        accuracy: st.accuracy,
        solvedCount: st.solvedCount,
        topicId: topicId || 'math'
      });
      codeOutput.textContent = code;
      codeOutput.hidden = false;
      copyBtn.hidden = false;
      studentMsg.className = 'gyakorlo-feedback is-success';
      studentMsg.textContent = 'Kód elkészült! Másold be a Google Classroom feladatba.';
      studentMsg.hidden = false;
    }

    function onCopy() {
      var code = codeOutput.textContent.trim();
      if (!code) {
        return;
      }
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        navigator.clipboard.writeText(code).then(function () {
          copyBtn.textContent = '✓ Másolva!';
          setTimeout(function () {
            copyBtn.textContent = 'Másolás vágólapra';
          }, 1800);
        }).catch(function () {});
      }
    }

    function onDecodeBulk() {
      if (!global.CryptoClassroom || typeof global.CryptoClassroom.decodeBulk !== 'function') {
        resultsWrap.textContent = 'A CryptoClassroom modul nincs betöltve.';
        return;
      }
      var rows = global.CryptoClassroom.decodeBulk(bulkTextarea.value);
      if (rows.length === 0) {
        resultsWrap.innerHTML = '<p style="margin:0;color:#64748b;">Nincs beillesztett kód.</p>';
        return;
      }
      var html =
        '<table class="mc-decoder-table"><thead><tr>' +
        '<th>#</th><th>Név</th><th>Dátum</th><th>Megoldva</th><th>Pontosság</th><th>Állapot</th>' +
        '</tr></thead><tbody>';

      rows.forEach(function (r) {
        if (!r.valid) {
          html +=
            '<tr><td>' +
            r.line +
            '</td><td colspan="4">' +
            escapeHtml(r.error || 'Érvénytelen') +
            '</td><td class="mc-status-bad">Érvénytelen</td></tr>';
        } else {
          var statusCell = r.duplicate
            ? '<td class="mc-status-dup">Duplikált</td>'
            : '<td class="mc-status-ok">Érvényes</td>';
          html +=
            '<tr><td>' +
            r.line +
            '</td><td>' +
            escapeHtml(r.studentName) +
            '</td><td>' +
            escapeHtml(r.date) +
            '</td><td>' +
            r.solvedCount +
            '</td><td>' +
            r.accuracy +
            '%</td>' +
            statusCell +
            '</tr>';
        }
      });
      html += '</tbody></table>';
      resultsWrap.innerHTML = html;
    }

    function onShortcut(e) {
      if (e.ctrlKey && e.shiftKey && (e.key === 'D' || e.key === 'd')) {
        e.preventDefault();
        openModal('teacher');
      }
    }

    function onBackdropClick(e) {
      if (e.target === backdrop) {
        closeModal();
      }
    }

    openBtn.addEventListener('click', function () { openModal('student'); });
    closeBtn.addEventListener('click', closeModal);
    backdrop.addEventListener('click', onBackdropClick);
    generateBtn.addEventListener('click', onGenerate);
    copyBtn.addEventListener('click', onCopy);
    switchTeacherBtn.addEventListener('click', function () { showMode('teacher'); });
    backStudentBtn.addEventListener('click', function () { showMode('student'); });
    decodeBtn.addEventListener('click', onDecodeBulk);
    document.addEventListener('keydown', onShortcut);

    return {
      openTeacherDecoder: function () {
        openModal('teacher');
      },
      destroy: function () {
        document.removeEventListener('keydown', onShortcut);
        if (openBtn.parentNode) {
          openBtn.parentNode.removeChild(openBtn);
        }
        if (backdrop.parentNode) {
          backdrop.parentNode.removeChild(backdrop);
        }
      }
    };
  }

  /* ------------------------------------------------------------------------
     Main Initializer
     ------------------------------------------------------------------------ */
  function init(config) {
    var cfg = config || {};
    var flags = Object.assign(
      {
        feladatbank_sorsolas: false,
        idozito: false,
        begepeles_teszt: false,
        adaptiv_fading: false,
        classroom_kod: false
      },
      cfg.flags || {}
    );

    var container =
      typeof cfg.container === 'string'
        ? document.querySelector(cfg.container)
        : cfg.container || document.getElementById('gyakorlo-app') || document.body;

    document.body.classList.add('gyakorlo-mode');
    container.innerHTML = '';

    var root = createEl('div', 'gyakorlo-root');

    // Header
    var header = createEl('header', 'gyakorlo-header');
    var titleEl = createEl('h1', 'gyakorlo-title');
    titleEl.textContent = cfg.title || 'Gyakorló';

    var statusBar = createEl('div', 'gyakorlo-status-bar');
    var scorePill = createEl('span', 'mc-pill');
    scorePill.textContent = '✓ 0';
    statusBar.appendChild(scorePill);

    header.appendChild(titleEl);
    header.appendChild(statusBar);

    var mainCard = createEl('main', 'mc-card gyakorlo-main-card');

    root.appendChild(header);
    root.appendChild(mainCard);
    container.appendChild(root);

    var stats = {
      solvedCount: 0,
      attempts: 0,
      correctAttempts: 0
    };

    function getStats() {
      var accuracy = stats.attempts > 0 ? Math.round((stats.correctAttempts / stats.attempts) * 100) : 0;
      return {
        solvedCount: stats.solvedCount,
        attempts: stats.attempts,
        accuracy: accuracy
      };
    }

    function updateScorePill() {
      var st = getStats();
      scorePill.textContent =
        stats.attempts > 0 ? '✓ ' + st.solvedCount + ' (' + st.accuracy + '%)' : '✓ 0';
    }

    // Optional modules (strictly gated by flags)
    var timerMod = flags.idozito === true ? createTimerModule(statusBar) : null;
    var classroomMod =
      flags.classroom_kod === true
        ? createClassroomModule(
            statusBar,
            getStats,
            cfg.topicId || 'math',
            function (isOpen) {
              if (timerMod) {
                if (isOpen) {
                  timerMod.pause();
                } else {
                  timerMod.resume();
                }
              }
            }
          )
        : null;

    var fadingMod = null;
    var taskBank = null;
    var currentTask = null;
    var currentTaskSolved = false;
    var sequentialIndex = 0;
    var shuffledDecks = Object.create(null);
    var lastTaskId = null;

    var quickButtons =
      Array.isArray(cfg.quickButtons) && cfg.quickButtons.length > 0
        ? cfg.quickButtons
        : DEFAULT_QUICK_BUTTONS;

    function buildQuickBar(getActiveInput) {
      var bar = createEl('div', 'gyakorlo-quickbar', { role: 'toolbar', 'aria-label': 'Matematikai gyorsgombok' });
      quickButtons.forEach(function (qb) {
        var btn = createEl('button', 'gyakorlo-quick-btn', { type: 'button' });
        btn.textContent = qb.label;
        btn.addEventListener('click', function () {
          var target = getActiveInput();
          if (!target) {
            return;
          }
          if (qb.action === 'backspace') {
            backspaceAtCursor(target);
          } else {
            insertAtCursor(target, qb.insert || qb.label);
          }
        });
        bar.appendChild(btn);
      });
      return bar;
    }

    function updateLivePreview(previewValueEl, inputs) {
      var parts = [];
      inputs.forEach(function (item) {
        var raw = item.input.value.trim();
        if (!raw) {
          return;
        }
        var tex =
          global.GrokkingEvaluator && typeof global.GrokkingEvaluator.studentSyntaxToLatex === 'function'
            ? global.GrokkingEvaluator.studentSyntaxToLatex(raw)
            : raw;
        var prefix = item.labelText ? item.labelText.replace(/\$/g, '').trim() + ' ' : '';
        parts.push('$' + prefix + tex + '$');
      });

      if (parts.length === 0) {
        previewValueEl.textContent = '—';
        return;
      }
      previewValueEl.innerHTML = parts.join(' , &nbsp; ');
      typeset(previewValueEl);
    }

    function getEligibleTasks() {
      var all = (taskBank && Array.isArray(taskBank.tasks) && taskBank.tasks) || [];
      if (fadingMod) {
        var lvl = fadingMod.getLevel();
        var atLvl = all.filter(function (t) {
          return Number(t.level) === lvl;
        });
        if (atLvl.length > 0) {
          return atLvl;
        }
      }
      return all;
    }

    function pickNextTask() {
      var pool = getEligibleTasks();
      if (pool.length === 0) {
        return null;
      }

      if (flags.feladatbank_sorsolas === true) {
        var deckKey = fadingMod ? 'lvl_' + fadingMod.getLevel() : 'all';
        if (!shuffledDecks[deckKey] || shuffledDecks[deckKey].length === 0) {
          shuffledDecks[deckKey] = shuffleArray(pool);
          // Avoid immediate repeat across deck refill when pool > 1
          if (
            shuffledDecks[deckKey].length > 1 &&
            shuffledDecks[deckKey][0].id === lastTaskId
          ) {
            var first = shuffledDecks[deckKey].shift();
            shuffledDecks[deckKey].push(first);
          }
        }
        var drawn = shuffledDecks[deckKey].shift();
        lastTaskId = drawn.id;
        return drawn;
      }

      // Non-random sequential order when feladatbank_sorsolas is false
      var task = pool[sequentialIndex % pool.length];
      sequentialIndex += 1;
      lastTaskId = task.id;
      return task;
    }

    /* ----------------------------------------------------------------------
       Practice Task View
       ---------------------------------------------------------------------- */
    var practiceWrap = null;

    function renderPracticeTask(task) {
      currentTask = task;
      currentTaskSolved = false;

      if (practiceWrap && practiceWrap.parentNode) {
        practiceWrap.parentNode.removeChild(practiceWrap);
      }

      practiceWrap = createEl('div');
      practiceWrap.style.display = 'flex';
      practiceWrap.style.flexDirection = 'column';
      practiceWrap.style.justifyContent = 'space-between';
      practiceWrap.style.flex = '1 1 auto';
      practiceWrap.style.minHeight = '0';
      practiceWrap.style.gap = 'clamp(0.45rem, 1.1vh, 0.8rem)';

      if (!task) {
        var emptyMsg = createEl('p', 'gyakorlo-prompt');
        emptyMsg.textContent = 'Nincs betölthető feladat a feladatbankban.';
        practiceWrap.appendChild(emptyMsg);
        mainCard.appendChild(practiceWrap);
        return;
      }

      // Prompt
      var promptEl = createEl('p', 'gyakorlo-prompt');
      promptEl.innerHTML = task.prompt || '';
      practiceWrap.appendChild(promptEl);

      // Input zone
      var inputZone = createEl('div', 'gyakorlo-input-zone');
      var inputsRow = createEl('div', 'gyakorlo-inputs-row');

      var inputEntries = [];
      var activeInput = null;
      var inputSpecs =
        Array.isArray(task.inputs) && task.inputs.length > 0
          ? task.inputs
          : [{ label: 'Válasz:', placeholder: '' }];

      var previewBox = createEl('div', 'gyakorlo-preview', { 'aria-live': 'polite' });
      var previewTag = createEl('span', 'gyakorlo-preview-tag');
      previewTag.textContent = 'Előnézet:';
      var previewValue = createEl('span');
      previewValue.textContent = '—';
      previewBox.appendChild(previewTag);
      previewBox.appendChild(previewValue);

      var checkBtn = createEl('button', 'mc-btn mc-btn-primary', { type: 'button' });
      checkBtn.textContent = 'Ellenőrzés';

      inputSpecs.forEach(function (spec, idx) {
        var group = createEl('div', 'gyakorlo-input-group');
        var inputId = 'gyakorlo-in-' + idx;

        if (spec.label) {
          var lbl = createEl('label', 'gyakorlo-input-label', { for: inputId });
          lbl.innerHTML = spec.label;
          group.appendChild(lbl);
        }

        var inp = createEl('input', 'gyakorlo-input', {
          id: inputId,
          type: 'text',
          autocomplete: 'off',
          autocapitalize: 'off',
          spellcheck: 'false',
          placeholder: spec.placeholder || ''
        });

        inp.addEventListener('focus', function () {
          activeInput = inp;
        });

        inp.addEventListener('input', function () {
          updateLivePreview(previewValue, inputEntries);
        });

        // Enter moves to next input or submits on the last input
        inp.addEventListener('keydown', function (e) {
          if (e.key === 'Enter') {
            e.preventDefault();
            if (idx < inputEntries.length - 1) {
              inputEntries[idx + 1].input.focus();
            } else {
              checkBtn.click();
            }
          }
        });

        group.appendChild(inp);
        inputsRow.appendChild(group);
        inputEntries.push({ input: inp, labelText: spec.label || '' });
      });

      activeInput = inputEntries[0].input;

      var quickBar = buildQuickBar(function () {
        return activeInput || inputEntries[0].input;
      });

      inputZone.appendChild(inputsRow);
      inputZone.appendChild(previewBox);
      inputZone.appendChild(quickBar);
      practiceWrap.appendChild(inputZone);

      // Feedback & Solution boxes
      var feedbackBox = createEl('div', 'gyakorlo-feedback', {
        role: 'status',
        'aria-live': 'polite',
        hidden: ''
      });
      var solutionBox = createEl('div', 'gyakorlo-solution', { hidden: '' });
      solutionBox.innerHTML = '<strong>Megoldás:</strong> ' + (task.solution || '');

      practiceWrap.appendChild(feedbackBox);
      practiceWrap.appendChild(solutionBox);

      // Action buttons
      var actions = createEl('div', 'gyakorlo-actions');
      actions.appendChild(checkBtn);

      var solutionBtn = createEl('button', 'mc-btn mc-btn-ghost', { type: 'button' });
      solutionBtn.textContent = 'Megoldás';
      solutionBtn.addEventListener('click', function () {
        var opening = solutionBox.hidden;
        solutionBox.hidden = !opening;
        solutionBtn.textContent = opening ? 'Megoldás elrejtése' : 'Megoldás';
        if (opening) {
          typeset(solutionBox);
        }
      });
      actions.appendChild(solutionBtn);

      // Next / Random draw button
      var nextBtn = null;
      if (flags.feladatbank_sorsolas === true) {
        nextBtn = createEl('button', 'mc-btn mc-btn-secondary', {
          type: 'button',
          'data-flag': 'feladatbank_sorsolas'
        });
        nextBtn.textContent = '🎲 Új feladat';
        nextBtn.addEventListener('click', function () {
          renderPracticeTask(pickNextTask());
        });
        actions.appendChild(nextBtn);
      } else if (taskBank && taskBank.tasks && taskBank.tasks.length > 1) {
        nextBtn = createEl('button', 'mc-btn mc-btn-secondary', { type: 'button' });
        nextBtn.textContent = 'Következő →';
        nextBtn.addEventListener('click', function () {
          renderPracticeTask(pickNextTask());
        });
        actions.appendChild(nextBtn);
      }

      checkBtn.addEventListener('click', function () {
        var values = inputEntries.map(function (entry) {
          return entry.input.value;
        });
        var result = global.GrokkingEvaluator
          ? global.GrokkingEvaluator.evaluate(values, task)
          : { correct: false, variant: 'error', message: 'Hiányzik a GrokkingEvaluator modul.' };

        feedbackBox.className = 'gyakorlo-feedback is-' + (result.variant || 'hint');
        feedbackBox.innerHTML = result.message;
        feedbackBox.hidden = false;
        typeset(feedbackBox);

        if (result.ruleType !== 'empty') {
          stats.attempts += 1;
          if (result.correct) {
            stats.correctAttempts += 1;
            if (!currentTaskSolved) {
              currentTaskSolved = true;
              stats.solvedCount += 1;
            }
          }
          updateScorePill();

          if (fadingMod) {
            fadingMod.recordResult(result.correct, getEligibleTasks().length);
          }
        }
      });

      practiceWrap.appendChild(actions);
      mainCard.appendChild(practiceWrap);

      typeset(practiceWrap);
      if (inputEntries[0]) {
        inputEntries[0].input.focus();
      }
    }

    /* ----------------------------------------------------------------------
       Feature Flag Module 4: begepeles_teszt (ONLY rendered when flag === true)
       ---------------------------------------------------------------------- */
    function renderTypingTestGate(onComplete) {
      var testCfg = Object.assign(
        {
          prompt: 'Mielőtt elkezded a gyakorlást, próbáld ki a beviteli mezőt és a gyorsgombokat! Írd be az alábbi kifejezést:',
          targetLatex: '$x^2 - \\frac{1}{2}$',
          expected: 'x^2-1/2'
        },
        cfg.typingTest || {}
      );

      var gate = createEl('div', 'gyakorlo-typing-gate', {
        'data-flag': 'begepeles_teszt'
      });

      var intro = createEl('p', 'gyakorlo-prompt');
      intro.textContent = testCfg.prompt;

      var targetBox = createEl('div', 'gyakorlo-typing-target');
      targetBox.innerHTML = testCfg.targetLatex;

      var inp = createEl('input', 'gyakorlo-input', {
        type: 'text',
        autocomplete: 'off',
        autocapitalize: 'off',
        spellcheck: 'false',
        placeholder: 'Pl. x^2 - 1/2'
      });

      var previewBox = createEl('div', 'gyakorlo-preview');
      var previewTag = createEl('span', 'gyakorlo-preview-tag');
      previewTag.textContent = 'Előnézet:';
      var previewVal = createEl('span');
      previewVal.textContent = '—';
      previewBox.appendChild(previewTag);
      previewBox.appendChild(previewVal);

      inp.addEventListener('input', function () {
        updateLivePreview(previewVal, [{ input: inp, labelText: '' }]);
      });

      var quickBar = buildQuickBar(function () {
        return inp;
      });

      var fb = createEl('div', 'gyakorlo-feedback', { hidden: '' });

      var actions = createEl('div', 'gyakorlo-actions');
      var verifyBtn = createEl('button', 'mc-btn mc-btn-primary', { type: 'button' });
      verifyBtn.textContent = 'Begépelés ellenőrzése';

      function checkTyping() {
        var norm = global.GrokkingEvaluator
          ? global.GrokkingEvaluator.normalize(inp.value)
          : inp.value.replace(/\s+/g, '').toLowerCase();
        var expNorm = global.GrokkingEvaluator
          ? global.GrokkingEvaluator.normalize(testCfg.expected)
          : String(testCfg.expected).replace(/\s+/g, '').toLowerCase();

        if (norm === expNorm) {
          if (gate.parentNode) {
            gate.parentNode.removeChild(gate);
          }
          onComplete();
        } else {
          fb.className = 'gyakorlo-feedback is-hint';
          fb.innerHTML =
            'Még nem pontos! Használd az <strong>x²</strong>, <strong>−</strong> és <strong>/</strong> gyorsgombokat a $' +
            testCfg.expected.replace('1/2', '\\frac{1}{2}') +
            '$ beírásához.';
          fb.hidden = false;
          typeset(fb);
        }
      }

      verifyBtn.addEventListener('click', checkTyping);
      inp.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') {
          e.preventDefault();
          checkTyping();
        }
      });

      actions.appendChild(verifyBtn);

      gate.appendChild(intro);
      gate.appendChild(targetBox);
      gate.appendChild(inp);
      gate.appendChild(previewBox);
      gate.appendChild(quickBar);
      gate.appendChild(fb);
      gate.appendChild(actions);

      mainCard.appendChild(gate);
      typeset(gate);
      inp.focus();
    }

    function startWithBank(bank) {
      taskBank = bank;
      if (!cfg.title && bank && bank.topic) {
        titleEl.textContent = bank.topic;
      }

      if (flags.adaptiv_fading === true) {
        fadingMod = createAdaptiveFadingModule(statusBar, mainCard, bank && bank.levels);
      }

      if (flags.begepeles_teszt === true) {
        renderTypingTestGate(function () {
          renderPracticeTask(pickNextTask());
        });
      } else {
        renderPracticeTask(pickNextTask());
      }
    }

    // Load tasks from tasksUrl or inlineTasks
    if (cfg.tasksUrl) {
      fetch(cfg.tasksUrl)
        .then(function (res) {
          if (!res.ok) {
            throw new Error('HTTP ' + res.status);
          }
          return res.json();
        })
        .then(function (data) {
          startWithBank(data);
        })
        .catch(function (err) {
          if (cfg.inlineTasks) {
            console.warn('[GyakorloEngine] tasksUrl fetch failed, using inlineTasks fallback:', err);
            startWithBank(cfg.inlineTasks);
          } else {
            mainCard.innerHTML =
              '<p class="gyakorlo-prompt">Nem sikerült betölteni a feladatbankot (' +
              escapeHtml(err.message) +
              ').</p>';
          }
        });
    } else if (cfg.inlineTasks) {
      startWithBank(cfg.inlineTasks);
    } else {
      startWithBank({ topic: cfg.title || 'Gyakorló', levels: {}, tasks: [] });
    }

    return {
      getStats: getStats,
      getCurrentTask: function () {
        return currentTask;
      },
      destroy: function () {
        document.body.classList.remove('gyakorlo-mode');
        if (timerMod) {
          timerMod.destroy();
        }
        if (fadingMod) {
          fadingMod.destroy();
        }
        if (classroomMod) {
          classroomMod.destroy();
        }
      }
    };
  }

  global.GyakorloEngine = {
    init: init
  };
})(window);

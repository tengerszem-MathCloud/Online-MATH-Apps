/* ==========================================================================
   Tabla Frontal Classroom Presentation Engine (core/tabla-engine.js)
   Strictly separated from Gyakorlo.
   Public API: window.TablaEngine.init(config)
   Flags: { hangos_magyarazat: boolean }
   ========================================================================== */

(function (global) {
  'use strict';

  function typeset(el) {
    if (global.MathCore && typeof global.MathCore.typeset === 'function') {
      return global.MathCore.typeset(el);
    }
    if (global.MathJax && typeof global.MathJax.typesetPromise === 'function') {
      return global.MathJax.typesetPromise(el ? [el] : undefined).catch(function () {});
    }
    return Promise.resolve();
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function createEl(tag, className, attrs) {
    var el = document.createElement(tag);
    if (className) {
      el.className = className;
    }
    if (attrs) {
      Object.keys(attrs).forEach(function (key) {
        if (attrs[key] !== undefined && attrs[key] !== null) {
          el.setAttribute(key, String(attrs[key]));
        }
      });
    }
    return el;
  }

  /**
   * Optional TTS module — ONLY instantiated when flags.hangos_magyarazat === true.
   */
  function createTtsModule(controlsWrap) {
    var enabled = false;
    var supported = typeof global.speechSynthesis !== 'undefined' && typeof global.SpeechSynthesisUtterance !== 'undefined';

    var btn = createEl('button', 'mc-btn mc-btn-ghost tabla-tts-btn', {
      type: 'button',
      'aria-pressed': 'false',
      'data-tabla-tts': 'true'
    });
    btn.textContent = supported ? '🔊 Hang: Ki' : '🔇 Hang nem támogatott';
    if (!supported) {
      btn.disabled = true;
    }

    function stop() {
      if (supported) {
        try {
          global.speechSynthesis.cancel();
        } catch (err) {
          // Ignore synthesis cancel errors
        }
      }
    }

    function speakText(text) {
      if (!enabled || !supported) {
        return;
      }
      var clean = String(text || '').trim();
      if (!clean) {
        return;
      }
      stop();
      var utterance = new global.SpeechSynthesisUtterance(clean);
      utterance.lang = 'hu-HU';
      utterance.rate = 0.98;
      global.speechSynthesis.speak(utterance);
    }

    function onClick(event) {
      event.stopPropagation();
      if (!supported) {
        return;
      }
      enabled = !enabled;
      btn.classList.toggle('is-active', enabled);
      btn.setAttribute('aria-pressed', String(enabled));
      btn.textContent = enabled ? '🔊 Hang: Be' : '🔊 Hang: Ki';
      if (!enabled) {
        stop();
      }
    }

    btn.addEventListener('click', onClick);
    controlsWrap.appendChild(btn);

    return {
      speakElement: function (el) {
        if (!el || !enabled) {
          return;
        }
        var speech = el.getAttribute('data-speech') || el.textContent || '';
        speakText(speech);
      },
      stop: stop,
      destroy: function () {
        stop();
        btn.removeEventListener('click', onClick);
        if (btn.parentNode) {
          btn.parentNode.removeChild(btn);
        }
      }
    };
  }

  /**
   * Built-in Virtual Laser Pointer (mousemove + touchmove for EMR tablets).
   */
  function createLaserPointer(controlsWrap) {
    var active = false;

    var btn = createEl('button', 'mc-btn mc-btn-ghost tabla-laser-btn', {
      type: 'button',
      'aria-pressed': 'false',
      'data-tabla-laser': 'true'
    });
    btn.textContent = '🔴 Lézer: Ki';

    var dot = createEl('div', 'tabla-laser-dot', { 'aria-hidden': 'true' });
    document.body.appendChild(dot);

    function moveDot(x, y) {
      dot.style.left = x + 'px';
      dot.style.top = y + 'px';
      dot.classList.add('is-visible');
    }

    function onMouseMove(e) {
      if (!active) {
        return;
      }
      moveDot(e.clientX, e.clientY);
    }

    function onTouchStart(e) {
      if (!active || !e.touches || !e.touches.length) {
        return;
      }
      if (e.target && e.target.closest && e.target.closest('.tabla-floating-controls, .tabla-header')) {
        return;
      }
      var t = e.touches[0];
      moveDot(t.clientX, t.clientY);
    }

    function onTouchMove(e) {
      if (!active || !e.touches || !e.touches.length) {
        return;
      }
      if (e.target && e.target.closest && e.target.closest('.tabla-floating-controls, .tabla-header')) {
        return;
      }
      e.preventDefault();
      var t = e.touches[0];
      moveDot(t.clientX, t.clientY);
    }

    function setActive(nextState) {
      active = Boolean(nextState);
      document.body.classList.toggle('laser-active', active);
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
      btn.textContent = active ? '🔴 Lézer: Be' : '🔴 Lézer: Ki';
      if (!active) {
        dot.classList.remove('is-visible');
      }
    }

    function onBtnClick(event) {
      event.stopPropagation();
      setActive(!active);
    }

    btn.addEventListener('click', onBtnClick);
    document.addEventListener('mousemove', onMouseMove);
    document.addEventListener('touchstart', onTouchStart, { passive: true });
    document.addEventListener('touchmove', onTouchMove, { passive: false });
    controlsWrap.appendChild(btn);

    return {
      isActive: function () {
        return active;
      },
      destroy: function () {
        setActive(false);
        btn.removeEventListener('click', onBtnClick);
        document.removeEventListener('mousemove', onMouseMove);
        document.removeEventListener('touchstart', onTouchStart);
        document.removeEventListener('touchmove', onTouchMove);
        if (dot.parentNode) {
          dot.parentNode.removeChild(dot);
        }
      }
    };
  }

  function init(config) {
    if (!config || !Array.isArray(config.slides) || config.slides.length === 0) {
      throw new Error('[TablaEngine] config.slides (non-empty array) is required.');
    }

    var flags = Object.assign({ hangos_magyarazat: false }, config.flags || {});
    var container =
      typeof config.container === 'string'
        ? document.querySelector(config.container)
        : config.container || document.getElementById('tabla-app') || document.body;

    container.innerHTML = '';

    var root = createEl('div', 'tabla-root');

    // Header
    var header = createEl('header', 'tabla-header');
    var titleWrap = createEl('div', 'tabla-title-wrap');
    var titleEl = createEl('h1', 'tabla-title');
    titleEl.textContent = config.title || 'Tábla – Frontális bemutató';
    titleWrap.appendChild(titleEl);

    var nav = createEl('nav', 'tabla-nav', { 'aria-label': 'Dia navigáció' });
    var prevBtn = createEl('button', 'mc-btn mc-btn-ghost', { type: 'button' });
    prevBtn.textContent = '← Előző';

    var counterEl = createEl('span', 'tabla-slide-counter', { 'aria-live': 'polite' });

    var nextStepBtn = createEl('button', 'mc-btn mc-btn-primary', { type: 'button' });
    nextStepBtn.textContent = 'Következő lépés';

    var toggleAllBtn = createEl('button', 'mc-btn mc-btn-secondary', { type: 'button' });
    toggleAllBtn.textContent = 'Összes mutatása';

    var nextSlideBtn = createEl('button', 'mc-btn mc-btn-ghost', { type: 'button' });
    nextSlideBtn.textContent = 'Következő →';

    nav.appendChild(prevBtn);
    nav.appendChild(counterEl);
    nav.appendChild(nextStepBtn);
    nav.appendChild(toggleAllBtn);
    nav.appendChild(nextSlideBtn);

    header.appendChild(titleWrap);
    header.appendChild(nav);

    var stage = createEl('main', 'tabla-stage');

    root.appendChild(header);
    root.appendChild(stage);
    container.appendChild(root);

    // Bottom-left fixed controls (Laser pointer always built-in; TTS only if flag is true)
    var floatingControls = createEl('div', 'tabla-floating-controls');
    document.body.appendChild(floatingControls);

    var laser = createLaserPointer(floatingControls);
    var tts = flags.hangos_magyarazat === true ? createTtsModule(floatingControls) : null;

    // Engine state
    var state = {
      slideIndex: 0,
      revealables: [],
      revealedCount: 0,
      showAllMode: false
    };

    function updateControls() {
      var total = config.slides.length;
      counterEl.textContent = state.slideIndex + 1 + ' / ' + total;
      prevBtn.disabled = state.slideIndex === 0;
      nextSlideBtn.disabled = state.slideIndex >= total - 1;

      var hasSteps = state.revealables.length > 0;
      nextStepBtn.hidden = !hasSteps;
      toggleAllBtn.hidden = !hasSteps;

      if (hasSteps) {
        var allRevealed = state.revealedCount >= state.revealables.length;
        nextStepBtn.disabled = allRevealed;
        toggleAllBtn.textContent = state.showAllMode || allRevealed
          ? 'Lépésenkénti mód'
          : 'Összes mutatása';
      }
    }

    function applyRevealState(newlyRevealedEl) {
      for (var i = 0; i < state.revealables.length; i++) {
        var shouldShow = state.showAllMode || i < state.revealedCount;
        state.revealables[i].classList.toggle('is-revealed', shouldShow);
      }
      updateControls();
      if (newlyRevealedEl && tts) {
        tts.speakElement(newlyRevealedEl);
      }
    }

    function revealNextStep() {
      if (state.revealables.length === 0) {
        return false;
      }
      if (state.revealedCount < state.revealables.length) {
        var target = state.revealables[state.revealedCount];
        state.revealedCount += 1;
        if (state.revealedCount >= state.revealables.length) {
          state.showAllMode = true;
        }
        applyRevealState(target);
        return true;
      }
      return false;
    }

    function toggleShowAll() {
      if (state.revealables.length === 0) {
        return;
      }
      if (state.showAllMode || state.revealedCount >= state.revealables.length) {
        // Switch back to step-by-step mode (hide steps so teacher can walk through again)
        state.showAllMode = false;
        state.revealedCount = 0;
        if (tts) {
          tts.stop();
        }
      } else {
        state.showAllMode = true;
        state.revealedCount = state.revealables.length;
      }
      applyRevealState(null);
    }

    function renderDashboardSlide(slide) {
      var section = createEl('section', 'tabla-slide-dashboard');

      var intro = createEl('div', 'tabla-dashboard-intro');
      var h2 = createEl('h2', 'tabla-dashboard-heading');
      h2.textContent = slide.heading || 'Mai feladatok';
      intro.appendChild(h2);

      if (slide.subtitle) {
        var sub = createEl('p', 'tabla-dashboard-sub');
        sub.textContent = slide.subtitle;
        intro.appendChild(sub);
      }
      section.appendChild(intro);

      if (slide.layout === 'diagram') {
        var single = createEl('div', 'tabla-dashboard-single');
        var promptCard = createEl('div', 'mc-card');
        promptCard.style.padding = '1.35rem';
        promptCard.innerHTML =
          '<p class="tabla-task-card-prompt">' + (slide.prompt || '') + '</p>';

        var diagramCard = createEl('div', 'mc-card tabla-diagram-frame');
        diagramCard.innerHTML = slide.diagramSvg || slide.diagramHtml || '';

        single.appendChild(promptCard);
        single.appendChild(diagramCard);
        section.appendChild(single);
      } else {
        var grid = createEl('div', 'tabla-dashboard-grid');
        var cards = Array.isArray(slide.cards) ? slide.cards : [];
        cards.forEach(function (card, idx) {
          var targetIdx =
            typeof card.targetSlideIndex === 'number' ? card.targetSlideIndex : idx + 1;
          var btn = createEl('button', 'tabla-task-card', {
            type: 'button',
            'data-target-slide': String(targetIdx)
          });

          var top = createEl('div');
          if (card.badge) {
            var badge = createEl('span', 'tabla-task-card-badge');
            badge.textContent = card.badge;
            top.appendChild(badge);
          }
          if (card.title) {
            var ct = createEl('h3', 'tabla-task-card-title');
            ct.textContent = card.title;
            ct.style.marginTop = card.badge ? '0.5rem' : '0';
            top.appendChild(ct);
          }

          var prompt = createEl('p', 'tabla-task-card-prompt');
          prompt.innerHTML = card.prompt || '';

          var cta = createEl('span', 'tabla-task-card-cta');
          cta.textContent = 'Levezetés megnyitása →';

          btn.appendChild(top);
          btn.appendChild(prompt);
          btn.appendChild(cta);

          btn.addEventListener('click', function () {
            if (targetIdx >= 0 && targetIdx < config.slides.length) {
              goToSlide(targetIdx);
            }
          });

          grid.appendChild(btn);
        });
        section.appendChild(grid);
      }

      return section;
    }

    function renderDerivationSlide(slide) {
      var section = createEl('section', 'tabla-slide-derivation');

      // Always-visible top task reminder
      var reminder = createEl('div', 'tabla-task-reminder');
      reminder.innerHTML = slide.taskReminder || escapeHtml(slide.title || '');
      section.appendChild(reminder);

      // 3-column CSS Grid
      var grid = createEl('div', 'tabla-derivation-grid');

      // Column 1: Algebra / calculation steps + yellow mistake boxes
      var col1 = createEl('div', 'tabla-col tabla-col-algebra');
      var h1 = createEl('h3', 'tabla-col-heading');
      h1.textContent = slide.col1Title || 'Levezetés lépései';
      col1.appendChild(h1);

      var steps = Array.isArray(slide.steps) ? slide.steps : [];
      steps.forEach(function (step) {
        var isMistake = step.type === 'mistake';
        var box = createEl('div', isMistake ? 'mistake-box' : 'math-step', {
          'data-speech': step.speech || ''
        });
        var labelHtml = '';
        if (isMistake) {
          labelHtml =
            '<span class="mistake-box-label">' +
            escapeHtml(step.label || 'Kérdés / Típushiba') +
            '</span>';
        } else if (step.label) {
          labelHtml = '<span class="tabla-step-label">' + escapeHtml(step.label) + '</span>';
        }
        box.innerHTML = labelHtml + (step.html || '');
        col1.appendChild(box);
      });

      // Column 2: Tilted cursive "Piros doboz" method justification
      var col2 = createEl('div', 'tabla-col tabla-col-method');
      var h2 = createEl('h3', 'tabla-col-heading');
      h2.textContent = slide.col2Title || 'Módszer indoklása';
      col2.appendChild(h2);

      if (slide.redBox) {
        var redBox = createEl('aside', 'tabla-red-box', {
          'data-speech': slide.redBox.speech || ''
        });
        var redTitle = slide.redBox.title || 'Miért ezt a módszert választjuk?';
        redBox.innerHTML =
          '<span class="tabla-red-box-title">' +
          escapeHtml(redTitle) +
          '</span>' +
          (slide.redBox.html || '');
        col2.appendChild(redBox);
      }

      // Column 3: Verification (orange left-border) + Final Answer (thick green-bordered)
      var col3 = createEl('div', 'tabla-col tabla-col-result');
      var h3 = createEl('h3', 'tabla-col-heading');
      h3.textContent = slide.col3Title || 'Eredmény';
      col3.appendChild(h3);

      if (slide.checkBox) {
        var checkClasses = slide.checkBox.reveal === false ? 'tabla-check-box' : 'tabla-check-box math-step';
        var checkBox = createEl('div', checkClasses, {
          'data-speech': slide.checkBox.speech || ''
        });
        checkBox.innerHTML =
          '<span class="tabla-check-box-title">' +
          escapeHtml(slide.checkBox.title || 'Ellenőrzés') +
          '</span>' +
          (slide.checkBox.html || '');
        col3.appendChild(checkBox);
      }

      if (slide.finalBox) {
        var finalClasses = slide.finalBox.reveal === false ? 'tabla-final-box' : 'tabla-final-box math-step';
        var finalBox = createEl('div', finalClasses, {
          'data-speech': slide.finalBox.speech || ''
        });
        finalBox.innerHTML =
          '<span class="tabla-final-box-title">' +
          escapeHtml(slide.finalBox.title || 'Végeredmény') +
          '</span>' +
          (slide.finalBox.html || '');
        col3.appendChild(finalBox);
      }

      grid.appendChild(col1);
      grid.appendChild(col2);
      grid.appendChild(col3);
      section.appendChild(grid);

      // Clicking the slide canvas reveals the next step sequentially
      section.addEventListener('click', function (e) {
        if (e.target && e.target.closest && e.target.closest('button, a, input, textarea')) {
          return;
        }
        revealNextStep();
      });

      return section;
    }

    function goToSlide(index) {
      if (index < 0 || index >= config.slides.length) {
        return;
      }
      if (tts) {
        tts.stop();
      }
      state.slideIndex = index;
      state.revealedCount = 0;
      state.showAllMode = false;

      var slide = config.slides[index];
      stage.innerHTML = '';

      var isDashboard = slide.type === 'dashboard' || index === 0;
      var slideEl = isDashboard ? renderDashboardSlide(slide) : renderDerivationSlide(slide);
      stage.appendChild(slideEl);

      state.revealables = Array.prototype.slice.call(
        slideEl.querySelectorAll('.math-step, .mistake-box')
      );
      applyRevealState(null);
      typeset(stage);
    }

    prevBtn.addEventListener('click', function () {
      goToSlide(state.slideIndex - 1);
    });

    nextSlideBtn.addEventListener('click', function () {
      goToSlide(state.slideIndex + 1);
    });

    nextStepBtn.addEventListener('click', function () {
      revealNextStep();
    });

    toggleAllBtn.addEventListener('click', function () {
      toggleShowAll();
    });

    function onKeyDown(e) {
      if (e.target && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) {
        return;
      }
      if (e.code === 'Space' || e.key === 'ArrowRight') {
        e.preventDefault();
        if (!revealNextStep() && e.key === 'ArrowRight' && state.slideIndex < config.slides.length - 1) {
          goToSlide(state.slideIndex + 1);
        }
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        if (state.slideIndex > 0) {
          goToSlide(state.slideIndex - 1);
        }
      }
    }

    document.addEventListener('keydown', onKeyDown);

    // Render Slide 1 immediately
    goToSlide(0);

    return {
      goToSlide: goToSlide,
      revealNextStep: revealNextStep,
      toggleShowAll: toggleShowAll,
      getState: function () {
        return {
          slideIndex: state.slideIndex,
          revealedCount: state.revealedCount,
          totalRevealables: state.revealables.length,
          laserActive: laser.isActive()
        };
      },
      destroy: function () {
        document.removeEventListener('keydown', onKeyDown);
        laser.destroy();
        if (tts) {
          tts.destroy();
        }
        if (floatingControls.parentNode) {
          floatingControls.parentNode.removeChild(floatingControls);
        }
      }
    };
  }

  global.TablaEngine = {
    init: init
  };
})(window);

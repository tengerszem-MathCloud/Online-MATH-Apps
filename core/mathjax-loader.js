/* ==========================================================================
   MathJax 3 Loader & Safe Typeset Wrapper (core/mathjax-loader.js)
   Exposes window.MathCore.typeset(element?)
   ========================================================================== */

(function (global) {
  'use strict';

  var MATHJAX_CDN = 'https://cdn.jsdelivr.net/npm/mathjax@3/es5/tex-mml-chtml.js';

  // Verify UTF-8 charset declaration expectation
  if (typeof document !== 'undefined') {
    var charsetMeta = document.querySelector('head > meta[charset]');
    if (!charsetMeta || charsetMeta.getAttribute('charset').toUpperCase() !== 'UTF-8') {
      console.warn('[MathCore] Expected <meta charset="UTF-8"> as the first tag inside <head>.');
    }
  }

  var readyResolve = null;
  var isReady = false;
  var readyPromise = new Promise(function (resolve) {
    readyResolve = resolve;
  });

  function markReady() {
    if (!isReady) {
      isReady = true;
      if (readyResolve) {
        readyResolve(true);
      }
    }
  }

  // Configure MathJax 3 before loading script if not already configured
  if (!global.MathJax || typeof global.MathJax.typesetPromise !== 'function') {
    var existingStartup = (global.MathJax && global.MathJax.startup) || {};
    var prevReady = existingStartup.ready;

    global.MathJax = Object.assign({}, global.MathJax || {}, {
      tex: {
        inlineMath: [['$', '$'], ['\\(', '\\)']],
        displayMath: [['$$', '$$'], ['\\[', '\\]']],
        processEscapes: true
      },
      svg: {
        fontCache: 'global'
      },
      startup: Object.assign({}, existingStartup, {
        ready: function () {
          if (typeof prevReady === 'function') {
            prevReady();
          } else if (global.MathJax && global.MathJax.startup && global.MathJax.startup.defaultReady) {
            global.MathJax.startup.defaultReady();
          }
          markReady();
        }
      })
    });
  } else {
    markReady();
  }

  // Inject MathJax 3 CDN script if not already present
  if (typeof document !== 'undefined' && !document.getElementById('MathJax-script')) {
    var script = document.createElement('script');
    script.id = 'MathJax-script';
    script.async = true;
    script.src = MATHJAX_CDN;
    script.onerror = function () {
      console.warn('[MathCore] Failed to load MathJax 3 from CDN; continuing without typesetting.');
      markReady();
    };
    (document.head || document.documentElement).appendChild(script);
  }

  // Fallback timeout so callers awaiting typeset never hang indefinitely offline
  setTimeout(function () {
    markReady();
  }, 6000);

  // Sequential queue to avoid overlapping MathJax.typesetPromise calls
  var typesetQueue = Promise.resolve();

  function toElementList(target) {
    if (!target) {
      return null;
    }
    if (Array.isArray(target)) {
      return target.filter(Boolean);
    }
    if (typeof NodeList !== 'undefined' && target instanceof NodeList) {
      return Array.prototype.slice.call(target);
    }
    return [target];
  }

  function typeset(element) {
    typesetQueue = typesetQueue.then(function () {
      return readyPromise.then(function () {
        if (!global.MathJax || typeof global.MathJax.typesetPromise !== 'function') {
          return;
        }
        var elements = toElementList(element);
        try {
          if (elements && typeof global.MathJax.typesetClear === 'function') {
            global.MathJax.typesetClear(elements);
          }
          return elements
            ? global.MathJax.typesetPromise(elements)
            : global.MathJax.typesetPromise();
        } catch (err) {
          console.error('[MathCore] MathJax typeset error:', err);
        }
      });
    }).catch(function (err) {
      console.error('[MathCore] Typeset queue error:', err);
    });

    return typesetQueue;
  }

  global.MathCore = Object.assign({}, global.MathCore || {}, {
    typeset: typeset,
    whenReady: function () {
      return readyPromise;
    }
  });
})(window);

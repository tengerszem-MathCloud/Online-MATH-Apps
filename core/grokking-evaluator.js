/* ==========================================================================
   Grokking Math Answer Evaluator (core/grokking-evaluator.js)
   Normalized numeric/algebraic matching, order-independent multi-root support,
   rule-based Hungarian pedagogical hints, and student syntax -> LaTeX converter.
   Exposes window.GrokkingEvaluator
   ========================================================================== */

(function (global) {
  'use strict';

  var EPSILON = 1e-6;

  function normalize(raw) {
    if (raw === null || raw === undefined) {
      return '';
    }
    return String(raw)
      .trim()
      .replace(/[\u2212\u2013\u2014]/g, '-')
      .replace(/[\u00D7\u22C5]/g, '*')
      .replace(/,/g, '.')
      .replace(/√/g, 'sqrt')
      .replace(/\s+/g, '')
      .toLowerCase();
  }

  /**
   * Safe recursive-descent arithmetic evaluator (no eval/Function).
   * Supports +, -, *, /, ^, parentheses, unary +/-, and sqrt(...).
   * Returns NaN if the expression contains variables or invalid syntax.
   */
  function toNumeric(raw) {
    var s = normalize(raw);
    if (!s) {
      return NaN;
    }
    // Expand shorthand sqrt followed by digits (e.g. sqrt2 -> sqrt(2))
    s = s.replace(/sqrt(\d+(?:\.\d+)?)/g, 'sqrt($1)');
    // Implicit multiplication like 2sqrt(3) or 2(3)
    s = s.replace(/(\d)(sqrt|\()/g, '$1*$2');
    s = s.replace(/(\))(\d|sqrt|\()/g, '$1*$2');

    // Only allow safe arithmetic characters and 'sqrt'
    var stripped = s.replace(/sqrt/g, '');
    if (/[^0-9.+\-*/^()]/.test(stripped)) {
      return NaN;
    }

    var pos = 0;

    function peek() {
      return s[pos];
    }

    function consume(ch) {
      if (s[pos] === ch) {
        pos += 1;
        return true;
      }
      return false;
    }

    function parseExpr() {
      var val = parseTerm();
      while (peek() === '+' || peek() === '-') {
        var op = s[pos++];
        var rhs = parseTerm();
        val = op === '+' ? val + rhs : val - rhs;
      }
      return val;
    }

    function parseTerm() {
      var val = parsePower();
      while (peek() === '*' || peek() === '/') {
        var op = s[pos++];
        var rhs = parsePower();
        val = op === '*' ? val * rhs : val / rhs;
      }
      return val;
    }

    function parsePower() {
      var base = parseUnary();
      if (peek() === '^') {
        pos += 1;
        var exp = parsePower();
        return Math.pow(base, exp);
      }
      return base;
    }

    function parseUnary() {
      if (consume('+')) {
        return parseUnary();
      }
      if (consume('-')) {
        return -parseUnary();
      }
      return parsePrimary();
    }

    function parsePrimary() {
      if (s.slice(pos, pos + 4) === 'sqrt') {
        pos += 4;
        if (!consume('(')) {
          return NaN;
        }
        var inner = parseExpr();
        if (!consume(')')) {
          return NaN;
        }
        return inner < 0 ? NaN : Math.sqrt(inner);
      }

      if (consume('(')) {
        var val = parseExpr();
        if (!consume(')')) {
          return NaN;
        }
        return val;
      }

      var start = pos;
      var dotSeen = false;
      while (pos < s.length && ((s[pos] >= '0' && s[pos] <= '9') || s[pos] === '.')) {
        if (s[pos] === '.') {
          if (dotSeen) {
            return NaN;
          }
          dotSeen = true;
        }
        pos += 1;
      }
      if (start === pos) {
        return NaN;
      }
      return Number(s.slice(start, pos));
    }

    var result = parseExpr();
    if (pos !== s.length || !Number.isFinite(result)) {
      return NaN;
    }
    return result;
  }

  function nearlyEqual(a, b) {
    return Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= EPSILON;
  }

  function valuesMatch(studentRaw, expectedRaw) {
    var sNorm = normalize(studentRaw);
    var eNorm = normalize(expectedRaw);
    if (!sNorm || !eNorm) {
      return false;
    }
    if (sNorm === eNorm) {
      return true;
    }
    var sNum = toNumeric(sNorm);
    var eNum = toNumeric(eNorm);
    if (Number.isFinite(sNum) && Number.isFinite(eNum)) {
      return nearlyEqual(sNum, eNum);
    }
    return false;
  }

  function absValuesMatch(studentRaw, expectedRaw) {
    var sNorm = normalize(studentRaw);
    var eNorm = normalize(expectedRaw);
    if (!sNorm || !eNorm) {
      return false;
    }
    var sNum = toNumeric(sNorm);
    var eNum = toNumeric(eNorm);
    if (Number.isFinite(sNum) && Number.isFinite(eNum)) {
      return nearlyEqual(Math.abs(sNum), Math.abs(eNum));
    }
    var sUnsigned = sNorm.replace(/^[+-]/, '');
    var eUnsigned = eNorm.replace(/^[+-]/, '');
    return sUnsigned === eUnsigned;
  }

  /**
   * Checks if studentValues match expectedValues under predicate fn(s, e),
   * supporting both positional and order-independent matching.
   */
  function matchArrays(studentValues, expectedValues, orderIndependent, matchFn) {
    if (studentValues.length !== expectedValues.length) {
      return false;
    }
    if (!orderIndependent) {
      for (var i = 0; i < expectedValues.length; i++) {
        if (!matchFn(studentValues[i], expectedValues[i])) {
          return false;
        }
      }
      return true;
    }

    var used = new Array(expectedValues.length).fill(false);
    function backtrack(idx) {
      if (idx === studentValues.length) {
        return true;
      }
      for (var j = 0; j < expectedValues.length; j++) {
        if (!used[j] && matchFn(studentValues[idx], expectedValues[j])) {
          used[j] = true;
          if (backtrack(idx + 1)) {
            return true;
          }
          used[j] = false;
        }
      }
      return false;
    }
    return backtrack(0);
  }

  function countPartialMatches(studentValues, expectedValues, orderIndependent) {
    if (!orderIndependent) {
      var count = 0;
      var len = Math.min(studentValues.length, expectedValues.length);
      for (var i = 0; i < len; i++) {
        if (valuesMatch(studentValues[i], expectedValues[i])) {
          count += 1;
        }
      }
      return count;
    }

    var used = new Array(expectedValues.length).fill(false);
    var matched = 0;
    for (var s = 0; s < studentValues.length; s++) {
      for (var e = 0; e < expectedValues.length; e++) {
        if (!used[e] && valuesMatch(studentValues[s], expectedValues[e])) {
          used[e] = true;
          matched += 1;
          break;
        }
      }
    }
    return matched;
  }

  function evaluate(studentInputs, task) {
    var inputs = Array.isArray(studentInputs) ? studentInputs : [studentInputs];
    var expected = Array.isArray(task && task.answers) ? task.answers : [];
    var orderIndependent = Boolean(task && task.orderIndependent);

    // Check if any field is empty
    var hasEmpty = inputs.some(function (val) {
      return normalize(val) === '';
    });
    if (hasEmpty) {
      return {
        correct: false,
        variant: 'hint',
        ruleType: 'empty',
        message: 'Kérlek, töltsd ki az összes válaszmezőt az ellenőrzéshez!'
      };
    }

    // 1. Exact / numeric correctness check
    if (matchArrays(inputs, expected, orderIndependent, valuesMatch)) {
      return {
        correct: true,
        variant: 'success',
        ruleType: 'correct',
        message: (task && task.successMessage) || 'Helyes válasz! Szép munka!'
      };
    }

    // 2. Grokking rule-based error detection
    var rules = Array.isArray(task && task.errorRules) ? task.errorRules : [];
    var normalizedInputs = inputs.map(normalize);
    var joinedNormalized = normalizedInputs.join(';');

    for (var i = 0; i < rules.length; i++) {
      var rule = rules[i];
      if (!rule || !rule.type) {
        continue;
      }

      if (rule.type === 'sign_error') {
        if (matchArrays(inputs, expected, orderIndependent, absValuesMatch)) {
          return {
            correct: false,
            variant: 'hint',
            ruleType: 'sign_error',
            message: rule.hint
          };
        }
      } else if (rule.type === 'partial_correct') {
        var matchedCount = countPartialMatches(inputs, expected, orderIndependent);
        if (matchedCount > 0 && matchedCount < expected.length) {
          return {
            correct: false,
            variant: 'hint',
            ruleType: 'partial_correct',
            message: rule.hint
          };
        }
      } else if (rule.type === 'exact') {
        var targets = Array.isArray(rule.match) ? rule.match : [rule.match];
        var hitExact = targets.some(function (t) {
          var nt = normalize(t);
          return nt && (joinedNormalized === nt || normalizedInputs.indexOf(nt) !== -1);
        });
        if (hitExact) {
          return {
            correct: false,
            variant: 'hint',
            ruleType: 'exact',
            message: rule.hint
          };
        }
      } else if (rule.type === 'regex') {
        try {
          var re = new RegExp(rule.pattern, rule.flags || 'i');
          if (re.test(joinedNormalized) || normalizedInputs.some(function (v) { return re.test(v); })) {
            return {
              correct: false,
              variant: 'hint',
              ruleType: 'regex',
              message: rule.hint
            };
          }
        } catch (err) {
          console.warn('[GrokkingEvaluator] Invalid regex rule:', rule.pattern, err);
        }
      } else if (rule.type === 'fallback') {
        return {
          correct: false,
          variant: 'error',
          ruleType: 'fallback',
          message: rule.hint
        };
      }
    }

    // Default pedagogical message (never just "Rossz")
    return {
      correct: false,
      variant: 'error',
      ruleType: 'default_fallback',
      message: 'Ellenőrizd még egyszer a számolási lépéseidet és az előjeleket, majd próbáld újra!'
    };
  }

  /**
   * Converts student typed math syntax (e.g. "x^2 - 3/2 + √5") into clean LaTeX
   * for live MathJax preview rendering.
   */
  function studentSyntaxToLatex(raw) {
    if (!raw || !String(raw).trim()) {
      return '';
    }
    var tex = String(raw).trim();
    // Normalize unicode minus
    tex = tex.replace(/[\u2212\u2013]/g, '-');
    // Convert sqrt(...) and √(...) and √number/var
    tex = tex.replace(/(?:sqrt|√)\s*\(([^()]+)\)/gi, '\\sqrt{$1}');
    tex = tex.replace(/(?:sqrt|√)\s*([a-zA-Z0-9]+)/gi, '\\sqrt{$1}');
    // Convert multi-char exponents like ^12 or ^-2 or ^(x+1)
    tex = tex.replace(/\^\(([^()]+)\)/g, '^{$1}');
    tex = tex.replace(/\^(-?[a-zA-Z0-9]+)/g, '^{$1}');
    // Convert simple fractions like (a+b)/(c+d) or -3/2 or x/4
    tex = tex.replace(/\(([^()]+)\)\s*\/\s*\(([^()]+)\)/g, '\\frac{$1}{$2}');
    tex = tex.replace(/(-?[a-zA-Z0-9^{}]+)\s*\/\s*([a-zA-Z0-9^{}]+)/g, '\\frac{$1}{$2}');
    // Multiplication sign
    tex = tex.replace(/\*/g, ' \\cdot ');
    return tex;
  }

  global.GrokkingEvaluator = {
    normalize: normalize,
    toNumeric: toNumeric,
    valuesMatch: valuesMatch,
    evaluate: evaluate,
    studentSyntaxToLatex: studentSyntaxToLatex
  };
})(window);

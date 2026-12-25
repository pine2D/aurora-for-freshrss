#!/usr/bin/env node
/**
 * Aurora v3 — fast static invariant gate (used by .husky/pre-commit & CI).
 * Verifies 17 static rules:
 *  1. metadata.json valid JSON object, no _frss.css, listed files and Aurora RTL imports are current
 *  2. All CSS files parse cleanly via PostCSS
 *  3. Zero dead FreshRSS darkMode_on / darkMode_off selectors
 *  4. Zero ambiguous [src$="starred.svg"] suffix selectors (must include leading "/")
 *  5. Zero external @import font URLs
 *  6. !important strictly restricted to 01-mechanics.css (print/mobile) & prefers-reduced-motion: reduce
 *  7. State specificity inversion guard (same @layer & overlapping @media: non-mutually-exclusive
 *     state override must never lose to an earlier base rule)
 *  8. Per-container composite :focus-within box-shadow guard (each :focus-within box-shadow
 *     shell requires a scoped, media-compatible inner form-control :focus { box-shadow: none })
 *  9. Undefined CSS custom property guard (every var(--name) without fallback must be defined)
 * 10. Motion hygiene guard (no transition: all / transition-property: all, and no
 *     layout-thrashing width transitions on .aside drawers or #slider panels)
 * 11. Manifest JavaScript syntax guard (every listed .js file parses cleanly via vm.Script)
 * 12. Programmatic WCAG AA contrast guard (>= 4.5:1) on exact :root & html.darkMode_auto tokens
 * 13. Z-index token discipline (values outside -10..20 must reference declared --z-* tokens
 *     from 02-tokens.css; local --z-* definitions outside 02-tokens.css are disallowed)
 * 14. Root-scope :has() performance guard (forbids :has() on html / body / :root outside
 *     print-only @media so large-stream mutations never trigger full-document layout invalidation)
 * 15. .flux / ul.flux_header / .dropdown.no-mobile containing-block & PaintLayer guard
 *     (forbids non-reset content-visibility, contain, transform, filter, backdrop-filter,
 *     will-change, container-type, or container on list rows and sidebar gear wrappers)
 * 16. Host CSS load-bearing contract & image raster guard (requires screen-scoped
 *     html { height: 100% } for FreshRSS auto_load_more and unlayered [hidden] { display: none };
 *     forbids non-none filter on scrolling article body images)
 * 17. #stream shallow MutationObserver guard (forbids subtree: true on #stream observers in JS
 *     so streaming extension writes inside article.flux_content never wake list-row observers)
 */
import { createHash } from 'node:crypto';
import { readFileSync, existsSync, lstatSync, realpathSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import postcss from 'postcss';

export const STATIC_RULE_COUNT = 17;

export function splitTopLevel(str, delim) {
  const parts = [];
  let depth = 0;
  let inAttr = 0;
  let cur = '';
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (ch === '(') depth++;
    else if (ch === ')') depth = Math.max(0, depth - 1);
    else if (ch === '[') inAttr++;
    else if (ch === ']') inAttr = Math.max(0, inAttr - 1);
    if (ch === delim && depth === 0 && inAttr === 0) {
      parts.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  if (cur.trim()) parts.push(cur.trim());
  return parts;
}

function cmpSpec(a, b) {
  if (a[0] !== b[0]) return a[0] - b[0];
  if (a[1] !== b[1]) return a[1] - b[1];
  return a[2] - b[2];
}

export function calcSpecificity(sel) {
  let a = 0;
  let b = 0;
  let c = 0;
  let i = 0;
  const s = sel.trim();
  while (i < s.length) {
    const ch = s[i];
    if (/\s|>|\+|~|,/.test(ch)) {
      i++;
      continue;
    }
    if (ch === '*') {
      i++;
      continue;
    }
    if (ch === '#') {
      a++;
      i++;
      while (i < s.length && /[\w-]/.test(s[i])) i++;
      continue;
    }
    if (ch === '.') {
      b++;
      i++;
      while (i < s.length && /[\w-]/.test(s[i])) i++;
      continue;
    }
    if (ch === '[') {
      b++;
      while (i < s.length && s[i] !== ']') i++;
      i++;
      continue;
    }
    if (ch === ':' && s[i + 1] === ':') {
      c++;
      i += 2;
      while (i < s.length && /[\w-]/.test(s[i])) i++;
      continue;
    }
    if (ch === ':') {
      i++;
      let name = '';
      while (i < s.length && /[\w-]/.test(s[i])) {
        name += s[i++];
      }
      if (s[i] === '(') {
        let depth = 1;
        let inner = '';
        i++;
        while (i < s.length && depth > 0) {
          if (s[i] === '(') depth++;
          else if (s[i] === ')') depth--;
          if (depth > 0) inner += s[i];
          i++;
        }
        if (name === 'where') {
          // :where() always contributes (0, 0, 0)
        } else if (name === 'is' || name === 'not' || name === 'has') {
          let best = [0, 0, 0];
          for (const sub of splitTopLevel(inner, ',')) {
            const sp = calcSpecificity(sub);
            if (cmpSpec(sp, best) > 0) best = sp;
          }
          a += best[0];
          b += best[1];
          c += best[2];
        } else {
          b++;
        }
      } else if (name === 'before' || name === 'after' || name === 'first-line' || name === 'first-letter') {
        c++;
      } else {
        b++;
      }
      continue;
    }
    if (/[a-zA-Z_-]/.test(ch)) {
      c++;
      while (i < s.length && /[\w-]/.test(s[i])) i++;
      continue;
    }
    i++;
  }
  return [a, b, c];
}

function getLayerName(rule) {
  let p = rule.parent;
  while (p) {
    if (p.type === 'atrule' && p.name === 'layer') return p.params.trim();
    p = p.parent;
  }
  return 'unlayered';
}

function getMediaScope(rule) {
  const scopes = [];
  let p = rule.parent;
  while (p) {
    if (p.type === 'atrule' && p.name === 'media') {
      scopes.unshift(p.params.replace(/\s+/g, ' ').trim());
    }
    p = p.parent;
  }
  return scopes.join(' && ');
}

function isPrintOnlyMedia(ruleMedia) {
  if (!ruleMedia) return false;
  return ruleMedia.split(' && ').some((scope) => {
    const branches = scope.split(',').map((b) => b.trim()).filter(Boolean);
    return branches.length > 0 && branches.every((b) => /^(?:only\s+)?print(?:\s+and\b|\s*$)/i.test(b));
  });
}

function isReducedMotionReduceMedia(ruleMedia) {
  if (!ruleMedia) return false;
  return ruleMedia.split(' && ').some((scope) => {
    const branches = scope.split(',').map((b) => b.trim()).filter(Boolean);
    return (
      branches.length > 0 &&
      branches.every(
        (b) => !/\b(?:not|or)\b/i.test(b) && /\(\s*prefers-reduced-motion\s*:\s*reduce\s*\)/i.test(b)
      )
    );
  });
}

function isForcedColorsActiveMedia(ruleMedia) {
  if (!ruleMedia) return false;
  return ruleMedia.split(' && ').some((scope) => {
    const branches = scope.split(',').map((b) => b.trim()).filter(Boolean);
    return (
      branches.length > 0 &&
      branches.every(
        (b) => !/\b(?:not|or)\b/i.test(b) && /\(\s*forced-colors\s*:\s*active\s*\)/i.test(b)
      )
    );
  });
}

function isScreenOnlyMedia(ruleMedia) {
  if (!ruleMedia) return false;
  return ruleMedia.split(' && ').every((scope) => {
    const branches = scope.split(',').map((b) => b.trim()).filter(Boolean);
    return branches.length > 0 && branches.every((b) => /^(?:only\s+)?screen$/i.test(b));
  });
}

function getNonLayerNonMediaAtRule(rule) {
  let p = rule.parent;
  while (p) {
    if (p.type === 'atrule' && p.name !== 'layer' && p.name !== 'media') {
      return p.name;
    }
    p = p.parent;
  }
  return null;
}

function mediaCanOverlap(baseMedia, stateMedia) {
  if (!baseMedia || !stateMedia || baseMedia === stateMedia) return true;
  if (stateMedia.startsWith(`${baseMedia} && `) || baseMedia.startsWith(`${stateMedia} && `)) return true;
  return false;
}

function mediaCovers(resetMedia, hostMedia) {
  if (!resetMedia) return true;
  if (!hostMedia) return false;
  return resetMedia === hostMedia || hostMedia.startsWith(`${resetMedia} && `);
}

function stripFunctionalParens(s) {
  let out = '';
  let depth = 0;
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '(') depth++;
    else if (s[i] === ')') depth = Math.max(0, depth - 1);
    else if (depth === 0) out += s[i];
  }
  return out;
}

function stripNotParens(sel) {
  let out = '';
  let i = 0;
  while (i < sel.length) {
    if (sel.slice(i, i + 5).toLowerCase() === ':not(') {
      let depth = 1;
      i += 5;
      while (i < sel.length && depth > 0) {
        if (sel[i] === '(') depth++;
        else if (sel[i] === ')') depth--;
        i++;
      }
      continue;
    }
    out += sel[i++];
  }
  return out;
}

function unwrapWhere(sel) {
  let cur = sel;
  for (let pass = 0; pass < 5; pass++) {
    const idx = cur.toLowerCase().indexOf(':where(');
    if (idx === -1) break;
    let depth = 1;
    let j = idx + 7;
    while (j < cur.length && depth > 0) {
      if (cur[j] === '(') depth++;
      else if (cur[j] === ')') depth--;
      j++;
    }
    if (depth !== 0) break;
    cur = cur.slice(0, idx) + cur.slice(idx + 7, j - 1) + cur.slice(j);
  }
  return cur;
}

function splitCompoundParts(sel) {
  let depth = 0;
  let inAttr = 0;
  let cur = '';
  const parts = [];
  for (let i = 0; i < sel.length; i++) {
    const ch = sel[i];
    if (ch === '(') depth++;
    else if (ch === ')') depth = Math.max(0, depth - 1);
    else if (ch === '[') inAttr++;
    else if (ch === ']') inAttr = Math.max(0, inAttr - 1);
    if (depth === 0 && inAttr === 0 && /[\s>+~]/.test(ch)) {
      if (cur) parts.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  if (cur) parts.push(cur);
  return parts;
}

function extractSimpleNegatedClasses(compound) {
  const negated = new Set();
  let i = 0;
  let parenDepth = 0;
  while (i < compound.length) {
    if (parenDepth === 0 && compound.slice(i, i + 5).toLowerCase() === ':not(') {
      let depth = 1;
      let inner = '';
      i += 5;
      while (i < compound.length && depth > 0) {
        if (compound[i] === '(') depth++;
        else if (compound[i] === ')') depth--;
        if (depth > 0) inner += compound[i];
        i++;
      }
      const trimmed = inner.trim();
      if (/^\.[\w-]+$/.test(trimmed)) {
        negated.add(trimmed.slice(1));
      }
      continue;
    }
    if (compound[i] === '(') parenDepth++;
    else if (compound[i] === ')') parenDepth = Math.max(0, parenDepth - 1);
    i++;
  }
  return negated;
}

function extractPositiveClasses(compound) {
  const base = stripFunctionalParens(compound).replace(/\[[^\]]*\]/g, '');
  const classes = new Set();
  const re = /\.([\w-]+)/g;
  let m;
  while ((m = re.exec(base)) !== null) {
    classes.add(m[1]);
  }
  return classes;
}

function compoundsMutuallyExclusive(a, b) {
  if (!a || !b) return false;
  const negA = extractSimpleNegatedClasses(a);
  const posB = extractPositiveClasses(b);
  for (const cls of negA) {
    if (posB.has(cls)) return true;
  }
  const negB = extractSimpleNegatedClasses(b);
  const posA = extractPositiveClasses(a);
  for (const cls of negB) {
    if (posA.has(cls)) return true;
  }
  return false;
}

function selectorsMutuallyExclusive(baseSel, stateSel) {
  const baseParts = splitCompoundParts(unwrapWhere(baseSel));
  const stateParts = splitCompoundParts(unwrapWhere(stateSel));
  if (baseParts.length === 0 || stateParts.length === 0) return false;
  // Only exempt directly provable top-level :not(.X) vs .X on the SAME subject element
  // (never infer ancestor identity across combinators or inside :has(...) sub-selectors).
  return compoundsMutuallyExclusive(baseParts[baseParts.length - 1], stateParts[stateParts.length - 1]);
}

function extractTargetKey(sel) {
  const unwrapped = unwrapWhere(sel);
  const flat = stripFunctionalParens(unwrapped)
    .replace(/\[[^\]]*\]/g, '')
    .replace(/:(?:hover|focus-within|focus-visible|focus|target|visited|active|not|is|has|where|first-child|last-child|nth-child)\b/g, '')
    .trim();
  const tokens = flat.split(/(?:\s+|>|\+|~)/).filter(Boolean);
  if (tokens.length === 0) return '';
  const clean = (t) => t.replace(/\.(?:active|visible|is-hidden|closed|current|favorite|not_read|empty|error)\b/g, '');
  const root = clean(tokens[0]);
  const tail = clean(tokens[tokens.length - 1]);
  const prev = tokens.length >= 2 ? clean(tokens[tokens.length - 2]) : '';
  return `${root}|${prev}>${tail}`;
}

const STATE_MOD_RE = /:(?:hover|active|focus-within|focus-visible|focus|target)\b|\.(?:active|visible|is-hidden|closed)\b/;

function isStateSelector(sel) {
  return STATE_MOD_RE.test(stripNotParens(sel));
}

function normalizeSelSpaces(sel) {
  return sel
    .trim()
    .replace(/\s*>\s*/g, ' > ')
    .replace(/\s*\+\s*/g, ' + ')
    .replace(/\s*~\s*/g, ' ~ ')
    .replace(/\s+/g, ' ');
}

function extractFocusWithinInfo(sel) {
  const norm = normalizeSelSpaces(sel);
  const parts = splitCompoundParts(norm);
  if (parts.length === 0) return null;
  // Only treat as a composite :focus-within container rule when :focus-within is
  // on the subject element itself (not an ancestor of a descendant selector).
  if (!/:focus-within\b/.test(parts[parts.length - 1])) return null;
  const idx = norm.lastIndexOf(':focus-within');
  const host = norm.slice(0, idx).trim();
  if (!host) return null;
  // For composite wrappers like `header.header .item.search .stick`, allow inner
  // descendant resets scoped to either the exact `.stick` host or its narrow wrapper.
  const stickStripped = host.replace(/\s+\.stick(?:\.[\w-]+)*(?::has\([^)]*\))?$/, '').trim();
  const scope = stickStripped && stickStripped !== host ? stickStripped : host;
  return { host, scope };
}

function isControlFocusResetSelector(sel) {
  const parts = splitCompoundParts(sel);
  if (parts.length === 0) return false;
  const tail = stripNotParens(parts[parts.length - 1]);
  return /:focus\b/.test(tail) && !/:focus-within\b/.test(tail);
}

function hasFormControlResetTarget(restOfSel) {
  return /\b(?:input|select|textarea)\b|\*/i.test(restOfSel);
}

function matchesFocusReset(focusWithinEntry, resetEntry) {
  if (!mediaCovers(resetEntry.media, focusWithinEntry.media)) {
    return false;
  }
  // Allow valid selectors such as `.comp .stick:focus-within > input:focus`
  const r = normalizeSelSpaces(resetEntry.sel).replace(/:focus-within\b/g, '');
  const { host, scope } = focusWithinEntry;
  if (r.startsWith(`${host} `)) {
    const rest = r.slice(host.length).trim();
    // Reject sibling combinators (+ / ~) — only direct children (>) or descendants inside host qualify
    if (/^[+~]/.test(rest)) return false;
    return hasFormControlResetTarget(rest);
  }
  // When using parent-wrapper shorthand (`header.header .item.search input#search:focus`),
  // require a descendant combinator (NEVER direct child `>` or sibling `+`/`~`).
  if (scope !== host && r.startsWith(`${scope} `)) {
    const rest = r.slice(scope.length).trim();
    if (/^[>+~]/.test(rest)) return false;
    return /^(?:input|select|textarea)\b/i.test(rest);
  }
  return false;
}

const CSS_GLOBAL_KEYWORDS = new Set([
  'initial', 'inherit', 'unset', 'revert', 'revert-layer',
]);
const TRANSITION_NON_PROP_KEYWORDS = new Set([
  'ease', 'ease-in', 'ease-out', 'ease-in-out', 'linear',
  'step-start', 'step-end', 'normal', 'allow-discrete',
  ...CSS_GLOBAL_KEYWORDS,
]);
const CSS_TIME_RE = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:m?s)$/i;

function stripCssFunctions(str) {
  let out = '';
  let i = 0;
  while (i < str.length) {
    if (/[a-zA-Z_-]/.test(str[i])) {
      let j = i;
      while (j < str.length && /[\w-]/.test(str[j])) j++;
      if (str[j] === '(') {
        let depth = 1;
        j++;
        while (j < str.length && depth > 0) {
          if (str[j] === '(') depth++;
          else if (str[j] === ')') depth--;
          j++;
        }
        out += ' __fn__ ';
        i = j;
        continue;
      }
      out += str.slice(i, j);
      i = j;
      continue;
    }
    out += str[i++];
  }
  return out;
}

function getTransitionProperties(declProp, declValue) {
  const propName = declProp.toLowerCase();
  const items = splitTopLevel(declValue, ',');
  const props = [];
  for (const raw of items) {
    const item = raw.trim();
    if (!item) continue;
    if (propName === 'transition-property') {
      props.push(item.toLowerCase());
      continue;
    }
    const tokens = stripCssFunctions(item).trim().split(/\s+/).filter(Boolean);
    if (tokens.length === 0) continue;
    const lowered = tokens.map((t) => t.toLowerCase());
    if (lowered.length === 1 && (lowered[0] === 'none' || CSS_GLOBAL_KEYWORDS.has(lowered[0]))) {
      props.push(lowered[0]);
      continue;
    }
    const propToks = lowered.filter((t) => t !== '__fn__' && !CSS_TIME_RE.test(t) && !TRANSITION_NON_PROP_KEYWORDS.has(t));
    if (propToks.length === 0) {
      // Shorthand with duration/easing/behavior and omitted property implicitly animates `all`
      props.push('all');
    } else {
      for (const p of propToks) props.push(p);
    }
  }
  return props;
}

function collectOwnedDecls(container, out = []) {
  for (const node of container.nodes || []) {
    if (node.type === 'decl') {
      out.push(node);
    } else if (node.type === 'atrule' && node.name !== 'keyframes' && !node.name.endsWith('-keyframes')) {
      collectOwnedDecls(node, out);
    }
  }
  return out;
}

function resolveNestedSelectors(rule) {
  const ownSels = splitTopLevel(rule.selector, ',');
  let p = rule.parent;
  while (p && p.type !== 'rule') p = p.parent;
  if (!p) return ownSels;
  const parentSels = resolveNestedSelectors(p);
  const resolved = [];
  for (const ps of parentSels) {
    for (const cs of ownSels) {
      resolved.push(cs.includes('&') ? cs.replace(/&/g, ps) : `${ps} ${cs}`);
    }
  }
  return resolved;
}

function selectorTailTargetsDrawerOrSlider(sel) {
  const parts = splitCompoundParts(sel);
  const tail = parts[parts.length - 1] || '';
  const tailBase = stripFunctionalParens(tail);
  // Decorative pseudo-elements (e.g. .aside::before) do not animate the host container width
  if (/::[\w-]+/.test(tailBase)) return false;
  // Exact .aside class or #slider ID token (not bare `aside` tag or `#slider-content`)
  if (/(?:\.aside|#slider)(?=$|[.:[#])/.test(tailBase)) return true;

  // Also inspect positive subject-matching functional pseudo-classes :is(...) / :where(...)
  // while continuing to ignore :not(...) and :has(...).
  for (let i = 0; i < tail.length; i++) {
    if (tail[i] !== ':') continue;
    let j = i + 1;
    let name = '';
    while (j < tail.length && /[\w-]/.test(tail[j])) name += tail[j++];
    if (tail[j] !== '(') continue;
    let d = 1;
    let inner = '';
    j++;
    while (j < tail.length && d > 0) {
      if (tail[j] === '(') d++;
      else if (tail[j] === ')') d--;
      if (d > 0) inner += tail[j];
      j++;
    }
    if (name === 'is' || name === 'where') {
      for (const sub of splitTopLevel(inner, ',')) {
        if (selectorTailTargetsDrawerOrSlider(sub.trim())) return true;
      }
    }
    i = j - 1;
  }
  return false;
}

// === Rule 12: WCAG 2.1 contrast helpers ===
const STRICT_NUM_RE = /^(?:\d+(?:\.\d+)?|\.\d+)$/;

function parseColor(raw) {
  if (typeof raw !== 'string') return null;
  const s = raw.trim();
  const hex = s.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (hex) {
    const h = hex[1].length === 3
      ? hex[1].split('').map((c) => c + c).join('')
      : hex[1];
    const n = parseInt(h, 16);
    return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255, a: 1 };
  }
  const rgba = s.match(/^rgba?\(\s*([^,]+)\s*,\s*([^,]+)\s*,\s*([^,)]+)(?:\s*,\s*([^)]+))?\s*\)$/i);
  if (rgba) {
    const parts = [rgba[1].trim(), rgba[2].trim(), rgba[3].trim()];
    const alphaRaw = rgba[4] !== undefined ? rgba[4].trim() : '1';
    if (!parts.every((p) => STRICT_NUM_RE.test(p)) || !STRICT_NUM_RE.test(alphaRaw)) {
      return null;
    }
    const [r, g, b] = parts.map(Number);
    const a = Number(alphaRaw);
    if (
      !Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b) || !Number.isFinite(a) ||
      r < 0 || r > 255 || g < 0 || g > 255 || b < 0 || b > 255 || a < 0 || a > 1
    ) {
      return null;
    }
    return { r, g, b, a };
  }
  return null;
}

function compositeOver(fg, bg) {
  const a = fg.a;
  return {
    r: fg.r * a + bg.r * (1 - a),
    g: fg.g * a + bg.g * (1 - a),
    b: fg.b * a + bg.b * (1 - a),
    a: 1,
  };
}

function relativeLuminance({ r, g, b }) {
  const chan = [r, g, b].map((v) => {
    const s = v / 255;
    return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return chan[0] * 0.2126 + chan[1] * 0.7152 + chan[2] * 0.0722;
}

export function contrastRatio(fgRaw, bgRaw, baseBgRaw = null) {
  let fg = parseColor(fgRaw);
  let bg = parseColor(bgRaw);
  if (!fg || !bg) return null;
  if (bg.a < 1) {
    const base = parseColor(baseBgRaw);
    if (!base) return null;
    bg = compositeOver(bg, base);
  }
  if (fg.a < 1) {
    fg = compositeOver(fg, bg);
  }
  const l1 = relativeLuminance(fg);
  const l2 = relativeLuminance(bg);
  const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  return Number.isFinite(ratio) ? ratio : null;
}

const WCAG_AA_PAIRS = [
  // Resting surface, interactive list hover/active, and solid-CTA pairs enforced
  // symmetrically across Light & Dark (all >= 4.5:1 WCAG AA).
  ['--text-primary', '--bg-canvas'],
  ['--text-primary', '--bg-rail'],
  ['--text-primary', '--bg-list'],
  ['--text-primary', '--bg-surface'],
  ['--text-primary', '--bg-hover'],
  ['--text-primary', '--bg-active'],
  ['--text-secondary', '--bg-canvas'],
  ['--text-secondary', '--bg-rail'],
  ['--text-secondary', '--bg-list'],
  ['--text-secondary', '--bg-surface'],
  ['--text-secondary', '--bg-hover'],
  ['--text-muted', '--bg-canvas'],
  ['--text-muted', '--bg-rail'],
  ['--text-muted', '--bg-list'],
  ['--text-muted', '--bg-surface'],
  ['--text-muted', '--bg-hover'],
  ['--text-muted', '--bg-active'],
  ['--text-read', '--bg-list'],
  ['--text-read', '--bg-canvas'],
  ['--text-read', '--bg-hover'],
  ['--accent-text', '--bg-canvas'],
  ['--accent-text', '--bg-rail'],
  ['--accent-text', '--bg-surface'],
  ['--accent-text', '--bg-active'],
  ['--accent-text', '--accent-soft', '--bg-canvas'],
  ['--on-accent', '--accent-solid'],
  ['--on-accent', '--accent-solid-hover'],
  ['--on-danger', '--danger-solid'],
  ['--on-danger', '--danger-solid-hover'],
  ['--danger-text', '--bg-canvas'],
  ['--danger-text', '--bg-surface'],
  ['--danger-text', '--danger-soft', '--bg-canvas'],
  ['--success-text', '--bg-canvas'],
  ['--success-text', '--bg-surface'],
  ['--success-text', '--success-soft', '--bg-canvas'],
  ['--warn-text', '--bg-canvas'],
  ['--warn-text', '--bg-surface'],
  ['--warn-text', '--warn-soft', '--bg-canvas'],
  ['--fg-pre', '--bg-pre'],
];

const GUARDED_CONTRAST_TOKENS = new Set(WCAG_AA_PAIRS.flat());

const Z_INDEX_LOCAL_MAX = 20;
const Z_INDEX_LOCAL_MIN = -10;

function extractVarCalls(str) {
  const calls = [];
  let i = 0;
  while (i < str.length) {
    if (str.slice(i, i + 4).toLowerCase() === 'var(') {
      let depth = 1;
      let j = i + 4;
      let inner = '';
      while (j < str.length && depth > 0) {
        if (str[j] === '(') depth++;
        else if (str[j] === ')') depth--;
        if (depth > 0) inner += str[j];
        j++;
      }
      if (depth === 0) {
        const parts = splitTopLevel(inner, ',');
        const name = (parts[0] || '').trim();
        const fallback = parts.length > 1 ? parts.slice(1).join(',').trim() : null;
        calls.push({ name, fallback });
      }
      i = j;
      continue;
    }
    i++;
  }
  return calls;
}

function checkZIndexValue(val, declaredZTokens) {
  const s = val.trim();
  const lowered = s.toLowerCase();
  if (lowered === 'auto' || CSS_GLOBAL_KEYWORDS.has(lowered)) return { ok: true };
  if (/^[+-]?\d+$/.test(s)) {
    const n = Number(s);
    if (n >= Z_INDEX_LOCAL_MIN && n <= Z_INDEX_LOCAL_MAX) return { ok: true };
    return {
      ok: false,
      reason: `values outside ${Z_INDEX_LOCAL_MIN}..${Z_INDEX_LOCAL_MAX} must reference declared var(--z-*) tokens from 02-tokens.css`,
    };
  }
  const varCalls = extractVarCalls(s);
  if (varCalls.length === 0) {
    return { ok: false, reason: 'must be auto, a local integer (-10..20), or reference declared var(--z-*) from 02-tokens.css' };
  }
  for (const call of varCalls) {
    if (!call.name.startsWith('--z-')) {
      return { ok: false, reason: `z-index variable "${call.name}" must use --z-* namespace from 02-tokens.css` };
    }
    if (!declaredZTokens.has(call.name)) {
      return { ok: false, reason: `z-index token "${call.name}" is not declared in 02-tokens.css` };
    }
    if (call.fallback !== null) {
      const fb = checkZIndexValue(call.fallback, declaredZTokens);
      if (!fb.ok) {
        return { ok: false, reason: `disallowed z-index fallback "${call.fallback}" (${fb.reason})` };
      }
    }
  }
  return { ok: true };
}

export function runStaticCheck(themeDir, { requireTokensContrast = true, requireHostContracts } = {}) {
  const errors = [];
  const metaPath = join(themeDir, 'metadata.json');
  if (!existsSync(metaPath)) {
    return { errors: [`metadata.json missing at ${metaPath}`], filesChecked: 0 };
  }

  let meta;
  try {
    meta = JSON.parse(readFileSync(metaPath, 'utf8'));
  } catch (e) {
    return { errors: [`metadata.json invalid JSON: ${e.message}`], filesChecked: 0 };
  }

  if (!meta || typeof meta !== 'object' || Array.isArray(meta)) {
    return { errors: ['metadata.json: root must be a JSON object'], filesChecked: 0 };
  }

  if (!Array.isArray(meta.files) || meta.files.length === 0) {
    return { errors: ['metadata.json: files array missing or empty'], filesChecked: 0 };
  }

  for (const f of meta.files) {
    if (typeof f !== 'string' || !f.trim()) {
      errors.push(`metadata.json: invalid file entry (${JSON.stringify(f)})`);
      continue;
    }
    if (f === '_frss.css') {
      errors.push('metadata.json: _frss.css must NOT be loaded in v3 single-engine');
    }
    const full = join(themeDir, f);
    if (!existsSync(full)) {
      errors.push(`metadata.json: listed file missing: theme/${f}`);
    }
  }

  const definedVars = new Set();
  const varRefs = [];
  const lightTokens = Object.create(null);
  const darkTokens = Object.create(null);
  const declaredZTokens = new Set();
  const zIndexUsages = [];
  let sawTokensFile = false;
  let sawMechanicsFile = false;
  let sawBaseLayoutFile = false;
  let hasScreenHtmlFullHeight = false;
  const screenHtmlOverrideHits = [];
  let hasUnlayeredHiddenDisplayNone = false;
  const hiddenOverrideHits = [];

  for (const f of meta.files) {
    if (typeof f !== 'string' || !f.trim()) continue;
    const full = join(themeDir, f);
    if (!existsSync(full)) continue;

    // Rule 11: JS syntax check + Rule 17: #stream shallow MutationObserver guard
    if (f.endsWith('.js')) {
      const src = readFileSync(full, 'utf8');
      try {
        new vm.Script(src, { filename: full });
      } catch (e) {
        errors.push(`theme/${f}: JS syntax error: ${e.message}`);
        continue;
      }
      for (const jsErr of checkStreamShallowObserver(src, f)) {
        errors.push(jsErr);
      }
      continue;
    }

    if (!f.endsWith('.css')) continue;
    if (f === '01-mechanics.css') sawMechanicsFile = true;
    if (f === '03-base-layout.css') sawBaseLayoutFile = true;
    const bytes = readFileSync(full);
    const src = bytes.toString('utf8');

    // FreshRSS substitutes .rtl.css before fetching any manifest stylesheet.
    // Check source imports locally even when no release ZIP is being built.
    if (meta.name === 'Aurora') {
      const rtl = f.slice(0, -4) + '.rtl.css';
      const entry = join(themeDir, rtl);
      const key = createHash('sha256').update(bytes).digest('hex').slice(0, 12);
      if (!lstatSync(entry, { throwIfNoEntry: false })?.isFile() ||
          readFileSync(entry, 'utf8') !== `@import "${f}?v=${key}";\n`) {
        errors.push(`Check theme/${rtl} and run python3 -B scripts/package_theme.py --sync-rtl`);
      }
    }
    let root;
    try {
      root = postcss.parse(src, { from: full });
    } catch (e) {
      errors.push(`CSS parse error in theme/${f}: ${e.message}`);
      continue;
    }

    if (f === '02-tokens.css') {
      sawTokensFile = true;
      root.walkRules((rule) => {
        if (getNonLayerNonMediaAtRule(rule)) return;
        if (getLayerName(rule) !== 'tokens') return;
        const sels = resolveNestedSelectors(rule).map((s) => s.trim());
        const ruleMedia = getMediaScope(rule);
        // Only collect DIRECT declaration children of the rule itself (never
        // recurse into nested @media/@supports blocks such as `@media print`).
        const directDecls = (rule.nodes || []).filter((n) => n.type === 'decl');
        if (ruleMedia === '' && sels.includes(':root')) {
          for (const decl of directDecls) {
            if (decl.prop.startsWith('--')) {
              lightTokens[decl.prop] = decl.value.trim();
              if (decl.prop.startsWith('--z-') && /^\d+$/.test(decl.value.trim())) {
                declaredZTokens.add(decl.prop);
              }
            }
          }
        } else if (/^(?:screen\s+and\s+)?\(\s*prefers-color-scheme\s*:\s*dark\s*\)$/i.test(ruleMedia) && sels.includes('html.darkMode_auto')) {
          for (const decl of directDecls) {
            if (decl.prop.startsWith('--')) darkTokens[decl.prop] = decl.value.trim();
          }
        }
      });
    }

    root.walkDecls((decl) => {
      if (f === '02-tokens.css' && (GUARDED_CONTRAST_TOKENS.has(decl.prop) || decl.prop.startsWith('--z-'))) {
        const line = decl.source?.start?.line || 0;
        const nonMediaAt = getNonLayerNonMediaAtRule(decl);
        if (nonMediaAt) {
          errors.push(
            `theme/${f}:${line}: disallowed @${nonMediaAt} conditional wrapper around guarded token "${decl.prop}" in 02-tokens.css`
          );
        } else if (decl.parent?.type !== 'rule') {
          errors.push(
            `theme/${f}:${line}: disallowed nested @${decl.parent?.name || 'at-rule'} wrapper around guarded token "${decl.prop}" in 02-tokens.css`
          );
        } else {
          const parentRule = decl.parent;
          const ruleLayer = getLayerName(parentRule);
          const sels = resolveNestedSelectors(parentRule).map((s) => s.trim());
          const ruleMedia = getMediaScope(parentRule);
          const isCanonicalLightRoot = ruleLayer === 'tokens' && ruleMedia === '' && sels.length === 1 && sels[0] === ':root';
          const isCanonicalDarkRoot =
            ruleLayer === 'tokens' &&
            !decl.prop.startsWith('--z-') &&
            /^(?:screen\s+and\s+)?\(\s*prefers-color-scheme\s*:\s*dark\s*\)$/i.test(ruleMedia) &&
            sels.length === 1 &&
            sels[0] === 'html.darkMode_auto';
          if (!isCanonicalLightRoot && !isCanonicalDarkRoot) {
            errors.push(
              `theme/${f}:${line}: guarded token "${decl.prop}" in 02-tokens.css must only be declared inside @layer tokens in top-level :root or @media (prefers-color-scheme: dark) html.darkMode_auto`
            );
          } else if (decl.prop.startsWith('--z-') && !/^\d+$/.test(decl.value.trim())) {
            errors.push(
              `theme/${f}:${line}: z-index token "${decl.prop}" in 02-tokens.css must be a non-negative integer, got "${decl.value.trim()}"`
            );
          }
        }
      }
      if (decl.prop.startsWith('--')) {
        definedVars.add(decl.prop);
        if (f !== '02-tokens.css' && decl.prop.startsWith('--z-')) {
          errors.push(
            `theme/${f}:${decl.source?.start?.line || 0}: disallowed custom property "${decl.prop}" outside 02-tokens.css (declare all --z-* tokens centrally in 02-tokens.css)`
          );
        }
      }
      const re = /var\(\s*(--[\w-]+)\s*(,)?/g;
      let m;
      while ((m = re.exec(decl.value)) !== null) {
        if (!m[2]) {
          varRefs.push({ file: f, line: decl.source?.start?.line || 0, name: m[1], prop: decl.prop });
        }
      }
    });

    root.walkAtRules('import', (at) => {
      if (/https?:\/\//i.test(at.params)) {
        errors.push(`theme/${f}:${at.source?.start?.line}: external @import disallowed (${at.params})`);
      }
    });

    const baseProps = new Map();
    const focusWithinHosts = [];
    const focusResets = [];

    root.walkRules((rule) => {
      const line = rule.source?.start?.line || 0;
      const layer = getLayerName(rule);
      if (/\bdarkMode_(?!auto\b)[\w-]+\b/.test(rule.selector)) {
        errors.push(`theme/${f}:${line}: dead non-darkMode_auto selector (${rule.selector}); FreshRSS 1.31.0 only emits html.darkMode_auto or no darkMode_* class`);
      }
      if (/\[src\$=["']starred\.svg["']\]/.test(rule.selector)) {
        errors.push(`theme/${f}:${line}: ambiguous [src$="starred.svg"] matches non-starred.svg; use [src$="/starred.svg"]`);
      }
      if (/tree-folder-items:not\(\.active\)/.test(rule.selector)) {
        rule.walkDecls('display', (d) => {
          if (d.value.trim() === 'none') {
            errors.push(`theme/${f}:${line}: .tree-folder-items:not(.active) must NOT use display:none (breaks main.js offsetHeight)`);
          }
        });
      }

      const sels = resolveNestedSelectors(rule);
      const decls = collectOwnedDecls(rule);
      const ruleMedia = getMediaScope(rule);
      const isPrintRule = isPrintOnlyMedia(ruleMedia);

      for (const s of sels) {
        if (!isPrintRule && hasRootScopeHasSelector(s)) {
          errors.push(
            `theme/${f}:${line}: disallowed root-scope :has() on "${s}" (triggers full-document style/layout invalidation; use descendant/sibling selectors or root state classes synced by aurora.js)`
          );
        }
        const isState = isStateSelector(s);
        const spec = calcSpecificity(s);
        const tkey = extractTargetKey(s);

        for (const d of decls) {
          const dProp = d.prop.toLowerCase();
          const dVal = d.value.trim().toLowerCase();
          const dLine = d.source?.start?.line || line;
          const declMedia = getMediaScope(d);
          const declIsPrint = isPrintOnlyMedia(declMedia);
          const declNonMediaAt = getNonLayerNonMediaAtRule(d);

          // Rule 15: Containing-block & PaintLayer guard on .flux, ul.flux_header, and .dropdown.no-mobile
          if (!declIsPrint) {
            const fluxContainerTarget = getContainingBlockGuardTarget(s);
            if (fluxContainerTarget && isDisallowedContainingBlockDecl(dProp, dVal)) {
              errors.push(
                `theme/${f}:${dLine}: Rule 15 disallowed "${d.prop}: ${d.value}" on ${fluxContainerTarget} ("${s}") — traps position:fixed descendants or creates per-row PaintLayers/IntersectionObservers (use container-type:inline-size only on leaf li.item.titleAuthorSummaryDate)`
              );
            }
          }

          // Rule 16: Host CSS load-bearing contracts & scrolling article image raster guard
          if (!declIsPrint && dProp === 'height') {
            for (const expanded of expandWhereAndIs(s)) {
              const normSel = expanded.trim().toLowerCase();
              const isBareHtmlRoot = normSel === 'html' || normSel === ':root';
              const parts = splitCompoundParts(normSel);
              const tail = parts.length === 1 ? stripNotAndHasParens(parts[0]) : '';
              const isAnyHtmlRoot =
                isBareHtmlRoot || (!/::[a-z-]+/i.test(tail) && /^(?:html|:root)(?=$|[.#[:])/.test(tail));
              if (isBareHtmlRoot && !declNonMediaAt && isScreenOnlyMedia(declMedia) && dVal === '100%') {
                hasScreenHtmlFullHeight = true;
              } else if (isAnyHtmlRoot && dVal !== '100%') {
                screenHtmlOverrideHits.push(`theme/${f}:${dLine} ("${s}" sets height: ${d.value})`);
              }
            }
          }
          if (layer === 'unlayered' && !declNonMediaAt && declMedia === '' && s.trim() === '[hidden]' && dProp === 'display' && dVal === 'none') {
            hasUnlayeredHiddenDisplayNone = true;
          }
          if (!declIsPrint && dProp === 'display' && dVal !== 'none') {
            for (const expanded of expandWhereAndIs(s)) {
              const parts = splitCompoundParts(expanded);
              if (parts.length === 0) continue;
              const tail = stripNotAndHasParens(parts[parts.length - 1]);
              if (!/::[a-z-]+/i.test(tail) && /\[hidden\]/i.test(tail)) {
                hiddenOverrideHits.push(`theme/${f}:${dLine} ("${s}" sets display: ${d.value})`);
              }
            }
          }
          if (!declIsPrint && !isForcedColorsActiveMedia(declMedia) && dProp === 'filter' && dVal !== 'none') {
            if (selectorTargetsArticleBodyImg(s)) {
              errors.push(
                `theme/${f}:${dLine}: Rule 16 disallowed "filter: ${d.value}" on scrolling article image ("${s}") — triggers high-cost GPU RasterTask spikes; use compositor opacity instead`
              );
            }
          }

          if (dProp === 'z-index') {
            zIndexUsages.push({ file: f, line: dLine, sel: s, value: d.value });
          }

          if (dProp === 'transition' || dProp === 'transition-property') {
            const tProps = getTransitionProperties(dProp, d.value);
            for (const propTok of tProps) {
              if (propTok === 'all') {
                errors.push(`theme/${f}:${dLine}: disallowed "${d.prop}: ${d.value}" (resolves to "all") on "${s}" (specify explicit properties)`);
              }
              if (propTok === 'width' && selectorTailTargetsDrawerOrSlider(s)) {
                errors.push(`theme/${f}:${dLine}: disallowed layout-thrashing width transition on "${s}" (use compositor transform instead)`);
              }
            }
          }

          if (dProp === 'box-shadow' && d.value.trim().toLowerCase() !== 'none') {
            const info = extractFocusWithinInfo(s);
            if (info) {
              focusWithinHosts.push({ ...info, media: declMedia, line: dLine, sel: s });
            }
          }
          if (dProp === 'box-shadow' && d.value.trim().toLowerCase() === 'none' && isControlFocusResetSelector(s)) {
            focusResets.push({ sel: s, media: declMedia });
          }

          if (!tkey) continue;
          const mapKey = `${layer}|${tkey}|${dProp}`;
          if (!isState) {
            const list = baseProps.get(mapKey) || [];
            list.push({ spec, line: dLine, sel: s, media: declMedia });
            baseProps.set(mapKey, list);
          } else {
            const list = baseProps.get(mapKey) || [];
            for (const prev of list) {
              if (!mediaCanOverlap(prev.media, declMedia)) continue;
              if (selectorsMutuallyExclusive(prev.sel, s)) continue;
              if (cmpSpec(spec, prev.spec) < 0) {
                errors.push(
                  `theme/${f}:${dLine}: specificity inversion on "${dProp}" — state rule "${s}" (${spec.join(',')}) < earlier base rule at L${prev.line} "${prev.sel}" (${prev.spec.join(',')}); wrap base conditions in :where()`
                );
              }
            }
          }
        }
      }
    });

    for (const fw of focusWithinHosts) {
      const matched = focusResets.some((resetEntry) => matchesFocusReset(fw, resetEntry));
      if (!matched) {
        errors.push(
          `theme/${f}:${fw.line}: :focus-within box-shadow on "${fw.sel}" lacks a scoped, media-compatible inner input/select/textarea :focus { box-shadow: none } guard (risks double focus ring)`
        );
      }
    }

    root.walkDecls((decl) => {
      if (!decl.important) return;
      const declMedia = getMediaScope(decl);
      const inAllowedAtRule = isPrintOnlyMedia(declMedia) || isReducedMotionReduceMedia(declMedia);
      const inAllowedMobileHook =
        f === '01-mechanics.css' &&
        decl.parent?.type === 'rule' &&
        resolveNestedSelectors(decl.parent).every((sel) =>
          expandWhereAndIs(sel).every((branch) => {
            const stripped = splitCompoundParts(branch).map((p) => stripNotAndHasParens(p)).join(' ');
            return /\.(only-mobile|no-mobile)(?=$|[^\w-])/.test(stripped);
          })
        );
      if (!inAllowedAtRule && !inAllowedMobileHook) {
        errors.push(`theme/${f}:${decl.source?.start?.line}: disallowed !important on ${decl.prop}: ${decl.value}`);
      }
    });
  }

  for (const ref of varRefs) {
    if (!definedVars.has(ref.name)) {
      errors.push(`theme/${ref.file}:${ref.line}: undefined CSS custom property var(${ref.name}) on "${ref.prop}" (silently invalidates entire declaration!)`);
    }
  }

  // Rule 13: Z-index token provenance check (evaluated after collecting 02-tokens.css --z-* declarations)
  for (const z of zIndexUsages) {
    const res = checkZIndexValue(z.value, declaredZTokens);
    if (!res.ok) {
      errors.push(`theme/${z.file}:${z.line}: disallowed z-index "${z.value}" on "${z.sel}" (${res.reason})`);
    }
  }

  // Rule 12: Programmatic WCAG AA contrast check (>= 4.5:1) for Light & Dark tokens
  if (sawTokensFile || requireTokensContrast) {
    if (!sawTokensFile) {
      errors.push('theme/02-tokens.css missing from metadata.json (required for WCAG AA token contrast gate)');
    } else {
      if (Object.keys(darkTokens).length === 0) {
        errors.push('theme/02-tokens.css: missing Dark mode token block (@media (prefers-color-scheme: dark) { html.darkMode_auto { ... } })');
      }
      const resolvedDark = { ...lightTokens, ...darkTokens };
      for (const [modeName, pal] of [['Light (:root)', lightTokens], ['Dark (html.darkMode_auto)', resolvedDark]]) {
        for (const [fgVar, bgVar, baseBgVar] of WCAG_AA_PAIRS) {
          const fgVal = pal[fgVar];
          const bgVal = pal[bgVar];
          const baseVal = baseBgVar ? pal[baseBgVar] : null;
          const r = contrastRatio(fgVal, bgVal, baseVal);
          if (!Number.isFinite(r)) {
            errors.push(`theme/02-tokens.css [${modeName}]: missing or unparseable token pair ${fgVar} (${fgVal}) on ${bgVar} (${bgVal})`);
          } else if (r < 4.5) {
            errors.push(
              `theme/02-tokens.css [${modeName}]: WCAG AA contrast failure ${r.toFixed(2)}:1 < 4.50:1 for ${fgVar} (${fgVal}) on ${bgVar} (${bgVal})`
            );
          }
        }
      }
    }
  }

  // Rule 16: Verify required load-bearing host CSS contracts on full theme runs
  const enforceHostContracts =
    requireHostContracts !== undefined
      ? requireHostContracts
      : requireTokensContrast && (sawMechanicsFile || sawBaseLayoutFile);
  if (enforceHostContracts) {
    if (!hasScreenHtmlFullHeight) {
      errors.push(
        'Rule 16 host contract violation: missing @media screen html { height: 100% } (required so FreshRSS main.js auto_load_more measures viewport height on screen without breaking @media print pagination)'
      );
    }
    for (const hit of screenHtmlOverrideHits) {
      errors.push(
        `Rule 16 host contract violation: non-print html height override at ${hit} (FreshRSS main.js auto_load_more requires screen html { height: 100% })`
      );
    }
    if (!hasUnlayeredHiddenDisplayNone) {
      errors.push(
        'Rule 16 host contract violation: missing unlayered [hidden] { display: none } (required so HTML [hidden] outranks layered component/layout display rules)'
      );
    }
    for (const hit of hiddenOverrideHits) {
      errors.push(
        `Rule 16 host contract violation: non-print [hidden] display override at ${hit} (HTML [hidden] must remain display: none)`
      );
    }
  }

  return { errors, filesChecked: meta.files.length };
}

function expandWhereAndIs(sel, maxVariants = 64) {
  let queue = [sel];
  for (let pass = 0; pass < 6; pass++) {
    let changed = false;
    const next = [];
    for (const cur of queue) {
      const m = cur.match(/:(?:where|is)\(/i);
      if (!m) {
        next.push(cur);
        continue;
      }
      const idx = m.index;
      const openLen = m[0].length;
      let depth = 1;
      let j = idx + openLen;
      while (j < cur.length && depth > 0) {
        if (cur[j] === '(') depth++;
        else if (cur[j] === ')') depth--;
        j++;
      }
      if (depth !== 0) {
        next.push(cur);
        continue;
      }
      const prefix = cur.slice(0, idx);
      const inner = cur.slice(idx + openLen, j - 1);
      const suffix = cur.slice(j);
      const branches = splitTopLevel(inner, ',');
      changed = true;
      for (const b of branches) {
        if (next.length >= maxVariants) break;
        next.push(`${prefix}${b.trim()}${suffix}`);
      }
      if (next.length >= maxVariants) break;
    }
    queue = next;
    if (!changed) break;
  }
  return queue;
}

function stripNotAndHasParens(sel) {
  let out = '';
  let i = 0;
  while (i < sel.length) {
    const low = sel.slice(i).toLowerCase();
    if (low.startsWith(':not(') || low.startsWith(':has(')) {
      let depth = 1;
      i += 5;
      while (i < sel.length && depth > 0) {
        if (sel[i] === '(') depth++;
        else if (sel[i] === ')') depth--;
        i++;
      }
      continue;
    }
    out += sel[i++];
  }
  return out;
}

function getContainingBlockGuardTarget(sel) {
  for (const expanded of expandWhereAndIs(sel)) {
    const parts = splitCompoundParts(expanded);
    if (parts.length === 0) continue;
    const cleaned = stripNotAndHasParens(parts[parts.length - 1]);
    // Pseudo-elements on the subject itself (e.g. .flux::after) do not trap .flux fixed children
    if (/::[a-z-]+/i.test(cleaned)) continue;
    if (/\.flux(?=$|[^\w-])/.test(cleaned)) return '.flux';
    if (/\[id[*^]?=\s*['"]?flux_/i.test(cleaned) || /#flux_[\w-]*/i.test(cleaned)) return '.flux ([id^="flux_"])';
    if (/\.flux_header(?=$|[^\w-])/.test(cleaned)) return 'ul.flux_header';
    if (/\.dropdown(?=$|[^\w-])/.test(cleaned) && /\.no-mobile(?=$|[^\w-])/.test(cleaned)) {
      return '.dropdown.no-mobile';
    }
  }
  return null;
}

function isDisallowedContainingBlockDecl(prop, val) {
  if (prop === 'content-visibility') return val !== 'visible';
  if (prop === 'contain') return val !== 'none';
  if (prop === 'transform' || prop === 'translate' || prop === 'scale' || prop === 'rotate' || prop === 'perspective') {
    return val !== 'none';
  }
  if (prop === 'filter' || prop === 'backdrop-filter') return val !== 'none';
  if (prop === 'will-change') return val !== 'auto';
  if (prop === 'container-type') return val !== 'normal';
  if (prop === 'container') return val !== 'none' && val !== 'normal';
  return false;
}

function selectorTargetsArticleBodyImg(sel) {
  for (const expanded of expandWhereAndIs(sel)) {
    if (/#aurora-lightbox\b/i.test(expanded)) continue;
    const parts = splitCompoundParts(expanded);
    if (parts.length < 2) continue;
    const tailCleaned = stripNotAndHasParens(parts[parts.length - 1]);
    if (/::[a-z-]+/i.test(tailCleaned)) continue;
    if (!/(?:^|[^\w-])img(?=$|[.#[:])/i.test(tailCleaned)) continue;
    if (/\.(?:icon|favicon)(?=$|[^\w-])/.test(tailCleaned)) continue;
    const ancestors = parts.slice(0, -1).map((p) => stripNotAndHasParens(p)).join(' ');
    if (/(?:\.flux_content|\.flux|\.content|#stream)(?=$|[^\w-])/.test(ancestors)) {
      return true;
    }
  }
  return false;
}

const REGEX_PREV_KEYWORDS = new Set([
  'return', 'case', 'throw', 'in', 'of', 'typeof', 'void', 'delete',
  'yield', 'await', 'else', 'do', 'new', 'instanceof',
]);
const REGEX_PREV_PUNCTS = new Set([
  '(', '[', '{', '${', ',', ';', ':', '?', '=', '!', '&', '|', '^', '~',
  '+', '-', '*', '%', '<', '>', '<=', '>=', '=>', '&&', '||', '??', '==', '!=', '===', '!==',
]);

function canPrecedeRegex(prevTok) {
  if (!prevTok) return true;
  if (prevTok.type === 'ident') return REGEX_PREV_KEYWORDS.has(prevTok.value);
  if (prevTok.type === 'punct') return REGEX_PREV_PUNCTS.has(prevTok.value);
  return false;
}

function tokenizeJs(src) {
  const tokens = [];
  let i = 0;
  let line = 1;
  const len = src.length;
  const templateBraceStack = [];

  while (i < len) {
    const ch = src[i];
    const next = src[i + 1];

    if (ch === '\n') {
      line++;
      i++;
      continue;
    }
    if (/\s/.test(ch)) {
      i++;
      continue;
    }

    // Line comment
    if (ch === '/' && next === '/') {
      i += 2;
      while (i < len && src[i] !== '\n') i++;
      continue;
    }
    // Block comment
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < len && !(src[i] === '*' && src[i + 1] === '/')) {
        if (src[i] === '\n') line++;
        i++;
      }
      i += 2;
      continue;
    }

    // Regex literal when preceded by an expression-start token
    if (ch === '/' && canPrecedeRegex(tokens[tokens.length - 1])) {
      const startLine = line;
      let val = '/';
      let inClass = false;
      i++;
      while (i < len) {
        const c = src[i];
        val += c;
        if (c === '\\' && i + 1 < len) {
          val += src[++i];
        } else if (c === '[') {
          inClass = true;
        } else if (c === ']') {
          inClass = false;
        } else if (c === '/' && !inClass) {
          i++;
          break;
        } else if (c === '\n') {
          line++;
        }
        i++;
      }
      while (i < len && /[a-z]/i.test(src[i])) val += src[i++];
      tokens.push({ type: 'regex', value: val, line: startLine });
      continue;
    }

    // Single or double quoted string
    if (ch === "'" || ch === '"') {
      const quote = ch;
      const startLine = line;
      let raw = '';
      i++;
      while (i < len && src[i] !== quote) {
        if (src[i] === '\\' && i + 1 < len) {
          if (src[i + 1] === '\n') line++;
          raw += src[i + 1];
          i += 2;
          continue;
        }
        if (src[i] === '\n') line++;
        raw += src[i++];
      }
      i++;
      tokens.push({ type: 'string', value: raw, line: startLine });
      continue;
    }

    // Template literal (simple no-interpolation emits type 'string'; interpolated emits chunks + expression tokens)
    if (ch === '`') {
      const startLine = line;
      let raw = '';
      let hasExpr = false;
      i++;
      while (i < len && src[i] !== '`') {
        if (src[i] === '\\' && i + 1 < len) {
          if (src[i + 1] === '\n') line++;
          raw += src[i + 1];
          i += 2;
          continue;
        }
        if (src[i] === '$' && src[i + 1] === '{') {
          hasExpr = true;
          tokens.push({ type: 'template', value: raw, line: startLine });
          tokens.push({ type: 'punct', value: '${', line });
          templateBraceStack.push(0);
          i += 2;
          break;
        }
        if (src[i] === '\n') line++;
        raw += src[i++];
      }
      if (!hasExpr) {
        i++;
        tokens.push({ type: 'string', value: raw, line: startLine });
      }
      continue;
    }

    // Resume template tail after closing '}' of `${...}` (distinct token type so block-scope stack never pops!)
    if (ch === '}' && templateBraceStack.length > 0 && templateBraceStack[templateBraceStack.length - 1] === 0) {
      templateBraceStack.pop();
      tokens.push({ type: 'template_end', value: '}', line });
      const startLine = line;
      let raw = '';
      let hasMoreExpr = false;
      i++;
      while (i < len && src[i] !== '`') {
        if (src[i] === '\\' && i + 1 < len) {
          if (src[i + 1] === '\n') line++;
          raw += src[i + 1];
          i += 2;
          continue;
        }
        if (src[i] === '$' && src[i + 1] === '{') {
          hasMoreExpr = true;
          tokens.push({ type: 'template', value: raw, line: startLine });
          tokens.push({ type: 'punct', value: '${', line });
          templateBraceStack.push(0);
          i += 2;
          break;
        }
        if (src[i] === '\n') line++;
        raw += src[i++];
      }
      if (!hasMoreExpr) {
        i++;
        tokens.push({ type: 'template', value: raw, line: startLine });
      }
      continue;
    }

    if (ch === '{' && templateBraceStack.length > 0) {
      templateBraceStack[templateBraceStack.length - 1]++;
    } else if (ch === '}' && templateBraceStack.length > 0) {
      templateBraceStack[templateBraceStack.length - 1]--;
    }

    // Identifier / keyword
    if (/[A-Za-z_$]/.test(ch)) {
      const startLine = line;
      let id = ch;
      i++;
      while (i < len && /[\w$]/.test(src[i])) id += src[i++];
      tokens.push({ type: 'ident', value: id, line: startLine });
      continue;
    }

    // Number
    if (/[0-9]/.test(ch)) {
      const startLine = line;
      let num = ch;
      i++;
      while (i < len && /[\w.]/.test(src[i])) num += src[i++];
      tokens.push({ type: 'number', value: num, line: startLine });
      continue;
    }

    // Multi-char punctuators
    const tri = src.slice(i, i + 3);
    if (tri === '...' || tri === '===' || tri === '!==') {
      tokens.push({ type: 'punct', value: tri, line });
      i += 3;
      continue;
    }
    const duo = src.slice(i, i + 2);
    if (duo === '=>' || duo === '&&' || duo === '||' || duo === '??' || duo === '==' || duo === '!=' || duo === '<=' || duo === '>=') {
      tokens.push({ type: 'punct', value: duo, line });
      i += 2;
      continue;
    }

    tokens.push({ type: 'punct', value: ch, line });
    i++;
  }
  return tokens;
}

function cssSelectorSubjectTargetsStreamOrGlobal(selText) {
  for (const branch of splitTopLevel(selText, ',')) {
    for (const expanded of expandWhereAndIs(branch.trim())) {
      const parts = splitCompoundParts(expanded);
      if (!parts.length) continue;
      const tail = stripNotAndHasParens(parts[parts.length - 1]);
      if (/#(?:stream|global)(?=$|[.#[:])/.test(tail)) return true;
      if (/^(?:html|body)(?=$|[.#[:])/i.test(tail.replace(/^\*+/, ''))) return true;
    }
  }
  return false;
}

function matchParenEnd(tokens, openIdx) {
  const openVal = tokens[openIdx].value;
  const closeVal = openVal === '(' ? ')' : openVal === '{' ? '}' : ']';
  let depth = 1;
  let j = openIdx + 1;
  while (j < tokens.length && depth > 0) {
    if (tokens[j].type === 'punct') {
      if (tokens[j].value === openVal) depth++;
      else if (tokens[j].value === closeVal) depth--;
    }
    j++;
  }
  return depth === 0 ? j - 1 : -1;
}

function stripOuterParenTokens(toks) {
  let start = 0;
  let end = toks.length;
  while (
    end - start >= 2 &&
    toks[start].type === 'punct' &&
    toks[start].value === '(' &&
    matchParenEnd(toks, start) === end - 1
  ) {
    start++;
    end--;
  }
  return toks.slice(start, end);
}

function isInlineStreamOrAncestorTokens(rawToks, streamScopes = []) {
  let toks = stripOuterParenTokens(rawToks);
  // Peel trailing `.parentElement` / `.parentNode` chains (e.g. `stream.parentElement`)
  let peeledParent = false;
  while (
    toks.length >= 3 &&
    toks[toks.length - 2].type === 'punct' &&
    toks[toks.length - 2].value === '.' &&
    toks[toks.length - 1].type === 'ident' &&
    (toks[toks.length - 1].value === 'parentElement' || toks[toks.length - 1].value === 'parentNode')
  ) {
    toks = stripOuterParenTokens(toks.slice(0, -2));
    peeledParent = true;
  }

  // Direct identifier: `document` or known scoped `#stream`/ancestor variable
  if (toks.length === 1 && toks[0].type === 'ident') {
    if (toks[0].value === 'document') return true;
    if (lookupScopedVar(streamScopes, toks[0].value)) return true;
    return false;
  }

  // `document.body` / `document.documentElement`
  if (
    toks.length === 3 &&
    toks[0].type === 'ident' &&
    toks[0].value === 'document' &&
    toks[1].type === 'punct' &&
    toks[1].value === '.' &&
    toks[2].type === 'ident' &&
    (toks[2].value === 'body' || toks[2].value === 'documentElement')
  ) {
    return true;
  }

  // `document.getElementById('stream'|'global')` or `document.querySelector('...#stream|#global|body|html')`
  if (
    toks.length === 6 &&
    toks[0].type === 'ident' &&
    toks[0].value === 'document' &&
    toks[1].type === 'punct' &&
    toks[1].value === '.' &&
    toks[2].type === 'ident' &&
    toks[3].type === 'punct' &&
    toks[3].value === '(' &&
    toks[4].type === 'string' &&
    toks[5].type === 'punct' &&
    toks[5].value === ')'
  ) {
    if (toks[2].value === 'getElementById') return toks[4].value === 'stream' || toks[4].value === 'global';
    if (toks[2].value === 'querySelector') return cssSelectorSubjectTargetsStreamOrGlobal(toks[4].value);
  }

  // Note: peeling `.parentElement` off an unrelated element (e.g. `panel.parentElement`) could reach `#overlay`, not `#stream`,
  // so only return true when the base itself resolved to `#stream`/ancestor above.
  void peeledParent;
  return false;
}

function lookupScopedVar(scopes, name) {
  for (let s = scopes.length - 1; s >= 0; s--) {
    if (scopes[s].has(name)) return scopes[s].get(name);
  }
  return false;
}

function objectTokensHaveSubtreeTrue(rawToks, optScopes) {
  const toks = stripOuterParenTokens(rawToks);
  if (toks.length === 1 && toks[0].type === 'ident') {
    return lookupScopedVar(optScopes, toks[0].value);
  }
  if (toks.length < 2 || toks[0].type !== 'punct' || toks[0].value !== '{') return false;
  const closeIdx = matchParenEnd(toks, 0);
  if (closeIdx !== toks.length - 1) return false;

  // Walk top-level properties inside `{ ... }` (respecting last-write-wins for subtree & spread)
  let subtreeTrue = false;
  let i = 1;
  while (i < closeIdx) {
    if (toks[i].type === 'punct' && toks[i].value === '...') {
      const spreadTok = toks[i + 1];
      if (spreadTok && spreadTok.type === 'ident' && lookupScopedVar(optScopes, spreadTok.value)) {
        subtreeTrue = true;
      }
      // Advance to next top-level comma
      i += 2;
      while (i < closeIdx && !(toks[i].type === 'punct' && toks[i].value === ',')) {
        if (toks[i].type === 'punct' && (toks[i].value === '(' || toks[i].value === '{' || toks[i].value === '[')) {
          const end = matchParenEnd(toks, i);
          if (end === -1) break;
          i = end + 1;
        } else {
          i++;
        }
      }
      i++;
      continue;
    }

    const keyTok = toks[i];
    const isSubtreeKey = (keyTok.type === 'ident' || keyTok.type === 'string') && keyTok.value === 'subtree';
    if (isSubtreeKey && toks[i + 1]?.type === 'punct' && toks[i + 1].value === ':') {
      const valTok = toks[i + 2];
      if (valTok?.type === 'ident' && valTok.value === 'true') subtreeTrue = true;
      else if (valTok?.type === 'ident' && valTok.value === 'false') subtreeTrue = false;
    }

    // Advance past this property value to next top-level comma
    i++;
    while (i < closeIdx && !(toks[i].type === 'punct' && toks[i].value === ',')) {
      if (toks[i].type === 'punct' && (toks[i].value === '(' || toks[i].value === '{' || toks[i].value === '[')) {
        const end = matchParenEnd(toks, i);
        if (end === -1) break;
        i = end + 1;
      } else {
        i++;
      }
    }
    i++;
  }
  return subtreeTrue;
}

function splitTokenArgs(toks) {
  const args = [];
  let cur = [];
  let i = 0;
  while (i < toks.length) {
    const t = toks[i];
    if (t.type === 'punct' && (t.value === '(' || t.value === '{' || t.value === '[')) {
      const end = matchParenEnd(toks, i);
      if (end === -1) {
        cur.push(...toks.slice(i));
        break;
      }
      cur.push(...toks.slice(i, end + 1));
      i = end + 1;
      continue;
    }
    if (t.type === 'punct' && t.value === ',') {
      args.push(cur);
      cur = [];
      i++;
      continue;
    }
    cur.push(t);
    i++;
  }
  if (cur.length) args.push(cur);
  return args;
}

function readRhsTokens(tokens, startIdx) {
  // Read an initializer or assignment RHS expression until `;`, `,`, `}`, `)`, `]`, or ASI boundary
  let i = startIdx;
  const out = [];
  while (i < tokens.length) {
    const t = tokens[i];
    if (t.type === 'punct' && (t.value === ';' || t.value === ',' || t.value === '}' || t.value === ')' || t.value === ']')) break;
    if (out.length > 0 && t.line > out[out.length - 1].line) {
      const prev = out[out.length - 1];
      const continues =
        (prev.type === 'punct' && (prev.value === '.' || prev.value === '=' || prev.value === '=>' || prev.value === '&&' || prev.value === '||' || prev.value === '??' || prev.value === '?' || prev.value === ':')) ||
        (t.type === 'punct' && t.value === '.');
      if (!continues) break;
    }
    if (t.type === 'punct' && (t.value === '(' || t.value === '{' || t.value === '[')) {
      const end = matchParenEnd(tokens, i);
      if (end === -1) break;
      out.push(...tokens.slice(i, end + 1));
      i = end + 1;
      continue;
    }
    out.push(t);
    i++;
  }
  return { rhs: out, nextIdx: i };
}

function checkStreamShallowObserver(src, fileName) {
  const errors = [];
  const tokens = tokenizeJs(src);
  const streamScopes = [new Map()];
  const optScopes = [new Map()];

  function setScoped(scopes, name, val, isDecl) {
    if (isDecl) {
      scopes[scopes.length - 1].set(name, val);
      return;
    }
    for (let s = scopes.length - 1; s >= 0; s--) {
      if (scopes[s].has(name)) {
        scopes[s].set(name, val);
        return;
      }
    }
    scopes[scopes.length - 1].set(name, val);
  }

  function scanTokens(toks) {
    for (let i = 0; i < toks.length; i++) {
      const t = toks[i];

      // Block scope push/pop
      if (t.type === 'punct' && t.value === '{') {
        streamScopes.push(new Map());
        optScopes.push(new Map());
        continue;
      }
      if (t.type === 'punct' && t.value === '}') {
        if (streamScopes.length > 1) streamScopes.pop();
        if (optScopes.length > 1) optScopes.pop();
        continue;
      }

      // Variable declaration list: const/let/var a = ..., b = ...
      if (t.type === 'ident' && (t.value === 'const' || t.value === 'let' || t.value === 'var')) {
        let j = i + 1;
        while (j < toks.length) {
          if (toks[j].type !== 'ident') break;
          const varName = toks[j].value;
          j++;
          if (toks[j]?.type === 'punct' && toks[j].value === '=') {
            const { rhs, nextIdx } = readRhsTokens(toks, j + 1);
            const rhsStripped = stripOuterParenTokens(rhs);
            const isStream = isInlineStreamOrAncestorTokens(rhsStripped, streamScopes);
            const isSubtreeOpt = objectTokensHaveSubtreeTrue(rhsStripped, optScopes);
            setScoped(streamScopes, varName, isStream, true);
            setScoped(optScopes, varName, isSubtreeOpt, true);
            // Recursively scan RHS so arrow functions, function expressions, object methods & IIFEs are checked
            if (rhs.length > 1) scanTokens(rhs);
            j = nextIdx;
          } else {
            setScoped(streamScopes, varName, false, true);
            setScoped(optScopes, varName, false, true);
          }
          if (toks[j]?.type === 'punct' && toks[j].value === ',') {
            j++;
            continue;
          }
          break;
        }
        i = j - 1;
        continue;
      }

      // Reassignment: foo = <expr>
      if (
        t.type === 'ident' &&
        toks[i + 1]?.type === 'punct' &&
        toks[i + 1].value === '=' &&
        !(toks[i - 1]?.type === 'punct' && toks[i - 1].value === '.')
      ) {
        const { rhs, nextIdx } = readRhsTokens(toks, i + 2);
        const rhsStripped = stripOuterParenTokens(rhs);
        const isStream = isInlineStreamOrAncestorTokens(rhsStripped, streamScopes);
        const isSubtreeOpt = objectTokensHaveSubtreeTrue(rhsStripped, optScopes);
        setScoped(streamScopes, t.value, isStream, false);
        setScoped(optScopes, t.value, isSubtreeOpt, false);
        if (rhs.length > 1) scanTokens(rhs);
        i = nextIdx - 1;
        continue;
      }

      // Call check: .observe(target, options)
      if (
        t.type === 'punct' &&
        t.value === '.' &&
        toks[i + 1]?.type === 'ident' &&
        toks[i + 1].value === 'observe' &&
        toks[i + 2]?.type === 'punct' &&
        toks[i + 2].value === '('
      ) {
        const closeIdx = matchParenEnd(toks, i + 2);
        if (closeIdx === -1) continue;
        const argToks = toks.slice(i + 3, closeIdx);
        const args = splitTokenArgs(argToks);
        if (args.length >= 2) {
          const targetToks = stripOuterParenTokens(args[0]);
          const optsToks = stripOuterParenTokens(args[1]);
          const targetsStream = isInlineStreamOrAncestorTokens(targetToks, streamScopes);
          const hasSubtreeTrue = objectTokensHaveSubtreeTrue(optsToks, optScopes);
          if (targetsStream && hasSubtreeTrue) {
            const targetLabel = targetToks.map((tk) => tk.value).join('');
            errors.push(
              `theme/${fileName}:${toks[i + 1].line}: Rule 17 disallowed MutationObserver subtree:true on #stream or ancestor ("${targetLabel}") — streaming writes inside article.flux_content wake list observers; observe #stream with { childList: true, subtree: false }`
            );
          }
        }
        i = closeIdx;
      }
    }
  }

  scanTokens(tokens);
  return errors;
}

function hasRootScopeHasSelector(sel) {
  for (const expanded of expandWhereAndIs(sel)) {
    const parts = splitCompoundParts(expanded);
    if (
      parts.some((part) => {
        if (!/:has\(/i.test(part)) return false;
        const base = stripNotAndHasParens(part).replace(/^\*+/, '');
        return /^(?:html|body)(?=$|[.#[:])/i.test(base) || /(?<!:):root(?=$|[.#[:])/i.test(base);
      })
    ) {
      return true;
    }
  }
  return false;
}

function main() {
  const rootDir = join(dirname(fileURLToPath(import.meta.url)), '..');
  const themeDir = join(rootDir, 'theme');
  const { errors, filesChecked } = runStaticCheck(themeDir, {
    requireTokensContrast: true,
    requireHostContracts: true,
  });
  if (errors.length > 0) {
    console.error('[v3-static-check] FAILED:');
    for (const e of errors) console.error('  -', e);
    process.exit(1);
  }
  console.log(`[v3-static-check] OK (${STATIC_RULE_COUNT} rules, ${filesChecked} manifest files verified, 0 errors)`);
}

function isDirectCliInvocation() {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(fileURLToPath(import.meta.url)) === realpathSync(resolve(process.argv[1]));
  } catch (_) {
    return false;
  }
}

if (isDirectCliInvocation()) {
  main();
}

/* Matching helpers for the specs that assert on deluminate.css.
 *
 * The repo installs jsdom 9, whose selector engine (nwmatcher) implements
 * CSS3 only: it rejects `:is()` and it rejects a compound selector inside
 * `:not()` such as `:not([hc*="dynamic"][looks-dark])`. deluminate.css uses
 * both, so jsdom cannot match those selectors as written and its
 * getComputedStyle silently skips every rule it cannot parse. These helpers
 * rewrite a selector into the CSS3 subset without changing which elements it
 * matches, so the specs can ask the real question: does this rule apply to
 * this element?
 *
 *   - `P :is(a, b)` becomes `P a` and `P b`. An `:is()` list is a choice of
 *     compound selectors, so substituting each alternative at the same
 *     position is exact for matching; only specificity differs, and a spec
 *     that asks "does this rule match" does not depend on specificity.
 *   - `:not(a[x])` has no CSS3 form. The compound inside it is evaluated
 *     against the element the `:not()` hangs off: in deluminate.css that is
 *     either the root (the leading `html[...]` compound) or the element under
 *     test (the last compound). A compound `:not()` on an ancestor compound is
 *     only resolvable once the rule matches at all, so it is checked after the
 *     match and throws there rather than guessing which ancestor it belongs to.
 *     Any construct this helper cannot rewrite throws, so a new rule shape
 *     fails the spec instead of being skipped.
 *   - `:fullscreen` is not implemented by jsdom at all. It is treated as
 *     non-matching, which is right for a document with no fullscreen element
 *     (jsdom never has one).
 *   - `:-webkit-any` is deliberately not rewritten: if it is still in the
 *     file, the spec that matches those rules must fail.
 *
 * `computedFilter` matches rules one at a time and cannot rank the matches the
 * way a browser does: deluminate.css has overrides whose winner is decided by
 * specificity, not source order (`html[hc*="dynamic"][looks-dark]` is (0,3,1)
 * and beats `html[hc*="low-contrast"]`, (0,2,1), whichever comes later). So it
 * returns a value only when every matched rule declares the same `filter`, and
 * throws when several declare different ones. It answers "is this rule the
 * one that applies", never "what would the browser compute".
 */

export const REINVERT_FILTER = 'hue-rotate(180deg) invert(100%)';

function splitTopLevel(text, separator = ',') {
  const parts = [];
  let current = '';
  let depth = 0;
  let quote = null;
  for (const char of text) {
    if (quote) {
      current += char;
      if (char === quote) quote = null;
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
      current += char;
      continue;
    }
    if (char === '(' || char === '[') depth++;
    else if (char === ')' || char === ']') depth--;
    if (char === separator && depth === 0) {
      parts.push(current.trim());
      current = '';
      continue;
    }
    current += char;
  }
  parts.push(current.trim());
  return parts.filter(Boolean);
}

/* Index of the '(' that `openIndex` points at, given its matching ')' index. */
function findClose(text, openIndex) {
  let depth = 0;
  let quote = null;
  for (let index = openIndex; index < text.length; index++) {
    const char = text[index];
    if (quote) {
      if (char === quote) quote = null;
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
      continue;
    }
    if (char === '(') depth++;
    else if (char === ')') {
      depth--;
      if (depth === 0) return index;
    }
  }
  throw new Error('unbalanced parentheses in ' + text);
}

function splitCompounds(selector) {
  const compounds = [];
  let current = '';
  let combinator = '';
  let depth = 0;
  let quote = null;
  for (const char of selector.trim()) {
    if (quote) {
      current += char;
      if (char === quote) quote = null;
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
      current += char;
      continue;
    }
    if (char === '(' || char === '[') depth++;
    else if (char === ')' || char === ']') depth--;
    if (depth === 0 && (char === ' ' || char === '>' || char === '+' || char === '~')) {
      if (current) {
        compounds.push({combinator, text: current});
        current = '';
        combinator = ' ';
      }
      if (char !== ' ') combinator = char;
      continue;
    }
    current += char;
  }
  if (current) compounds.push({combinator, text: current});
  return compounds;
}

function splitSimpleSelectors(compound) {
  const pattern = /(\[[^\]]*\]|::?[-\w]+(?:\((?:[^()]|\([^()]*\))*\))?|\*|[-\w]+|[.#][-\w]+)/g;
  const parts = compound.match(pattern);
  if (!parts || parts.join('') !== compound) {
    throw new Error('cannot split compound selector ' + compound);
  }
  return parts;
}

function expandIs(selector) {
  const index = selector.toLowerCase().indexOf(':is(');
  if (index === -1) return [selector];
  const close = findClose(selector, index + 3);
  const head = selector.slice(0, index);
  const tail = selector.slice(close + 1);
  return splitTopLevel(selector.slice(index + 4, close))
    .flatMap(alternative => expandIs(head + alternative + tail));
}

function extractCompoundNots(compound, elementForCheck) {
  const checks = [];
  let out = '';
  let cursor = 0;
  while (true) {
    const at = compound.toLowerCase().indexOf(':not(', cursor);
    if (at === -1) {
      out += compound.slice(cursor);
      break;
    }
    out += compound.slice(cursor, at);
    const close = findClose(compound, at + 4);
    const inner = compound.slice(at + 5, close);
    if (splitSimpleSelectors(inner).length > 1) {
      checks.push({element: elementForCheck(), selector: inner});
    } else {
      out += compound.slice(at, close + 1);
    }
    cursor = close + 1;
  }
  return {text: out, checks};
}

function branchMatches(element, branch) {
  const compounds = splitCompounds(branch);
  const checks = [];
  const cleaned = compounds.map((compound, index) => {
    const isRoot = index === 0;
    const isSubject = index === compounds.length - 1;
    const elementForCheck = () => {
      if (isRoot) {
        if (!/^html\b/i.test(compound.text)) {
          throw new Error('compound :not() on a leading selector that is not html: ' + branch);
        }
        return element.ownerDocument.documentElement;
      }
      if (isSubject) return element;
      // A compound :not() on an ancestor cannot be pinned to one element
      // without re-implementing the descendant walk. Defer it: if the cleaned
      // selector does not match, the rule does not apply and the ancestor
      // never matters; if it does match, branchMatches throws rather than
      // guessing which ancestor the :not() belongs to.
      return null;
    };
    const result = extractCompoundNots(compound.text, elementForCheck);
    checks.push(...result.checks);
    return {combinator: compound.combinator, text: result.text};
  });

  let cleanedSelector = cleaned[0].text;
  for (let index = 1; index < cleaned.length; index++) {
    const combinator = cleaned[index].combinator;
    cleanedSelector += ' ' + (combinator === ' ' ? '' : combinator + ' ') + cleaned[index].text;
  }

  if (!element.matches(cleanedSelector)) return false;
  return checks.every(check => {
    if (check.element === null) {
      throw new Error('compound :not() on an ancestor compound matched: ' + branch);
    }
    return !check.element.matches(check.selector);
  });
}

export function ruleMatches(element, selectorText) {
  const branches = splitTopLevel(selectorText).flatMap(expandIs);
  return branches.some(branch => {
    try {
      return branchMatches(element, branch);
    } catch (error) {
      if (branch.includes(':fullscreen')) {
        const fullscreenElement = element.ownerDocument.fullscreenElement;
        if (fullscreenElement === null || typeof fullscreenElement === 'undefined') return false;
      }
      throw new Error('css spec helper cannot evaluate "' + branch + '": ' + error.message);
    }
  });
}

export function parseRules(css) {
  const withoutComments = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const rules = [];
  const pattern = /([^{}]+)\{([^{}]*)\}/g;
  let match;
  while ((match = pattern.exec(withoutComments))) {
    const declarations = match[2]
      .split(';')
      .map(declaration => declaration.trim())
      .filter(Boolean)
      .map(declaration => {
        const colon = declaration.indexOf(':');
        const property = declaration.slice(0, colon).trim();
        let value = declaration.slice(colon + 1).trim();
        const important = /!\s*important$/i.test(value);
        if (important) value = value.replace(/!\s*important$/i, '').trim();
        return {property, value, important};
      });
    rules.push({selector: match[1].trim(), declarations});
  }
  return rules;
}

/* The `filter` a rule declares, or undefined. */
export function filterOf(rule) {
  const declaration = rule.declarations.find(entry => entry.property === 'filter');
  return declaration && declaration.value;
}

/* The filter every matched rule agrees on, or '' when nothing applies.
 * Throws when matched rules declare different filters, because choosing one
 * would mean ranking them by specificity and source order together. */
export function computedFilter(element, rules) {
  const matched = [];
  for (const rule of rules) {
    const declaration = rule.declarations.find(entry => entry.property === 'filter');
    if (!declaration) continue;
    if (!ruleMatches(element, rule.selector)) continue;
    matched.push(declaration);
  }
  const values = new Set(matched.map(declaration => declaration.value));
  if (values.size > 1) {
    throw new Error(
      'deluminate.css spec helper cannot order matched rules by specificity; ' +
      'this element matches ' +
      [...values].map(value => JSON.stringify(value)).join(' and '),
    );
  }
  return values.size === 1 ? [...values][0] : '';
}

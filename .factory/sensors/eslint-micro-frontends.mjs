// Layer-4 lint sensors for state between micro-frontends, as an ESLint flat config.
//
// Limit, said plainly: an `eslint-disable` comment switches these rules off for a line;
// inline configuration stays on for application code (it is off only in the domain).
// The reviewer's checklist covers disable comments.
//
//   1. Storage ownership: no direct localStorage / sessionStorage outside the owned
//      wrappers the project declares (a value left in storage and read by another
//      flow is the classic stale-data bug).
//   2. The root shell never subscribes to domain events: it handles platform
//      requests only (e.g. 'shell:toast'). Mezzalira, mfe-skills rule 4.
//
// Declared in factory.federation.json:
//   sourcePaths            globs of all application and library code
//   storageWrappers        files allowed to touch storage (owned, flow-scoped keys)
//   shellPaths             globs of the root shell's code
//   subscribeFunctions     names of functions or methods that subscribe to a named event (default: on, listen, addEventListener)
//   platformEventPrefixes  event-name prefixes the shell may handle (default: ["shell:"])
//
// Usage in eslint.config.mjs:
//   import { microFrontendRules } from './.factory/sensors/eslint-micro-frontends.mjs';
//   export default [...microFrontendRules({ parser: tseslint.parser, root: import.meta.dirname })];
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const STORAGE = ['localStorage', 'sessionStorage'];
// Event-bus subscription names. Not 'subscribe': RxJS uses it for streams, not for named events.
const DEFAULT_SUBSCRIBE = ['on', 'listen', 'addEventListener'];

/** Reports a subscription whose event name is a string with a namespace that is not a platform prefix. */
export const shellNoDomainEventsRule = {
  meta: {
    type: 'problem',
    docs: { description: 'The root shell subscribes to platform events only, never to domain events.' },
    schema: [
      {
        type: 'object',
        properties: { subscribe: { type: 'array', items: { type: 'string' } }, platformPrefixes: { type: 'array', items: { type: 'string' } } },
        additionalProperties: false,
      },
    ],
    messages: {
      domainEvent: "The shell subscribes to '{{name}}', a domain event. The shell handles platform requests only ({{prefixes}}); domain events are for micro-frontends in the same view.",
      unresolved: 'The shell subscribes to an event whose name the sensor cannot resolve. Use a string literal, a const, or a property of a const object of event names.',
    },
  },
  create(context) {
    const subscribe = context.options[0]?.subscribe ?? DEFAULT_SUBSCRIBE;
    const prefixes = context.options[0]?.platformPrefixes ?? ['shell:'];
    const EVENT_NAME = /^[a-z][a-z0-9-]*:[A-Za-z][\w:.-]*$/; // 'area:somethingHappened', not 'https://…'
    const calleeName = (callee) =>
      callee.type === 'Identifier' ? callee.name : callee.type === 'MemberExpression' && callee.property.type === 'Identifier' ? callee.property.name : null;
    const literal = (node) =>
      node?.type === 'Literal' && typeof node.value === 'string' ? node.value : node?.type === 'TemplateLiteral' && node.expressions.length === 0 ? node.quasis[0].value.cooked : null;
    const findConst = (scope, name) => {
      for (let s = scope; s; s = s.upper) {
        const v = s.set.get(name);
        if (v) {
          const def = v.defs[0];
          return def?.type === 'Variable' && def.parent?.kind === 'const' ? def.node.init : undefined;
        }
      }
      return undefined;
    };
    const unwrap = (n) => (n && (n.type === 'TSAsExpression' || n.type === 'TSSatisfiesExpression') ? unwrap(n.expression) : n);
    // Resolves a literal, a const holding a literal, or a property of a const object literal (EVENTS.added).
    const resolve = (node, scope) => {
      const direct = literal(node);
      if (direct !== null) return direct;
      if (node?.type === 'Identifier') return literal(unwrap(findConst(scope, node.name)));
      if (node?.type === 'MemberExpression' && !node.computed && node.object.type === 'Identifier' && node.property.type === 'Identifier') {
        const obj = unwrap(findConst(scope, node.object.name));
        const prop = obj?.type === 'ObjectExpression' && obj.properties.find((p) => p.type === 'Property' && !p.computed && (p.key.name ?? p.key.value) === node.property.name);
        return prop ? literal(unwrap(prop.value)) : null;
      }
      return null;
    };
    return {
      CallExpression(node) {
        const fn = calleeName(node.callee);
        if (!subscribe.includes(fn) || node.arguments.length === 0) return;
        const first = node.arguments[0];
        if (['ArrowFunctionExpression', 'FunctionExpression', 'ObjectExpression', 'ArrayExpression'].includes(first.type)) return; // not an event name
        const name = resolve(node.arguments[0], context.sourceCode.getScope(node));
        if (name === null || name === undefined) {
          // DOM listeners with computed names are common and unrelated; only the event-bus calls must be checkable.
          if (fn !== 'addEventListener') context.report({ node, messageId: 'unresolved' });
          return;
        }
        if (EVENT_NAME.test(name) && !prefixes.some((p) => name.startsWith(p))) {
          context.report({ node, messageId: 'domainEvent', data: { name, prefixes: prefixes.join(', ') } });
        }
      },
    };
  },
};

export function readFederationDeclaration(root = process.cwd()) {
  const file = join(root, 'factory.federation.json');
  let doc;
  try {
    doc = JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    throw new Error(`Micro-frontend sensors: cannot read ${file}. Declare sourcePaths, storageWrappers and shellPaths there.`);
  }
  for (const key of ['sourcePaths', 'shellPaths']) {
    if (!Array.isArray(doc[key]) || doc[key].length === 0) throw new Error(`Micro-frontend sensors: factory.federation.json must declare "${key}".`);
  }
  return {
    sourcePaths: doc.sourcePaths,
    storageWrappers: Array.isArray(doc.storageWrappers) ? doc.storageWrappers : [],
    shellPaths: doc.shellPaths,
    subscribeFunctions: Array.isArray(doc.subscribeFunctions) ? doc.subscribeFunctions : DEFAULT_SUBSCRIBE,
    platformEventPrefixes: Array.isArray(doc.platformEventPrefixes) ? doc.platformEventPrefixes : ['shell:'],
  };
}

export function microFrontendRules({ parser, root = process.cwd(), declaration = readFederationDeclaration(root) } = {}) {
  if (!parser) throw new Error('Micro-frontend sensors: pass a TypeScript parser, e.g. microFrontendRules({ parser: tseslint.parser }).');
  const message = (name) => `Direct ${name} access. Use the owned storage wrapper (keys scoped to owner, flow and flow id), or better the URL and the backend.`;
  return [
    {
      name: 'factory/storage-ownership',
      files: declaration.sourcePaths,
      ignores: declaration.storageWrappers,
      languageOptions: { parser, sourceType: 'module' },
      rules: {
        'no-restricted-globals': ['error', ...STORAGE.map((name) => ({ name, message: message(name) }))],
        // Any '.localStorage' / '.sessionStorage' (window, globalThis, inject(DOCUMENT).defaultView, an alias…)
        // and destructuring them out of an object.
        'no-restricted-syntax': [
          'error',
          { selector: 'MemberExpression[property.name=/^(localStorage|sessionStorage)$/]', message: message('storage') },
          { selector: "MemberExpression[computed=true][property.value=/^(localStorage|sessionStorage)$/]", message: message('storage') },
          { selector: "MemberExpression[computed=true][property.type='TemplateLiteral'][property.quasis.0.value.cooked=/^(localStorage|sessionStorage)$/]", message: message('storage') },
          { selector: 'ObjectPattern > Property[key.name=/^(localStorage|sessionStorage)$/]', message: message('storage') },
        ],
      },
    },
    {
      name: 'factory/shell-no-domain-events',
      files: declaration.shellPaths,
      languageOptions: { parser, sourceType: 'module' },
      plugins: { factoryMfe: { rules: { 'shell-no-domain-events': shellNoDomainEventsRule } } },
      rules: {
        'factoryMfe/shell-no-domain-events': ['error', { subscribe: declaration.subscribeFunctions, platformPrefixes: declaration.platformEventPrefixes }],
      },
    },
  ];
}

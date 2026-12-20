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
//   3. Code that runs under a host never provides an HttpClient-using service in
//      'root' (that is the shell's injector, without the micro-frontend's interceptors).
//   4. Federation entry files (main.ts) import only the federation runtime before
//      initFederation(); everything shared comes through import('./bootstrap').
//
// Declared in factory.federation.json:
//   sourcePaths            globs of all application and library code
//   storageWrappers        files allowed to touch storage (owned, flow-scoped keys)
//   shellPaths             globs of the root shell's code
//   subscribeFunctions     names of functions or methods that subscribe to a named event (default: on, listen, addEventListener)
//   platformEventPrefixes  event-name prefixes the shell may handle (default: ["shell:"])
//   remotePaths            globs of code that runs under a host (default: sourcePaths minus shellPaths)
//   bootstrapEntries       globs of federation entry files (default: projects/*/src/main.ts)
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

/**
 * Under a host, `providedIn: 'root'` is the host shell's root injector: a product's
 * HTTP service provided there uses the shell's HttpClient, without the product's
 * interceptors (timeouts, headers, auth). Found by angular-lab's E2E: component tests,
 * with a single HttpClient, cannot see it.
 *
 * Covers: inject(HttpClient), a constructor parameter typed HttpClient, httpResource()
 * (aliases resolved). Known residuals, left to the reviewer: providedIn 'platform',
 * InjectionToken factories, namespace imports (ng.HttpClient), @Inject(HttpClient), and a
 * root service that reaches HTTP through another service. By default every path but the
 * root shell counts as remote code; declare remotePaths if shared libraries hold root
 * singletons on purpose (e.g. a platform service with no product interceptors).
 */
export const noRootHttpInRemoteRule = {
  meta: {
    type: 'problem',
    docs: { description: "A micro-frontend's HTTP services are provided in its routes, not in 'root'." },
    schema: [],
    messages: {
      rootHttp:
        "'{{name}}' is providedIn: 'root' and uses HttpClient (or httpResource). Under a host, 'root' is the shell's injector, without this micro-frontend's interceptors. Provide it in the micro-frontend's routes instead.",
    },
  },
  create(context) {
    // Local names of Injectable, inject and HttpClient, aliases included.
    const names = { Injectable: new Set(['Injectable']), inject: new Set(['inject']), HttpClient: new Set(['HttpClient']), httpResource: new Set(['httpResource']) };
    const isRootInjectable = (decorator) => {
      const call = decorator.expression;
      if (call?.type !== 'CallExpression' || call.callee.type !== 'Identifier' || !names.Injectable.has(call.callee.name)) return false;
      const opts = call.arguments[0];
      return (
        opts?.type === 'ObjectExpression' &&
        opts.properties.some((p) => p.type === 'Property' && (p.key.name ?? p.key.value) === 'providedIn' && p.value.type === 'Literal' && p.value.value === 'root')
      );
    };
    const usesHttpClient = (cls) => {
      let found = false;
      const visit = (node) => {
        if (!node || found || typeof node !== 'object') return;
        if (node.type === 'CallExpression' && node.callee.type === 'Identifier' && names.inject.has(node.callee.name) && node.arguments[0]?.type === 'Identifier' && names.HttpClient.has(node.arguments[0].name)) found = true;
        if (node.type === 'TSTypeReference' && node.typeName?.type === 'Identifier' && names.HttpClient.has(node.typeName.name)) found = true;
        // httpResource() also uses the injector's HttpClient (and its interceptors).
        if (node.type === 'CallExpression' && node.callee.type === 'Identifier' && names.httpResource.has(node.callee.name)) found = true;
        if (node.type === 'CallExpression' && node.callee.type === 'MemberExpression' && node.callee.object.type === 'Identifier' && names.httpResource.has(node.callee.object.name)) found = true;
        for (const key of Object.keys(node)) {
          if (key === 'parent') continue;
          const v = node[key];
          if (Array.isArray(v)) v.forEach(visit);
          else if (v && typeof v.type === 'string') visit(v);
        }
      };
      visit(cls.body);
      return found;
    };
    return {
      ImportSpecifier(node) {
        const imported = node.imported.name ?? node.imported.value;
        if (imported in names) names[imported].add(node.local.name);
      },
      ClassDeclaration(node) {
        if ((node.decorators ?? []).some(isRootInjectable) && usesHttpClient(node)) {
          context.report({ node: node.id ?? node, messageId: 'rootHttp', data: { name: node.id?.name ?? 'This service' } });
        }
      },
    };
  },
};

/**
 * Before initFederation() runs there is no import map: a static import of anything
 * shared (@angular/*, workspace libraries) fails at runtime with a blank page and no
 * build error. Entry files may statically import only the federation runtime and
 * relative files (which must follow the same rule: not checked transitively); the
 * rest comes through import('./bootstrap'). Found by the factory's smoke test and by
 * angular-lab's E2E.
 */
export const bootstrapEntryImportsRule = {
  meta: {
    type: 'problem',
    docs: { description: 'Federation entry files import only the federation runtime before initFederation().' },
    schema: [{ type: 'object', properties: { allowed: { type: 'array', items: { type: 'string' } } }, additionalProperties: false }],
    messages: {
      shared:
        "'{{name}}' is imported before federation exists: it resolves through the import map that initFederation() creates, so the app stays blank. Import it from the bootstrap file, loaded with import('./bootstrap').",
    },
  },
  create(context) {
    const allowed = context.options[0]?.allowed ?? ['@angular-architects/native-federation', '@softarc/native-federation', 'es-module-shims'];
    const isAllowed = (name) => allowed.some((a) => name === a || name.startsWith(`${a}/`));
    const offending = [];
    let federated = false;
    const check = (node, name) => {
      if (typeof name !== 'string') return;
      if (isAllowed(name)) federated = true;
      if (node.importKind === 'type' || node.exportKind === 'type' || name.startsWith('.') || isAllowed(name)) return;
      offending.push({ node, name });
    };
    return {
      ImportDeclaration: (node) => check(node, node.source.value),
      ExportNamedDeclaration: (node) => node.source && check(node, node.source.value),
      ExportAllDeclaration: (node) => check(node, node.source.value),
      // Only entries that start federation are held to the rule; a plain app's main.ts is not.
      'Program:exit': () => {
        if (federated) for (const { node, name } of offending) context.report({ node, messageId: 'shared', data: { name } });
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
    remotePaths: Array.isArray(doc.remotePaths) ? doc.remotePaths : null,
    bootstrapEntries: Array.isArray(doc.bootstrapEntries) ? doc.bootstrapEntries : ['projects/*/src/main.ts'],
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
    {
      name: 'factory/no-root-http-in-remote',
      // Code that runs under a host: remotePaths if declared, else everything but the root shell.
      files: declaration.remotePaths ?? declaration.sourcePaths,
      ignores: declaration.remotePaths ? [] : declaration.shellPaths,
      languageOptions: { parser, sourceType: 'module' },
      plugins: { factoryRemote: { rules: { 'no-root-http-in-remote': noRootHttpInRemoteRule } } },
      rules: { 'factoryRemote/no-root-http-in-remote': 'error' },
    },
    {
      name: 'factory/bootstrap-entry-imports',
      files: declaration.bootstrapEntries,
      languageOptions: { parser, sourceType: 'module' },
      plugins: { factoryEntry: { rules: { 'bootstrap-entry-imports': bootstrapEntryImportsRule } } },
      rules: { 'factoryEntry/bootstrap-entry-imports': 'error' },
    },
  ];
}

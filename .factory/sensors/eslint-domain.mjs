// Domain purity as an ESLint flat config — universal rule 2 of the factory.
//
// The domain holds business rules only (types, validations, calculations). Inside
// the domain paths the project declares in factory.domain.json, this config forbids:
//   - Angular, RxJS and NgRx imports
//   - browser APIs: window, document, localStorage, sessionStorage, fetch, … and the
//     handles that lead to them (globalThis, self, top, parent, frames, eval)
//   - dynamic imports with computed names, and paths into node_modules
//   - eslint-disable comments
//   - any npm package that is not on the project's closed, approved list
// Relative imports and the workspace aliases the project lists are allowed; which
// in-repo modules the domain may reach is Sheriff's job.
//
// Usage in the project's eslint.config.mjs:
//   import tseslint from 'typescript-eslint';
//   import { domainPurity } from './.factory/sensors/eslint-domain.mjs';
//   export default [...domainPurity({ parser: tseslint.parser, root: import.meta.dirname })];
//
// Known residual: code that reaches the global object through the prototype chain
// ([].constructor.constructor('return this')()) cannot be caught by a lint; the
// reviewer and Sheriff remain.
// Not enforced here (a convention, see knowledge/angular/domain-purity.md): reading
// the clock or randomness (new Date(), Date.now(), Math.random()) inside the domain.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export const FRAMEWORK_IMPORTS = ['@angular/*', 'rxjs', 'rxjs/*', '@ngrx/*'];
export const BROWSER_GLOBALS = [
  'globalThis',
  'self',
  'top',
  'parent',
  'frames',
  'eval',
  'Function',
  'Request',
  'Response',
  'Headers',
  'window',
  'document',
  'localStorage',
  'sessionStorage',
  'fetch',
  'navigator',
  'location',
  'history',
  'XMLHttpRequest',
  'indexedDB',
  'WebSocket',
];

// '*' matches within one path segment; a listed package also allows its subpaths.
const toRegex = (pattern) => new RegExp(`^${pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*')}$`);
const matchesAny = (specifier, patterns) => patterns.some((p) => toRegex(p).test(specifier) || (!p.includes('*') && specifier.startsWith(`${p}/`)));

/** The ESLint rule: every import in the domain must be relative, a declared alias or an approved package. */
export const domainImportsRule = {
  meta: {
    type: 'problem',
    docs: { description: 'Domain code imports only domain code and approved packages.' },
    schema: [{ type: 'object', properties: { allowed: { type: 'array', items: { type: 'string' } } }, additionalProperties: false }],
    messages: {
      framework: "'{{name}}' is a framework import. The domain is pure: keep Angular, RxJS and NgRx in the application layer.",
      notApproved: "'{{name}}' is not on the domain's approved list (factory.domain.json → allowedImports). Add it there only if the business rule truly needs it.",
      dynamic: 'Dynamic import or require with a computed module name. The domain imports only static, reviewable modules.',
      nodeModules: "'{{name}}' reaches into node_modules by path. Import packages by name, from the approved list.",
      testCode: "'{{name}}' is test code. Domain code never imports specs or test helpers; that would be a back door around these rules.",
    },
  },
  create(context) {
    const allowed = context.options[0]?.allowed ?? [];
    const check = (node, name) => {
      if (name.includes('node_modules')) return context.report({ node, messageId: 'nodeModules', data: { name } });
      if (/\.(spec|test)(\.|$)/.test(name)) return context.report({ node, messageId: 'testCode', data: { name } });
      if (name.startsWith('.') || name.startsWith('/')) return;
      if (matchesAny(name, FRAMEWORK_IMPORTS)) context.report({ node, messageId: 'framework', data: { name } });
      else if (!matchesAny(name, allowed)) context.report({ node, messageId: 'notApproved', data: { name } });
    };
    // A module name written as 'x', "x" or `x` (no interpolation); anything else is dynamic.
    const staticName = (arg) => {
      if (arg?.type === 'Literal' && typeof arg.value === 'string') return arg.value;
      if (arg?.type === 'TemplateLiteral' && arg.expressions.length === 0) return arg.quasis[0].value.cooked;
      return null;
    };
    const checkArg = (node, arg) => {
      const name = staticName(arg);
      if (name === null) context.report({ node, messageId: 'dynamic' });
      else check(node, name);
    };
    return {
      ImportDeclaration: (node) => check(node, node.source.value),
      ExportNamedDeclaration: (node) => node.source && check(node, node.source.value),
      ExportAllDeclaration: (node) => check(node, node.source.value),
      ImportExpression: (node) => checkArg(node, node.source),
      CallExpression: (node) => {
        if (node.callee.type === 'Identifier' && node.callee.name === 'require') checkArg(node, node.arguments[0]);
      },
      // TypeScript forms: import x = require('m'); typeof import('m')
      TSImportEqualsDeclaration: (node) => {
        if (node.moduleReference.type === 'TSExternalModuleReference') checkArg(node, node.moduleReference.expression);
      },
      TSImportType: (node) => checkArg(node, node.argument?.type === 'TSLiteralType' ? node.argument.literal : node.argument),
    };
  },
};

/** Reads factory.domain.json: { domainPaths: [globs], allowedImports: [specifiers or prefixes with *] }. */
export function readDomainDeclaration(root = process.cwd()) {
  const file = join(root, 'factory.domain.json');
  let doc;
  try {
    doc = JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    throw new Error(`Domain purity: cannot read ${file}. Declare your domain paths and approved packages there.`);
  }
  if (Array.isArray(doc.allowedImports) && doc.allowedImports.some((p) => p.trim() === '*' || p.trim() === '')) {
    throw new Error('Domain purity: "*" alone in allowedImports would allow every package; list them.');
  }
  if (!Array.isArray(doc.domainPaths) || doc.domainPaths.length === 0) {
    throw new Error('Domain purity: factory.domain.json must declare at least one entry in "domainPaths".');
  }
  return { domainPaths: doc.domainPaths, allowedImports: Array.isArray(doc.allowedImports) ? doc.allowedImports : [] };
}

/** Flat-config objects enforcing domain purity on the declared paths. */
export function domainPurity({ parser, root = process.cwd(), declaration = readDomainDeclaration(root) } = {}) {
  if (!parser) throw new Error('Domain purity: pass a TypeScript parser, e.g. domainPurity({ parser: tseslint.parser }).');
  return [
    {
      name: 'factory/domain-purity',
      files: declaration.domainPaths,
      // Tests of the domain may use test tooling; they are not domain code.
      ignores: ['**/*.{spec,test}.{ts,tsx,mts,cts}'],
      languageOptions: { parser, sourceType: 'module' },
      // No eslint-disable comments inside the domain: an agent must not switch the sensor off.
      linterOptions: { noInlineConfig: true, reportUnusedDisableDirectives: 'error' },
      plugins: { factory: { rules: { 'domain-imports': domainImportsRule } } },
      rules: {
        'factory/domain-imports': ['error', { allowed: declaration.allowedImports }],
        // An ambient declaration would hide a browser global from no-restricted-globals.
        'no-restricted-syntax': [
          'error',
          { selector: '[declare=true]', message: 'Ambient declarations are not allowed in the domain: they can hide browser globals.' },
          { selector: 'TSDeclareFunction', message: 'Ambient declarations are not allowed in the domain: they can hide browser globals.' },
          { selector: 'TSModuleDeclaration[kind="global"]', message: 'Global augmentations are not allowed in the domain.' },
        ],
        'no-restricted-globals': [
          'error',
          ...BROWSER_GLOBALS.map((name) => ({ name, message: `'${name}' is a browser API. The domain is pure: receive the value as an argument instead.` })),
        ],
      },
    },
  ];
}

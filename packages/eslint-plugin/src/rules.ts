/**
 * The rules. Each one matches something the app would refuse or that goes wrong at run time.
 */
import { builtinModules } from 'node:module';
import { wildcardMatches } from '@synqroy/protocol';
import type { Rule } from 'eslint';
import { manifestFor, type ManifestFacts } from './manifest.js';

type Node = Rule.Node;
// ESTree nodes, loosely: only the fields these rules look at.
interface Loose {
  type: string;
  name?: string;
  value?: unknown;
  object?: Loose;
  property?: Loose;
  callee?: Loose;
  arguments?: Loose[];
  source?: Loose;
  importKind?: string;
  exportKind?: string;
  quasis?: { value: { cooked?: string } }[];
  expressions?: Loose[];
  id?: Loose | null;
  /** `null` on the program node. */
  parent?: Loose | null;
}

const loose = (node: unknown): Loose => node as Loose;

const docs = (description: string): Rule.RuleMetaData['docs'] => ({
  description,
  recommended: true,
});

/** The text of a literal, or the fixed start of a template. */
function textOf(node: Loose | undefined): { text: string; whole: boolean } | undefined {
  if (node?.type === 'Literal' && typeof node.value === 'string') {
    return { text: node.value, whole: true };
  }
  if (node?.type === 'TemplateLiteral') {
    const first = node.quasis?.[0]?.value.cooked ?? '';
    return { text: first, whole: (node.expressions?.length ?? 0) === 0 };
  }
  return undefined;
}

/** Does the callee end with `.a.b`, as in `ctx.api.a.b(…)` or `synqroy.a.b(…)`? */
function ends(callee: Loose | undefined, a: string, b: string): boolean {
  if (callee?.type !== 'MemberExpression' || callee.property?.name !== b) return false;
  const object = callee.object;
  if (object?.type === 'Identifier') return object.name === a;
  return object?.type === 'MemberExpression' && object.property?.name === a;
}

const BUILTINS = new Set(builtinModules.flatMap((m) => [m, `node:${m}`]));

const noNodeBuiltins: Rule.RuleModule = {
  meta: {
    type: 'problem',
    docs: docs('Extensions run in a sandbox without Node.js'),
    schema: [],
    messages: {
      builtin:
        '"{{name}}" is a Node.js module. Extensions have no Node: use ctx.api, for example ctx.api.storage or ctx.api.network.',
    },
  },
  create(context) {
    const check = (node: Node, source: Loose | undefined): void => {
      const name = textOf(source);
      if (name?.whole !== true) return;
      if (BUILTINS.has(name.text) || name.text.startsWith('node:')) {
        context.report({ node, messageId: 'builtin', data: { name: name.text } });
      }
    };
    // Type-only imports are gone after compiling.
    const unlessType = (node: Node): void => {
      const n = loose(node);
      if (n.importKind !== 'type' && n.exportKind !== 'type') check(node, n.source);
    };
    return {
      ImportDeclaration: unlessType,
      ExportAllDeclaration: unlessType,
      ExportNamedDeclaration: unlessType,
      ImportExpression: (node) => {
        check(node, loose(node).source);
      },
      CallExpression: (node) => {
        const n = loose(node);
        if (n.callee?.name === 'require') check(node, n.arguments?.[0]);
      },
    };
  },
};

/** Reports uses of a global name that no local declaration hides. */
function globals(
  context: Rule.RuleContext,
  names: ReadonlySet<string>,
  report: (node: Node, name: string) => void,
): Rule.RuleListener {
  return {
    'Program:exit'(program) {
      const global = context.sourceCode.getScope(program);
      const refs = [
        ...global.through,
        ...[...names].flatMap((n) => global.set.get(n)?.references ?? []),
      ];
      const seen = new Set<unknown>();
      for (const ref of refs) {
        const id = ref.identifier;
        if (!names.has(id.name) || seen.has(id)) continue;
        const declared = ref.resolved?.defs.length ?? 0;
        if (declared > 0) continue;
        seen.add(id);
        report(id as unknown as Node, id.name);
      }
    },
  };
}

const noDynamicCode: Rule.RuleModule = {
  meta: {
    type: 'problem',
    docs: docs('The sandbox blocks code built from text'),
    schema: [],
    messages: {
      dynamic: '{{what}} runs text as code, which the sandbox blocks. Write the code directly.',
    },
  },
  create(context) {
    const report = (node: Node, what: string): void => {
      context.report({ node, messageId: 'dynamic', data: { what } });
    };
    return {
      ...globals(context, new Set(['eval', 'Function']), (node, name) => {
        const parent = loose(node).parent;
        // `x instanceof Function` and types are fine; calling it is not.
        if (
          name === 'Function' &&
          !(
            (parent?.type === 'CallExpression' || parent?.type === 'NewExpression') &&
            parent.callee === loose(node)
          )
        ) {
          return;
        }
        report(node, name);
      }),
      CallExpression(node) {
        const n = loose(node);
        const name = n.callee?.name;
        if (
          (name === 'setTimeout' || name === 'setInterval') &&
          textOf(n.arguments?.[0]) !== undefined
        ) {
          report(node, `${name} with a string`);
        }
      },
    };
  },
};

const NETWORK = new Set(['fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource']);

const noRawNetwork: Rule.RuleModule = {
  meta: {
    type: 'problem',
    docs: docs('Network requests go through ctx.api.network'),
    schema: [],
    messages: {
      raw: '"{{name}}" is blocked in the sandbox. Use ctx.api.network.fetch, which checks the addresses in your manifest.',
    },
  },
  create(context) {
    const report = (node: Node, name: string): void => {
      context.report({ node, messageId: 'raw', data: { name } });
    };
    return {
      ...globals(context, NETWORK, report),
      MemberExpression(node) {
        const n = loose(node);
        const owner = n.object?.name;
        const property = n.property?.name ?? '';
        if (
          (owner === 'globalThis' || owner === 'self' || owner === 'window') &&
          NETWORK.has(property)
        ) {
          report(node, property);
        } else if (owner === 'navigator' && property === 'sendBeacon') {
          report(node, 'navigator.sendBeacon');
        }
      },
    };
  },
};

const manifestSchema = [
  { type: 'object' as const, properties: { manifest: { type: 'string' as const } } },
];

function factsOf(context: Rule.RuleContext): ManifestFacts | undefined {
  const option = (context.options[0] ?? {}) as { manifest?: string };
  return manifestFor(context.filename, context.cwd, option.manifest);
}

const declaredCommands: Rule.RuleModule = {
  meta: {
    type: 'problem',
    docs: docs('Registered commands must be in the manifest'),
    schema: manifestSchema,
    messages: {
      undeclared:
        'Command "{{id}}" is not in contributes.commands in manifest.json, so the app refuses it.',
    },
  },
  create(context) {
    const facts = factsOf(context);
    if (facts === undefined) return {};
    return {
      CallExpression(node) {
        const n = loose(node);
        if (!ends(n.callee, 'commands', 'register')) return;
        const id = textOf(n.arguments?.[0]);
        if (id?.whole === true && !facts.commands.has(id.text)) {
          context.report({ node, messageId: 'undeclared', data: { id: id.text } });
        }
      },
    };
  },
};

const declaredOrigins: Rule.RuleModule = {
  meta: {
    type: 'problem',
    docs: docs('Requests may only go to addresses in the manifest'),
    schema: manifestSchema,
    messages: {
      undeclared:
        '{{origin}} is not in network.origins in manifest.json, so the request will be refused.',
    },
  },
  create(context) {
    const facts = factsOf(context);
    if (facts === undefined) return {};
    return {
      CallExpression(node) {
        const n = loose(node);
        if (!ends(n.callee, 'network', 'fetch')) return;
        const url = textOf(n.arguments?.[0]);
        if (url === undefined) return;
        // A template is only checked when its fixed start already holds the whole host.
        const match = /^(https?:\/\/[^/?#]+)([/?#]|$)/.exec(url.text);
        if (match === null || (!url.whole && match[2] === '')) return;
        let origin: string;
        try {
          origin = new URL(url.text).origin;
        } catch {
          return;
        }
        if (/^http:\/\/(localhost|127\.0\.0\.1)(:|$)/.test(origin)) return;
        if (!facts.origins.some((o) => wildcardMatches(o, origin))) {
          context.report({ node, messageId: 'undeclared', data: { origin } });
        }
      },
    };
  },
};

const FUNCTIONS = new Set(['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression']);
const LOOPS = new Set([
  'ForStatement',
  'ForInStatement',
  'ForOfStatement',
  'WhileStatement',
  'DoWhileStatement',
]);
const EACH = new Set(['map', 'forEach', 'flatMap']);

/** The nearest function around a node, and whether a loop lies between. */
function around(node: Loose): { fn: Loose | undefined; loop: boolean } {
  let loop = false;
  let at = node.parent;
  while (at !== undefined && at !== null && !FUNCTIONS.has(at.type)) {
    if (LOOPS.has(at.type)) loop = true;
    at = at.parent;
  }
  return { fn: at ?? undefined, loop };
}

const isActivate = (fn: Loose): boolean =>
  fn.id?.name === 'activate' ||
  (fn.parent?.type === 'VariableDeclarator' && fn.parent.id?.name === 'activate') ||
  (fn.parent?.type === 'Property' &&
    (fn.parent as { key?: { name?: string } }).key?.name === 'activate');

const noAwaitInActivateLoop: Rule.RuleModule = {
  meta: {
    type: 'suggestion',
    docs: docs('Slow activate() makes the app stop the extension'),
    schema: [],
    messages: {
      slow: 'Awaiting inside a loop in activate() delays startup, and activation has a time limit. Move the work into a command or job, or use items.upsertMany.',
    },
  },
  create(context) {
    return {
      AwaitExpression(node) {
        const { fn, loop } = around(loose(node));
        if (loop && fn !== undefined && isActivate(fn)) {
          context.report({ node, messageId: 'slow' });
        }
      },
    };
  },
};

const SUBSCRIPTIONS: readonly (readonly [string, string])[] = [
  ['commands', 'register'],
  ['views', 'onDidReceiveMessage'],
  ['scheduler', 'onJob'],
  ['items', 'onDidChange'],
  ['settings', 'onDidChange'],
  ['permissions', 'onDidChange'],
  ['auth', 'onDidChangeSessions'],
  ['lifecycle', 'onSuspend'],
  ['lifecycle', 'onResume'],
  ['lifecycle', 'onWillDeactivate'],
];

const disposeSubscriptions: Rule.RuleModule = {
  meta: {
    type: 'suggestion',
    docs: docs('Keep what listeners return, so they are removed'),
    schema: [],
    hasSuggestions: true,
    messages: {
      dropped:
        'This returns a Disposable. Add it to ctx.subscriptions so it is removed when the extension stops.',
      push: 'Wrap in ctx.subscriptions.push(…)',
    },
  },
  create(context) {
    return {
      ExpressionStatement(node) {
        let call = loose((node as unknown as { expression: unknown }).expression);
        if (call.type === 'UnaryExpression')
          call = loose((call as { argument?: unknown }).argument);
        if (call.type !== 'CallExpression') return;
        if (!SUBSCRIPTIONS.some(([a, b]) => ends(call.callee, a, b))) return;
        context.report({
          node,
          messageId: 'dropped',
          suggest: [
            {
              messageId: 'push',
              fix: (fixer) => {
                const text = context.sourceCode.getText(call as unknown as Node);
                return fixer.replaceText(node, `ctx.subscriptions.push(${text});`);
              },
            },
          ],
        });
      },
    };
  },
};

const preferUpsert: Rule.RuleModule = {
  meta: {
    type: 'suggestion',
    docs: docs('Imports should be safe to run twice'),
    schema: [],
    messages: {
      upsert:
        'Creating items in a loop makes duplicates on the next run. Use items.upsert or items.upsertMany with your own id.',
    },
  },
  create(context) {
    return {
      CallExpression(node) {
        const n = loose(node);
        if (!ends(n.callee, 'items', 'create')) return;
        const { fn, loop } = around(n);
        const mapped =
          fn?.parent?.type === 'CallExpression' && EACH.has(fn.parent.callee?.property?.name ?? '');
        if (loop || mapped) context.report({ node, messageId: 'upsert' });
      },
    };
  },
};

export const rules = {
  'no-node-builtins': noNodeBuiltins,
  'no-dynamic-code': noDynamicCode,
  'no-raw-network': noRawNetwork,
  'declared-commands': declaredCommands,
  'declared-origins': declaredOrigins,
  'no-await-in-activate-loop': noAwaitInActivateLoop,
  'dispose-subscriptions': disposeSubscriptions,
  'prefer-upsert-external-id': preferUpsert,
} satisfies Record<string, Rule.RuleModule>;

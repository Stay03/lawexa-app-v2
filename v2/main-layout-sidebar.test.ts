import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';

/* Until it mounts, MainLayout (app/(main)/layout.tsx) draws a skeleton with
 * the page inside it. That is every server render. The chat page calls
 * useSidebar(), which throws outside a SidebarProvider, so while the skeleton
 * had no provider the server render of /c/[id] failed on every request that
 * got the pages under app/(main): crawlers and the classic cookie (seen 10
 * December 2026, digest 2782613666). The runner cannot render .tsx, so this
 * reads the source: the not-mounted branch returns the skeleton inside a
 * SidebarProvider. */

const read = (...parts: string[]) => readFileSync(join(process.cwd(), ...parts), 'utf8');

function parse(source: string): ts.SourceFile {
  return ts.createSourceFile('layout.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
}

function find<T extends ts.Node>(node: ts.Node, match: (n: ts.Node) => n is T): T | undefined {
  if (match(node)) return node;
  return ts.forEachChild(node, (child) => find(child, match));
}

function tagName(node: ts.Node): string | undefined {
  if (ts.isJsxElement(node)) return node.openingElement.tagName.getText();
  if (ts.isJsxSelfClosingElement(node)) return node.tagName.getText();
  return undefined;
}

function unwrap(node: ts.Expression): ts.Expression {
  return ts.isParenthesizedExpression(node) ? unwrap(node.expression) : node;
}

/** The element the layout returns while `mounted` is false. */
function notMountedReturn(source: string): ts.Expression {
  const file = parse(source);
  const branch = find(
    file,
    (n): n is ts.IfStatement => ts.isIfStatement(n) && n.expression.getText() === '!mounted',
  );
  assert.ok(branch, 'MainLayout has an `if (!mounted)` branch');
  const returned = find(branch.thenStatement, (n): n is ts.ReturnStatement => ts.isReturnStatement(n));
  assert.ok(returned?.expression, 'the not-mounted branch returns an element');
  return unwrap(returned.expression);
}

function holds(node: ts.Node, name: string): boolean {
  return find(node, (n): n is ts.Node => tagName(n) === name) !== undefined;
}

test('the chat page still reads the sidebar, so the server render needs a provider', () => {
  assert.match(read('app', '(main)', 'c', '[conversationId]', 'conversation-client.tsx'), /useSidebar\(\)/);
});

test('before it mounts, the main layout draws its skeleton inside a SidebarProvider', () => {
  const element = notMountedReturn(read('app', '(main)', 'layout.tsx'));
  assert.equal(tagName(element), 'SidebarProvider');
  assert.ok(holds(element, 'LayoutSkeleton'), 'the skeleton sits inside the provider');
});

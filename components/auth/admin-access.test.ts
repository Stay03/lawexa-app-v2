import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  ADMIN_SIDEBAR_SECTIONS,
  adminSidebarSections,
  aiNavItemsFor,
  canOpenAdminPath,
} from './admin-access';

/** The AI menu's entries, read from its source as the other menu tests do (a .tsx file cannot be imported here). */
const aiNavItems = [
  ...readFileSync(join(process.cwd(), 'components', 'admin', 'admin-nav-ai.tsx'), 'utf8').matchAll(/\{ title: '([^']+)', url: '([^']+)'/g),
].map(([, title, url]) => ({ title, url }));

const EXAM_PATHS = ['/admin/ai/exams', '/admin/ai/exams/3', '/admin/ai/exams/runs', '/admin/ai/exams/runs/3', '/admin/ai/exams/runs/compare'];

/** Every other admin page a researcher must still be sent away from. */
const OTHER_ADMIN_PATHS = [
  '/admin',
  '/admin/users',
  '/admin/users/12',
  '/admin/conversations',
  '/admin/conversations/abc',
  '/admin/ai',
  '/admin/ai/agents',
  '/admin/ai/agents/1',
  '/admin/ai/models',
  '/admin/ai/providers',
  '/admin/ai/tools',
  '/admin/ai/skills',
  '/admin/ai/workflows',
  '/admin/ai/examsx',
  '/admin/ai/exams-old',
  '/admin/billing',
  '/admin/operations/chat-errors',
  '/admin/settings',
  '/admin/certificates',
];

test('admin and superadmin open every admin page', () => {
  for (const role of ['admin', 'superadmin']) {
    for (const path of [...EXAM_PATHS, ...OTHER_ADMIN_PATHS]) assert.equal(canOpenAdminPath(role, path), true, `${role} ${path}`);
  }
});

test('a researcher opens the AI Exams pages', () => {
  for (const path of EXAM_PATHS) assert.equal(canOpenAdminPath('researcher', path), true, path);
});

test('a researcher is still sent away from every other admin page', () => {
  for (const path of OTHER_ADMIN_PATHS) assert.equal(canOpenAdminPath('researcher', path), false, path);
});

test('everyone else is sent away from the whole admin area', () => {
  for (const role of ['user', 'guest', 'bot', '', null, undefined]) {
    for (const path of [...EXAM_PATHS, ...OTHER_ADMIN_PATHS]) assert.equal(canOpenAdminPath(role, path), false, `${String(role)} ${path}`);
  }
});

test('the AI menu entries were read', () => {
  assert.ok(aiNavItems.length >= 7, `read ${aiNavItems.length}`);
});

test("a researcher's sidebar shows only AI, and in it only Exams", () => {
  assert.deepEqual(adminSidebarSections('researcher'), ['ai']);
  assert.deepEqual(aiNavItemsFor('researcher', aiNavItems).map((item) => item.title), ['Exams']);
});

test('admin and superadmin keep the full sidebar and every AI entry', () => {
  for (const role of ['admin', 'superadmin']) {
    assert.deepEqual(adminSidebarSections(role), ADMIN_SIDEBAR_SECTIONS);
    assert.deepEqual(aiNavItemsFor(role, aiNavItems), aiNavItems);
  }
});

test('anyone else gets no sidebar sections', () => {
  assert.deepEqual(adminSidebarSections('user'), []);
});

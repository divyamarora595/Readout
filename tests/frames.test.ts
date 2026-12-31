import assert from 'node:assert/strict';
import { test } from 'node:test';
import { countFrames } from './frames.ts';

test('counts progress as printed and as NVDA says it', () => {
  for (const text of [
    'Counting objects: 1% (2/193)',
    'Counting objects: 1 percent (2 slash 193)',
    'Receiving objects: 38% (12990/34184), 5.43 MiB | 10.75 MiB/s',
    'Receiving objects: 38 percent (12990 slash 34184), 5.43 Mi B 10.75 Mi B slash s',
    'Installing build dependencies ... /',
    'Installing build dependencies ... slash',
    '━━━━╸━━━ 3.7/5.3 MB',
    '━━━━╸━━━ 3.7 slash 5.3 MB',
  ]) assert.equal(countFrames(text), 1, text);
});

test('does not count finished lines', () => {
  for (const text of [
    'Counting objects: 100% (193/193), done.',
    'Counting objects: 100 percent (193 slash 193), done',
    'Receiving objects: 100% (34184/34184), 10.04 MiB | 11.85 MiB/s, done.',
    'Receiving objects: 100 percent (34184 slash 34184), 10.04 Mi B 11.85 Mi B slash s, done',
    'Installing build dependencies ... done',
    '━━━━━━━━ 5.3 slash 5.3 MB',
    'Changelog: https: slash slash github dot com slash npm',
  ]) assert.equal(countFrames(text), 0, text);
});

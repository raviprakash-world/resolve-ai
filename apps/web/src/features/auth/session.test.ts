import { expect, it } from 'vitest';
import { nextPath } from './session';

it.each([
  ['/team/groups?x=1', '/team/groups?x=1'],
  ['/invitation#token', '/invitation#token'],
  ['https://evil.example', '/'],
  ['//evil.example', '/'],
  ['/\\evil.example', '/'],
  ['', '/'],
])('after sign-in, %s leads to %s', (next, expected) => {
  expect(nextPath(new URLSearchParams({ next }))).toBe(expected);
});

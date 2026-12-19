import assert from 'node:assert/strict';
import test from 'node:test';
import { assertCurrentBranchSha, readRemoteBranchSha, validateBranchName } from './verify-current-branch.mjs';

const sha = 'a'.repeat(40);

test('accepts only a full SHA matching the current remote branch head', () => {
  assert.equal(assertCurrentBranchSha(sha, sha.toUpperCase()), sha);
  assert.throws(() => assertCurrentBranchSha(sha, 'b'.repeat(40)), /stale/);
  assert.throws(() => assertCurrentBranchSha('a'.repeat(7), sha), /full 40-character/);
});

test('refuses malformed branch names before invoking git', () => {
  assert.equal(validateBranchName('feature/customer-release'), 'feature/customer-release');
  assert.throws(() => validateBranchName('../dev'), /branch name is invalid/);
  assert.throws(() => validateBranchName('feature/../../dev'), /branch name is invalid/);
});

test('reads only the selected remote branch and rejects a stale checkout', () => {
  const oldSha = process.env.GITHUB_SHA;
  process.env.GITHUB_SHA = sha;
  let args;
  try {
    const result = readRemoteBranchSha('feature/release', (_command, receivedArgs) => {
      args = receivedArgs;
      return { status: 0, stdout: `${sha}\trefs/heads/feature/release\n` };
    });
    assert.equal(result, sha);
    assert.deepEqual(args, ['ls-remote', '--heads', 'origin', 'refs/heads/feature/release']);
    assert.throws(() => readRemoteBranchSha('feature/release', () => ({ status: 0, stdout: `${'b'.repeat(40)}\trefs/heads/feature/release` })), /stale/);
    assert.throws(() => readRemoteBranchSha('feature/release', () => ({ status: 2, stdout: '' })), /Could not read/);
  } finally {
    if (oldSha === undefined) delete process.env.GITHUB_SHA;
    else process.env.GITHUB_SHA = oldSha;
  }
});

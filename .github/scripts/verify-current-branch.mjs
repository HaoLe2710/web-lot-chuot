import { appendFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export class BranchShaError extends Error {
  constructor(message) {
    super(message);
    this.name = 'BranchShaError';
  }
}

export function validateBranchName(branch) {
  if (typeof branch !== 'string' || !/^[A-Za-z0-9._/-]{1,200}$/.test(branch) || branch.includes('..') || branch.startsWith('/') || branch.endsWith('/')) {
    throw new BranchShaError('The selected Git branch name is invalid.');
  }
  return branch;
}

export function assertCurrentBranchSha(expectedSha, remoteSha) {
  if (typeof expectedSha !== 'string' || !/^[a-f0-9]{40}$/i.test(expectedSha)) {
    throw new BranchShaError('GITHUB_SHA must be a full 40-character commit hash.');
  }
  if (typeof remoteSha !== 'string' || !/^[a-f0-9]{40}$/i.test(remoteSha)) {
    throw new BranchShaError('Could not verify the selected branch head on origin.');
  }
  if (expectedSha.toLowerCase() !== remoteSha.toLowerCase()) {
    throw new BranchShaError('The workflow commit is stale relative to the selected branch head.');
  }
  return expectedSha.toLowerCase();
}

export function readRemoteBranchSha(branch, run = spawnSync) {
  const validated = validateBranchName(branch);
  const reference = `refs/heads/${validated}`;
  const result = run('git', ['ls-remote', '--heads', 'origin', reference], { encoding: 'utf8', maxBuffer: 1024 * 1024 });
  if (result.error || result.status !== 0) throw new BranchShaError('Could not read the selected branch head from origin.');
  const sha = String(result.stdout ?? '').trim().split(/\s+/)[0];
  return assertCurrentBranchSha(process.env.GITHUB_SHA, sha);
}

function runFromGitHubActions() {
  try {
    const sha = readRemoteBranchSha(process.env.GITHUB_REF_NAME ?? '');
    const output = `verified_sha=${sha}\n`;
    if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, output);
    else console.log(`Verified branch SHA ${sha}.`);
  } catch (error) {
    const message = error instanceof BranchShaError ? error.message : 'Branch SHA verification failed.';
    console.error(message);
    process.exitCode = 1;
  }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) runFromGitHubActions();

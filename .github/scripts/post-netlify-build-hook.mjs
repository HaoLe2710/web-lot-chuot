import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export async function postNetlifyBuildHook(
  hookValue,
  fetcher = fetch,
  secretName = 'Netlify Build Hook secret',
) {
  if (typeof hookValue !== 'string' || hookValue.trim() === '') {
    throw new Error(`${secretName} is missing or empty.`);
  }

  try {
    const parsed = new URL(hookValue);
    if (parsed.protocol !== 'https:') throw new Error('invalid protocol');
  } catch {
    throw new Error(`${secretName} must be a valid HTTPS URL.`);
  }

  let response;
  try {
    // Pass the secret value verbatim. Do not append or rewrite query parameters.
    response = await fetcher(hookValue, { method: 'POST' });
  } catch {
    throw new Error('Build Hook POST failed before an HTTP response was received.');
  }

  if (!response.ok) {
    throw new Error(`Build Hook POST was rejected (HTTP ${response.status}).`);
  }

  return response.status;
}

async function runFromGitHubActions() {
  const secretName = process.env.NETLIFY_BUILD_HOOK_SECRET_NAME ?? 'Netlify Build Hook secret';
  try {
    const status = await postNetlifyBuildHook(
      process.env.NETLIFY_BUILD_HOOK,
      fetch,
      secretName,
    );
    console.log(
      `Netlify Build Hook POST accepted (HTTP ${status}); this does not verify that a build started or deployed successfully.`,
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Build Hook POST failed.';
    console.error(message);
    process.exitCode = 1;
  }
}

const invokedPath = process.argv[1];
if (invokedPath && pathToFileURL(resolve(invokedPath)).href === import.meta.url) {
  void runFromGitHubActions();
}

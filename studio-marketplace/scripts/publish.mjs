import { readFile } from 'node:fs/promises';

const [packagePath] = process.argv.slice(2);
const apiUrl = process.env.STUDIO_MARKETPLACE_API_URL;
const token = process.env.STUDIO_MARKETPLACE_PUBLISH_TOKEN;
if (!packagePath || !apiUrl || !token) {
  console.error('Usage: set STUDIO_MARKETPLACE_API_URL and STUDIO_MARKETPLACE_PUBLISH_TOKEN, then pass a package JSON path.');
  process.exitCode = 2;
} else {
  const source = await readFile(packagePath, 'utf8');
  const response = await fetch(new URL('/v1/admin/publish', apiUrl), {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: source,
    redirect: 'error'
  });
  const body = await response.json().catch(() => ({ error: 'invalid_server_response' }));
  if (!response.ok) {
    console.error(`Publish failed (${response.status}): ${body.error ?? 'unknown error'}`);
    process.exitCode = 1;
  } else {
    console.log(`Published ${body.published.id}@${body.published.version}`);
  }
}

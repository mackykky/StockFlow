import assert from 'node:assert/strict';

function setting(name) {
  const value = process.env[name];
  assert.ok(value, 'Missing ' + name);
  return value;
}

function serviceUrl(name) {
  const url = new URL(setting(name));
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  assert.ok(url.protocol === 'https:' || (loopback && url.protocol === 'http:'), 'Use HTTPS or local HTTP for ' + name);
  assert.ok(!url.username && !url.password && !url.search && !url.hash, 'Use a base URL for ' + name);
  return url.href.replace(/\/$/, '');
}

const web = serviceUrl('SMOKE_WEB_URL');
const api = serviceUrl('SMOKE_API_URL');
const origin = new URL(web).origin;
const roles = ['ADMIN', 'MANAGER', 'STAFF'];
const accounts = roles.map(role => ({
  role, email: setting('SMOKE_' + role + '_EMAIL'), password: setting('SMOKE_' + role + '_PASSWORD'),
}));

async function check(url, status, options = {}) {
  const response = await fetch(url, { ...options, redirect: 'error', signal: AbortSignal.timeout(15000) });
  assert.equal(response.status, status, url + ' returned ' + response.status);
  return response;
}

const html = await (await check(web + '/reports', 200)).text();
const entry = html.match(/<script\b[^>]*\bsrc="([^"]+)"/i)?.[1];
assert.ok(entry, 'Missing SPA entry on /reports');
const asset = await check(new URL(entry, web + '/'), 200);
assert.match(asset.headers.get('content-type') ?? '', /javascript/i);
await check(api + '/reports/stock-movements', 401);
const preflight = await check(api + '/auth/login', 204, {
  method: 'OPTIONS', headers: { Origin: origin, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type' },
});
assert.equal(preflight.headers.get('access-control-allow-origin'), origin);
for (const { role, email, password } of accounts) {
  const login = await check(api + '/auth/login', 200, {
    method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }),
  });
  const session = await login.json();
  assert.equal(session.user?.role, role);
  assert.ok(session.accessToken, 'Missing token for ' + role);
  const headers = { Authorization: 'Bearer ' + session.accessToken, Origin: origin };
  const catalog = await check(api + '/products', 200, { headers });
  assert.equal(catalog.headers.get('access-control-allow-origin'), origin);
  assert.ok(Array.isArray(await catalog.json()), 'Expected product list');
  const movement = await check(api + '/reports/stock-movements/export', 200, { headers });
  assert.match(movement.headers.get('content-type') ?? '', /text\/csv/);
  await movement.body.cancel();
  for (const path of ['/reports/dashboard', '/reports/inventory-summary/export']) {
    const response = await check(api + path, role === 'STAFF' ? 403 : 200, { headers });
    await response.body.cancel();
  }
  console.log(role + ' sign-in, catalog and report permissions passed.');
}

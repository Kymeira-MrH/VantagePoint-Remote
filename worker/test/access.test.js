'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { verifyAccessJwt } = require('../src/access');

const TEAM = 'vpnetworks.cloudflareaccess.com';
const AUD = 'aud-123';

async function keyPair(kid) {
  const kp = await crypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true, ['sign', 'verify'],
  );
  const jwk = { ...(await crypto.subtle.exportKey('jwk', kp.publicKey)), kid };
  return { privateKey: kp.privateKey, jwk };
}

const b64 = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url');

async function sign(privateKey, claims, kid = 'k1') {
  const head = `${b64({ alg: 'RS256', kid, typ: 'JWT' })}.${b64(claims)}`;
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', privateKey, new TextEncoder().encode(head));
  return `${head}.${Buffer.from(sig).toString('base64url')}`;
}

const NOW = 1_800_000_000;
const good = (over = {}) => ({ aud: [AUD], email: 'Ashley@Example.com', iss: `https://${TEAM}`, exp: NOW + 600, iat: NOW - 10, ...over });

async function setup() {
  const k = await keyPair('k1');
  const opts = { teamDomain: TEAM, aud: AUD, getKeys: async () => [k.jwk], now: () => NOW * 1000 };
  return { k, opts };
}

test('valid token returns the lower-cased email', async () => {
  const { k, opts } = await setup();
  assert.equal(await verifyAccessJwt(await sign(k.privateKey, good()), opts), 'ashley@example.com');
});

test('wrong audience, wrong issuer or expired token -> null', async () => {
  const { k, opts } = await setup();
  assert.equal(await verifyAccessJwt(await sign(k.privateKey, good({ aud: ['other'] })), opts), null);
  assert.equal(await verifyAccessJwt(await sign(k.privateKey, good({ iss: 'https://evil.cloudflareaccess.com' })), opts), null);
  assert.equal(await verifyAccessJwt(await sign(k.privateKey, good({ exp: NOW - 1 })), opts), null);
});

test('token signed by another key -> null', async () => {
  const { opts } = await setup();
  const other = await keyPair('k1');
  assert.equal(await verifyAccessJwt(await sign(other.privateKey, good()), opts), null);
});

test('unknown kid, alg none or garbage -> null', async () => {
  const { k, opts } = await setup();
  assert.equal(await verifyAccessJwt(await sign(k.privateKey, good(), 'k9'), opts), null);
  const none = `${b64({ alg: 'none', kid: 'k1' })}.${b64(good())}.`;
  assert.equal(await verifyAccessJwt(none, opts), null);
  assert.equal(await verifyAccessJwt('not.a.jwt', opts), null);
  assert.equal(await verifyAccessJwt('', opts), null);
  assert.equal(await verifyAccessJwt(null, opts), null);
});

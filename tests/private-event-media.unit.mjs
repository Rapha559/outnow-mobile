import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { isPrivateMediaUrl, privateMediaSource } from '../src/lib/private-media-source.ts';

const origin = 'https://www.outnowtickets.com';
const mediaId = '11111111-1111-4111-8111-111111111111';
const path = '/api/moderation/media/image/upload/' + mediaId;
const cover = origin + path;
const session = 'synthetic-owner';

test('event management uses the owner session for the cover and disables image caching', () => {
  const screen = readFileSync(new URL('../src/app/promoter/event/[id]/index.tsx', import.meta.url), 'utf8');
  assert.match(screen, /import \{ privateMediaSource \} from '@\/lib\/private-media-source'/);
  assert.match(screen, /<Image\s+source=\{privateMediaSource\(event\.image,\s*sessionToken,\s*API_BASE\)\}\s+cachePolicy="none"/);
  assert.doesNotMatch(screen, /source=\{\{\s*uri:\s*event\.image/);
  assert.match(screen, /onError=\{\(\) => setCoverUnavailable\(true\)\}/);
  assert.match(screen, /setCoverUnavailable\(false\);\s*setEvent\(eventData.event\)/);
});

test('only authenticated canonical image and video requests carry the session', () => {
  for (const uri of [cover, cover.replace('/image/', '/video/')]) {
    assert.equal(isPrivateMediaUrl(uri, origin), true);
    assert.deepEqual(privateMediaSource(uri, session, origin), {
      uri, headers: { Authorization: 'Bearer ' + session },
    });
    for (const absent of ['', null, undefined]) {
      assert.deepEqual(privateMediaSource(uri, absent, origin), { uri });
    }
  }
});

test('legacy, unrelated or malformed media URLs never receive a bearer header', () => {
  for (const uri of [
    'https://res.cloudinary.com/fixture/image/upload/v1/old.png',
    'https://www.outnowtickets.com.invalid' + path,
    'https://www.outnowtickets.com@other.invalid' + path,
    'https://user@www.outnowtickets.com' + path,
    'https://www.outnowtickets.com:444' + path,
    'http://www.outnowtickets.com' + path,
    origin + '/api/mobile/promoter/events',
    cover + '?v=1', cover + '#fragment', cover + '/extra',
    cover.replace('/image/', '/raw/'), cover.replace(mediaId, 'bad-id'),
    cover.replace('-4111-', '-1111-'), path, 'file:///tmp/fixture.png',
  ]) {
    assert.equal(isPrivateMediaUrl(uri, origin), false, uri);
    assert.deepEqual(privateMediaSource(uri, session, origin), { uri });
  }
});

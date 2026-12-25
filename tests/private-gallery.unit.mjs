import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { galleryState, organiserEditorUrl, savedGallery, stageUpload } from '../src/lib/private-gallery.ts';

const limits = { maxMedia: 3, maxVideos: 1 };
const legacy = { id: 'photo', type: 'IMAGE', url: 'https://example.invalid/old.png' };
const image = { type: 'IMAGE', url: 'https://www.outnowtickets.com/api/moderation/media/image/upload/11111111-1111-4111-8111-111111111111' };
const video = { type: 'VIDEO', url: image.url.replace('/image/', '/video/') };
const guidance = { status: 'REUPLOAD_REQUIRED', coverNeedsUpload: true, galleryIndexes: [1], message: 'Replace marked files.' };
const screen = readFileSync(new URL('../src/app/promoter/event/[id]/media.tsx', import.meta.url), 'utf8');

test('guidance follows a moved photo and same-slot replacement preserves a full gallery', () => {
  const original = savedGallery([video, legacy, image], guidance);
  assert.equal(galleryState(original, limits, guidance).coverIndex, 1);
  const reordered = [original[1], original[2], original[0]];
  assert.match(galleryState(reordered, limits, guidance).problem, /Replace/);
  const first = { type: 'IMAGE', url: image.url.replace('11111111-', '22222222-') };
  const staged = stageUpload(reordered, first, limits, 0);
  assert.equal(staged.length, 3);
  assert.equal(staged[0].unsaved, true);
  assert.equal(staged[0].url, first.url);
  assert.deepEqual(staged.slice(1), reordered.slice(1));
  assert.equal(original[1].url, legacy.url);
  assert.deepEqual(galleryState(staged, limits, guidance), { coverIndex: 0, videoCount: 1, remaining: 0, problem: '' });
  assert.equal(savedGallery(staged, null)[0].unsaved, undefined);
});

test('a synthetic legacy-cover entry needs replacement even with no gallery indexes', () => {
  const coverOnly = { ...guidance, galleryIndexes: [] };
  const media = savedGallery([{ ...legacy, id: 'legacy-cover' }], coverOnly);
  assert.equal(media[0].needsUpload, true);
  assert.match(galleryState([], limits, coverOnly).problem, /photo/);
  assert.match(galleryState([video], limits).problem, /photo/);
  assert.equal(savedGallery([legacy], null)[0].needsUpload, false);
  assert.equal(galleryState(stageUpload(media, image, limits, 0), limits, coverOnly).problem, '');
});

test('replacement checks media kind, video quota and total slots without counting a replacement twice', () => {
  const media = savedGallery([image, video], guidance);
  assert.throws(() => stageUpload(media, image, limits, 1), /same media type/);
  assert.throws(() => stageUpload(media, video, limits), /limits/);
  assert.throws(() => stageUpload([...media, image], image, limits), /limits/);
  const staged = stageUpload(media, video, limits, 1);
  assert.equal(staged[1].unsaved, true);
  assert.equal(galleryState(staged, limits).videoCount, 1);
  assert.match(screen, /pickAndUploadEventMedia\(sessionToken, only\)/);
  assert.match(screen, /!canSave\) return/);
  assert.match(screen, /media\.map\(\(\{ url, type \}\) => \(\{ url, type \}\)\)/);
  assert.doesNotMatch(screen, /submit-for-review|status:\s*['"]APPROVED/);
});

test('the browser only receives a fixed HTTPS editor path for a saved video and never a media URL or session', () => {
  const base = 'https://www.outnowtickets.com/promoter/events/';
  assert.equal(organiserEditorUrl('demo 123?#'), base + 'demo%20123%3F%23/edit');
  for (const invalid of [undefined, '', '.', '..', '../path', 'a\\b', 'https://other.invalid', video.url])
    assert.equal(organiserEditorUrl(invalid), null);
  assert.equal(organiserEditorUrl('javascript:alert'), base + 'javascript%3Aalert/edit');
  assert.deepEqual(screen.match(/WebBrowser\.openBrowserAsync\([^)]*\)/g), ['WebBrowser.openBrowserAsync(editor)']);
  assert.match(screen, /const editor = organiserEditorUrl\(id\)/);
  assert.match(screen, /item\.unsaved \? \([\s\S]*?Save gallery changes first[\s\S]*?\) : \([\s\S]*?Sign in on the website[\s\S]*?Open organiser website/);
});

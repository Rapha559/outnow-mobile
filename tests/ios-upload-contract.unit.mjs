import { Buffer } from 'node:buffer';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import test from 'node:test';
import { secureMobileMediaReady } from '../src/lib/mobile-release-capabilities.ts';

// Exercise the actual picker -> signature -> multipart -> completion path without
// a device, credentials, provider traffic or a native module in the Node runner.
const origin = 'https://www.outnowtickets.com';
const id = '11111111-1111-4111-8111-111111111111';
const other = '22222222-2222-4222-8222-222222222222';
const mediaUrl = resource => origin + '/api/moderation/media/' + resource + '/upload/' + id;
const session = 'synthetic-owner';
const code = readFileSync(new URL('../src/lib/event-image-upload.ts', import.meta.url), 'utf8');
const body = stripTypeScriptTypes(code.replace(/^import .*;$/gm, '')).replace(/^export /gm, '');
const wrapper = `export default function create({API_BASE, apiRequest, secureMobileMediaReady, ImagePicker, File, FormData, expoFetch}) {
  ${body}
  return { pickAndUploadEventImage, pickAndUploadEventMedia };
}`;
const { default: create } = await import('data:text/javascript;base64,' + Buffer.from(wrapper).toString('base64'));

function intent(resource) {
  return {
    success: true, type: 'authenticated', resourceType: resource, uploadPolicyVersion: 4,
    mediaId: id, publicId: id, folder: 'eventix/quarantine', cloudName: 'dxpixydp',
    apiKey: '12345', signature: 'a'.repeat(resource === 'image' ? 40 : 64), timestamp: 1780000000,
    moderation: resource === 'image' ? 'perception_point|aws_rek' : 'perception_point|aws_rek_video',
    allowedFormats: resource === 'image' ? 'jpg,jpeg,png,webp' : 'mp4,webm,mov',
    overwrite: false, unique_filename: true, use_filename: false,
  };
}

function fixture(resource, {
  signed = intent(resource), completed = { status: 'QUARANTINED', url: mediaUrl(resource) },
  providerOK = true, providerData = { secure_url: 'https://fixture.invalid/never-display-this' },
  capability = true, selectedType = resource, canceled = false,
} = {}) {
  const calls = [];
  const pickers = [];
  const fields = new Map();
  const native = create({
    API_BASE: origin, secureMobileMediaReady,
    ImagePicker: {
      VideoExportPreset: { H264_1920x1080: 1 },
      async launchImageLibraryAsync(options) {
        calls.push('picker');
        pickers.push(options.mediaTypes);
        return { canceled, assets: [{ uri: 'file:///selected', type: selectedType, fileSize: 42 }] };
      },
    },
    File: class { constructor(uri) { assert.equal(uri, 'file:///selected'); calls.push('file'); } },
    FormData: class { append(name, value) { assert.equal(fields.has(name), false); fields.set(name, value); } },
    async apiRequest(path, options, token) {
      if (path === '/api/mobile/release-capabilities') {
        calls.push('capability');
        assert.equal(token, undefined);
        return { contractVersion: 1, backendRevision: 'IOS_MODERN', modernApi: { available: true },
          media: { legacyUploadAvailable: false, secureUpload: { available: capability, policyVersion: 4, completionAvailable: true } } };
      }
      assert.equal(token, session);
      assert.equal(options.method, 'POST');
      if (path === '/api/mobile/promoter/upload/signature') {
        calls.push('signature');
        assert.deepEqual(JSON.parse(options.body), { resourceType: resource, uploadPolicyVersion: 4 });
        return signed;
      }
      calls.push('complete');
      assert.equal(path, '/api/mobile/promoter/upload/complete');
      assert.deepEqual(JSON.parse(options.body), { mediaId: id });
      return completed;
    },
    async expoFetch(url, options) {
      calls.push('provider');
      assert.equal(url, 'https://api.cloudinary.com/v1_1/dxpixydp/' + resource + '/upload');
      assert.equal(options.method, 'POST');
      assert.equal(options.headers, undefined);
      assert.equal([...fields.values()].includes(session), false);
      return { ok: providerOK, json: async () => providerData };
    },
  });
  return { calls, fields, pickers, gallery: only => native.pickAndUploadEventMedia(session, only), upload: () => resource === 'image'
    ? native.pickAndUploadEventImage(session) : native.pickAndUploadEventMedia(session) };
}

test('locked capabilities prevent the picker and all upload work',async () => {
  const f = fixture('image',{ capability: false });
  await assert.rejects(f.upload(), /not available/);
  assert.deepEqual(f.calls, ['capability']);
});

for (const resource of ['image','video']) {
  test(resource + ' replacement restricts the picker and refuses mismatches before signature or upload',async () => {
    const only = resource.toUpperCase();
    const matching = fixture(resource);
    const result = await matching.gallery(only);
    assert.deepEqual(matching.pickers, [[resource + 's']]);
    assert.equal(result.type, only);
    for (const selectedType of [resource === 'image' ? 'video' : 'image', null, 'livePhoto']) {
      const f = fixture(resource,{selectedType});
      await assert.rejects(f.gallery(only), /Choose a/);
      assert.deepEqual(f.calls,['capability','picker']);
    }
    const cancel = fixture(resource,{ canceled: true });
    assert.equal(await cancel.gallery(only), null);
    assert.deepEqual(cancel.calls, ['capability','picker']);
  });
  test(resource + ' uploads only the signed private intent and returns the canonical completion', async () => {
    for (const status of ['QUARANTINED','APPROVED']) {
      const f = fixture(resource, { completed: { status, url: mediaUrl(resource) } });
      const result = await f.upload();
      assert.equal(result.url, mediaUrl(resource));
      assert.equal(result.type, resource.toUpperCase());
      assert.deepEqual(f.calls, ['capability','picker','signature','file','provider','complete']);
      const signed = intent(resource);
      assert.ok(f.fields.has('file'));
      f.fields.delete('file');
      assert.deepEqual(Object.fromEntries(f.fields), {
        type: 'authenticated', api_key: signed.apiKey, timestamp: String(signed.timestamp),
        signature: signed.signature, folder: signed.folder, public_id: id,
        allowed_formats: signed.allowedFormats, moderation: signed.moderation,
        overwrite: 'false', unique_filename: 'true', use_filename: 'false',
      });
    }
  });
  test(resource + ' rejects incomplete or mismatched signatures before opening the file', async () => {
    const good = intent(resource);
    const otherResource = intent(resource === 'image' ? 'video' : 'image');
    const changes = [
      ...Object.keys(good).map(key => ({ [key]: undefined })),
      { success: false }, { type: 'upload' }, { uploadPolicyVersion: '4' },
      { resourceType: otherResource.resourceType }, { cloudName: 'another-cloud' },
      { folder: 'eventix/events' }, { publicId: other }, { mediaId: other },
      { publicId: 'invalid', mediaId: 'invalid' }, { unique_filename: false },
      { overwrite: true }, { overwrite: 'false' }, { use_filename: true },
      { moderation: otherResource.moderation }, { moderation: 'perception_point' },
      { allowedFormats: good.allowedFormats + ',svg' }, { apiKey: ' ' }, { signature: 'invalid' },
      { timestamp: -1 }, { timestamp: '1780000000' }, { timestamp: 0.5 },
    ];
    for (const signed of [null, [], ...changes.map(change => ({ ...good, ...change }))]) {
      const f = fixture(resource,{signed});
      await assert.rejects(f.upload(), /Automated media safety/);
      assert.deepEqual(f.calls, ['capability','picker','signature']);
    }
  });
  test(resource + ' rejects mismatched completion identities, origins and lifecycle states', async () => {
    const url = mediaUrl(resource);
    const urls = [url.replace(id, other), url.replace('https:', 'http:'), url + '?x=1', url + '#x',
      url + '/extra', mediaUrl(resource === 'image' ? 'video' : 'image'),
      url.replace(origin,'https://fixture.invalid'), 'https://res.cloudinary.com/fixture/image/upload/x'];
    for (const completed of [null, [], {}, {url}, {url,status:'REJECTED'}, {url,status:'PENDING'},
      ...urls.map(url => ({url,status:'QUARANTINED'}))]) {
      const f = fixture(resource,{completed});
      await assert.rejects(f.upload(), /verify the private upload/);
      assert.equal(f.calls.at(-1), 'complete');
    }
  });
}
test('unrestricted gallery offers both resource types and rejects unidentified native results', async () => {
  const f = fixture('image', { selectedType: null });
  await assert.rejects(f.gallery(), /supported photo or video/);
  assert.deepEqual(f.pickers, [['images','videos']]);
  assert.deepEqual(f.calls, ['capability','picker']);
});
test('provider failure cannot trigger completion or echo signed parameters to the user', async () => {
  for (const options of [
    {providerOK:false,providerData:{error:{message:'synthetic provider detail'}}},
    {providerData:null}, {providerData:{secure_url:true}}, {providerData:{secure_url:'http://fixture.invalid'}},
  ]) {
    const f = fixture('image',options);
    await assert.rejects(f.upload(), { message: 'Unable to upload the selected image.' });
    assert.equal(f.calls.at(-1),'provider');
  }
});

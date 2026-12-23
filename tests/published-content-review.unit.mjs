import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {isPrivateMediaUrl,privateMediaSource} from '../src/lib/private-media-source.ts';
import {contentReviewStatusMessage} from '../src/lib/content-review-status.ts';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('review states never present pending or rejected content as published',()=>{
  assert.match(contentReviewStatusMessage({id:'1',status:'PENDING'}),/Awaiting moderation.*previously approved/);
  assert.match(contentReviewStatusMessage({id:'1',status:'REJECTED',decisionNote:'Reason for rejection'}),/rejected.*Reason for rejection/);
  assert.match(contentReviewStatusMessage({id:'1',status:'APPROVED'}),/approved/);
  assert.equal(contentReviewStatusMessage(null),'');
});
test('native uploader includes server signed immutable upload fields',()=>{
  const s=read('src/lib/event-image-upload.ts');
  assert.match(s,/uploadPolicyVersion: 4/);
  for(const key of ['type','moderation','allowed_formats','overwrite','unique_filename','use_filename'])assert.ok(s.includes("formData.append('"+key+"'"));
});
test('cover image editor displays server-returned approved image, not uploaded pending URL',()=>{
  const s=read('src/app/promoter/event/[id]/edit.tsx');
  assert.match(s,/setImage\(result.image\|\|''\)/);
  assert.ok(!s.includes('setImage(uploaded.url)'));
});

test('native private media authorization is restricted to the exact OutNow origin and immutable path',()=>{
  const base='https://www.outnowtickets.com',id='11111111-1111-4111-8111-111111111111',url=base+'/api/moderation/media/image/upload/'+id;
  assert.equal(isPrivateMediaUrl(url,base),true);
  assert.deepEqual(privateMediaSource(url,'synthetic-token',base),{uri:url,headers:{Authorization:'Bearer synthetic-token'}});
  for(const foreign of [url.replace('www.outnowtickets.com','attacker.invalid'),url+'?x=1',url.replace('https:','http:'),base+'/other/'+id])
    assert.deepEqual(privateMediaSource(foreign,'synthetic-token',base),{uri:foreign});
  assert.deepEqual(privateMediaSource(url,null,base),{uri:url});
  const uploader=read('src/lib/event-image-upload.ts');assert.match(uploader,/\/api\/mobile\/promoter\/upload\/complete/);assert.match(uploader,/url: verified.url/);assert.doesNotMatch(uploader,/url: data.secure_url/);
});

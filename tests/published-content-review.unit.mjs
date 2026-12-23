import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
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
  assert.match(s,/uploadPolicyVersion: 2/);
  for(const key of ['allowed_formats','overwrite','unique_filename','use_filename'])assert.ok(s.includes("formData.append('"+key+"'"));
});
test('cover image editor displays server-returned approved image, not uploaded pending URL',()=>{
  const s=read('src/app/promoter/event/[id]/edit.tsx');
  assert.match(s,/setImage\(result.image\|\|''\)/);
  assert.ok(!s.includes('setImage(uploaded.url)'));
});

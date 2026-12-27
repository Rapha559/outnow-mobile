import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import ts from 'typescript';
import * as tools from '../src/lib/payout-tools.ts';

const at = '2026-01-15T10:00:00Z';
const sample = {
  payoutId: 'sample', revision: 3, amount: '22.50', paidAt: at, updatedAt: at,
  status: 'REQUESTED', actions: ['UPLOAD'], message: 'Please provide a redacted bank confirmation.',
  history: [
    { action: 'CLAIM', at, note: 'Internal note' },
    { action: 'DOWNLOAD', at, note: 'Internal inspection' },
    { action: 'REQUEST', at, note: 'Requested evidence' },
  ],
};
const reports = (overrides = {}, uploadsEnabled = true) => tools.parseReports({
  reportable: ['sample', 'another'], cases: [{ ...sample, ...overrides }], uploadsEnabled,
});
const pdf = new TextEncoder().encode('%PDF-1.4\nFictional document\n%%EOF');
const filename = 'OutNow-Payout-ON-1234567890ABCDEF1234.pdf';
const pdfHeaders = { 'content-type': 'application/pdf', 'content-disposition': 'attachment; filename="' + filename + '"' };

test('open and resolved cases suppress duplicate reports, staff notes and inspection events', () => {
  const page = reports();
  assert.deepEqual([...page.reportable], ['another']);
  assert.equal(page.cases.get('sample').canUpload, true);
  assert.deepEqual(page.cases.get('sample').history.map(item => item.note), [null, 'Requested evidence']);
  for (const status of ['REPORTED','INVESTIGATING','SUBMITTED','REVIEW','RESOLVED']) {
    const result = reports({ status });
    assert.equal(result.reportable.has('sample'), false);
    assert.equal(result.cases.get('sample').canUpload, false);
  }
  assert.equal(reports({actions:[]}).cases.get('sample').canUpload, false);
  assert.equal(reports({}, false).cases.get('sample').canUpload, false);
});
test('unknown responses cannot grant permissions or imply a current match', () => {
  for (const invalid of [null, {}, { available: [null] }, { available: ['../bad'] }]) {
    assert.throws(() => tools.parseConfirmations(invalid));
  }
  for (const invalid of [{ revision: 0 }, { revision: 1.5 }, { status: 'UNKNOWN' }, { status: 'constructor' }, { amount: 'NaN' }]) {
    assert.throws(() => reports(invalid));
  }
  assert.deepEqual([...tools.parseConfirmations({available:['matched']})], ['matched']);
});
test('size and file checks reject HTML, oversized files and non-confirmation attachments', () => {
  assert.equal(tools.evidenceType(pdf), 'application/pdf');
  assert.equal(tools.evidenceType(Uint8Array.of(255,216,255,...pdf)), 'image/jpeg');
  assert.equal(tools.evidenceType(Uint8Array.of(137,80,78,71,13,10,26,10,...pdf)), 'image/png');
  const large = new Uint8Array(tools.evidenceLimit + 1);
  large.set(pdf);
  assert.equal(tools.evidenceType(large), null);
  assert.equal(tools.evidenceType(large.subarray(0, tools.evidenceLimit)), 'application/pdf');
  assert.equal(tools.evidenceType(new Uint8Array(20)), null);
  assert.equal(tools.confirmationFile(new Headers(pdfHeaders), pdf), filename);
  assert.throws(() => tools.confirmationFile(new Headers(pdfHeaders), new Uint8Array(20)));
  assert.throws(() => tools.confirmationFile(new Headers({...pdfHeaders,'content-disposition':'attachment; filename="../file.pdf"'}),pdf));
});

// Run the same transport with synthetic native adapters. No network, device access or real files.
const compiled = ts.transpileModule(readFileSync(new URL('../src/lib/payout-documents.ts', import.meta.url),'utf8'),
  {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
function harness({ os = 'ios', approve = true, handle = () => Response.json({ok:true}), cancelPicker = false } = {}) {
  const requests = [], deleted = [], shared = [];
  const session = new AbortController();
  class File {
    constructor(path, name) { this.uri = path + '/' + name; this.name = name; this.size = pdf.length; this.exists = true; }
    static async pickFileAsync(){ return cancelPicker ? {canceled:true} : {canceled:false,result:new File('picker','fictional.pdf')}; }
    async arrayBuffer(){ return pdf.slice().buffer; }
    create() {}
    async write(value) { assert.deepEqual(value, pdf); }
    async delete(){ deleted.push(this.uri); }
  }
  const modules = {
    '@/lib/api':{API_BASE:'https://example.invalid'}, '@/lib/payout-tools':tools,
    'expo/fetch':{fetch:async(url,options)=>{
      assert.equal(options.credentials,'omit');
      assert.equal(options.redirect,'error');
      assert.equal(options.headers.Authorization,'Bearer synthetic');
      requests.push({url,...options, body:options.body?.slice()});
      return handle();
    }},
    'react-native':{Platform:{OS:os},Alert:{alert:(_title,_detail,choices)=>choices[approve?1:0].onPress()}},
    'expo-file-system':{File,Paths:{cache:'cache'}},
    'expo-sharing':{isAvailableAsync:async()=>true,shareAsync:async uri=>shared.push(uri)},
  };
  const exports = {};
  new Function('exports','require',compiled)(exports, name => modules[name]);
  return { client:exports.payoutDocuments('synthetic',session.signal),requests,shared,deleted,session };
}
test('cancelled reports, expired screens and unavailable uploads never submit', async () => {
  const h = harness({approve:false});
  assert.equal(await h.client.report('sample','£22.50'),false);
  assert.equal(await h.client.upload(reports().cases.get('sample')),false);
  assert.equal(h.requests.length,0);
  const active = harness({cancelPicker:true});
  assert.equal(await active.client.upload(reports().cases.get('sample')),false);
  assert.equal(await active.client.upload(reports({},false).cases.get('sample')),false);
  active.session.abort();
  await assert.rejects(active.client.report('sample','£22.50'));
  assert.equal(active.requests.length,0);
});
test('reports use the current payout and do not retry a lost confirmation', async () => {
  const h = harness({handle:()=>{throw Error('lost connection');}});
  await assert.rejects(h.client.report('sample','£22.50'));
  assert.equal(h.requests.length,1);
  assert.deepEqual(JSON.parse(h.requests[0].body),{action:'REPORT',payoutId:'sample',revision:0});
  assert.equal(h.requests[0].url,'https://example.invalid/api/mobile/promoter/gbp-payout-support');
});
for (const os of ['android', 'ios']) {
  test(os + ' evidence uses the requested revision and never deletes the Android source', async () => {
    const h = harness({os});
    assert.equal(await h.client.upload(reports().cases.get('sample')),true);
    assert.equal(h.requests.length,1);
    const req = h.requests[0];
    assert.equal(req.headers['X-Revision'],'3');
    assert.equal(req.headers['X-Payout-Id'],'sample');
    assert.equal(req.headers['Content-Type'],'application/pdf');
    assert.deepEqual(req.body,pdf);
    assert.deepEqual(h.deleted, os === 'ios' ? ['picker/fictional.pdf'] : []);
  });
  test(os + ' shares only a validated confirmation and clears its temporary copy', async () => {
    const h = harness({os,handle:()=>new Response(pdf,{headers:pdfHeaders})});
    await h.client.share('sample');
    assert.equal(h.requests[0].headers['X-Confirmation-Action'],'download');
    assert.equal(h.requests[0].headers['X-Payout-Id'],'sample');
    assert.equal(h.shared.length,1);
    assert.deepEqual(h.deleted,h.shared);
    const invalid = harness({os,handle:()=>new Response('sign in')});
    await assert.rejects(invalid.client.share('sample'));
    assert.equal(invalid.shared.length,0);
  });
}

test('UK promoter dashboard links to a separate history screen with no payment actions', () => {
  const source = name => readFileSync(new URL('../src/app/promoter/' + name + '.tsx', import.meta.url), 'utf8');
  assert.match(source('dashboard'), /country === 'GB' && data\.promoter\.currency === 'GBP' &&\s*<Tool [^>]*route="\/promoter\/payout-reports"/);
  const page = source('payout-reports');
  assert.match(page, /user\?\.role !== 'PROMOTER'/);
  assert.match(page, /result\.country !== 'GB' \|\| result\.currency !== 'GBP'/);
  assert.match(page, /'\/api\/mobile\/promoter\/payouts',\s*\{\s*method: 'GET'/);
  assert.doesNotMatch(page, /instant-payout|\/stripe|\/admin\/|method: 'POST'/);
});

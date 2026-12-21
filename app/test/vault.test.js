'use strict';
const test=require('node:test'), assert=require('node:assert/strict');
const vm=require('node:vm'), fs=require('node:fs');
function launch(storage){
  const elements={};
  const get=id=>elements[id]??={showModal(){},close(){},focus(){}};
  const c=vm.createContext({localStorage:storage,document:{getElementById:get},window:{crypto:require('node:crypto').webcrypto,addEventListener(){}},
    location:{reload(){}},crypto:require('node:crypto').webcrypto,TextEncoder,TextDecoder,atob,btoa,
    navigator:{locks:{request:(_,fn)=>fn()}},SAVE_KEY:'session',PROFILE_META_KEY:'meta'});
  const vault=vm.runInContext(fs.readFileSync(require.resolve('../state/vault.js'),'utf8')+'\nprofileVault',c);
  let started=false;
  vault.start(()=>{started=true});
  return {vault,get,started:()=>started,submit:async password=>{
    get('vaultPassword').value=get('vaultRepeat').value=password;
    get('vaultHint').value='Tên quán quen';
    await get('vaultOk').onclick();
  }};
}
test('Vault migrates only app records, authenticates unlock and encrypts new writes and backups',async()=>{
  const store=Object.assign(Object.create({
    getItem(k){return this[k]??null},setItem(k,v){this[k]=v},removeItem(k){delete this[k]}
  }),{session:'private',meta:'private','session_backup_before_v7':'private','lifehorizon.profiles.v1.draft/a':'private',other:'keep'});
  const a=launch(store), password='local123';
  a.get('vaultToggle').onclick();await a.submit(password);
  assert.ok(a.vault.enabled);
  assert.equal(store.other,'keep');
  a.vault.storage().setItem('session','private change');
  await a.vault.flush();
  assert.ok(!JSON.stringify(store).includes('private'));
  const b=launch(store);
  assert.match(b.get('vaultHintText').textContent,/Tên quán quen/);
  await b.submit('incorrect');
  assert.ok(!b.started());
  await b.submit(password);
  assert.ok(b.started());
  assert.equal(b.vault.storage().getItem('session'),'private change');
  assert.equal(b.vault.storage().getItem('lifehorizon.profiles.v1.draft/a'),'private');
  const box=await b.vault.backup('private backup');
  assert.ok(!JSON.stringify(box).includes('private'));
  let result;
  b.vault.read(JSON.stringify(box),v=>result=v);
  await b.submit(password);
  assert.equal(result,'private backup');
  box.data=(box.data[0]==='A'?'B':'A')+box.data.slice(1);
  b.vault.read(JSON.stringify(box),()=>{result='bad'});
  await b.submit(password);
  assert.equal(result,'private backup');
  b.get('vaultDisable').onclick();
  await b.submit('incorrect');
  assert.ok(b.vault.enabled);
  await b.submit(password);
  assert.equal(b.vault.enabled,false);
  assert.equal(store['lifehorizon.vault.v1'],undefined);
  assert.equal(store.session,'private change');
});

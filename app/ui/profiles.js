'use strict';
/* [ui/profiles.js] Quản lý hồ sơ (profile) — mỗi hồ sơ là MỘT file JSON trong thư mục profiles
   (dịch vụ local app/server.js). Thanh hồ sơ phía trên 7 tab gọn: chọn hồ sơ / Lưu / Lưu thành bản
   mới / Quản lý + trạng thái "đã lưu / có thay đổi chưa lưu / không lưu được". Dialog Quản lý (đợt 30
   — rộng co theo màn hình) chỉ còn ＋ Hồ sơ mới + Nhập JSON phía trên; mọi thao tác theo hồ sơ nằm
   TRÊN TỪNG HÀNG: Mở · Xuất (tải JSON của đúng hồ sơ đó) · Đổi tên · Nhân bản · Xóa → _trash;
   hồ sơ đang mở tô sáng kèm chip; offline (không dịch vụ — LUÔN vậy trên bản web Cloudflare Pages)
   vẫn mở được Quản lý để Nhập JSON / Xuất bản đang hiển thị (Lưu/Lưu thành bản mới bị khóa).
   Bản nháp tự lưu vào profiles/_draft/<id>.json (trì hoãn 1,2s sau mỗi lần refresh) — khi mở lại
   hồ sơ có bản nháp mới hơn file thì báo phục hồi.
   Xung đột ghi: PUT kèm ?rev=<revision>; server trả 409 khi file đã bị sửa từ ngoài → hỏi ghi đè.
   Nạp giữa ui/results.js và ui/app.js; app.js gọi profileBarInit() cuối boot.
   ĐỌC: state, NOW, defaultState, stateSignature (app.js đặt sau mỗi refresh — đã loại trường
   thuần-xem qua stateSig, ui/common.js), lastRiskSignature (results.js). GHI: state (qua
   migrateState khi mở/nhập), localStorage CHỈ qua persist.js
   (getOpenProfileMeta/setOpenProfileMeta/resetRescueFlags). Không đụng localStorage trực tiếp. */

var prService = null;        /* {dir} khi dịch vụ hồ sơ trả lời được; null = offline (file:// hoặc server tĩnh) */
var prList = [];             /* danh sách entry từ GET /api/profiles */
var prOpen = null;           /* hồ sơ đang mở: {file,id,name,description,revision,createdAt,savedAt} */
var prSavedSignature = '';   /* signature state tại lần mở/lưu file gần nhất (so với stateSignature) */
var prBaselinePending = false; /* chốt baseline ngay sau lần refresh đầu tiên sau khi mở */
var prRiskRun = null;        /* kết quả kiểm tra rủi ro gần nhất của cấu hình hiện tại (kèm sig) */
var prPendingCfYear = null;  /* khóa cfYear cũ nay là năm đang mở ở bảng năm Tab 7 */
var prDraftTimer = null, prDraftBanner = null, prLastSaveError = '', prOfflineImported = '';
/* Dòng "✓ Đã lưu" chỉ hiện vài giây sau khi bấm Lưu rồi tự ẩn — không thường trực (yêu cầu 04/10:
   thanh trạng thái chỉ cần báo "có thay đổi chưa lưu"; trạng thái khớp file để trống cho sạch). */
var prSavedFlashUntil = 0, prSavedFlashTimer = null;

/* ===== Gọi API của app/server.js — fetch tương đối; lỗi trả Error (status, conflict) ===== */
function prApi(method, path, body){
  if(prService && prService.browser) return browserProfileRequest(method,path,body);
  if(typeof fetch !== 'function') return Promise.reject(new Error('Trình duyệt không có fetch'));
  var headers = {'Accept':'application/json'};   /* đợt 101 — nói trước app chỉ nhận JSON */
  if(body !== undefined) headers['Content-Type'] = 'application/json';
  return fetch(path, {
    method: method,
    headers: headers,
    body: body !== undefined ? String(body) : undefined
  }).then(function(r){
    return r.text().then(function(t){
      var o = null; try{ o = t ? JSON.parse(t) : null; }catch(e){}
      if(!r.ok){
        var err = new Error((o && o.error) || ('Lỗi ' + r.status + ' từ dịch vụ hồ sơ'));
        err.status = r.status; err.conflict = o && o.conflict; throw err;
      }
      /* Đợt 101 — 200 nhưng thân KHÔNG phải JSON = không phải dịch vụ hồ sơ. Bản web trên Cloudflare Pages
         trả index.html (200) cho mọi đường dẫn lạ, kể cả /api/*: trả về {} (như trước) khiến app tưởng
         "có dịch vụ, thư mục trống" → bấm Lưu bị "Lỗi 405". Ném lỗi để nơi gọi rơi về chế độ offline. */
      if(!o || typeof o !== 'object'){
        var es = new Error('Máy chủ không có dịch vụ hồ sơ.'); es.notService = true; throw es;
      }
      return o;
    });
  });
}
/* Đợt 101 — chỉ coi là "có dịch vụ hồ sơ" khi /api/profiles trả ĐÚNG DẠNG {dir, profiles:[…]}. */
function prServiceList(r){
  return r && Array.isArray(r.profiles) ? { dir:r.dir, list:r.profiles } : null;
}
function prTime(iso){
  if(!iso) return '—';
  var d = new Date(iso); if(isNaN(d)) return '—';
  return ('0'+d.getDate()).slice(-2)+'/'+('0'+(d.getMonth()+1)).slice(-2)+' '+('0'+d.getHours()).slice(-2)+':'+('0'+d.getMinutes()).slice(-2);
}
/* Ghi MỚI một file hồ sơ (?create=1). Trúng 409 "đã có file" (id trùng — hiếm: cùng tên, cùng phút,
   cùng hex) thì sinh id khác và thử lại tối đa 3 lần thay vì báo lỗi người dùng (đợt 12). */
function prPutCreate(payload, attempt){
  attempt = attempt || 0;
  return prApi('PUT', '/api/profiles/file/'+encodeURIComponent(payload.id+'.json')+'?create=1', JSON.stringify(payload))
    .catch(function(e){
      if(e.status === 409 && attempt < 3){ payload.id = newProfileId(payload.name || payload.id); return prPutCreate(payload, attempt + 1); }
      throw e;
    });
}
function prDirty(){ return stateSignature !== prSavedSignature; }

/* ===== Trạng thái xem (viewState): tab đang mở + năm đang mở trong bảng năm Tab 7.
   activePerson nằm trong state để lưu vào file (mở hồ sơ trả về đúng tab con người đã mở)
   nhưng ĐÃ LOẠI khỏi chữ ký dirty — stateSig (ui/common.js, đợt 89). ===== */
function prCaptureViewState(){
  var act = document.querySelector('nav button.active');
  return { tab: act ? act.dataset.tab : 't1', cfYear: openYearActionYear||prPendingCfYear||null };
}
function prActivateTab(tab){
  /* navSetTab (ui/app.js) còn đồng bộ dropdown chọn tab trên màn hẹp */
  if(typeof navSetTab === 'function'){ navSetTab(tab); return; }
  var b = document.querySelector('nav button[data-tab="'+tab+'"]');
  if(!b) return;
  document.querySelectorAll('nav button').forEach(function(x){ x.classList.remove('active'); });
  document.querySelectorAll('.tab').forEach(function(x){ x.classList.remove('active'); });
  b.classList.add('active');
  var sec = $(b.dataset.tab); if(sec) sec.classList.add('active');
}

/* Đổi dữ liệu đang chạy sang một profile/bản nháp: migrate trên bản sao, NOW theo tháng gốc mới,
   gỡ cờ lỗi lưu cũ, XÓA cache vẽ danh sách (handler cũ đóng danh tính đối tượng của state cũ) rồi
   vẽ lại toàn bộ. refresh() cuối sẽ gọi profileAfterRefresh → chốt baseline "đã khớp file".
   baseline=false (phục hồi bản nháp): dữ liệu phục hồi KHÁC file nên phải hiện "chưa lưu". */
function prApplyState(p, baseline){
  clearTimeout(prDraftTimer);
  migrationMessages.length = 0;
  if(typeof riskWorker!=='undefined'&&riskWorker)stopRisk();
  savedOpenId = null;   /* đợt 88: state vừa thay chắc chắn thuộc hồ sơ đang mở/nháp — gỡ cờ ghép lệch từ boot */
  state = migrateState(JSON.parse(JSON.stringify(p.state)));
  if(isFinite(state.startMonth)) NOW = state.startMonth;
  resetRescueFlags();
  lastRiskSignature = '';
  prInvalidateRenderCaches();
  openYearActionYear = null;
  prPendingCfYear = (p.viewState && p.viewState.cfYear) ? String(p.viewState.cfYear) : null;
  if(p.viewState && p.viewState.tab) prActivateTab(p.viewState.tab);
  prBaselinePending = baseline !== false;
  if(baseline === false) prSavedSignature = '';
  prSavedFlashUntil = 0;   /* mở/đổi hồ sơ: không mang theo dòng "đã lưu" của hồ sơ trước */
  writeInputs();
  seedMoneyGood(document);
  refresh();
}
/* Handler danh sách đóng danh tính ĐỐI TƯỢNG state lúc gắn — profile mới có đối tượng mới nên
   mọi cache "__html" phải bị gỡ để refresh dựng lại handler với đối tượng của hồ sơ vừa mở. */
function prInvalidateRenderCaches(){
  document.querySelectorAll('main *').forEach(function(el){
    if('__html' in el){ delete el.__html; }
  });
}

/* ===== Hook từ refresh() (app.js) — chạy sau mỗi lần vẽ + lưu localStorage ===== */
function profileAfterRefresh(){
  if(prBaselinePending){ prBaselinePending = false; prSavedSignature = stateSignature; }
  if(prPendingCfYear && $('t7').classList.contains('active')){
    if(typeof setYearActionOpen === 'function')setYearActionOpen(prPendingCfYear);
    prPendingCfYear = null;
  }
  prRenderBar();
  if(prOpen && prService && prDirty()){
    /* Chỉ ghi bản nháp khi CÓ thay đổi chưa lưu — trạng thái khớp file thì nháp chỉ gây nhiễu */
    clearTimeout(prDraftTimer);
    prDraftTimer = setTimeout(prSaveDraft, 1200);
  }
  /* Nháp cũ còn treo (khác dữ liệu) trong khi dữ liệu đã khớp file → là rác của phiên cũ: gỡ luôn */
  if(prOpen && prService && !prDirty() && prDraftBanner){
    prDeleteDraftQuiet();
    prRenderBar();
  }
}
/* Hook từ results.js sau khi kiểm tra rủi ro xong — seed ghi lại chỉ để nhận diện/tái hiện lượt cũ.
   sig = băm ngắn của signature cấu hình lúc chạy: cấu hình đổi thì kết quả cũ bị coi là hết hiệu lực,
   không lưu kèm hồ sơ nữa (so khớp bằng cùng hàm băm, không nhúng cả state vào file). */
function prSigHash(s){
  var h = 5381;
  for(var i = 0; i < s.length; i++){ h = ((h << 5) + h + s.charCodeAt(i)) >>> 0; }
  return 'h' + h.toString(16);
}
function profileNoteRiskRun(r, seed){
  prRiskRun = { at:new Date().toISOString(), modelVersion:MODEL_VERSION, strategyVersion:STRATEGY_ENGINE_VERSION, sig:prSigHash(stateSignature),
    n:r.n, p10:r.p10, p50:r.p50, p90:r.p90, runOutRate:r.runOutRate,
    medianRunOutAge:r.medianRunOutAge, avgShortfall:r.avgShortfall, detail:r.detail, seed:seed==null?null:seed };
}
function prRiskRunUsable(){ return prRiskRun && prRiskRun.detail && prRiskRun.modelVersion===MODEL_VERSION && prRiskRun.strategyVersion===STRATEGY_ENGINE_VERSION && prRiskRun.sig === prSigHash(stateSignature) ? prRiskRun : null; }

/* ===== Bản nháp tự động (server-side, theo id hồ sơ đang mở) ===== */
function prSaveDraft(){
  if(!prOpen || !prService) return;
  var payload = { id:prOpen.id, name:prOpen.name, savedAt:new Date().toISOString(),
    state:state, viewState:prCaptureViewState() };
  prApi('PUT', '/api/draft/'+encodeURIComponent(prOpen.id), JSON.stringify(payload))
    .catch(function(){ /* bản nháp là tiện ích — lỗi im lặng, file chính vẫn là nơi lưu thật */ });
}
function prDeleteDraftQuiet(){
  if(prOpen && prService) prApi('DELETE','/api/draft/'+encodeURIComponent(prOpen.id)).catch(function(){});
  prDraftBanner = null;
}
function prCheckDraft(){
  if(!prOpen || !prService){ prDraftBanner = null; prRenderBar(); return; }
  prApi('GET','/api/draft/'+encodeURIComponent(prOpen.id)).then(function(d){
    /* Chỉ báo nháp khi dữ liệu đang chạy KHỚP file (nghĩa là bản nháp giữ việc chưa lưu mà
       localStorage đã mất). Đang dirty thì localStorage luôn mới bằng hoặc mới hơn nháp (nháp được
       ghi sau localStorage 1,2s) — đưa nháp ra chỉ khiến người dùng lùi dữ liệu. */
    var cleanNow = !prDirty();
    var newer = d && d.state && d.savedAt &&
      (!prOpen.savedAt || Date.parse(d.savedAt) > Date.parse(prOpen.savedAt) - 500);
    var differs = d && d.state && stateSig(d.state) !== stateSig(state);   /* đợt 89 — so theo stateSig: nháp chỉ khác lựa chọn xem (activePerson) không đáng báo "phục hồi nháp" */
    prDraftBanner = (cleanNow && newer && differs) ? { savedAt:d.savedAt, state:d.state, viewState:d.viewState||null } : null;
    prRenderBar();
  }).catch(function(){ prDraftBanner = null; });
}
function prRestoreDraft(){
  var b = prDraftBanner; if(!b || !b.state) return;
  prDraftBanner = null;
  prApplyState({ state:b.state, viewState:b.viewState }, false);
}

/* ===== Danh sách + thanh trạng thái ===== */
function prRefreshList(){
  if(!prService) return Promise.resolve();
  return prApi('GET','/api/profiles').then(function(r){
    var svc = prServiceList(r);
    if(!svc) return Promise.reject(new Error('Danh sách hồ sơ không đúng dạng'));
    prService.dir = svc.dir || prService.dir;
    prList = svc.list;
    prRenderBar();
  }).catch(function(){ /* giữ danh sách cũ */ });
}
function prRenderBar(){
  var sel = $('profileSelect'), st = $('profileStatus');
  if(!sel || !st) return;
  var h = '<option value="">' + (prList.length ? '— chọn hồ sơ để mở —' : (prService ? '— chưa có hồ sơ —' : '— bản lưu trong trình duyệt —')) + '</option>';
  prList.forEach(function(e){
    h += '<option value="'+esc(e.file)+'">'+esc(e.name || e.file)+(e.ok?'':' (lỗi đọc)')+'</option>';
  });
  sel.innerHTML = h;
  sel.disabled = !prService;
  if(prOpen && prList.some(function(e){ return e.file === prOpen.file; })){ sel.value = prOpen.file; }
  var save = $('prSave'), discard = $('prDiscard');
  var dirty = !!prOpen && prDirty();
  if(save){
    save.hidden = !prService;
    save.disabled = !prService || (!!prOpen && !dirty);
  }
  if(discard) discard.disabled = !dirty;
  var html = !prService ? 'Tự lưu trong trình duyệt' :
    !prOpen ? 'Chưa lưu thành hồ sơ' :
    dirty ? '<b class="ps-dirty">● Có thay đổi chưa lưu</b>' : '<b class="ps-saved">✓ Đã lưu</b>';
  if(prLastSaveError) html = '<span class="ps-err">'+esc(prLastSaveError)+'</span>';
  var manager = $('profileManager');
  if(manager && manager.classList && manager.classList.contains('show')) prRenderManage();
  if(prDraftBanner){
    html += '<div>🕒 Có bản nháp tự lưu lúc '+prTime(prDraftBanner.savedAt)+' mới hơn file — '+
      '<button type="button" class="hbtn primary" id="prDraftRestore">Phục hồi bản nháp</button> '+
      '<button type="button" class="hbtn" id="prDraftDrop">Gỡ bản nháp</button></div>';
  }
  st.innerHTML = html;
  var dc = $('prDiscard'); if(dc) dc.onclick = function(){ prDiscardChanges(); };
  var rd = $('prDraftRestore'); if(rd) rd.onclick = function(){ prRestoreDraft(); };
  /* Đợt 101 — gỡ bản nháp là vứt phần việc dở chỉ còn trong nháp → hỏi lại trước khi gỡ */
  var dd = $('prDraftDrop'); if(dd) dd.onclick = function(){
    var banner = prDraftBanner; if(!banner) return;
    appDialog({title:'Gỡ bản nháp?', html:'Bản nháp tự lưu lúc <b>'+prTime(banner.savedAt)+'</b> sẽ bị xóa. Dữ liệu đang hiển thị không đổi.',
      okText:'Gỡ bản nháp', cancelText:'Giữ lại', danger:true})
    .then(function(ok){ if(ok){ prDeleteDraftQuiet(); prRenderBar(); } });
  };
}
/* Hủy thay đổi chưa lưu: nạp lại file hồ sơ (đường chính thức ngoài prOpenByFile — không qua
   prGuardDirty vì mục đích CHÍNH LÀ bỏ thay đổi). Xóa luôn bản nháp để banner "phục hồi nháp"
   không đưa lại đúng phần vừa hủy; không gọi prCheckDraft (GET có thể thắng DELETE — race). */
function prDiscardChanges(){
  if(!prOpen || !prService) return;
  appDialog({title:'Bỏ thay đổi chưa lưu?',
    html:'Toàn bộ thay đổi từ lần lưu cuối của <b>'+esc(prOpen.name)+'</b> sẽ bị bỏ — quay về đúng bản đang có trong file hồ sơ.',
    okText:'Bỏ thay đổi', cancelText:'Ở lại', danger:true})
  .then(function(ok){
    if(!ok) return;
    prApi('GET','/api/profiles/file/'+encodeURIComponent(prOpen.file)).then(function(p){
      prDraftBanner = null;
      prDeleteDraftQuiet();
      prRiskRun = p.lastRiskRun || null;
      prApplyState(p);
      prRenderRiskOut();
    }).catch(function(e){
      appDialog({title:'Không đọc được hồ sơ', html:esc(e.message), okText:'Đã hiểu'});
    });
  });
}

/* ===== Mở hồ sơ từ file trong thư mục ===== */
function prOpenByFile(file){
  if(!prService) return;
  if(prOpen && prOpen.file === file && !prDirty()){ prRenderBar(); return; }
  prGuardDirty(function(){
    prApi('GET','/api/profiles/file/'+encodeURIComponent(file)).then(function(p){
      var errs = profileStructuralErrors(p);
      if(errs.length){
        appDialog({title:'File hồ sơ có lỗi', html:errs.map(esc).join('<br>'), okText:'Đã hiểu'});
        return;
      }
      prOpen = { file:file, id:p.id, name:p.name, description:p.description||'', revision:p.revision||1,
        createdAt:p.createdAt||new Date().toISOString(), savedAt:p.updatedAt||null };
      setOpenProfileMeta({ file:file, id:prOpen.id, name:prOpen.name, revision:prOpen.revision, savedAt:prOpen.savedAt });
      prOfflineImported = '';
      prLastSaveError = '';
      prRiskRun = p.lastRiskRun || null;
      prApplyState(p);
      prRenderRiskOut();
      prRefreshList();
      prCheckDraft();
    }).catch(function(e){
      appDialog({title:'Không mở được hồ sơ', html:esc(e.message), okText:'Đã hiểu'});
    });
  });
}

/* ===== Khôi phục hiển thị kết quả kiểm tra rủi ro lưu kèm hồ sơ ===== */
function prRenderRiskOut(){
  var el = $('riskOut'); if(!el) return;
  if(!prRiskRun){ el.textContent=''; return; }
  if(!prRiskRunUsable()){
    el.innerHTML='Dữ liệu hoặc cách tính đã thay đổi. Bạn nên chạy lại để cập nhật kết quả.';
    return;
  }
  el.innerHTML=riskSummaryHtml(prRiskRun)+'<div class="hint">Lần kiểm tra gần nhất '+esc(prTime(prRiskRun.at))+'</div>';
}

/* ===== Lưu / Lưu thành bản mới / xung đột ===== */
function prMarkSaved(revision, savedAt){
  prOpen.revision = revision;
  prOpen.savedAt = savedAt || prOpen.savedAt;
  setOpenProfileMeta({ file:prOpen.file, id:prOpen.id, name:prOpen.name, revision:revision, savedAt:prOpen.savedAt });
  if(prService && prService.browser){ savedOpenId = prOpen.id; saveState(); }
  prSavedSignature = stateSignature;
  prLastSaveError = '';
  prSavedFlashUntil = Date.now()+5000;
  clearTimeout(prSavedFlashTimer);
  prSavedFlashTimer = setTimeout(function(){
    prSavedFlashUntil = 0;
    if(prOpen && !prDirty()) prRenderBar();
  }, 5200);
  prDeleteDraftQuiet();
  prRefreshList();
}
function prDoSave(){
  return new Promise(function(resolve){
    if(!prService){
      appDialog({title:'Bản web lưu trong trình duyệt', html:'Bản web không ghi file hồ sơ trên máy — dữ liệu đang <b>tự lưu trong trình duyệt</b> (giữ nguyên khi tắt rồi mở lại). Muốn có bản lưu riêng, bấm <b>Quản lý → Xuất JSON</b> để tải file về máy.', okText:'Đã hiểu'});
      resolve(false); return;
    }
    if(!prOpen){ prDialogSaveAs().then(resolve); return; }
    /* Đợt 88 — chặn lưu nhầm: state đang chạy gắn với openId đọc từ bản lưu lúc boot. Nếu id đó
       KHÁC hồ sơ đang mở thì dữ liệu trên màn hình là của hồ sơ khác (ghép lệch từ tab khác) —
       ghi đè sẽ phá file thật, bắt lưu thành bản mới. prApplyState gỡ cờ khi state đã gắn đúng. */
    if(typeof savedOpenId!=='undefined' && savedOpenId && savedOpenId!==prOpen.id){
      appDialog({title:'Dữ liệu đang hiển thị thuộc hồ sơ khác',
        html:'Dữ liệu trên màn hình được lưu trong trình duyệt cho hồ sơ mã <b>'+esc(savedOpenId)+'</b>, không phải <b>'+esc(prOpen.name||prOpen.file)+'</b>. Ghi đè bây giờ sẽ làm mất dữ liệu thật của hồ sơ này.',
        okText:'Lưu thành hồ sơ mới', cancelText:'Không lưu'})
      .then(function(go){ if(go) prDialogSaveAs().then(resolve); else resolve(false); });
      return;
    }
    var payload = buildProfile(prOpen, prOpen.name, prOpen.description, state, prCaptureViewState(), prRiskRunUsable(), (prOpen.revision||0)+1);
    prApi('PUT', '/api/profiles/file/'+encodeURIComponent(prOpen.file)+'?rev='+(prOpen.revision||0), JSON.stringify(payload))
    .then(function(res){ prMarkSaved(payload.revision, res.savedAt); resolve(true); })
    .catch(function(e){
      if(e.status === 409 && e.conflict){
        appDialog({title:'Hồ sơ đã bị sửa từ nơi khác',
          html:'File <b>'+esc(prOpen.file)+'</b> có lần lưu mới hơn (lúc '+prTime(e.conflict.mtime)+') so với lần bạn mở. Ghi đè lên bản trên file?',
          okText:'Ghi đè bản ngoài', cancelText:'Huỷ'})
        .then(function(over){
          if(!over){ resolve(false); return; }
          prApi('PUT', '/api/profiles/file/'+encodeURIComponent(prOpen.file)+'?force=1', JSON.stringify(payload))
          .then(function(res){ prMarkSaved(payload.revision, res.savedAt); resolve(true); })
          .catch(function(e2){ prLastSaveError = e2.message; prRenderBar(); appDialog({title:'Không lưu được hồ sơ', html:esc(e2.message), okText:'Đã hiểu'}); resolve(false); });
        });
        return;
      }
      prLastSaveError = e.message; prRenderBar();
      appDialog({title:'Không lưu được hồ sơ', html:esc(e.message), okText:'Đã hiểu'});
      resolve(false);
    });
  });
}
function prDialogSaveAs(){
  return new Promise(function(resolve){
    if(!prService){
      appDialog({title:'Bản web không ghi file hồ sơ', html:'Dữ liệu đang <b>tự lưu trong trình duyệt</b> — không cần thao tác gì thêm. Muốn tạo bản lưu riêng (sao lưu, chuyển máy), bấm <b>Quản lý → Xuất JSON</b> để tải file về máy; nạp lại bằng <b>Nhập JSON</b>.', okText:'Đã hiểu'});
      resolve(false); return;
    }
    var defName = (prOpen && ('Bản sao · '+prOpen.name).slice(0,60)) || (state.mainName && String(state.mainName).trim()) || 'Hồ sơ của tôi';
    appDialog({title:prOpen ? 'Lưu bản sao' : 'Lưu hồ sơ', html:
      '<label for="prAsName">Tên hồ sơ</label><input id="prAsName" maxlength="60" value="'+esc(defName)+'">'+
      '<label for="prAsDesc" style="margin-top:8px">Ghi chú (tùy chọn)</label><textarea id="prAsDesc" rows="2"></textarea>'+
      (prService.browser ? '<div class="hint">Lưu trên trình duyệt này. Xuất JSON để sao lưu hoặc chuyển máy.</div>' : '<div class="hint">Hồ sơ được ghi thành một file JSON trong thư mục hồ sơ.</div>'),
      okText:'Lưu hồ sơ', cancelText:'Huỷ'})
    .then(function(ok){
      if(!ok){ resolve(false); return; }
      var name = ($('prAsName') && $('prAsName').value.trim()) || 'Hồ sơ không tên';
      var desc = $('prAsDesc') ? $('prAsDesc').value : '';
      /* Đợt 12 sửa lỗi: base phải là null — truyền prOpen làm buildProfile giữ nguyên id (chính là
         tên file) của hồ sơ đang mở → server chặn "Đã có file cùng tên". Bản mới = id mới. */
      var payload = buildProfile(null, name, desc, state, prCaptureViewState(), prRiskRunUsable(), 1);
      prPutCreate(payload)
      .then(function(res){
        prOpen = { file:payload.id+'.json', id:payload.id, name:name, description:desc,
          revision:1, createdAt:payload.createdAt, savedAt:res.savedAt };
        prOfflineImported = '';
        prMarkSaved(1, res.savedAt);
        resolve(true);
      })
      .catch(function(e){
        appDialog({title:'Không lưu được hồ sơ', html:esc(e.message), okText:'Đã hiểu'});
        resolve(false);
      });
    });
  });
}
function prNew(){
  if(!prService) return;
  prGuardDirty(function(){
    appDialog({title:'Tạo hồ sơ mới',
      html:'<label for="prNewName">Tên hồ sơ</label><input id="prNewName" maxlength="60" value="Hồ sơ mới">'+
        '<label for="prNewDesc" style="margin-top:8px">Ghi chú (tùy chọn)</label><textarea id="prNewDesc" rows="2"></textarea>'+
        '<div class="hint">Hồ sơ mới bắt đầu với số liệu mẫu của LifeHorizon.</div>',
      okText:'Tạo hồ sơ', cancelText:'Huỷ'})
    .then(function(ok){
      if(!ok) return;
      var name = ($('prNewName') && $('prNewName').value.trim()) || 'Hồ sơ mới';
      var desc = $('prNewDesc') ? $('prNewDesc').value : '';
      var fresh = JSON.parse(JSON.stringify(defaultState));
      fresh.startMonth = NOW;
      fresh.lifePlan = newLifePlan(NOW);
        fresh.investmentPlan = newInvestmentPlan(NOW);
      var payload = buildProfile(null, name, desc, fresh, null, null, 1);
      prPutCreate(payload)
      .then(function(res){
        prOpen = { file:payload.id+'.json', id:payload.id, name:name, description:desc,
          revision:1, createdAt:payload.createdAt, savedAt:res.savedAt };
        setOpenProfileMeta({ file:prOpen.file, id:prOpen.id, name:name, revision:1, savedAt:res.savedAt });
        prOfflineImported = '';
        prRiskRun = null;
        prApplyState(payload);
        prRenderRiskOut();
        prRefreshList();
      })
      .catch(function(e){ appDialog({title:'Không tạo được hồ sơ', html:esc(e.message), okText:'Đã hiểu'}); });
    });
  });
}

/* ===== Chuyển hồ sơ khi còn thay đổi chưa lưu — đợt 105: MỘT hộp thoại ba lựa chọn
   (trước đây hỏi 2 lần: "Lưu và chuyển/Chưa" rồi "Bỏ thay đổi, chuyển luôn/Ở lại" — người dùng
   yêu cầu gộp: "Không chuyển" (xanh, an toàn) / "Không lưu và Chuyển" / "Lưu và Chuyển").
   Không thể lưu (chưa mở hồ sơ và không ở chế độ trình duyệt) thì ẩn nút "Lưu và Chuyển". ===== */
function prGuardDirty(then){
  if(!prDirty()){ then(); return; }
  var name = prOpen ? prOpen.name : 'dữ liệu trong trình duyệt';
  var canSave = !!prOpen || !!(prService && prService.browser);
  appDialog({title:'Có thay đổi chưa lưu',
    html:'Thay đổi đang có chưa lưu vào <b>'+esc(name)+'</b>. Chuyển luôn hay lưu trước khi chuyển?',
    cancelText:'Không chuyển', cancelPrimary:true,
    midText: canSave ? 'Không lưu và Chuyển' : 'Chưa có hồ sơ để lưu — chuyển luôn',
    okText: canSave ? 'Lưu và Chuyển' : null})
  .then(function(what){
    if(what === true){ prDoSave().then(function(ok){ if(ok) then(); }); return; }
    if(what === 'mid'){ then(); return; }
    /* false = "Không chuyển" — ở lại trang hiện tại, không đổi gì */
  });
}

/* ===== Màn hình Quản lý: mở / xuất / đổi tên / nhân bản / xóa (→ _trash) theo TỪNG HÀNG;
   phía trên chỉ còn ＋ Hồ sơ mới + Nhập JSON (đợt 30 — bỏ "Xuất JSON"/"Xóa hồ sơ đang mở" khỏi
   thanh công cụ vì mỗi hàng đã có nút Xuất/Xóa riêng; offline vẫn Nhập + Xuất bản đang hiển thị). ===== */
function prManage(){
  var manager = $('profileManager');
  prRenderManage();
  manager.classList.add('show');
  $('profileDone').focus();
  prRefreshList();
}
function prProfileCard(entry){
  var file = esc(entry.file), active = prOpen && prOpen.file === entry.file;
  var name = esc(entry.name || entry.file);
  function action(key,label,disabled){
    return '<button type="button" data-'+key+'="'+file+'"'+(disabled?' disabled':'')+'>'+label+'</button>';
  }
  var remove = '<button type="button" data-mdel="'+file+'" aria-label="Xóa hồ sơ '+name+'">✕</button>';
  var heading = '<strong>'+name+'</strong>'+remove;
  if(!entry.ok) return '<article class="profile-card">'+heading+'<p>'+esc(entry.error||'Lỗi đọc file')+'</p></article>';
  var status = active ? '<span class="pr-chip">Đang mở</span>' : '';
  var note = entry.description ? '<p>'+esc(entry.description)+'</p>' : '';
  var primary = active ? action('msave','Lưu',!prDirty()) : action('mopen','Mở');
  return '<article class="profile-card'+(active?' current':'')+'">'+
    '<div>'+heading+status+'</div><small>'+(active ? (prDirty()?'Có thay đổi chưa lưu · ':'Đã lưu · ') : '')+prTime(entry.updatedAt)+'</small>'+note+
    '<div class="profile-row">'+primary+action('mexp','Xuất JSON')+action('mren','Đổi tên')+action('mclone','Nhân bản')+'</div></article>';
}
function prRenderManage(){
  var list = $('profileList');
  var content = '<div class="profile-tools">';
  if(prService) content += '<button type="button" class="btn" id="prMgNew">＋ Tạo mới</button>';
  content += '<button type="button" class="btn ghost" id="prMgImport">Nhập JSON</button></div>';
  if(prService){
    var current = prOpen && prOpen.file;
    var entries = prList.slice().sort(function(a,b){
      return Number(b.file===current)-Number(a.file===current) || String(b.updatedAt).localeCompare(String(a.updatedAt));
    });
    content += entries.map(prProfileCard).join('') || '<p>Chưa có hồ sơ. Bấm Xong rồi chọn Lưu để giữ dữ liệu đang nhập.</p>';
  } else content += '<button class="btn" id="prMgExport">Xuất JSON</button>';
  if(list.__html === content) return;
  list.__html = content;
  var top = list.scrollTop;
  list.innerHTML = content;
  list.scrollTop = top;
  function wire(attr, fn){
    list.querySelectorAll('[data-'+attr+']').forEach(function(button){
      button.onclick = function(){ fn(button.getAttribute('data-'+attr)); };
    });
  }
  wire('msave',prDoSave);
  wire('mopen',prOpenByFile);
  wire('mexp',prManageExport);
  wire('mren',prManageRename);
  wire('mclone',prManageClone);
  wire('mdel',prManageDelete);
  if($('prMgNew')) $('prMgNew').onclick = prNew;
  $('prMgImport').onclick = function(){ $('prFile').click(); };
  if($('prMgExport')) $('prMgExport').onclick = prExport;
}
function prManageReload(){ return prRefreshList(); }
function prManageRename(file){
  prApi('GET','/api/profiles/file/'+encodeURIComponent(file)).then(function(p){
    appDialog({title:'Đổi tên & ghi chú hồ sơ', html:'<label for="prRenName">Tên hiển thị</label><input id="prRenName" maxlength="60" value="'+esc(p.name||'')+'">'+
      '<label for="prRenDesc" style="margin-top:8px">Ghi chú (tùy chọn)</label><textarea id="prRenDesc" rows="2">'+esc(p.description||'')+'</textarea>'+
      '<div class="hint">Tên và ghi chú chỉ để hiển thị — file và mã hồ sơ giữ nguyên nên liên kết không mất.</div>', okText:'Lưu thay đổi', cancelText:'Huỷ'})
    .then(function(ok){
      if(!ok) return;
      var name = ($('prRenName') && $('prRenName').value.trim()) || p.name;
      var desc = $('prRenDesc') ? $('prRenDesc').value : (p.description||'');
      var np = buildProfile(p, name, desc, p.state, p.viewState, p.lastRiskRun, (p.revision||0)+1);
      prApi('PUT','/api/profiles/file/'+encodeURIComponent(file)+'?rev='+(p.revision||0), JSON.stringify(np))
      .then(function(){
        if(prOpen && prOpen.file === file){ prOpen.name = name; prOpen.description = desc; prOpen.revision = np.revision; setOpenProfileMeta({ file:file, id:prOpen.id, name:name, revision:np.revision, savedAt:np.updatedAt }); }
        prManageReload();
      })
      .catch(function(e){ appDialog({title:'Không đổi được tên', html:esc(e.message), okText:'Đã hiểu'}); });
    });
  }).catch(function(e){ appDialog({title:'Không đọc được hồ sơ', html:esc(e.message), okText:'Đã hiểu'}); });
}
function prManageClone(file){
  prApi('GET','/api/profiles/file/'+encodeURIComponent(file)).then(function(p){
    var np = buildProfile(null, (p.name||'Hồ sơ')+' (bản sao)', p.description||'', p.state, p.viewState, p.lastRiskRun, 1);
    prPutCreate(np)
    .then(prManageReload)
    .catch(function(e){ appDialog({title:'Không nhân bản được', html:esc(e.message), okText:'Đã hiểu'}); });
  }).catch(function(e){ appDialog({title:'Không đọc được hồ sơ', html:esc(e.message), okText:'Đã hiểu'}); });
}
/* Xóa hồ sơ (dùng chung cho hàng "Xóa" trong Quản lý và nút Xóa trên thanh hồ sơ — đợt 18).
   Xóa = chuyển file vào _trash; nếu xóa hồ sơ ĐANG MỞ thì gỡ con trỏ "đang mở" nhưng giữ nguyên
   dữ liệu đang hiển thị trong trình duyệt (người dùng vẫn làm việc tiếp/lưu thành hồ sơ khác). */
function prDeleteByFile(file, then){
  var isOpen = prOpen && prOpen.file === file;
  var entry = prList.find(function(item){ return item.file === file; });
  var extra = isOpen ? '<div class="hint" style="margin-top:6px">Dữ liệu đang hiển thị vẫn còn trong trình duyệt — chỉ file hồ sơ bị xóa.</div>' : '';
  appDialog({title:'Xóa hồ sơ?', html:'<b>'+esc(entry && entry.name || file)+(prService.browser ? '</b> sẽ bị xóa vĩnh viễn khỏi trình duyệt.' : '</b> sẽ chuyển vào thư mục <code>_trash</code> (đổi tên đủ ngày giờ để khôi phục khi cần).')+extra, okText:'Xóa', cancelText:'Huỷ', danger:true})
  .then(function(ok){
    if(!ok) return;
    prApi('DELETE','/api/profiles/file/'+encodeURIComponent(file))
    .then(function(){
      if(isOpen){
        prOpen = null; savedOpenId = null; setOpenProfileMeta(null); prDraftBanner = null; prRiskRun = null;
        prRenderRiskOut(); prRenderBar();
      }
      prRefreshList();
      if(then) then();
    })
    .catch(function(e){ appDialog({title:'Không xóa được', html:esc(e.message), okText:'Đã hiểu'}); });
  });
}
function prManageDelete(file){
  prDeleteByFile(file, prManageReload);
}
/* (đợt 30: "Xóa hồ sơ đang mở" trên thanh công cụ đã bỏ — hàng Xóa của chính hồ sơ đó trong bảng
   dùng chung prDeleteByFile và có dòng ghi chú riêng khi xóa hồ sơ đang mở; không còn nút trên header.) */

/* ===== Nhập JSON từ file máy — bản sao của profile cũ (chưa có format) cũng nhận ===== */
function prImportFile(input){
  var f = input.files && input.files[0];
  input.value = '';
  if(!f) return;
  var rd = new FileReader();
  rd.onload = function(){
    var parsed = parseProfileText(String(rd.result));
    if(!parsed.ok){
      appDialog({title:'File không đọc được', html:parsed.errors.map(esc).join('<br>'), okText:'Đã hiểu'});
      return;
    }
    var p = parsed.profile;
    if(!prService){
      prGuardDirty(function(){
        prOfflineImported = p.name;
        prRiskRun = p.lastRiskRun || null;
        prApplyState(p);
        prRenderRiskOut();
      });
      return;
    }
    var dup = prList.find(function(e){ return e.id === p.id; }) || prList.find(function(e){ return e.file === p.id+'.json'; });
    function afterImport(file){
      prRefreshList();
      appDialog({title:'Đã nhập hồ sơ', html:'<b>'+esc(p.name)+'</b> đã thêm vào thư mục hồ sơ.', okText:'Mở ngay', cancelText:'Để sau'})
      .then(function(openNow){ if(openNow) prOpenByFile(file); });
    }
    function put(file, force){
      prApi('PUT','/api/profiles/file/'+encodeURIComponent(file)+(force?'?force=1':'?create=1'), JSON.stringify(p))
      .then(function(){ afterImport(file); })
      .catch(function(e){ appDialog({title:'Không nhập được', html:esc(e.message), okText:'Đã hiểu'}); });
    }
    if(dup){
      appDialog({title:'Trùng hồ sơ đã có', html:'Thư mục đã có hồ sơ cùng mã (<b>'+esc(dup.name||dup.file)+'</b>). Tạo bản mới với mã riêng để không ghi đè?', okText:'Tạo bản mới', midText:'Ghi đè bản hiện có', cancelText:'Hủy'})
      .then(function(makeNew){
        if(!makeNew) return;
        if(makeNew === true){
          var np = buildProfile(null, p.name, p.description||'', p.state, p.viewState, p.lastRiskRun, 1);
          prPutCreate(np)
          .then(function(){ afterImport(np.id+'.json'); })
          .catch(function(e){ appDialog({title:'Không nhập được', html:esc(e.message), okText:'Đã hiểu'}); });
        } else {
          put(dup.file, true);
        }
      });
    } else {
      put(p.id+'.json', false);
    }
  };
  rd.readAsText(f, 'utf8');
}

/* ===== Xuất JSON — tải file độc lập về máy ===== */
function prDownloadProfile(p){
  var blob = new Blob([JSON.stringify(p, null, 1)], {type:'application/json'});
  var a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = (profileSlug(p.name) || 'ho-so') + '-' + String(p.id || '').slice(-4) + '.json';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(function(){ URL.revokeObjectURL(a.href); }, 5000);
}
/* Xuất hồ sơ ĐANG HIỂN THỊ (kể cả thay đổi chưa lưu) — dùng khi offline và khi người dùng chọn
   "bản đang chỉnh" ở dialog hỏi của prManageExport. */
function prExport(){
  var payload = buildProfile(prOpen, (prOpen && prOpen.name) || (state.mainName && String(state.mainName).trim()) || 'Hồ sơ xuất',
    (prOpen && prOpen.description) || '', state, prCaptureViewState(), prRiskRunUsable(), prOpen ? (prOpen.revision||1) : 1);
  prDownloadProfile(payload);
}
/* Xuất đúng hồ sơ được chọn từ danh sách — file trên máy là nguồn sự thật (đợt 30). Riêng hồ sơ
   ĐANG MỞ còn thay đổi chưa lưu thì hỏi một lần: tải bản đang chỉnh (đủ thay đổi) hay file đã lưu.
   Cả hai nhánh đều mở lại dialog Quản lý (appDialog dùng chung một mask nên dialog hỏi đã đè nó). */
function prManageExport(file){
  prApi('GET','/api/profiles/file/'+encodeURIComponent(file)).then(function(p){
    if(!(prOpen && prOpen.file === file && prDirty())){ prDownloadProfile(p); return; }

    appDialog({title:'Hồ sơ đang mở có thay đổi chưa lưu',
      html:'<b>'+esc(p.name||file)+'</b> đang mở và có thay đổi chưa lưu vào file. Xuất bản nào?',
      okText:'Bản đang chỉnh', midText:'Bản đã lưu', cancelText:'Hủy'})
    .then(function(useCurrent){
      if(useCurrent === true) prExport(); else if(useCurrent === 'mid') prDownloadProfile(p);
      prManageReload();
    });
  }).catch(function(e){ appDialog({title:'Không đọc được hồ sơ', html:esc(e.message), okText:'Đã hiểu'}); });
}

/* ===== Khởi động: gắn nút, dò dịch vụ, khôi phục "hồ sơ đang mở" và bản nháp ===== */
function profileBarInit(){
  var sel = $('profileSelect');
  if(sel) sel.onchange = function(){ if(sel.value) prOpenByFile(sel.value); };
  var bSave = $('prSave'); if(bSave) bSave.onclick = function(){ prDoSave(); };
  var manager = $('profileManager');
  var manage = $('prManage');
  if(manage) manage.onclick = prManage;
  function closeManager(){
    manager.classList.remove('show');
    manage.focus();
  }
  if($('profileDone')) $('profileDone').onclick = closeManager;
  if(manager) manager.onclick = function(ev){ if(ev.target === manager) closeManager(); };
  window.addEventListener('keydown',function(ev){
    if(ev.key==='Escape' && !ev.defaultPrevented && manager.classList.contains('show')) closeManager();
  });
  var file = $('prFile'); if(file) file.onchange = function(){ prImportFile(file); };
  /* Chỉ chặn rời trang khi đang mở HỒ SƠ FILE còn thay đổi chưa lưu vào file. Bản web không có
     hồ sơ file — dữ liệu tự lưu localStorage sau mỗi thay đổi nên refresh/tắt tab không mất gì;
     prDirty() luôn true ở đây (không có baseline file) → cảnh báo "rời trang" mỗi lần là hiểu nhầm. */
  window.addEventListener('beforeunload', function(ev){
    if(prOpen && prDirty()){ ev.preventDefault(); ev.returnValue = ''; }
  });
  prRenderBar();
  /* Đợt 101 — chỉ bật chế độ dịch vụ hồ sơ khi câu trả lời ĐÚNG DẠNG. Bản web tĩnh trả trang HTML 200
     cho /api/profiles (và PUT bị 405): trước đây bị nhận là "có dịch vụ, thư mục trống" → người dùng
     điện thoại không lưu được hồ sơ. Sai dạng / không phải JSON → catch → offline (tự lưu trình duyệt). */
  prApi('GET','/api/profiles').catch(function(error){
    var pages = typeof location !== 'undefined' && location.hostname.endsWith('.pages.dev');
    if(!pages && !error.notService && error.status !== 404) throw error;
    if(typeof browserProfileRequest !== 'function') throw error;
    return browserProfileRequest('GET','/api/profiles').then(function(list){ list.browser=true; return list; });
  }).then(function(r){
    var svc = prServiceList(r);
    if(!svc) return Promise.reject(new Error('Danh sách hồ sơ không đúng dạng'));
    prService = { dir:svc.dir, browser:!!r.browser };
    prList = svc.list;
    if(prService.browser && typeof restoredSession !== 'undefined' && !restoredSession) prSavedSignature = stateSignature;
    var meta = getOpenProfileMeta();
    /* Đợt 88 — ghép hồ sơ theo cặp nguyên tử state+openId trong bản lưu (persist.js): savedOpenId
       là nơi tin cậy vì đi CÙNG state; meta "đang mở" là con trỏ rời rạc, tab khác có thể ghi lệch
       (sự cố 04/10/2026). Bản lưu cũ chưa có openId → rơi về meta như trước. */
    var wantFile = savedOpenId ? (savedOpenId+'.json') : (meta && meta.file);
    var match = wantFile && prList.find(function(e){ return e.file === wantFile && e.ok; });
    if(match){
      return prApi('GET','/api/profiles/file/'+encodeURIComponent(match.file)).then(function(p){
        prOpen = { file:match.file, id:p.id, name:p.name, description:p.description||'', revision:p.revision||1,
          createdAt:p.createdAt||null, savedAt:p.updatedAt||null };
        prRiskRun = p.lastRiskRun || null;
        /* Làm việc dở phiên trước nằm trong localStorage: nếu khớp file thì coi như đã lưu,
           nếu lệch thì hiển thị "có thay đổi chưa lưu" cho đúng. Đợt 89 — so theo stateSig:
           lệch mỗi lựa chọn xem (activePerson) vẫn coi như khớp. */
        var savedState = p.state;
        if(prService.browser && savedState) savedState = Object.assign({},savedState,{allocPolicy:state.allocPolicy});
        var same = savedState && stateSig(savedState) === stateSig(state);
        prSavedSignature = same ? stateSignature : '';
        prBaselinePending = false;
        prRenderBar();
        prRenderRiskOut();
        prCheckDraft();
      }).catch(function(){ prRenderBar(); });
    }
    prRenderBar();
  }).catch(function(){
    prService = null;
    prRenderBar();
  });
}

'use strict';
/* [ui/setup.js] Tab nhập liệu đơn: Tab 1 (hồ sơ + dòng đời), Tab 2 (tài sản thanh khoản cao + BĐS —
   năm sở hữu, cho thuê, bán, chi phí duy tu theo giá hiện tại), Tab 4 (mốc chi + sự kiện chi),
   Tab 5 (pha thu nhập + sự kiện thu) + readInputs (đổ mọi ô tĩnh vào state — gọi đầu mỗi refresh).
   ĐỌC state + DOM; GHI state qua handler change/✕ (đóng danh tính đối tượng — R03); vẽ lại qua
   scheduleRefresh/refresh. Ô tiền theo chính sách ba tầng của ui/common.js. */
function readInputs(){
  var nextStart=parseYM($('startMonth').value);
  if(isFinite(nextStart)&&isFinite(NOW)&&nextStart!==NOW&&state.lifePlan){var delta=nextStart-NOW;lifeRows(state.lifePlan).forEach(function(r){r.from+=delta;if(r.income)r.income.anchor+=delta;});}
  state.startMonth=nextStart; if(isFinite(state.startMonth))NOW=state.startMonth;
  state.mainName=$('mainName').value;   /* Đ7 — tên hiển thị người chính nhập ở Tab 1 (trước đây ô này nằm trong #personMeta Tab 3) */
  state.birthYear=numVal($('birthYear'));state.gender=$('gender').value;state.simYears=numVal($('simYears'));
  state.infl=numVal($('infl'));
  state.assets={mmf:moneyVal($('aMMF')),tk:moneyVal($('aTK')),tp:moneyVal($('aTP')),cp:moneyVal($('aCP'))};
  state.goldChi=numVal($('goldChi'));
  state.goldPrice=moneyVal($('goldPrice'));
  state.goldSpread=numVal($('goldSpread'));   /* chênh lệch % nhập ở Tab 6 · Lợi suất — giá bán lại tự tính, không nhập tay */
  state.rates={mmf:numVal($('rMMF')),tk:numVal($('rTK')),tp:numVal($('rTP')),tkShort:numVal($('rTKShort')),tkMedium:numVal($('rTKMedium'))};
  state.sellRule=$('sellRule').value;
  state.pensionMode='simple';
  /* Hai giai đoạn (bàn giao 10/09/2026): không ghi đè cả object — giữ amountSource/amountBasis.
     Khi nguồn là fromPeriods, KHÔNG đọc lại amount từ ô (ô chỉ hiển thị số làm tròn) để giữ
     kết quả tính nội bộ full precision — mục 4: không đọc lại số đã làm tròn để quy đổi qua lại.
     M1: hộp lương hưu đang hiển thị thuộc NGƯỜI ĐANG CHỌN ở tab con Tab 3. */
  var own=activePersonObj(), src=own?own.pension:state.pensionSimple;
  var pensionNext={
    amount:src.amountSource==='fromPeriods'?src.amount:moneyVal($('psAmount')),
    startYear:numVal($('psStart')),startMonth:numVal($('psMonth')),growth:numVal($('psGrowth')),
    amountSource:src.amountSource||'manual',amountBasis:src.amountBasis||'baseMonth'
  };
  if(own)own.pension=pensionNext;else state.pensionSimple=pensionNext;
}
function drawTimeline(el, minIdx, maxIdx, retireIdx){
  var html = '<div class="bar">';
  var span = Math.max(1, maxIdx - minIdx);
  periodsChrono().forEach(function(p){
    if(p.type === 'none') return;
    var end = periodEnd(p, retireIdx);
    var l = (Math.max(p._f,minIdx)-minIdx)/span*100, w = (Math.min(end,maxIdx)-Math.max(p._f,minIdx))/span*100;
    if(w <= 0) return;
    var tp = TYPES[p.type] || TYPES.none;   /* đợt 111 — loại giai đoạn lạ (hồ sơ JSON bên ngoài) không được làm app văng lỗi */
    html += '<div class="seg" style="left:'+l+'%;width:'+w+'%;background:'+tp.color+';" title="'+tp.label+'"></div>';
  });
  html += '</div>';
  var rl = null;
  if(retireIdx >= minIdx && retireIdx <= maxIdx){
    rl = (retireIdx-minIdx)/span*100;
    html += '<div class="mark" style="left:'+rl+'%"></div><div class="flag" style="left:'+rl+'%;">▼ nghỉ hưu</div>';
  }
  /* U06 — mốc bắt đầu nhận hưu NHẬP TAY khác mốc quy ước: hai nhãn riêng. Hai cờ đứng gần nhau
     trên thanh (chồng chữ — vd nghỉ hưu T7/2050 nhưng nhận hưu T1/2052) thì chỉ giữ nhãn nghỉ hưu;
     thời điểm nhận hưu vẫn xem được ở Tab 3 · BHXH. Ngưỡng theo pixel thật của thanh (tab đang ẩn
     thì clientWidth = 0, dùng bề rộng điển hình). */
  var psIdx = state.pensionSimple.startYear*12+(state.pensionSimple.startMonth===undefined?1:state.pensionSimple.startMonth)-1;
  if(state.pensionMode==='simple' && state.pensionSimple.amount>0 && psIdx>=minIdx && psIdx<=maxIdx && psIdx!==retireIdx){
    var pl = (psIdx-minIdx)/span*100;
    var wpx = el.clientWidth || 560;
    if(rl === null || Math.abs(pl-rl)/100*wpx >= 80)
      html += '<div class="mark" style="left:'+pl+'%;background:#0d9488;"></div><div class="flag" style="left:'+pl+'%;top:-16px;color:#0d9488;">▶ nhận hưu (nhập tay)</div>';
  }
  var nowL = (NOW-minIdx)/span*100;
  if(nowL >= 0 && nowL <= 100){
    html += '<div class="mark now" style="left:'+nowL+'%"></div>'+
            '<div class="nowflag" style="left:'+nowL+'%;"><span class="tri">▲</span>Bây giờ ('+Math.floor(NOW/12)+')</div>';
  }
  /* Thước năm: chia đều theo bước năm tròn (1/2/5/10/20) tùy độ dài dòng đời */
  var y0 = Math.ceil(minIdx/12), y1 = Math.floor(maxIdx/12), yrs = y1 - y0;
  var step = yrs <= 4 ? 1 : yrs <= 9 ? 2 : yrs <= 45 ? 5 : yrs <= 90 ? 10 : 20;
  html += '<div class="scale">';
  for(var t = Math.ceil(y0/step)*step; t <= y1; t += step){
    var pos = (t*12-minIdx)/span*100;
    html += pos <= 1.5 ? '<span class="s0">'+t+'</span>' :
            pos >= 98.5 ? '<span class="s1">'+t+'</span>' :
            '<span style="left:'+pos+'%">'+t+'</span>';
  }
  html += '</div>';
  el.innerHTML = html;
}
function renderTab1(s){
  $('kRetAge').textContent = ageAt(s.retireIdx)+' tuổi';
  $('kRetMonth').textContent = ymToStr(s.retireIdx);   /* đợt 13 — nhận hưu ngay tháng đủ tuổi */
  $('kFirstYear').textContent = String(Math.floor(s.firstOrDefault/12));
  $('kCohort').textContent = s.usingDefault ? 'mặc định: đủ 18 tuổi' :
    (s.first < 2025*12+6 ? '' : 'bắt đầu từ 01/7/2025');
  /* R08 — kỳ mô phỏng không hợp lệ: không chạy các vòng lặp/theo năm khổng lồ, chỉ báo lỗi */
  var simOk = Number.isInteger(state.simYears) && state.simYears >= 1 && state.simYears <= 100;
  if(simOk){
    var endIdx = NOW + state.simYears*12 - 1; // tháng cuối cùng được mô phỏng
    $('kEndAge').textContent = ageAt(endIdx)+' tuổi';
    $('kEndYear').textContent = ymToStr(endIdx);
    drawTimeline($('lifeTL'), state.birthYear*12, endIdx, s.retireIdx);
  } else {
    $('kEndAge').textContent = '—';
    $('kEndYear').textContent = 'số năm không hợp lệ — sửa ở ô "Số năm mô phỏng"';
    $('lifeTL').innerHTML = '<div class="hint">Số năm mô phỏng không hợp lệ (1–100) — không vẽ dòng đời cho đến khi sửa.</div>';
  }
  /* Tổng tài sản hiện tại (gồm vàng & BĐS đang sở hữu) + xem trước tiền thuê; BĐS có năm sở hữu
     trong tương lai được tách riêng "chờ nhận" vì chưa nằm trong tài sản hôm nay. */
  var landV = 0, rentPrev = 0, pending = 0;
  state.landPlots.forEach(function(p){
    if(plotOwnIdx(p)>0){pending+=plotValue(p);return;}
    landV += plotValue(p);
    if(p.rent&&plotRentIdx(p)===0) rentPrev += (+p.rentVnd||0);   /* BĐS "thuê từ năm" tương lai chưa có dòng tiền hôm nay */
  });
  var tot = state.assets.mmf + state.assets.tk + state.assets.tp + state.assets.cp + state.goldChi*goldBid(state.goldPrice) + landV;
  $('assetTotal').innerHTML = 'Tổng tài sản hiện tại: <b>'+fmtTr(tot)+'</b>'+
    (landV > 0 ? ' · BĐS: '+fmtTr(landV)+(tot>0?' <span class="apct">('+vnNumStr(Math.round(landV/tot*1000)/10)+'%)</span>':'') : '')+
    (rentPrev > 0 ? ' · Tiền thuê: '+fmtTr(rentPrev)+'/tháng' : '')+
    (pending > 0 ? ' · BĐS dự kiến sở hữu '+fmtTr(pending)+' (giá hiện tại, theo Năm sở hữu ở Tab 2)' : '');
}
function renderAssetLabels(){
  var landV = 0;
  state.landPlots.forEach(function(p){ if(plotOwnIdx(p)===0) landV += plotValue(p); });
  var g = (state.goldChi||0)*goldBid(state.goldPrice||0);
  var tot = state.assets.mmf + state.assets.tk + state.assets.tp + state.assets.cp + g + landV;
  $('aTitle').innerHTML = 'Tài sản thanh khoản hiện có — tổng '+fmtTr(tot-landV);
  /* % mỗi nhóm trên TỔNG tài sản hiện tại (gồm cả BĐS đã sở hữu) — cập nhật theo refresh */
  function pct(v){ return tot>0 ? ' <span class="apct">'+vnNumStr(Math.round(v/tot*1000)/10)+'%</span>' : ''; }
  $('lbMMF').innerHTML = 'Quỹ MMF'+pct(state.assets.mmf);
  $('lbTK').innerHTML  = 'Tiết kiệm'+pct(state.assets.tk);
  $('lbTP').innerHTML  = 'Quỹ Trái phiếu'+pct(state.assets.tp);
  $('lbCP').innerHTML  = 'Quỹ Cổ phiếu/ETF'+pct(state.assets.cp);
  $('lbGold').innerHTML = 'Vàng — số chỉ'+pct(g);
  $('goldSellNote').innerHTML='Giá bán vàng ước tính: <b>'+fmtMoney(goldBid(state.goldPrice))+'</b> đ/chỉ · chỉnh chênh lệch mua–bán ở Tab 6.';
}
var PCOLORS=['pc0','pc1','pc2','pc3','pc4','pc5','pc6','pc7'];
function plotYearText(v){return finiteNumber(v)?String(v):'';}
function renderPlots(){
  /* Tab 2 · mục Bất động sản — mỗi BĐS MỘT KHUNG viền màu riêng (phân biệt nhanh các BĐS):
     dòng 1 tên + “Có thể bán”; dòng 2 diện tích · năm sở hữu · giá trị; dòng 3 cho thuê (giá thuê
     VND/tháng + tăng %/năm, không còn % lợi suất) · năm bán + giá bán; dòng 4 danh mục chi phí
     sửa chữa/duy tu/bảo trì/đầu tư thêm {năm, nội dung, số tiền}. Mọi số tiền nhập theo GIÁ HIỆN TẠI. */
  var h='';
  state.landPlots.forEach(function(p,i){
    var dis=p.rent?'':' disabled';
    var k=plotOwnIdx(p)/12;
    var linked=state.debts.find(function(d){return d.plotId===p.id;});
    var mode=plotAcquisitionChoice(p);
    var choices=[['cash','Mua bằng tiền tự có'],['loan','Mua có vay'],['gift','Được cho, thừa kế']];
    var acquisition='<div><label for="acq-'+i+'">Hình thức sở hữu</label><select id="acq-'+i+'" data-f="acquisition" data-i="'+i+'">'+choices.map(function(c){
      return '<option value="'+c[0]+'"'+(mode===c[0]?' selected':'')+'>'+c[1]+'</option>';
    }).join('')+'</select></div>';
    var loanHint=linked?'Khoản vay liên kết: '+esc(linked.label):
      k>0&&mode==='loan'?'Chọn BĐS này ở mục Liên kết BĐS bên dưới. Tháng giải ngân sẽ tự đặt theo năm sở hữu.':'';
    var totFv=plotValue(p)*Math.pow(1+state.infl/100,k);
    if(k>0&&linked&&linked.startMonth!=null&&linked.amount>totFv)loanHint+=' · Vay vượt giá mua, phần dư vào tiền mặt.';
    var saleFv=(p.salePrice!=null&&p.saleYear!=null)?p.salePrice*Math.pow(1+state.infl/100,(p.saleYear*12+11-NOW)/12):0;
    var expH=(p.expenses||[]).length?'<div class="pexprow head"><div>Năm</div><div>Nội dung</div><div>Số tiền (giá hiện tại)</div><div></div></div>':'<div class="hint" style="margin:2px 0 4px;">Chưa có khoản nào.</div>';
    (p.expenses||[]).forEach(function(x,ei){
      var xf=(x.amount||0)*Math.pow(1+state.infl/100,(x.y*12+11-NOW)/12);
      expH+='<div class="pexprow" data-o="'+objToken(x)+'">'+
        '<div><span class="pexp-mobile-label">Năm</span><input type="text" inputmode="numeric" class="num" aria-label="Năm chi phí BĐS '+(i+1)+'" value="'+plotYearText(x.y)+'" data-f="expY" data-i="'+i+'" data-ei="'+ei+'" title="Phát sinh cuối tháng 12 năm này'+(xf>0?' — ≈ '+fmtTr(xf)+' giá trị tương lai':'')+'"></div>'+
        '<div><span class="pexp-mobile-label">Nội dung</span><input type="text" aria-label="Nội dung chi phí BĐS '+(i+1)+'" value="'+esc(x.label||'')+'" placeholder="Ví dụ: sửa chữa" data-f="expL" data-i="'+i+'" data-ei="'+ei+'"></div>'+
        '<div><span class="pexp-mobile-label">Số tiền (giá hiện tại)</span><input type="text" inputmode="numeric" class="money" aria-label="Số tiền chi phí BĐS '+(i+1)+'" value="'+fmtMoney(x.amount||0)+'" data-f="expA" data-i="'+i+'" data-ei="'+ei+'" title="Theo giá hiện tại'+(xf>0?' — ≈ '+fmtTr(xf)+' khi phát sinh':'')+'"></div>'+
        '<div><button class="del" data-f="expDel" data-i="'+i+'" data-ei="'+ei+'" aria-label="Xóa hạng mục chi phí '+(ei+1)+' của BĐS '+(i+1)+'">✕</button></div></div>';
    });
    h+='<div class="property-card '+(PCOLORS[i%PCOLORS.length])+'" data-o="'+objToken(p)+'">'+
      '<div class="prow1"><div><label>Tên bất động sản</label><input aria-label="Tên BĐS '+(i+1)+'" value="'+esc(p.label)+'" data-f="label" data-i="'+i+'"></div>'+
      '<label class="pchk" style="margin:0 0 4px;" title="Áp dụng cho cả hai chế độ mô phỏng. Bỏ chọn vẫn bán đúng lịch."><input type="checkbox"'+(p.sellable===false?'':' checked')+' data-f="sellable" data-i="'+i+'">Cho phép bán sớm nếu dự báo thiếu tiền trong 12 tháng tới</label>'+
      '<button class="del" data-i="'+i+'" aria-label="Xóa BĐS '+(i+1)+'">✕</button></div>'+
      '<div class="row property-values"><div><label>Diện tích m²</label><input type="text" inputmode="decimal" class="num" aria-label="Diện tích BĐS '+(i+1)+'" value="'+vnNumStr(p.area)+'" data-f="area" data-i="'+i+'"></div>'+
      acquisition+
      '<div><label>Năm sở hữu</label><input type="text" inputmode="numeric" class="num" aria-label="Năm sở hữu BĐS '+(i+1)+'" value="'+plotYearText(p.ownYear)+'" placeholder="Đã có" data-f="ownYear" data-i="'+i+'" title="Để trống nếu đã có. Trước năm sở hữu chưa tính tài sản, tiền thuê hay chi phí."></div>'+
      '<div><label>Giá trị (giá hiện tại)</label><input class="money" inputmode="numeric" aria-label="Giá trị BĐS '+(i+1)+'" value="'+fmtMoney(plotValue(p))+'" data-f="total" data-i="'+i+'" title="Theo giá hiện tại'+(k>0?' — quy đổi ≈ '+fmtTr(totFv)+' tại năm bắt đầu sở hữu (đã gồm lạm phát '+vnNumStr(state.infl)+'%/năm)':'')+'. Sau đó giá đi theo chuỗi BĐS ở Tab 6."></div></div>'+
      (loanHint?'<div class="hint">'+loanHint+'</div>':'')+
      '<div class="row property-rent"><label class="pchk" style="margin:0 0 4px;"><input type="checkbox"'+(p.rent?' checked':'')+' data-f="rent" data-i="'+i+'">Cho thuê</label>'+
      '<div><label>Giá cho thuê/tháng</label><input type="text" inputmode="numeric" class="money" aria-label="Giá cho thuê BĐS '+(i+1)+'" value="'+fmtMoney(p.rentVnd||0)+'" placeholder="đ/tháng"'+dis+' data-f="rentVnd" data-i="'+i+'" title="Tiền thuê ròng theo giá hiện tại; tăng theo lạm phát đến khi cho thuê, sau đó theo Tăng cho thuê %/năm."></div>'+
      '<div><label>Tăng cho thuê %/năm</label><input type="text" inputmode="decimal" class="num" value="'+vnNumStr(p.rentGrowth===undefined?2:p.rentGrowth)+'"'+dis+' data-f="rentGrowth" data-i="'+i+'"></div>'+
      '<div><label>Cho thuê từ năm</label><input type="text" inputmode="numeric" class="num" aria-label="Năm bắt đầu cho thuê BĐS '+(i+1)+'" value="'+plotYearText(p.rentFromYear)+'" placeholder="Ngay khi có BĐS"'+dis+' data-f="rentFromYear" data-i="'+i+'" title="Để trống nếu cho thuê ngay khi sở hữu; trước đó chưa có tiền thuê."></div>'+
      '<div><label>Năm bán</label><input type="text" inputmode="numeric" class="num" aria-label="Năm bán BĐS '+(i+1)+'" value="'+plotYearText(p.saleYear)+'" placeholder="Không hẹn bán" data-f="saleYear" data-i="'+i+'" title="Bán cuối tháng 12; tiền thuê dừng từ tháng sau. Để trống nếu chưa hẹn bán."></div>'+
      '<div><label>Giá bán (giá hiện tại)</label><input class="money" inputmode="numeric" aria-label="Giá bán BĐS '+(i+1)+'" value="'+(p.salePrice===null?'':fmtMoney(p.salePrice))+'" data-f="salePrice" data-i="'+i+'" title="Giá bán theo giá hiện tại — mô phỏng tự nhân lạm phát tới tháng bán'+(saleFv>0?' (≈ '+fmtTr(saleFv)+' lúc bán)':'')+'. Để trống: bán theo giá mô phỏng tại tháng bán."></div></div>'+
      '<div class="pexp"><div class="pexpt">Chi phí sửa chữa, duy tu, bảo trì, đầu tư thêm</div><div class="hint" style="margin:0 0 4px;">Đây là chi phí (sự kiện chi trong tương lai), không làm tăng/giảm giá trị bất động sản.</div><div class="pexpwrap">'+expH+'</div>'+
      '<button class="btn mini ghost" data-f="addExp" data-i="'+i+'">＋ Thêm hạng mục</button></div></div>';
  });
  refreshList('plotList', h || '<div class="hint">Chưa có BĐS.</div>', function(box){
    function plotOf(el){return state.landPlots[+el.dataset.i];}
    box.querySelectorAll('input, select, button[data-f="addExp"]').forEach(function(el){
      var f=el.dataset.f;
      if(f==='addExp'){el.onclick=function(){
        var p=plotOf(el);if(state.landPlots.indexOf(p)<0)return;
        var y=Math.max(Math.floor(NOW/12),p.ownYear||Math.floor(NOW/12));
        (p.expenses=p.expenses||[]).push({y:y,label:'',amount:10000000});
        p.expenses.sort(function(a,b){return a.y-b.y;});
        refresh(false);
      };return;}
      var p=plotOf(el);   /* R03: đóng danh tính lúc gắn handler */
      if(['ownYear','rentFromYear','saleYear','expY'].indexOf(f)>=0){
        var row=el.closest('.row,.pexprow'),note=row.nextElementSibling;
        if(!note||!note.classList.contains('year-warning')){
          note=document.createElement('div');
          note.className='year-warning';note.setAttribute('role','alert');row.after(note);
        }
        el.oninput=function(){
          var v=el.value.trim(),bad=(v!==''||f==='expY')&&(!/^\d{4}$/.test(v)||+v<1900||+v>2200);
          el.setAttribute('aria-invalid',String(bad));
          note.textContent=row.querySelector('[aria-invalid="true"]')?'Nhập năm gồm 4 chữ số, ví dụ 2030, không nhập số năm.':'';
        };
        el.oninput();
      }
      el.onchange=function(){
        if(state.landPlots.indexOf(p)<0)return;
        if(['ownYear','rentFromYear','saleYear','expY'].indexOf(f)>=0){
          el.value=el.value.trim();
          if(el.value!==''&&!/^\d{1,4}$/.test(el.value)){
            el.value=el.defaultValue;el.oninput();
            appDialog({title:'Năm không hợp lệ',html:'Nhập năm gồm 4 chữ số, ví dụ 2030.',okText:'Đã hiểu'});
            return;
          }
        }
        var x=null;
        if(el.dataset.ei!==undefined)x=(p.expenses||[])[+el.dataset.ei];
        if(f==='label')p.label=el.value;
        else if(f==='sellable')p.sellable=el.checked;
        else if(f==='ownYear'){
          p.acquisition=plotAcquisitionChoice(p);
          p.ownYear=el.value===''?null:numParseVN(el.value);
          if(plotOwnIdx(p)>0&&Number.isInteger(p.ownYear)&&p.ownYear<=2200){
            state.debts.forEach(function(d){if(d.plotId===p.id&&p.acquisition==='loan')d.startMonth=p.ownYear*12;});
          }
        }
        else if(f==='acquisition'){
          var loan=state.debts.find(function(d){return d.plotId===p.id;});
          if(loan&&el.value!=='loan'){
            el.value=plotAcquisitionChoice(p);
            appDialog({title:'BĐS đang gắn khoản vay',html:'Hãy bỏ liên kết với khoản vay <b>'+esc(loan.label)+'</b> trước khi đổi hình thức sở hữu.',okText:'Đã hiểu'});
            return;
          }
          p.acquisition=el.value;
        }
        else if(f==='saleYear')p.saleYear=el.value===''?null:numParseVN(el.value);
        else if(f==='salePrice')p.salePrice=el.value===''?null:moneyVal(el);
        else if(f==='total')p.total=moneyVal(el);
        else if(f==='rent')p.rent=el.checked;
        else if(f==='rentVnd')p.rentVnd=moneyVal(el);
        else if(f==='rentFromYear')p.rentFromYear=el.value===''?null:numParseVN(el.value);
        else if(f==='rentGrowth')p.rentGrowth=numVal(el)||0;
        else if(f==='expY'){if(x){x.y=numVal(el);p.expenses.sort(function(a,b){return a.y-b.y;});}}
        else if(f==='expL'){if(x)x.label=el.value;}
        else if(f==='expA'){if(x)x.amount=moneyVal(el);}
        else p.area=numVal(el);   /* diện tích — chỉ còn tham khảo, giá trị là ô Giá trị */
        scheduleRefresh();
      };
    });
    box.querySelectorAll('.del').forEach(function(b){
      var p=state.landPlots[+b.dataset.i];
      if(b.dataset.f==='expDel'){
        bindDel(b, function(){
          blurActiveIn(box);
          if(state.landPlots.indexOf(p)<0)return;
          var x=(p.expenses||[])[+b.dataset.ei];if(!x)return;
          p.expenses.splice(p.expenses.indexOf(x),1);refresh();
        }, function(){
          if(!p)return null;
          var x=(p.expenses||[])[+b.dataset.ei];if(!x)return null;
          return {title:'Xóa hạng mục chi phí?',html:'Xóa <b>'+esc(x.label||'hạng mục không tên')+'</b> năm '+
            (finiteNumber(x.y)?x.y:'(chưa nhập)')+' của BĐS <b>'+esc(p.label||'không tên')+'</b>, '+fmtMoney(x.amount||0)+' đ (giá hiện tại).'};
        });
        return;
      }
      var loans=[];   /* các khoản vay gắn BĐS — tính lại lúc bấm (ask) và dùng tiếp khi đồng ý (act) */
      bindDel(b, function(){
        var idx=state.landPlots.indexOf(p);
        if(idx<0)return;
        if(loans.length&&$('removePlotLoans').checked)state.debts=state.debts.filter(function(d){return loans.indexOf(d)<0;});
        else loans.forEach(function(d){d.plotId=null;});
        state.landPlots.splice(idx,1);refresh();
      }, function(){
        loans=state.debts.filter(function(d){return d.plotId===p.id;});
        var msg='Xóa <b>'+esc(p.label||'BĐS không tên')+'</b> cùng tiền thuê và các chi phí liên quan.';
        if(loans.length)msg+='<p>Khoản vay liên kết: '+loans.map(function(d){return esc(d.label);}).join(', ')+'. Mặc định giữ khoản vay và bỏ liên kết.</p><label class="pchk remove-plot-loans"><input type="checkbox" id="removePlotLoans"> Xóa cả khoản vay liên kết</label>';
        return {title:'Xóa bất động sản?',html:msg,okText:'Xóa bất động sản'};
      });
    });
  });
}

var ALNAME = {mmf:'Quỹ MMF', tk:'Tiết kiệm', tp:'Quỹ Trái phiếu', cp:'Quỹ Cổ phiếu/ETF', gold:'Vàng'};
/* Tab 5 — mỗi giai đoạn thu nhập MỘT DÒNG như danh sách giai đoạn đóng Tab 3: Từ năm · Đến năm ·
   Thu nhập/tháng · Tăng%/năm · ✕. Tiền dư/thiếu do chiến lược đầu tư Tab 6 xử lý (đợt 14).
   Nút ＋ Thêm giai đoạn nằm dưới danh sách (handler $('addInc') cuối file). */
function renderIncomePeriods(){} // Unified rows are rendered by renderInvestmentPlan.
/* Hai bảng mốc chi Tab 4 dùng MỘT hàm render (plan-tab4-chi-co-dinh.md): nhóm lạm phát
   (state.milestones, #msList) và nhóm cố định không theo lạm phát (state.fixedMilestones, #fmsList).
   Khác nhau chỉ: nhãn cột tiền, tooltip, và nhóm cố định KHÔNG có mốc neo bắt buộc (xóa tự do). */
function renderMilestones(){
  renderMilestoneBox('msList', function(){return state.milestones;}, true);
  renderMilestoneBox('fmsList', function(){return state.fixedMilestones;}, false);
}
function renderMilestoneBox(boxId, getList, anchorLock){
  /* Cột tương lai của chi tiêu theo lạm phát = mức nhập theo giá hiện tại × (1+lạm phát)^năm thứ.
     Chi phí cố định giữ nguyên số tiền mỗi tháng và không có cột quy đổi. */
  var list = getList(), moneyHead = anchorLock ? 'Chi phí mỗi tháng (hiện tại)' : 'Chi phí cố định mỗi tháng',
      moneyTip = anchorLock ? 'Nhập theo giá hiện tại; lạm phát tính từ tháng bắt đầu mô phỏng' : 'Số tiền mỗi tháng giữ nguyên đến mốc kế, kể cả khi có lạm phát';
  var rowClass=anchorLock?' expense-growth-row':'',futureHead=anchorLock?'<div>Chi phí mỗi tháng (tương lai)</div>':'';
  var h = '<div class="msrow head'+rowClass+'"><div>Năm thứ</div><div>Năm</div><div>Giai đoạn</div><div>'+moneyHead+'</div>'+futureHead+'<div></div></div>';
  list.forEach(function(ms, i){
    var calY = Math.floor((NOW+12*ms.y)/12), apFrom = ymToStr(NOW+12*ms.y);
    /* Đợt 111 — năm thứ là số; hồ sơ JSON bên ngoài nhét chuỗi vào đây phải ra rỗng, không được ghép thẳng tag */
    var yText = numText(ms.y);
    var futureCell=anchorLock?'<div><input type="text" class="ms-future-value" value="'+fmtMoney(ms.monthly*Math.pow(1+state.infl/100,ms.y))+'" aria-label="Chi phí tháng tại năm thứ '+yText+' đã cộng lạm phát" disabled tabindex="-1"></div>':'';
    h += '<div class="msrow'+rowClass+'" data-o="'+objToken(ms)+'"><div><input type="text" inputmode="numeric" class="num" value="'+yText+'" data-k="m" data-i="'+i+'" title="Mốc năm thứ '+yText+' áp dụng từ '+apFrom+' (năm thứ tính từ tháng gốc)"></div>'+
      '<div class="cyear" title="Năm thứ '+yText+' bắt đầu áp dụng từ '+apFrom+' — tính theo tháng gốc, không sửa được">'+calY+'</div>'+
      '<div><input type="text" value="'+esc(ms.label||'')+'" placeholder="tên mốc" data-k="ml" data-i="'+i+'"></div>'+
      '<div><input type="text" inputmode="numeric" class="money" value="'+fmtMoney(ms.monthly)+'" data-k="mm" data-i="'+i+'" title="'+moneyTip+'"></div>'+
      futureCell+
      '<div><button class="del" data-k="mdel" data-i="'+i+'" aria-label="Xóa mốc chi '+(i+1)+'">✕</button></div></div>';
  });
  refreshList(boxId, h, function(box){
    box.querySelectorAll('input:not(:disabled)').forEach(function(el){
      var ms = getList()[+el.dataset.i];   /* R03: danh tính lúc gắn — đổi năm sắp xếp lại danh sách */
      if(!ms) return;
      el.addEventListener('change', function(){
        var arr = getList();
        if(arr.indexOf(ms) < 0) return;
        if(el.dataset.k==='m'){ ms.y = numVal(el); arr.sort(function(a,b){ return a.y-b.y; }); }
        else if(el.dataset.k==='ml') ms.label = el.value;
        else if(el.dataset.k==='mm') ms.monthly = moneyVal(el);
        scheduleRefresh();
      });
    });
    box.querySelectorAll('.del').forEach(function(b){
      var ms = getList()[+b.dataset.i];
      bindDel(b, function(){
        blurActiveIn(box);
        if(anchorLock && ms.y === 0){ appDialog({title:'Mức chi hiện tại',html:'Giữ mốc năm 0; có thể nhập mức chi bằng 0.',okText:'Đã hiểu'}); return; }
        var arr = getList(), idx = arr.indexOf(ms);
        if(idx >= 0){ arr.splice(idx, 1); refresh(); }
      }, function(){
        if(!ms || (anchorLock && ms.y === 0)) return null;   /* mốc neo năm 0: không hỏi, act tự giải thích */
        var what = anchorLock ? 'mốc chi' : 'khoản cố định';
        /* Mốc là hàm bậc thang (monthlyLevel/fixedLevel): xóa mốc thì mốc TRƯỚC kéo dài; mốc đầu tiên bị xóa thì về 0 */
        var earlier = getList().some(function(m){ return m !== ms && m.y < ms.y; });
        return {title:'Xóa '+what+'?', html:'Xóa <b>'+esc(ms.label || what+' không tên')+'</b> năm thứ '+numText(ms.y)+
          ' (từ '+ymToStr(NOW+12*ms.y)+'), '+fmtMoney(ms.monthly)+' đ/tháng'+(anchorLock?' theo giá hiện tại':'')+'. '+
          (earlier ? 'Từ mốc này về sau, mức của mốc trước được tính kéo dài tới mốc kế tiếp.'
                   : 'Trước mốc kế tiếp sẽ không còn '+what+' này (bằng 0).')};
      });
    });
  });
}
/* kind = 'chi' (Tab 4) hoặc 'thu' (Tab 5) */
function renderEvents(kind, boxId){
  var isExpense=kind==='chi';
  var whenLabel=isExpense?'Số tiền lúc chi':'Số tiền lúc thu';
  var h = '<div class="erow head event-value-row"><div>Năm thứ</div><div>Tên sự kiện</div><div>Số tiền (giá hiện tại)</div><div>'+whenLabel+'</div><div></div></div>';
  state.events.forEach(function(e, i){
    if(e.kind !== kind) return;
    var fv = e.amount * Math.pow(1+state.infl/100, e.y);
    h += '<div data-o="'+objToken(e)+'">';   /* S02 — wrapper giữ định danh đối tượng qua các lần sort */
    h += '<div class="erow event-value-row"><div><span class="event-mobile-label">Năm thứ</span><input type="text" inputmode="numeric" class="num" value="'+numText(e.y)+'" data-k="e" data-i="'+i+'" title="Xảy ra cuối tháng '+ymToStr(NOW+Math.round(e.y*12))+'"></div>'+
      '<div><span class="event-mobile-label">Tên sự kiện</span><input type="text" value="'+esc(e.label||'')+'" placeholder="tên" data-k="el" data-i="'+i+'"></div>'+
      '<div><span class="event-mobile-label">Số tiền (giá hiện tại)</span><input type="text" inputmode="numeric" class="money" value="'+fmtMoney(e.amount)+'" data-k="ea" data-i="'+i+'"></div>'+
      '<div><span class="event-mobile-label">'+whenLabel+'</span><input type="text" class="event-future-value" value="'+fmtMoney(fv)+'" aria-label="'+whenLabel+' đã cộng lạm phát" disabled tabindex="-1"></div>'+
      '<div><button class="del" data-k="edel" data-i="'+i+'" aria-label="Xóa sự kiện '+(i+1)+'">✕</button></div></div>';
    h += '</div>';   /* đóng wrapper data-o */
  });
  refreshList(boxId, h, function(box){
    box.querySelectorAll('input:not(:disabled), select').forEach(function(el){
      var ev0 = state.events[+el.dataset.i];   /* R03: danh tính lúc gắn — đổi năm sắp xếp lại danh sách */
      if(!ev0) return;
      el.addEventListener('change', function(){
        if(state.events.indexOf(ev0) < 0) return;
        var v = el.value;
        if(el.dataset.k==='e'){ ev0.y = numParseVN(v); state.events.sort(function(a,b){ return a.y-b.y; }); }
        else if(el.dataset.k==='el') ev0.label = v;
        else if(el.dataset.k==='ea') ev0.amount = moneyVal(el);
        scheduleRefresh();
      });
    });
    box.querySelectorAll('.del').forEach(function(b){
      var ev0 = state.events[+b.dataset.i];
      bindDel(b, function(){
        blurActiveIn(box);
        var idx = state.events.indexOf(ev0);
        if(idx >= 0){ state.events.splice(idx, 1); refresh(); }
      }, function(){
        if(!ev0) return null;
        return {title:isExpense?'Xóa sự kiện chi?':'Xóa sự kiện thu?', html:'Xóa <b>'+esc(ev0.label||'sự kiện không tên')+'</b> năm thứ '+
          numText(ev0.y)+' ('+ymToStr(NOW+Math.round(ev0.y*12))+'), '+fmtMoney(ev0.amount)+' đ (giá hiện tại).'};
      });
    });
  });
}

/* ＋ Thêm giai đoạn thu nhập (kiểu ＋ Thêm giai đoạn đóng của Tab 3): dòng mới bắt đầu sau mốc kết
   thúc XÁC ĐỊNH muộn nhất, không sớm hơn năm hiện tại; nếu có dòng mở “đến nghỉ hưu” thì nhảy qua
   khoảng hiệu lực của nó (đến hết tháng đủ tuổi nghỉ hưu người chính) kẻo gợi ý năm tạo pha chồng
   lấn — số liệu gợi ý sẵn, người dùng sửa trực tiếp ngay trên dòng. */
function newPlot(){ return {id:'property-'+Date.now()+'-'+Math.random().toString(36).slice(2), label:'BĐS '+(state.landPlots.length+1), ownYear:null, area:100, total:2500000000, sellable:false, saleYear:null, salePrice:null, rent:false, rentVnd:0, rentFromYear:null, rentGrowth:2, expenses:[]}; }
$('addPlot').onclick = function(){ state.landPlots.push(newPlot()); refresh(false); };
$('addMs').onclick = function(){
  var list=state.milestones;
  var last=list.reduce(function(year,m){return Number.isInteger(m.y)?Math.max(year,m.y):year;},0);
  if(last>=100){
    appDialog({title:'Đã tới mốc năm thứ 100',html:'Hãy sửa mốc cuối nếu muốn thay đổi mức chi từ năm đó.',okText:'Đã hiểu'});
    return;
  }
  var added={y:last+1,label:'Mốc mới',monthly:10000000};
  list.push(added);
  list.sort(function(a,b){return a.y-b.y;});
  refresh();
  var row=$('msList').querySelector('[data-o="'+objToken(added)+'"]');
  if(row)requestAnimationFrame(function(){row.scrollIntoView({block:'nearest'});});
};
/* Khoản cố định mới mặc định 0 đ nằm SAU mốc cuối cùng của nhóm — đúng quy ước "thêm mốc 0 ở cuối để
   kết thúc khoản" (mốc có hiệu lực từ đầu năm thứ của nó); số tiền thật người dùng tự sửa. */
$('addFixedMs').onclick = function(){
  var arr = state.fixedMilestones = state.fixedMilestones||[], last = arr.length ? Math.max.apply(null, arr.map(function(m){return m.y;})) : -1;
  var y = Math.max(0, last+1); while(arr.some(function(m){return m.y===y;}))y++;
  arr.push({y:y, label:'Khoản cố định', monthly:0}); arr.sort(function(a,b){ return a.y-b.y; }); refresh(false);
};
function addEventRow(kind){
  var isExpense=kind==='chi';
  var last=state.events.reduce(function(year,e){
    return e.kind===kind&&Number.isInteger(e.y)?Math.max(year,e.y):year;
  },-1);
  var added={y:last<0?5:Math.min(last+1,100),kind:kind,
    label:isExpense?'Sự kiện chi':'Thu lớn',amount:isExpense?100000000:200000000};
  state.events.push(added);
  state.events.sort(function(a,b){return a.y-b.y;});
  refresh();
  var row=$(isExpense?'evChiList':'evThuList').querySelector('[data-o="'+objToken(added)+'"]');
  if(row)requestAnimationFrame(function(){row.scrollIntoView({block:'nearest'});});
}
$('addEvChi').onclick = function(){addEventRow('chi');};
$('addEvThu').onclick = function(){addEventRow('thu');};

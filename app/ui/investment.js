'use strict';
/* [ui/investment.js] Tab 6 — trình kéo lợi suất theo năm cho 3 chuỗi (vàng/CP/BĐS): kéo chấm giữ hình
   dạng log 12 tháng của năm đó, đổi CAGR/σ tạo lại chuỗi (core/series.js), Sinh chuỗi đổi seed.
   GHI state.series[key] (kéo chấm sửa trực tiếp chuỗi tháng).
   Biểu đồ lãi vay thứ tư là đường bậc thang từ debtFloatingRates; có bộ sinh
   kịch bản lãi riêng theo năm, không dùng mô hình lợi suất tài sản. */
/* ---- Trình kéo lợi suất: hiển thị điểm THEO NĂM cho gọn; chuỗi chi tiết THEO THÁNG (ẩn) dùng tính NAV từng tháng ---- */
/* A quick swipe scrolls; only a stationary hold on a point starts editing. */
function bindChartDrag(svg, tip, start, move, end){
  svg.addEventListener('pointerdown', function(ev){ if(ev.pointerType !== 'touch' && (ev.button === undefined || ev.button === 0)) start(ev); });
  svg.addEventListener('pointermove', function(ev){ if(ev.pointerType !== 'touch') move(ev); });
  svg.addEventListener('pointerup', function(ev){ if(ev.pointerType !== 'touch') end(ev); });
  svg.addEventListener('pointercancel', function(ev){ if(ev.pointerType !== 'touch') end(ev); });

  var initial, dot, timer, armed, offsetY, hideTimer;
  function preview(finger){
    var rect = dot.getBoundingClientRect();
    move({clientX:rect.left+rect.width/2,clientY:rect.top+rect.height/2,preview:true});
    positionTouchTip(tip,finger);
  }
  function finish(){
    clearTimeout(timer);
    if(!initial) return;
    if(armed) end({});
    var selected = dot;
    selected.classList.remove('hold-ready');
    hideTimer = setTimeout(function(){
      selected.classList.remove('finger-point');
      tip.style.display='none';
    },1800);
    initial = dot = null;
    armed = false;
  }
  svg.addEventListener('touchstart', function(ev){
    finish();
    if(ev.touches.length !== 1) return;
    clearTimeout(hideTimer);
    var old = svg.querySelector('.finger-point');
    if(old) old.classList.remove('finger-point');
    var finger = ev.touches[0], distance = Infinity, bestScore = Infinity;
    svg.querySelectorAll('circle[data-y]').forEach(function(point){
      var rect = point.getBoundingClientRect();
      var dx = rect.left+rect.width/2-finger.clientX;
      var dy = rect.top+rect.height/2-finger.clientY;
      var d = Math.hypot(dx,dy);
      var score = d <= 18 ? d : 19 + Math.abs(dx);
      if(score < bestScore){ bestScore=score; distance=d; dot=point; offsetY=dy; }
    });
    if(!dot) return;
    initial = finger;
    dot.classList.add('finger-point');
    preview(finger);
    if(distance>18) return;
    timer = setTimeout(function(){
      if(!svg.isConnected){ finish(); return; }
      armed = true;
      start({clientX:finger.clientX,clientY:finger.clientY,preventDefault:function(){}}, Number(dot.dataset.y));
      dot.classList.add('hold-ready');
      preview(finger);
    },350);
  }, {passive:true});
  svg.addEventListener('touchmove', function(ev){
    if(!initial) return;
    var touch = ev.touches[0];
    if(ev.touches.length !== 1 || !ev.cancelable){ finish(); return; }
    if(!armed){
      if(Math.hypot(touch.clientX-initial.clientX,touch.clientY-initial.clientY)>7){
        finish();
        tip.style.display='none';
      }
      return;
    }
    ev.preventDefault();
    move({clientX:touch.clientX,clientY:touch.clientY+offsetY});
    preview(touch);
  }, {passive:false});
  svg.addEventListener('touchend', finish);
  svg.addEventListener('touchcancel', finish);
}

function renderSeriesChart(boxId, key, title, color){
  /* R08 — kỳ mô phỏng sai: không dựng biểu đồ theo dữ liệu kỳ đó, hiện gợi ý sửa */
  var box0 = $(boxId);
  if(!Number.isInteger(state.simYears) || state.simYears < 1 || state.simYears > 100){
    var msg0 = '<div class="hint">Số năm mô phỏng không hợp lệ (1–100) — sửa ở Tab 1 để xem và chỉnh chuỗi lợi suất.</div>';
    if(box0.__html !== msg0){ box0.__html = msg0; box0.innerHTML = msg0; }
    return;
  }
  var arr = state.series[key], n = arr.length, meta = state.seriesMeta[key];
  var nY = Math.max(1, Math.ceil(n/12)); // số năm hiển thị (mỗi chấm = 1 năm)
  function yearRet(j){ var p=1; for(var q=12*j; q<12*j+12 && q<n; q++) p *= (1+arr[q]); return p-1; } // lợi suất gộp cả năm = tích 12 tháng
  var W=chartW(box0,1080), H=210, L=W<600?23:46, R=W<600?41:50, T=16, B=26, pr=W<600?3.5:5, ph=pr+1.5, pd=pr+2; /* pr/ph/pd = bán kính chấm thường/khi trỏ/khi kéo; khung hẹp (điện thoại) chấm nhỏ hơn để không dính nhau */
  var yMin=-0.65, yMax=0.80; // giới hạn kéo MỖI NĂM (khớp kẹp −65%…+80% của chuỗi sinh sẵn)
  function X(i){ return L + i/Math.max(1,n-1)*(W-L-R); }
  function Xy(j){ return X(Math.min(n-1, 12*j+11)); } // chấm năm j đặt tại CUỐI năm j — đúng thời điểm lợi suất năm đó hiện thực, ăn khớp trục thời gian với đường NAV theo tháng
  function Y(r){ return T + (1-(r-yMin)/(yMax-yMin))*(H-T-B); }
  var iMax=0, iMin=0, i, lo=0.5, hi=2, tickStep=1, jLo=0, jHi=1;
  function recomputeIdx(){
    var vv=1, mx=-1e18, mn=1e18;
    for(i=0;i<n;i++){ vv *= (1+arr[i]); if(vv>mx) mx=vv; if(vv<mn) mn=vv; }
    iMax = mx; iMin = mn;
    /* Trục phải căn theo MỐC NHÂN ĐÔI số tròn (…25/50/100/200/400…): các vạch cách ĐỀU nhau
       trên thang log (mỗi vạch ×2) và nhãn là số tròn — đúng chuẩn biểu đồ log chuyên nghiệp.
       Trước đây chia đều theo min→max của dữ liệu → nhãn lẻ kiểu 50/94/177/332/625 gây cảm giác "không đều". */
    jLo = Math.floor(Math.log(Math.max(1e-12, iMin))/Math.log(2));
    jHi = Math.ceil(Math.log(Math.max(Math.pow(2, jLo)*1.2, iMax))/Math.log(2));
    tickStep = 1; while((jHi - jLo)/tickStep > 8) tickStep *= 2; // chuỗi quá dài → nhảy vạch ×4, ×8…
    lo = Math.pow(2, jLo); hi = Math.pow(2, jHi);
  }
  recomputeIdx();
  /* Chỉ số tích luỹ vẽ theo THANG LOG — tăng luỹ tiến dài hạn = đường dốc đều, crash = phá xuống rõ — đúng cách đọc biểu đồ dài hạn chuyên nghiệp (trục tuyến tính làm đoạn đầu bị nén phẳng khi cuối kỳ tăng nhiều lần) */
  function Y2(iv){ var a=Math.log(lo), b=Math.log(hi), l=Math.log(Math.max(1e-12,iv)); return T + (1-(l-a)/(b-a))*(H-T-B); }
  function idxPath(){
    var vv=1, d='';
    for(var j=0;j<n;j++){ vv *= (1+arr[j]); d += (j?' L':'M')+X(j).toFixed(1)+','+Y2(vv).toFixed(1); }
    return d;
  }
  var cPct = Math.round(meta.cagr*1000)/10, sPct = Math.round(meta.sigma*1000)/10;
  function cagrYearly(a){ return Math.pow(1+seriesCAGR(a), 12)-1; } // CAGR tháng → quy ra năm
  /* U04 — tooltip cho giá trị đủ chính xác của tham số đang dùng (ô hiển thị làm tròn 0,1%) */
  var cagrTip='Ô hiển thị làm tròn 0,1%. Tham số CAGR chính xác: '+fmtNumVN(meta.cagr*100,4)+'%/năm · đường hiện tại thực tế: '+fmtNumVN(cagrYearly(arr)*100,4)+'%/năm';
  var limit=marketSigmaLimit(key);
  var sigmaTip='Độ lệch chuẩn mục tiêu: '+fmtNumVN(meta.sigma*100,4)+'%. '+
    (key==='land'?'Biên kịch bản có thể làm giảm biến động thực tế.':
      key==='cp'?'Độ lệch chuẩn lợi suất log tháng × √12. Từng năm có thể tăng hoặc giảm khác nhau.':
      'Mức dao động bị giới hạn theo dữ liệu tham chiếu nên có thể thấp hơn mức nhập.');
  var s = '<div class="top"><b>'+title+'</b><span class="badge" id="badge-'+key+'">'+(W<660?'':'Kịch bản này ')+pct(cagrYearly(arr))+'</span>'+
    '<span class="badge live" id="live-'+key+'">kéo để chỉnh</span>'+
    (W<1050?'<div class="scenario-fields">':'')+'<label title="'+esc(cagrTip)+'">'+(W<660?'Kỳ vọng %/năm':'Tăng trưởng kỳ vọng (%/năm)')+'<input type="text" inputmode="decimal" class="num" data-sm="cagr" data-key="'+key+'" value="'+vnNumStr(cPct)+'"></label>'+
    '<label title="'+esc(sigmaTip)+'">'+(W<660?'Độ lệch %':'Độ lệch chuẩn (%)')+'<input type="text" inputmode="decimal" class="num" data-sm="sigma" data-key="'+key+'" value="'+vnNumStr(sPct)+'"></label>'+
    '<button type="button" class="btn mini ghost" data-rg="'+key+'" title="Tạo lại biểu đồ theo mức tăng trưởng kỳ vọng"'+(W<660?' aria-label="Tạo kịch bản mới">⟳':'>⟳ Tạo kịch bản mới')+'</button>'+(W<1050?'</div>':'')+'</div>';
  if(key==='cp')s+='<div class="hint">Độ lệch chuẩn của chuỗi này: '+pct(annualizedVol(arr))+'. Kéo điểm cam để chỉnh từng năm.</div>';
  if(meta.sigma>limit)s+='<div class="hint" style="color:#92400e">Độ biến động được giới hạn ở '+fmtNumVN(limit*100,2)+'%/năm. Nhập cao hơn cũng không làm tăng biến động.</div>';
  s += '<div class="svgbox"><svg id="svg-'+key+'" viewBox="0 0 '+W+' '+H+'">';
  s += '<rect x="'+L+'" y="'+T+'" width="'+(W-L-R)+'" height="'+(H-T-B)+'" fill="#f8fafc"/>';
  /* Lưới ngang mờ đi theo TRỤC PHẢI (chỉ số tích luỹ — số tuyệt đối, mỗi vạch ×2 tùy mức tăng giảm,
     chuỗi dài thì nhảy ×4/×8 để số đường còn hợp lý) thay vì bước 20% cứng của trục % trái.
     Trục trái giữ đúng 1 đường đậm làm mốc: mức lợi suất 0%. */
  for(var jt=jLo; jt<=jHi; jt+=tickStep){
    var tiv = Math.pow(2, jt), ty = Y2(tiv);
    s += '<line x1="'+L+'" y1="'+ty+'" x2="'+(W-R)+'" y2="'+ty+'" stroke="#e8edf3"/>';
    s += '<line x1="'+(W-R)+'" y1="'+ty+'" x2="'+(W-R+4)+'" y2="'+ty+'" stroke="#64748b" stroke-width="1"/>';
    s += '<text x="'+(W-R+7)+'" y="'+(ty+4)+'" text-anchor="start" font-size="10" fill="#64748b" font-weight="600">'+fmtNumVN(tiv*100, 0)+'</text>';
  }
  s += '<line x1="'+L+'" y1="'+Y(0)+'" x2="'+(W-R)+'" y2="'+Y(0)+'" stroke="#cbd5e1" stroke-width="1.5"/>';
  s += '<text x="'+(L-6)+'" y="'+(Y(0)+4)+'" text-anchor="end" font-size="10" fill="#64748b" font-weight="600">0%</text>';
  s += '<path id="idx-'+key+'" d="'+idxPath()+'" fill="none" stroke="#94a3b8" stroke-width="2"/>'; // NAV tính từ chuỗi THÁNG — vẫn nhấp nhô từng tháng
  var barD = ''; for(var jb=0; jb<nY; jb++){ barD += (jb?' L':'M')+Xy(jb).toFixed(1)+','+Y(yearRet(jb)).toFixed(1); }
  s += '<path id="bars-'+key+'" d="'+barD+'" fill="none" stroke="'+color+'" stroke-width="1" stroke-opacity="0.35" stroke-dasharray="4 4"/>'; // đường nối các điểm lợi suất NĂM: mảnh, mờ, nét đứt
  for(var j2=0;j2<nY;j2++){
    s += '<circle class="pt" data-y="'+j2+'" cx="'+Xy(j2).toFixed(1)+'" cy="'+Y(yearRet(j2)).toFixed(1)+'" r="'+pr+'" fill="'+color+'" stroke="#fff" stroke-width="1.5"/>';
  }
  /* Nhãn năm mỗi 10 năm (120 tháng); khung hẹp thì nhảy bước đôi (chartW) tới khi cách nhau ≥ 56px —
     khung mặc định 1080 luôn đủ rộng nên bước giữ nguyên 120 như trước. */
  var yl=120; while((W-L-R)*yl/n < 56 && yl*2<=n) yl*=2;
  for(var yr=0; yr<n; yr+=yl){ s += '<text x="'+X(yr)+'" y="'+(H-8)+'" text-anchor="middle" font-size="10" fill="#64748b">năm '+Math.round(yr/12)+'</text>'; }
  if(W>=600) s += '<text x="'+(W-R-2)+'" y="'+(H-8)+'" text-anchor="end" font-size="10" fill="#94a3b8">tháng →</text>'; /* khung hẹp: chỗ này đã có nhãn năm cuối */
  s += '</svg></div>';
  var box = $(boxId);
  if(box.__html === s && box.__series===arr) return; /* F07 — không đổi thì giữ nguyên SVG/handler/focus (kéo chấm không bị ngắt) */
  box.__series=arr; box.__html = s; box.innerHTML = s;
  box.querySelectorAll('[data-sm]').forEach(function(inp){
    inp.addEventListener('change', function(){
      var value=numParseVN(inp.value)/100;state.seriesMeta[key][inp.dataset.sm]=value;
      var meta=state.seriesMeta[key];if(isFinite(value)&&meta.cagr>=-.65&&meta.cagr<=.8&&meta.sigma>=0&&meta.sigma<=.8)regenerateSeries(key,false);
      scheduleRefresh();
    });
  });
  var rb = box.querySelector('[data-rg]');
  if(rb) rb.onclick = function(){
    if(!Number.isInteger(state.simYears)||state.simYears<1||state.simYears>100||meta.cagr<-.65||meta.cagr>.8||meta.sigma<0||meta.sigma>.8){showSimulationError('Kiểm tra số năm, tăng trưởng và độ biến động.');return;}
    regenerateSeries(key,true);refresh();
  };
  var svg = box.querySelector('svg');
  var host = box.querySelector('.svgbox');
  var tip = document.createElement('div'); tip.className = 'tt'; host.appendChild(tip);
  var dragging = -1, hoverI = -1, dragShape = null;
  function toView(ev){
    var rect = svg.getBoundingClientRect();
    return { x:(ev.clientX-rect.left)*(W/rect.width), y:(ev.clientY-rect.top)*(H/rect.height) };
  }
  function idxUpTo(i2){ var vv=1; for(var q=0;q<=i2;q++) vv *= (1+arr[q]); return vv; }
  function nearestYear(px){ var mi = (px-L)/(W-L-R)*(n-1); return Math.max(0, Math.min(nY-1, Math.round((mi-11)/12))); } // Xy(j) = X(12j+11) → nghịch đảo theo j
  function startDrag(ev, year){
    var pt = toView(ev);
    var j2 = year === undefined ? nearestYear(pt.x) : year;
    dragging = j2;
    tip.style.display = 'none'; hoverI = -1;
    /* Keep the monthly pattern when editing an annual total: preserve the
       regime, clustered shocks and property smoothing within those 12 months. */
    var e0 = [], m0 = 0, d0;
    for(d0=0; d0<12; d0++){ var g0 = Math.log(1+arr[12*j2+d0]); e0.push(g0); m0 += g0; }
    m0 /= 12; for(d0=0; d0<12; d0++) e0[d0] -= m0;
    dragShape = e0;
    var c = svg.querySelector('circle[data-y="'+j2+'"]'); if(c) c.setAttribute('r',String(pd));
    if(svg.setPointerCapture){ try{ svg.setPointerCapture(ev.pointerId); }catch(e){} }
    ev.preventDefault();
  }
  function moveDrag(ev){
    var pt = toView(ev);
    if(dragging < 0 || ev.preview){ /* hover: hiện thông tin NĂM (lợi suất gộp + NAV cuối năm) */
      var jh = nearestYear(pt.x);
      var rh = yearRet(jh);
      var ivh = idxUpTo(Math.min(n-1, 12*jh+11)); // NAV tại cuối năm jh
      tip.innerHTML = '<div class="th">Năm '+jh+' · '+ymToStr(NOW+12*jh)+'–'+ymToStr(NOW+12*jh+11)+'</div>'+
        '<div class="tr"><span>Lợi suất năm</span><b style="color:'+(rh>=0?'#059669':'#dc2626')+'">'+(rh>=0?'+':'')+(rh*100).toFixed(1).replace('.',',')+'%</b></div>'+
        '<div class="tr"><span>NAV cuối năm (xuất phát 100)</span><b>'+fmtNumVN(ivh*100, 1)+'</b></div>';
      var sr = svg.getBoundingClientRect(), cr = host.getBoundingClientRect();
      var px = Xy(jh)*(sr.width/W) + (sr.left-cr.left);
      tip.style.display = 'block';
      tip.style.left = Math.max(4, Math.min(px+12, cr.width - tip.offsetWidth - 4))+'px';
      tip.style.top  = Math.max(4, Math.min(Y(rh)*(sr.height/H) + (sr.top-cr.top) - 16, cr.height - tip.offsetHeight - 4))+'px';
      if(hoverI >= 0 && hoverI !== jh){ var cp = svg.querySelector('circle[data-y="'+hoverI+'"]'); if(cp) cp.setAttribute('r',String(pr)); }
      var ch = svg.querySelector('circle[data-y="'+jh+'"]'); if(ch) ch.setAttribute('r',String(ph));
      hoverI = jh;
      return;
    }
    var r = Math.min(Math.max(yMin + (1-(pt.y-T)/(H-T-B))*(yMax-yMin), yMin), yMax);
    /* Shift each monthly log return equally so their compound equals r. */
    var cnt = 0, q0;
    for(q0=12*dragging; q0<12*dragging+12 && q0<n; q0++) cnt++;
    var per = Math.log(1+r)/cnt;
    for(q0=12*dragging; q0<12*dragging+12 && q0<n; q0++){
      arr[q0] = Math.exp(per + (dragShape ? dragShape[q0-12*dragging] : 0)) - 1;
    }
    var c = svg.querySelector('circle[data-y="'+dragging+'"]'); if(c) c.setAttribute('cy', Y(r).toFixed(1));
    var bp2 = svg.querySelector('#bars-'+key); if(bp2){ var bd2=''; for(var jb2=0;jb2<nY;jb2++){ bd2 += (jb2?' L':'M')+Xy(jb2).toFixed(1)+','+Y(yearRet(jb2)).toFixed(1); } bp2.setAttribute('d', bd2); }
    recomputeIdx();
    var pth = svg.querySelector('#idx-'+key); if(pth) pth.setAttribute('d', idxPath());
    var b = $('badge-'+key); if(b) b.textContent = (W<660?'':'Kịch bản này ')+pct(cagrYearly(arr));
    var lv = $('live-'+key); if(lv) lv.textContent = 'năm '+dragging+': '+(r*100).toFixed(1).replace('.',',')+'%';
  }
  svg.addEventListener('pointerleave', function(ev){ if(ev.pointerType==='touch') return;
    tip.style.display = 'none';
    if(hoverI >= 0){ var cp = svg.querySelector('circle[data-y="'+hoverI+'"]'); if(cp) cp.setAttribute('r',String(pr)); }
    hoverI = -1;
  });
  var lastIdx = -1;
  function endDrag(ev){
    if(dragging < 0) return;
    lastIdx = dragging; dragging = -1;
    try{
      if(svg.hasPointerCapture && ev && ev.pointerId !== undefined && svg.hasPointerCapture(ev.pointerId)) svg.releasePointerCapture(ev.pointerId);
    }catch(e){}
    var c = svg.querySelector('circle[data-y="'+lastIdx+'"]'); if(c) c.setAttribute('r',String(pr));
    var lv = $('live-'+key); if(lv) lv.textContent = 'kéo để chỉnh';
    // Trì hoãn vẽ lại khỏi chuỗi pointerup: tránh phá huỷ phần tử đang giữ pointer capture
    setTimeout(function(){ refresh(); }, 0);
  }
  bindChartDrag(svg, tip, startDrag, moveDrag, endDrag);
}

/* Kịch bản lãi vay: đường bậc thang theo năm, dùng chung cho mọi khoản thả nổi.
   Kéo tại một năm tạo/đổi mốc của chính năm đó; mức giữ tới mốc tiếp theo. */
function renderDebtRateChart(){
  var box=$('scDebtRate');
  if(!Number.isInteger(state.simYears)||state.simYears<1||state.simYears>100){
    box.innerHTML='<div class="hint">Sửa số năm mô phỏng ở Tab 1 để chỉnh lãi vay.</div>';box.__html=null;return;
  }
  var n=state.simYears,W=chartW(box,1080),H=210,L=W<600?36:48,R=22,T=18,B=29,pr=W<600?3:4.5,ph=pr+1.5; /* pr/ph = bán kính chấm thường/khi trỏ; khung hẹp chấm nhỏ hơn */
  var rates=Array.from({length:n},function(_,y){var v=debtFloatingRateAt(y*12);return finiteNumber(v)?v:8;});
  var top=Math.max(20,Math.ceil((Math.max.apply(null,rates)+4)/5)*5);
  function X(y){return L+y/Math.max(1,n-1)*(W-L-R);}
  function Y(v){return T+(1-v/top)*(H-T-B);}
  function stepPath(){
    var d='M'+X(0).toFixed(1)+','+Y(rates[0]).toFixed(1);
    for(var j=1;j<n;j++)d+=' H'+X(j).toFixed(1)+' V'+Y(rates[j]).toFixed(1);
    return d+' H'+(W-R);
  }
  var cfg=state.debtRateGenerator||{center:rates[0],swing:2};
  var s='<div class="top"><b>Lãi vay thả nổi (%/năm)</b><span class="badge live" id="debtRateLive">Kéo điểm năm để chỉnh</span>'+
    (W<1050?'<div class="scenario-fields">':'')+'<label title="Mức lãi trung tâm để sinh kịch bản; không tự đổi đường đang có">'+(W<660?'Trung tâm %':'Mức trung tâm %')+'<input type="text" inputmode="decimal" class="num" data-debt-gen="center" value="'+vnNumStr(cfg.center)+'"></label>'+
    '<label title="Mức lãi mỗi năm dao động tối đa quanh mức trung tâm, tính bằng điểm phần trăm">'+(W<660?'± điểm %':'Dao động ± điểm %')+'<input type="text" inputmode="decimal" class="num" data-debt-gen="swing" value="'+vnNumStr(cfg.swing)+'"></label>'+
    '<button type="button" class="btn mini ghost" data-debt-generate title="Sinh mức lãi thả nổi mới cho từng năm mô phỏng"'+(W<660?' aria-label="Tạo kịch bản mới">⟳':'>⟳ Tạo kịch bản mới')+'</button>'+(W<1050?'</div>':'')+'</div>'+
    '<div class="svgbox"><svg viewBox="0 0 '+W+' '+H+'" aria-label="Kịch bản lãi vay thả nổi theo năm">';
  for(var g=0;g<=4;g++){
    var val=top*g/4,y=Y(val);
    s+='<line x1="'+L+'" y1="'+y+'" x2="'+(W-R)+'" y2="'+y+'" stroke="#e8edf3"/>'+
      '<text x="'+(L-6)+'" y="'+(y+4)+'" text-anchor="end" font-size="10" fill="#64748b">'+vnNumStr(val)+'%</text>';
  }
  var labelStep=n<=8?1:n<=20?2:5; /* khung hẹp (chartW): nhảy bước tới khi hai nhãn cách ≥ 46px; khung 1080 luôn đủ rộng → giữ như trước */
  while((W-L-R)*labelStep/Math.max(1,n-1)<46&&labelStep*2<=n)labelStep=labelStep===1?2:labelStep===2?5:labelStep*2;
  for(var yr=0;yr<n;yr+=labelStep)s+='<text x="'+X(yr)+'" y="'+(H-7)+'" text-anchor="middle" font-size="10" fill="#64748b">năm '+yr+'</text>';
  s+='<path id="debtRatePath" d="'+stepPath()+'" fill="none" stroke="#dc2626" stroke-width="2.5"/>';
  for(var i=0;i<n;i++)s+='<circle class="pt" data-y="'+i+'" cx="'+X(i).toFixed(1)+'" cy="'+Y(rates[i]).toFixed(1)+'" r="'+pr+'" fill="'+((state.debtFloatingRates||[]).some(function(row){return row.fromY===i;})?'#dc2626':'#fca5a5')+'" stroke="#fff" stroke-width="1.3"/>';
  s+='</svg><div class="tt"></div></div>';
  if(box.__html===s)return;
  box.__html=s;box.innerHTML=s;
  box.querySelectorAll('[data-debt-gen]').forEach(function(inp){
    inp.addEventListener('change',function(){
      var v=numParseVN(inp.value);
      if(!finiteNumber(v)||v<0||v>100){showSimulationError('Mức trung tâm và dao động lãi vay phải từ 0 đến 100%.');inp.value=vnNumStr(cfg[inp.dataset.debtGen]);return;}
      state.debtRateGenerator[inp.dataset.debtGen]=v;scheduleRefresh();
    });
  });
  box.querySelector('[data-debt-generate]').onclick=function(){
    var centerInput=box.querySelector('[data-debt-gen="center"]'),swingInput=box.querySelector('[data-debt-gen="swing"]');
    var center=numParseVN(centerInput.value),swing=numParseVN(swingInput.value);
    if(!finiteNumber(center)||center<0||center>100||!finiteNumber(swing)||swing<0||swing>100){showSimulationError('Mức trung tâm và dao động lãi vay phải từ 0 đến 100%.');return;}
    state.debtRateGenerator={center:center,swing:swing};
    state.debtFloatingRates=generateDebtFloatingRates(n,center,swing,Math.floor(Math.random()*0x100000000));
    refresh();
  };
  var svg=box.querySelector('svg'),host=box.querySelector('.svgbox'),tip=box.querySelector('.tt'),drag=-1,changed=false,hover=-1;
  function point(ev){var r=svg.getBoundingClientRect();return {x:(ev.clientX-r.left)*W/r.width,y:(ev.clientY-r.top)*H/r.height};}
  function nearest(x){return Math.max(0,Math.min(n-1,Math.round((x-L)/(W-L-R)*(n-1))));}
  function showTip(yr,ev){
    tip.innerHTML='<div class="th">Năm '+yr+' · từ '+ymToStr(NOW+yr*12)+'</div><div class="tr"><span>Lãi vay thả nổi</span><b>'+vnNumStr(rates[yr])+'%/năm</b></div>';
    var r=svg.getBoundingClientRect(),cr=host.getBoundingClientRect(),px=X(yr)*r.width/W+r.left-cr.left;
    tip.style.display='block';tip.style.left=Math.max(4,Math.min(px+12,cr.width-tip.offsetWidth-4))+'px';
    tip.style.top=Math.max(4,Math.min(ev.clientY-cr.top-20,cr.height-tip.offsetHeight-4))+'px';
  }
  function startDrag(ev, year){
    drag=year === undefined ? nearest(point(ev).x) : year;changed=false;tip.style.display='none';
    if(svg.setPointerCapture)try{svg.setPointerCapture(ev.pointerId);}catch(e){}
    ev.preventDefault();
  }
  function moveDrag(ev){
    var p=point(ev);
    if(drag<0 || ev.preview){
      var y=nearest(p.x);
      if(hover>=0&&hover!==y){var old=svg.querySelector('circle[data-y="'+hover+'"]');if(old)old.setAttribute('r',String(pr));}
      var c=svg.querySelector('circle[data-y="'+y+'"]');if(c)c.setAttribute('r',String(ph));hover=y;showTip(y,ev);return;
    }
    var v=Math.round(Math.max(0,Math.min(100,(1-(p.y-T)/(H-T-B))*top))*10)/10;
    if(!changed&&drag+1<n&&!state.debtFloatingRates.some(function(r){return r.fromY===drag+1;}))
      state.debtFloatingRates.push({fromY:drag+1,rate:rates[drag+1]});
    var row=state.debtFloatingRates.find(function(r){return r.fromY===drag;});
    if(!row){row={fromY:drag,rate:v};state.debtFloatingRates.push(row);}
    row.rate=v;changed=true;
    for(var i=drag;i<n;i++){
      var next=debtFloatingRateAt(i*12);rates[i]=finiteNumber(next)?next:8;
      var c2=svg.querySelector('circle[data-y="'+i+'"]');if(c2){c2.setAttribute('cy',Y(rates[i]).toFixed(1));if(i===drag)c2.setAttribute('fill','#dc2626');}
    }
    svg.querySelector('#debtRatePath').setAttribute('d',stepPath());
    $('debtRateLive').textContent='năm '+drag+': '+vnNumStr(v)+'%/năm';showTip(drag,ev);
  }
  svg.addEventListener('pointerleave',function(ev){if(ev.pointerType==='touch')return;tip.style.display='none';if(hover>=0){var c=svg.querySelector('circle[data-y="'+hover+'"]');if(c)c.setAttribute('r',String(pr));}hover=-1;});
  function end(ev){
    if(drag<0)return;
    var selected=drag;drag=-1;try{if(svg.hasPointerCapture&&svg.hasPointerCapture(ev.pointerId))svg.releasePointerCapture(ev.pointerId);}catch(e){}
    $('debtRateLive').textContent='Kéo điểm năm để chỉnh';
    if(changed&&selected>0){
      var row=state.debtFloatingRates.find(function(r){return r.fromY===selected;});
      if(row&&row.rate===debtFloatingRateAt((selected-1)*12))state.debtFloatingRates.splice(state.debtFloatingRates.indexOf(row),1);
    }
    if(changed)setTimeout(function(){refresh();},0);
  }
  bindChartDrag(svg, tip, startDrag, moveDrag, end);
}

async function resetInvestmentDefaults(group){
  var plan=state,scenario=group==='scenarios';
  var ok=await appDialog({title:'Reset giá trị mặc định?',
    html:scenario?'Thay các đường lợi suất và lãi vay, kể cả điểm đã chỉnh.':'Chỉ đặt lại lãi suất, phí và chênh lệch mua–bán vàng.',
    okText:'Đặt lại',cancelText:'Hủy',danger:true});
  if(!ok||plan!==state)return;
  if(scenario){
    ['seriesMeta','seriesSeeds','scenarioSeed','debtFloatingRates','debtRateGenerator'].forEach(function(k){
      state[k]=JSON.parse(JSON.stringify(defaultState[k]));
    });
    state.series={gold:[],cp:[],land:[]};
    ['scGold','scCP','scLand','scDebtRate'].forEach(function(id){delete $(id).__html;});
  }else{
    state.rates=Object.assign({},defaultState.rates);
    state.goldSpread=defaultState.goldSpread;
    writeRateInputs();
  }
  refresh();
}

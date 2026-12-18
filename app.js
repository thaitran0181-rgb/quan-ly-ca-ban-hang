'use strict';

const DB_NAME = 'QuanLyCaBanHangLocalPWA';
const DB_VERSION = 1;
const STORE_STATE = 'state';
const STORE_SNAPSHOTS = 'snapshots';
const STATE_KEY = 'main';
const LOCAL_KEY = 'quan_ly_ca_ban_hang_pwa_v1';
const LEGACY_KEYS = ['sales_shift_manager_v2', 'quick_shift_tracker_v1'];
const DEFAULTS = { openingStock: 180, unitPrice: 15000, openingCash: 300000 };
const KEYS = ['cashSales', 'transferSales', 'cashGifts', 'transferGifts'];
const $ = id => document.getElementById(id);
let db = null;
let idb = null;
let storageMode = 'checking';
let writeQueue = Promise.resolve();
let writeRevision = 0;
let pendingCloseSnapshot = null;
let lastSavedAt = null;
let hasStorage = false;

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
};
const makeId = () => `shift_${Date.now()}_${Math.random().toString(36).slice(2,9)}`;
const parseJSON = value => { try { return JSON.parse(value); } catch (_) { return null; } };
const money = value => `${Math.round(Number(value)||0).toLocaleString('vi-VN')}đ`;
const number = (value, fallback=0) => {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
};
const fmtDate = value => {
  if (!value) return '';
  const [y,m,d] = value.split('-');
  return `${d}/${m}/${y}`;
};
const safe = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));

function blankCounts() { return { cashSales:0, transferSales:0, cashGifts:0, transferGifts:0 }; }
function newShift(config=DEFAULTS) {
  return { id:makeId(), date:today(), name:'', startedAt:new Date().toISOString(), closedAt:null,
    config:{ openingStock:number(config.openingStock,180), unitPrice:number(config.unitPrice,15000), openingCash:number(config.openingCash,300000) },
    counts:blankCounts() };
}
function normalizeShift(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const cfg = raw.config || raw.settings || {};
  const cnt = raw.counts || raw;
  const date = /^\d{4}-\d{2}-\d{2}$/.test(raw.date || '') ? raw.date : today();
  const counts = {};
  for (const key of KEYS) counts[key] = Math.floor(number(cnt[key], 0));
  return {
    id:String(raw.id || makeId()), date, name:String(raw.name || raw.shiftName || ''),
    startedAt:raw.startedAt || new Date().toISOString(), closedAt:raw.closedAt || null,
    config:{ openingStock:number(cfg.openingStock,180), unitPrice:number(cfg.unitPrice,15000), openingCash:number(cfg.openingCash,300000) },
    counts
  };
}
function normalizeDocument(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const candidate = raw.data || raw.db || raw;
  let activeRaw = candidate.active || candidate.current || candidate.currentShift || null;
  if (!activeRaw && KEYS.some(k => Object.prototype.hasOwnProperty.call(candidate,k))) {
    const migrated = newShift({openingStock:candidate.openingStock,unitPrice:candidate.unitPrice,openingCash:candidate.openingCash});
    migrated.counts = normalizeShift({counts:candidate}).counts;
    return { schema:1, revision:1, updatedAt:new Date().toISOString(), active:migrated, history:[] };
  }
  const active = normalizeShift(activeRaw);
  if (!active) return null;
  const history = Array.isArray(candidate.history) ? candidate.history.map(normalizeShift).filter(Boolean) : [];
  return { schema:1, revision:number(candidate.revision,0), updatedAt:candidate.updatedAt || new Date().toISOString(), active, history };
}
function calc(shift) {
  const c=shift.counts, g=shift.config;
  const paid=c.cashSales+c.transferSales, gifts=c.cashGifts+c.transferGifts;
  const cashRevenue=c.cashSales*g.unitPrice, transferRevenue=c.transferSales*g.unitPrice;
  return { paid, gifts, out:paid+gifts, left:g.openingStock-paid-gifts,
    cashRevenue, transferRevenue, revenue:cashRevenue+transferRevenue,
    cashEnd:g.openingCash+cashRevenue };
}
function setStatus(message, level='ok') {
  const el=$('saveStatus'); if(!el) return;
  el.textContent=message; el.className=`status${level==='warn'?' warn':level==='error'?' error':''}`;
}
function setStorageNotice(message, level='info') {
  const el=$('storageNotice'); if(!el) return;
  el.textContent=message; el.className=`notice ${level}`;
}
function openDatabase() {
  return new Promise((resolve,reject)=>{
    if (!('indexedDB' in window)) return reject(new Error('Thiết bị không hỗ trợ IndexedDB'));
    let request;
    try { request=indexedDB.open(DB_NAME,DB_VERSION); } catch(err) { reject(err); return; }
    request.onupgradeneeded=()=>{
      const database=request.result;
      if(!database.objectStoreNames.contains(STORE_STATE)) database.createObjectStore(STORE_STATE);
      if(!database.objectStoreNames.contains(STORE_SNAPSHOTS)) database.createObjectStore(STORE_SNAPSHOTS);
    };
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(request.error || new Error('Không mở được kho dữ liệu'));
    request.onblocked=()=>reject(new Error('Kho dữ liệu đang bị khóa bởi một phiên ứng dụng khác'));
  });
}
function idbRead(database) {
  return new Promise((resolve,reject)=>{
    const tx=database.transaction(STORE_STATE,'readonly');
    const req=tx.objectStore(STORE_STATE).get(STATE_KEY);
    req.onsuccess=()=>resolve(req.result || null);
    req.onerror=()=>reject(req.error || new Error('Không đọc được dữ liệu'));
    tx.onabort=()=>reject(tx.error || new Error('Giao dịch đọc bị hủy'));
  });
}
function idbWrite(database, document, makeSnapshot=false) {
  return new Promise((resolve,reject)=>{
    const stores = makeSnapshot ? [STORE_STATE,STORE_SNAPSHOTS] : [STORE_STATE];
    const tx=database.transaction(stores,'readwrite');
    tx.objectStore(STORE_STATE).put(document,STATE_KEY);
    if(makeSnapshot){
      const snaps=tx.objectStore(STORE_SNAPSHOTS);
      snaps.put(document,document.revision);
      const keysReq=snaps.getAllKeys();
      keysReq.onsuccess=()=>{
        const keys=(keysReq.result||[]).sort((a,b)=>Number(a)-Number(b));
        while(keys.length>8) snaps.delete(keys.shift());
      };
    }
    tx.oncomplete=()=>resolve(true);
    tx.onerror=()=>reject(tx.error || new Error('Không lưu được dữ liệu'));
    tx.onabort=()=>reject(tx.error || new Error('Giao dịch lưu bị hủy'));
  });
}
function readLocal() {
  try { return normalizeDocument(localStorage.getItem(LOCAL_KEY) ? parseJSON(localStorage.getItem(LOCAL_KEY)) : null); }
  catch (_) { return null; }
}
function writeLocal(document) {
  try { localStorage.setItem(LOCAL_KEY,JSON.stringify(document)); return true; }
  catch (_) { return false; }
}
function readLegacyLocal() {
  for(const key of LEGACY_KEYS){
    try{
      const data=parseJSON(localStorage.getItem(key));
      const normalized=normalizeDocument(data);
      if(normalized) return normalized;
    }catch(_){}
  }
  return null;
}
function cloneDocument() { return JSON.parse(JSON.stringify(db)); }
function enqueueSave({snapshot=false}={}) {
  if(!db) return Promise.reject(new Error('Dữ liệu chưa sẵn sàng'));
  db.revision=(db.revision||0)+1;
  db.updatedAt=new Date().toISOString();
  const copy=cloneDocument();
  // Ghi bản dự phòng đồng bộ trước khi xếp hàng giao dịch IndexedDB.
  const localOK=writeLocal(copy);
  writeRevision=copy.revision;
  writeQueue=writeQueue.catch(()=>{}).then(async()=>{
    if(idb){
      await idbWrite(idb,copy,snapshot || copy.revision%20===0);
      if(copy.revision===writeRevision){
        storageMode='IndexedDB'; hasStorage=true; lastSavedAt=new Date();
        setStatus('Đã lưu trên iPhone · '+lastSavedAt.toLocaleTimeString('vi-VN'));
      }
    } else if(localOK){
      storageMode='localStorage'; hasStorage=true; lastSavedAt=new Date();
      setStatus('Đã lưu cục bộ · '+lastSavedAt.toLocaleTimeString('vi-VN'));
    } else {
      storageMode='RAM'; hasStorage=false;
      setStatus('KHÔNG LƯU ĐƯỢC DỮ LIỆU', 'error');
      setStorageNotice('Trình duyệt không cấp bộ nhớ bền vững. Không nên tiếp tục ghi nhận bán hàng trên phiên này. Hãy cài ứng dụng từ địa chỉ HTTPS rồi mở lại.', 'warn');
      throw new Error('Không có bộ nhớ bền vững');
    }
  }).catch(err=>{
    if(localOK){
      storageMode='localStorage'; hasStorage=true;
      setStatus('Đã lưu dự phòng cục bộ · IndexedDB lỗi','warn');
      setStorageNotice('IndexedDB không ghi được; ứng dụng đang dùng bộ nhớ dự phòng localStorage. Hãy tạo file JSON sao lưu.', 'warn');
    } else {
      storageMode='RAM'; hasStorage=false;
      setStatus('KHÔNG LƯU ĐƯỢC DỮ LIỆU','error');
      setStorageNotice('Không thể lưu dữ liệu bền vững trên thiết bị. Ứng dụng chỉ còn dữ liệu tạm trong tab hiện tại.', 'warn');
    }
    throw err;
  });
  return writeQueue;
}

async function init() {
  setStatus('Đang mở kho dữ liệu…');
  if (location.protocol === 'file:' || !('serviceWorker' in navigator)) {
    setStorageNotice('Bạn đang mở bản HTML trực tiếp, chưa phải ứng dụng PWA đã cài. Trên iPhone, cách mở này không bảo đảm giữ dữ liệu khi đóng tab. Hãy triển khai qua HTTPS và Thêm vào màn hình chính theo hướng dẫn.', 'warn');
  }
  try {
    idb=await openDatabase();
    let fromIDB=normalizeDocument(await idbRead(idb));
    const fromLocal=readLocal();
    const legacy=(!fromIDB && !fromLocal) ? readLegacyLocal() : null;
    if(fromIDB && fromLocal && fromLocal.revision>fromIDB.revision) db=fromLocal;
    else db=fromIDB || fromLocal || legacy;
    if(!db) db={schema:1,revision:0,updatedAt:new Date().toISOString(),active:newShift(),history:[]};
    hasStorage=true; storageMode='IndexedDB';
    await idbWrite(idb,db, true);
    writeLocal(db);
    setStorageNotice('Đã kết nối kho dữ liệu IndexedDB trên thiết bị. Dữ liệu bán hàng không được gửi lên máy chủ.','info');
  } catch(err) {
    idb=null;
    db=readLocal() || readLegacyLocal() || {schema:1,revision:0,updatedAt:new Date().toISOString(),active:newShift(),history:[]};
    const localOK=writeLocal(db);
    hasStorage=localOK;
    storageMode=localOK?'localStorage':'RAM';
    setStorageNotice(localOK ? 'IndexedDB không khả dụng. Đang dùng localStorage trên thiết bị; cần sao lưu JSON thường xuyên.' : 'Không phát hiện bộ nhớ bền vững. Không nên dùng phiên này để ghi nhận giao dịch vì dữ liệu có thể mất khi đóng tab.','warn');
  }
  render();
  if(hasStorage){
    if(!db.revision) await enqueueSave({snapshot:true});
    else setStatus(storageMode==='IndexedDB'?'Đã tải dữ liệu đã lưu':'Đã tải dữ liệu dự phòng');
  } else setStatus('Chỉ lưu tạm trong phiên này','error');
}

function render() {
  if(!db) return;
  const s=db.active,c=s.counts,r=calc(s),g=s.config;
  for(const key of KEYS) $(key).textContent=String(c[key]);
  $('shiftDate').value=s.date; $('shiftName').value=s.name;
  $('openingStock').value=g.openingStock; $('unitPrice').value=g.unitPrice; $('openingCash').value=g.openingCash;
  $('cashPrice').textContent=money(g.unitPrice)+' / đơn'; $('transferPrice').textContent=money(g.unitPrice)+' / đơn';
  const values={stockLeft:r.left,stockOut:r.out,revenue:money(r.revenue),cashEnd:money(r.cashEnd),sCashSales:c.cashSales,sTransferSales:c.transferSales,sPaid:r.paid,sCashGifts:c.cashGifts,sTransferGifts:c.transferGifts,sGifts:r.gifts,sCashRevenue:money(r.cashRevenue),sTransferRevenue:money(r.transferRevenue),sRevenue:money(r.revenue)};
  for(const [id,value] of Object.entries(values)) $(id).textContent=String(value);
  $('stockWarning').textContent=r.left<0?'CẢNH BÁO: Hàng xuất đang vượt hàng đầu ca. Hãy kiểm tra lại số lượng.':'Hàng tồn = hàng đầu ca − hàng bán − hàng tặng.';
  $('stockWarning').style.color=r.left<0?'#b42318':'#667085';
  renderHistory();
}
async function changeCounter(key,delta) {
  if(!db || !KEYS.includes(key)) return;
  const next=db.active.counts[key]+delta;
  if(next<0){setStatus('Số lượng không thể nhỏ hơn 0','warn');return;}
  db.active.counts[key]=next; render();
  try { await enqueueSave(); }
  catch(err) { alert('Không xác nhận được việc lưu dữ liệu. Hãy tạo bản sao lưu JSON trước khi đóng ứng dụng.'); }
}
async function saveSettings() {
  const inputValues={openingStock:$('openingStock').value,unitPrice:$('unitPrice').value,openingCash:$('openingCash').value};
  for(const [key,value] of Object.entries(inputValues)){
    if(value==='' || !Number.isFinite(Number(value)) || Number(value)<0){alert('Vui lòng nhập giá trị hợp lệ và không âm.');render();return;}
  }
  db.active.config={openingStock:Number(inputValues.openingStock),unitPrice:Number(inputValues.unitPrice),openingCash:Number(inputValues.openingCash)};
  render();
  try { await enqueueSave(); alert('Đã lưu cài đặt đầu ca.'); }
  catch(_) { alert('Không thể xác nhận lưu cài đặt. Hãy sao lưu JSON.'); }
}
async function saveMeta() {
  db.active.date=$('shiftDate').value || today();
  db.active.name=$('shiftName').value;
  try { await enqueueSave(); } catch(_) { setStatus('Không lưu được thông tin ca','error'); }
}
function summaryMarkup(shift) {
  const c=shift.counts,r=calc(shift),g=shift.config;
  const line=(label,value)=>`<div class="detail"><span>${label}</span><b>${value}</b></div>`;
  return `
    <div class="summary-section"><h3>Thông tin ca</h3>${line('Ngày',fmtDate(shift.date))}${line('Tên ca',safe(shift.name||'Không đặt tên'))}${line('Hàng đầu ca',g.openingStock)}${line('Giá mỗi đơn',money(g.unitPrice))}${line('Tiền mặt đầu ca',money(g.openingCash))}</div>
    <div class="summary-section"><h3>Sản lượng</h3>${line('Bán tiền mặt',c.cashSales+' đơn')}${line('Bán chuyển khoản',c.transferSales+' đơn')}${line('Tổng đơn có thu tiền',r.paid+' đơn')}${line('Tặng theo đơn tiền mặt',c.cashGifts)}${line('Tặng theo đơn chuyển khoản',c.transferGifts)}${line('Tổng hàng tặng',r.gifts)}${line('Tổng hàng xuất',r.out)}${line('Hàng còn lại',r.left)}</div>
    <div class="summary-section"><h3>Doanh thu và tiền mặt</h3>${line('Doanh thu tiền mặt',money(r.cashRevenue))}${line('Doanh thu chuyển khoản',money(r.transferRevenue))}${line('Tổng doanh thu',money(r.revenue))}${line('Tiền mặt cuối ca',money(r.cashEnd))}</div>
    ${r.left<0?'<div class="notice warn">Cảnh báo: số hàng xuất đang vượt số hàng đầu ca. Vui lòng kiểm tra trước khi lưu ca.</div>':''}`;
}
function openCloseSummary() {
  if(!db) return;
  pendingCloseSnapshot=JSON.parse(JSON.stringify(db.active));
  $('summaryMeta').textContent='Kiểm tra số liệu dưới đây. Ca chưa được kết thúc cho đến khi bạn chọn “Lưu ca & mở ca mới”.';
  $('summaryContent').innerHTML=summaryMarkup(pendingCloseSnapshot);
  $('summaryModal').hidden=false;
  document.body.style.overflow='hidden';
}
function cancelCloseSummary() {
  $('summaryModal').hidden=true; document.body.style.overflow=''; pendingCloseSnapshot=null;
}
async function confirmCloseSummary() {
  if(!pendingCloseSnapshot || !db) return;
  const closed={...pendingCloseSnapshot,closedAt:new Date().toISOString()};
  const newActive=newShift(closed.config);
  db.history.unshift(closed);
  db.active=newActive;
  pendingCloseSnapshot=null;
  render();
  try {
    await enqueueSave({snapshot:true});
    $('summaryModal').hidden=true; document.body.style.overflow='';
    window.scrollTo({top:0,behavior:'smooth'});
    alert('Đã lưu ca vào lịch sử. Ca mới đã được mở.');
  } catch(err) {
    // Restore previous active shift and history if durable save failed.
    const justClosed=db.history.shift();
    db.active={...justClosed,closedAt:null};
    render();
    $('summaryModal').hidden=true; document.body.style.overflow='';
    alert('Không lưu được ca kết thúc. Ứng dụng đã giữ lại ca đang làm để tránh mất số liệu. Hãy tạo bản sao lưu JSON và kiểm tra quyền lưu trữ.');
  }
}
function renderHistory() {
  const filter=$('historyFilter').value;
  const items=db.history.filter(s=>!filter||s.date===filter);
  $('historyCount').textContent=db.history.length+' CA';
  if(!items.length){$('historyList').innerHTML=`<div class="empty">Chưa có ca đã lưu${filter?' trong ngày này':''}.</div>`;return;}
  $('historyList').innerHTML=items.map(s=>{
    const r=calc(s);
    return `<article class="history"><div class="row"><b>${safe((s.name?s.name+' · ':'')+fmtDate(s.date))}</b><span class="pill">ĐÃ LƯU</span></div><div class="history-meta">Kết thúc: ${s.closedAt?new Date(s.closedAt).toLocaleString('vi-VN'):'Không rõ'} · ${r.out} hàng xuất · Còn ${r.left}</div><div class="row"><span class="note">Doanh thu</span><b>${money(r.revenue)}</b></div><div class="history-actions"><button class="secondary" type="button" data-view="${safe(s.id)}">Xem chi tiết</button><button class="secondary" type="button" data-export="${safe(s.id)}">Xuất tổng kết TXT</button></div><div id="detail_${safe(s.id)}"></div></article>`;
  }).join('');
}
function viewHistory(id) {
  const s=db.history.find(x=>x.id===id); if(!s)return;
  const el=$('detail_'+id); if(!el)return;
  if(el.dataset.open==='1'){el.innerHTML='';el.dataset.open='0';return;}
  el.innerHTML=summaryMarkup(s); el.dataset.open='1';
}
function textSummary(shift) {
  const c=shift.counts,r=calc(shift),g=shift.config;
  return ['TỔNG KẾT CA BÁN HÀNG',`Ngày: ${fmtDate(shift.date)}`,`Tên ca: ${shift.name||'Không đặt tên'}`,`Hàng đầu ca: ${g.openingStock}`,`Giá mỗi đơn: ${money(g.unitPrice)}`,`Tiền mặt đầu ca: ${money(g.openingCash)}`,`Bán tiền mặt: ${c.cashSales} – ${money(r.cashRevenue)}`,`Bán chuyển khoản: ${c.transferSales} – ${money(r.transferRevenue)}`,`Tặng tiền mặt: ${c.cashGifts}`,`Tặng chuyển khoản: ${c.transferGifts}`,`Tổng hàng xuất: ${r.out}`,`Hàng còn: ${r.left}`,`Tổng doanh thu: ${money(r.revenue)}`,`Tiền mặt cuối ca: ${money(r.cashEnd)}`].join('\n');
}
function downloadFile(filename, content, type) {
  const blob=new Blob([content],{type});
  const url=URL.createObjectURL(blob);
  const link=document.createElement('a'); link.href=url; link.download=filename; link.style.display='none';
  document.body.appendChild(link); link.click(); link.remove();
  setTimeout(()=>URL.revokeObjectURL(url),5000);
}
function backup() {
  if(!db)return;
  const payload={app:'QuanLyCaBanHangLocalPWA',schema:1,exportedAt:new Date().toISOString(),data:db};
  downloadFile(`Sao_luu_ca_ban_hang_${today()}.json`,JSON.stringify(payload,null,2),'application/json');
  setStatus('Đã tạo file sao lưu · hãy lưu vào Tệp');
}
function exportShift(id) {
  const shift=db.history.find(x=>x.id===id); if(!shift)return;
  downloadFile(`Tong_ket_${shift.date}_${id}.txt`,textSummary(shift),'text/plain;charset=utf-8');
}
function csvCell(value){return '"'+String(value??'').replace(/"/g,'""')+'"';}
function exportCSV() {
  const rows=[['Ngày','Tên ca','Trạng thái','Hàng đầu ca','Giá mỗi đơn','Tiền mặt đầu ca','Bán tiền mặt','Bán chuyển khoản','Tặng tiền mặt','Tặng chuyển khoản','Tổng hàng xuất','Hàng còn','Doanh thu tiền mặt','Doanh thu chuyển khoản','Tổng doanh thu','Tiền mặt cuối ca']];
  const all=[...db.history.map(s=>({...s,status:'Đã kết thúc'})),{...db.active,status:'Đang mở'}].sort((a,b)=>a.date.localeCompare(b.date)||String(a.startedAt).localeCompare(String(b.startedAt)));
  for(const s of all){const r=calc(s),c=s.counts;rows.push([s.date,s.name,s.status,s.config.openingStock,s.config.unitPrice,s.config.openingCash,c.cashSales,c.transferSales,c.cashGifts,c.transferGifts,r.out,r.left,r.cashRevenue,r.transferRevenue,r.revenue,r.cashEnd]);}
  downloadFile(`Lich_su_ca_ban_hang_${today()}.csv`,'\ufeff'+rows.map(row=>row.map(csvCell).join(',')).join('\r\n'),'text/csv;charset=utf-8');
}
function aggregate(date) {
  const shifts=db.history.filter(s=>s.date===date);
  if(db.active.date===date) shifts.push(db.active);
  const out={shifts:shifts.length,paid:0,gifts:0,items:0,cash:0,transfer:0,revenue:0};
  for(const s of shifts){const r=calc(s);out.paid+=r.paid;out.gifts+=r.gifts;out.items+=r.out;out.cash+=r.cashRevenue;out.transfer+=r.transferRevenue;out.revenue+=r.revenue;}
  return out;
}
function compareDates() {
  const a=$('compareA').value,b=$('compareB').value;
  if(!a||!b){alert('Vui lòng chọn đủ hai ngày.');return;}
  if(a===b){alert('Hãy chọn hai ngày khác nhau.');return;}
  const x=aggregate(a),y=aggregate(b);
  const rows=[['Số ca',x.shifts,y.shifts],['Đơn có thu tiền',x.paid,y.paid],['Hàng tặng',x.gifts,y.gifts],['Tổng hàng xuất',x.items,y.items],['Doanh thu tiền mặt',money(x.cash),money(y.cash)],['Doanh thu chuyển khoản',money(x.transfer),money(y.transfer)],['Tổng doanh thu',money(x.revenue),money(y.revenue)]];
  $('compareResult').innerHTML=`<div class="history"><b>${fmtDate(a)} và ${fmtDate(b)}</b>${rows.map(([label,v,w])=>`<div class="detail"><span>${label}</span><b>${v} / ${w}</b></div>`).join('')}<p class="note">Thứ tự hiển thị: ngày thứ nhất / ngày thứ hai.</p></div>`;
}
function readFile(file) {
  return new Promise((resolve,reject)=>{
    if(file.text){file.text().then(resolve,reject);return;}
    const reader=new FileReader();reader.onload=()=>resolve(String(reader.result||''));reader.onerror=()=>reject(reader.error);reader.readAsText(file);
  });
}
async function restoreBackup() {
  const file=$('restoreFile').files?.[0];
  if(!file){alert('Hãy chọn file JSON sao lưu trước.');return;}
  let raw;
  try{raw=parseJSON(await readFile(file));}catch(err){alert('Không đọc được file sao lưu.');return;}
  const restored=normalizeDocument(raw);
  if(!restored){alert('File không đúng định dạng hoặc không có dữ liệu ca hợp lệ.');return;}
  if(!confirm('Khôi phục sẽ thay dữ liệu hiện tại. Bạn đã lưu bản sao lưu hiện tại ra ứng dụng Tệp chưa?'))return;
  const previous=db;
  db=restored;
  render();
  try{
    await enqueueSave({snapshot:true});
    alert('Đã khôi phục dữ liệu. Vui lòng kiểm tra ca hiện tại và lịch sử.');
    $('restoreFile').value='';
  }catch(err){db=previous;writeLocal(previous);if(idb){try{await idbWrite(idb,previous,true);}catch(_){}}render();alert('Khôi phục không lưu được. Dữ liệu trước đó đã được giữ lại; hãy kiểm tra và sao lưu JSON.');}
}

// Delegated handlers work for both normal taps and dynamically rendered history buttons.
document.addEventListener('click',event=>{
  const button=event.target.closest('button'); if(!button)return;
  if(button.dataset.counter){changeCounter(button.dataset.counter,Number(button.dataset.delta));return;}
  if(button.dataset.view){viewHistory(button.dataset.view);return;}
  if(button.dataset.export){exportShift(button.dataset.export);return;}
});
$('saveSettings').addEventListener('click',saveSettings);
$('closeShift').addEventListener('click',openCloseSummary);
$('cancelClose').addEventListener('click',cancelCloseSummary);
$('confirmClose').addEventListener('click',confirmCloseSummary);
$('shiftDate').addEventListener('change',saveMeta);
$('shiftName').addEventListener('change',saveMeta);
$('historyFilter').addEventListener('change',renderHistory);
$('compareBtn').addEventListener('click',compareDates);
$('backupBtn').addEventListener('click',backup);
$('csvBtn').addEventListener('click',exportCSV);
$('restoreBtn').addEventListener('click',restoreBackup);
window.addEventListener('pagehide',()=>{if(db)writeLocal(db);});
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden'&&db)writeLocal(db);});

if('serviceWorker' in navigator && /^https?:$/.test(location.protocol)){
  window.addEventListener('load',()=>navigator.serviceWorker.register('./sw.js').then(()=>{}).catch(()=>setStorageNotice('Không đăng ký được chế độ ngoại tuyến. Hãy tải lại trang khi có mạng để thử lại.','warn')));
}
init().catch(err=>{console.error(err);setStatus('Lỗi khởi tạo kho dữ liệu','error');setStorageNotice('Ứng dụng không thể mở kho dữ liệu. Không nên nhập giao dịch cho đến khi cài lại đúng theo hướng dẫn.','warn');});

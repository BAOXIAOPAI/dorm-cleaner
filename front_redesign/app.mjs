import { createDemo, actor, assignee, nextAssignee, startPoll, vote, complete, addTask, reorder, switchActor, expirePolls, resolvePoll, validateSnapshot } from './model.mjs';

const STORE = 'dorm-cleaner.front-redesign.v1';
const app = document.querySelector('#app');
const sheet = document.querySelector('#sheet');
const toastEl = document.querySelector('#toast');
const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const paths = {
  home:'<path d="m3 10 9-7 9 7v11H3V10Z"/><path d="M9 21v-8h6v8"/>',
  clean:'<rect x="4" y="3" width="16" height="18" rx="3"/><path d="m8 12 3 3 5-6M9 3v2h6V3"/>',
  people:'<circle cx="9" cy="8" r="3"/><path d="M3 21v-3a6 6 0 0 1 12 0v3M16 5a3 3 0 0 1 0 6m2 4a5 5 0 0 1 3 5"/>',
  history:'<path d="M3 11a9 9 0 1 1 2 7M3 4v7h7m2-4v6l4 2"/>',
  arrow:'<path d="M4 12h16m-6-6 6 6-6 6"/>',
  chevron:'<path d="m9 5 7 7-7 7"/>',
  down:'<path d="m6 9 6 6 6-6"/>',
  up:'<path d="m6 15 6-6 6 6"/>',
  close:'<path d="m6 6 12 12M6 18 18 6"/>',
  check:'<path d="m5 12 4 4L19 6"/>',
  checked:'<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>',
  plus:'<path d="M12 5v14M5 12h14"/>',
  copy:'<rect x="8" y="8" width="12" height="13" rx="2"/><path d="M16 8V4a1 1 0 0 0-1-1H4a1 1 0 0 0-1 1v12a1 1 0 0 0 1 1h4"/>',
  lock:'<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 5v2"/>',
  clock:'<circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 2"/>',
  more:'<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
  refresh:'<path d="M20 7a9 9 0 0 0-15-1L3 9m0-6v6h6m-5 8a9 9 0 0 0 15 1l2-3m0 6v-6h-6"/>',
  leaf:'<path d="M20 3C7 2 2 9 6 16s15 5 14-13Z"/><path d="M4 21 15 10"/>',
  edit:'<path d="m15 4 5 5M4 20l5-1L21 7a2 2 0 0 0-5-4L4 15v5Z"/>',
  info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v6m0-10v.5"/>',
  exit:'<path d="M9 4H4v16h5m5-14 6 6-6 6M8 12h12"/>'
};
const icon = name => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name] || paths.info}</svg>`;
const member = id => state.members.find(m => m.id === id);
const avatar = (m, extra = '') => `<span class="avatar ${esc(m?.tone || '')} ${extra}" aria-hidden="true">${esc(m?.name?.slice(-1) || '—')}</span>`;
const person = (m, subtitle = '') => `<div class="person">${avatar(m)}<div><strong>${esc(m?.name || '暂未排班')}</strong>${subtitle ? `<small>${esc(subtitle)}</small>` : ''}</div></div>`;
const formatDate = (value, options = {}) => new Intl.DateTimeFormat('zh-CN', options).format(new Date(value));
const relative = value => {
  if (!value) return '还没有打扫记录';
  const days = Math.floor((new Date().setHours(0,0,0,0) - new Date(value).setHours(0,0,0,0)) / 86400000);
  return days === 0 ? '今天' : days === 1 ? '昨天' : days < 7 ? `${days} 天前` : formatDate(value, {month:'numeric',day:'numeric'});
};
const countAgree = task => task.poll?.votes.filter(v => v.decision === 'AGREE').length || 0;
let storageError = '';
let storageBlocked = false;
let state;
try {
  const raw = localStorage.getItem(STORE);
  state = raw ? JSON.parse(raw) : createDemo();
  if (!validateSnapshot(state)) throw new Error('invalid demo data');
} catch {
  state = createDemo(); storageBlocked = true;
  storageError = '未能读取上次的设计预览。本次使用临时演示，原存档保留。';
}
expirePolls(state);
let lastFocus = null;
let toastTimer;
let modalKey = '';
let modalDirty = false;
let draftOrder = [];
let pendingNavigation = null;
let editingNodes = null;
let editingFocus = null;
let renderedRoute = null;
let acceptedHash = location.hash;
let working = false;
const viewTitles = {home:'清洁',roster:'排班',records:'记录',entry:'入舍'};
function route() {
  const [page, query] = (location.hash.slice(1) || 'home').split('?');
  return {page: Object.hasOwn(viewTitles,page) ? page : 'home', params:new URLSearchParams(query)};
}
function url(page, params = {}) {
  const q = new URLSearchParams(Object.entries(params).filter(([,v]) => v !== '' && v !== null && v !== undefined));
  return `#${page}${q.size ? '?' + q : ''}`;
}
function navigate(page, params = {}) { location.hash = url(page, params); }
function openModal(view, task) {
  lastFocus = document.activeElement;
  const {page,params} = route();
  params.set('view',view);
  if (task) params.set('task',task); else params.delete('task');
  location.hash = url(page,Object.fromEntries(params));
}
function closeModal() {
  if (editingNodes) { sheet.replaceChildren(...editingNodes); editingNodes=null; pendingNavigation=null; editingFocus?.focus({preventScroll:true}); return; }
  if (modalDirty) { pendingNavigation = () => actuallyClose(); discardDialog(); return; }
  actuallyClose();
}
function actuallyClose() {
  modalDirty = false;
  const {page,params} = route(); params.delete('view'); params.delete('task');
  navigate(page,Object.fromEntries(params));
}
function toast(message) {
  clearTimeout(toastTimer); toastEl.textContent = message; toastEl.classList.add('visible');
  toastTimer = setTimeout(() => toastEl.classList.remove('visible'),3500);
}
function commit(fn, message) {
  if (working) return;
  working = true;
  try {
    const next = structuredClone(state); fn(next);
    if (!storageBlocked) localStorage.setItem(STORE,JSON.stringify(next));
    state = next; modalDirty = false; actuallyClose(); render(true);
    if (message) toast(typeof message === 'function' ? message() : message);
  } catch(error) { showError(error.message || '保存失败，请重试；当前内容已保留。'); }
  finally { working = false; }
}
function showError(message) {
  const node = sheet.open && sheet.querySelector('.form-error');
  if (node) { node.textContent = message; node.hidden = false; node.focus(); }
  else toast(message);
}
function navLink(page, label, glyph) {
  const active = route().page === page;
  return `<a href="#${page}"${active ? ' aria-current="page"' : ''}>${icon(glyph)}<span>${label}</span></a>`;
}
function brand(){ return '<div class="brand"><img src="./assets/mark.svg" width="34" height="34" alt=""><div>合住<span class="brand-en" translate="no">a little care, together.</span></div></div>'; }
function shell(body) {
  const me = actor(state), title = viewTitles[route().page];
  return `<div class="layout"><aside class="sidebar" aria-label="侧栏">${brand()}
    <button class="room-switch" data-action="room"><div><strong>${esc(state.dorm.name)}</strong><small>${state.members.length} 位室友 · 演示宿舍</small></div>${icon('down')}</button>
    <nav class="nav" aria-label="主导航">${navLink('home','清洁','clean')}${navLink('roster','排班','people')}${navLink('records','记录','history')}</nav>
    <div class="side-bottom"><div class="preview-label">独立设计预览</div><button class="profile" data-action="actors">${avatar(me)}<div><strong>${esc(me.name)}</strong><small>${me.role === 'LEADER' ? '舍长' : '室友'} · 切换体验身份</small></div>${icon('more')}</button></div>
    </aside><div class="canvas"><header class="topbar"><div class="breadcrumb">${esc(state.dorm.name)}${icon('chevron')}<span>${title}</span></div>
      <div class="top-meta"><small>设计预览 · 数据仅保存在此浏览器</small><button data-action="actors" class="icon-btn" aria-label="切换演示身份">${avatar(me)}</button></div>
      <div class="mobile-brand"><div style="display:flex;align-items:center;gap:12px">${brand()}<button class="room-top" data-action="room">${esc(state.dorm.name)}${icon('down')}</button></div><button class="mobile-profile" data-action="actors" aria-label="当前${esc(me.name)}，切换演示身份"><span class="preview-tag">设计预览</span>${avatar(me)}</button></div></header>
      <main id="main" class="content" tabindex="-1">${storageError ? `<div class="empty" role="status"><p>${esc(storageError)}</p><button class="text-btn" data-action="reset">重新开始演示</button></div>` : ''}${body}
      <footer class="bottom-note"><span>一点小事，一起照顾。</span><button class="text-btn" data-action="about">独立交互原型 ${icon('info')}</button></footer></main></div>
    <nav class="bottom-nav" aria-label="底部导航">${navLink('home','清洁','clean')}${navLink('roster','排班','people')}${navLink('records','记录','history')}</nav></div>`;
}
function heading(title, subtitle, action = '') {
  return `<div class="page-heading"><div><h1>${title}</h1><p>${subtitle}</p></div>${action}</div>`;
}
function routeInline(task) {
  const current = assignee(state,task), next = nextAssignee(state,task);
  return `<div class="route-inline"><div class="route-person"><span class="tiny">当班</span>${avatar(current)}<span>${esc(current?.name)}</span></div>${icon('arrow')}<div class="route-person"><span class="tiny">下一位</span>${avatar(next)}<span>${esc(next?.name)}</span></div></div>`;
}
function status(task) {
  const statusInfo = {CLEAN:['clean','目前整洁'],VOTING:['voting','投票中'],PENDING_CLEAN:['pending','待打扫']};
  const [cls,label] = statusInfo[task.status]; return `<span class="status ${cls}">${label}</span>`;
}
function meter(task) {
  return `<div class="vote-meter"><div class="meter-caption"><span>${countAgree(task)} 人认为需要打扫</span><span class="muted">${task.poll.threshold} 票即通过</span></div><div class="track" role="progressbar" aria-label="赞成票" aria-valuemin="0" aria-valuemax="${task.poll.threshold}" aria-valuenow="${countAgree(task)}"><span style="width:${Math.min(100,countAgree(task)/task.poll.threshold*100)}%"></span></div></div>`;
}
function taskCard(task) {
  const me = actor(state), target = assignee(state,task);
  const mine = task.poll?.votes.find(v=>v.memberId===me.id);
  const canComplete = target?.id===me.id || me.role==='LEADER';
  const actionLabel = task.status==='CLEAN' ? '发起投票' : task.status==='VOTING' ? (mine ? '查看投票' : '参与投票') : (canComplete ? '确认完成' : '查看详情');
  const action = task.status==='CLEAN' ? 'start' : task.status==='VOTING' ? 'poll' : 'complete';
  return `<article class="task-card"><div class="task-top"><h3>${esc(task.title)}</h3>${status(task)}</div><p class="task-desc">${esc(task.description)}</p>
    <div class="task-middle">${person(target,target?.id === me.id ? '本轮当班 · 你' : '本轮当班')}<button class="task-action" data-action="${action}" data-task="${esc(task.id)}">${actionLabel}${icon('chevron')}</button></div>
    ${task.status==='VOTING' ? meter(task) : ''}
    <div class="task-bottom"><span>${task.status==='VOTING' ? (mine ? `你已选择${mine.decision==='AGREE'?'需要打扫':'暂时不用'}` : `${esc(member(task.poll.initiatorId)?.name)} 发起了投票`) : task.lastCleanedAt ? `${relative(task.lastCleanedAt)} · ${esc(task.lastCleanedByName)} 已打扫` : '完成第一轮后，这里会留下记录'}</span><button data-action="detail" data-task="${esc(task.id)}">轮值详情 ${icon('chevron')}</button></div></article>`;
}
function spotlight() {
  const me=actor(state);
  const mine=state.tasks.filter(t=>t.status==='PENDING_CLEAN'&&assignee(state,t)?.id===me.id);
  const needsVote=state.tasks.find(t=>t.status==='VOTING'&&!t.poll.votes.some(v=>v.memberId===me.id)&&t.poll.eligibleIds.includes(me.id));
  const waiting=state.tasks.find(t=>t.status==='PENDING_CLEAN');
  const task=mine[0]||needsVote||waiting||state.tasks.find(t=>t.status==='VOTING');
  if (!task) return `<section class="attention"><div class="section-head"><h2>这会儿，干干净净</h2>${icon('leaf')}</div><p class="attention-title">小事做完，安心休息。</p><p class="attention-copy">没有待你处理的清洁事项。发现哪里需要打扫，随时发起投票。</p><div class="attention-footer"><small>按需轮值，不设固定打扫日。</small><a class="btn secondary" href="#home?filter=all">看看清洁项目 ${icon('arrow')}</a></div></section>`;
  const isMine=mine.includes(task), isVoting=task.status==='VOTING';
  const awaitingMe = isVoting && !!needsVote;
  return `<section class="attention"><div class="section-head"><h2>${isMine?'待你完成':isVoting?(awaitingMe?'听听你的意见':'等待室友的意见'):'室友正在照顾这间寝室'}</h2><span>${isVoting?icon('people'):icon('clock')}${isVoting?`还需 ${task.poll.threshold-countAgree(task)} 票通过`:'本轮清洁'}</span></div>
    <div class="attention-main"><div><h2 class="attention-title">${esc(task.title)}，${isMine?'轮到你了':isVoting?(awaitingMe?'需要打扫吗？':'投票进行中'):`${esc(assignee(state,task)?.name)} 当班`}</h2><p class="attention-copy">${isVoting?awaitingMe?`${esc(member(task.poll.initiatorId)?.name)} 邀请你一起确认。半数室友赞成即生效。`:'你的选择已记录，等其他室友确认。投票结束前可以改投。':isMine?'室友已确认需要打扫，收拾好后记一下。':'完成后会自动交给下一位，公平轮着来。'}</p></div>${avatar(assignee(state,task))}</div>
    ${routeInline(task)}<div class="attention-footer"><small>${isVoting?`${countAgree(task)} / ${task.poll.threshold} 票赞成 · ${awaitingMe?'等待你的选择':'等待室友确认'}`:'确认后留下记录，轮值自动往后一步。'}</small><button class="btn primary" data-action="${isVoting?'poll':'complete'}" data-task="${esc(task.id)}">${isVoting?(awaitingMe?'去投一票':'查看投票'):isMine?'我打扫好了':me.role==='LEADER'?'代确认完成':'查看进展'}${icon('arrow')}</button></div></section>`;
}
function roomPanel() {
  return `<section class="room-panel"><div class="room-title"><div><div class="room-number num">602</div><small>这间寝室，我们一起照顾</small></div>${icon('home')}</div><div class="room-members">${state.members.map(m=>`<div class="member-row">${person(m)}<span class="role">${m.id===state.currentMemberId?'你':m.role==='LEADER'?'舍长':'室友'}</span></div>`).join('')}</div><div class="invite"><div><small>寝室邀请码</small><strong class="num">${esc(state.dorm.code)}</strong></div><button class="text-btn" data-action="copy">复制 ${icon('copy')}</button></div></section>`;
}
function recent() {
  return `<section class="section-gap"><div class="section-head"><h2>最近的小事</h2><a class="text-btn" href="#records">全部 ${icon('chevron')}</a></div><div class="recent-list">${state.logs.slice(0,3).map(log=>`<div class="recent-row"><span class="recent-mark">${icon('checked')}</span><div><p>${esc(log.memberName)} 打扫了${esc(log.taskTitle)}</p><small>${relative(log.cleanedAt)} · ${formatDate(log.cleanedAt,{hour:'2-digit',minute:'2-digit'})}</small></div></div>`).join('') || '<p class="quiet-note">还没有记录，完成第一件清洁小事吧。</p>'}</div></section>`;
}
function homePage() {
  const me=actor(state), mine=state.tasks.filter(t=>t.status==='PENDING_CLEAN'&&assignee(state,t)?.id===me.id).length;
  const active=state.tasks.filter(t=>t.status!=='CLEAN').length;
  const filter=route().params.get('filter')||'all';
  const filters=[['all','全部',state.tasks.length],['mine','与我有关',state.tasks.filter(t=>assignee(state,t)?.id===me.id || (t.status==='VOTING'&&t.poll.eligibleIds.includes(me.id))).length],['clean','目前整洁',state.tasks.filter(t=>t.status==='CLEAN').length]];
  const tasks=state.tasks.filter(t=>filter==='mine' ? assignee(state,t)?.id===me.id||(t.status==='VOTING'&&t.poll.eligibleIds.includes(me.id)) : filter==='clean'?t.status==='CLEAN':true);
  const subtitle=mine?`有 ${mine} 件清洁小事等你完成，慢慢来。`:active?'看看寝室近况，一起分担一点。':'这会儿没有待处理的小事。';
  return heading(`${esc(me.name)}，${mine?'今天有点小事':'看看寝室吧'}`,`<span class="date-line">${formatDate(new Date(),{month:'long',day:'numeric',weekday:'long'})}<span class="dot"></span>${subtitle}</span>`)
    +`<div class="home-grid"><div class="main-col">${spotlight()}<section class="section-gap"><div class="section-head"><h2>清洁项目 <span class="muted num">${state.tasks.length}</span></h2><a class="text-btn" href="#roster">查看排班 ${icon('chevron')}</a></div>
    <div class="filters" aria-label="清洁项目筛选">${filters.map(([id,label,count])=>`<button class="filter" aria-pressed="${filter===id}" data-action="filter" data-value="${id}">${label}<span class="num">${count}</span></button>`).join('')}</div>
    <div class="task-list">${tasks.map(taskCard).join('') || empty('这个分类下还没有项目','可以先看看全部清洁项目。','查看全部','#home')}</div></section></div><aside class="aside-col">${roomPanel()}${recent()}<p class="quiet-note"><strong>脏了再投票，打扫后再轮换。</strong><br>当班不代表现在要打扫，半数室友赞成后才会开始本轮清洁。</p></aside></div>`;
}
function queue(task) {
  const order=[...task.roster.slice(task.index),...task.roster.slice(0,task.index)];
  return `<div class="queue" aria-label="${esc(task.title)}轮值顺序">${order.map((id,i)=>`<div class="queue-person ${i===0?'current':''}">${avatar(member(id))}<strong>${esc(member(id)?.name)}</strong><small>${i===0?'本轮当班':i===1?'下一位':`第 ${i+1} 位`}</small></div>`).join('')}</div>`;
}
function rosterPage() {
  const leader=actor(state).role==='LEADER';
  return heading('一起分担，轮着来','按需轮值，没有固定打扫日。',leader?`<button class="btn" data-action="add">${icon('plus')}新建项目</button>`:'')+
    `<div class="overview-strip"><div><strong class="num">${state.members.length}</strong><p>位室友</p></div><div><strong class="num">${state.tasks.length}</strong><p>项清洁轮值</p></div><p class="summary-text">${leader?'你是舍长，可以新建项目和调整空闲项目的顺序。':'顺序由舍长调整，本轮结束后自动轮到下一位。'}</p></div>
    <div class="manage-grid"><section><div class="section-head"><h2>轮值顺序</h2><small>完成一轮，往后一步</small></div>${state.tasks.map(task=>`<article class="roster-card"><div class="section-head"><h3>${esc(task.title)}</h3>${leader && task.status==='CLEAN'?`<button class="text-btn" data-action="edit" data-task="${esc(task.id)}">${icon('edit')}调整顺序</button>`:status(task)}</div><p class="meta">${esc(task.description)}</p>${queue(task)}<p class="roster-note">${icon(task.status==='CLEAN'?'info':'lock')}${task.status==='CLEAN'?'当前当班人保持不变，完成后按顺序轮换。':'本轮进行中，完成或结束投票后可调整排班。'}</p></article>`).join('') || empty('还没有清洁项目','由舍长添加第一个项目，室友就能一起轮值。')}</section><aside>${roomPanel()}<div class="settings-section"><h3>这间寝室的小约定</h3><p>半数室友赞成，即开始打扫。<br>舍长同意，也可直接通过。<br>完成后记在实际当班人名下。</p><button class="text-btn" data-action="rules">查看完整规则 ${icon('chevron')}</button></div></aside></div>`;
}
function empty(title,copy,label,href) {return `<div class="empty">${icon('leaf')}<h3>${title}</h3><p>${copy}</p>${label?`<a class="btn secondary" href="${href}">${label}</a>`:''}</div>`;}
function recordsPage() {
  const params=route().params, scope=params.get('scope')||'all', taskFilter=params.get('project')||'all';
  const cutoff=Date.now()-7*86400000;
  const week=state.logs.filter(l=>new Date(l.cleanedAt).getTime()>=cutoff);
  const mine=week.filter(l=>l.memberId===state.currentMemberId);
  const logs=state.logs.filter(l=>(scope!=='mine'||l.memberId===state.currentMemberId)&&(taskFilter==='all'||l.taskId===taskFilter));
  const grouped = new Map();
  for(const log of logs) {const key=formatDate(log.cleanedAt,{year:'numeric',month:'long',day:'numeric',weekday:'long'});if(!grouped.has(key)) grouped.set(key,[]); grouped.get(key).push(log);}
  return heading('每一点付出，都记得','只记录真实完成的打扫，舍长代确认也归当班人。')+
    `<div class="overview-strip"><div><strong class="num">${week.length}<span class="meta"> 次</span></strong><p>近 7 天 · 一起完成</p></div><div><strong class="num">${mine.length}<span class="meta"> 次</span></strong><p>近 7 天 · 你的付出</p></div><p class="summary-text">小事不大，每一次都让这里更舒服一点。</p></div>
    <div class="records-grid"><section><div class="records-toolbar"><div class="filters" aria-label="记录范围"><button class="filter" aria-pressed="${scope==='all'}" data-action="scope" data-value="all">全部记录</button><button class="filter" aria-pressed="${scope==='mine'}" data-action="scope" data-value="mine">我的记录</button></div><select name="project" aria-label="按清洁项目筛选" id="record-project"><option value="all">全部项目</option>${state.tasks.map(t=>`<option value="${esc(t.id)}"${taskFilter===t.id?' selected':''}>${esc(t.title)}</option>`).join('')}</select></div>
    <p class="meta" style="margin-bottom:20px">${scope==='mine'?'你的':'全部'}打扫记录 · 共 ${logs.length} 次${taskFilter!=='all'?' · '+esc(state.tasks.find(t=>t.id===taskFilter)?.title||''):''}</p>
    ${logs.length?[...grouped].map(([date,items])=>`<section class="records-group"><h2>${date}</h2>${items.map(log=>`<article class="record">${avatar(member(log.memberId))}<div><h3>${esc(log.taskTitle)}</h3><p>${esc(log.memberName)} 完成了本轮打扫</p>${log.note?`<p class="record-note">${esc(log.note)}</p>`:''}</div><time datetime="${esc(log.cleanedAt)}">${formatDate(log.cleanedAt,{hour:'2-digit',minute:'2-digit'})}<span>已完成</span></time></article>`).join('')}</section>`).join(''):empty('这里还没有打扫记录','完成一轮清洁后，记录会出现在这里。','去看看清洁项目','#home')}</section><aside class="records-aside"><section class="room-panel"><h2 style="font-size:16px;margin-bottom:20px">近 7 天，大家的小事</h2>${state.members.map(m=>`<div class="member-row">${person(m)}<span class="num">${week.filter(log=>log.memberId===m.id).length}<small> 次</small></span></div>`).join('')}<p class="quiet-note">每一次打扫，都让合住更舒服。</p></section><div class="settings-section"><h3>记录的是谁？</h3><p>记录留给本轮实际当班人。舍长代确认时，也会注明是谁帮忙确认。</p></div></aside></div>`;
}
function entryPage() {
  const create=route().params.get('mode')==='create';
  return `<main class="entry" id="main"><section class="entry-story">${brand()}<h2>一间寝室，<br>一起照顾。</h2><p>不用每天排表，也不用一个人操心。<br>脏了投一票，干净了换下一位。</p><div class="entry-rotation">${state.tasks[0]?queue(state.tasks[0]):''}</div><small>合住 · 宿舍清洁协作</small></section><section class="entry-form"><h1>${create?'有间寝室，一起开始':'回到你的寝室'}</h1><p>${create?'建立清洁轮值，让室友一起分担。':'输入邀请码和昵称，新室友加入，老室友登录。'}</p>
    <div class="filters" aria-label="入舍方式"><a class="filter" href="#entry" aria-current="${!create?'page':'false'}">加入宿舍</a><a class="filter" href="#entry?mode=create" aria-current="${create?'page':'false'}">创建宿舍</a></div>
    <form id="entry-form" novalidate><div class="form-field"><label for="entry-room">${create?'宿舍名称':'宿舍邀请码'}</label><input id="entry-room" name="room" autocomplete="off" spellcheck="false" maxlength="30" placeholder="${create?'例如：我们 602…':'例如：60201…'}"><small id="entry-room-error" class="field-error"></small></div>
    <div class="form-field"><label for="entry-name">你的昵称</label><input id="entry-name" name="nickname" autocomplete="nickname" maxlength="20" placeholder="室友认识的名字…"><small id="entry-name-error" class="field-error"></small></div>
    <div class="form-field"><label for="entry-pin">${create?'设置':'你的'} PIN</label><input id="entry-pin" name="pin" type="password" inputmode="numeric" autocomplete="${create?'new-password':'current-password'}" pattern="[0-9]{4,6}" maxlength="6" aria-describedby="pin-help" placeholder="4–6 位数字…"><small id="pin-help">设计预览请用虚构 PIN，表单不会保存或发送。</small><small id="entry-pin-error" class="field-error"></small></div><p class="form-error" role="status" tabindex="-1" hidden></p><button type="submit" class="btn full">${create?'预览创建宿舍':'预览加入宿舍'}${icon('arrow')}</button></form>
    <div class="entry-demo"><a class="text-btn" href="#home">先体验 602 演示寝室 ${icon('arrow')}</a><p>无需账号 · 虚构数据 · 不连接真实云端</p></div></section></main>`;
}
function dialogFrame(title,body) {return `<div class="sheet-head"><h2 id="sheet-title">${title}</h2><button class="icon-btn" data-action="close" aria-label="关闭弹窗">${icon('close')}</button></div><div class="sheet-body">${body}<p class="form-error" role="status" tabindex="-1" hidden></p></div>`;}
function formField(id,label,placeholder='',help='',area=false,required=false,max=500) {
  return `<div class="form-field"><label for="${id}">${label}</label><${area?'textarea':'input'} id="${id}" name="${id}" ${area?'rows="3"':'type="text"'} autocomplete="off" placeholder="${placeholder}" maxlength="${max}" ${required?'required':''}${help?` aria-describedby="${id}-help"`:''}>${area?'</textarea>':''}${help?`<small id="${id}-help">${help}</small>`:''}<small class="field-error" id="${id}-error"></small></div>`;
}
function renderModal() {
  const {params}=route(), view=params.get('view'), task=state.tasks.find(t=>t.id===params.get('task'));
  if(!view){ if(sheet.open) sheet.close(); modalKey=''; if(lastFocus){let target=lastFocus.isConnected?lastFocus:null;if(!target&&lastFocus.dataset.action)target=document.querySelector(`[data-action="${lastFocus.dataset.action}"]${lastFocus.dataset.task?`[data-task="${lastFocus.dataset.task}"]`:''}`);(target || document.querySelector('#main'))?.focus({preventScroll:true});}lastFocus=null;return; }
  const key=`${view}:${task?.id||''}`;
  if(key===modalKey&&sheet.open) return;
  modalKey=key; modalDirty=false;
  let title='',body=''; const me=actor(state);
  if(['poll','start','complete','detail','edit'].includes(view)&&!task){actuallyClose();toast('这个清洁项目已经不存在。');return;}
  if(view==='actors') {
    title='换个室友，体验一下';body=`<p>仅 602 演示寝室可直接切换身份。</p>${state.members.map(m=>`<button class="actor-choice" data-action="switch" data-member="${esc(m.id)}">${avatar(m)}<div><strong>${esc(m.name)}</strong><small>${m.role==='LEADER'?'舍长 · 可以管理排班':'室友 · 可以投票和完成当班'}</small></div>${m.id===me.id?icon('checked'):icon('chevron')}</button>`).join('')}<p class="sheet-note">切换后，查看不同身份的待办、投票与操作权限。</p>`;
  } else if(view==='room') {
    title=esc(state.dorm.name);body=`<p>演示寝室 · ${state.members.length} 位室友</p><div class="settings-row"><div><small>寝室邀请码</small><div class="code num">${esc(state.dorm.code)}</div></div><button class="text-btn" data-action="copy">复制 ${icon('copy')}</button></div><div class="settings-row"><span>当前身份</span><button class="text-btn" data-action="actors">${esc(me.name)} · ${me.role==='LEADER'?'舍长':'室友'} ${icon('chevron')}</button></div><div class="settings-row"><span>清洁约定</span><button class="text-btn" data-action="rules">了解规则 ${icon('chevron')}</button></div><p class="sheet-note">这里是独立的设计预览。邀请码仅用于展示，无法邀请真实室友。</p><div class="sheet-actions stacked"><a class="btn secondary" href="#entry">看看入舍页面 ${icon('exit')}</a><button class="text-btn" data-action="reset">重新开始演示</button></div>`;
  } else if(view==='rules') {
    title='简单的清洁约定'; body=`<div class="settings-section"><h3>发现脏了，就投一票</h3><p>发起人自动赞成；发起时室友人数的一半向上取整，即本轮门槛。当前 ${state.members.length} 人寝室需要 ${Math.ceil(state.members.length/2)} 票。舍长发起或赞成，可直接通过。</p></div><div class="settings-section"><h3>一轮结束，再往后轮</h3><p>投票期间与待打扫时，冻结当班人和轮值。仅当班人或舍长可确认完成，记录归实际当班人，之后轮到下一位。</p></div><div class="settings-section"><h3>大家有时间考虑</h3><p>投票在 24 小时后结束。可以改投；新加入的室友从下一轮参与。未通过或过期，不会推进排班。</p></div><button class="btn full" style="margin-top:24px" data-action="close">知道了</button>`;
  } else if(view==='about') {
    title='先体验，再一起打磨';body=`<p>这是“合住”的独立视觉与交互原型。</p><div class="settings-section"><h3>可以体验</h3><p>清洁状态、发起投票、切换室友参与、完成打扫、舍长排班、历史筛选。</p></div><div class="settings-section"><h3>关于这里的数据</h3><p>602 寝室、4 位室友、初始任务与打扫记录均为演示。操作仅保存在此浏览器；不会读取原 App 的数据，也不连接 Supabase。</p></div><div class="sheet-actions stacked"><a class="btn secondary" href="#entry">查看入舍页面</a><button class="text-btn" data-action="reset">重新开始演示</button></div>`;
  } else if(view==='reset') {
    title='重新开始这次体验？';body=`<p>恢复 602 演示寝室的初始项目、投票和记录。本次设计预览中的操作将被替换，原 App 数据不受影响。</p><div class="sheet-actions"><button class="btn secondary" data-action="close">保留当前体验</button><button class="btn" data-action="confirm-reset">恢复演示</button></div>`;
  } else if(view==='start') {
    if(task.status!=='CLEAN'){navigate('home');return;}
    title=`${esc(task.title)}，需要打扫吗？`;body=`<p>发起后会记下你的一票赞成，邀请室友一起确认。</p><div class="detail-person">${person(assignee(state,task),'通过后由这位室友负责')}${status(task)}</div><form id="start-form" data-task="${esc(task.id)}">${formField('reason','哪里需要收拾？ <span class="muted">选填</span>','比如：地面有积水，想请大家确认一下…','',true)}<p class="sheet-note">${me.role==='LEADER'?'你是舍长，发起后会直接进入待打扫。':`达到 ${Math.ceil(state.members.length/2)} 票赞成即通过；24 小时未通过则结束。`}</p><button type="submit" class="btn full" style="margin-top:24px">${me.role==='LEADER'?'确认需要打扫':'发起投票'}</button></form>`;
  } else if(view==='poll') {
    if(task.status!=='VOTING'||!task.poll){actuallyClose();return;}
    const poll=task.poll, own=poll.votes.find(v=>v.memberId===me.id), eligible=poll.eligibleIds.includes(me.id);
    const left=Math.max(0,Math.ceil((new Date(poll.expiresAt)-Date.now())/3600000));
    title=`${esc(task.title)}的清洁投票`;body=`<p class="sheet-subtitle">${esc(member(poll.initiatorId)?.name)} 发起 · 还剩约 ${left} 小时</p><p>${esc(poll.reason)}</p>${meter(task)}<div class="vote-people">${poll.eligibleIds.map(id=>{const decision=poll.votes.find(v=>v.memberId===id)?.decision;return `<div class="member-row">${person(member(id))}<span class="decision ${decision==='AGREE'?'agree':decision?'disagree':''}">${decision==='AGREE'?'需要打扫':decision?'暂时不用':'还没投票'}</span></div>`;}).join('')}</div><p class="sheet-note">通过后由 ${esc(assignee(state,task)?.name)} 打扫。${eligible?(own?'你已投票，可以修改选择。':'说说你的看法吧。'):'你在本轮发起后加入，从下一轮参与。'}</p>${eligible?`<div class="sheet-actions"><button class="btn secondary ${own?.decision==='DISAGREE'?'vote-selected':''}" aria-pressed="${own?.decision==='DISAGREE'}" data-action="vote" data-task="${esc(task.id)}" data-value="DISAGREE">暂时不用</button><button class="btn primary ${own?.decision==='AGREE'?'vote-selected':''}" aria-pressed="${own?.decision==='AGREE'}" data-action="vote" data-task="${esc(task.id)}" data-value="AGREE">${icon('check')}需要打扫</button></div>`:''}${me.role==='LEADER'?`<div class="settings-row" style="margin-top:16px"><span>舍长操作</span><button class="text-btn" data-action="reject" data-task="${esc(task.id)}">直接关闭本轮投票</button></div>`:''}`;
  } else if(view==='complete') {
    const target=assignee(state,task), can=target?.id===me.id||me.role==='LEADER';
    if(task.status!=='PENDING_CLEAN'){actuallyClose();return;}
    title=can?'收拾好了，确认一下':'这一轮，等室友完成';
    body=`<p>${esc(task.title)} · ${esc(task.description)}</p><div class="detail-person">${person(target,'本轮当班')}${status(task)}</div>${routeInline(task)}${can?`<form id="complete-form" data-task="${esc(task.id)}">${formField('note','留句话 <span class="muted">选填</span>','比如：地漏也顺手清理了…','',true)}<p class="sheet-note">${target.id===me.id?'本次记录归你':'你将代 '+esc(target.name)+' 确认，打扫记录仍归 '+esc(target.name)}，确认后自动轮到 ${esc(nextAssignee(state,task)?.name)}。</p><button class="btn primary full" style="margin-top:24px" type="submit">${icon('check')}${target.id===me.id?'确认打扫完成':'代确认完成'}</button></form>`:`<p class="sheet-note">仅当班室友或舍长可以确认完成。完成后，这一轮会记在 ${esc(target?.name)} 名下。</p><button class="btn secondary full" style="margin-top:24px" data-action="close">知道了</button>`}`;
  } else if(view==='detail') {
    title=esc(task.title);body=`${status(task)}<p>${esc(task.description)}</p>${queue(task)}<div style="margin-top:24px"><div class="sheet-info"><span>上次打扫</span><strong>${task.lastCleanedAt?`${relative(task.lastCleanedAt)} · ${esc(task.lastCleanedByName)}`:'还没有记录'}</strong></div><div class="sheet-info"><span>轮值人数</span><strong>${task.roster.length} 人</strong></div></div><p class="sheet-note">${task.status==='CLEAN'?'当班代表下次轮到谁，确认需要打扫后才开始本轮。':'本轮结束前，选民和轮值不会变动。'}</p><div class="sheet-actions"><button class="btn full" data-action="${task.status==='CLEAN'?'start':task.status==='VOTING'?'poll':'complete'}" data-task="${esc(task.id)}">${task.status==='CLEAN'?'需要打扫，发起投票':task.status==='VOTING'?'查看本轮投票':'查看打扫进展'}${icon('arrow')}</button></div>`;
  } else if(view==='add') {
    if(me.role!=='LEADER'){actuallyClose();return;}
    title='添一件清洁小事';body=`<p>默认所有室友参与，按当前成员顺序轮值。</p><form id="add-form" novalidate>${formField('task-name','项目名称','比如：公共冰箱…','简短一点，大家更好认。',false,true,100)}${formField('task-description','打扫范围 <span class="muted">选填</span>','需要打扫哪些地方…','',true)}<button type="submit" class="btn full" style="margin-top:24px">${icon('plus')}创建清洁项目</button></form>`;
  } else if(view==='edit') {
    if(me.role!=='LEADER'||task.status!=='CLEAN'){actuallyClose();return;}
    draftOrder=[...task.roster.slice(task.index),...task.roster.slice(0,task.index)];
    title=`调整${esc(task.title)}轮值`;body=`<p>移动室友安排先后，当班人保持不变。</p><div id="edit-order">${editRows(task)}</div><p class="sheet-note">保存后仍由 ${esc(assignee(state,task)?.name)} 当班，之后按新顺序轮换。</p><div class="sheet-actions"><button class="btn secondary" data-action="close">取消</button><button class="btn" data-action="save-order" data-task="${esc(task.id)}">保存顺序</button></div>`;
  } else {actuallyClose();return;}
  sheet.innerHTML=dialogFrame(title,body); if(!sheet.open) sheet.showModal();
}
function editRows(task) { return draftOrder.map((id,i)=>`<div class="edit-row"><span class="edit-index num">${i+1}</span>${person(member(id),id===assignee(state,task)?.id?'本轮当班':'')}<div class="move-buttons"><button class="icon-btn" data-action="move" data-index="${i}" data-value="-1" aria-label="将${esc(member(id)?.name)}向前移动" ${i===0?'disabled':''}>${icon('up')}</button><button class="icon-btn" data-action="move" data-index="${i}" data-value="1" aria-label="将${esc(member(id)?.name)}向后移动" ${i===draftOrder.length-1?'disabled':''}>${icon('down')}</button></div></div>`).join(''); }
function discardDialog() {
  editingFocus = document.activeElement;
  editingNodes = [...sheet.childNodes];
  sheet.innerHTML=dialogFrame('还没保存，要离开吗？','<p>当前填写或调整的内容还没有保存。</p><div class="sheet-actions"><button class="btn secondary" data-action="keep-editing">继续编辑</button><button class="btn" data-action="discard">放弃修改</button></div>');
}
function render(force = false) {
  const {page,params}=route();
  const base=new URLSearchParams(params);base.delete('view');base.delete('task');
  const routeKey=page+'?'+base;
  if(force || routeKey!==renderedRoute) {
  renderedRoute=routeKey;
  app.innerHTML=page==='entry'?entryPage():shell(page==='roster'?rosterPage():page==='records'?recordsPage():homePage());
  }
  renderModal();
}
function updateParam(key,value) {const {page,params}=route();params.set(key,value);navigate(page,Object.fromEntries(params));}
document.addEventListener('click', async event => {
  if(event.target.closest('.skip-link')) { event.preventDefault();document.querySelector('#main')?.focus();return; }
  const button=event.target.closest('[data-action]'); if(!button||button.disabled) return;
  const action=button.dataset.action,taskId=button.dataset.task;
  if(['actors','room','rules','about','reset','add','start','poll','complete','detail','edit'].includes(action)){openModal(action,taskId);return;}
  if(action==='close'){closeModal();return;}
  if(action==='switch'){commit(next=>switchActor(next,button.dataset.member),()=>`正在以${actor(state).name}的身份体验`);return;}
  if(action==='filter'){updateParam('filter',button.dataset.value);return;}
  if(action==='scope'){updateParam('scope',button.dataset.value);return;}
  if(action==='copy'){
    try {await navigator.clipboard.writeText(state.dorm.code);toast('演示邀请码已复制：'+state.dorm.code);}
    catch {toast('演示邀请码：'+state.dorm.code+'，请长按或手动复制。');} return;
  }
  if(action==='vote'){commit(next=>vote(next,taskId,button.dataset.value),()=>state.tasks.find(t=>t.id===taskId)?.status==='PENDING_CLEAN'?'投票已通过，等待当班室友打扫。':state.tasks.find(t=>t.id===taskId)?.status==='CLEAN'?'本轮投票已结束，轮值保持不变。':'你的选择已记录。');return;}
  if(action==='reject') {
    sheet.innerHTML=dialogFrame('关闭这次投票？',`<p>关闭后恢复为目前整洁，不推进轮值。室友可以重新发起投票。</p><div class="sheet-actions"><button class="btn secondary" data-action="back-poll" data-task="${esc(taskId)}">保留投票</button><button class="btn" data-action="confirm-reject" data-task="${esc(taskId)}">确认关闭</button></div>`);return;
  }
  if(action==='back-poll'){modalKey='';renderModal();return;}
  if(action==='confirm-reject'){commit(next=>resolvePoll(next,taskId,false),'本轮投票已关闭。');return;}
  if(action==='move') {
    const i=Number(button.dataset.index),j=i+Number(button.dataset.value);
    [draftOrder[i],draftOrder[j]]=[draftOrder[j],draftOrder[i]];modalDirty=true;
    const task=state.tasks.find(t=>t.id===route().params.get('task'));
    sheet.querySelector('#edit-order').innerHTML=editRows(task);
    sheet.querySelector(`[data-action="move"][data-index="${j}"][data-value="${button.dataset.value}"]:not(:disabled)`)?.focus();return;
  }
  if(action==='save-order'){commit(next=>reorder(next,taskId,draftOrder),'新顺序已保存，当班人保持不变。');return;}
  if(action==='confirm-reset') {
    try { const next=createDemo();localStorage.setItem(STORE,JSON.stringify(next));state=next;storageBlocked=false;storageError='';modalDirty=false;navigate('home');modalKey='';render(true);toast('已恢复 602 演示寝室。'); }
    catch {showError('浏览器暂时无法保存，当前体验仍保留。');}return;
  }
  if(action==='discard'){modalDirty=false;editingNodes=null;const next=pendingNavigation;pendingNavigation=null;next?.();return;}
  if(action==='keep-editing'){pendingNavigation=null;if(editingNodes){sheet.replaceChildren(...editingNodes);editingNodes=null;editingFocus?.focus({preventScroll:true});}toast('修改已保留，请继续编辑。');}
});
document.addEventListener('input',event=>{if(sheet.contains(event.target)) modalDirty=true;});
document.addEventListener('change',event=>{if(event.target.id==='record-project') updateParam('project',event.target.value);});
document.addEventListener('submit',event=>{
  event.preventDefault();const form=event.target, data=new FormData(form);
  if(form.id==='start-form'){commit(next=>startPoll(next,form.dataset.task,data.get('reason')),()=>state.tasks.find(t=>t.id===form.dataset.task)?.status==='PENDING_CLEAN'?'已确认需要打扫。':'投票已发起，你的一票已记下。');return;}
  if(form.id==='complete-form'){commit(next=>complete(next,form.dataset.task,data.get('note')),'打扫已记下，轮到下一位了。');return;}
  if(form.id==='add-form'){
    const field=form.querySelector('#task-name');
    if(!field.value.trim()){field.setAttribute('aria-invalid','true');field.setAttribute('aria-describedby','task-name-error');form.querySelector('#task-name-error').textContent='给这件小事起个名字吧。';field.focus();return;}
    commit(next=>addTask(next,data.get('task-name'),data.get('task-description')),'清洁项目已创建。');return;
  }
  if(form.id==='entry-form') {
    const create=route().params.get('mode')==='create';let first=null;
    for(const [id,message] of [['entry-room',!data.get('room')?.trim()?(create?'填写宿舍名称。':'填写室友给你的邀请码。'):''],['entry-name',!data.get('nickname')?.trim()?'填写一个室友认识的昵称。':''],['entry-pin',!/^\d{4,6}$/.test(data.get('pin'))?'PIN 需要 4–6 位数字。':'']]) {
      const field=form.querySelector('#'+id),error=form.querySelector('#'+id+'-error');error.textContent=message;
      field.setAttribute('aria-invalid',String(!!message));if(message){field.setAttribute('aria-describedby',id+'-error');first ||= field;}
    }
    if(first){first.focus();return;}
    const msg=form.querySelector('.form-error');msg.hidden=false;msg.textContent='表单已校验。此原型未连接云端，不会创建或加入真实宿舍；请使用下方 602 演示入口。';msg.focus();form.querySelector('#entry-pin').value='';
  }
});
sheet.addEventListener('cancel',event=>{event.preventDefault();closeModal();});
sheet.addEventListener('click',event=>{if(event.target===sheet){const r=sheet.getBoundingClientRect();if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)closeModal();}});
let lastPage=route().page;
window.addEventListener('hashchange',()=>{
  if(modalDirty) {
    const requestedHash=location.hash;
    history.replaceState(null,'',acceptedHash || '#home');
    pendingNavigation=()=>{location.hash=requestedHash;};
    if(!editingNodes) discardDialog();
    return;
  }
  acceptedHash=location.hash;
  const page=route().page;render();
  if(page!==lastPage){window.scrollTo(0,0);document.querySelector('#main')?.focus({preventScroll:true});lastPage=page;}
  document.title=`合住 · ${viewTitles[page]}`;
});
window.addEventListener('beforeunload',event=>{if(modalDirty){event.preventDefault();event.returnValue='';}});
setInterval(()=>{if(sheet.open&&modalDirty)return;const next=structuredClone(state);if(expirePolls(next).length){state=next;try{if(!storageBlocked)localStorage.setItem(STORE,JSON.stringify(state));}catch{storageBlocked=true;storageError='自动保存暂时不可用，当前体验仍可继续。';}modalKey='';render(true);toast('到期的投票已结束，轮值保持不变。');}},30000);
render();

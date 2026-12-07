const main = document.querySelector('#main');
const sidebar = document.querySelector('#sidebar');
const nav = document.querySelector('#nav');
const shell = document.querySelector('.shell');
const recent = document.querySelector('#recent');
const workspaceTools = document.querySelector('.workspace-tools');
const drawerOverlay = document.querySelector('.drawer-overlay');
const productName = '养老机构服务AI培训助手';
let drawerOpener;
function setDrawer(side, opener) {
  if (side) {
    shell.dataset.drawer = side;
    drawerOpener = opener;
    opener.setAttribute('aria-expanded','true');
    drawerOverlay.hidden = false;
    (side==='left'?sidebar:recent).querySelector('.drawer-close').focus();
    return;
  }
  delete shell.dataset.drawer;
  drawerOverlay.hidden = true;
  if (drawerOpener) {
    drawerOpener.setAttribute('aria-expanded','false');
    if (!drawerOpener.closest('[hidden]')) drawerOpener.focus();
    drawerOpener = undefined;
  }
}
const categories = ['照料护理','后勤安全','社会工作'];
const modes = [
  ['home','首页'],
  ['qa','知识问答','问','查找岗位知识和工作资料'],
  ['review','培训回顾','学','按培训场次补学或复习'],
  ['quiz','测试夯实','练','用单选题和判断题巩固知识']
];
let adminTab = 'courses', libraryCategory = '', registering = false;
let questionCategory = '';
let uploadCourseId, user, demo, page = 'home', courses = [], history = [], courseId, attempt;
const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const directText = value => String(value ?? '')
  .replace(/(?:^|(?<=[。！？；\n]))[ \t]*(?:根据|依据|按照|结合)(?:(?:上述|以上|已上传|培训|参考|相关|现有|所给|提供的|内部|公开|课程|本场|本次|该|这份|所提供的)[ \t]*)*(?:资料|材料|文档|课件|讲义|知识库)(?:中|里)?(?:的(?:内容|描述|要求|规定|说明))?(?:可知|可以看出|所述|显示|说明)?[ \t]*[，、：:,]?\s*/gu,'')
  .replace(/\r?\n[ \t]*(?:依据|资料依据)[：:][^\n]*/g,'')
  .trim();
const button = (label, action, value = '', style = '') => '<button type="button" class="' + style + '" data-action="' + action + '" data-value="' + escape(value) + '">' + escape(label) + '</button>';
const options = choices => choices.map(([value, label]) => '<option value="' + escape(value) + '">' + escape(label) + '</option>').join('');
const qaOnly = '仅知识问答';
const profileFields = '<label>姓名<input name="fullName" autocomplete="name" maxlength="80" required></label><label>经营单元<input name="businessUnit" autocomplete="organization" maxlength="120" required></label>';
const categoryOptions = options(categories.map(category => [category,category]));
const header = (title, description = '') => '<header><h1>' + title + '</h1>' + (description ? '<p class="muted">' + description + '</p>' : '') + '</header>';
async function api(path, method = 'GET', data) {
  const response = await fetch('/api/' + path, {
    method,
    ...(data ? { headers: {'Content-Type':'application/json'}, body: JSON.stringify(data) } : {})
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error);
  return result;
}
function alertMessage(message) {
  const target = main.querySelector('#notice') || main.prepend(document.createElement('div'));
  const notice = target || main.firstElementChild;
  notice.setAttribute('role', 'alert');
  notice.className = 'message error';
  notice.textContent = message;
}
function login() {
  sidebar.hidden = true;
  recent.hidden = workspaceTools.hidden = true;
  setDrawer();
  main.innerHTML = '<div class="login panel">' + header(productName) +
    '<form id="' + (registering ? 'register' : 'login') + '" class="form">' + (registering ? profileFields : '') + '<label>账号<input name="name" autocomplete="username" maxlength="64" required></label><label>密码<input type="password" name="password" autocomplete="' + (registering ? 'new-password' : 'current-password') + '" required></label><button class="primary">' + (registering ? '注册员工账号' : '登录') + '</button></form>' + button(registering ? '返回登录' : '注册员工账号','register-view') +
    (demo ? '<p class="muted">演示员工 learner / DemoLearner2026!<br>演示管理员 admin / DemoAdmin2026!</p>' : '') +
    '<div id="notice"></div></div>';
}
function navigation() {
  sidebar.hidden = false;
  workspaceTools.hidden = false;
  recent.hidden = page==='admin';
  workspaceTools.querySelector('[data-open-drawer=right]').hidden = recent.hidden;
  document.querySelector('#identity').textContent = user.name + ' · ' + (user.role === 'admin' ? '管理员' : '员工');
  const navIcons={home:'⌂',qa:'问',review:'学',quiz:'练',admin:'⚙'};
  nav.innerHTML = [...modes, ...(user.role === 'admin' ? [['admin','管理后台']] : [])].map(([id,label]) =>
    '<button type="button" data-action="page" data-value="' + id + '"' + (id === page ? ' aria-current="page"' : '') + '><span class="nav-icon" aria-hidden="true">'+navIcons[id]+'</span>' + label + '</button>').join('');
  renderRecent();
}
function renderRecent() {
  const latest=[...courses].sort((a,b)=>(b.date||'').localeCompare(a.date||'')||a.title.localeCompare(b.title,'zh-CN')).slice(0,5);
  recent.querySelector('#recent-list').innerHTML=latest.map(course=>
    '<button type="button" class="recent-course" data-action="recent-course" data-value="'+escape(course.id)+'"><strong>'+escape(course.title)+'</strong><small>'+escape([course.category,course.date].filter(Boolean).join(' · '))+'</small></button>').join('')||
    '<p class="muted">暂无已发布的培训</p>';
}
function home() {
  main.innerHTML = '<div class="hero">' + header(productName,'查工作知识、回顾培训、练习重点。') + '</div><div class="grid">' +
    modes.slice(1).map(([id,label,icon,description]) => '<button type="button" class="card" data-action="page" data-value="' + id +
    '"><span class="icon" aria-hidden="true">' + icon + '</span><strong>' + label + '</strong><small>' + description + '</small></button>').join('') +
    '</div><div class="categories" aria-label="培训类别">' + categories.map(category => '<span class="chip">' + category + '</span>').join('') + '<span class="chip" aria-label="更多培训类别">…</span></div>';
}
function qa() {
  const messages = history.map(({question, result}) =>
    '<div class="chat-turn"><div class="chat-user"><p class="text">'+escape(question)+'</p></div>'+
    '<div class="chat-assistant"><span class="chat-avatar" aria-hidden="true">AI</span><div class="chat-reply"><strong>AI 助手</strong>'+
    (result ? ((result.label&&result.label!=='知识库回答') ? '<small>'+escape(result.label)+'</small>' : '')+
      '<p class="text">'+escape(directText(result.text))+'</p>'+
      (result.sources.length || result.links?.length ? '<details class="chat-sources"><summary>参考来源</summary><ul>'+
      result.sources.map(source=>'<li>'+escape(source)+'</li>').join('')+
      (result.links||[]).map(link=>'<li><a href="'+escape(link.url)+'" target="_blank" rel="noopener noreferrer">'+escape(link.title)+'</a></li>').join('')+'</ul></details>' : '') :
      '<p class="muted">正在回答…</p>')+'</div></div></div>').join('');
  const pending = history.some(turn=>!turn.result);
  main.innerHTML = header('知识问答')+
    '<section class="panel chat-panel" aria-label="问答对话"><div class="chat-thread" role="log" aria-label="聊天记录">'+
    (messages || '<div class="chat-empty"><span class="chat-avatar" aria-hidden="true">AI</span><h2>今天想问什么？</h2><p class="muted">养老服务工作中有什么问题随时向我提问。</p></div>')+
    '</div><form id="ask" class="chat-compose"><div id="notice"></div><label class="chat-category">问题类别<select name="category">'+
    options([['','不限类别'],...categories.map(category=>[category,category])])+
    '</select></label><div class="chat-input"><textarea name="question" aria-label="输入问题" placeholder="输入你的问题…" rows="2" maxlength="800" required'+(pending?' disabled':'')+'></textarea><button class="primary"'+(pending?' disabled':'')+'>发送</button></div></form></section>';
  main.querySelector('[name=category]').value = questionCategory;
  main.querySelector('[name=category]').addEventListener('change',event=>{ questionCategory=event.target.value; });
  const input = main.querySelector('[name=question]');
  input.addEventListener('keydown',event=>{
    if (event.key==='Enter' && !event.shiftKey && !event.isComposing && event.keyCode!==229) {
      event.preventDefault();
      if (input.value.trim()) input.form.requestSubmit();
    }
  });
  const thread = main.querySelector('.chat-thread');
  thread.scrollTop = thread.scrollHeight;
}

const courseFilters = { review: {keyword:'',category:''}, quiz: {keyword:'',category:''} };
function courseList() {
  const isReview = page === 'review';
  const state = courseFilters[page];
  const available = courses;
  const quizStatus = {pending:'试题生成中',failed:'试题生成失败',unconfigured:'等待管理员配置模型'};
  const rows = [...available].sort((a,b)=>(b.date||'').localeCompare(a.date||'') ||
    a.title.localeCompare(b.title,'zh-CN')).map(course=>tableRecord(
      [course.title,course.category,course.date||'—',...(isReview ?
        [course.minutes ? course.minutes+' 分钟' : '—'] :
        [course.hasQuiz ? '可测试' : quizStatus[course.reviewStatus] || '试题尚未就绪'])],
      isReview || course.hasQuiz ? button(isReview?'回顾':'进入测试','course',course.id) : '',course.category));
  const title = isReview ? '培训回顾' : '测试夯实';
  main.innerHTML = header(title)+
    '<section class="panel"><div class="course-search-row"><input id="course-search" type="search" placeholder="搜索课程名称、类别或日期" aria-label="搜索课程"></div>'+
    '<div class="table-toolbar"><select id="course-category" aria-label="课程类别">'+options([['','全部类别'],...categories.map(category=>[category,category])])+'</select>'+
    (isReview?'':button('刷新状态','refresh-quiz'))+'<span class="muted table-count" aria-live="polite"></span></div>'+
    listTable('培训场次',['课程名称','类别','培训日期',isReview?'时长':'试题状态','操作'],rows,
      available.length ? '暂无匹配课程' : (isReview ? '暂无可回顾的课程' : '暂无已发布资料的课程'))+'</section><div id="notice"></div>';
  const search = main.querySelector('#course-search');
  const filter = main.querySelector('#course-category');
  search.value = state.keyword;
  filter.value = state.category;
  bindTableFilters(search,filter,()=>{
    state.keyword = search.value;
    state.category = filter.value;
  });
}

const reviewLinkId = new URLSearchParams(location.search).get('review');
let lessonIndex = null;
function reviewProgress(id) {
  try { return JSON.parse(localStorage.getItem('review:'+user.name+':'+id+':'+(courses.find(course=>course.id===id)?.revision||''))) || {next:0,done:[]}; }
  catch { return {next:0,done:[]}; }
}
function saveReview(id, progress) {
  try { localStorage.setItem('review:'+user.name+':'+id+':'+(courses.find(course=>course.id===id)?.revision||''),JSON.stringify(progress)); }
  catch { /* The demo can still be used in the current view. */ }
}
function review() {
  if (!courseId) return courseList();
  const course = courses.find(item=>item.id===courseId);
  if (!course) {
    main.innerHTML = header('培训回顾')+'<div class="panel"><p>这场培训暂时无法查看。</p>'+button('返回课程列表','courses')+'</div>';
    return;
  }
  const lessons = course.sections;
  if (!lessons.length) {
    const message = {pending:'AI 正在准备本场讲解。',failed:'本场讲解生成失败，请联系管理员重试。',unconfigured:'管理员配置模型后才能生成本场讲解。'}[course.reviewStatus] || '本场讲解尚未就绪。';
    main.innerHTML = header(escape(course.title))+'<div class="panel"><p>'+message+'</p>'+
      '<div class="row">'+button('刷新状态','review-overview')+button('返回课程列表','courses')+'</div></div>';
    return;
  }
  const progress = reviewProgress(course.id);
  const lesson = lessons[lessonIndex];
  const controls = '<div class="row toolbar">'+button('返回课程列表','courses')+button('本场概览','review-overview')+
    (course.hasQuiz?button('去测试夯实','practice',course.id):'')+'</div>';
  const list = '<nav class="review-outline" aria-label="章节目录">'+lessons.map((item,i)=>
    '<button type="button" data-action="review-lesson" data-value="'+i+'"'+(lessonIndex===i?' aria-current="step"':'')+'>'+
    (progress.done.includes(i)?'✓ ':'')+(i+1)+'. '+escape(item.title)+'</button>').join('')+'</nav>';
  const completed = progress.done.length===lessons.length;
  const current = lesson ?
    '<h2>'+escape(lesson.title)+'</h2><p class="text">'+escape(lesson.text)+'</p>'+ 
    (lesson.keyPoints?.length?'<details><summary>本节知识点</summary><ul>'+lesson.keyPoints.map(point=>'<li>'+escape(point)+'</li>').join('')+'</ul></details>':'')+
    (lesson.source?'<details><summary>本节依据</summary><p>'+escape(lesson.source)+'</p></details>':'')+
    '<form id="review-ask"><label>本节答疑<input name="question" required maxlength="800" placeholder="输入你想追问的问题"></label><button type="submit">提问</button><p class="text" role="status"></p></form>'+
    '<div class="row toolbar">'+
    button(lessonIndex===lessons.length-1?'完成本节并返回概览':'完成本节，继续下一节','review-complete',lessonIndex,'primary')+'</div>' :
    '<h2>'+(completed?'本场回顾已完成':'本场培训重点')+'</h2><p>'+escape(course.overview || '查看本场培训章节，复习线下培训内容。')+'</p>'+
    '<p class="muted">已完成 '+progress.done.length+' / '+lessons.length+' 节</p>'+
    button(completed?'从第 1 节再看':'从第 '+(progress.next+1)+' 节'+(progress.done.length?'继续':'开始'),'review-lesson',completed?0:progress.next,'primary');
  main.innerHTML = header(escape(course.title),escape(course.category+' · '+(course.date||'课后回顾')))+controls+
    '<div class="review-layout"><section class="panel"><h3>章节目录</h3>'+list+'</section><section class="panel">'+current+'</section></div>';
}
function openReview(id = reviewLinkId) {
  page = 'review';
  courseId = id;
  lessonIndex = null;

}

function quiz() {
  if (!attempt) return courseList();
  const course = courses.find(item => item.id === attempt.course);
  main.innerHTML = header('测试夯实',escape(course.title)) + '<div class="row toolbar">'+button('返回场次','courses')+button('重新开始','restart',course.id)+'</div><div class="panel">' +
    (attempt.question ? '<p class="muted">第 '+(attempt.position+1)+' / '+attempt.total+' 题 · '+escape(attempt.question.type)+'</p><h2>'+escape(directText(attempt.question.stem))+'</h2>' +
    (attempt.feedback ? '<p>'+ (attempt.feedback.correct ? '回答正确' : '回答有误')+' · 参考答案 '+escape(attempt.feedback.answer)+'</p><p class="text">'+escape(directText(attempt.feedback.explanation))+'</p><div class="row">'+
      (attempt.revision===course.revision?button('回顾对应章节','mistake',attempt.feedback.section):'')+button(attempt.position+1===attempt.total?'查看结果':'下一题','next','','primary')+'</div>' :
      '<div class="answer">'+attempt.question.options.map(choice => button(choice,'answer',choice)).join('')+'</div>') :
    '<h2>正确 '+attempt.summary.correct+' / '+attempt.total+' 题</h2><p>正确率 '+ Math.round(attempt.summary.correct / attempt.total * 100) +'%</p>' +
      attempt.summary.mistakes.map(item => '<div class="message"><p>'+escape(directText(item.explanation))+'</p>'+(attempt.revision===course.revision?button('回顾对应章节','mistake',item.section):'')+'</div>').join('')) + '<div id="notice"></div></div>';
}
function listTable(id, columns, rows, emptyText = '暂无匹配记录') {
  return '<div class="table-frame" tabindex="0" role="region" aria-label="'+escape(id)+'列表"><table class="admin-table"><thead><tr>'+
    columns.map(column=>'<th scope="col">'+escape(column)+'</th>').join('')+
    '</tr></thead>'+rows.join('')+'<tbody class="empty-rows" hidden><tr><td colspan="'+columns.length+'">' +escape(emptyText)+ '</td></tr></tbody></table></div>';
}
function tableRecord(values, actions, category = '', detail = '') {
  return '<tbody data-record data-category="'+escape(category)+'" data-search="'+escape(values.join(' ').toLowerCase())+'"><tr>'+
    values.map((value,index)=>'<td'+(index===0?' class="record-title"':'')+'>'+escape(value)+'</td>').join('')+
    '<td class="table-actions"><div>'+actions+'</div></td></tr>'+detail+'</tbody>';
}
function bindTableFilters(search, filter, save) {
  const rows = [...main.querySelectorAll('[data-record]')];
  const matchCount = main.querySelector('.table-count');
  const empty = main.querySelector('.empty-rows');
  const update = () => {
    save();
    const keyword = search.value.trim().toLowerCase();
    let count = 0;
    for (const row of rows) {
      row.hidden = Boolean((filter.value && row.dataset.category!==filter.value)||!row.dataset.search.includes(keyword));
      if (!row.hidden) count++;
    }
    matchCount.textContent = count+' 条';
    empty.hidden = Boolean(count);
  };
  search.addEventListener('input',update);
  filter.addEventListener('change',update);
  update();
}

function bindTrainingDate(form) {
  const input = form.elements.namedItem('date');
  const dialog = form.querySelector('dialog');
  const opener = form.querySelector('.date-trigger');
  const now = new Date();
  const iso = date => [date.getFullYear(),date.getMonth()+1,date.getDate()]
    .map((part,i)=>String(part).padStart(i ? 2 : 4,'0')).join('-');
  let month = new Date(now.getFullYear(), now.getMonth(), 1);
  function draw() {
    const year = month.getFullYear();
    const index = month.getMonth();
    const start = (month.getDay()+6)%7;
    const days = new Date(year,index+1,0).getDate();
    dialog.querySelector('.calendar-title').textContent = year+' 年 '+(index+1)+' 月';
    dialog.querySelector('.calendar-days').innerHTML = '<span></span>'.repeat(start)+
      Array.from({length:days},(_,i)=>{
        const value = iso(new Date(year,index,i+1));
        return '<button type="button" class="calendar-day" data-date="'+value+'" aria-label="'+value+
          '" aria-pressed="'+(value===input.value)+'"'+(value===iso(now)?' aria-current="date"':'')+'>'+(i+1)+'</button>';
      }).join('');
  }
  opener.addEventListener('click',()=>{
    const selected = /^\d{4}-\d{2}-\d{2}$/.test(input.value) ? new Date(input.value+'T12:00:00') : now;
    const date = Number.isFinite(+selected) ? selected : now;
    month = new Date(date.getFullYear(),date.getMonth(),1);
    draw();
    dialog.showModal();
  });
  dialog.addEventListener('click',event=>{
    const button = event.target.closest('button');
    if (!button) return;
    if (button.dataset.month) {
      month = new Date(month.getFullYear(),month.getMonth()+Number(button.dataset.month),1);
      draw();
    }
    if (button.dataset.date || button.hasAttribute('data-today')) {
      input.value = button.dataset.date || iso(now);
      dialog.close();
    }
    if (button.hasAttribute('data-cancel')) dialog.close();
  });
}

async function admin() {
  const [documents, users, catalog] = await Promise.all([api('admin/documents'),api('admin/users'),api('admin/courses')]);
  if (page !== 'admin') return;
  const tabs = [['courses','课程管理'],['library','资料管理'],['accounts','账号管理']];
  const currentTitle = tabs.find(([id])=>id===adminTab)[1];
  const courseNames = new Map(catalog.map(course=>[course.id,course.title]));
  const counts = new Map();
  for (const doc of documents) counts.set(doc.course,(counts.get(doc.course)||0)+1);
  const courseTable = listTable('课程',['课程名称','类别','培训日期','关联资料','AI 回顾与试题','操作'],catalog.map(course=>{
    const documentCount = counts.get(course.id)||0;
    return tableRecord([course.title,course.category,course.date||'—',documentCount+' 份',({pending:'生成中',ready:'已就绪',unconfigured:'模型未配置',failed:'失败：'+course.generationError}[course.generationStatus]||'—')],
      button('上传资料','upload-course',course.id)+(['ready','failed','unconfigured'].includes(course.generationStatus)?button(course.generationStatus==='ready'?'重新生成':'重试生成','retry-generation',course.id):'')+button('删除','delete-course',JSON.stringify({id:course.id,title:course.title,documentCount}),'danger'),course.category);
  }));
  const documentTable = listTable('资料',['资料名称','类别','关联场次','状态','操作'],documents.map(doc=>{
    const detailId = 'document-'+doc.id;
    const detail = '<tr id="'+escape(detailId)+'" class="document-detail" hidden><td colspan="5"><form class="form" data-edit data-id="'+escape(doc.id)+'"><label>标题<input name="title" required maxlength="255" value="'+escape(doc.title)+'"></label><label>正文<textarea name="body" required>'+escape(doc.body)+'</textarea></label><div class="row"><button class="primary">保存为草稿</button></div></form></td></tr>';
    return tableRecord([doc.title,doc.category,courseNames.get(doc.course)||'独立资料',doc.published?'已发布':'草稿'],
      '<button type="button" data-action="document-details" aria-expanded="false" aria-controls="'+escape(detailId)+'">查看</button>'+
      button(doc.published?'下架':'发布','publish',doc.id+'|'+(doc.published?0:1))+button('删除','delete-document',doc.id,'danger'),doc.category,detail);
  }));
  const accountTable = listTable('账号',['姓名','经营单元','账号','角色','操作'],users.map(member=>{
    const role = member.role==='admin'?'管理员':'员工';
    return tableRecord([member.fullName||'未登记',member.businessUnit||'未登记',member.name,role],
      member.name===user.name ? '<span class="muted">当前账号</span>' :
      button(member.role==='admin'?'设为员工':'设为管理员','role',JSON.stringify(member))+button('删除','delete-account',member.name,'danger'),role);
  }));
  const forms = {
    courses: '<form id="create-course" class="form form-grid"><label>培训名称<input name="title" maxlength="120" required></label><div class="date-field"><label for="training-date">培训日期</label><div class="date-input"><input id="training-date" name="date" placeholder="年-月-日" maxlength="10" pattern="[0-9]{4}-[0-9]{2}-[0-9]{2}" title="请输入 YYYY-MM-DD，例如 2026-12-01" required><button type="button" class="date-trigger" aria-haspopup="dialog">选日期</button></div><dialog class="training-calendar" aria-labelledby="calendar-title"><div class="calendar-nav"><button type="button" data-month="-1" aria-label="上个月">‹</button><strong id="calendar-title" class="calendar-title" aria-live="polite"></strong><button type="button" data-month="1" aria-label="下个月">›</button></div><div class="calendar-week" aria-hidden="true"><span>一</span><span>二</span><span>三</span><span>四</span><span>五</span><span>六</span><span>日</span></div><div class="calendar-days"></div><div class="calendar-footer"><button type="button" data-today>今天</button><button type="button" data-cancel>取消</button></div></dialog></div><label>类别<select name="category">'+categoryOptions+'</select></label><label>培训简介<input name="overview" maxlength="300"></label><div><button class="primary">创建并上传资料</button></div></form>',
    library: '<form id="upload" class="form form-grid"><label>类别<select name="category">'+categoryOptions+options([[qaOnly,qaOnly]])+'</select></label><label>关联场次<select name="course"></select></label><label class="wide">文件（PDF、Word、PPT、Excel）<input type="file" name="file" multiple accept=".pdf,.docx,.pptx,.xlsx"></label><label class="wide">资料标题（粘贴正文时填写）<input name="title" maxlength="120"></label><label class="wide">资料正文<textarea name="body" placeholder="未选择文件时，可在这里粘贴正文"></textarea></label><div><button class="primary">保存草稿</button></div></form>',
    accounts: '<form id="create-user" class="form form-grid" autocomplete="off">'+profileFields+'<label>账号<input name="name" required maxlength="64"></label><label>初始密码<input name="password" type="password" minlength="10" autocomplete="new-password" required></label><label>角色<select name="role">'+options([['learner','普通用户'],['admin','管理员']])+'</select></label><div><button class="primary">创建账号</button></div></form>'
  };
  const labels = {courses:'创建培训场次',library:'上传资料',accounts:'创建账号'};
  const activeTable = {courses:courseTable,library:documentTable,accounts:accountTable}[adminTab];
  const filters = adminTab==='accounts' ? ['管理员','员工'] : [...categories,...(adminTab==='library'?[qaOnly]:[])];
  main.innerHTML = header('管理后台')+
    '<nav class="row toolbar admin-tabs" aria-label="管理模块">'+tabs.map(([id,label])=>'<button type="button" data-action="admin-tab" data-value="'+id+'" aria-pressed="'+(adminTab===id)+'">'+label+'</button>').join('')+'</nav>'+
    '<div id="notice"></div><section class="panel"><h2>'+currentTitle+'</h2><div class="table-toolbar"><input id="admin-search" type="search" placeholder="搜索名称或关联信息" aria-label="搜索'+currentTitle+'"><select id="admin-filter" aria-label="筛选">'+options([['',adminTab==='accounts'?'全部角色':'全部类别'],...filters.map(value=>[value,value])])+'</select><span class="muted table-count" aria-live="polite"></span></div>'+
    activeTable+'</section><details class="panel admin-form"'+(adminTab==='library'&&uploadCourseId?' open':'')+'><summary>'+labels[adminTab]+'</summary>'+forms[adminTab]+'</details>';
  const filter = main.querySelector('#admin-filter');
  const search = main.querySelector('#admin-search');
  if (adminTab==='library') filter.value = libraryCategory;
  bindTableFilters(search,filter,()=>{ if (adminTab==='library') libraryCategory = filter.value; });
  if (adminTab==='courses') bindTrainingDate(main.querySelector('#create-course'));
  if (adminTab!=='library') return;
  const upload = main.querySelector('#upload');
  const courseField = upload.elements.namedItem('course');
  const categoryField = upload.elements.namedItem('category');
  const selected = catalog.find(course => course.id === uploadCourseId);
  if (selected) categoryField.value = selected.category;
  function updateCourseOptions(preferredId) {
    const independent = categoryField.value === qaOnly;
    const matching = independent ? [] : catalog.filter(course=>course.category===categoryField.value);
    courseField.innerHTML = options([['','请选择培训场次'],...matching.map(course=>[course.id,(course.date||'核心专题')+' · '+course.title])]);
    courseField.value = matching.some(course=>course.id===preferredId)?preferredId:'';
    courseField.disabled = independent;
    courseField.required = !independent;
  }
  categoryField.addEventListener('change',()=>updateCourseOptions(courseField.value));
  updateCourseOptions(uploadCourseId);
}

async function render() {
  if (!user) return login();
  navigation();
  if (page === 'home') return home();
  if (page === 'qa') return qa();
  if (page === 'review') {
    courses = await api('trainings');
    if (page === 'review') { renderRecent(); review(); }
    return;
  }
  if (page === 'quiz') {
    if (!attempt) courses = await api('trainings');
    if (page === 'quiz') { renderRecent(); quiz(); }
    return;
  }
  if (page === 'admin' && user.role === 'admin') return admin();
}
async function startCourse(id, restart = false) {
  if (page === 'review') {
    courseId = id;
    lessonIndex = null;

  } else {
    attempt = await api('quiz','POST',{course:id,restart});
  }
}
document.addEventListener('click', async event => {
  const drawerButton=event.target.closest('[data-open-drawer],[data-close-drawer]');
  if (drawerButton) { setDrawer(drawerButton.dataset.openDrawer,drawerButton); return; }
  const target = event.target.closest('[data-action]');
  if (!target || target.disabled) return;
  const {action,value} = target.dataset;
  target.disabled = true;
  try {
    if (action === 'register-view') {
      registering = !registering;
      return login();
    }
    if (action === 'page') {
      setDrawer();
      main.scrollTop=0;
      if (value==='review') openReview(null);
      else page=value;
    }
    if (action === 'recent-course') {
      setDrawer();
      main.scrollTop=0;
      openReview(value);
    }
    if (action === 'review-overview') {
      lessonIndex=null;

    }
    if (action === 'review-lesson') {
      lessonIndex=Number(value);

    }
    
    if (action === 'review-complete') {
      const course=courses.find(item=>item.id===courseId);
      const progress=reviewProgress(courseId);
      const total=course.sections.length;
      const completedIndex=Number(value);
      progress.done=[...new Set([...progress.done,completedIndex])];
      progress.next=Array.from({length:total},(_,i)=>i).find(i=>!progress.done.includes(i)) ?? 0;
      saveReview(courseId,progress);
      lessonIndex=completedIndex+1<total?completedIndex+1:null;

    }
    if (action === 'admin-tab') {
      adminTab = value;
      if (value === 'library') uploadCourseId = '';
    }
    if (action === 'retry-generation') await api('admin/course-generation','POST',{id:value});
    if (action === 'upload-course') { uploadCourseId = value; adminTab = 'library'; }
    if (action === 'delete-course') {
      const course = JSON.parse(value);
      if (!window.confirm('删除「'+course.title+'」会一并删除关联的 '+course.documentCount+' 份资料和该课程的答题记录。确认删除？')) return;
      await api('admin/courses','DELETE',course);
      if (uploadCourseId === course.id) uploadCourseId = '';
      if (courseId === course.id) courseId = null;
      if (attempt?.course === course.id) attempt = null;
      courses = await api('trainings');
    }
    if (action === 'delete-account') {
      if (!window.confirm('删除账号「'+value+'」及其答题记录？')) return;
      await api('admin/users','DELETE',{name:value});
    }
    if (action === 'document-details') {
      const detail = document.getElementById(target.getAttribute('aria-controls'));
      detail.hidden = !detail.hidden;
      target.setAttribute('aria-expanded', String(!detail.hidden));
      target.textContent = detail.hidden ? '查看' : '收起';
      return;
    }
    if (action === 'delete-document') {
      if (!window.confirm('删除后资料将从资料库、培训回顾和检索中移除。确认删除？')) return;
      await api('admin/documents/'+value,'DELETE',{});
      courses = await api('trainings');
    }
    if (action === 'course') await startCourse(value);
    if (action === 'courses') { courseId = null; attempt = null; }

    if (action === 'practice') { page = 'quiz'; await startCourse(value); }
    if (action === 'restart') await startCourse(value, true);
    if (action === 'mistake') { courseId = attempt.course; page = 'review'; lessonIndex = Number(value); }
    if (action === 'answer' || action === 'next') attempt = await api('quiz/action','POST',{id:attempt.id,position:attempt.position,action,answer:value});
    if (action === 'publish') {
      const [id,published] = value.split('|');
      await api('admin/documents/'+id,'PATCH',{published:published === '1'});
      courses = await api('trainings');
    }
    if (action === 'role') {
      const member = JSON.parse(value);
      await api('admin/users','PATCH',{name:member.name,role:member.role === 'admin' ? 'learner':'admin'});
    }
    await render();
    if (action === 'page') main.focus();
  } catch (error) { alertMessage(error.message); }
  finally { target.disabled = false; }
});
main.addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.target;
  const data = Object.fromEntries(new FormData(form));
  const submit = event.submitter;
  if (submit) submit.disabled = true;
  try {
    if (form.id === 'review-ask') {
      const status=form.querySelector('[role=status]');
      status.textContent='正在回答…';
      try {
        const result=await api('review/ask','POST',{course:courseId,lesson:lessonIndex,question:data.question});
        status.textContent=result.text;
      } catch(error) {
        status.textContent=error.message;
      }
      return;
    }
    if (form.id === 'register') {
      await api('register','POST',data);
      registering = false;
      login();
      main.querySelector('[name=name]').value = data.name;
      main.querySelector('#notice').textContent = '注册成功，请登录。';
      return;
    }
    if (form.id === 'login') {
      user = await api('login','POST',data);
      if (reviewLinkId) openReview();
      courses = await api('trainings');
    }
    if (form.id === 'ask') {
      const question = data.question.trim();
      if (!question || history.some(turn=>!turn.result)) return;
      const account = user;
      const previous = history.at(-1)?.question;
      const turn = {question, result:null};
      questionCategory = data.category;
      history.push(turn);
      qa();
      try {
        turn.result = await api('ask','POST',{question,category:data.category,context:previous});
        if (user===account && page==='qa') {
          qa();
          main.querySelector('[name=question]').focus();
        }
      } catch (error) {
        if (user!==account) return;
        history = history.filter(item=>item!==turn);
        if (page==='qa') {
          qa();
          const input = main.querySelector('[name=question]');
          input.value = question;
          input.focus();
          alertMessage(error.message);
        }
      }
      return;
    }
    if (form.id === 'create-course') {
      const created = await api('admin/courses','POST',data);
      uploadCourseId = created.id;
      adminTab = 'library';
      await render();
      main.querySelector('#upload [name=title]')?.focus();
      return;
    }
    if (form.id === 'upload') {
      const files = Array.from(form.elements.namedItem('file').files);
      if (files.length > 20 || files.reduce((size,file)=>size+file.size,0)>20*1024*1024) throw new Error('单批最多 20 份文件，总大小不超过 20 MB');
      if (files.some(file=>!/\.(pdf|docx|pptx|xlsx)$/i.test(file.name))) throw new Error('请选择 PDF、Word（.docx）、PPT（.pptx）或 Excel（.xlsx）');
      const materials = files.length ? await Promise.all(files.map(file => new Promise((resolve,reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve({name:file.name,content:reader.result.split(',')[1]});
        reader.onerror = () => reject(new Error('无法读取 '+file.name));
        reader.readAsDataURL(file);
      }))) : [{title:data.title,body:data.body}];
      uploadCourseId = data.course || '';
      await api('admin/documents','POST',{category:data.category,course:uploadCourseId,files:materials});
    }
    if (form.matches('[data-edit]')) {
      await api('admin/documents/'+form.dataset.id,'PATCH',{...data,published:false});
      courses = await api('trainings');
    }
    if (form.id === 'create-user') await api('admin/users','POST',data);
    await render();

  } catch (error) { alertMessage(error.message); }
  finally { if (submit) submit.disabled = false; }
});
document.querySelector('#logout').addEventListener('click', async () => {
  try {
    await api('logout','POST',{});
    user = null; uploadCourseId = null; page = 'home'; history = []; questionCategory = ''; attempt = null; courseId = null; courses = [];
    login();
  } catch (error) { alertMessage(error.message); }
});
document.addEventListener('keydown',event=>{
  if(event.key==='Escape'&&shell.dataset.drawer) setDrawer();
});
(async () => {
  try {
    ({user,demo} = await api('me'));
    if (user) { courses = await api('trainings'); if (reviewLinkId) openReview(); }
    await render();
  } catch (error) { alertMessage(error.message); }
})();


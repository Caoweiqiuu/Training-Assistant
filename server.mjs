import { modelAvailable, embeddingAvailable, webSearchAvailable, chat, embed, searchWeb } from './ai-services.mjs';
import http from 'node:http';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { scryptSync, randomBytes, timingSafeEqual, randomUUID, createHash } from 'node:crypto';
import { readFileSync, mkdirSync } from 'node:fs';
import { trainings } from './training.mjs';
import { library } from './library.mjs';
import { emergencyResponse } from './emergency.mjs';

const demo = process.env.DEMO_MODE === '1';
if (!demo && !process.env.ADMIN_PASSWORD) throw new Error('请设置 ADMIN_PASSWORD，或以 DEMO_MODE=1 启动。');
mkdirSync(new URL('./data/', import.meta.url), { recursive: true });
const db = new DatabaseSync(process.env.DB_PATH || new URL('./data/' + (demo ? 'demo.sqlite' : 'app.sqlite'), import.meta.url));
db.exec(`
CREATE TABLE IF NOT EXISTS users (name TEXT PRIMARY KEY, password TEXT, role TEXT);
CREATE TABLE IF NOT EXISTS documents (id TEXT PRIMARY KEY, title TEXT, category TEXT, course TEXT, body TEXT, published INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS attempts (id TEXT PRIMARY KEY, owner TEXT, course TEXT, position INTEGER, answers TEXT);
CREATE TABLE IF NOT EXISTS courses (id TEXT PRIMARY KEY, category TEXT, title TEXT, date TEXT, overview TEXT);
CREATE TABLE IF NOT EXISTS vectors (key TEXT PRIMARY KEY, embedding TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS course_ai (course TEXT PRIMARY KEY, revision TEXT NOT NULL, status TEXT NOT NULL, payload TEXT NOT NULL, error TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS quiz_snapshots (attempt TEXT PRIMARY KEY, questions TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS migrations (id TEXT PRIMARY KEY);
CREATE TABLE IF NOT EXISTS removed_courses (id TEXT PRIMARY KEY);
CREATE TABLE IF NOT EXISTS user_profiles (name TEXT PRIMARY KEY, full_name TEXT NOT NULL, business_unit TEXT NOT NULL);
`);
const get = (sql, ...values) => db.prepare(sql).get(...values);
const all = (sql, ...values) => db.prepare(sql).all(...values);
const run = (sql, ...values) => db.prepare(sql).run(...values);
function passwordHash(password, salt = randomBytes(16).toString('hex')) {
  return salt + ':' + scryptSync(password, salt, 64).toString('hex');
}
function passwordMatches(password, stored) {
  return timingSafeEqual(Buffer.from(passwordHash(password, stored.split(':')[0])), Buffer.from(stored));
}
function createUser(name, password, role) {
  run('INSERT INTO users VALUES (?, ?, ?)', name, passwordHash(password), role);
}
function addAccount(body, role) {
  const name = field(body.name, '用户名', 64);
  const password = field(body.password, '密码', 200);
  if (password.length < 10) fail(400, '密码至少 10 个字符');
  if (get('SELECT name FROM users WHERE name=?', name)) fail(409, '用户名已存在');
  const fullName = field(body.fullName, '姓名', 80);
  const businessUnit = field(body.businessUnit, '经营单元', 120);
  transaction(() => {
    createUser(name, password, role);
    run('INSERT INTO user_profiles VALUES (?, ?, ?)', name, fullName, businessUnit);
  });
}
function transaction(work) {
  db.exec('BEGIN');
  try {
    const result = work();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
run('UPDATE documents SET category = ? WHERE category = ?', '社会工作', '社工');
if (!get('SELECT name FROM users WHERE role = ?', 'admin')) {
  createUser('admin', process.env.ADMIN_PASSWORD || 'DemoAdmin2026!', 'admin');
  if (demo) {
    createUser('learner', 'DemoLearner2026!', 'learner');
    for (const course of trainings) {
      run('INSERT INTO documents VALUES (?, ?, ?, ?, ?, 1)', randomUUID(), course.title, course.category, course.id,
        course.sections.map(section => section.title + '\n' + section.text).join('\n\n'));
    }
  }
}
const sessions = new Map();
const assets = {
  '/': ['index.html','text/html'],
  '/style.css': ['style.css','text/css'],
  '/app.js': ['app.js','text/javascript'],
  '/admin-list-demo.html': ['admin-list-demo.html','text/html'],
  '/mac-ui-demo.html': ['mac-ui-demo.html','text/html']
};
const categories = ['照料护理', '后勤安全', '社会工作'];
const qaOnly = '仅知识问答';
run("UPDATE documents SET category=? WHERE course=''", qaOnly);
if (!get('SELECT id FROM migrations WHERE id=?', 'core-library-v1')) {
  db.exec('BEGIN');
  try {
    for (const course of library) {
      const body = course.sections.map(section => section.title + '\n' + section.text).join('\n\n');
      run('INSERT INTO documents VALUES (?, ?, ?, ?, ?, 1)', course.id, course.title, course.category, course.id, body);
    }
    run('INSERT INTO migrations VALUES (?)', 'core-library-v1');
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
function courseCatalog() {
  const removed = new Set(all('SELECT id FROM removed_courses').map(row => row.id));
  const linked = new Set(all("SELECT DISTINCT course FROM documents WHERE course <> ''").map(row => row.course));
  const samples = [...library.map(course => ({...course, questions: []})), ...trainings]
    .filter(course => linked.has(course.id));
  return [...samples, ...all('SELECT * FROM courses ORDER BY date DESC, rowid DESC').map(course => ({
    ...course, sections: [], questions: []
  }))].filter(course => !removed.has(course.id));
}
function fail(status, message) { throw Object.assign(new Error(message), { status }); }
const documentLimit = 20 * 1024 * 1024;
const bundledPython = process.env.USERPROFILE + '/.cache/codex-runtimes/codex-primary-runtime/dependencies/python/python.exe';
const python = process.env.MATERIAL_PYTHON || (existsSync(bundledPython) ? bundledPython : 'python');
async function extractMaterial(file) {
  const name = field(file.name, '文件名', 255);
  const extension = name.match(/\.(pdf|docx|pptx|xlsx)$/i)?.[1].toLowerCase();
  if (!extension || typeof file.content !== 'string') fail(400, '请选择 PDF、Word、PPT 或 Excel 文件');
  const bytes = Buffer.from(file.content, 'base64');
  if (!bytes.length || bytes.length > documentLimit) fail(400, name + '：文件为空或超过 20 MB');
  const body = await new Promise((resolve, reject) => {
    const child = execFile(python, [fileURLToPath(new URL('./extract-material.py', import.meta.url)), extension],
      {windowsHide:true, timeout:45000, maxBuffer:4 * 1024 * 1024}, (error, stdout) => {
        if (error) return reject(Object.assign(new Error(name + (error.code === 'ENOENT' ? '：服务器未配置文档解析环境' : '：无法提取正文，请检查文件是否损坏、加密或尺寸过大')), {status:422}));
        resolve(stdout.trim());
      });
    child.stdin.on('error', () => {});
    child.stdin.end(bytes);
  });
  if (!body) fail(422, name + '：未提取到文字，请上传带文字层的文件');
  return { title: name, body };
}
async function readBody(req, limit = 1024 * 1024) {
  const parts = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) fail(413, '请求内容超过大小限制');
    parts.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(parts).toString()); }
  catch { fail(400, '请求格式无效'); }
}
function field(value, label, limit) {
  if (typeof value !== 'string' || !value.trim() || value.length > limit) fail(400, label + '为空或超出长度限制');
  return value.trim();
}
function terms(value) {
  const normalized = value.toLowerCase();
  const words = normalized.match(/[a-z0-9]+/g) || [];
  const phrases = normalized.match(/[\p{Script=Han}]+/gu) || [];
  for (const phrase of phrases) {
    for (let i = 0; i < phrase.length - 1; i++) words.push(phrase.slice(i, i + 2));
  }
  return new Set(words);
}
function documentChunks(doc, size = 800) {
  let locator = '';
  const chunks = [];
  for (const paragraph of doc.body.split(/\r?\n\s*\r?\n/)) {
    const marker = paragraph.match(/^(第\s*\d+\s*(?:页|张幻灯片)|工作表：[^\r\n]+)/);
    if (marker) locator = marker[0];
    for (let offset=0;offset<paragraph.length;offset+=size) {
      const text = paragraph.slice(offset,offset+size).trim();
      if (text) chunks.push({title:doc.title,locator,text});
    }
  }
  return chunks;
}
function teachingChunks(doc) {
  const batches = [];
  for (const chunk of documentChunks(doc, 5000)) {
    const last = batches.at(-1);
    if (last && last.text.length + chunk.text.length + 2 <= 5000) {
      last.text += '\n\n'+chunk.text;
      if (chunk.locator && !last.locations.includes(chunk.locator)) last.locations.push(chunk.locator);
    } else batches.push({title:chunk.title,text:chunk.text,locations:chunk.locator?[chunk.locator]:[]});
  }
  return batches.map(({locations,...batch})=>({...batch,locator:locations.join('、')}));
}
function vectorKey(chunk) {
  return createHash('sha256').update(process.env.EMBEDDING_MODEL+'\0'+chunk.text).digest('hex');
}
async function indexChunks(chunks) {
  if (!embeddingAvailable) return;
  const missing = new Map();
  for (const chunk of chunks) {
    const key = vectorKey(chunk);
    if (!get('SELECT key FROM vectors WHERE key=?',key)) missing.set(key,chunk.text);
  }
  const entries = [...missing];
  for (let i=0;i<entries.length;i+=32) {
    const batch = entries.slice(i,i+32);
    const vectors = await embed(batch.map(([,text])=>text));
    transaction(()=>batch.forEach(([key],j)=>run('INSERT OR IGNORE INTO vectors VALUES (?,?)',key,JSON.stringify(vectors[j]))));
  }
}
function similarity(a,b) {
  if (a.length!==b.length) return 0;
  let dot=0,aa=0,bb=0;
  for(let i=0;i<a.length;i++){dot+=a[i]*b[i];aa+=a[i]*a[i];bb+=b[i]*b[i];}
  return aa&&bb ? dot/Math.sqrt(aa*bb) : 0;
}
const retrievalAliases = [
  [/入住/, /交接|记录/, '入住评估 入住登记 入住交接 服务档案 入住协议'],
  [/外出|离院/, /返回|回来|回院|返院/, '外出返回 返院核对 回院登记 外出返院'],
  [/分级|等级/, /复核|复评|调整/, '护理分级 复评触发 版本变更 重新评估 动态评估 等级调整'],
  [/投诉|申诉/, /登记|记录/, '投诉登记 诉求及资料 时间与接收 核查进展 处理结果'],
  [/辅具|器具|助行器|轮椅/, /交接|核对/, '辅助器具 器具适配 清洁维护 配件检修 失效停用'],
  [/饮水|喝水/, /观察|注意|脱水/, '饮水支持 饮水记录 脱水线索 吞咽异常 饮水量']
];
async function retrieve(question, category, course = '') {
  const query = terms(question.replace(/养老机构培训中[，,]?|如何做好|应该|怎么办|怎么处理/g, ''));
  const aliases = terms(retrievalAliases.filter(([topic,intent])=>topic.test(question)&&intent.test(question)).map(([, , extra])=>extra).join(' '));
  const records = course ? all('SELECT title,body FROM documents WHERE published=1 AND course=?',course) :
    all("SELECT title,body FROM documents WHERE published=1 AND (?='' OR category=? OR category=?)",category,category,qaOnly);
  const chunks = records.flatMap(doc=>documentChunks(doc));
  let vector;
  if (chunks.length && embeddingAvailable) {
    try { [vector] = await embed([question]); } catch { /* Keyword retrieval remains available. */ }
  }
  return chunks.map(chunk=>{
    const words=terms(chunk.title+' '+chunk.text);
    const keyword=[...query].filter(term=>words.has(term)).length;
    const expanded=[...aliases].filter(term=>words.has(term)).length;
    const titleWords=terms(chunk.title);
    const titleScore=[...query].filter(term=>titleWords.has(term)).length;
    const cached=vector && get('SELECT embedding FROM vectors WHERE key=?',vectorKey(chunk));
    const semantic=cached?similarity(vector,JSON.parse(cached.embedding)):0;
    return {...chunk,keyword,semantic,score:keyword+expanded*0.35+titleScore*0.6+Math.max(0,semantic)*6};
  }).filter(chunk=>chunk.keyword>=Math.min(2,query.size)&&query.size>0 || chunk.semantic>=0.35)
    .sort((a,b)=>b.score-a.score).slice(0,8)
    .map(({title,locator,text},id)=>({id,title,locator,text}));
}
async function answer(question, category, context, course = '') {
  const emergency=emergencyResponse(question);
  if (emergency) return {label:'现场应急',text:emergency,sources:[]};
  const institution = /本院|本机构|我们院|我们这里/.test(question);
  const query=/^(那|然后|接下来|第|还有|它|这个|这一步)/.test(question)?question+' '+context:question;
  const internal=await retrieve(course&&context?query+' '+context:query,category,course);
  const sourceNames = evidence=>[...new Set(evidence.map(x=>[x.title,x.locator].filter(Boolean).join(' · ')))];
  let partial, used=[];
  if (internal.length && modelAvailable) {
    try {
      const result=await chat('你是养老机构知识助手。直接回答问题，避免“根据资料”“依据资料”等起手语。问“有哪些”时，综合多条相关片段归纳可执行清单。问“什么时候”时，区分复核触发条件与固定周期；仅在用户询问固定周期且片段未交代时标记该部分缺失。一般操作建议写明适用边界，不冒充统一表单或本机构规定。不同场景的记录要求不要混同。输出 {status:"supported|partial|missing",answer:"",ids:[数字]}。语义相似不等于有依据；本机构规定仅按明确的内部材料回答。', {question,context,evidence:internal});
      used=internal.filter(x=>Array.isArray(result.ids)&&result.ids.includes(x.id));
      if (typeof result.answer==='string' && result.answer.trim() && used.length) {
        if (result.status==='supported') return {label:'知识库回答',text:result.answer,sources:sourceNames(used)};
        if (result.status==='partial') partial=result.answer;
      }
    } catch { /* Fall through to the available sources. */ }
  }
  if (institution) return {label:'机构资料待核实',text:(partial?partial+'\n\n':'')+'本机构未被资料证实的要求，请向本机构负责人核实。',sources:partial?sourceNames(used):[]};
  if (course) return {label:'课程答疑',text:partial?partial+'\n\n其余问题尚缺少本课程中的明确说明。':'本课程暂无足够内容回答这个问题。',sources:sourceNames(used)};
  let searchFailed=false;
  if (webSearchAvailable) {
    try {
      const online=await searchWeb(query);
      if (online) return {label:partial?'内部资料及联网补充':'联网参考',
        text:partial?partial+'\n\n联网补充：'+online.text:online.text,sources:partial?sourceNames(used):[],links:online.links};
    } catch { searchFailed=true; }
  }
  if (partial) return {label:'部分有依据',text:partial+'\n\n其余部分暂未找到可核实依据。'+(searchFailed?'联网搜索暂时不可用。':''),sources:sourceNames(used)};
  if (internal.length && !modelAvailable) return {label:'知识库资料摘录',text:internal.map(x=>x.text).join('\n\n'),sources:sourceNames(internal)};
  return {label:'暂无可核实资料',text:'暂未找到足以回答的资料。'+(searchFailed?'联网搜索暂时不可用。':!webSearchAvailable?'当前未配置 DeepSeek 联网搜索。':''),sources:[]};
}
function generated(course) {
  const version=get('SELECT * FROM course_ai WHERE course=?',course);
  return version?.status==='ready'?{...JSON.parse(version.payload),revision:version.revision}:null;
}
function quizContent(row) {
  const snapshot=get('SELECT questions FROM quiz_snapshots WHERE attempt=?',row.id);
  return snapshot?JSON.parse(snapshot.questions):{questions:trainings.find(item=>item.id===row.course)?.questions || [],revision:null};
}
const jobs=new Map();
const evidenceText = text => text.normalize('NFKC').replace(/[\s\p{P}]/gu,'');
function scheduleCourse(course, retry=false, regenerate=false) {
  if (!course) return;
  const docs=all('SELECT id,title,body FROM documents WHERE course=? AND published=1 ORDER BY id',course);
  if (!docs.length) { run('DELETE FROM course_ai WHERE course=?',course); return; }
  const revision=createHash('sha256').update('teaching-v2\0').update(JSON.stringify(docs)).digest('hex');
  const current=get('SELECT revision,status FROM course_ai WHERE course=?',course);
  const previousRevision=createHash('sha256').update(JSON.stringify(docs)).digest('hex');
  if (!regenerate&&current?.status==='ready'&&current.revision===previousRevision) return;
  if (current?.revision===revision && (jobs.get(course)===revision || (!regenerate&&current.status==='ready') || (!retry&&current.status==='failed'))) return;
  run('INSERT OR REPLACE INTO course_ai VALUES (?,?,?,?,?)',course,revision,modelAvailable?'pending':'unconfigured','','');
  if (!modelAvailable) return;
  jobs.set(course,revision);
  setImmediate(async()=>{
    try {
      const chunks=docs.flatMap(teachingChunks);
      const sections=[],questions=[];
      for (const chunk of chunks) {
        if(jobs.get(course)!==revision || get('SELECT revision FROM course_ai WHERE course=?',course)?.revision!==revision) return;
        const result=await chat('为养老机构员工生成自学讲解和试题。先提取必讲知识点，再按原文顺序讲清原理、操作、适用条件、例外和岗位边界。输出 JSON，根字段 lessons 和 questions 都是数组。lessons 每项含 title、text 和 keyPoints（非空字符串数组，逐项列出该节实际讲解的知识点）。questions 每项含 type、stem、options、answer、explanation、evidence 和 lesson。优先考查不同知识点，覆盖关键操作和风险边界；同一考点避免换句式重复出题。题干精确区分角色、动作及情境，单选只有一个正确答案。题干直接提问，解析直接解释对错，避免“根据资料”“依据资料”等措辞。type 只能填“单选题”或“判断题”；判断题选项固定为“对”和“错”。answer 必须完整复制 options 中的正确选项。lesson 必须填从 0 开始的章节序号。evidence 必须完整复制支持答案的一段连续原文。纯目录、版权或无实质信息可返回空数组。',chunk);
        const offset=sections.length;
        const cite=[chunk.title,chunk.locator].filter(Boolean).join(' · ');
        const lessons=Array.isArray(result.lessons)?result.lessons:[], items=Array.isArray(result.questions)?result.questions:[];
        for(const lesson of lessons) {
          if(typeof lesson?.title!=='string'||!lesson.title.trim()||typeof lesson.text!=='string'||!lesson.text.trim()) throw new Error('章节格式不完整');
          const keyPoints=Array.isArray(lesson.keyPoints)?lesson.keyPoints.filter(point=>typeof point==='string'&&point.trim()):[];
          if(!keyPoints.length) throw new Error('章节缺少必讲知识点');
          sections.push({title:lesson.title.trim(),text:lesson.text.trim(),keyPoints,source:cite});
        }
        for(const q of items) {
          if (!['单选题','判断题'].includes(q?.type)||!Array.isArray(q.options)||q.options.some(x=>typeof x!=='string'||!x.trim())||
            new Set(q.options).size!==q.options.length||!q.options.includes(q.answer)||typeof q.stem!=='string'||!q.stem.trim()||
            typeof q.explanation!=='string'||!q.explanation.trim()||typeof q.evidence!=='string'||q.evidence.trim().length<4||
            evidenceText(q.evidence).length<4||!evidenceText(chunk.text).includes(evidenceText(q.evidence))||!Number.isInteger(q.lesson)||!lessons[q.lesson]||
            (q.type==='判断题'?(q.options.length!==2||!q.options.includes('对')||!q.options.includes('错')):q.options.length<2)) continue;
          const stem=evidenceText(q.stem);
          if (!questions.some(item=>evidenceText(item.stem)===stem)) questions.push({type:q.type,stem:q.stem.trim(),options:q.options,answer:q.answer,
            explanation:q.explanation,source:cite,section:offset+q.lesson});
        }
      }
      if (!sections.length || !['单选题','判断题'].every(type=>questions.some(question=>question.type===type))) {
        throw new Error('生成校验未通过：讲解 '+sections.length+' 节，单选 '+questions.filter(q=>q.type==='单选题').length+' 题，判断 '+questions.filter(q=>q.type==='判断题').length+' 题');
      }
      run("UPDATE course_ai SET status='ready',payload=? WHERE course=? AND revision=?",JSON.stringify({sections,questions}),course,revision);
    } catch(error) {
      run("UPDATE course_ai SET status='failed',error=? WHERE course=? AND revision=?",String(error.message).slice(0,200),course,revision);
    } finally { if(jobs.get(course)===revision) jobs.delete(course); }
  });
}
function refreshPublished(doc,retry=false) {
  if (!doc) return;
  if (doc.published) setImmediate(()=>indexChunks(documentChunks(doc)).catch(()=>{}));
  scheduleCourse(doc.course,retry);
}

function quizState(row) {
  const {questions,revision} = quizContent(row);
  const question = questions[row.position];
  const answers = JSON.parse(row.answers);
  const { answer: correct, explanation, section, ...publicQuestion } = question || {};
  return {
    id: row.id, course: row.course, position: row.position, total: questions.length, revision,
    question: question ? publicQuestion : null, feedback: answers[row.position] || null,
    summary: question ? null : { correct: answers.filter(item => item.correct).length, mistakes: answers.filter(item => !item.correct) }
  };
}
function send(res, status, value) {
  res.writeHead(status, {'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store'});
  res.end(JSON.stringify(value));
}
export const server = http.createServer(async (req, res) => {
  try {
    const path = new URL(req.url, 'http://localhost').pathname;
    const method = req.method;
    if (method === 'GET' && Object.hasOwn(assets, path)) {
      const [file, type] = assets[path];
      res.writeHead(200, {'Content-Type': type + '; charset=utf-8'});
      return res.end(readFileSync(new URL('./public/' + file, import.meta.url)));
    }
    if (!path.startsWith('/api/')) fail(404, '页面不存在');
    if (method !== 'GET' && !/^application\/json(?:;|$)/i.test(req.headers['content-type'] || '')) fail(415, '需要 JSON 请求');
    const token = req.headers.cookie?.match(/(?:^|; )sid=([a-f0-9]+)/)?.[1];
    const session = sessions.get(token);
    if (session && session.expires <= Date.now()) sessions.delete(token);
    const user = session && session.expires > Date.now() && get('SELECT name, role FROM users WHERE name = ?', session.name);
    if (path === '/api/register' && method === 'POST') {
      addAccount(await readBody(req), 'learner');
      return send(res, 201, {});
    }
    if (path === '/api/login' && method === 'POST') {
      const body = await readBody(req);
      const name = field(body.name, '用户名', 64);
      const password = field(body.password, '密码', 200);
      const account = get('SELECT * FROM users WHERE name = ?', name);
      if (!passwordMatches(password, account?.password || invalidPassword) || !account) fail(401, '账号或密码错误');
      sessions.delete(token);
      const id = randomBytes(32).toString('hex');
      sessions.set(id, { name: account.name, expires: Date.now() + 8 * 3600 * 1000 });
      res.setHeader('Set-Cookie', 'sid=' + id + '; Path=/; HttpOnly; SameSite=Strict; Max-Age=28800' + (process.env.SECURE_COOKIE === '1' ? '; Secure' : ''));
      return send(res, 200, {name: account.name, role: account.role});
    }
    if (path === '/api/me' && method === 'GET') return send(res, 200, {user: user || null, demo});
    if (!user) fail(401, '请先登录');
    if (path === '/api/logout' && method === 'POST') {
      sessions.delete(token);
      res.setHeader('Set-Cookie', 'sid=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0');
      return send(res, 200, {});
    }
    if (path.startsWith('/api/admin/') && user.role !== 'admin') fail(403, '仅管理员可以访问后台');
    if (path === '/api/admin/courses' && method === 'GET') {
      return send(res, 200, courseCatalog().map(({questions, sections, ...course}) => {
        const job=get('SELECT status,error FROM course_ai WHERE course=?',course.id);
        return {...course, generationStatus:job?.status||'', generationError:job?.error||''};
      }));
    }
    if (path === '/api/admin/course-generation' && method === 'POST') {
      const {id}=await readBody(req);
      if (!courseCatalog().some(item=>item.id===id)) fail(404,'培训场次不存在');
      scheduleCourse(id,true,true);
      return send(res,202,{});
    }
    if (path === '/api/admin/courses' && method === 'POST') {
      const body = await readBody(req);
      const title = field(body.title, '培训名称', 120);
      const date = field(body.date, '培训日期', 10);
      const overview = typeof body.overview === 'string' ? body.overview.trim().slice(0, 300) : '';
      if (!categories.includes(body.category)) fail(400, '请选择分类');
      const parsed = new Date(date);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(+parsed) || parsed.toISOString().slice(0, 10) !== date) fail(400, '请选择有效培训日期');
      const id = randomUUID();
      run('INSERT INTO courses VALUES (?, ?, ?, ?, ?)', id, body.category, title, date, overview);
      return send(res, 201, {id});
    }
    if (path === '/api/admin/courses' && method === 'DELETE') {
      const {id, documentCount} = await readBody(req);
      if (!courseCatalog().some(course => course.id === id)) fail(404, '培训场次不存在');
      transaction(() => {
        if (get('SELECT COUNT(*) AS count FROM documents WHERE course=?', id).count !== documentCount) fail(409, '关联资料数量已变化，请刷新后重新确认');
        run('DELETE FROM documents WHERE course=?', id);
        run('DELETE FROM course_ai WHERE course=?',id);
        run('DELETE FROM quiz_snapshots WHERE attempt IN (SELECT id FROM attempts WHERE course=?)',id);
        run('DELETE FROM attempts WHERE course=?', id);
        run('DELETE FROM courses WHERE id=?', id);
        run('INSERT INTO removed_courses VALUES (?)', id);
      });
      return send(res, 200, {});
    }
    if (path === '/api/admin/documents' && method === 'GET') return send(res, 200, all('SELECT * FROM documents ORDER BY rowid DESC'));
    if (path === '/api/admin/documents' && method === 'POST') {
      const body = await readBody(req, Math.ceil(documentLimit * 4 / 3) + 65536);
      const {category} = body;
      if (![...categories, qaOnly].includes(category)) fail(400, '请选择分类');
      const course = body.course || '';
      if (category === qaOnly ? Boolean(course) : !courseCatalog().some(item => item.id === course && item.category === category)) fail(400, '请核对资料类别与关联场次');
      const files = body.files ?? [body];
      if (!Array.isArray(files) || files.length < 1 || files.length > 20) fail(400, '一次可上传 1–20 份资料');
      const parsed = [];
      for (const file of files) parsed.push(file?.name ? await extractMaterial(file) : file);
      if (get('SELECT role FROM users WHERE name=?', user.name)?.role !== 'admin') fail(403, '仅管理员可以上传资料');
      if (course && !courseCatalog().some(item => item.id === course && item.category === category)) fail(409, '关联场次已变化，请重新选择');
      const ids = transaction(() => parsed.map(file => {
        const title = field(file?.title, '标题', 255);
        const content = field(file?.body, '资料', 1000000);
        const id = randomUUID();
        run('INSERT INTO documents VALUES (?, ?, ?, ?, ?, 0)', id, title, category, course, content);
        return id;
      }));
      return send(res, 201, {id: ids[0], ids});
    }
    const documentId = path.match(/^\/api\/admin\/documents\/([\w-]+)$/)?.[1];
    if (documentId && method === 'DELETE') {
      const previous=get('SELECT course,published FROM documents WHERE id=?',documentId);
      if (!run('DELETE FROM documents WHERE id=?', documentId).changes) fail(404, '资料不存在');
      if (previous.published) scheduleCourse(previous.course,true);
      return send(res, 200, {});
    }
    if (documentId && method === 'PATCH') {
      const body = await readBody(req, 7 * 1024 * 1024);
      if (typeof body.published !== 'boolean') fail(400, '请选择发布状态');
      if (body.title !== undefined || body.body !== undefined) {
        const title = field(body.title, '标题', 255);
        const content = field(body.body, '资料', 1000000);
        if (body.published) fail(400, '请先保存草稿，再发布');
        if (!run('UPDATE documents SET title=?, body=?, published=0 WHERE id=?', title, content, documentId).changes) fail(404, '资料不存在');
      } else if (!run('UPDATE documents SET published=? WHERE id=?', Number(body.published), documentId).changes) {
        fail(404, '资料不存在');
      }
      refreshPublished(get('SELECT title,course,body,published FROM documents WHERE id=?',documentId),true);
      return send(res, 200, {});
    }
    if (path === '/api/admin/users' && method === 'GET') return send(res, 200, all('SELECT users.name, role, full_name AS fullName, business_unit AS businessUnit FROM users LEFT JOIN user_profiles USING(name) ORDER BY users.name'));
    if (path === '/api/admin/users' && method === 'DELETE') {
      const name = field((await readBody(req)).name, '账号', 64);
      if (name === user.name) fail(400, '无法删除当前登录账号');
      transaction(() => {
        if (!run('DELETE FROM users WHERE name=?', name).changes) fail(404, '账号不存在');
        run('DELETE FROM user_profiles WHERE name=?', name);
        run('DELETE FROM quiz_snapshots WHERE attempt IN (SELECT id FROM attempts WHERE owner=?)',name);
        run('DELETE FROM attempts WHERE owner=?', name);
      });
      for (const [key, active] of sessions) if (active.name === name) sessions.delete(key);
      return send(res, 200, {});
    }
    if (path === '/api/admin/users' && method === 'POST') {
      const body = await readBody(req);
      addAccount(body, body.role === 'admin' ? 'admin' : 'learner');
      return send(res, 201, {});
    }
    if (path === '/api/admin/users' && method === 'PATCH') {
      const body = await readBody(req);
      if (body.name === user.name || !['admin','learner'].includes(body.role)) fail(400, '无法修改该角色');
      if (!run('UPDATE users SET role=? WHERE name=?', body.role, body.name).changes) fail(404, '用户不存在');
      return send(res, 200, {});
    }
    if (path === '/api/trainings' && method === 'GET') {
      return send(res, 200, courseCatalog().flatMap(({questions, sections, ...course}) => {
        if (!get('SELECT id FROM documents WHERE course=? AND published=1 LIMIT 1',course.id)) return [];
        const content=generated(course.id);
        const status=get('SELECT status FROM course_ai WHERE course=?',course.id)?.status;
        return [{...course,hasQuiz:Boolean(content?.questions.length),sections:content?.sections||[],revision:content?.revision,reviewStatus:status||'unconfigured'}];
      }));
    }
    if (path === '/api/ask' && method === 'POST') {
      const body = await readBody(req);
      const question = field(body.question, '问题', 800);
      const context = typeof body.context === 'string' ? body.context.slice(0, 500) : '';
      const category = categories.includes(body.category) ? body.category : '';
      return send(res, 200, await answer(question, category, context));
    }
    if (path === '/api/review/ask' && method === 'POST') {
      const body=await readBody(req);
      const question=field(body.question,'问题',800);
      const course=field(body.course,'培训场次',100);
      if (!get('SELECT id FROM documents WHERE course=? AND published=1 LIMIT 1',course)) fail(404,'培训场次暂无已发布资料');
      const lesson=generated(course)?.sections[body.lesson];
      return send(res,200,await answer(question,'',lesson?.title||'',course));
    }
    if (path === '/api/quiz' && method === 'POST') {
      const body = await readBody(req);
      const course = courseCatalog().find(item => item.id === body.course);
      if (!course) fail(404, '培训场次不存在');
      if (!get('SELECT id FROM documents WHERE course=? AND published=1 LIMIT 1', course.id)) fail(404, '培训场次暂无已发布资料');
      const recent = get('SELECT * FROM attempts WHERE owner=? AND course=? ORDER BY rowid DESC LIMIT 1', user.name, course.id);
      if (recent && !body.restart && quizContent(recent).questions.length) return send(res, 200, quizState(recent));
      const content=generated(course.id);
      if (!content?.questions.length) fail(409, '本场培训的试题尚未生成');
      const id = randomUUID();
      transaction(()=>{
        run('INSERT INTO attempts VALUES (?, ?, ?, 0, ?)', id, user.name, course.id, '[]');
        run('INSERT INTO quiz_snapshots VALUES (?,?)',id,JSON.stringify({questions:content.questions,revision:content.revision}));
      });
      return send(res, 201, quizState(get('SELECT * FROM attempts WHERE id=?', id)));
    }
    if (path === '/api/quiz/action' && method === 'POST') {
      const body = await readBody(req);
      const row = get('SELECT * FROM attempts WHERE id=? AND owner=?', body.id, user.name);
      if (!row) fail(404, '答题记录不存在');
      if (!get('SELECT id FROM documents WHERE course=? AND published=1 LIMIT 1', row.course)) fail(404, '培训场次暂无已发布资料');
      const {questions} = quizContent(row);
      if (!questions.length) fail(409,'试题版本不可用');
      const question = questions[row.position];
      const answers = JSON.parse(row.answers);
      if (!question || row.position !== body.position) return send(res, 200, quizState(row));
      if (body.action === 'answer' && !answers[row.position]) {
        if (!question.options.includes(body.answer)) fail(400, '请选择有效答案');
        answers.push({correct: body.answer === question.answer, answer: question.answer, explanation: question.explanation, section: question.section});
        run('UPDATE attempts SET answers=? WHERE id=?', JSON.stringify(answers), row.id);
      } else if (body.action === 'next' && answers[row.position]) {
        run('UPDATE attempts SET position=position+1 WHERE id=?', row.id);
      }
      return send(res, 200, quizState(get('SELECT * FROM attempts WHERE id=?', row.id)));
    }
    fail(404, '接口不存在');
  } catch (error) {
    if (!error.status) console.error(error);
    send(res, error.status || 500, {error: error.status ? error.message : '服务暂不可用'});
  }
});
const invalidPassword = passwordHash(randomUUID());
const host = process.env.HOST || '127.0.0.1';
server.listen(Number(process.env.PORT || 4173), host, () => {
  console.log('培训助手监听 ' + host + ':' + server.address().port);
  for (const doc of all('SELECT title,body,course,published FROM documents WHERE published=1')) {
    const previous = get('SELECT error FROM course_ai WHERE course=?',doc.course);
    refreshPublished(doc,previous?.error==='fetch failed');
  }
});



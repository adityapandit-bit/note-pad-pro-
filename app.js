/* NotePad Pro — a stylus-first writing notebook.
   Uses the Pointer Events API: pen pressure, tilt, coalesced samples,
   palm rejection and pinch gestures. Pure vanilla JS, no build step. */
'use strict';

const PAGE_W = 1240, PAGE_H = 1754;   // logical page size (A4 ratio)
const RENDER = 2;                     // canvas supersampling for crisp ink
const STORE_KEY = 'notepad-pro-v2';
const OLD_STORE_KEY = 'notepad-pro-v1';
const $ = s => document.querySelector(s);

const paperCanvas = $('#paperCanvas'), inkCanvas = $('#inkCanvas'), lassoCanvas = $('#lassoCanvas');
const paperCtx = paperCanvas.getContext('2d'), inkCtx = inkCanvas.getContext('2d'), lassoCtx = lassoCanvas.getContext('2d');
const pageStack = $('#pageStack'), stage = $('#stage'), stageWrap = $('#stageWrap');
const cursorRing = $('#cursorRing');

/* ---------------- State ---------------- */
function uid(){ return Math.random().toString(36).slice(2,9) + Date.now().toString(36); }

function sampleSquiggle(color){
  const pts = [];
  for(let x = 132; x <= 820; x += 7){
    const t = (x - 132) / 688;
    pts.push({
      x, y: 382 + Math.sin(t * Math.PI * 5.2) * 26 * (1 - t * 0.35),
      p: 0.30 + 0.62 * (0.5 + 0.5 * Math.sin(t * Math.PI * 3.4)), tilt: 0
    });
  }
  return { type:'stroke', id:uid(), tool:'pen', color, size:7, smooth:true, pressureGain:1, points:pts };
}

function defaultNotebook(){
  const at = (x,y,text,fontSize,color) => ({ type:'text', id:uid(), x, y, text, fontSize, color, w:600, h:fontSize });
  return {
    name: 'My Notebook',
    current: 0,
    settings: { tool:'pen', color:'#232946', size:7, palm:true, stylusOnly:false, smooth:true, fullscreen:true, pressure:1 },
    pages: [
      { id:uid(), name:'Welcome', paper:'lined', objects:[
        at(118, 168, 'My Notebook', 92, '#232946'),
        at(122, 238, 'A notebook for your stylus', 46, '#5b6b8c'),
        at(122, 312, 'Write below — press harder for a thicker line,', 40, '#3d414c'),
        at(122, 362, 'lighter for a thin one. Rest your palm freely. ✎', 40, '#3d414c'),
        sampleSquiggle('#2563eb'),
        at(122, 540, '…or tap the Text tool up top and type.', 44, '#3d414c'),
        at(122, 600, 'Pinch to zoom in for neat handwriting.', 44, '#3d414c'),
        at(122, 660, 'Use the Eraser, change the paper →', 44, '#3d414c'),
      ]},
      { id:uid(), name:'Ideas', paper:'grid', objects:[
        at(70, 150, 'Ideas & sketches', 52, '#232946'),
      ]},
    ]
  };
}

function defaultSettings(color){
  return { tool:'pen', lastPen:'pen', lastShape:'rect', color: color || '#f5f5f5', size:7, palm:true, stylusOnly:false, smooth:true, fullscreen:true, shapeFill:false, tapeIdx:0, autoShapes:true, textFont:'caveat', lastStamp:'star', pressure:1 };
}
function autoTitle(){
  const d = new Date();
  const p = n => String(n).padStart(2, '0');
  return `New note ${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())}`;
}
function blankNote(type, opts){
  opts = opts || {};
  return {
    id: uid(),
    name: opts.name || autoTitle(),
    type: type || 'handwritten',
    createdAt: Date.now(), updatedAt: Date.now(),
    favorite: false, shared: false, deleted: false, pinned: false, archived: false, tags: [], status: 'todo', versions: [],
    folder: opts.folder || null,
    recordings: [], sources: [],
    settings: Object.assign(defaultSettings(opts.color), opts.settings || {}),
    pages: opts.pages || [{ id: uid(), name:'Page 1', paper: opts.paper || 'dark', objects: [] }],
    current: 0
  };
}
function normalizeNote(n){
  n.id = n.id || uid();
  n.type = n.type || 'handwritten';
  n.createdAt = n.createdAt || Date.now();
  n.updatedAt = n.updatedAt || n.createdAt;
  n.favorite = !!n.favorite; n.shared = !!n.shared; n.deleted = !!n.deleted;
  n.pinned = !!n.pinned; n.archived = !!n.archived;
  n.tags = Array.isArray(n.tags) ? n.tags.filter(t => typeof t === 'string' && t.trim()).map(t => t.trim().replace(/^#+/, '').toLowerCase()).filter((t, i, a) => a.indexOf(t) === i).slice(0, 8) : [];
  n.status = ['todo', 'doing', 'done'].includes(n.status) ? n.status : 'todo';
  n.versions = Array.isArray(n.versions) ? n.versions : [];
  n.folder = n.folder || null;
  n.recordings = Array.isArray(n.recordings) ? n.recordings : [];
  n.sources = Array.isArray(n.sources) ? n.sources : [];
  n.settings = Object.assign(defaultSettings('#232946'), n.settings);
  if(!Array.isArray(n.pages) || !n.pages.length)
    n.pages = [{ id: uid(), name:'Page 1', paper:'dark', objects: [] }];
  n.current = Math.min(Math.max(0, n.current|0), n.pages.length - 1);
  return n;
}
function normalizeSyllabus(s){
  if(!s || typeof s !== 'object') return null;
  s.id = s.id || uid();
  s.name = (s.name || 'Syllabus').toString();
  s.createdAt = s.createdAt || Date.now();
  s.updatedAt = s.updatedAt || s.createdAt;
  s.chapters = (Array.isArray(s.chapters) ? s.chapters : []).map(ch => {
    const c = (ch && typeof ch === 'object') ? ch : {};
    c.id = c.id || uid();
    c.name = (c.name || 'Chapter').toString();
    c.topics = (Array.isArray(c.topics) ? c.topics : [])
      .filter(t => t && typeof t.title === 'string' && t.title.trim())
      .map(t => ({ id: t.id || uid(), title: t.title, done: !!t.done }));
    return c;
  });
  return s;
}
/* Class 10 Pre-Board 2026 (Sri Sathya Sai Vidya Vihar, Indore) — seeded
   once into the Syllabus tracker, ordered by exam date. Maths uses the
   standard CBSE Class 10 chapter list since the notice says "complete
   syllabus as per CBSE" without naming chapters. */
function buildDefaultSyllabuses(){
  const T = title => ({ id: uid(), title, done: false });
  const C = (name, topics) => ({ id: uid(), name, topics: topics.map(T) });
  const S = (name, examDate, chapters) => ({
    id: uid(), name, examDate: examDate || '', createdAt: Date.now(), updatedAt: Date.now(), chapters
  });
  const employability = [
    'Unit 1 – Communication Skills-II', 'Unit 2 – Self-Management Skills-II',
    'Unit 3 – ICT Skills-II', 'Unit 4 – Entrepreneurial Skills-II', 'Unit 5 – Green Skills-II'
  ];
  return [
    S('Mathematics', '2026-12-24', [
      C('Complete CBSE Syllabus', [
        'Ch 1 – Real Numbers', 'Ch 2 – Polynomials',
        'Ch 3 – Pair of Linear Equations in Two Variables', 'Ch 4 – Quadratic Equations',
        'Ch 5 – Arithmetic Progressions', 'Ch 6 – Triangles', 'Ch 7 – Coordinate Geometry',
        'Ch 8 – Introduction to Trigonometry', 'Ch 9 – Some Applications of Trigonometry',
        'Ch 10 – Circles', 'Ch 11 – Constructions', 'Ch 12 – Areas Related to Circles',
        'Ch 13 – Surface Areas and Volumes', 'Ch 14 – Statistics', 'Ch 15 – Probability'
      ])
    ]),
    S('English', '2026-12-26', [
      C('Reading', ['Reading Comprehension']),
      C('Grammar', [
        'Determiners', 'Modals', 'Subject-Verb Agreement', 'Clauses', 'Tenses', 'Reported Speech',
        'Grammar formats: Gap Filling', 'Grammar formats: Editing/Omission',
        'Grammar formats: Sentence Transformation', 'Grammar formats: Sentence Reordering'
      ]),
      C('Writing Skills', [
        'Application Writing', 'Formal Letter: Letters to the Editor', 'Formal Letter: Inquiry',
        'Formal Letter: Placing an Order', 'Formal Letter: Complaint',
        'Factual Description (Place/Person/Object)', 'Article Writing'
      ]),
      C('Literature', [
        'Two Gentlemen of Verona', "Mrs. Packletide's Tiger", 'The Letter', 'A Shady Plot',
        'Patol Babu, Film Star', 'Virtually True'
      ]),
      C('Drama', ['The Dear Departed', 'Julius Caesar']),
      C('Poems', [
        'The Frog and the Nightingale', 'Not Marble, Nor the Gilded Monuments', 'Ozymandias',
        'The Rime of the Ancient Mariner – Part I and Part II', 'Snake'
      ]),
      C('MCB', ['Unit 1', 'Unit 2', 'Unit 3', 'Unit 4', 'Unit 5', 'Unit 6'])
    ]),
    S('Science', '2026-12-28', [
      C('Chemistry', [
        'Chapter 1 – Chemical Reactions and Equations', 'Chapter 2 – Acids, Bases and Salts',
        'Chapter 3 – Metals and Non-Metals', 'Chapter 4 – Carbon and Its Compounds'
      ]),
      C('Biology', [
        'Chapter 5 – Life Processes', 'Chapter 6 – Control and Coordination',
        'Chapter 7 – How Do Organisms Reproduce?', 'Chapter 8 – Heredity', 'Chapter 13 – Our Environment'
      ]),
      C('Physics', [
        'Chapter 9 – Light', 'Chapter 10 – Human Eye and the Colourful World',
        'Chapter 11 – Electricity', 'Chapter 12 – Magnetic Effects of Electric Current'
      ])
    ]),
    S('Hindi', '2026-12-30', [
      C('अपठित बोधन', ['अपठित गद्यांश']),
      C('स्पर्श (गद्य खंड)', [
        'बड़े भाई साहब', 'डायरी का एक पन्ना', 'तताँरा-वामीरो कथा',
        'तीसरी कसम के शिल्पकार शैलेन्द्र', 'अब कहाँ दूसरे के दुख से दुखी होने वाले',
        'पतझर में टूटी पत्तियाँ', 'कारतूस'
      ]),
      C('स्पर्श (पद्य खंड)', [
        'साखी – कबीर', 'पद – मीरा', 'मनुष्यता', 'पर्वत प्रदेश में पावस', 'तोप',
        'कर चले हम फ़िदा', 'आत्मत्राण'
      ]),
      C('संचयन भाग 2 (पूरक पाठ्यपुस्तक)', ['हरिहर काका', 'सपनों के-से दिन', 'टोपी शुक्ला']),
      C('व्याकरण', ['पदबंध', 'रचना के आधार पर वाक्य रूपांतरण', 'समास', 'मुहावरे']),
      C('लेखन', [
        'अनुच्छेद लेखन', 'औपचारिक पत्र लेखन', 'सूचना लेखन', 'विज्ञापन लेखन',
        'लघुकथा लेखन / ई-मेल लेखन'
      ])
    ]),
    S('Sanskrit', '2026-12-30', [
      C('अपठितावबोधनम्', ['अपठितावबोधनम्']),
      C('अनुप्रयुक्तव्याकरणम्', [
        'सन्धिः: स्वर सन्धिः', 'सन्धिः: व्यञ्जन सन्धिः', 'सन्धिः: विसर्ग सन्धिः',
        'समासः: अव्ययीभाव समासः', 'समासः: द्वन्द्व समासः', 'समासः: तत्पुरुष समासः',
        'समासः: बहुव्रीहि समासः', 'समासः: कर्मधारय समासः',
        'प्रत्ययाः: तल्', 'प्रत्ययाः: त्व', 'प्रत्ययाः: ठक्', 'प्रत्ययाः: टाप्',
        'प्रत्ययाः: मतुप्', 'प्रत्ययाः: ङीप्', 'प्रत्ययाः: त्व्यत्', 'प्रत्ययाः: अनीयर्',
        'प्रत्ययाः: क्त', 'प्रत्ययाः: क्तवतु',
        'वाच्यपरिवर्तनम्: केवलं लट् लकारे', 'समयलेखनम्', 'अव्ययाः', 'अशुद्धि-संशोधनम्'
      ]),
      C('पठितावबोधनम्', [
        'पाठ 1 – शुचिपर्यावरणम्', 'पाठ 2 – बुद्धिर्बलवती सदा', 'पाठ 4 – शिशुलालनम्',
        'पाठ 5 – जननी तुल्यवत्सला', 'पाठ 6 – सुभाषितानि', 'पाठ 7 – सौहार्दं प्रकृतेः शोभा',
        'पाठ 8 – विचित्रः साक्षी', 'पाठ 9 – सूक्तयः', 'पाठ 12 – अन्योक्तयः'
      ]),
      C('रचनात्मक कार्यम्', [
        'औपचारिकम् अथवा अनौपचारिकम् पत्रम्', 'चित्रवर्णनम् अथवा अनुच्छेदलेखनम्',
        'संस्कृतभाषायाम् अनुवादः'
      ])
    ]),
    S('Social Science', '2027-01-04', [
      C('History', [
        'Chapter 1 – The Rise of Nationalism in Europe', 'Chapter 2 – Nationalism in India',
        'Chapter 3 – The Making of a Global World',
        'The Making of a Global World: Subtopics 1 to 1.3',
        'The Making of a Global World: Pre-Modern World to Conquest, Disease and Trade',
        'Chapter 5 – Print Culture and the Modern World'
      ]),
      C('Geography', [
        'Chapter 1 – Resources and Development', 'Chapter 2 – Forest and Wildlife Resources',
        'Chapter 3 – Water Resources', 'Chapter 4 – Agriculture',
        'Chapter 5 – Minerals and Energy Resources', 'Chapter 6 – Manufacturing Industries',
        'Chapter 7 – Lifelines of National Economy (Map Only)'
      ]),
      C('Political Science', [
        'Chapter 1 – Power Sharing', 'Chapter 2 – Federalism',
        'Chapter 3 – Gender, Religion and Caste', 'Chapter 4 – Political Parties',
        'Chapter 5 – Outcomes of Democracy'
      ]),
      C('Economics', [
        'Chapter 1 – Development', 'Chapter 2 – Sectors of the Indian Economy',
        'Chapter 3 – Money and Credit', 'Chapter 4 – Globalisation and the Indian Economy',
        'Globalisation: What is Globalisation?', 'Globalisation: Factors that enabled Globalisation'
      ])
    ]),
    S('Artificial Intelligence (AI)', '2027-01-05', [
      C('PART A: Employability Skills', employability),
      C('PART B: Subject Specific Skills', [
        'Unit 1 – Revisiting AI Project Cycle and Ethical Frameworks for AI',
        'Unit 2 – Advanced Concepts of Modelling in AI', 'Unit 3 – Evaluating Models',
        'Unit 5 – Computer Vision', 'Unit 6 – Natural Language Processing'
      ])
    ]),
    S('PAT', '2027-01-05', [
      C('PART A: Employability Skills (10 Marks)', employability),
      C('PART B: Subject Specific Skills (40 Marks)', [
        'Unit 1 – Roles and Responsibilities of Early Years Physical Activity Facilitator',
        'Unit 2 – Assessment and Evaluation of Students', 'Unit 3 – Free-Play',
        'Unit 4 – Monitoring and Inventory Management'
      ])
    ])
  ];
}
function loadLibrary(){
  try{
    const raw = localStorage.getItem(STORE_KEY);
    if(raw){
      const lib = JSON.parse(raw);
      if(lib && Array.isArray(lib.notes)){
        lib.notes = lib.notes.filter(n => n && Array.isArray(n.pages)).map(normalizeNote);
        lib.folders = Array.isArray(lib.folders) ? lib.folders : [];
    lib.folders.forEach(f => { if(!f.parent) f.parent = null; });
        lib.syllabuses = (Array.isArray(lib.syllabuses) ? lib.syllabuses : []).map(normalizeSyllabus).filter(Boolean);
        if(!lib.syllabuses.length && !lib.syllabusSeeded){
          lib.syllabuses = buildDefaultSyllabuses().map(normalizeSyllabus).filter(Boolean);
          lib.syllabusSeeded = true;
        }
        lib.activeId = lib.activeId || (lib.notes[0] && lib.notes[0].id) || null;
        return lib;
      }
    }
    /* Migrate a v1 single-notebook save, if there is one */
    const old = localStorage.getItem(OLD_STORE_KEY);
    if(old){
      const s = JSON.parse(old);
      if(s && Array.isArray(s.pages) && s.pages.length){
        const note = normalizeNote(Object.assign(s, {
          type:'handwritten', createdAt: Date.now(), updatedAt: Date.now()
        }));
        return { notes:[note], activeId: note.id, folders: [], syllabuses: buildDefaultSyllabuses().map(normalizeSyllabus).filter(Boolean), syllabusSeeded: true };
      }
    }
  }catch(e){}
  return { notes: [], activeId: null, folders: [], syllabuses: buildDefaultSyllabuses().map(normalizeSyllabus).filter(Boolean), syllabusSeeded: true };
}

let library = loadLibrary();
/* `state` is the note currently open in the editor (all editor code uses it) */
let state = library.notes.find(n => n.id === library.activeId) || library.notes[0] || null;
const curPage = () => state.pages[state.current];

let quotaWarned = false;
function persistLibrary(){
  if(state) state.updatedAt = Date.now();
  try{
    localStorage.setItem(STORE_KEY, JSON.stringify(library));
    return true;
  }catch(e){
    if(!quotaWarned){
      quotaWarned = true;
      toast('Browser storage is full — this note may be too large to save here. Export it as PNG to keep it safe.');
    }
    return false;
  }
}
function setSaveStatus(saving){
  const el = $('#saveStatus'); if(!el) return;
  el.classList.toggle('saving', saving);
  const t = $('#saveStatusText'); if(t) t.textContent = saving ? 'Saving…' : 'Saved';
}
let saveTimer = null;
function scheduleSave(){
  if(!state) return;
  setSaveStatus(true);
  clearTimeout(saveTimer);
  saveTimer = setTimeout(()=>{ persistLibrary(); setSaveStatus(false); }, 250);
}
function flushSave(){
  clearTimeout(saveTimer);
  if(persistLibrary()) setSaveStatus(false);
}
window.addEventListener('beforeunload', ()=>{ persistLibrary(); });

/* ---------------- Viewport (zoom / pan) ---------------- */
const view = { scale: 1, tx: 0, ty: 0 };
function applyViewport(){
  pageStack.style.transform = `translate(${view.tx}px,${view.ty}px) scale(${view.scale})`;
  $('#zoomLabel').textContent = Math.round(view.scale * 100) + '%';
}
function fitPage(){
  const r = stage.getBoundingClientRect();
  const pad = 30;
  view.scale = Math.max(0.05, Math.min((r.width - pad*2) / PAGE_W, (r.height - pad*2) / PAGE_H));
  view.tx = (r.width  - PAGE_W * view.scale) / 2;
  view.ty = (r.height - PAGE_H * view.scale) / 2;
  applyViewport();
}
function screenToPage(clientX, clientY){
  const r = stage.getBoundingClientRect();
  return { x: ((clientX - r.left) - view.tx) / view.scale,
           y: ((clientY - r.top)  - view.ty) / view.scale };
}
function zoomAt(clientX, clientY, factor){
  const old = view.scale;
  const next = Math.min(5, Math.max(0.08, old * factor));
  const applied = next / old;
  const p = screenToPage(clientX, clientY);          // page point under cursor (old view)
  const r = stage.getBoundingClientRect();
  view.tx = (clientX - r.left) - p.x * next;
  view.ty = (clientY - r.top)  - p.y * next;
  view.scale = next;
  applyViewport();
  return applied;
}

/* ---------------- Drawing: paper & ink ---------------- */
function paperRng(seed){
  let a = seed >>> 0;
  return () => {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
function hexA(hex, alpha){
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
  if(!m) return hex;
  const n = parseInt(m[1], 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
}
let customPapers = [];
try{ const cp = JSON.parse(localStorage.getItem('np_customPapers') || '[]'); if(Array.isArray(cp)) customPapers = cp; }catch(e){ customPapers = []; }
function saveCustomPapers(){ try{ localStorage.setItem('np_customPapers', JSON.stringify(customPapers)); }catch(e){} }

function drawPaper(ctx, paper){
  ctx.save();
  ctx.clearRect(0, 0, PAGE_W, PAGE_H);
  const cust = (typeof paper === 'string' && paper.startsWith('custom:'))
    ? customPapers.find(c => c.id === paper.slice(7)) : null;
  const fill = style => { ctx.fillStyle = style; ctx.fillRect(0, 0, PAGE_W, PAGE_H); };
  const vGrad = stops => {
    const g = ctx.createLinearGradient(0, 0, 0, PAGE_H);
    for(const [o, c] of stops) g.addColorStop(o, c);
    return g;
  };
  const hLines = (color, step, y0 = 0) => {
    ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.beginPath();
    for(let y = y0 + step; y < PAGE_H; y += step){ ctx.moveTo(0, y); ctx.lineTo(PAGE_W, y); }
    ctx.stroke();
  };
  const vLines = (color, step) => {
    ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.beginPath();
    for(let x = step; x < PAGE_W; x += step){ ctx.moveTo(x, 0); ctx.lineTo(x, PAGE_H); }
    ctx.stroke();
  };
  const drawDots = (color, step = 44, r = 3) => {
    ctx.fillStyle = color; ctx.beginPath();
    for(let y = step / 2; y < PAGE_H; y += step)
      for(let x = step / 2; x < PAGE_W; x += step){ ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, 6.2832); }
    ctx.fill();
  };
  const speckles = (seed, count, colors, sMin, sMax) => {
    const rnd = paperRng(seed);
    for(let i = 0; i < count; i++){
      ctx.fillStyle = colors[Math.floor(rnd() * colors.length)];
      const sz = sMin + rnd() * (sMax - sMin);
      ctx.fillRect(rnd() * PAGE_W, rnd() * PAGE_H, sz, sz);
    }
  };
  const blob = (x, y, r, color) => {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, color); g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(x, y, r, 0, 6.2832); ctx.fill();
  };
  const vig = color => {
    const g = ctx.createRadialGradient(PAGE_W / 2, PAGE_H / 2, Math.min(PAGE_W, PAGE_H) * 0.35, PAGE_W / 2, PAGE_H / 2, PAGE_H * 0.75);
    g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, color);
    ctx.fillStyle = g; ctx.fillRect(0, 0, PAGE_W, PAGE_H);
  };

  if(cust){
    fill(cust.bg);
    const lc = hexA(cust.line, 0.45);
    if(cust.style === 'lines') hLines(lc, 64);
    else if(cust.style === 'grid'){ hLines(lc, 44); vLines(lc, 44); }
    else if(cust.style === 'dots') drawDots(hexA(cust.line, 0.55));
    ctx.restore(); return;
  }

  switch(paper){
    case 'dark': fill('#26282f'); break;
    case 'onyx': fill('#050506'); blob(PAGE_W / 2, PAGE_H / 2, 900, 'rgba(255,255,255,0.045)'); break;
    case 'lined':
      fill('#fffdf4'); hLines('rgba(90,110,160,0.30)', 64);
      ctx.strokeStyle = 'rgba(224,102,102,0.45)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(98, 0); ctx.lineTo(98, PAGE_H); ctx.stroke();
      break;
    case 'grid': {
      fill('#fffdf4'); hLines('rgba(90,110,160,0.28)', 44); vLines('rgba(90,110,160,0.28)', 44);
      ctx.strokeStyle = 'rgba(90,110,160,0.5)'; ctx.lineWidth = 3; ctx.beginPath();
      for(let y = 220; y < PAGE_H; y += 220){ ctx.moveTo(0, y); ctx.lineTo(PAGE_W, y); }
      for(let x = 220; x < PAGE_W; x += 220){ ctx.moveTo(x, 0); ctx.lineTo(x, PAGE_H); }
      ctx.stroke();
      break; }
    case 'dots': fill('#fffdf4'); drawDots('rgba(100,115,145,0.40)'); break;
    case 'parchment': {
      fill('#f3e5c3');
      const rnd = paperRng(7);
      for(let i = 0; i < 7; i++){
        ctx.fillStyle = `rgba(168,116,44,${0.05 + rnd() * 0.08})`;
        ctx.beginPath();
        ctx.ellipse(rnd() * PAGE_W, rnd() * PAGE_H, 60 + rnd() * 170, 45 + rnd() * 130, rnd() * 3, 0, 6.2832);
        ctx.fill();
      }
      speckles(7, 900, ['rgba(120,85,30,0.18)'], 1, 2.6);
      speckles(19, 400, ['rgba(90,60,20,0.22)'], 1, 2);
      vig('rgba(120,80,20,0.16)');
      break; }
    case 'kraft': {
      fill('#b0824f');
      speckles(11, 1700, ['rgba(90,55,20,0.25)','rgba(230,190,130,0.25)'], 1, 3);
      const rnd = paperRng(13);
      ctx.strokeStyle = 'rgba(255,230,190,0.13)'; ctx.lineWidth = 1.4; ctx.beginPath();
      for(let i = 0; i < 150; i++){
        const x = rnd() * PAGE_W, y = rnd() * PAGE_H, l = 14 + rnd() * 30, a = rnd() * 0.6 - 0.3;
        ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
      }
      ctx.stroke();
      vig('rgba(70,40,10,0.18)');
      break; }
    case 'blueprint': {
      fill(vGrad([[0, '#164b8a'], [1, '#0c2f5c']]));
      hLines('rgba(255,255,255,0.13)', 44); vLines('rgba(255,255,255,0.13)', 44);
      ctx.strokeStyle = 'rgba(255,255,255,0.30)'; ctx.lineWidth = 3; ctx.beginPath();
      for(let y = 220; y < PAGE_H; y += 220){ ctx.moveTo(0, y); ctx.lineTo(PAGE_W, y); }
      for(let x = 220; x < PAGE_W; x += 220){ ctx.moveTo(x, 0); ctx.lineTo(x, PAGE_H); }
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,0.4)'; ctx.lineWidth = 3;
      ctx.strokeRect(26, 26, PAGE_W - 52, PAGE_H - 52);
      ctx.strokeRect(PAGE_W - 380, PAGE_H - 130, 320, 80);
      ctx.beginPath();
      ctx.moveTo(PAGE_W - 362, PAGE_H - 96); ctx.lineTo(PAGE_W - 90, PAGE_H - 96);
      ctx.moveTo(PAGE_W - 362, PAGE_H - 70); ctx.lineTo(PAGE_W - 150, PAGE_H - 70);
      ctx.stroke();
      break; }
    case 'diary': {
      fill('#f8f1de');
      const today = new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
      ctx.fillStyle = 'rgba(120,100,60,0.8)';
      ctx.font = '600 31px Inter, sans-serif';
      ctx.textBaseline = 'alphabetic';
      ctx.fillText(today, 80, 84);
      ctx.strokeStyle = 'rgba(160,135,90,0.5)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(80, 104); ctx.lineTo(PAGE_W - 80, 104); ctx.stroke();
      hLines('rgba(150,130,90,0.30)', 64, 104);
      vig('rgba(140,115,70,0.10)');
      break; }
    case 'blackboard': {
      fill('#1e3a2d');
      const rnd = paperRng(23);
      for(let i = 0; i < 12; i++){
        ctx.fillStyle = 'rgba(255,255,255,0.045)';
        ctx.beginPath();
        ctx.ellipse(rnd() * PAGE_W, rnd() * PAGE_H, 80 + rnd() * 180, 40 + rnd() * 90, rnd() * 3, 0, 6.2832);
        ctx.fill();
      }
      speckles(29, 2600, ['rgba(255,255,255,0.05)'], 1, 2);
      vig('rgba(0,0,0,0.22)');
      break; }
    case 'whiteboard': {
      fill('#fdfdfe');
      const g = ctx.createLinearGradient(0, 0, PAGE_W, PAGE_H);
      g.addColorStop(0, 'rgba(190,210,240,0.12)');
      g.addColorStop(0.35, 'rgba(190,210,240,0)');
      g.addColorStop(1, 'rgba(190,210,240,0.08)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, PAGE_W, PAGE_H);
      break; }
    case 'watercolor': {
      fill('#fdf9fb');
      blob(310, 420, 500, 'rgba(251,207,232,0.55)');
      blob(960, 720, 540, 'rgba(221,214,254,0.55)');
      blob(360, 1280, 580, 'rgba(191,219,254,0.5)');
      blob(990, 1420, 520, 'rgba(254,215,170,0.5)');
      speckles(37, 320, ['rgba(255,255,255,0.35)'], 1, 2.4);
      break; }
    case 'washi': {
      fill('#f7f3ea');
      const rnd = paperRng(31);
      ctx.strokeStyle = 'rgba(160,150,120,0.20)'; ctx.lineWidth = 1.2; ctx.beginPath();
      for(let i = 0; i < 520; i++){
        const x = rnd() * PAGE_W, y = rnd() * PAGE_H, l = 6 + rnd() * 18, a = rnd() * Math.PI;
        ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
      }
      ctx.stroke();
      speckles(43, 700, ['rgba(150,140,110,0.15)'], 1, 2);
      vig('rgba(120,110,80,0.10)');
      break; }
    case 'cork': {
      fill('#a57948');
      const rnd = paperRng(41);
      const cols = ['rgba(120,80,40,0.20)', 'rgba(215,175,115,0.20)', 'rgba(90,60,25,0.18)'];
      for(let i = 0; i < 750; i++){
        ctx.fillStyle = cols[Math.floor(rnd() * 3)];
        ctx.beginPath();
        ctx.ellipse(rnd() * PAGE_W, rnd() * PAGE_H, 6 + rnd() * 22, 4 + rnd() * 14, rnd() * 3, 0, 6.2832);
        ctx.fill();
      }
      speckles(47, 1200, ['rgba(70,45,15,0.20)', 'rgba(235,200,150,0.18)'], 1, 2.4);
      vig('rgba(60,35,10,0.15)');
      break; }
    case 'starry': {
      fill(vGrad([[0, '#0b1533'], [0.55, '#060b24'], [1, '#05070f']]));
      const rnd = paperRng(53);
      for(let i = 0; i < 340; i++){
        const x = rnd() * PAGE_W, y = rnd() * PAGE_H, r = 0.8 + rnd() * 1.9;
        ctx.fillStyle = `rgba(${rnd() > 0.3 ? '255,255,255' : '190,215,255'},${0.3 + rnd() * 0.65})`;
        ctx.beginPath(); ctx.arc(x, y, r, 0, 6.2832); ctx.fill();
      }
      blob(1020, 300, 270, 'rgba(190,215,255,0.16)');
      ctx.fillStyle = 'rgba(232,238,252,0.92)';
      ctx.beginPath(); ctx.arc(1020, 300, 52, 0, 6.2832); ctx.fill();
      break; }
    case 'sunset': {
      fill(vGrad([[0, '#3b2a63'], [0.45, '#c94b6d'], [0.75, '#ff9a5a'], [1, '#ffd29d']]));
      blob(620, 1180, 520, 'rgba(255,180,90,0.35)');
      break; }
    case 'oceanpaper': {
      fill(vGrad([[0, '#d9f1fb'], [0.55, '#a5e3dd'], [1, '#6fc7d9']]));
      ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 3;
      for(let w = 0; w < 5; w++){
        const baseY = 320 + w * 330;
        ctx.beginPath();
        for(let x = 0; x <= PAGE_W; x += 16){
          const y = baseY + Math.sin(x / 140 + w) * 14;
          if(x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
      speckles(59, 260, ['rgba(255,255,255,0.20)'], 1, 2.2);
      break; }
    case 'forest': {
      fill(vGrad([[0, '#eef5e6'], [0.6, '#cfe3bd'], [1, '#a9c98d']]));
      blob(300, 300, 520, 'rgba(255,255,220,0.35)');
      const rnd = paperRng(67);
      for(let i = 0; i < 260; i++){
        const x = rnd() * PAGE_W, y = rnd() * PAGE_H, a = rnd() * Math.PI;
        ctx.save(); ctx.translate(x, y); ctx.rotate(a);
        ctx.fillStyle = `rgba(70,110,50,${0.12 + rnd() * 0.14})`;
        ctx.beginPath(); ctx.ellipse(0, 0, 4 + rnd() * 7, 2 + rnd() * 3.5, 0, 0, 6.2832); ctx.fill();
        ctx.restore();
      }
      break; }
    case 'typewriter': {
      fill('#f4efe2');
      speckles(71, 1500, ['rgba(110,95,70,0.14)'], 1, 2);
      ctx.strokeStyle = 'rgba(150,130,90,0.28)'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(PAGE_W / 2, PAGE_H / 2, 150, 0, 6.2832); ctx.stroke();
      ctx.beginPath(); ctx.arc(PAGE_W / 2, PAGE_H / 2, 116, 0, 6.2832); ctx.stroke();
      ctx.fillStyle = 'rgba(150,130,90,0.25)';
      ctx.beginPath();
      for(let i = 0; i < 10; i++){
        const rad = i % 2 ? 34 : 78;
        const ang = -Math.PI / 2 + i * Math.PI / 5;
        const x = PAGE_W / 2 + Math.cos(ang) * rad, y = PAGE_H / 2 + Math.sin(ang) * rad;
        if(i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
      }
      ctx.closePath(); ctx.fill();
      vig('rgba(120,100,60,0.12)');
      break; }
    case 'comic': {
      fill('#ffffff');
      ctx.fillStyle = 'rgba(0,0,0,0.07)';
      ctx.beginPath();
      let row = 0;
      for(let y = 17; y < PAGE_H; y += 34, row++)
        for(let x = 17 + (row % 2) * 17; x < PAGE_W; x += 34){ ctx.moveTo(x + 4.5, y); ctx.arc(x, y, 4.5, 0, 6.2832); }
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.55)'; ctx.lineWidth = 4;
      ctx.strokeRect(18, 18, PAGE_W - 36, PAGE_H - 36);
      break; }
    default:
      fill('#fffdf4');
  }
  ctx.restore();
}

function widthAt(stroke, pressure, tilt){
  const rawP = (pressure && pressure > 0) ? Math.min(1, pressure) : 0.5;
  /* Per-stroke pressure curve (Stylus settings slider, captured when the
     stroke starts): gain > 1 reaches thick widths sooner (expressive),
     gain < 1 keeps the line even and thin. */
  const gain = (stroke && stroke.pressureGain > 0) ? Math.min(2.5, Math.max(0.4, stroke.pressureGain)) : 1;
  const p = Math.pow(rawP, 1 / gain);
  const tiltDeg = Math.hypot(tilt?.x || 0, tilt?.y || 0);
  const tiltF = 1 + (Math.min(tiltDeg, 60) / 60) * 0.18; // tilting a brush widens it a little
  switch(stroke.tool){
    case 'pencil': return Math.max(1.1, stroke.size * 0.62 * (0.62 + p * 0.75));
    case 'marker': return stroke.size * 3.3 * (0.90 + p * 0.20);
    case 'ballpoint': return Math.max(0.9, stroke.size * 0.34 * (0.78 + p * 0.42)); // fine, near-constant biro line
    case 'fountain': return Math.max(0.8, stroke.size * (0.26 + p * 1.5) * tiltF); // flex nib; direction factor applied in strokeSamples
    case 'brush': return Math.max(1.0, stroke.size * (0.34 + p * 1.85) * (1 + (Math.min(tiltDeg, 60) / 60) * 0.55)); // speed factor applied in strokeSamples
    case 'calligraphy': return Math.max(0.9, stroke.size * (0.85 + p * 0.3)); // broad-edge factor applied in strokeSamples
    case 'neon': return Math.max(1.2, stroke.size * (0.62 + p * 1.05) * tiltF); // glow drawn in drawStroke
    case 'eraser': return stroke.size * 3.4;
    /* Keep a useful minimum width for a light touch and avoid the very
       heavy maximum that made fast strokes look blobby. */
    default:       return Math.max(1.1, stroke.size * (0.52 + p * 1.05) * tiltF); // pen
  }
}
function pointWidth(s, p){
  return widthAt(s, p?.p || 0, { x: p?.tiltX || 0, y: p?.tiltY || 0 });
}

function strokeStyle(ctx, s){
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  if(s.tool === 'eraser'){
    ctx.globalCompositeOperation = 'destination-out';
    ctx.strokeStyle = 'rgba(0,0,0,1)'; ctx.fillStyle = 'rgba(0,0,0,1)'; ctx.globalAlpha = 1;
  } else {
    ctx.globalCompositeOperation = s.tool === 'marker' ? 'multiply' : 'source-over';
    ctx.strokeStyle = s.color; ctx.fillStyle = s.color;
    ctx.globalAlpha = s.tool === 'marker' ? 0.30 : s.tool === 'pencil' ? 0.72 : 1;
  }
}

function drawSegment(ctx, s, a, b){
  strokeStyle(ctx, s);
  ctx.lineWidth = (pointWidth(s, a) + pointWidth(s, b)) / 2;
  ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
}

/* Pens whose width also depends on how the stroke MOVES (not just
   pressure): a fountain nib flexes on downstrokes, a brush thins out
   when flicked fast, and a broad-edge calligraphy nib is thick across
   its edge and hairline along it. The same factor is used for the live
   segment and for the final replayed stroke, so they match. */
const PEN_TOOLS = ['pen', 'ballpoint', 'fountain', 'pencil', 'brush', 'calligraphy', 'marker', 'neon'];
const TAPE_COLORS = ['#f5b942', '#ff8fab', '#7ac74f', '#5b8cff', '#c084fc', '#2fb9c9', '#f2765c'];
const SHAPE_TOOLS = ['line', 'rect', 'ellipse', 'arrow'];
const DIRECTIONAL_PENS = ['fountain', 'brush', 'calligraphy'];

function directionalWidthFactor(tool, dx, dy, speed){
  const len = Math.hypot(dx, dy);
  if(!len) return 1;
  const ux = dx / len, uy = dy / len;
  if(tool === 'brush')
    return Math.min(1.3, Math.max(0.45, 1.22 - (speed || 0) * 0.02));
  if(tool === 'fountain')
    return Math.min(1.55, Math.max(0.32, 0.55 + 0.8 * Math.max(0, uy) + 0.18 * Math.max(0, ux) - 0.25 * Math.max(0, -uy)));
  if(tool === 'calligraphy'){
    const ang = Math.atan2(dy, dx);
    return 0.10 + 0.98 * Math.abs(Math.sin(ang + 0.61)); // nib edge held at ~-35°
  }
  return 1;
}

/* Light 1-2-1 smoothing of the raw pressure stream. Hardware pressure
   jitters sample-to-sample; feeding it straight into the width makes
   the line edge crawl. This keeps real pressure changes but removes
   the buzz — a big part of the "smoother ink" feel. Stored points are
   untouched; only the widths derived from them are smoothed. */
function smoothPressures(pts){
  if(!pts || pts.length < 3) return pts;
  const out = pts.map(p => ({ ...p }));
  for(let i = 1; i < pts.length - 1; i++){
    const a = pts[i - 1].p || 0, b = pts[i].p || 0, c = pts[i + 1].p || 0;
    out[i].p = (a + 2 * b + c) / 4;
  }
  return out;
}

function dedupeStrokePoints(pts){
  const out = [];
  for(const p of pts || []){
    const last = out[out.length - 1];
    if(!last || Math.hypot(p.x - last.x, p.y - last.y) > 0.35) out.push(p);
  }
  return out.length ? out : (pts && pts.length ? [pts[0]] : []);
}

function smoothstep01(v){
  const t = Math.min(1, Math.max(0, v));
  return t * t * (3 - 2 * t);
}

function smoothSampleWidths(samples, passes){
  if(samples.length < 5) return;
  const kernel = [1, 2, 3, 2, 1];
  for(let pass = 0; pass < (passes || 2); pass++){
    const next = samples.map((p, i) => {
      let acc = 0, weight = 0;
      for(let k = -2; k <= 2; k++){
        const j = i + k;
        if(j < 0 || j >= samples.length) continue;
        const kw = kernel[k + 2];
        acc += samples[j].w * kw;
        weight += kw;
      }
      return weight ? acc / weight : p.w;
    });
    samples.forEach((p, i) => { p.w = next[i]; });
  }
}

function applyStrokeTaper(s, samples){
  if(samples.length < 2 || s.tool === 'marker' || s.tool === 'eraser') return;
  const cum = [0];
  let total = 0;
  for(let i = 1; i < samples.length; i++){
    total += Math.hypot(samples[i].x - samples[i-1].x, samples[i].y - samples[i-1].y);
    cum.push(total);
  }
  if(total <= 0.5) return;
  const tMul = s.tool === 'brush' ? 1.7 : s.tool === 'fountain' ? 1.25 : s.tool === 'calligraphy' ? 1.1 : 1;
  const taper = (total < 46 ? Math.max(3, total * 0.34) : Math.min(18, 6 + total * 0.08)) * tMul;
  samples.forEach((p, i) => {
    const f = 0.22 + 0.78 * Math.min(
      smoothstep01(cum[i] / taper),
      smoothstep01((total - cum[i]) / taper)
    );
    p.w *= f;
  });
}

/* Auto shape detection: a freehand stroke that clearly intends a
   straight line, ellipse, rectangle or triangle is cleaned up into
   that exact shape when the pen lifts. Lenient on purpose — scribbles
   and letters simply don't match and stay as drawn. Heuristics:
   straightness = max deviation from the chord; closed shapes are
   checked for sharp direction-change corners (0 = ellipse-like,
   3 = triangle, 4 at the bbox corners = rectangle). */
function detectShape(rawPts){
  const P = dedupeStrokePoints(rawPts);
  if(P.length < 8) return null;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for(const p of P){
    if(p.x < minX) minX = p.x; if(p.x > maxX) maxX = p.x;
    if(p.y < minY) minY = p.y; if(p.y > maxY) maxY = p.y;
  }
  const diag = Math.hypot(maxX - minX, maxY - minY);
  if(diag < 70) return null;
  const a = P[0], b = P[P.length - 1];
  const L = Math.hypot(b.x - a.x, b.y - a.y);
  if(L > 60){
    let maxDev = 0;
    for(const p of P){
      const dev = Math.abs((p.x - a.x) * (b.y - a.y) - (p.y - a.y) * (b.x - a.x)) / L;
      if(dev > maxDev) maxDev = dev;
    }
    if(maxDev < Math.max(6, L * 0.045))
      return { tool: 'line', points: [{ ...a }, { ...b }] };
  }
  if(Math.hypot(a.x - b.x, a.y - b.y) > Math.max(28, diag * 0.17)) return null;
  const simp = [];
  let lastS = null;
  for(const p of P){
    if(!lastS || Math.hypot(p.x - lastS.x, p.y - lastS.y) > diag * 0.04){ simp.push(p); lastS = p; }
  }
  const n = simp.length;
  if(n < 8) return null;
  const step = n >= 12 ? 2 : 1;
  const corners = [];
  for(let i = 0; i < n; i++){
    const prev = simp[(i - step + n) % n], cur = simp[i], next = simp[(i + step) % n];
    const v1x = cur.x - prev.x, v1y = cur.y - prev.y;
    const v2x = next.x - cur.x, v2y = next.y - cur.y;
    const l1 = Math.hypot(v1x, v1y), l2 = Math.hypot(v2x, v2y);
    if(l1 < 1 || l2 < 1) continue;
    const dot = (v1x * v2x + v1y * v2y) / (l1 * l2);
    if(dot < 0.45){
      const lc = corners[corners.length - 1];
      if(!lc || Math.hypot(cur.x - lc.x, cur.y - lc.y) > diag * 0.12) corners.push({ x: cur.x, y: cur.y });
    }
  }
  if(corners.length > 1){
    const f = corners[0], l = corners[corners.length - 1];
    if(Math.hypot(f.x - l.x, f.y - l.y) < diag * 0.12) corners.pop();
  }
  if(corners.length === 0){
    const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
    const rx = Math.max(1, (maxX - minX) / 2), ry = Math.max(1, (maxY - minY) / 2);
    let mean = 0;
    const rs = simp.map(p => { const r = Math.hypot((p.x - cx) / rx, (p.y - cy) / ry); mean += r; return r; });
    mean /= rs.length;
    let varSum = 0;
    for(const r of rs) varSum += (r - mean) * (r - mean);
    const std = Math.sqrt(varSum / rs.length);
    if(mean > 0.4 && std / mean < 0.24)
      return { tool: 'ellipse', points: [{ x: minX, y: minY, p: 0, tiltX: 0, tiltY: 0 }, { x: maxX, y: maxY, p: 0, tiltX: 0, tiltY: 0 }] };
    return null;
  }
  if(corners.length === 3)
    return { tool: 'triangle', points: corners.map(c => ({ x: c.x, y: c.y, p: 0, tiltX: 0, tiltY: 0 })) };
  if(corners.length === 4){
    const bc = [{ x: minX, y: minY }, { x: maxX, y: minY }, { x: maxX, y: maxY }, { x: minX, y: maxY }];
    const used = new Set();
    let ok = true;
    for(const c of corners){
      let best = -1, bd = Infinity;
      bc.forEach((bb, bi) => { const d = Math.hypot(c.x - bb.x, c.y - bb.y); if(d < bd){ bd = d; best = bi; } });
      if(bd > diag * 0.22 || used.has(best)){ ok = false; break; }
      used.add(best);
    }
    if(ok)
      return { tool: 'rect', points: [{ x: minX, y: minY, p: 0, tiltX: 0, tiltY: 0 }, { x: maxX, y: maxY, p: 0, tiltX: 0, tiltY: 0 }] };
  }
  return null;
}

/* Build the centreline actually painted for a stroke.
   Stored points stay raw; final ink uses the same midpoint quadratic
   curve that is drawn live, resampled evenly and given a smooth,
   gently tapered width profile. Sharp corners are kept as joints. */
function strokeSamples(s){
  const pts = dedupeStrokePoints(s.points);
  if(!pts.length) return [];
  if(pts.length === 1) return [{ x: pts[0].x, y: pts[0].y, w: pointWidth(s, pts[0]) }];

  const widths = smoothPressures(pts).map(p => pointWidth(s, p));
  if(DIRECTIONAL_PENS.includes(s.tool)){
    for(let i = 0; i < pts.length; i++){
      const a = pts[Math.max(0, i - 1)], b = pts[i], c = pts[Math.min(pts.length - 1, i + 1)];
      const spd = (Math.hypot(b.x - a.x, b.y - a.y) + Math.hypot(c.x - b.x, c.y - b.y)) / 2;
      widths[i] *= directionalWidthFactor(s.tool, c.x - a.x, c.y - a.y, spd);
    }
  }
  if(s.smooth === false || pts.length === 2){
    return pts.map((p, i) => ({ x: p.x, y: p.y, w: widths[i] }));
  }

  const avgW = widths.reduce((a, b) => a + b, 0) / widths.length;
  const step = Math.min(2.8, Math.max(1.2, avgW * 0.30)); // finer resampling = smoother ribbon edge
  const joints = new Array(pts.length).fill(null);
  for(let i = 1; i < pts.length - 1; i++){
    const a = pts[i - 1], b = pts[i], c = pts[i + 1];
    const ax = b.x - a.x, ay = b.y - a.y;
    const bx = c.x - b.x, by = c.y - b.y;
    const l1 = Math.hypot(ax, ay), l2 = Math.hypot(bx, by);
    const sharp = l1 > 4 && l2 > 4 && ((ax * bx + ay * by) / (l1 * l2) < 0.38);
    joints[i] = sharp
      ? { x: b.x, y: b.y, w: widths[i] }
      : { x: (b.x + c.x) / 2, y: (b.y + c.y) / 2, w: (widths[i] + widths[i + 1]) / 2 };
  }

  const samples = [{ x: pts[0].x, y: pts[0].y, w: widths[0] }];
  const pushBezier = (S, C, E) => {
    const est = Math.hypot(C.x - S.x, C.y - S.y) + Math.hypot(E.x - C.x, E.y - C.y);
    const steps = Math.max(1, Math.ceil(est / step));
    for(let j = 1; j <= steps; j++){
      const t = j / steps, u = 1 - t;
      samples.push({
        x: u * u * S.x + 2 * u * t * C.x + t * t * E.x,
        y: u * u * S.y + 2 * u * t * C.y + t * t * E.y,
        w: u * u * S.w + 2 * u * t * C.w + t * t * E.w
      });
    }
  };

  pushBezier(
    { x: pts[0].x, y: pts[0].y, w: widths[0] },
    { x: pts[1].x, y: pts[1].y, w: widths[1] },
    joints[1]
  );
  for(let i = 1; i < pts.length - 2; i++){
    pushBezier(
      joints[i],
      { x: pts[i + 1].x, y: pts[i + 1].y, w: widths[i + 1] },
      joints[i + 1]
    );
  }

  const tailStart = joints[pts.length - 2];
  const tailEnd = pts[pts.length - 1];
  const tailSteps = Math.max(1, Math.ceil(Math.hypot(tailEnd.x - tailStart.x, tailEnd.y - tailStart.y) / step));
  for(let j = 1; j <= tailSteps; j++){
    const t = j / tailSteps;
    samples.push({
      x: tailStart.x + (tailEnd.x - tailStart.x) * t,
      y: tailStart.y + (tailEnd.y - tailStart.y) * t,
      w: tailStart.w + (widths[widths.length - 1] - tailStart.w) * t
    });
  }

  smoothSampleWidths(samples, DIRECTIONAL_PENS.includes(s.tool) ? 3 : 2);
  applyStrokeTaper(s, samples);
  return samples;
}

function traceRibbonPath(ctx, samples){
  if(!samples.length) return;
  ctx.beginPath();
  if(samples.length === 1){
    const r = Math.max(0.4, samples[0].w / 2);
    ctx.moveTo(samples[0].x + r, samples[0].y);
    ctx.arc(samples[0].x, samples[0].y, r, 0, 6.2832);
    ctx.fill();
    return;
  }

  const left = [], right = [];
  for(let i = 0; i < samples.length; i++){
    const prev = samples[Math.max(0, i - 1)];
    const next = samples[Math.min(samples.length - 1, i + 1)];
    const dx = next.x - prev.x, dy = next.y - prev.y;
    const len = Math.hypot(dx, dy);
    const nx = len ? -dy / len : 0;
    const ny = len ? dx / len : 1;
    const hw = Math.max(0.35, samples[i].w / 2);
    left.push({ x: samples[i].x + nx * hw, y: samples[i].y + ny * hw });
    right.push({ x: samples[i].x - nx * hw, y: samples[i].y - ny * hw });
  }

  ctx.moveTo(left[0].x, left[0].y);
  for(let i = 1; i < left.length; i++) ctx.lineTo(left[i].x, left[i].y);
  for(let i = right.length - 1; i >= 0; i--) ctx.lineTo(right[i].x, right[i].y);
  ctx.closePath();

  const first = samples[0], last = samples[samples.length - 1];
  const r0 = Math.max(0.35, first.w / 2), r1 = Math.max(0.35, last.w / 2);
  ctx.moveTo(first.x + r0, first.y); ctx.arc(first.x, first.y, r0, 0, 6.2832);
  ctx.moveTo(last.x + r1, last.y); ctx.arc(last.x, last.y, r1, 0, 6.2832);
  ctx.fill();
}

function drawShape(ctx, s){
  const a = s.points[0], b = s.points[1];
  if(!a || !b) return;
  ctx.lineWidth = Math.max(1.2, s.size * 1.05);
  ctx.beginPath();
  if(s.tool === 'triangle' && s.points.length >= 3){
    const [tp, tq, tr] = s.points;
    ctx.moveTo(tp.x, tp.y);
    ctx.lineTo(tq.x, tq.y);
    ctx.lineTo(tr.x, tr.y);
    ctx.closePath();
  } else if(s.tool === 'rect'){
    ctx.rect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y));
  } else if(s.tool === 'ellipse'){
    ctx.ellipse((a.x + b.x) / 2, (a.y + b.y) / 2, Math.abs(b.x - a.x) / 2, Math.abs(b.y - a.y) / 2, 0, 0, 6.2832);
  } else {
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    if(s.tool === 'arrow'){
      const dist = Math.hypot(b.x - a.x, b.y - a.y);
      const ang = Math.atan2(b.y - a.y, b.x - a.x);
      const hl = Math.min(28, Math.max(9, dist * 0.32));
      ctx.moveTo(b.x, b.y);
      ctx.lineTo(b.x - hl * Math.cos(ang - 0.42), b.y - hl * Math.sin(ang - 0.42));
      ctx.moveTo(b.x, b.y);
      ctx.lineTo(b.x - hl * Math.cos(ang + 0.42), b.y - hl * Math.sin(ang + 0.42));
    }
  }
  if(s.fill && (s.tool === 'rect' || s.tool === 'ellipse' || s.tool === 'triangle')){
    ctx.save();
    ctx.globalAlpha = 0.72;
    ctx.fillStyle = s.fill;
    ctx.fill();
    ctx.restore();
  }
  ctx.stroke();
}

/* Washi tape: a serrated strip along the drag direction with a
   per-tape pattern (stripes / dots / checker / plain line). */
function drawTape(ctx, s){
  const a = s.points[0], b = s.points[1];
  if(!a || !b) return;
  const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
  const len = Math.hypot(b.x - a.x, b.y - a.y) + 16;
  const h = s.w || 40;
  const ang = Math.atan2(b.y - a.y, b.x - a.x);
  let hash = 0;
  for(const ch of (s.id || '')) hash = (hash * 31 + ch.charCodeAt(0)) % 997;
  const pat = hash % 4;
  const x0 = -len / 2, x1 = len / 2, y0 = -h / 2, y1 = h / 2, tooth = 8;
  const steps = Math.max(2, Math.round(h / tooth));
  ctx.save();
  ctx.translate(mx, my);
  ctx.rotate(ang);
  ctx.beginPath();
  ctx.moveTo(x0 + tooth, y0);
  ctx.lineTo(x1 - tooth, y0);
  for(let i = 0; i <= steps; i++) ctx.lineTo(i % 2 ? x1 - tooth : x1, y0 + h * i / steps);
  ctx.lineTo(x1 - tooth, y1);
  ctx.lineTo(x0 + tooth, y1);
  for(let i = steps; i >= 0; i--) ctx.lineTo(i % 2 ? x0 : x0 + tooth, y0 + h * i / steps);
  ctx.closePath();
  ctx.shadowColor = 'rgba(0,0,0,.28)';
  ctx.shadowBlur = 6;
  ctx.shadowOffsetY = 3;
  ctx.globalAlpha = 0.62;
  ctx.fillStyle = s.color;
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;
  ctx.clip();
  ctx.globalAlpha = 1;
  ctx.fillStyle = 'rgba(255,255,255,.30)';
  if(pat === 0){
    for(let x = x0 - 30; x < x1 + 30; x += 17){
      ctx.save(); ctx.translate(x, 0); ctx.rotate(0.5); ctx.fillRect(-3, -h, 6, h * 2); ctx.restore();
    }
  } else if(pat === 1){
    for(let x = x0 + 11; x < x1; x += 20)
      for(let y = y0 + 11; y < y1; y += 20){ ctx.beginPath(); ctx.arc(x, y, 3.2, 0, 6.2832); ctx.fill(); }
  } else if(pat === 2){
    for(let gx = x0, ix = 0; gx < x1; gx += 18, ix++)
      for(let gy = y0, iy = 0; gy < y1; gy += 18, iy++)
        if((ix + iy) % 2 === 0) ctx.fillRect(gx, gy, 18, 18);
  } else {
    ctx.fillRect(x0, -1.5, len, 3);
  }
  ctx.restore();
}

function drawStamp(ctx, s){
  const a = s.points[0], b = s.points[1];
  if(!a || !b) return;
  const cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2;
  const r = Math.max(14, Math.hypot(b.x - a.x, b.y - a.y) / 2);
  ctx.save();
  ctx.translate(cx, cy);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if(s.kind === 'star'){
    ctx.beginPath();
    for(let i = 0; i < 10; i++){
      const rad = i % 2 ? r * 0.48 : r;
      const ang = -Math.PI / 2 + i * Math.PI / 5;
      const x = Math.cos(ang) * rad, y = Math.sin(ang) * rad;
      if(i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
    }
    ctx.closePath();
    ctx.fillStyle = s.color;
    ctx.fill();
    ctx.lineWidth = Math.max(2, s.size * 0.35);
    ctx.strokeStyle = 'rgba(0,0,0,.25)';
    ctx.stroke();
  } else if(s.kind === 'check'){
    ctx.beginPath();
    ctx.moveTo(-r * 0.75, r * 0.08);
    ctx.lineTo(-r * 0.25, r * 0.62);
    ctx.lineTo(r * 0.82, -r * 0.58);
    ctx.lineWidth = Math.max(4, s.size * 0.95);
    ctx.strokeStyle = s.color;
    ctx.stroke();
  } else if(s.kind === 'cross'){
    ctx.beginPath();
    ctx.moveTo(-r * 0.6, -r * 0.6);
    ctx.lineTo(r * 0.6, r * 0.6);
    ctx.moveTo(r * 0.6, -r * 0.6);
    ctx.lineTo(-r * 0.6, r * 0.6);
    ctx.lineWidth = Math.max(4, s.size * 0.95);
    ctx.strokeStyle = s.color;
    ctx.stroke();
  } else if(s.kind === 'heart'){
    ctx.beginPath();
    ctx.moveTo(0, r * 0.92);
    ctx.bezierCurveTo(-r * 1.3, r * 0.12, -r * 0.76, -r * 1.05, 0, -r * 0.42);
    ctx.bezierCurveTo(r * 0.76, -r * 1.05, r * 1.3, r * 0.12, 0, r * 0.92);
    ctx.closePath();
    ctx.fillStyle = s.color;
    ctx.fill();
  }
  ctx.restore();
}

function drawStroke(ctx, s){
  if(!s.points || !s.points.length) return;
  ctx.save();
  strokeStyle(ctx, s);
  if(s.tool === 'stamp' && s.points.length >= 2){
    drawStamp(ctx, s);
  } else if(s.tool === 'tape' && s.points.length >= 2){
    drawTape(ctx, s);
  } else if(SHAPE_TOOLS.includes(s.tool) && s.points.length >= 2){
    drawShape(ctx, s);
  } else if(s.tool === 'neon'){
    const samples = strokeSamples(s);
    ctx.shadowColor = s.color;
    ctx.shadowBlur = Math.max(6, s.size * 1.7);
    ctx.globalAlpha = 0.55;
    traceRibbonPath(ctx, samples);          // soft halo pass
    ctx.shadowBlur = 0;
    ctx.globalAlpha = 1;
    traceRibbonPath(ctx, samples);          // bright core pass
  } else {
    traceRibbonPath(ctx, strokeSamples(s));
  }
  ctx.restore();
}

function textFont(o){
  return `600 ${o.fontSize}px ${o.fontFamily || 'Caveat, "Comic Sans MS", cursive'}`;
}
function mdSegments(line){
  const segs = [];
  let rest = line;
  const re = /(\*\*[^*]+\*\*|__[^_]+__|\*[^*\n]+\*|`[^`]+`)/;
  while(rest.length){
    const m = rest.match(re);
    if(!m){ segs.push({ t: rest }); break; }
    if(m.index > 0) segs.push({ t: rest.slice(0, m.index) });
    const tok = m[0];
    if(tok.startsWith('**')) segs.push({ t: tok.slice(2, -2), b: true });
    else if(tok.startsWith('__')) segs.push({ t: tok.slice(2, -2), u: true });
    else if(tok.startsWith('*')) segs.push({ t: tok.slice(1, -1), i: true });
    else segs.push({ t: tok.slice(1, -1), code: true });
    rest = rest.slice(m.index + tok.length);
  }
  return segs;
}
function drawText(ctx, o){
  ctx.save();
  ctx.fillStyle = o.color;
  ctx.textBaseline = 'alphabetic';
  const baseSize = o.fontSize;
  const lh = baseSize * 1.18;
  const fam = o.fontFamily || 'Caveat, "Comic Sans MS", cursive';
  const mono = 'ui-monospace, Menlo, Consolas, monospace';
  let inCode = false;
  o.text.split('\n').forEach((raw, i) => {
    const y = o.y + i * lh;
    let line = raw;
    if(line.trim().startsWith('```')){ inCode = !inCode; return; }
    if(inCode){
      ctx.font = `500 ${Math.round(baseSize * 0.82)}px ${mono}`;
      const w = ctx.measureText(line).width;
      ctx.fillStyle = 'rgba(127,127,140,.18)';
      ctx.fillRect(o.x - 6, y - baseSize * 0.82, w + 12, lh);
      ctx.fillStyle = o.color;
      ctx.fillText(line, o.x, y);
      return;
    }
    let scale = 1, weight = 600;
    const hm = line.match(/^(#{1,3})\s+(.*)$/);
    if(hm){ scale = hm[1].length === 1 ? 1.5 : hm[1].length === 2 ? 1.28 : 1.12; weight = 800; line = hm[2]; }
    const fpx = Math.round(baseSize * scale);
    let x = o.x;
    const drawSeg = seg => {
      if(seg.code){
        ctx.font = `500 ${Math.round(fpx * 0.82)}px ${mono}`;
        const w0 = ctx.measureText(seg.t).width;
        ctx.fillStyle = 'rgba(127,127,140,.18)';
        ctx.fillRect(x - 2, y - fpx * 0.8, w0 + 4, fpx * 1.05);
        ctx.fillStyle = o.color;
      } else {
        ctx.font = `${seg.i ? 'italic ' : ''}${seg.b ? 800 : weight} ${fpx}px ${fam}`;
        ctx.fillStyle = o.color;
      }
      ctx.fillText(seg.t, x, y);
      const w = ctx.measureText(seg.t).width;
      if(seg.u) ctx.fillRect(x, y + fpx * 0.12, w, Math.max(2, fpx * 0.045));
      x += w;
    };
    const cm = line.match(/^\s*[-*]\s+\[( |x|X)\]\s+(.*)$/);
    if(cm){
      const done = cm[1].toLowerCase() === 'x';
      const box = fpx * 0.62;
      ctx.strokeStyle = o.color;
      ctx.lineWidth = Math.max(2, fpx * 0.06);
      ctx.strokeRect(x, y - box, box, box);
      if(done){
        ctx.beginPath();
        ctx.moveTo(x + box * 0.18, y - box * 0.45);
        ctx.lineTo(x + box * 0.42, y - box * 0.12);
        ctx.lineTo(x + box * 0.85, y - box * 0.82);
        ctx.stroke();
      }
      x += box + fpx * 0.35;
      const startX = x;
      mdSegments(cm[2]).forEach(drawSeg);
      if(done){ ctx.fillStyle = o.color; ctx.fillRect(startX, y - fpx * 0.32, Math.max(0, x - startX), Math.max(2, fpx * 0.05)); }
      return;
    }
    const bm = line.match(/^\s*[-*]\s+(.*)$/);
    if(bm){
      ctx.font = `${weight} ${fpx}px ${fam}`;
      ctx.fillStyle = o.color;
      ctx.fillText('•', x, y);
      x += ctx.measureText('•').width + fpx * 0.35;
      mdSegments(bm[1]).forEach(drawSeg);
      return;
    }
    mdSegments(line).forEach(drawSeg);
  });
  ctx.restore();
}

const imageCache = new Map();
function getImage(src, onload){
  let img = imageCache.get(src);
  if(!img){
    img = new Image();
    img.onload = ()=>{ redrawInk(); renderPageListSoon(); if(onload) onload(img); };
    img.src = src;
    imageCache.set(src, img);
  }
  return img;
}
function drawImageObject(ctx, o){
  const img = getImage(o.src);
  if(img.complete && img.naturalWidth) ctx.drawImage(img, o.x, o.y, o.w, o.h);
}

function drawObjects(ctx, page){
  for(const o of page.objects){
    if(o.type === 'stroke') drawStroke(ctx, o);
    else if(o.type === 'text') drawText(ctx, o);
    else if(o.type === 'image') drawImageObject(ctx, o);
  }
}

function sizedCanvas(w, h){
  const c = document.createElement('canvas'); c.width = w; c.height = h; return c;
}
/* Composite a full page (paper + ink) onto a fresh canvas — used for
   thumbnails and PNG/PDF export, where eraser strokes must only punch
   through the ink layer, never the paper. */
/* Smoothness caches (v2.1.17): paper textures are deterministic (seeded),
   so generate each paper once at full page size and reuse the bitmap;
   thumbnails are cached by a cheap content signature. */
const paperCanvasCache = new Map();
function paperCacheKey(paper){
  if(typeof paper === 'string' && paper.startsWith('custom:')){
    const c = customPapers.find(x => 'custom:' + x.id === paper);
    return c ? 'custom:' + c.id + ':' + c.bg + ':' + c.style + ':' + c.line : 'custom:missing';
  }
  if(paper === 'diary') return 'diary:' + new Date().toDateString();
  return String(paper);
}
function getPaperCanvas(paper){
  const key = paperCacheKey(paper);
  const hit = paperCanvasCache.get(key);
  if(hit){
    paperCanvasCache.delete(key);
    paperCanvasCache.set(key, hit);
    return hit;
  }
  const c = sizedCanvas(PAGE_W, PAGE_H);
  drawPaper(c.getContext('2d'), paper);
  paperCanvasCache.set(key, c);
  if(paperCanvasCache.size > 6) paperCanvasCache.delete(paperCanvasCache.keys().next().value);
  return c;
}
const thumbCanvasCache = new Map();
function pageSig(page){
  let h = (page.objects.length * 2654435761) | 0;
  for(const o of page.objects){
    h = (Math.imul(h, 31) + (o.id ? o.id.length : 0)) | 0;
    if(o.type === 'stroke' && o.points && o.points.length){
      const f = o.points[0], l = o.points[o.points.length - 1];
      h = (Math.imul(h, 31) + o.points.length) | 0;
      h = (Math.imul(h, 31) + ((f.x | 0) * 3 + (f.y | 0) * 11 + (l.x | 0) * 13 + (l.y | 0) * 7)) | 0;
    } else if(o.type === 'text'){
      h = (Math.imul(h, 31) + ((o.x | 0) * 3 + (o.y | 0) * 5 + (o.text || '').length * 7 + (o.size | 0) + ((o.font || '').length * 19))) | 0;
    } else if(o.x !== undefined){
      h = (Math.imul(h, 31) + ((o.x | 0) * 3 + (o.y | 0) * 5)) | 0;
    }
    if(o.tool) h = (Math.imul(h, 31) + o.tool.length * 17) | 0;
  }
  return h;
}
function thumbCanvas(page, outW, outH){
  const key = page.id + '|' + page.paper + '|' + outW + 'x' + outH + '|' + pageSig(page);
  let c = thumbCanvasCache.get(key);
  if(!c){
    c = renderPageCanvas(page, outW, outH);
    thumbCanvasCache.set(key, c);
    if(thumbCanvasCache.size > 48) thumbCanvasCache.delete(thumbCanvasCache.keys().next().value);
  }
  const el = sizedCanvas(outW, outH);
  el.getContext('2d').drawImage(c, 0, 0);
  return el;
}

function renderPageCanvas(page, outW, outH){
  const k = outW / PAGE_W, kh = outH / PAGE_H;
  const paperC = sizedCanvas(outW, outH), inkC = sizedCanvas(outW, outH);
  const p = paperC.getContext('2d'); p.scale(k, kh); p.drawImage(getPaperCanvas(page.paper), 0, 0, PAGE_W, PAGE_H);
  const i = inkC.getContext('2d'); i.scale(k, kh); drawObjects(i, page);
  const out = sizedCanvas(outW, outH), c = out.getContext('2d');
  c.drawImage(paperC, 0, 0); c.drawImage(inkC, 0, 0);
  return out;
}

function redrawPaper(){
  paperCtx.setTransform(RENDER, 0, 0, RENDER, 0, 0);
  paperCtx.drawImage(getPaperCanvas(curPage().paper), 0, 0, PAGE_W, PAGE_H);
}
function redrawInk(){
  if(!state) return;
  inkCtx.setTransform(RENDER, 0, 0, RENDER, 0, 0);
  inkCtx.clearRect(0, 0, PAGE_W, PAGE_H);
  drawObjects(inkCtx, curPage());
  collabDrawRemoteLive();
}

/* ---------------- History ---------------- */
let undoStack = [], redoStack = [];
function findPage(id){ return state.pages.find(p => p.id === id); }

function pushHistory(action){
  undoStack.push(action);
  if(undoStack.length > 1000) undoStack.shift();
  redoStack = [];
  syncHistoryButtons();
  collabSyncAction(action, true);
}
function syncHistoryButtons(){
  $('#undoBtn').disabled = !undoStack.length;
  $('#redoBtn').disabled = !redoStack.length;
}
function removeObject(pageId, obj){
  const pg = findPage(pageId); if(!pg) return;
  const i = pg.objects.indexOf(obj);
  if(i > -1) pg.objects.splice(i, 1);
}
function applyAction(a, forward){
  const pg = findPage(a.pageId); if(!pg) return;
  if(a.kind === 'add'){
    if(forward){ pg.objects.splice(Math.min(a.index, pg.objects.length), 0, a.obj); }
    else removeObject(a.pageId, a.obj);
  } else if(a.kind === 'addMany'){
    if(forward) a.items.slice().sort((x,y) => x.index - y.index)
      .forEach(it => pg.objects.splice(Math.min(it.index, pg.objects.length), 0, it.obj));
    else a.items.forEach(it => removeObject(a.pageId, it.obj));
  } else if(a.kind === 'remove'){
    if(forward) a.items.forEach(it => removeObject(a.pageId, it.obj));
    else a.items.slice().sort((x,y) => x.index - y.index)
      .forEach(it => pg.objects.splice(Math.min(it.index, pg.objects.length), 0, it.obj));
  } else if(a.kind === 'replace'){
    restoreObjectsInto(pg, forward ? a.after : a.before);
  } else if(a.kind === 'clear'){
    pg.objects = forward ? [] : a.prev.slice();
  } else if(a.kind === 'text-edit'){
    a.obj.text = forward ? a.after : a.before;
  }
  measureText(a.obj);
}
function restoreObjectsInto(pg, copies){
  for(const cp of copies || []){
    const t = pg.objects.find(o => o.id === cp.id);
    if(!t) continue;
    Object.keys(t).forEach(k => delete t[k]);
    Object.assign(t, JSON.parse(JSON.stringify(cp)));
  }
}
function undo(){
  const a = undoStack.pop(); if(!a) return;
  applyAction(a, false); redoStack.push(a);
  collabSyncAction(a, false);
  afterHistoryChange();
}
function redo(){
  const a = redoStack.pop(); if(!a) return;
  applyAction(a, true); undoStack.push(a);
  collabSyncAction(a, true);
  afterHistoryChange();
}
function afterHistoryChange(){
  clearSelection();
  redrawInk(); syncHistoryButtons(); scheduleSave(); renderPageListSoon(); refreshNoteStats();
}

/* ---------------- Toast & HUD ---------------- */
let toastTimer = null;
function toast(msg){
  const el = $('#toast'); el.textContent = msg; el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(()=> el.classList.remove('show'), 2400);
}

const hudText = $('#hudText'), hudDot = $('#hudDot'), pressureFill = $('#pressureFill');
let hudTimer = null;
let hudPending = null, hudRaf = false;
function updateHud(e){
  hudPending = e;
  if(hudRaf) return;
  hudRaf = true;
  requestAnimationFrame(()=>{
    hudRaf = false;
    const ev = hudPending; hudPending = null;
    if(ev) applyHud(ev);
  });
}
function applyHud(e){
  const isPen = e.pointerType === 'pen';
  hudDot.classList.toggle('live', isPen);
  const pct = Math.round((e.pressure || 0) * 100);
  pressureFill.style.width = pct + '%';
  if(isPen){
    const tilt = Math.round(Math.sqrt((e.tiltX||0)**2 + (e.tiltY||0)**2));
    hudText.textContent = e.pressure > 0
      ? `Stylus writing · pressure ${pct}%${tilt ? ' · tilt ' + tilt + '°' : ''}`
      : 'Stylus hovering — touch down to write';
  } else if(e.pointerType === 'touch'){
    hudText.textContent = 'Finger / touch input';
    pressureFill.style.width = '0%';
  } else {
    hudText.textContent = 'Mouse — draw, or hold Space to pan';
    pressureFill.style.width = (e.buttons ? '50%' : '0%');
  }
  clearTimeout(hudTimer);
  hudTimer = setTimeout(()=>{
    hudDot.classList.remove('live');
    hudText.textContent = 'Stylus ready — start writing anywhere on the page';
    pressureFill.style.width = '0%';
  }, 3500);
}

/* ---------------- Pointer handling (the heart of stylus support) ---------------- */
const pointers = new Map();       // pointerId -> {x, y, type} in client coords
let tapCand = null;
let activeStroke = null;          // stroke being written
let activeStrokePointer = null;
let activeStrokeType = null;      // pointerType that started the stroke
let activePenId = null;
let lastStylusAt = 0;
let panning = null;               // {id, startX, startY, tx, ty}
let pinch = null;                 // {dist, cx, cy}
let spaceDown = false;

function pointFromEvent(e){
  const pos = screenToPage(e.clientX, e.clientY);
  return {
    x: Math.min(PAGE_W, Math.max(0, pos.x)),
    y: Math.min(PAGE_H, Math.max(0, pos.y)),
    p: e.pressure || 0, tiltX: e.tiltX || 0, tiltY: e.tiltY || 0
  };
}

function makeStroke(e, toolOverride){
  const s = state.settings;
  const stroke = {
    type:'stroke', id:uid(), tool: toolOverride || s.tool,
    color: s.color, size: s.size, smooth: s.smooth !== false,
    pressureGain: (s.pressure > 0 ? s.pressure : 1),
    points: [pointFromEvent(e)]
  };
  /* Audio sync: stamp strokes written while a recording is running with
     their offset (ms) from the recording start, linked by recId. */
  if(syncSession && state && syncSession.noteId === state.id &&
     (!syncSession.endedAt || Date.now() <= syncSession.endedAt)){
    stroke.t = Math.max(0, Date.now() - syncSession.startedAt);
    stroke.recId = syncSession.recId;
  }
  return stroke;
}

let liveMid = null;     // last midpoint already painted for the active stroke
let liveWidth = 0;      // exponentially smoothed live ink width

function resetLiveInk(pt){
  liveMid = pt ? { x: pt.x, y: pt.y } : null;
  liveWidth = pt && activeStroke ? pointWidth(activeStroke, pt) : 0;
}

function clearLiveInk(){
  liveMid = null;
  liveWidth = 0;
}

/* Paint the next piece of the midpoint quadratic through a→b.
   This trails the newest hardware sample by only one segment, but it
   removes the visible corners that straight one-sample lines create. */
function drawLiveSegment(a, b){
  if(!activeStroke) return;
  if(activeStroke.smooth === false){
    inkCtx.save();
    inkCtx.setTransform(RENDER, 0, 0, RENDER, 0, 0);
    drawSegment(inkCtx, activeStroke, a, b);
    inkCtx.restore();
    return;
  }

  if(!liveMid) resetLiveInk(a);
  let targetW = (pointWidth(activeStroke, a) + pointWidth(activeStroke, b)) / 2;
  const segDx = b.x - a.x, segDy = b.y - a.y;
  if(DIRECTIONAL_PENS.includes(activeStroke.tool))
    targetW *= directionalWidthFactor(activeStroke.tool, segDx, segDy, Math.hypot(segDx, segDy));
  /* Flowy pens (brush/fountain) smooth their width a little slower so
     the line breathes instead of twitching with every sample. */
  const kw = (activeStroke.tool === 'brush' || activeStroke.tool === 'fountain') ? 0.32 : 0.42;
  liveWidth = liveWidth ? liveWidth * (1 - kw) + targetW * kw : targetW;
  const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };

  inkCtx.save();
  inkCtx.setTransform(RENDER, 0, 0, RENDER, 0, 0);
  strokeStyle(inkCtx, activeStroke);
  if(activeStroke.tool === 'neon'){
    inkCtx.shadowColor = activeStroke.color;
    inkCtx.shadowBlur = Math.max(6, activeStroke.size * 1.7);
  }
  inkCtx.lineWidth = liveWidth;
  inkCtx.beginPath();
  inkCtx.moveTo(liveMid.x, liveMid.y);
  inkCtx.quadraticCurveTo(a.x, a.y, mid.x, mid.y);
  inkCtx.stroke();
  inkCtx.restore();

  liveMid = mid;
}

/* Live segments trail the final point by half a segment (midpoint
   quadratic). On lift, draw just that missing tail — the rest of the
   stroke is already on the ink canvas exactly as written. */
function drawLiveTail(s, mid, w){
  const pts = s.points;
  if(!pts || pts.length < 2 || s.smooth === false) return;
  const last = pts[pts.length - 1], prev = pts[pts.length - 2];
  inkCtx.save();
  inkCtx.setTransform(RENDER, 0, 0, RENDER, 0, 0);
  strokeStyle(inkCtx, s);
  if(s.tool === 'neon'){
    inkCtx.shadowColor = s.color;
    inkCtx.shadowBlur = Math.max(6, s.size * 1.7);
  }
  inkCtx.lineWidth = w || pointWidth(s, last);
  inkCtx.lineCap = 'round';
  inkCtx.beginPath();
  if(mid){
    inkCtx.moveTo(mid.x, mid.y);
    inkCtx.quadraticCurveTo(prev.x, prev.y, last.x, last.y);
  } else {
    inkCtx.moveTo(prev.x, prev.y);
    inkCtx.lineTo(last.x, last.y);
  }
  inkCtx.stroke();
  inkCtx.restore();
}

/* Shape/tape drag preview: snapshot the ink once at drag start, then
   each move restores the snapshot and draws only the shape — no full
   page replay per pointermove. */
let inkSnapshot = null;
function captureInkSnapshot(){
  inkSnapshot = sizedCanvas(PAGE_W, PAGE_H);
  inkSnapshot.getContext('2d').drawImage(inkCanvas, 0, 0, PAGE_W, PAGE_H);
}
function restoreInkSnapshot(){
  if(!inkSnapshot) return false;
  inkCtx.setTransform(1, 0, 0, 1, 0, 0);
  inkCtx.clearRect(0, 0, inkCanvas.width, inkCanvas.height);
  inkCtx.setTransform(RENDER, 0, 0, RENDER, 0, 0);
  inkCtx.drawImage(inkSnapshot, 0, 0, PAGE_W, PAGE_H);
  return true;
}

function finishStroke(){
  const s = activeStroke; activeStroke = null; activeStrokePointer = null; activeStrokeType = null;
  inkSnapshot = null;
  const tailMid = liveMid, tailW = liveWidth;
  clearLiveInk();
  if(!s) return;
  s._at = Date.now();
  /* Raw samples are preserved for lasso/editing. strokeSamples() applies
     the smooth curve and tapered width every time this stroke is drawn,
     so the finished stroke matches what was seen while writing. */
  const page = curPage();
  if((SHAPE_TOOLS.includes(s.tool) || s.tool === 'tape') && s.points.length >= 2){
    const [a, b] = s.points;
    if(Math.abs(b.x - a.x) < 5 && Math.abs(b.y - a.y) < 5){
      removeObject(page.id, s);   // accidental tap — discard the tiny shape
      redrawInk();
      return;
    }
  }
  /* Auto shapes: a rough freehand circle/rect/triangle/line becomes
     the clean shape it clearly intends to be. */
  if(tapCand && tapCand.id === s.id && PEN_TOOLS.includes(s.tool) && s.points.length <= 3 && Date.now() - tapCand.t < 500){
    const hit = tapHitTest(page, tapCand.x, tapCand.y);
    tapCand = null;
    if(hit){
      removeObject(page.id, s);
      if(hit.kind === 'check'){
        const before = hit.obj.text;
        const lines = before.split('\n');
        lines[hit.row] = lines[hit.row].replace(/\[( |x|X)\]/, hit.done ? '[ ]' : '[x]');
        hit.obj.text = lines.join('\n');
        measureText(hit.obj);
        pushHistory({ kind: 'text-edit', pageId: page.id, obj: hit.obj, before, after: hit.obj.text });
        redrawInk(); scheduleSave(); refreshNoteStats();
        return;
      }
      const target = library.notes.find(n => !n.deleted && !n.archived && (n.name || '').trim().toLowerCase() === hit.name.trim().toLowerCase());
      redrawInk(); scheduleSave();
      if(target && target.id !== state.id) openNote(target.id);
      else if(target) toast('Ye note pehle se khula hai');
      else toast('Note nahi mila: ' + hit.name);
      return;
    }
  }
  tapCand = null;
  let converted = false;
  if(state.settings.autoShapes !== false && s.smooth !== false && PEN_TOOLS.includes(s.tool)){
    const det = detectShape(s.points);
    if(det){ s.tool = det.tool; s.points = det.points; s.smooth = false; converted = true; }
  }
  pushHistory({ kind:'add', pageId: page.id, obj: s, index: page.objects.length - 1 });
  if(!converted && PEN_TOOLS.includes(s.tool) && s.points.length >= 2){
    drawLiveTail(s, tailMid, tailW);   // live ink already on canvas — just finish the tail
  } else {
    redrawInk();           // normalize live segments into the replayed stroke
  }
  scheduleSave(); renderPageListSoon();
}

function cancelStroke(){
  inkSnapshot = null;
  tapCand = null;
  if(!activeStroke) return;
  removeObject(curPage().id, activeStroke);
  activeStroke = null; activeStrokePointer = null; activeStrokeType = null;
  clearLiveInk();
  redrawInk();
}

/* Older builds rewrote points here; smoothing is now render-time only
   (see strokeSamples), so lasso moves and undo keep the original path. */

function moveCursorRing(e){
  const tool = activeStroke ? activeStroke.tool : state.settings.tool;
  if(tool === 'pan' || tool === 'text' || tool === 'lasso' || SHAPE_TOOLS.includes(tool) || tool === 'tape' || tool === 'stamp' || e.pointerType === 'touch'){ cursorRing.hidden = true; return; }
  const pos = screenToPage(e.clientX, e.clientY);
  if(pos.x < 0 || pos.y < 0 || pos.x > PAGE_W || pos.y > PAGE_H){ cursorRing.hidden = true; return; }
  const fake = { tool, size: state.settings.size, pressureGain: state.settings.pressure || 1 };
  const d = Math.max(3, widthAt(fake, e.pressure || 0.5, { x: e.tiltX || 0, y: e.tiltY || 0 }));
  cursorRing.hidden = false;
  cursorRing.classList.toggle('eraser', tool === 'eraser');
  cursorRing.style.left = pos.x + 'px';
  cursorRing.style.top = pos.y + 'px';
  cursorRing.style.width = d + 'px';
  cursorRing.style.height = d + 'px';
  cursorRing.style.borderColor = tool === 'eraser' ? '' : state.settings.color;
  cursorRing.style.boxShadow = tool === 'neon' ? `0 0 14px ${state.settings.color}` : '';
}

/* ---------------- Virtual ruler ----------------
   A draggable/rotatable ruler overlaid on the page. While it is on,
   pen strokes are projected onto the line through their start point
   at the ruler's angle — so anything drawn becomes a perfectly
   straight line along the ruler, just like a real straight-edge. */
const RULER_LEN = 560;
let rulerState = { x: 340, y: 640, angle: -18 };
try{ const savedRuler = JSON.parse(localStorage.getItem('np_ruler')); if(savedRuler && isFinite(savedRuler.x)) rulerState = savedRuler; }catch(e){}
let rulerOn = false;
try{ rulerOn = localStorage.getItem('np_rulerOn') === '1'; }catch(e){}
const rulerEl = document.createElement('div');
rulerEl.id = 'rulerEl';
rulerEl.hidden = true;
rulerEl.innerHTML = '<span class="ruler-label">30 cm</span><span class="ruler-knob" title="Rotate"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-2.6-6.3"/><path d="M21 3v6h-6"/></svg></span>';
pageStack.appendChild(rulerEl);
function renderRuler(){
  rulerEl.hidden = !rulerOn;
  rulerEl.style.width = RULER_LEN + 'px';
  rulerEl.style.transform = `translate(${rulerState.x}px, ${rulerState.y - 23}px) rotate(${rulerState.angle}deg)`;
  const b = $('#rulerBtn'); if(b) b.classList.toggle('active', rulerOn);
}
function saveRuler(){
  try{
    localStorage.setItem('np_ruler', JSON.stringify(rulerState));
    localStorage.setItem('np_rulerOn', rulerOn ? '1' : '0');
  }catch(e){}
}
const rulerBtnEl = $('#rulerBtn');
if(rulerBtnEl) rulerBtnEl.addEventListener('click', ()=>{
  rulerOn = !rulerOn;
  saveRuler();
  renderRuler();
  if(rulerOn) toast('Ruler on — pen se iske angle par seedhi line khincho');
});
let rulerDrag = null;
rulerEl.addEventListener('pointerdown', e => {
  e.preventDefault();
  try{ rulerEl.setPointerCapture(e.pointerId); }catch(err){}
  const knob = e.target.closest('.ruler-knob');
  const p = screenToPage(e.clientX, e.clientY);
  rulerDrag = { mode: knob ? 'rotate' : 'move', startX: p.x, startY: p.y, x0: rulerState.x, y0: rulerState.y };
});
rulerEl.addEventListener('pointermove', e => {
  if(!rulerDrag) return;
  const p = screenToPage(e.clientX, e.clientY);
  if(rulerDrag.mode === 'move'){
    rulerState.x = Math.min(PAGE_W - 80, Math.max(-RULER_LEN + 140, rulerDrag.x0 + (p.x - rulerDrag.startX)));
    rulerState.y = Math.min(PAGE_H - 24, Math.max(24, rulerDrag.y0 + (p.y - rulerDrag.startY)));
  } else {
    const cx = rulerState.x + RULER_LEN / 2, cy = rulerState.y;
    rulerState.angle = Math.round(Math.atan2(p.y - cy, p.x - cx) * 180 / Math.PI);
  }
  renderRuler();
});
function endRulerDrag(){ if(rulerDrag){ rulerDrag = null; saveRuler(); } }
rulerEl.addEventListener('pointerup', endRulerDrag);
rulerEl.addEventListener('pointercancel', endRulerDrag);
renderRuler();

inkCanvas.addEventListener('pointerdown', e => {
  if(e.cancelable) e.preventDefault();
  try{ inkCanvas.setPointerCapture(e.pointerId); }catch(err){}

  if(e.pointerType === 'pen'){ activePenId = e.pointerId; lastStylusAt = Date.now(); }
  updateHud(e);

  /* A second pointer arriving mid-stroke:
       - pen writing + palm rejection on  → ignore it completely (resting palm)
       - pen writing + palm rejection off → allow it to become a pinch gesture
       - touch/mouse writing + 2nd finger → cancel the stroke, start pinch
       - touch writing + stylus arriving  → stylus takes over from the finger */
  if(activeStroke && e.pointerId !== activeStrokePointer){
    const penWriting = activeStrokeType === 'pen';
    if(penWriting && state.settings.palm) return;
    if(!penWriting && e.pointerType === 'pen'){
      cancelStroke();
      pointers.clear();
    } else if(e.pointerType === 'touch'){
      pointers.set(e.pointerId, { x:e.clientX, y:e.clientY, type:e.pointerType });
      if(pointers.size >= 2){
        cancelStroke();
        const [a, b] = [...pointers.values()];
        pinch = { dist: Math.hypot(a.x-b.x, a.y-b.y), cx:(a.x+b.x)/2, cy:(a.y+b.y)/2 };
        panning = null;
      }
      return;
    } else {
      return;
    }
  }
  pointers.set(e.pointerId, { x:e.clientX, y:e.clientY, type:e.pointerType });

  /* Two pointers → pinch zoom / pan */
  if(pointers.size === 2){
    cancelLassoDrag();
    const [a, b] = [...pointers.values()];
    pinch = { dist: Math.hypot(a.x-b.x, a.y-b.y), cx:(a.x+b.x)/2, cy:(a.y+b.y)/2 };
    panning = null;
    return;
  }

  const tool = state.settings.tool;
  const wantPan =
    tool === 'pan' || spaceDown ||
    (e.pointerType === 'mouse' && (e.button === 1 || e.button === 2)) ||
    (state.settings.stylusOnly && e.pointerType !== 'pen' && tool !== 'text' && tool !== 'lasso' && tool !== 'tape' && tool !== 'stamp' && !SHAPE_TOOLS.includes(tool));

  if(wantPan){
    panning = { id:e.pointerId, startX:e.clientX, startY:e.clientY, tx:view.tx, ty:view.ty };
    stage.classList.add('panning');
    return;
  }
  if(e.pointerType === 'mouse' && e.button !== 0) return;

  if(tool === 'lasso'){
    handleLassoDown(e);
    return;
  }
  if(tool === 'text'){
    handleTextTap(pointFromEvent(e));
    return;
  }
  if(tool === 'stamp'){
    const def = stampDef(state.settings.lastStamp || 'star');
    const p = pointFromEvent(e);
    let obj;
    if(def.emoji){
      obj = { type: 'text', id: uid(), x: p.x, y: p.y, text: def.emoji,
        fontSize: 30 + state.settings.size * 4, color: '#232946', fontFamily: 'Inter, sans-serif', w: 80, h: 80 };
      measureText(obj);
      obj.x = Math.min(PAGE_W - obj.w, Math.max(0, p.x - obj.w / 2));
      obj.y = Math.min(PAGE_H, Math.max(20, p.y + obj.fontSize * 0.35));
    } else {
      const r = 20 + state.settings.size * 2.6;
      obj = { type: 'stroke', id: uid(), tool: 'stamp', kind: def.kind, color: def.color, size: state.settings.size,
        points: [{ x: p.x - r, y: p.y - r, p: 0, tiltX: 0, tiltY: 0 }, { x: p.x + r, y: p.y + r, p: 0, tiltX: 0, tiltY: 0 }] };
    }
    const pg = curPage();
    pg.objects.push(obj);
    pushHistory({ kind: 'add', pageId: pg.id, obj, index: pg.objects.length - 1 });
    redrawInk();
    scheduleSave();
    renderPageListSoon();
    return;
  }
  if(tool === 'tape'){
    const p0 = pointFromEvent(e);
    const tapeIdx = (state.settings.tapeIdx || 0) % TAPE_COLORS.length;
    state.settings.tapeIdx = tapeIdx + 1;
    activeStroke = {
      type: 'stroke', id: uid(), tool: 'tape', color: TAPE_COLORS[tapeIdx],
      size: state.settings.size, w: Math.round(26 + state.settings.size * 1.6),
      smooth: false, pressureGain: 1,
      points: [p0, { ...p0 }]
    };
    activeStrokePointer = e.pointerId;
    activeStrokeType = e.pointerType;
    captureInkSnapshot();
    curPage().objects.push(activeStroke);
    redrawInk();
    return;
  }
  if(SHAPE_TOOLS.includes(tool)){
    const p0 = pointFromEvent(e);
    activeStroke = {
      type: 'stroke', id: uid(), tool, color: state.settings.color,
      size: state.settings.size, smooth: false, pressureGain: 1,
      ...(((tool === 'rect' || tool === 'ellipse') && state.settings.shapeFill) ? { fill: state.settings.color } : {}),
      points: [p0, { ...p0 }]
    };
    activeStrokePointer = e.pointerId;
    activeStrokeType = e.pointerType;
    captureInkSnapshot();
    curPage().objects.push(activeStroke);
    redrawInk();
    return;
  }

  /* Start a new ink stroke. A stylus's eraser end (button 5) erases
     no matter which tool is selected — flip the pen and rub out ink. */
  const strokeTool = (e.pointerType === 'pen' && e.button === 5) ? 'eraser' : tool;
  activeStroke = makeStroke(e, strokeTool);
  activeStrokePointer = e.pointerId;
  activeStrokeType = e.pointerType;
  curPage().objects.push(activeStroke);
  inkCtx.save();
  inkCtx.setTransform(RENDER, 0, 0, RENDER, 0, 0);
  drawStroke(inkCtx, activeStroke);      // immediate dot feedback
  inkCtx.restore();
  resetLiveInk(activeStroke.points[0]);
  tapCand = { t: Date.now(), x: activeStroke.points[0].x, y: activeStroke.points[0].y, sx: e.clientX, sy: e.clientY, id: activeStroke.id };
  moveCursorRing(e);
});

inkCanvas.addEventListener('pointermove', e => {
  if(e.pointerType === 'pen'){ lastStylusAt = Date.now(); updateHud(e); }
  if(pointers.has(e.pointerId)) pointers.set(e.pointerId, { x:e.clientX, y:e.clientY, type:e.pointerType });
  moveCursorRing(e);
  collabCursorSend(e);

  if(pinch && pointers.size >= 2){
    const [a, b] = [...pointers.values()];
    const dist = Math.hypot(a.x-b.x, a.y-b.y), cx = (a.x+b.x)/2, cy = (a.y+b.y)/2;
    if(pinch.dist > 0) zoomAt(cx, cy, dist / pinch.dist);
    view.tx += cx - pinch.cx; view.ty += cy - pinch.cy;
    applyViewport();
    pinch = { dist, cx, cy };
    return;
  }

  if(activeStroke && e.pointerId === activeStrokePointer){
    if(SHAPE_TOOLS.includes(activeStroke.tool) || activeStroke.tool === 'tape'){
      const p0 = activeStroke.points[0];
      const p1 = pointFromEvent(e);
      let ex = p1.x, ey = p1.y;
      if(e.shiftKey && activeStroke.tool !== 'tape'){
        if(activeStroke.tool === 'line' || activeStroke.tool === 'arrow'){
          if(Math.abs(ex - p0.x) > Math.abs(ey - p0.y)) ey = p0.y; else ex = p0.x;
        } else {
          const m = Math.max(Math.abs(ex - p0.x), Math.abs(ey - p0.y));
          ex = p0.x + (ex >= p0.x ? m : -m);
          ey = p0.y + (ey >= p0.y ? m : -m);
        }
      }
      activeStroke.points[1] = { ...p1, x: ex, y: ey };
      if(restoreInkSnapshot()) drawStroke(inkCtx, activeStroke);   // live shape preview: snapshot + shape only
      else redrawInk();
      return;
    }
    /* getCoalescedEvents gives every hardware sample from the stylus —
       this is what makes pen lines smooth at high report rates. */
    if(tapCand && Math.hypot(e.clientX - tapCand.sx, e.clientY - tapCand.sy) > 14) tapCand = null;
    const events = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
    const pts = activeStroke.points;
    for(const ev of events){
      let pt = pointFromEvent(ev);
      if(rulerOn && PEN_TOOLS.includes(activeStroke.tool)){
        const s0 = pts[0];
        const ra = rulerState.angle * Math.PI / 180;
        const ux = Math.cos(ra), uy = Math.sin(ra);
        const dd = (pt.x - s0.x) * ux + (pt.y - s0.y) * uy;
        pt = { ...pt,
          x: Math.min(PAGE_W, Math.max(0, s0.x + ux * dd)),
          y: Math.min(PAGE_H, Math.max(0, s0.y + uy * dd)) };
      }
      const last = pts[pts.length - 1];
      if(Math.hypot(pt.x - last.x, pt.y - last.y) > 0.9){
        pts.push(pt);
        drawLiveSegment(last, pt);
      }
    }
    collabLiveStroke();
    return;
  }

  if(lassoActive && e.pointerId === lassoActive.pointerId){
    handleLassoMove(e);
    return;
  }

  if(panning && e.pointerId === panning.id){
    view.tx = panning.tx + (e.clientX - panning.startX);
    view.ty = panning.ty + (e.clientY - panning.startY);
    applyViewport();
  }
});

function endPointer(e){
  if(e.pointerType === 'pen' && activePenId === e.pointerId) activePenId = null;
  pointers.delete(e.pointerId);
  if(pointers.size < 2) pinch = null;
  if(panning && e.pointerId === panning.id){ panning = null; stage.classList.remove('panning'); }
  if(lassoActive && e.pointerId === lassoActive.pointerId) finishLassoDrag();
  if(activeStroke && e.pointerId === activeStrokePointer) finishStroke();
}
inkCanvas.addEventListener('pointerup', endPointer);
inkCanvas.addEventListener('pointercancel', endPointer);
inkCanvas.addEventListener('pointerleave', e => {
  cursorRing.hidden = true;
  if(e.pointerType === 'pen') updateHud(e);
});
inkCanvas.addEventListener('contextmenu', e => e.preventDefault());

/* Wheel: Ctrl / trackpad-pinch zooms at the cursor, plain wheel pans */
stage.addEventListener('wheel', e => {
  e.preventDefault();
  if(e.ctrlKey || e.metaKey){
    zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * 0.01));
  } else {
    view.tx -= e.deltaX; view.ty -= e.deltaY;
    applyViewport();
  }
}, { passive:false });

stage.addEventListener('dblclick', e => {
  /* A double-tap with a writing tool leaves two tiny tap-dots behind —
     sweep those up so zooming with the stylus doesn't litter the page. */
  const objs = curPage().objects;
  let removed = false;
  while(objs.length){
    const last = objs[objs.length - 1];
    if(last.type === 'stroke' && !SHAPE_TOOLS.includes(last.tool) && last.tool !== 'tape' && last.tool !== 'stamp' && last.points.length <= 3 && Date.now() - (last._at || 0) < 700){
      objs.pop();
      for(let i = undoStack.length - 1; i >= 0; i--)
        if(undoStack[i].obj === last) undoStack.splice(i, 1);
      removed = true;
    } else break;
  }
  if(removed){ redrawInk(); syncHistoryButtons(); scheduleSave(); renderPageListSoon(); }
  zoomAt(e.clientX, e.clientY, view.scale > 1.4 ? 0.9 / view.scale : 1.7);
});

/* ---------------- Typed text tool ---------------- */
let editingEl = null, editingObj = null, editingBefore = null, editingBar = null;

function measureText(o){
  if(!o || o.type !== 'text') return;
  inkCtx.save();
  const lines = o.text.split('\n');
  o.w = 40;
  for(const raw of lines){
    let line = raw, extra = 0, scale = 1;
    const hm = line.match(/^(#{1,3})\s+(.*)$/);
    if(hm){ scale = hm[1].length === 1 ? 1.5 : hm[1].length === 2 ? 1.28 : 1.12; line = hm[2]; }
    if(/^\s*[-*]\s+\[( |x|X)\]\s+/.test(line)){ line = line.replace(/^\s*[-*]\s+\[( |x|X)\]\s+/, ''); extra = o.fontSize * 0.97; }
    else if(/^\s*[-*]\s+/.test(line)){ line = line.replace(/^\s*[-*]\s+/, '•  '); }
    line = line.replace(/\*\*([^*]+)\*\*/g, '$1').replace(/__([^_]+)__/g, '$1').replace(/\*([^*]+)\*/g, '$1').replace(/`([^`]+)`/g, '$1');
    inkCtx.font = `600 ${Math.round(o.fontSize * scale)}px ${o.fontFamily || 'Caveat, "Comic Sans MS", cursive'}`;
    o.w = Math.max(o.w, inkCtx.measureText(line).width + extra);
  }
  o.h = o.fontSize * 1.18 * lines.length;
  inkCtx.restore();
}

function handleTextTap(pos){
  /* Commit any open editor first — its blur event fires after this
     pointerdown, so without this the tap would cancel the text. */
  if(editingEl) closeTextEditor(false);
  const page = curPage();
  for(let i = page.objects.length - 1; i >= 0; i--){
    const o = page.objects[i];
    if(o.type !== 'text') continue;
    measureText(o);
    if(pos.x >= o.x - 12 && pos.x <= o.x + o.w + 12 && pos.y >= o.y - o.fontSize - 12 && pos.y <= o.y + o.h + 12){
      openTextEditor(o, false);
      return;
    }
  }
  const o = {
    type:'text', id:uid(),
    x: Math.min(PAGE_W - 320, Math.max(10, pos.x)),
    y: Math.min(PAGE_H - 60, Math.max(50, pos.y)),
    text:'', fontSize:44, color: state.settings.color, fontFamily: TEXT_FONTS[state.settings.textFont] || TEXT_FONTS.caveat, w:420, h:52
  };
  page.objects.push(o);
  openTextEditor(o, true);
}

function wikilinkAt(o, raw, x){
  let line = raw, xoff = o.x, scale = 1;
  const hm = line.match(/^(#{1,3})\s+(.*)$/);
  if(hm){ scale = hm[1].length === 1 ? 1.5 : hm[1].length === 2 ? 1.28 : 1.12; line = hm[2]; }
  const cm = line.match(/^\s*[-*]\s+\[( |x|X)\]\s+/);
  if(cm){ line = line.slice(cm[0].length); xoff += o.fontSize * 0.97; }
  else { const bm = line.match(/^\s*[-*]\s+/); if(bm){ line = line.slice(bm[0].length); xoff += o.fontSize * 0.85; } }
  const strip = t => t.replace(/\*\*|__|\*|`/g, '');
  inkCtx.save();
  inkCtx.font = `600 ${Math.round(o.fontSize * scale)}px ${o.fontFamily || 'Caveat, "Comic Sans MS", cursive'}`;
  let cx = xoff, idx = 0;
  const spans = [];
  while(idx < line.length){
    const st = line.indexOf('[[', idx);
    const en = st > -1 ? line.indexOf(']]', st + 2) : -1;
    if(st === -1 || en === -1) break;
    if(st > idx) cx += inkCtx.measureText(strip(line.slice(idx, st))).width;
    const name = line.slice(st + 2, en);
    const wFull = inkCtx.measureText(strip(line.slice(st, en + 2))).width;
    spans.push({ x0: cx, x1: cx + wFull, name });
    cx += wFull;
    idx = en + 2;
  }
  inkCtx.restore();
  for(const sp of spans) if(x >= sp.x0 - 4 && x <= sp.x1 + 4) return sp.name;
  return null;
}
function tapHitTest(page, x, y){
  const objs = page.objects || [];
  for(let oi = objs.length - 1; oi >= 0; oi--){
    const o = objs[oi];
    if(o.type !== 'text' || !o.text) continue;
    const lh = o.fontSize * 1.18;
    const row = Math.floor((y - (o.y - o.fontSize)) / lh);
    const lines = o.text.split('\n');
    if(row < 0 || row >= lines.length) continue;
    const ry = o.y + row * lh;
    if(y < ry - lh * 0.95 || y > ry + lh * 0.35) continue;
    if(x < o.x - 14 || x > o.x + (o.w || 0) + 14) continue;
    const raw = lines[row];
    const cm = raw.match(/^\s*[-*]\s+\[( |x|X)\]/);
    if(cm && x < o.x + o.fontSize * 1.7) return { kind: 'check', obj: o, row, done: cm[1].toLowerCase() === 'x' };
    const link = wikilinkAt(o, raw, x);
    if(link) return { kind: 'link', name: link };
  }
  return null;
}

function openTextEditor(obj, isNew){
  if(editingEl) closeTextEditor(false);
  editingObj = obj; editingBefore = obj.text;
  const ta = document.createElement('textarea');
  ta.className = 'text-editor';
  ta.value = obj.text;
  ta.placeholder = 'Type here… (Esc to cancel)';
  ta.rows = 3;
  ta.style.left = obj.x + 'px';
  ta.style.top = (obj.y - obj.fontSize) + 'px';
  ta.style.width = Math.min(Math.max(340, obj.w + 30), Math.max(340, PAGE_W - obj.x - 90)) + 'px';
  ta.style.fontSize = obj.fontSize + 'px';
  ta.style.fontFamily = obj.fontFamily || '"Caveat","Comic Sans MS",cursive';
  ta.style.color = obj.color;
  const m = /^#([0-9a-f]{6})$/i.exec(obj.color || '');
  if(m){
    const v = parseInt(m[1], 16);
    const lum = 0.299*(v>>16) + 0.587*((v>>8)&255) + 0.114*(v&255);
    ta.style.background = lum < 140 ? 'rgba(255,252,230,.95)' : 'rgba(20,21,26,.9)';
  }
  ta.setAttribute('aria-label', 'Edit text');
  ta.spellcheck = true;
  ta.setAttribute('autocorrect', 'on');
  ta.setAttribute('autocapitalize', 'sentences');
  const bar = document.createElement('div');
  bar.className = 'text-editor-bar';
  bar.style.left = obj.x + 'px';
  bar.style.top = Math.max(6, obj.y - obj.fontSize - 40) + 'px';
  const mkBtn = (label, title, fn) => {
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = label; b.title = title;
    b.addEventListener('pointerdown', ev => { ev.preventDefault(); ev.stopPropagation(); fn(); });
    bar.appendChild(b);
    return b;
  };
  const wrapSel = (before, after) => {
    const s0 = ta.selectionStart ?? ta.value.length, e0 = ta.selectionEnd ?? ta.value.length;
    const sel = ta.value.slice(s0, e0) || 'text';
    ta.value = ta.value.slice(0, s0) + before + sel + after + ta.value.slice(e0);
    ta.focus(); ta.setSelectionRange(s0 + before.length, s0 + before.length + sel.length);
  };
  const linePrefix = prefix => {
    const s0 = ta.selectionStart ?? 0;
    const ls = ta.value.lastIndexOf('\n', Math.max(0, s0 - 1)) + 1;
    ta.value = ta.value.slice(0, ls) + prefix + ta.value.slice(ls);
    ta.focus(); ta.setSelectionRange(s0 + prefix.length, s0 + prefix.length);
  };
  mkBtn('B', 'Bold', () => wrapSel('**', '**'));
  mkBtn('I', 'Italic', () => wrapSel('*', '*')).style.fontStyle = 'italic';
  mkBtn('U', 'Underline', () => wrapSel('__', '__')).style.textDecoration = 'underline';
  mkBtn('H', 'Heading', () => linePrefix('# '));
  mkBtn('•', 'Bullet list', () => linePrefix('- '));
  mkBtn('☑', 'Checklist task', () => linePrefix('- [ ] '));
  mkBtn('🔗', 'Link to another note [[ ]]', () => wrapSel('[[', ']]'));
  pageStack.appendChild(bar);
  editingBar = bar;
  pageStack.appendChild(ta);
  editingEl = ta;
  ta.focus(); ta.select();
  ta.addEventListener('blur', ()=> { if(editingEl === ta) closeTextEditor(false); });
  ta.addEventListener('keydown', ev => {
    if(ev.key === 'Escape'){ ev.preventDefault(); closeTextEditor(true); }
    ev.stopPropagation();
  });
  ta.addEventListener('pointerdown', ev => ev.stopPropagation());
  ta.dataset.isNew = isNew ? '1' : '';
}

const TEXT_WORD_CAP = 20000;
function countWords(s){ const m = String(s || '').match(/\S+/g); return m ? m.length : 0; }
function truncateWords(s, cap){
  const re = /\S+/g;
  let m, n = 0;
  while((m = re.exec(s))){
    n++;
    if(n === cap) return s.slice(0, m.index + m[0].length);
  }
  return s;
}
function wrapTextLines(text, colX, fontSize, fontFamily){
  const maxW = PAGE_W - colX - 40;
  const out = [];
  if(maxW < 140) return String(text).split('\n');
  inkCtx.save();
  inkCtx.font = '600 ' + Math.round(fontSize) + 'px ' + (fontFamily || 'Caveat, "Comic Sans MS", cursive');
  const widthOf = s => inkCtx.measureText(s).width;
  let inFence = false;
  for(const raw of String(text).split('\n')){
    if(/^```/.test(raw.trim())){ inFence = !inFence; out.push(raw); continue; }
    if(inFence || !raw.trim()){ out.push(raw); continue; }
    if(widthOf(raw) <= maxW){ out.push(raw); continue; }
    const words = raw.split(/\s+/).filter(Boolean);
    let line = '';
    for(const w of words){
      const cand = line ? line + ' ' + w : w;
      if(line && widthOf(cand) > maxW){ out.push(line); line = w; }
      else line = cand;
    }
    if(line) out.push(line);
  }
  inkCtx.restore();
  return out;
}
function fitTextToPages(obj, page, record){
  const info = { added: 0, truncated: false };
  let text = obj.text || '';
  if(countWords(text) > TEXT_WORD_CAP){
    text = truncateWords(text, TEXT_WORD_CAP);
    info.truncated = true;
  }
  const colX = obj.x <= PAGE_W * 0.5 ? obj.x : 48;
  const lines = wrapTextLines(text, colX, obj.fontSize, obj.fontFamily);
  const lh = obj.fontSize * 1.18;
  const fitsHere = Math.max(1, Math.floor((PAGE_H - 48 - obj.y) / lh));
  if(lines.length <= fitsHere){
    obj.text = lines.join('\n');
    return info;
  }
  obj.text = lines.slice(0, fitsHere).join('\n');
  let rest = lines.slice(fitsHere);
  let insertAt = state.pages.indexOf(page) + 1;
  const TOP = 48;
  const capLines = Math.max(1, Math.floor((PAGE_H - 48 - TOP) / lh));
  while(rest.length){
    let pg = state.pages[insertAt];
    if(!pg || pg.objects.length){
      pg = { id: uid(), name: 'Page ' + (state.pages.length + 1), paper: page.paper, objects: [] };
      state.pages.splice(insertAt, 0, pg);
      info.added++;
    }
    const chunk = rest.slice(0, capLines);
    const no = { ...obj, id: uid(), text: chunk.join('\n'), x: colX, y: TOP };
    measureText(no);
    pg.objects.push(no);
    if(record !== false) pushHistory({ kind: 'add', pageId: pg.id, obj: no, index: pg.objects.length - 1 });
    rest = rest.slice(chunk.length);
    insertAt++;
  }
  return info;
}

function repairOverflowingText(note){
  if(collab || !note || !note.pages) return;
  let touched = false;
  for(const page of note.pages.slice()){
    for(const obj of (page.objects || []).slice()){
      if(obj.type !== 'text') continue;
      measureText(obj);
      if(obj.x + (obj.w || 0) > PAGE_W + 8 || obj.y + (obj.h || 0) > PAGE_H + 8){
        fitTextToPages(obj, page, false);
        measureText(obj);
        touched = true;
      }
    }
  }
  if(touched) toast('Purana lamba text pages me laga diya gaya');
}

function closeTextEditor(cancel){
  const ta = editingEl, obj = editingObj;
  if(!ta || !obj){ editingEl = editingObj = null; return; }
  editingEl = null; editingObj = null;
  if(editingBar){ editingBar.remove(); editingBar = null; }
  ta.remove();
  const page = curPage();
  if(cancel){
    obj.text = editingBefore || '';
    if(!obj.text.trim()) removeObject(page.id, obj);
  } else {
    const newText = ta.value;
    const isNew = ta.dataset.isNew === '1';
    if(!newText.trim()){
      removeObject(page.id, obj);
    } else if(newText !== editingBefore){
      obj.text = newText;
      const fit = fitTextToPages(obj, page);
      measureText(obj);
      if(isNew) pushHistory({ kind:'add', pageId:page.id, obj, index: page.objects.indexOf(obj) });
      else pushHistory({ kind:'text-edit', pageId:page.id, obj, before: editingBefore, after: obj.text });
      if(fit.truncated) toast('20000 words ki limit — baaki ka text cut gaya');
      else if(fit.added) toast('Text lamba tha — ' + fit.added + ' naye page(s) par continue ho gaya');
    }
  }
  editingBefore = null;
  redrawInk(); scheduleSave(); renderPageListSoon(); refreshNoteStats();
}

/* ---------------- Pages UI ---------------- */
const pageList = $('#pageList');
let thumbTimer = null;
function renderPageListSoon(){
  clearTimeout(thumbTimer);
  thumbTimer = setTimeout(renderPageList, 350);
}

function renderPageList(){
  if(!state) return;
  pageList.innerHTML = '';
  state.pages.forEach((page, idx) => {
    const card = document.createElement('div');
    card.className = 'page-card' + (idx === state.current ? ' active' : '');
    card.setAttribute('role','button');
    card.setAttribute('tabindex','0');
    card.setAttribute('aria-label', `Open page ${idx+1}: ${page.name}`);

    const thumb = thumbCanvas(page, 84, 119);   // 2× the displayed 42×59 CSS size

    const meta = document.createElement('div');
    meta.className = 'page-meta';
    meta.innerHTML = `<div class="p-name"></div><div class="p-sub">Page ${idx+1} · ${page.paper}</div>`;
    meta.querySelector('.p-name').textContent = page.name;

    const actions = document.createElement('div');
    actions.className = 'page-actions';
    const dupBtn = document.createElement('button');
    dupBtn.title = 'Duplicate page';
    dupBtn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>';
    const delBtn = document.createElement('button');
    delBtn.className = 'del';
    delBtn.title = 'Delete page';
    delBtn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>';
    actions.append(dupBtn, delBtn);

    card.append(thumb, meta, actions);

    const open = () => { if(idx !== state.current) switchPage(idx); };
    card.addEventListener('click', open);
    card.addEventListener('keydown', e => { if(e.key === 'Enter' || e.key === ' '){ e.preventDefault(); open(); }});

    /* Inline rename — dblclick the name (no blocking dialogs) */
    const nameEl = meta.querySelector('.p-name');
    nameEl.addEventListener('dblclick', e => {
      e.stopPropagation();
      if(meta.querySelector('.p-rename')) return;
      const input = document.createElement('input');
      input.className = 'p-rename';
      input.value = page.name;
      input.setAttribute('aria-label', 'Page name');
      nameEl.replaceWith(input);
      input.focus(); input.select();
      let done = false;
      const commit = save => {
        if(done) return; done = true;
        if(save && input.value.trim()){ page.name = input.value.trim(); scheduleSave(); }
        renderPageList();
      };
      input.addEventListener('blur', ()=> commit(true));
      input.addEventListener('keydown', ev => {
        if(ev.key === 'Enter') commit(true);
        else if(ev.key === 'Escape') commit(false);
        ev.stopPropagation();
      });
      input.addEventListener('click', ev => ev.stopPropagation());
    });

    dupBtn.addEventListener('click', e => { e.stopPropagation(); duplicatePage(idx); });

    /* Two-tap delete: first tap arms the button, second tap deletes */
    let delArmed = false, delTimer = null;
    delBtn.addEventListener('click', e => {
      e.stopPropagation();
      if(state.pages.length === 1){ toast('A notebook needs at least one page'); return; }
      if(!delArmed){
        delArmed = true;
        delBtn.classList.add('armed');
        delBtn.title = 'Tap again to delete this page';
        toast(`Tap the bin again to delete "${page.name}"`);
        delTimer = setTimeout(()=>{ delArmed = false; delBtn.classList.remove('armed'); }, 3000);
      } else {
        clearTimeout(delTimer);
        deletePage(idx);
      }
    });
    pageList.appendChild(card);
  });
  syncPaperButtons();
  $('#pageNavLabel').textContent = `Page ${state.current+1} / ${state.pages.length}`;
}

function switchPage(idx){
  if(editingEl) closeTextEditor(false);
  clearSelection();
  state.current = idx;
  collabTrackPage();
  undoStack = []; redoStack = []; syncHistoryButtons();
  redrawPaper(); redrawInk(); renderPageList();
  scheduleSave();
}
function addPage(afterIdx){
  const src = state.pages[afterIdx ?? state.current];
  const page = { id:uid(), name:`Page ${state.pages.length + 1}`, paper: src ? src.paper : 'lined', objects: [] };
  state.pages.splice((afterIdx ?? state.current) + 1, 0, page);
  switchPage((afterIdx ?? state.current) + 1);
  collabSyncStructure();
  toast('New page added');
}
function duplicatePage(idx){
  const cp = JSON.parse(JSON.stringify(state.pages[idx]));
  cp.id = uid(); cp.name = cp.name + ' copy';
  cp.objects.forEach(o => o.id = uid());
  state.pages.splice(idx + 1, 0, cp);
  switchPage(idx + 1);
  collabSyncStructure(); collabSyncPage(curPage().id);
  toast('Page duplicated');
}
function deletePage(idx){
  state.pages.splice(idx, 1);
  if(state.current >= state.pages.length) state.current = state.pages.length - 1;
  switchPage(state.current);
  collabSyncStructure();
  toast('Page deleted');
}

/* ---------------- Toolbar / settings wiring ---------------- */
const toolBtns = [...document.querySelectorAll('.tool-btn')];
const penQuickBtn = $('#penQuickBtn'), shapeQuickBtn = $('#shapeQuickBtn');
const TOOL_LABELS = {
  pen: 'Pen', ballpoint: 'Ballpoint', fountain: 'Fountain pen', pencil: 'Pencil',
  brush: 'Brush', calligraphy: 'Calligraphy', marker: 'Marker', neon: 'Neon glow',
  line: 'Line', rect: 'Rectangle', ellipse: 'Ellipse', arrow: 'Arrow'
};
const TOOL_KEYS = { pen: 'P', ballpoint: 'B', fountain: 'F', pencil: 'N', brush: 'R', calligraphy: 'C', marker: 'M', neon: 'G' };
const TOOL_ICONS = {
  pen: '<path d="m12 19 7-7 3 3-7 7-3-3z"/><path d="m18 13-1.5-7.5L2 2l3.5 14.5L13 18l5-5z"/><path d="m2 2 7.6 7.6"/><circle cx="11" cy="11" r="2"/>',
  ballpoint: '<path d="M12 20h9"/><path d="M16.4 3.6a1 1 0 0 1 3 3L7.4 18.6a2 2 0 0 1-.9.5l-2.9.9a.5.5 0 0 1-.6-.6l.8-2.9a2 2 0 0 1 .5-.9z"/>',
  fountain: '<path d="M12.7 19a2 2 0 0 0 1.4-.6l6.2-6.1a6 6 0 0 0-8.5-8.5L5.6 9.9A2 2 0 0 0 5 11.3V18a2 2 0 0 0 2 2z"/><path d="M16 8 2 22"/><path d="M17.5 15H9"/>',
  pencil: '<path d="M17 3a2.8 2.8 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/><path d="m15 5 4 4"/>',
  brush: '<path d="M9 3h6l1 7H8z"/><path d="M8 10v3a4 4 0 0 0 8 0v-3"/><path d="M10 17h4l-1 5h-2z"/>',
  calligraphy: '<path d="M12 2 19 9l-1.5 9h-11L5 9z"/><path d="M12 9v5"/><circle cx="12" cy="16.5" r="1.3" fill="currentColor" stroke="none"/>',
  marker: '<path d="m9 11-6 6v3h9l3-3"/><path d="m22 2-7 20-4-4 6-12Z"/><path d="m11 18 4-4"/>',
  neon: '<path d="M13 2 3 14h7l-1 8 10-12h-7z"/>',
  line: '<path d="M4 20 20 4"/><circle cx="4" cy="20" r="1.6" fill="currentColor" stroke="none"/><circle cx="20" cy="4" r="1.6" fill="currentColor" stroke="none"/>',
  rect: '<rect x="3" y="5" width="18" height="14" rx="1"/>',
  ellipse: '<ellipse cx="12" cy="12" rx="9" ry="6"/>',
  arrow: '<path d="M4 20 19 5"/><path d="M11 5h8v8"/>'
};
function toolSvg(inner){
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${inner}</svg>`;
}
function syncQuickButtons(){
  if(!state || !penQuickBtn || !shapeQuickBtn) return;
  const p = PEN_TOOLS.includes(state.settings.lastPen) ? state.settings.lastPen : 'pen';
  penQuickBtn.dataset.tool = p;
  penQuickBtn.innerHTML = toolSvg(TOOL_ICONS[p]);
  penQuickBtn.title = `${TOOL_LABELS[p]}${TOOL_KEYS[p] ? ' (' + TOOL_KEYS[p] + ')' : ''} — tap the chevron for all pens`;
  const sh = SHAPE_TOOLS.includes(state.settings.lastShape) ? state.settings.lastShape : 'rect';
  shapeQuickBtn.dataset.tool = sh;
  shapeQuickBtn.innerHTML = toolSvg(TOOL_ICONS[sh]);
  shapeQuickBtn.title = `${TOOL_LABELS[sh]} — drag on the page (hold Shift for perfect)`;
}
function syncFlyoutActive(){
  const cur = state ? state.settings.tool : '';
  document.querySelectorAll('.flyout-item').forEach(b => b.classList.toggle('active', b.dataset.tool === cur));
}
const penMenu = $('#penMenu'), shapeMenu = $('#shapeMenu');
function closeFlyouts(){ if(penMenu) penMenu.hidden = true; if(shapeMenu) shapeMenu.hidden = true; if(stampMenu) stampMenu.hidden = true; }
function toggleFlyout(menu){
  const opening = menu.hidden;
  closeFlyouts();
  if(opening) menu.hidden = false;
}
function buildFlyout(menu, tools){
  if(!menu) return;
  menu.innerHTML = tools.map(t =>
    `<button class="flyout-item${t === 'neon' ? ' neon' : ''}" data-tool="${t}" title="${TOOL_LABELS[t]}${TOOL_KEYS[t] ? ' (' + TOOL_KEYS[t] + ')' : ''}">${toolSvg(TOOL_ICONS[t])}<span>${TOOL_LABELS[t]}</span>${TOOL_KEYS[t] ? `<span class="k">${TOOL_KEYS[t]}</span>` : ''}</button>`
  ).join('');
  menu.querySelectorAll('.flyout-item').forEach(b => b.addEventListener('click', ()=>{ setTool(b.dataset.tool); closeFlyouts(); }));
}
buildFlyout(penMenu, PEN_TOOLS);
buildFlyout(shapeMenu, SHAPE_TOOLS);

/* Stamps & stickers: vector stamps (star/tick/cross/heart) drawn on the
   ink layer, plus emoji stickers placed as text objects. */
const STAMP_DEFS = [
  { kind: 'star', label: 'Star', color: '#f5b942', icon: '<path d="m12 2.8 2.8 5.8 6.4.9-4.6 4.4 1.1 6.3L12 17.2l-5.7 3 1.1-6.3L2.8 9.5l6.4-.9z"/>' },
  { kind: 'check', label: 'Tick', color: '#4ade80', icon: '<path d="M20 6 9 17l-5-5"/>' },
  { kind: 'cross', label: 'Cross', color: '#ff6b6b', icon: '<path d="M18 6 6 18M6 6l12 12"/>' },
  { kind: 'heart', label: 'Heart', color: '#ff8fab', icon: '<path d="M19 14c1.5-1.5 3-3.2 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.8 0-3.4 1-4.5 2.1C10.9 4 9.3 3 7.5 3A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4 3 5.5l7 7Z"/>' },
  { kind: 'fire', label: 'Fire', emoji: '🔥' },
  { kind: 'bulb', label: 'Idea', emoji: '💡' },
  { kind: 'book', label: 'Book', emoji: '📚' },
  { kind: 'target', label: 'Target', emoji: '🎯' },
  { kind: 'thumbs', label: 'Good', emoji: '👍' },
  { kind: 'smile', label: 'Smile', emoji: '😀' },
  { kind: 'important', label: 'Important', emoji: '❗' },
  { kind: 'pencil', label: 'Pencil', emoji: '✏️' }
];
const stampMenu = $('#stampMenu');
const stampQuickBtn = $('#stampQuickBtn');
function stampDef(kind){ return STAMP_DEFS.find(d => d.kind === kind) || STAMP_DEFS[0]; }
function syncStampQuick(){
  if(!stampQuickBtn) return;
  const def = stampDef(state && state.settings.lastStamp ? state.settings.lastStamp : 'star');
  stampQuickBtn.innerHTML = def.emoji
    ? `<span style="font-size:20px;line-height:1">${def.emoji}</span>`
    : toolSvg(def.icon);
  stampQuickBtn.title = `Stamp: ${def.label} — tap page to stamp (chevron for all)`;
  document.querySelectorAll('#stampMenu .flyout-item').forEach(b =>
    b.classList.toggle('active', b.dataset.kind === def.kind && state && state.settings.tool === 'stamp'));
}
function buildStampMenu(){
  if(!stampMenu) return;
  stampMenu.innerHTML = STAMP_DEFS.map(d =>
    `<button class="flyout-item stamp-item" data-kind="${d.kind}" title="${d.label}">${d.emoji ? `<span class="stamp-emoji">${d.emoji}</span>` : toolSvg(d.icon)}<span>${d.label}</span></button>`
  ).join('');
  stampMenu.querySelectorAll('.flyout-item').forEach(b => b.addEventListener('click', ()=>{
    if(state){ state.settings.lastStamp = b.dataset.kind; scheduleSave(); }
    syncStampQuick();
    setTool('stamp');
    closeFlyouts();
  }));
}
buildStampMenu();
const stampMenuBtn = $('#stampMenuBtn');
if(stampMenuBtn) stampMenuBtn.addEventListener('click', ()=> toggleFlyout(stampMenu));
const penMenuBtn = $('#penMenuBtn'), shapeMenuBtn = $('#shapeMenuBtn');
if(penMenuBtn) penMenuBtn.addEventListener('click', ()=> toggleFlyout(penMenu));
if(shapeMenuBtn) shapeMenuBtn.addEventListener('click', ()=> toggleFlyout(shapeMenu));
document.addEventListener('pointerdown', e => {
  if(penMenu && shapeMenu && (!penMenu.hidden || !shapeMenu.hidden) &&
     !e.target.closest('#penMenu, #shapeMenu, #stampMenu, #penMenuBtn, #shapeMenuBtn, #stampMenuBtn')) closeFlyouts();
});

function setTool(tool){
  if(!state) return;
  state.settings.tool = tool;
  if(PEN_TOOLS.includes(tool)) state.settings.lastPen = tool;
  if(SHAPE_TOOLS.includes(tool)) state.settings.lastShape = tool;
  syncQuickButtons();
  toolBtns.forEach(b => b.classList.toggle('active', b.dataset.tool === tool));
  syncFlyoutActive();
  syncStampQuick();
  stage.dataset.tool = tool;
  if(tool !== 'pan' && tool !== 'text' && !SHAPE_TOOLS.includes(tool)) cursorRing.hidden = false;
  else cursorRing.hidden = true;
  scheduleSave();
}
toolBtns.forEach(b => b.addEventListener('click', ()=> setTool(b.dataset.tool)));

const swatches = [...document.querySelectorAll('.swatch[data-color]')];
function setColor(color){
  if(!state) return;
  state.settings.color = color;
  swatches.forEach(s => s.classList.toggle('active', s.dataset.color.toLowerCase() === color.toLowerCase()));
  $('#customColor').value = color;
  const prev = $('#colorPreview'); if(prev) prev.style.background = color;
  $('#customColorWrap').classList.toggle('active', !swatches.some(s => s.dataset.color.toLowerCase() === color.toLowerCase()));
  scheduleSave();
}
swatches.forEach(s => s.addEventListener('click', ()=> setColor(s.dataset.color)));
$('#customColor').addEventListener('input', e => setColor(e.target.value));

const sizeRange = $('#sizeRange');
function setSize(v){
  if(!state) return;
  v = Math.min(30, Math.max(1, Math.round(v)));
  state.settings.size = v;
  sizeRange.value = v;
  $('#sizeVal').textContent = v;
  const d = Math.min(32, Math.max(3, v * 1.25));
  const dot = $('#sizeDot'); dot.style.width = d+'px'; dot.style.height = d+'px';
  scheduleSave();
}
sizeRange.addEventListener('input', e => setSize(+e.target.value));
document.querySelectorAll('.size-presets button').forEach(b =>
  b.addEventListener('click', ()=> setSize(+b.dataset.size)));

function syncPaperButtons(){
  if(!state) return;
  document.querySelectorAll('#paperGrid button').forEach(b =>
    b.classList.toggle('active', b.dataset.paper === curPage().paper));
}
document.querySelectorAll('#paperGrid button').forEach(b =>
  b.addEventListener('click', ()=>{
    curPage().paper = b.dataset.paper;
    redrawPaper(); renderPageListSoon(); scheduleSave();
  }));

/* Custom paper builder: user-made papers (colour + line style) stored
   in localStorage, shown as swatches in the Paper grid. */
function renderCustomSwatches(){
  const grid = $('#paperGrid');
  if(!grid) return;
  grid.querySelectorAll('[data-paper^="custom:"]').forEach(b => b.remove());
  for(const c of customPapers){
    const b = document.createElement('button');
    b.dataset.paper = 'custom:' + c.id;
    b.title = c.name + ' (custom paper)';
    const s = document.createElement('span');
    s.className = 'paper-swatch';
    s.style.backgroundColor = c.bg;
    if(c.style === 'lines')
      s.style.backgroundImage = `repeating-linear-gradient(180deg, transparent 0 9px, ${hexA(c.line, 0.6)} 9px 10px)`;
    else if(c.style === 'grid'){
      s.style.backgroundImage = `linear-gradient(${hexA(c.line, 0.5)} 1px, transparent 1px), linear-gradient(90deg, ${hexA(c.line, 0.5)} 1px, transparent 1px)`;
      s.style.backgroundSize = '10px 10px';
    } else if(c.style === 'dots'){
      s.style.backgroundImage = `radial-gradient(circle, ${hexA(c.line, 0.7)} 1.6px, transparent 1.7px)`;
      s.style.backgroundSize = '11px 11px';
    }
    b.appendChild(s);
    b.appendChild(document.createTextNode(c.name));
    b.addEventListener('click', ()=>{
      if(!state) return;
      curPage().paper = b.dataset.paper;
      redrawPaper(); renderPageListSoon(); scheduleSave(); syncPaperButtons();
    });
    grid.appendChild(b);
  }
}
let editingCpId = null;
function renderCpList(){
  const list = $('#cpList');
  if(!list) return;
  list.innerHTML = '';
  for(const c of customPapers){
    const b = document.createElement('button');
    b.className = 'cp-item';
    const s = document.createElement('span');
    s.className = 'paper-swatch';
    s.style.backgroundColor = c.bg;
    b.appendChild(s);
    b.appendChild(document.createTextNode(c.name));
    b.addEventListener('click', ()=>{
      editingCpId = c.id;
      $('#cpName').value = c.name;
      $('#cpBg').value = c.bg;
      $('#cpStyle').value = c.style;
      $('#cpLine').value = c.line;
      $('#cpModalTitle').textContent = 'Custom paper badlo';
      $('#cpDeleteBtn').hidden = false;
    });
    list.appendChild(b);
  }
}
function openCustomPaperModal(){
  editingCpId = null;
  $('#cpName').value = '';
  $('#cpBg').value = '#f7ead0';
  $('#cpStyle').value = 'lines';
  $('#cpLine').value = '#5b8cff';
  $('#cpModalTitle').textContent = 'Custom paper banao';
  $('#cpDeleteBtn').hidden = true;
  renderCpList();
  const m = $('#customPaperModal');
  if(m) m.hidden = false;
}
function closeCustomPaperModal(){
  const m = $('#customPaperModal');
  if(m) m.hidden = true;
  editingCpId = null;
}
const customPaperBtnEl = $('#customPaperBtn');
if(customPaperBtnEl) customPaperBtnEl.addEventListener('click', openCustomPaperModal);
const cpSaveBtn = $('#cpSaveBtn');
if(cpSaveBtn) cpSaveBtn.addEventListener('click', ()=>{
  const name = $('#cpName').value.trim() || 'Mera Paper';
  const data = { name, bg: $('#cpBg').value, style: $('#cpStyle').value, line: $('#cpLine').value };
  let id;
  if(editingCpId){
    const c = customPapers.find(x => x.id === editingCpId);
    if(c) Object.assign(c, data);
    id = editingCpId;
  } else {
    id = uid();
    customPapers.push({ id, ...data });
  }
  saveCustomPapers();
  renderCustomSwatches();
  closeCustomPaperModal();
  if(state){
    curPage().paper = 'custom:' + id;
    redrawPaper(); renderPageListSoon(); scheduleSave(); syncPaperButtons();
  }
  toast('Custom paper ready: ' + name);
});
const cpDeleteBtn = $('#cpDeleteBtn');
if(cpDeleteBtn) cpDeleteBtn.addEventListener('click', ()=>{
  customPapers = customPapers.filter(x => x.id !== editingCpId);
  saveCustomPapers();
  renderCustomSwatches();
  if(state && curPage().paper === 'custom:' + editingCpId){
    curPage().paper = 'blank';
    redrawPaper(); renderPageListSoon(); scheduleSave();
  }
  closeCustomPaperModal();
  syncPaperButtons();
  toast('Custom paper delete ho gaya');
});
const cpCloseBtn = $('#cpCloseBtn');
if(cpCloseBtn) cpCloseBtn.addEventListener('click', closeCustomPaperModal);
const cpBackdrop = document.querySelector('[data-close-custompaper]');
if(cpBackdrop) cpBackdrop.addEventListener('click', closeCustomPaperModal);
renderCustomSwatches();

$('#palmToggle').addEventListener('change', e => { state.settings.palm = e.target.checked; scheduleSave(); });
$('#stylusOnlyToggle').addEventListener('change', e => { state.settings.stylusOnly = e.target.checked; scheduleSave(); toast(e.target.checked ? 'Stylus only: finger drags now pan the page' : 'Finger drawing enabled'); });
$('#smoothToggle').addEventListener('change', e => { state.settings.smooth = e.target.checked; scheduleSave(); });
const fsToggleEl = $('#fsToggle');
if(fsToggleEl) fsToggleEl.addEventListener('change', e => {
  const on = e.target.checked;
  try{ localStorage.setItem('np_fullscreen', on ? '1' : '0'); }catch(err){}
  if(state){ state.settings.fullscreen = on; scheduleSave(); }
  if(on) enterImmersive(true); else exitImmersive();
  toast(on ? 'Full screen on — top/bottom bars hidden everywhere' : 'Full screen off');
});

const shapeFillBtn = $('#shapeFillBtn');
function syncShapeFillBtn(){
  if(shapeFillBtn) shapeFillBtn.classList.toggle('active', !!(state && state.settings.shapeFill));
}
if(shapeFillBtn) shapeFillBtn.addEventListener('click', ()=>{
  if(!state) return;
  state.settings.shapeFill = !state.settings.shapeFill;
  syncShapeFillBtn();
  scheduleSave();
  toast(state.settings.shapeFill ? 'Shape fill ON — rectangle/ellipse bharenge' : 'Shape fill OFF');
});
syncShapeFillBtn();

const autoShapeToggle = $('#autoShapeToggle');
if(autoShapeToggle) autoShapeToggle.addEventListener('change', e => {
  if(!state) return;
  state.settings.autoShapes = e.target.checked;
  scheduleSave();
  toast(e.target.checked ? 'Auto shapes ON — rough shapes clean ho jayenge' : 'Auto shapes OFF');
});

/* Handwriting-style fonts for typed text (Text tool). */
const TEXT_FONTS = {
  caveat: '"Caveat","Comic Sans MS",cursive',
  kalam: '"Kalam","Comic Sans MS",cursive',
  patrick: '"Patrick Hand","Comic Sans MS",cursive',
  shadows: '"Shadows Into Light","Comic Sans MS",cursive',
  architects: '"Architects Daughter","Comic Sans MS",cursive',
  clean: 'Inter, sans-serif'
};
const textFontSelect = $('#textFontSelect');
function syncTextFontSelect(){
  if(textFontSelect) textFontSelect.value = (state && TEXT_FONTS[state.settings.textFont]) ? state.settings.textFont : 'caveat';
}
if(textFontSelect) textFontSelect.addEventListener('change', ()=>{
  if(!state) return;
  state.settings.textFont = textFontSelect.value;
  scheduleSave();
  if(editingObj){
    editingObj.fontFamily = TEXT_FONTS[textFontSelect.value];
    if(editingEl) editingEl.style.fontFamily = editingObj.fontFamily;
    redrawInk();
  }
  toast('Font: ' + textFontSelect.options[textFontSelect.selectedIndex].textContent.replace(/^✍\s*/, ''));
});
syncTextFontSelect();

/* ---------------- Themes (dark / light / ocean / grape) ---------------- */
const APP_THEMES = ['dark', 'light', 'ocean', 'grape', 'aurora', 'pearl', 'nebula', 'kinetic', 'amber', 'abyss', 'matcha', 'cyberpunk', 'velvet', 'mono'];
function applyTheme(name, save){
  if(!APP_THEMES.includes(name)) name = 'dark';
  document.documentElement.dataset.theme = name;
  if(save !== false){ try{ localStorage.setItem('np_theme', name); }catch(err){} }
  document.querySelectorAll('.theme-dot').forEach(b => b.classList.toggle('active', b.dataset.theme === name));
}
document.querySelectorAll('.theme-dot').forEach(b => b.addEventListener('click', ()=> applyTheme(b.dataset.theme)));
applyTheme(localStorage.getItem('np_theme') || document.documentElement.dataset.theme || 'dark', false);

/* Kinetic theme (Interactive Stylus Wave): glowing orbs stylus/mouse tip se
   door hat-te hain — CSS `translate` property float animation ke saath compose
   hota hai, isliye drift bebas nahi hota. Reduced-motion par band. */
const kineticOrbs = Array.from(document.querySelectorAll('.bg-orbs i'));
const KINETIC_ANCHORS = [[0.13, 0.14], [0.89, 0.56], [0.51, 0.93]];
let kinPointer = null, kinRaf = false;
const kinReducedMotion = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
function kineticStep(){
  kinRaf = false;
  if(document.documentElement.dataset.theme !== 'kinetic' || !kinPointer) return;
  const R = 330, MAXPUSH = 150;
  kineticOrbs.forEach((orb, i) => {
    const a = KINETIC_ANCHORS[i] || [0.5, 0.5];
    const ax = a[0] * window.innerWidth, ay = a[1] * window.innerHeight;
    let dx = ax - kinPointer.x, dy = ay - kinPointer.y;
    let d = Math.hypot(dx, dy);
    if(d < 1){ dx = 1; dy = 0; d = 1; }
    const push = d < R ? (1 - d / R) * MAXPUSH : 0;
    orb.style.setProperty('--kx' + (i + 1), (dx / d * push).toFixed(1) + 'px');
    orb.style.setProperty('--ky' + (i + 1), (dy / d * push).toFixed(1) + 'px');
  });
}
if(!kinReducedMotion){
  window.addEventListener('pointermove', e => {
    if(document.documentElement.dataset.theme !== 'kinetic') return;
    kinPointer = { x: e.clientX, y: e.clientY };
    if(!kinRaf){ kinRaf = true; requestAnimationFrame(kineticStep); }
  }, { passive: true });
}

/* ---------------- Board exam countdown (Home widget) ---------------- */
const BOARD_DATE_KEY = 'np_boardDate';
function boardDateStr(){
  try{ return localStorage.getItem(BOARD_DATE_KEY) || '2027-02-15'; }catch(e){ return '2027-02-15'; }
}
function renderBoardWidget(){
  const w = $('#boardWidget');
  if(!w) return;
  const target = new Date(boardDateStr() + 'T00:00:00');
  const daysEl = $('#boardDays'), lab = w.querySelector('.board-label'), dateEl = $('#boardDateLabel');
  if(isNaN(target)){
    daysEl.textContent = '—';
    lab.textContent = 'Tap karke board date set karo';
    dateEl.textContent = '';
    return;
  }
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const days = Math.round((target - today) / 86400000);
  const nice = target.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
  if(days > 1){ daysEl.textContent = days; lab.textContent = 'days to Class 10 Boards'; dateEl.textContent = nice + ' · All the best!'; }
  else if(days === 1){ daysEl.textContent = '1'; lab.textContent = 'day to Class 10 Boards'; dateEl.textContent = nice; }
  else if(days === 0){ daysEl.textContent = '0'; lab.textContent = 'Boards start today!'; dateEl.textContent = nice + ' · All the best!'; }
  else { daysEl.textContent = '🎉'; lab.textContent = 'Boards are on!'; dateEl.textContent = nice + ' · All the best!'; }
}
function openBoardModal(){
  const inp = $('#boardDateInput');
  if(inp) inp.value = boardDateStr();
  const m = $('#boardModal');
  if(m) m.hidden = false;
}
function closeBoardModal(){ const m = $('#boardModal'); if(m) m.hidden = true; }
const boardWidgetEl = $('#boardWidget');
if(boardWidgetEl) boardWidgetEl.addEventListener('click', openBoardModal);
const boardSaveBtn = $('#boardSaveBtn');
if(boardSaveBtn) boardSaveBtn.addEventListener('click', ()=>{
  const v = $('#boardDateInput').value;
  try{ if(v) localStorage.setItem(BOARD_DATE_KEY, v); }catch(e){}
  closeBoardModal();
  renderBoardWidget();
  toast('Board date save ho gayi');
});
const boardCloseBtn = $('#boardCloseBtn');
if(boardCloseBtn) boardCloseBtn.addEventListener('click', closeBoardModal);
const boardBackdrop = document.querySelector('[data-close-board]');
if(boardBackdrop) boardBackdrop.addEventListener('click', closeBoardModal);
renderBoardWidget();

/* ---------------- My Countdowns (custom, add your own) ---------------- */
const CD_KEY = 'np_countdowns';
const CD_GRADIENTS = [
  'linear-gradient(120deg,#38b6e8,#0aa5a0)',
  'linear-gradient(120deg,#f5a623,#f2765c)',
  'linear-gradient(120deg,#ff8fab,#c02678)',
  'linear-gradient(120deg,#7ac74f,#2fb9c9)',
  'linear-gradient(120deg,#8a63ff,#5b8cff)'
];
function loadCountdowns(){
  try{
    const a = JSON.parse(localStorage.getItem(CD_KEY) || '[]');
    return Array.isArray(a) ? a.filter(c => c && c.title && c.date) : [];
  }catch(e){ return []; }
}
function saveCountdowns(){ try{ localStorage.setItem(CD_KEY, JSON.stringify(countdowns)); }catch(e){} }
let countdowns = loadCountdowns();
let editingCdId = null;
function cdDaysLeft(dateStr){
  const t = new Date(dateStr + 'T00:00:00');
  if(isNaN(t)) return null;
  const today = new Date(); today.setHours(0, 0, 0, 0);
  return Math.round((t - today) / 86400000);
}
function renderCountdowns(){
  const box = $('#customCountdowns');
  if(!box) return;
  box.innerHTML = '';
  if(!countdowns.length){
    const p = document.createElement('div');
    p.className = 'cd-empty';
    p.textContent = 'Abhi koi countdown nahi hai — upar + dabakar apna add karo (Pre-board 2, result day, birthday…)';
    box.appendChild(p);
    return;
  }
  countdowns.forEach((c, i) => {
    const d = cdDaysLeft(c.date);
    const card = document.createElement('div');
    card.className = 'cd-card';
    card.style.background = CD_GRADIENTS[i % CD_GRADIENTS.length];
    const days = document.createElement('div');
    days.className = 'cd-days';
    days.textContent = d === null ? '—' : (d > 0 ? String(d) : (d === 0 ? '0' : '🎉'));
    const unit = document.createElement('span');
    unit.className = 'cd-unit';
    unit.textContent = d === 1 ? ' din bacha' : (d > 0 ? ' din bache' : '');
    days.appendChild(unit);
    const title = document.createElement('div');
    title.className = 'cd-title';
    title.textContent = c.title;
    const dateEl = document.createElement('div');
    dateEl.className = 'cd-date';
    const t = new Date(c.date + 'T00:00:00');
    dateEl.textContent = isNaN(t) ? c.date : t.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
    card.append(days, title, dateEl);
    card.addEventListener('click', ()=> openCountdownModal(c.id));
    box.appendChild(card);
  });
}
function openCountdownModal(id){
  editingCdId = id || null;
  const c = id ? countdowns.find(x => x.id === id) : null;
  const titleEl = $('#cdModalTitle');
  if(titleEl) titleEl.textContent = c ? 'Countdown badlo' : 'New countdown';
  const ti = $('#cdTitleInput'), di = $('#cdDateInput'), del = $('#cdDeleteBtn');
  if(ti) ti.value = c ? c.title : '';
  if(di) di.value = c ? c.date : '';
  if(del) del.hidden = !c;
  const m = $('#countdownModal');
  if(m) m.hidden = false;
  if(!c) setTimeout(()=>{ if(ti) ti.focus(); }, 60);
}
function closeCountdownModal(){
  const m = $('#countdownModal');
  if(m) m.hidden = true;
  editingCdId = null;
}
const cdAddBtn = $('#cdAddBtn');
if(cdAddBtn) cdAddBtn.addEventListener('click', ()=> openCountdownModal(null));
const cdSaveBtn = $('#cdSaveBtn');
if(cdSaveBtn) cdSaveBtn.addEventListener('click', ()=>{
  const title = $('#cdTitleInput').value.trim();
  const date = $('#cdDateInput').value;
  if(!title || !date){ toast('Title aur date dono chahiye'); return; }
  if(editingCdId){
    const c = countdowns.find(x => x.id === editingCdId);
    if(c){ c.title = title; c.date = date; }
  } else {
    countdowns.push({ id: uid(), title, date });
  }
  saveCountdowns();
  closeCountdownModal();
  renderCountdowns();
  toast('Countdown save ho gaya ⏳');
});
const cdDeleteBtn = $('#cdDeleteBtn');
if(cdDeleteBtn) cdDeleteBtn.addEventListener('click', ()=>{
  countdowns = countdowns.filter(x => x.id !== editingCdId);
  saveCountdowns();
  closeCountdownModal();
  renderCountdowns();
  toast('Countdown delete ho gaya');
});
const cdCloseBtn = $('#cdCloseBtn');
if(cdCloseBtn) cdCloseBtn.addEventListener('click', closeCountdownModal);
const cdBackdrop = document.querySelector('[data-close-cd]');
if(cdBackdrop) cdBackdrop.addEventListener('click', closeCountdownModal);
renderCountdowns();

/* ---------------- Search all handwriting (library-wide OCR) ---------------- */
let hwCache = {};
try{ hwCache = JSON.parse(localStorage.getItem('np_ocrCache') || '{}'); }catch(e){ hwCache = {}; }
function saveHwCache(){ try{ localStorage.setItem('np_ocrCache', JSON.stringify(hwCache)); }catch(e){} }
function openHwSearch(){
  const m = $('#searchModal');
  if(m) m.hidden = false;
  setTimeout(()=>{ const i = $('#hwSearchInput'); if(i) i.focus(); }, 60);
}
function closeHwSearch(){ const m = $('#searchModal'); if(m) m.hidden = true; }
const navSearchBtn = $('#navSearch');
if(navSearchBtn) navSearchBtn.addEventListener('click', openHwSearch);
const hwCloseBtn = $('#hwSearchClose');
if(hwCloseBtn) hwCloseBtn.addEventListener('click', closeHwSearch);
const hwBackdrop = document.querySelector('[data-close-search]');
if(hwBackdrop) hwBackdrop.addEventListener('click', closeHwSearch);

async function pageSearchText(note, page){
  const textObjs = page.objects.filter(o => o.type === 'text').map(o => o.text).join('\n');
  let ocr = hwCache[note.id] && hwCache[note.id][page.id];
  if(ocr === undefined){
    ocr = '';
    const strokes = page.objects.filter(o => o.type === 'stroke' && o.tool !== 'eraser' && o.tool !== 'tape');
    if(strokes.length){
      try{
        const T = await ensureTesseract();
        const img = buildOCRImage(strokes);
        const r = await T.recognize(img, 'eng');
        ocr = (r.data && r.data.text) || '';
      }catch(e){ ocr = ''; }
    }
    if(!hwCache[note.id]) hwCache[note.id] = {};
    hwCache[note.id][page.id] = ocr;
    saveHwCache();
  }
  return (textObjs + '\n' + ocr).trim();
}
let hwSearchSeq = 0;
async function runHwSearch(){
  try{
    const stored = JSON.parse(localStorage.getItem('np_ocrCache') || '{}');
    if(stored && Object.keys(stored).length) hwCache = Object.assign({}, stored, hwCache);
  }catch(e){}
  const input = $('#hwSearchInput'), box = $('#hwSearchResults'), st = $('#hwSearchStatus');
  if(!input || !box || !st) return;
  const q = input.value.trim().toLowerCase();
  const seq = ++hwSearchSeq;
  if(!q){ box.innerHTML = ''; st.textContent = ''; return; }
  let total = 0;
  for(const n of library.notes){ if(!n.deleted) total += n.pages.length; }
  let done = 0;
  const found = [];
  st.textContent = `Dhoondh raha hai… 0/${total} pages`;
  for(const n of library.notes){
    if(n.deleted) continue;
    for(let pi = 0; pi < n.pages.length; pi++){
      const txt = await pageSearchText(n, n.pages[pi]);
      done++;
      if(seq !== hwSearchSeq) return;
      st.textContent = `Dhoondh raha hai… ${done}/${total} pages`;
      const idx = txt.toLowerCase().indexOf(q);
      if(idx >= 0){
        found.push({ note: n, pageIdx: pi,
          snippet: txt.slice(Math.max(0, idx - 45), idx + q.length + 45).replace(/\s+/g, ' ').trim() });
      }
    }
  }
  if(seq !== hwSearchSeq) return;
  st.textContent = found.length
    ? `${found.length} result${found.length > 1 ? 's' : ''} mile`
    : 'Kuch nahi mila — sab pages padh liye';
  box.innerHTML = '';
  for(const f of found){
    const b = document.createElement('button');
    b.className = 'hw-result';
    const nameEl = document.createElement('b');
    nameEl.textContent = `${f.note.name || 'Untitled'} · Page ${f.pageIdx + 1}`;
    const snip = document.createElement('span');
    const raw = f.snippet;
    const qi = raw.toLowerCase().indexOf(q);
    if(qi >= 0){
      snip.appendChild(document.createTextNode(raw.slice(0, qi)));
      const mark = document.createElement('mark');
      mark.textContent = raw.slice(qi, qi + q.length);
      snip.appendChild(mark);
      snip.appendChild(document.createTextNode(raw.slice(qi + q.length)));
    } else {
      snip.textContent = raw;
    }
    b.append(nameEl, snip);
    b.addEventListener('click', ()=>{
      closeHwSearch();
      openNote(f.note.id);
      setTimeout(()=>{ if(state && state.id === f.note.id) switchPage(f.pageIdx); }, 80);
    });
    box.appendChild(b);
  }
}
let hwDebounce = null;
const hwInput = $('#hwSearchInput');
if(hwInput){
  hwInput.addEventListener('input', ()=>{ clearTimeout(hwDebounce); hwDebounce = setTimeout(runHwSearch, 450); });
  hwInput.addEventListener('keydown', e =>{ if(e.key === 'Enter'){ clearTimeout(hwDebounce); runHwSearch(); } });
}
const pressureRange = $('#pressureRange'), pressureVal = $('#pressureVal');
function syncPressureUI(){
  const v = Math.round(((state && state.settings.pressure) || 1) * 100);
  if(pressureRange) pressureRange.value = v;
  if(pressureVal) pressureVal.textContent = v + '%';
}
if(pressureRange) pressureRange.addEventListener('input', e => {
  if(!state) return;
  state.settings.pressure = (+e.target.value || 100) / 100;
  if(pressureVal) pressureVal.textContent = e.target.value + '%';
  scheduleSave();
});

/* ---------------- Header actions ---------------- */
$('#notebookTitle').addEventListener('input', e => {
  if(!state) return;
  state.name = e.target.value;
  document.title = `${state.name || 'Notebook'} — NotePad Pro`;
  scheduleSave();
});
$('#notebookTitle').addEventListener('change', ()=> updateNoteTimestamp());
$('#undoBtn').addEventListener('click', undo);
$('#redoBtn').addEventListener('click', redo);
$('#addPageBtn').addEventListener('click', ()=> addPage());
$('#addPageBottom').addEventListener('click', ()=> addPage());
$('#prevPage').addEventListener('click', ()=> { if(state.current > 0) switchPage(state.current - 1); });
$('#nextPage').addEventListener('click', ()=> { if(state.current < state.pages.length - 1) switchPage(state.current + 1); });

$('#exportBtn').addEventListener('click', ()=>{
  const canvas = renderPageCanvas(curPage(), PAGE_W * 2, PAGE_H * 2);
  const a = document.createElement('a');
  const safe = (state.name || 'notebook').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-').toLowerCase();
  a.download = `${safe || 'notebook'}-page-${state.current + 1}.png`;
  a.href = canvas.toDataURL('image/png');
  a.click();
  toast('Page downloaded as PNG');
});

function printNotePages(note){
  const area = $('#printArea');
  area.innerHTML = '';
  (note.pages || []).forEach(page => {
    const canvas = renderPageCanvas(page, PAGE_W * 1.5, PAGE_H * 1.5);
    const img = document.createElement('img');
    img.src = canvas.toDataURL('image/jpeg', 0.85);
    img.alt = page.name || '';
    area.appendChild(img);
  });
  toast('Print dialog me “Save as PDF” choose karo — saare pages PDF me jayenge');
  setTimeout(()=> window.print(), 350);
}
$('#printBtn').addEventListener('click', ()=> printNotePages(state));

/* ---------- Backup & restore (note JSON files) ---------- */
function downloadJsonFile(filename, data){
  const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(()=>{ try{ URL.revokeObjectURL(a.href); }catch(e){} }, 4000);
}
function backupPayload(notes, syllabuses, folders){
  return {
    app: 'NotePadPro', kind: 'backup', version: 1,
    exportedAt: new Date().toISOString(),
    notes: JSON.parse(JSON.stringify(notes)),
    syllabuses: JSON.parse(JSON.stringify(syllabuses || [])),
    folders: JSON.parse(JSON.stringify(folders || []))
  };
}
function exportAllBackup(){
  if(!library.notes.length){ toast('Backup karne ke liye koi note nahi hai'); return; }
  const stamp = new Date().toISOString().slice(0, 10);
  downloadJsonFile(`notepad-pro-backup-${stamp}.json`, backupPayload(library.notes, library.syllabuses, library.folders));
  toast('Backup download ho gaya — file ko safe jagah rakho');
}
function exportNoteBackup(note){
  const target = note || state;
  if(!target) return;
  const safe = (target.name || 'note').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-').toLowerCase();
  downloadJsonFile(`${safe || 'note'}-backup.json`, backupPayload([target]));
  toast('Is note ka backup download ho gaya');
}
async function importBackupFile(file){
  let data;
  try{
    const text = typeof file.text === 'function'
      ? await file.text()
      : new TextDecoder().decode(await file.arrayBuffer());
    data = JSON.parse(text);
  }
  catch(e){ toast('Ye backup file sahi nahi hai'); return; }
  const incoming = Array.isArray(data) ? data
    : (data && Array.isArray(data.notes) ? data.notes
    : (data && data.id && Array.isArray(data.pages) ? [data] : []));
  const incomingSyllabuses = (data && !Array.isArray(data) && Array.isArray(data.syllabuses)) ? data.syllabuses : [];
  const incomingFolders = (data && !Array.isArray(data) && Array.isArray(data.folders)) ? data.folders : [];
  if(!incoming.length && !incomingSyllabuses.length){
    toast('NotePad Pro ki backup (.json) file choose karo');
    return;
  }
  let added = 0;
  for(const raw of incoming){
    if(!raw || !Array.isArray(raw.pages) || !raw.pages.length) continue;
    const note = normalizeNote(JSON.parse(JSON.stringify(raw)));
    note.id = uid();            // always a fresh copy — never overwrite existing notes
    note.deleted = false;
    const seen = new Set();
    note.pages.forEach(p => {
      if(!p.id || seen.has(p.id)) p.id = uid();
      seen.add(p.id);
      if(!Array.isArray(p.objects)) p.objects = [];
    });
    if(!note.current || note.current >= note.pages.length) note.current = 0;
    library.notes.unshift(note);
    added++;
  }
  let addedSyllabuses = 0;
  for(const rawFolder of incomingFolders){
    if(rawFolder && rawFolder.id && rawFolder.name && !library.folders.some(f => f.id === rawFolder.id))
      library.folders.push({ id: rawFolder.id, name: String(rawFolder.name) });
  }
  for(const raw of incomingSyllabuses){
    const syl = normalizeSyllabus(JSON.parse(JSON.stringify(raw)));
    if(!syl) continue;
    syl.id = uid();
    syl.chapters.forEach(ch => {
      ch.id = uid();
      ch.topics.forEach(t => { t.id = uid(); });
    });
    library.syllabuses.unshift(syl);
    addedSyllabuses++;
  }
  if(!added && !addedSyllabuses){ toast('Backup file me koi valid note ya syllabus nahi mila'); return; }
  persistLibrary();
  renderNotes(); renderFolders(); renderSyllabuses();
  const parts = [];
  if(added) parts.push(`${added} note${added > 1 ? 's' : ''}`);
  if(addedSyllabuses) parts.push(`${addedSyllabuses} syllabus`);
  toast(`${parts.join(' aur ')} backup se restore ho ${added + addedSyllabuses > 1 ? 'gaye' : 'gaya'}`);
}
$('#exportBackupBtn').addEventListener('click', exportAllBackup);
$('#exportNoteBackupBtn').addEventListener('click', ()=> exportNoteBackup(state));
$('#importBackupBtn').addEventListener('click', ()=>{
  const i = $('#fileInput');
  i.dataset.mode = 'import-backup';
  i.click();
});

/* Full-screen writing: on Android the native Fullscreen plugin hides the
   status/navigation bars (sticky immersive); in a browser we fall back to
   the Fullscreen API. Either way the screen stays awake while writing. */
let immersiveOn = false;
let wakeLock = null;
function nativeImmersive(enabled){
  const p = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.Fullscreen;
  if(p && p.setImmersive){ p.setImmersive({ enabled }).catch(()=>{}); return true; }
  return false;
}
async function acquireWakeLock(){
  try{
    if(navigator.wakeLock && !wakeLock){
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', ()=>{ wakeLock = null; });
    }
  }catch(e){}
}
function releaseWakeLock(){
  try{ if(wakeLock) wakeLock.release(); }catch(e){}
  wakeLock = null;
}
function fsEnabled(){
  try{ return localStorage.getItem('np_fullscreen') !== '0'; }catch(e){ return true; }
}
function enterImmersive(force){
  if(!state && !force) return;
  if(!force && !fsEnabled()) return;
  immersiveOn = true;
  if(!nativeImmersive(true)){
    try{
      if(!document.fullscreenElement && document.documentElement.requestFullscreen){
        const r = document.documentElement.requestFullscreen({ navigationUI: 'hide' });
        if(r && r.catch) r.catch(()=>{ try{ document.documentElement.requestFullscreen(); }catch(e){} });
      }
    }catch(e){}
  }
  acquireWakeLock();
}
function exitImmersive(){
  immersiveOn = false;
  nativeImmersive(false);
  if(document.fullscreenElement){
    const r = document.exitFullscreen();
    if(r && r.catch) r.catch(()=>{});
  }
  releaseWakeLock();
}
document.addEventListener('visibilitychange', ()=>{
  if(!document.hidden && immersiveOn && !editorView.hidden) acquireWakeLock();
});
/* Full screen is app-wide by default: hide the bars right at boot (Home
   included), not just inside the editor. The toggle above and the More
   menu button switch the global preference. */
if(fsEnabled()){ immersiveOn = true; nativeImmersive(true); }
$('#fullscreenBtn').addEventListener('click', ()=>{
  const on = !fsEnabled();
  try{ localStorage.setItem('np_fullscreen', on ? '1' : '0'); }catch(err){}
  const t = $('#fsToggle'); if(t) t.checked = on;
  if(on) enterImmersive(true); else exitImmersive();
});
document.addEventListener('fullscreenchange', ()=> setTimeout(fitPage, 60));

$('#focusBtn').addEventListener('click', ()=> { document.body.classList.add('focus'); setTimeout(fitPage, 30); });
$('#exitFocusBtn').addEventListener('click', exitFocus);
function exitFocus(){ document.body.classList.remove('focus'); setTimeout(fitPage, 30); }

function togglePanel(){
  if(window.innerWidth <= 900) document.body.classList.toggle('panel-open');
  else document.body.classList.toggle('panel-hidden');
  setTimeout(fitPage, 280);
}
$('#pagesToggle').addEventListener('click', togglePanel);

const helpModal = $('#helpModal');
$('#helpBtn').addEventListener('click', ()=> helpModal.hidden = false);
$('#helpClose').addEventListener('click', ()=> helpModal.hidden = true);
helpModal.addEventListener('click', e => { if(e.target === helpModal) helpModal.hidden = true; });

/* Two-tap confirm for destructive actions (preserves any icon inside) */
function armButton(btn, label, action){
  if(!btn) return;
  let armed = false, timer = null;
  const labelEl = () => btn.querySelector('span') || btn;
  btn.addEventListener('click', ()=>{
    if(!armed){
      armed = true;
      btn.dataset.label = labelEl().textContent;
      labelEl().textContent = label; btn.classList.add('armed');
      timer = setTimeout(disarm, 3200);
    } else {
      clearTimeout(timer); disarm(); action();
    }
  });
  function disarm(){ armed = false; labelEl().textContent = btn.dataset.label || labelEl().textContent; btn.classList.remove('armed'); }
}
armButton($('#clearPageBtn'), 'Tap again to clear ink', ()=>{
  const page = curPage();
  if(!page.objects.length){ toast('This page is already blank'); return; }
  pushHistory({ kind:'clear', pageId:page.id, prev: page.objects.slice() });
  page.objects = [];
  redrawInk(); scheduleSave(); renderPageListSoon();
  toast('Page cleared — Ctrl+Z brings it back');
});
armButton($('#deleteNoteBtn'), 'Tap again to move to Bin', ()=> deleteCurrentNote());
armButton($('#deleteNoteBtn2'), 'Tap again to delete', ()=> deleteCurrentNote());

/* Zoom buttons */
$('#zoomIn').addEventListener('click', ()=>{ const r = stage.getBoundingClientRect(); zoomAt(r.left + r.width/2, r.top + r.height/2, 1.3); });
$('#zoomOut').addEventListener('click', ()=>{ const r = stage.getBoundingClientRect(); zoomAt(r.left + r.width/2, r.top + r.height/2, 1/1.3); });
$('#zoomFit').addEventListener('click', ()=>{ fitPage(); });

/* ---------------- Keyboard ---------------- */
document.addEventListener('keydown', e => {
  const tag = (e.target.tagName || '').toLowerCase();
  const typing = tag === 'input' || tag === 'textarea';
  if(e.key === ' ' && !typing){
    spaceDown = true; e.preventDefault();
    if(document.activeElement && document.activeElement.blur) document.activeElement.blur();
  }
  if(typing) return;
  if($('#editorView').hidden && e.key !== 'Escape') return;

  const mod = e.ctrlKey || e.metaKey;
  if(mod && e.key.toLowerCase() === 'z' && !e.shiftKey){ e.preventDefault(); undo(); return; }
  if(mod && (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey))){ e.preventDefault(); redo(); return; }
  if(mod && e.key.toLowerCase() === 's'){ e.preventDefault(); scheduleSave(); toast('Saved'); return; }
  if(mod) return;

  switch(e.key){
    case 'Escape':
      if((penMenu && !penMenu.hidden) || (shapeMenu && !shapeMenu.hidden) || (stampMenu && !stampMenu.hidden)) closeFlyouts();
      else if(!helpModal.hidden) helpModal.hidden = true;
      else if(selectedObjects.length) clearSelection();
      else if(document.body.classList.contains('focus')) exitFocus();
      else if(document.body.classList.contains('tools-hidden')) document.body.classList.remove('tools-hidden');
      break;
    case 'p': case 'P': setTool('pen'); break;
    case 'b': case 'B': setTool('ballpoint'); break;
    case 'f': case 'F': setTool('fountain'); break;
    case 'r': case 'R': setTool('brush'); break;
    case 'c': case 'C': setTool('calligraphy'); break;
    case 'g': case 'G': setTool('neon'); break;
    case 'n': case 'N': setTool('pencil'); break;
    case 'm': case 'M': setTool('marker'); break;
    case 'e': case 'E': setTool('eraser'); break;
    case 't': case 'T': setTool('text'); break;
    case 'h': case 'H': setTool('pan'); break;
    case 'l': case 'L': setTool('lasso'); break;
    case 'Delete': case 'Backspace':
      if(selectedObjects.length){ e.preventDefault(); deleteSelection(); }
      break;
    case '0': fitPage(); break;
    case '[': setSize(state.settings.size - 1); break;
    case ']': setSize(state.settings.size + 1); break;
    case '+': case '=': $('#zoomIn').click(); break;
    case '-': $('#zoomOut').click(); break;
    case 'PageDown':
      if(state.current < state.pages.length - 1) switchPage(state.current + 1);
      e.preventDefault(); break;
    case 'PageUp':
      if(state.current > 0) switchPage(state.current - 1);
      e.preventDefault(); break;
  }
});
document.addEventListener('keyup', e => { if(e.key === ' ') spaceDown = false; });

/* ================= Library home, creation & screen flow ================= */
const homeView = $('#homeView'), editorView = $('#editorView');
let homeTab = 'all', homeSort = 'modified', homeQuery = '', homeFolder = null, homeListMode = false;
try{ const hs = localStorage.getItem('np_homeSort'); if(['modified','created','title','title-desc'].includes(hs)) homeSort = hs; }catch(e){}
let homeTag = null, homeBoard = false;

function fmtDate(ts){
  return new Date(ts).toLocaleDateString(undefined, { day:'numeric', month:'short', year:'numeric' });
}
function fmtClock(ts){
  return new Date(ts).toLocaleTimeString(undefined, { hour:'numeric', minute:'2-digit' });
}
function fmtDur(seconds){
  seconds = Math.max(0, Math.round(seconds || 0));
  return Math.floor(seconds/60) + ':' + String(seconds%60).padStart(2,'0');
}
function updateNoteTimestamp(){
  const el = $('#noteTimestamp'); if(!el || !state) return;
  const d = new Date(state.updatedAt), now = new Date();
  el.textContent = d.toDateString() === now.toDateString()
    ? `Today, ${fmtClock(state.updatedAt)}` : `${fmtDate(state.updatedAt)}, ${fmtClock(state.updatedAt)}`;
}
function updateGreeting(){
  const now = new Date();
  const h = now.getHours();
  const words = h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
  const t = $('#greetingTitle'); if(t) t.textContent = words;
  const lines = h < 12
    ? ['Fresh page, fresh ideas — kya likhna hai aaj?', 'Subah ki taazi shuruaat, kuch bada likho.', 'Ready to capture something brilliant today?']
    : h < 18
    ? ['Aaj kuch mast likhte hain.', 'Ideas ko page par utaarne ka perfect time hai.', 'Kya chal raha hai dimaag me? Likh daalo.']
    : ['Shaam ki shanti me likhna best lagta hai.', 'Aaj ka din page par utaaro, kal yaad rahega.', 'Evening notes hit different.'];
  const sub = $('#greetingSub');
  if(sub) sub.textContent = lines[(now.getDate() + h) % lines.length];
}
function makePage(paper, objects){
  return { id: uid(), name:'Page 1', paper: paper || 'dark', objects: objects || [] };
}
function wrapText(str, n){
  const out = [];
  for(let i = 0; i < str.length; i += n) out.push(str.slice(i, i + n));
  return out.join('\n');
}
const TYPE_META = {
  handwritten:{ label:'Handwritten', cls:'td-blue' },
  typed:      { label:'Typed',       cls:'td-green' },
  record:     { label:'Recording',   cls:'td-coral' },
  file:       { label:'File',        cls:'td-purple' },
  scan:       { label:'Scan',        cls:'td-teal' },
  photo:      { label:'Photo',       cls:'td-teal' },
  website:    { label:'Website',     cls:'td-amber' },
};
const STAR_SVG = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="m12 3 2.7 5.8 6.3.7-4.7 4.3 1.3 6.2L12 16.9 6.4 20l1.3-6.2L3 9.5l6.3-.7Z"/></svg>';
const DOTS_SVG = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></svg>';
let cardMenuNote = null, cardMenuAnchor = null, cardMenuArmTimer = null;

function noteSearchText(n){
  let s = (n.name || '') + ' ';
  for(const p of n.pages) for(const o of p.objects)
    if(o.type === 'text') s += o.text + ' ';
  for(const r of n.recordings || []) s += r.name + ' ';
  for(const r of n.sources || []) s += (r.title || '') + ' ' + (r.url || '') + ' ' + (r.name || '');
  s += ' ' + (n.tags || []).join(' ') + ' ';
  return s.toLowerCase();
}
function visibleNotes(){
  let list;
  if(homeTab === 'bin') list = library.notes.filter(n => n.deleted);
  else if(homeTab === 'arch') list = library.notes.filter(n => n.archived && !n.deleted);
  else list = library.notes.filter(n => !n.deleted && !n.archived);
  if(homeTab === 'favorites') list = list.filter(n => n.favorite);
  if(homeTab === 'shared') list = list.filter(n => n.shared);
  if(homeTag) list = list.filter(n => (n.tags || []).includes(homeTag));
  if(homeFolder){
    const ids = new Set([homeFolder]);
    library.folders.filter(f => f.parent === homeFolder).forEach(f => ids.add(f.id));
    list = list.filter(n => ids.has(n.folder));
  }
  if(homeQuery) list = list.filter(n => noteSearchText(n).includes(homeQuery));
  list = list.slice();
  if(homeSort === 'modified') list.sort((a, b) => b.updatedAt - a.updatedAt);
  else if(homeSort === 'created') list.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
  else if(homeSort === 'title-desc') list.sort((a, b) => (b.name || '').localeCompare(a.name || ''));
  else list.sort((a, b) => (a.name || '').localeCompare(b.name || ''));
  if(homeTab !== 'bin') list.sort((a, b) => ((b.pinned ? 1 : 0) - (a.pinned ? 1 : 0)));
  return list;
}

function buildNoteCard(note){
    const card = document.createElement('div');
    card.className = 'note-card';
    card.setAttribute('role', 'button');
    card.setAttribute('tabindex', '0');
    card.setAttribute('aria-label', `Open note: ${note.name || 'Untitled'}`);
    const thumb = thumbCanvas(note.pages[note.current] || note.pages[0], 240, 340);
    thumb.className = 'note-thumb';
    const body = document.createElement('div'); body.className = 'note-card-body';
    const title = document.createElement('div'); title.className = 'note-card-title'; title.textContent = note.name || 'Untitled';
    const meta = document.createElement('div'); meta.className = 'note-card-meta';
    const tm = TYPE_META[note.type] || TYPE_META.handwritten;
    meta.innerHTML = `<span class="type-dot ${tm.cls}"></span>`;
    const sp = document.createElement('span');
    sp.textContent = `${tm.label} · ${fmtDate(note.updatedAt)} · ${note.pages.length} page${note.pages.length > 1 ? 's' : ''}`;
    meta.appendChild(sp);
    if(note.favorite){ const st = document.createElement('span'); st.className = 'fav-star'; st.innerHTML = STAR_SVG; meta.appendChild(st); }
    if(note.pinned){ const pb = document.createElement('span'); pb.className = 'pin-badge'; pb.textContent = '📌'; pb.title = 'Pinned notes upar rehte hain'; meta.appendChild(pb); }
    const foot = document.createElement('div');
    foot.className = 'note-card-foot';
    const menuBtn = document.createElement('button');
    menuBtn.className = 'note-menu-btn';
    menuBtn.innerHTML = DOTS_SVG;
    menuBtn.title = 'Note options';
    menuBtn.setAttribute('aria-label', `Options for ${note.name || 'note'}`);
    menuBtn.addEventListener('click', e => {
      e.stopPropagation();
      toggleCardMenu(note, menuBtn);
    });
    foot.append(meta, menuBtn);
    body.append(title, foot);
    if(note.tags && note.tags.length){
      const tagsRow = document.createElement('div');
      tagsRow.className = 'note-tags';
      for(const t of note.tags){
        const chip = document.createElement('span');
        chip.className = 'note-tagchip';
        chip.textContent = '#' + t;
        tagsRow.appendChild(chip);
      }
      body.appendChild(tagsRow);
    }
    if(homeTab === 'bin'){
      const acts = document.createElement('div'); acts.className = 'note-card-actions';
      const restore = document.createElement('button'); restore.className = 'restore-btn'; restore.textContent = 'Restore';
      const forever = document.createElement('button'); forever.className = 'forever-btn'; forever.textContent = 'Delete forever';
      restore.addEventListener('click', e => {
        e.stopPropagation(); note.deleted = false; note.updatedAt = Date.now();
        persistLibrary(); renderNotes(); renderFolders(); toast('Note restored');
      });
      forever.addEventListener('click', e => {
        e.stopPropagation();
        if(!forever.classList.contains('armed')){
          forever.classList.add('armed'); forever.textContent = 'Tap again to delete forever';
          setTimeout(()=>{ forever.classList.remove('armed'); forever.textContent = 'Delete forever'; }, 3000);
          return;
        }
        deleteNoteForever(note); toast('Note deleted forever');
      });
      acts.append(restore, forever); body.appendChild(acts);
    }
    card.append(thumb, body);
    if(homeTab !== 'bin'){
      card.addEventListener('click', ()=> openNote(note.id));
      card.addEventListener('keydown', e =>{ if(e.key === 'Enter' || e.key === ' '){ e.preventDefault(); openNote(note.id); }});
    }
    return card;
  }

function renderTabCounts(){
  const alive = library.notes.filter(n => !n.deleted);
  const live = alive.filter(n => !n.archived);
  const counts = {
    all: live.length,
    favorites: live.filter(n => n.favorite).length,
    shared: live.filter(n => n.shared).length,
    arch: alive.filter(n => n.archived).length,
    bin: library.notes.filter(n => n.deleted).length
  };
  document.querySelectorAll('[data-count]').forEach(el => {
    const c = counts[el.dataset.count] || 0;
    el.textContent = c ? String(c) : '';
  });
}
function renderNotes(){
  closeCardMenu();
  renderTabCounts();
  updateGreeting();
  const grid = $('#notesGrid'), wrap = $('#notesWrap'), empty = $('#emptyState'), msg = $('#notesEmptyMsg');
  grid.classList.toggle('list-mode', homeListMode);
  const alive = library.notes.filter(n => !n.deleted).length;
  const showEmpty = homeTab === 'all' && !homeQuery && !homeFolder && alive === 0;
  empty.hidden = !showEmpty; wrap.hidden = showEmpty;
  if(showEmpty) return;
  const notes = visibleNotes();
  grid.innerHTML = '';
  const frag = document.createDocumentFragment();
  msg.hidden = notes.length > 0;
  if(!notes.length){
    msg.textContent = homeTab === 'arch' ? 'Archive khaali hai — yahan notes chhupte hain, delete nahi hote.' : homeTab === 'bin' ? 'The Bin is empty. Deleted notes end up here.'
      : homeQuery ? `No notes match “${homeQuery}”.`
      : homeFolder ? 'No notes in this folder yet.'
      : homeTab === 'favorites' ? 'No favorites yet — star a note to pin it here.'
      : homeTab === 'shared' ? 'Nothing shared yet — mark a note as Shared from its ⋯ menu.'
      : 'No notes here yet.';
  }
  if(homeBoard && homeTab === 'all'){
    grid.classList.add('board-view');
    grid.classList.remove('list-mode');
    const cols = [['todo', 'To Do'], ['doing', 'Doing'], ['done', 'Done']];
    for(const [key, label] of cols){
      const col = document.createElement('div');
      col.className = 'board-col';
      const head = document.createElement('div');
      head.className = 'board-col-head';
      const inCol = notes.filter(n => (n.status || 'todo') === key);
      const hs = document.createElement('span'); hs.textContent = label;
      const hc = document.createElement('span'); hc.textContent = inCol.length;
      head.append(hs, hc);
      col.appendChild(head);
      for(const n of inCol) col.appendChild(buildNoteCard(n));
      frag.appendChild(col);
    }
  } else {
    grid.classList.remove('board-view');
    for(const note of notes) frag.appendChild(buildNoteCard(note));
  }
  grid.appendChild(frag);
  renderTags();
}

/* ---------- Note card menu (Home par har card ke neeche ⋯ button) ---------- */
const NCM_ICONS = {
  open: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9Z"/><path d="M14 3v6h6"/><path d="m9 15 6-6M9 9h6v6"/></svg>',
  rename: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 3a2.8 2.8 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg>',
  star: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="m12 3 2.7 5.8 6.3.7-4.7 4.3 1.3 6.2L12 16.9 6.4 20l1.3-6.2L3 9.5l6.3-.7Z"/></svg>',
  share: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="6" cy="12" r="2.6"/><circle cx="17" cy="6" r="2.6"/><circle cx="17" cy="18" r="2.6"/><path d="m8.3 10.8 6.3-3.6M8.3 13.2l6.3 3.6"/></svg>',
  copy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>',
  folder: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/></svg>',
  backup: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 8v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8"/><path d="m3 8 2.5-4h13L21 8"/><path d="M3 8h18v3H3z"/><path d="M10 12h4"/></svg>',
  print: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9V2h12v7"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><path d="M6 14h12v8H6z"/></svg>',
  trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>',
  restore: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg>',
  back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m15 6-6 6 6 6"/></svg>',
  pin: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 17v5"/><path d="M9 3h6l1 7 3 3H5l3-3Z"/></svg>',
  archive: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 4h18v4.5H3z"/><path d="M5 8.5V19a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8.5"/><path d="M10 13h4"/></svg>',
  tag: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12.6 2.6H3v9.6l8.5 8.5a2 2 0 0 0 2.8 0l6.4-6.4a2 2 0 0 0 0-2.8Z"/><circle cx="7.5" cy="7.5" r="1.3"/></svg>',
  board: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="3" y="4" width="5" height="16" rx="1.5"/><rect x="9.5" y="4" width="5" height="11" rx="1.5"/><rect x="16" y="4" width="5" height="13" rx="1.5"/></svg>',
  file: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9Z"/><path d="M14 3v6h6"/></svg>',
  speaker: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5 6 9H3v6h3l5 4Z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9.5 9.5 0 0 1 0 13"/></svg>',
  history: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5M12 7v5l3.5 2"/></svg>',
  check: '<svg class="ncm-check" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>'
};
function cardMenuEl(){ return document.getElementById('noteCardMenu'); }
function closeCardMenu(){
  const m = cardMenuEl();
  if(m) m.hidden = true;
  cardMenuNote = null; cardMenuAnchor = null;
  if(cardMenuArmTimer){ clearTimeout(cardMenuArmTimer); cardMenuArmTimer = null; }
}
function positionCardMenu(anchor){
  const m = cardMenuEl();
  if(!m || !anchor) return;
  const r = anchor.getBoundingClientRect();
  const mw = m.offsetWidth || 240, mh = m.offsetHeight || 300;
  let x = Math.max(8, Math.min(r.right - mw, window.innerWidth - mw - 8));
  let y = r.bottom + 6;
  if(y + mh > window.innerHeight - 8) y = Math.max(8, r.top - mh - 6);
  m.style.left = x + 'px';
  m.style.top = y + 'px';
}
function ncmItem(icon, label, opts){
  opts = opts || {};
  const b = document.createElement('button');
  b.className = 'ncm-item' + (opts.danger ? ' danger' : '');
  if(icon) b.innerHTML = NCM_ICONS[icon] || '';
  const span = document.createElement('span');
  span.textContent = label;
  b.appendChild(span);
  if(opts.checked) b.insertAdjacentHTML('beforeend', NCM_ICONS.check);
  b.addEventListener('click', e => {
    e.stopPropagation();
    if(opts.onClick) opts.onClick(b);
  });
  return b;
}
function armMenuItem(btn, armedLabel, fn){
  if(btn.classList.contains('armed')){ fn(); return; }
  btn.classList.add('armed');
  const span = btn.querySelector('span');
  const orig = span ? span.textContent : '';
  if(span) span.textContent = armedLabel;
  if(cardMenuArmTimer) clearTimeout(cardMenuArmTimer);
  cardMenuArmTimer = setTimeout(()=>{
    btn.classList.remove('armed');
    if(span) span.textContent = orig;
    cardMenuArmTimer = null;
  }, 3000);
}
function moveNoteToBin(note){
  note.deleted = true;
  note.archived = false;
  if(library.activeId === note.id)
    library.activeId = (library.notes.find(n => !n.deleted) || {}).id || null;
  persistLibrary(); renderNotes(); renderFolders();
}
function deleteNoteForever(note){
  library.notes = library.notes.filter(n => n.id !== note.id);
  if(library.activeId === note.id)
    library.activeId = (library.notes.find(n => !n.deleted) || {}).id || null;
  persistLibrary(); renderNotes(); renderFolders();
}
function duplicateNoteFromHome(note){
  const copy = JSON.parse(JSON.stringify(note));
  copy.id = uid();
  copy.name = (note.name || 'Untitled note') + ' copy';
  copy.favorite = false; copy.shared = false; copy.deleted = false;
  copy.createdAt = copy.updatedAt = Date.now();
  (copy.pages || []).forEach(p => {
    p.id = uid();
    (p.objects || []).forEach(o => { o.id = uid(); });
  });
  (copy.recordings || []).forEach(r => { r.id = uid(); });
  (copy.sources || []).forEach(x => { x.id = uid(); });
  const idx = library.notes.indexOf(note);
  library.notes.splice(idx > -1 ? idx + 1 : library.notes.length, 0, copy);
  persistLibrary(); renderNotes(); renderFolders();
  toast('Note ki copy ban gayi');
}
function showFolderPicker(note, anchor){
  const m = cardMenuEl();
  if(!m) return;
  m.innerHTML = '';
  m.appendChild(ncmItem('back', 'Peeche — sare options', { onClick: () => {
    buildCardMenu(note, anchor);
    positionCardMenu(anchor);
  }}));
  const head = document.createElement('div');
  head.className = 'ncm-head';
  head.textContent = 'Note kis folder me bhejun?';
  m.appendChild(head);
  const pick = folderId => {
    note.folder = folderId;
    note.updatedAt = Date.now();
    closeCardMenu();
    persistLibrary(); renderNotes(); renderFolders();
    const f = folderId ? library.folders.find(x => x.id === folderId) : null;
    toast(f ? ('“' + f.name + '” folder me move ho gaya') : 'No folder me move ho gaya');
  };
  m.appendChild(ncmItem('folder', 'No folder', { checked: !note.folder, onClick: () => pick(null) }));
  if(!library.folders.length){
    const d = document.createElement('div');
    d.className = 'ncm-note';
    d.textContent = 'Abhi koi folder nahi hai. Home par "+ Folder" button se bana sakte ho.';
    m.appendChild(d);
  }
  for(const f of library.folders)
    m.appendChild(ncmItem('folder', (f.parent ? '↳ ' : '') + f.name, { checked: note.folder === f.id, onClick: () => pick(f.id) }));
  positionCardMenu(anchor);
}
function showStatusPicker(note, anchor){
  const m = cardMenuEl();
  if(!m) return;
  m.innerHTML = '';
  m.appendChild(ncmItem('back', 'Peeche — sare options', { onClick: () => { buildCardMenu(note, anchor); positionCardMenu(anchor); } }));
  const head = document.createElement('div');
  head.className = 'ncm-head';
  head.textContent = 'Note ki status kya hai?';
  m.appendChild(head);
  for(const [key, label] of [['todo', 'To Do'], ['doing', 'Doing'], ['done', 'Done']]){
    m.appendChild(ncmItem('board', label, { checked: (note.status || 'todo') === key, onClick: () => {
      note.status = key; note.updatedAt = Date.now();
      closeCardMenu(); persistLibrary(); renderNotes();
      toast('Status: ' + label);
    }}));
  }
  positionCardMenu(anchor);
}
function buildCardMenu(note, anchor){
  const m = cardMenuEl();
  if(!m) return;
  m.innerHTML = '';
  const divider = () => {
    const d = document.createElement('div');
    d.className = 'ncm-divider';
    m.appendChild(d);
  };
  if(note.deleted){
    m.appendChild(ncmItem('restore', 'Restore karo (wapas lao)', { onClick: () => {
      closeCardMenu();
      note.deleted = false; note.updatedAt = Date.now();
      persistLibrary(); renderNotes(); renderFolders();
      toast('Note restored');
    }}));
    divider();
    m.appendChild(ncmItem('trash', 'Delete forever', { danger: true, onClick: btn =>
      armMenuItem(btn, 'Tap again to delete forever', () => {
        closeCardMenu();
        deleteNoteForever(note);
        toast('Note deleted forever');
      })}));
    return;
  }
  m.appendChild(ncmItem('open', 'Open note', { onClick: () => {
    closeCardMenu();
    openNote(note.id);
  }}));
  m.appendChild(ncmItem('rename', 'Rename…', { onClick: () => {
    closeCardMenu();
    openRenameNoteModal(note);
  }}));
  divider();
  m.appendChild(ncmItem('star', note.favorite ? 'Favorites se hatao' : 'Favorites me add karo', { checked: !!note.favorite, onClick: () => {
    closeCardMenu();
    note.favorite = !note.favorite; note.updatedAt = Date.now();
    persistLibrary(); renderNotes();
    toast(note.favorite ? 'Added to Favorites' : 'Removed from Favorites');
  }}));
  m.appendChild(ncmItem('share', note.shared ? 'Shared se hatao' : 'Shared mark karo', { checked: !!note.shared, onClick: () => {
    closeCardMenu();
    note.shared = !note.shared; note.updatedAt = Date.now();
    persistLibrary(); renderNotes();
    toast(note.shared ? 'Marked as Shared — find it under the Shared tab' : 'No longer shared');
  }}));
  m.appendChild(ncmItem('pin', note.pinned ? 'Unpin karo (upar se hatao)' : 'Upar pin karo', { checked: !!note.pinned, onClick: () => {
    closeCardMenu();
    note.pinned = !note.pinned; note.updatedAt = Date.now();
    persistLibrary(); renderNotes();
    toast(note.pinned ? 'Note upar pin ho gaya' : 'Pin hat gaya');
  }}));
  m.appendChild(ncmItem('tag', 'Tags lagao…', { onClick: () => { closeCardMenu(); openTagsModal(note); } }));
  m.appendChild(ncmItem('board', 'Status badlo…', { onClick: () => showStatusPicker(note, anchor) }));
  divider();
  m.appendChild(ncmItem('copy', 'Copy banao (Duplicate)', { onClick: () => {
    closeCardMenu();
    duplicateNoteFromHome(note);
  }}));
  m.appendChild(ncmItem('folder', 'Folder me move karo…', { onClick: () => showFolderPicker(note, anchor) }));
  divider();
  m.appendChild(ncmItem('backup', 'Backup download karo', { onClick: () => {
    closeCardMenu();
    exportNoteBackup(note);
  }}));
  m.appendChild(ncmItem('print', 'Print / PDF banao', { onClick: () => {
    closeCardMenu();
    printNotePages(note);
  }}));
  m.appendChild(ncmItem('file', 'TXT download karo', { onClick: () => { closeCardMenu(); exportNoteTxt(note); } }));
  m.appendChild(ncmItem('file', 'HTML download karo', { onClick: () => { closeCardMenu(); exportNoteHtml(note); } }));
  m.appendChild(ncmItem('speaker', 'Sunao (Text-to-Speech)', { onClick: () => { closeCardMenu(); toggleReadAloud(note); } }));
  divider();
  m.appendChild(ncmItem('history', 'Version history…', { onClick: () => { closeCardMenu(); openVersionModal(note); } }));
  m.appendChild(ncmItem('archive', note.archived ? 'Archive se bahar nikalo' : 'Archive karo', { onClick: () => {
    closeCardMenu();
    note.archived = !note.archived; note.updatedAt = Date.now();
    persistLibrary(); renderNotes(); renderFolders();
    toast(note.archived ? 'Note archive ho gaya' : 'Note wapas aa gaya');
  }}));
  m.appendChild(ncmItem('trash', 'Delete (Bin me bhejo)', { danger: true, onClick: btn =>
    armMenuItem(btn, 'Tap again to move to Bin', () => {
      closeCardMenu();
      moveNoteToBin(note);
      toast('Note moved to Bin');
    })}));
}
function toggleCardMenu(note, anchor){
  const m = cardMenuEl();
  if(!m) return;
  if(!m.hidden && cardMenuNote === note && cardMenuAnchor === anchor){
    closeCardMenu();
    return;
  }
  cardMenuNote = note;
  cardMenuAnchor = anchor;
  buildCardMenu(note, anchor);
  m.hidden = false;
  positionCardMenu(anchor);
}
document.addEventListener('click', e => {
  const m = cardMenuEl();
  if(!m || m.hidden) return;
  if(m.contains(e.target)) return;
  if(cardMenuAnchor && cardMenuAnchor.contains(e.target)) return;
  closeCardMenu();
});
document.addEventListener('keydown', e => {
  if(e.key === 'Escape') closeCardMenu();
});
window.addEventListener('resize', closeCardMenu);
document.addEventListener('scroll', () => {
  const m = cardMenuEl();
  if(m && !m.hidden) closeCardMenu();
}, true);

/* Rename note (card ⋯ menu se) */
let renamingNoteId = null;
function openRenameNoteModal(note){
  renamingNoteId = note.id;
  const input = document.getElementById('renameNoteInput');
  if(input){
    input.value = note.name || '';
    if(input.focus) input.focus();
    if(input.select) input.select();
  }
  const m = document.getElementById('renameNoteModal');
  if(m) m.hidden = false;
}
function closeRenameNoteModal(){
  const m = document.getElementById('renameNoteModal');
  if(m) m.hidden = true;
  renamingNoteId = null;
}
function saveRenameNote(){
  const input = document.getElementById('renameNoteInput');
  const name = input ? (input.value || '').trim() : '';
  if(!name){ toast('Naam khaali nahi ho sakta'); return; }
  const note = library.notes.find(n => n.id === renamingNoteId);
  if(note){
    note.name = name;
    note.updatedAt = Date.now();
    persistLibrary(); renderNotes();
    if(state && state.id === note.id){
      const t = document.getElementById('notebookTitle');
      if(t) t.value = name;
      document.title = name + ' — NotePad Pro';
    }
    toast('Note ka naam badal gaya');
  }
  closeRenameNoteModal();
}
const renameSaveBtn = document.getElementById('renameSaveBtn');
if(renameSaveBtn) renameSaveBtn.addEventListener('click', saveRenameNote);
const renameCancelBtn = document.getElementById('renameCancelBtn');
if(renameCancelBtn) renameCancelBtn.addEventListener('click', closeRenameNoteModal);
const renameBackdrop = document.querySelector('[data-close-rename]');
if(renameBackdrop) renameBackdrop.addEventListener('click', closeRenameNoteModal);
const renameInputEl = document.getElementById('renameNoteInput');
if(renameInputEl) renameInputEl.addEventListener('keydown', e => {
  if(e.key === 'Enter') saveRenameNote();
});

/* ---------- Tags, exports, TTS, versions, stats (v2.2.0) ---------- */
function syncTabButtons(){
  document.querySelectorAll('.home-tab').forEach(b => b.classList.toggle('active', b.dataset.tab === homeTab));
}
function renderTags(){
  const wrapEl = document.getElementById('tagList');
  if(!wrapEl) return;
  const counts = new Map();
  for(const n of library.notes){
    if(n.deleted || n.archived) continue;
    for(const t of (n.tags || [])) counts.set(t, (counts.get(t) || 0) + 1);
  }
  wrapEl.innerHTML = '';
  if(!counts.size){
    const p = document.createElement('div');
    p.className = 'folder-item';
    p.style.cursor = 'default';
    p.style.opacity = '.65';
    p.textContent = 'Abhi koi tag nahi';
    wrapEl.appendChild(p);
    return;
  }
  [...counts.entries()].sort((a, b) => a[0].localeCompare(b[0])).forEach(([t, c]) => {
    const b = document.createElement('button');
    b.className = 'folder-item' + (homeTag === t ? ' active' : '');
    const s = document.createElement('span'); s.textContent = '#' + t;
    const cnt = document.createElement('span'); cnt.className = 'f-count'; cnt.textContent = c;
    b.append(s, cnt);
    b.addEventListener('click', () => {
      homeTag = homeTag === t ? null : t;
      if(homeTag && homeTab !== 'bin' && homeTab !== 'arch') homeTab = 'all';
      syncTabButtons();
      renderNotes();
    });
    wrapEl.appendChild(b);
  });
}
let taggingNoteId = null;
function openTagsModal(note){
  taggingNoteId = note.id;
  const inp = document.getElementById('tagsInput');
  if(inp) inp.value = (note.tags || []).join(', ');
  const m = document.getElementById('tagsModal');
  if(m) m.hidden = false;
  if(inp) setTimeout(() => { inp.focus(); inp.select(); }, 40);
}
function closeTagsModal(){
  const m = document.getElementById('tagsModal');
  if(m) m.hidden = true;
  taggingNoteId = null;
}
const tagsSaveBtn = document.getElementById('tagsSaveBtn');
if(tagsSaveBtn) tagsSaveBtn.addEventListener('click', () => {
  const note = library.notes.find(n => n.id === taggingNoteId);
  if(note){
    const raw = (document.getElementById('tagsInput').value || '').toLowerCase();
    note.tags = [...new Set(raw.split(/[\s,]+/).map(t => t.replace(/^#+/, '').trim()).filter(Boolean))].slice(0, 8);
    note.updatedAt = Date.now();
    persistLibrary(); renderNotes();
    toast(note.tags.length ? 'Tags lag gaye: ' + note.tags.map(t => '#' + t).join(' ') : 'Tags hataye gaye');
  }
  closeTagsModal();
});
const tagsCancelBtn = document.getElementById('tagsCancelBtn');
if(tagsCancelBtn) tagsCancelBtn.addEventListener('click', closeTagsModal);
const tagsBackdrop = document.querySelector('[data-close-tags]');
if(tagsBackdrop) tagsBackdrop.addEventListener('click', closeTagsModal);
const tagsInputEl = document.getElementById('tagsInput');
if(tagsInputEl) tagsInputEl.addEventListener('keydown', e => { if(e.key === 'Enter'){ e.preventDefault(); const b = document.getElementById('tagsSaveBtn'); if(b) b.click(); } });

function escapeHtml(s){ return String(s || '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function downloadTextFile(filename, text, type){
  const blob = new Blob([text], { type: type || 'text/plain;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => { try{ URL.revokeObjectURL(a.href); }catch(e){} }, 4000);
}
function safeFileName(name){
  return ((name || 'note').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-').toLowerCase()) || 'note';
}
function notePlainText(note){
  const out = ['# ' + (note.name || 'Untitled note'), ''];
  (note.pages || []).forEach((pg, pi) => {
    out.push('--- Page ' + (pi + 1) + (pg.name ? ' · ' + pg.name : '') + ' ---', '');
    let hasText = false;
    for(const o of pg.objects || []){
      if(o.type === 'text'){ out.push(o.text, ''); hasText = true; }
    }
    const strokes = (pg.objects || []).filter(o => o.type === 'stroke').length;
    if(strokes) out.push('[Is page par ' + strokes + ' handwriting/drawing strokes hain — poore page ke liye PDF/PNG export dekho.]', '');
    if(!hasText && !strokes) out.push('(khaali page)', '');
  });
  return out.join('\n');
}
function exportNoteTxt(note){
  downloadTextFile(safeFileName(note.name) + '.txt', notePlainText(note));
  toast('TXT download ho gaya');
}
function exportNoteHtml(note){
  const pagesHtml = (note.pages || []).map((pg, pi) => {
    let img = '';
    try {
      const c = renderPageCanvas(pg, 900, Math.round(900 * PAGE_H / PAGE_W));
      img = '<img src="' + c.toDataURL('image/png') + '" alt="Page ' + (pi + 1) + '">';
    } catch(e){}
    let text = '';
    for(const o of pg.objects || []) if(o.type === 'text') text += '<pre>' + escapeHtml(o.text) + '</pre>';
    return '<h2>Page ' + (pi + 1) + '</h2>' + img + text;
  }).join('\n');
  const html = '<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<title>' + escapeHtml(note.name || 'Note') + '</title>\n<style>body{font-family:Georgia,serif;max-width:820px;margin:24px auto;padding:0 16px 40px;color:#222;line-height:1.55}h1{font-size:28px}h2{font-size:19px;margin-top:34px}img{width:100%;border:1px solid #ddd;border-radius:8px;display:block}pre{white-space:pre-wrap;background:#f6f6f6;border:1px solid #e4e4e4;padding:12px 14px;border-radius:8px;font-family:inherit}</style>\n</head>\n<body>\n<h1>' + escapeHtml(note.name || 'Untitled note') + '</h1>\n' + pagesHtml + '\n</body>\n</html>';
  downloadTextFile(safeFileName(note.name) + '.html', html, 'text/html;charset=utf-8');
  toast('HTML file download ho gayi');
}
let ttsOn = false;
function toggleReadAloud(note){
  if(!('speechSynthesis' in window) || typeof SpeechSynthesisUtterance === 'undefined'){
    toast('Is device/browser me sunane (TTS) ka support nahi hai');
    return;
  }
  if(ttsOn){ try{ window.speechSynthesis.cancel(); }catch(e){} ttsOn = false; toast('Padhna band ho gaya'); return; }
  const raw = (note.pages || []).flatMap(pg => (pg.objects || []).filter(o => o.type === 'text').map(o => o.text)).join('. ');
  const plain = raw.replace(/\*\*([^*]+)\*\*/g, '$1').replace(/__([^_]+)__/g, '$1').replace(/\*([^*]+)\*/g, '$1').replace(/`([^`]+)`/g, '$1').replace(/^#{1,3}\s+/gm, '').replace(/^\s*[-*]\s+\[( |x|X)\]\s+/gm, m => /x/i.test(m) ? 'done: ' : '').replace(/^\s*[-*]\s+/gm, '').replace(/\[\[([^\]]+)\]\]/g, '$1').replace(/\s+/g, ' ').trim();
  if(!plain){ toast('Is note me padhne layak typed text nahi hai (saari handwriting hai)'); return; }
  const u = new SpeechSynthesisUtterance(plain.slice(0, 4000));
  u.lang = 'en-IN';
  u.onend = () => { ttsOn = false; };
  u.onerror = () => { ttsOn = false; };
  try{ window.speechSynthesis.speak(u); }catch(e){ toast('TTS shuru nahi hua'); return; }
  ttsOn = true;
  toast('Note sunaya ja raha hai… dobara dabane se band hoga');
}
function snapshotNote(note){
  try{
    note.versions = Array.isArray(note.versions) ? note.versions : [];
    note.versions.unshift({
      at: Date.now(),
      name: note.name || '',
      current: note.current || 0,
      pages: JSON.parse(JSON.stringify(note.pages || []))
    });
    if(note.versions.length > 8) note.versions.length = 8;
  }catch(e){}
}
function snapshotNoteIfChanged(note){
  if(!note || note.deleted) return;
  const hasContent = (note.pages || []).some(p => p.objects && p.objects.length);
  if(!hasContent) return;
  const last = (note.versions || [])[0];
  if(last && note.updatedAt && last.at >= note.updatedAt) return;
  snapshotNote(note);
}
let versionNoteId = null;
function openVersionModal(note){
  versionNoteId = note.id;
  const list = document.getElementById('versionList');
  const m = document.getElementById('versionModal');
  if(!list || !m) return;
  list.innerHTML = '';
  const vers = note.versions || [];
  if(!vers.length){
    const p = document.createElement('div');
    p.className = 'ncm-note';
    p.textContent = 'Abhi koi version save nahi hai. Note kholte hi khud snapshot save hogi.';
    list.appendChild(p);
  }
  for(const v of vers){
    const row = document.createElement('div');
    row.className = 'version-row';
    const meta = document.createElement('div');
    const when = document.createElement('div');
    when.className = 'v-meta';
    when.textContent = new Date(v.at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
    const sub = document.createElement('div');
    sub.className = 'v-sub';
    sub.textContent = (v.pages || []).length + ' pages · ' + ((v.pages || []).reduce((a, p) => a + (p.objects || []).length, 0)) + ' items';
    meta.append(when, sub);
    const btn = document.createElement('button');
    btn.className = 'btn-secondary';
    btn.textContent = 'Restore';
    btn.addEventListener('click', () => {
      snapshotNote(note);
      note.pages = JSON.parse(JSON.stringify(v.pages || []));
      note.current = Math.min(v.current || 0, Math.max(0, note.pages.length - 1));
      if(v.name) note.name = v.name;
      note.updatedAt = Date.now();
      if(state && note === state) collabSyncAllPages();
      persistLibrary();
      closeVersionModal();
      renderNotes(); renderFolders();
      toast('Purana version restore ho gaya');
    });
    row.append(meta, btn);
    list.appendChild(row);
  }
  m.hidden = false;
}
function closeVersionModal(){
  const m = document.getElementById('versionModal');
  if(m) m.hidden = true;
  versionNoteId = null;
}
const versionCloseBtn = document.getElementById('versionCloseBtn');
if(versionCloseBtn) versionCloseBtn.addEventListener('click', closeVersionModal);
const versionBackdrop = document.querySelector('[data-close-versions]');
if(versionBackdrop) versionBackdrop.addEventListener('click', closeVersionModal);
function refreshNoteStats(){
  const el = document.getElementById('noteStats');
  if(!el || !state) return;
  let words = 0;
  for(const pg of state.pages || []) for(const o of pg.objects || []){
    if(o.type === 'text' && o.text) words += o.text.replace(/[#*_`>~-]/g, ' ').split(/\s+/).filter(Boolean).length;
  }
  const mins = words ? Math.max(1, Math.round(words / 200)) : 0;
  el.textContent = (state.pages || []).length + ' pages · ' + words + ' words' + (words ? ' · ~' + mins + ' min read' : '');
}
const boardToggleBtn = document.getElementById('boardToggleBtn');
if(boardToggleBtn) boardToggleBtn.addEventListener('click', () => {
  homeBoard = !homeBoard;
  if(homeBoard) homeListMode = false;
  boardToggleBtn.classList.toggle('active', homeBoard);
  renderNotes();
});

/* ---------- Pomodoro, PIN lock, Calendar, Quick FAB (v2.2.0) ---------- */
const quickNoteFab = document.getElementById('quickNoteFab');
if(quickNoteFab) quickNoteFab.addEventListener('click', () => openSheet());

/* Pomodoro focus timer */
let pomoTotal = 25 * 60, pomoLeft = 25 * 60, pomoTimerId = null, pomoEndAt = 0;
function pomoFmt(sec){
  sec = Math.max(0, sec);
  return String(Math.floor(sec / 60)).padStart(2, '0') + ':' + String(sec % 60).padStart(2, '0');
}
function pomoSetStatus(t){
  const st = document.getElementById('pomoStatus');
  if(st) st.textContent = t;
}
function pomoRender(){
  const t = document.getElementById('pomoTime');
  if(t) t.textContent = pomoFmt(pomoLeft);
  const bar = document.getElementById('pomoBar');
  if(bar) bar.style.width = (pomoTotal ? ((pomoTotal - pomoLeft) / pomoTotal) * 100 : 0) + '%';
  const tg = document.getElementById('pomoToggleBtn');
  if(tg) tg.textContent = pomoTimerId ? 'Ruko (Pause)' : 'Shuru karo';
}
function pomoStop(){
  if(pomoTimerId){ clearInterval(pomoTimerId); pomoTimerId = null; }
}
function pomoBeep(){
  try{
    const AC = window.AudioContext || window.webkitAudioContext;
    if(AC){
      const ac = new AC();
      [0, 0.18, 0.36].forEach(off => {
        const o = ac.createOscillator(), g = ac.createGain();
        o.frequency.value = 880;
        o.connect(g); g.connect(ac.destination);
        g.gain.setValueAtTime(0.12, ac.currentTime + off);
        g.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + off + 0.16);
        o.start(ac.currentTime + off); o.stop(ac.currentTime + off + 0.18);
      });
    }
  }catch(e){}
  try{ if(navigator.vibrate) navigator.vibrate([200, 100, 200]); }catch(e){}
}
function pomoTick(){
  pomoLeft = Math.max(0, Math.round((pomoEndAt - Date.now()) / 1000));
  if(pomoLeft <= 0){
    pomoStop();
    pomoBeep();
    pomoSetStatus('Focus session complete! Break lo 🎉');
    toast('Pomodoro complete! Break lo 🎉');
    pomoLeft = pomoTotal;
  }
  pomoRender();
}
const pomoToggleBtn = document.getElementById('pomoToggleBtn');
if(pomoToggleBtn) pomoToggleBtn.addEventListener('click', () => {
  if(pomoTimerId){
    pomoStop();
    pomoSetStatus('Timer ruka hai — Shuru karo dabane se wahi se chalega');
  } else {
    if(pomoLeft <= 0 || pomoLeft > pomoTotal) pomoLeft = pomoTotal;
    pomoEndAt = Date.now() + pomoLeft * 1000;
    pomoTimerId = setInterval(pomoTick, 250);
    pomoSetStatus('Focus… phone side me rakho 📵');
  }
  pomoRender();
});
const pomoResetBtn = document.getElementById('pomoResetBtn');
if(pomoResetBtn) pomoResetBtn.addEventListener('click', () => {
  pomoStop();
  pomoLeft = pomoTotal;
  pomoSetStatus('Timer ready hai');
  pomoRender();
});
document.querySelectorAll('.pomo-preset').forEach(b => b.addEventListener('click', () => {
  pomoStop();
  pomoTotal = (+b.dataset.min || 25) * 60;
  pomoLeft = pomoTotal;
  document.querySelectorAll('.pomo-preset').forEach(x => x.classList.toggle('active', x === b));
  pomoSetStatus('Timer ready hai');
  pomoRender();
}));
const navPomodoro = document.getElementById('navPomodoro');
if(navPomodoro) navPomodoro.addEventListener('click', () => {
  closeSideNav();
  const m = document.getElementById('pomodoroModal');
  if(m) m.hidden = false;
  pomoRender();
});
const pomoCloseBtn = document.getElementById('pomoCloseBtn');
if(pomoCloseBtn) pomoCloseBtn.addEventListener('click', () => { const m = document.getElementById('pomodoroModal'); if(m) m.hidden = true; });
const pomoBackdrop = document.querySelector('[data-close-pomo]');
if(pomoBackdrop) pomoBackdrop.addEventListener('click', () => { const m = document.getElementById('pomodoroModal'); if(m) m.hidden = true; });

/* PIN lock — casual privacy screen (app data itself is not encrypted) */
function pinHash(pin){
  let h = 5381;
  const str = 'npp:' + pin;
  for(let i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) | 0;
  return 'h' + (h >>> 0).toString(36);
}
function getPinHash(){ try{ return localStorage.getItem('np_pin'); }catch(e){ return null; } }
function setPinHash(v){ try{ if(v) localStorage.setItem('np_pin', v); else localStorage.removeItem('np_pin'); }catch(e){} }
function showLockScreen(){
  const l = document.getElementById('lockScreen');
  if(l) l.hidden = false;
  const inp = document.getElementById('lockPinInput');
  if(inp){ inp.value = ''; setTimeout(() => inp.focus(), 60); }
}
function hideLockScreen(){
  const l = document.getElementById('lockScreen');
  if(l) l.hidden = true;
}
function tryUnlock(){
  const inp = document.getElementById('lockPinInput');
  const v = inp ? inp.value.trim() : '';
  if(getPinHash() && pinHash(v) === getPinHash()){
    hideLockScreen();
    toast('Welcome back!');
  } else {
    toast('Galat PIN');
    if(inp){ inp.value = ''; inp.focus(); }
  }
}
const lockUnlockBtn = document.getElementById('lockUnlockBtn');
if(lockUnlockBtn) lockUnlockBtn.addEventListener('click', tryUnlock);
const lockPinInputEl = document.getElementById('lockPinInput');
if(lockPinInputEl) lockPinInputEl.addEventListener('keydown', e => { if(e.key === 'Enter') tryUnlock(); });
const navPin = document.getElementById('navPin');
if(navPin) navPin.addEventListener('click', () => {
  closeSideNav();
  const m = document.getElementById('pinModal');
  if(m) m.hidden = false;
  const inp = document.getElementById('pinInput');
  if(inp){ inp.value = ''; setTimeout(() => inp.focus(), 60); }
});
function closePinModal(){ const m = document.getElementById('pinModal'); if(m) m.hidden = true; }
const pinSaveBtn = document.getElementById('pinSaveBtn');
if(pinSaveBtn) pinSaveBtn.addEventListener('click', () => {
  const v = (document.getElementById('pinInput').value || '').trim();
  if(!/^\d{4}$/.test(v)){ toast('Theek 4-digit PIN daalo'); return; }
  setPinHash(pinHash(v));
  closePinModal();
  toast('PIN lag gaya — agle baar app khulne par mangega');
});
const pinClearBtn = document.getElementById('pinClearBtn');
if(pinClearBtn) pinClearBtn.addEventListener('click', () => {
  setPinHash(null);
  closePinModal();
  toast('PIN hat gaya');
});
const pinLockNowBtn = document.getElementById('pinLockNowBtn');
if(pinLockNowBtn) pinLockNowBtn.addEventListener('click', () => {
  if(!getPinHash()){ toast('Pehle PIN save karo'); return; }
  closePinModal();
  showLockScreen();
});
const pinBackdrop = document.querySelector('[data-close-pin]');
if(pinBackdrop) pinBackdrop.addEventListener('click', closePinModal);
if(getPinHash()) showLockScreen();

/* Calendar — notes by edit date */
let calCursor = new Date(); calCursor.setDate(1);
let calSelected = new Date();
function renderCalDayNotes(list){
  const wrap = document.getElementById('calDayNotes');
  if(!wrap) return;
  wrap.innerHTML = '';
  if(!list || !list.length){
    const p = document.createElement('div');
    p.className = 'ncm-note';
    p.textContent = 'Is din koi note edit nahi hua.';
    wrap.appendChild(p);
    return;
  }
  const head = document.createElement('div');
  head.className = 'ncm-head';
  head.textContent = calSelected.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' });
  wrap.appendChild(head);
  for(const n of list){
    const b = document.createElement('button');
    b.className = 'cal-note-btn';
    b.textContent = n.name || 'Untitled note';
    b.addEventListener('click', () => {
      const m = document.getElementById('calendarModal');
      if(m) m.hidden = true;
      openNote(n.id);
    });
    wrap.appendChild(b);
  }
}
function renderCalendar(){
  const title = document.getElementById('calTitle');
  const grid = document.getElementById('calGrid');
  if(!grid || !title) return;
  const y = calCursor.getFullYear(), mo = calCursor.getMonth();
  title.textContent = calCursor.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
  grid.innerHTML = '';
  const startDay = new Date(y, mo, 1).getDay();
  const days = new Date(y, mo + 1, 0).getDate();
  const byDay = new Map();
  for(const n of library.notes){
    if(n.deleted) continue;
    const d = new Date(n.updatedAt || n.createdAt || 0);
    if(d.getFullYear() === y && d.getMonth() === mo){
      const arr = byDay.get(d.getDate()) || [];
      arr.push(n); byDay.set(d.getDate(), arr);
    }
  }
  for(let i = 0; i < startDay; i++){
    const e = document.createElement('div');
    e.className = 'cal-day empty';
    grid.appendChild(e);
  }
  const today = new Date();
  for(let d = 1; d <= days; d++){
    const b = document.createElement('button');
    b.className = 'cal-day';
    if(y === today.getFullYear() && mo === today.getMonth() && d === today.getDate()) b.classList.add('today');
    if(calSelected && calSelected.getFullYear() === y && calSelected.getMonth() === mo && calSelected.getDate() === d) b.classList.add('selected');
    const num = document.createElement('span');
    num.textContent = d;
    b.appendChild(num);
    const list = byDay.get(d) || [];
    if(list.length){
      const dots = document.createElement('span');
      dots.className = 'cal-dots';
      for(let k = 0; k < Math.min(3, list.length); k++) dots.appendChild(document.createElement('i'));
      b.appendChild(dots);
    }
    b.addEventListener('click', () => {
      calSelected = new Date(y, mo, d);
      renderCalendar();
      renderCalDayNotes(list);
    });
    grid.appendChild(b);
  }
}
function notesOnDate(dt){
  return library.notes.filter(n => {
    if(n.deleted) return false;
    const d = new Date(n.updatedAt || n.createdAt || 0);
    return d.getFullYear() === dt.getFullYear() && d.getMonth() === dt.getMonth() && d.getDate() === dt.getDate();
  });
}
const navCalendar = document.getElementById('navCalendar');
if(navCalendar) navCalendar.addEventListener('click', () => {
  closeSideNav();
  calCursor = new Date(); calCursor.setDate(1);
  calSelected = new Date();
  renderCalendar();
  renderCalDayNotes(notesOnDate(calSelected));
  const m = document.getElementById('calendarModal');
  if(m) m.hidden = false;
});
const calPrevBtn = document.getElementById('calPrevBtn');
if(calPrevBtn) calPrevBtn.addEventListener('click', () => { calCursor.setMonth(calCursor.getMonth() - 1); renderCalendar(); });
const calNextBtn = document.getElementById('calNextBtn');
if(calNextBtn) calNextBtn.addEventListener('click', () => { calCursor.setMonth(calCursor.getMonth() + 1); renderCalendar(); });
const calTodayBtn = document.getElementById('calTodayBtn');
if(calTodayBtn) calTodayBtn.addEventListener('click', () => {
  calCursor = new Date(); calCursor.setDate(1);
  calSelected = new Date();
  renderCalendar();
  renderCalDayNotes(notesOnDate(calSelected));
});
function closeCalendarModal(){ const m = document.getElementById('calendarModal'); if(m) m.hidden = true; }
const calCloseBtn = document.getElementById('calCloseBtn');
if(calCloseBtn) calCloseBtn.addEventListener('click', closeCalendarModal);
const calBackdrop = document.querySelector('[data-close-calendar]');
if(calBackdrop) calBackdrop.addEventListener('click', closeCalendarModal);

/* ---------------- Real-time collaboration (v2.3.0) ----------------
   Supabase Realtime broadcast + presence. Room = channel `collab-<CODE>`.
   Host (room banane wala) apna note bhejta hai jab koi state maangta hai;
   baaki sab usi note ko apni library me khol kar live sync karte hain.
   Sync model: har commit (stroke/text/delete/undo...) turant broadcast,
   badi cheezein (poori note state / poora page) chunked JSON me bheji
   jaati hain. Live pen preview aur cursor bhi ephemeral stream hote hain.
   LocalStorage hamesha source of truth — offline par app pehle jaisa. */
const COLLAB_DEFAULT_URL = 'https://ycpaaekrspagpjdtjlir.supabase.co';
const COLLAB_DEFAULT_KEY = 'sb_publishable_HwrNNu8gjoPhMV2qpePipg_xT5AqS8d';
const COLLAB_COLORS = ['#ff5d8f', '#ffb020', '#2ee6a8', '#4da3ff', '#b388ff', '#ff7a59', '#59d6ff', '#ffd166'];
function collabLoadCfg(){
  let c = {};
  try{ c = JSON.parse(localStorage.getItem('np_collab_cfg') || '{}'); }catch(e){}
  if(!c.myId) c.myId = uid();
  if(!c.color) c.color = COLLAB_COLORS[[...c.myId].reduce((a, ch) => a + ch.charCodeAt(0), 0) % COLLAB_COLORS.length];
  if(!c.url) c.url = COLLAB_DEFAULT_URL;
  if(!c.key) c.key = COLLAB_DEFAULT_KEY;
  return c;
}
let collabCfg = collabLoadCfg();
function collabSaveCfg(){ try{ localStorage.setItem('np_collab_cfg', JSON.stringify(collabCfg)); }catch(e){} }
let collab = null;
const remoteLiveStrokes = new Map();
const collabChunkBuf = new Map();
const collabMoveSentAt = new Map();
const remoteCursorEls = new Map();
let collabCursorLayer = null;
let collabCursorAt = 0;
let collabLiveRaf = 0;

function collabReady(){ return !!(collab && collab.ready && collab.channel); }
function collabClone(x){ return JSON.parse(JSON.stringify(x)); }
function collabSend(event, payload){
  if(!collabReady()) return;
  try{
    const p = collab.channel.send({ type: 'broadcast', event, payload }, { timeout: 4000 });
    if(p && p.catch) p.catch(() => {});
  }catch(e){}
}
const COLLAB_CHUNK = 60000;
function collabSendChunked(event, payload){
  let str;
  try{ str = JSON.stringify(payload); }catch(e){ return; }
  if(str.length <= COLLAB_CHUNK){ collabSend(event, { whole: payload }); return; }
  const mid = uid(), parts = Math.ceil(str.length / COLLAB_CHUNK);
  for(let i = 0; i < parts; i++) collabSend(event, { mid, i, n: parts, data: str.slice(i * COLLAB_CHUNK, (i + 1) * COLLAB_CHUNK) });
}
function collabOnChunkEvent(p, handler){
  if(!p) return;
  if(p.whole){ handler(p.whole); return; }
  if(!p.mid || typeof p.i !== 'number' || typeof p.data !== 'string') return;
  let buf = collabChunkBuf.get(p.mid);
  if(!buf){
    buf = { parts: new Array(p.n || 0), got: 0 };
    collabChunkBuf.set(p.mid, buf);
    setTimeout(() => collabChunkBuf.delete(p.mid), 60000);
  }
  if(p.i < buf.parts.length && buf.parts[p.i] === undefined){ buf.parts[p.i] = p.data; buf.got++; }
  if(buf.got >= buf.parts.length && buf.parts.length){
    collabChunkBuf.delete(p.mid);
    let obj = null;
    try{ obj = JSON.parse(buf.parts.join('')); }catch(e){}
    if(obj) handler(obj);
  }
}
function collabGenCode(){
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s = '';
  for(let i = 0; i < 8; i++) s += A[Math.floor(Math.random() * A.length)];
  return s;
}
function collabReadCfgFromUI(){
  const nameEl = $('#collabName'), urlEl = $('#collabUrl'), keyEl = $('#collabKey');
  if(nameEl) collabCfg.name = nameEl.value.trim();
  if(urlEl && urlEl.value.trim()) collabCfg.url = urlEl.value.trim();
  if(keyEl && keyEl.value.trim()) collabCfg.key = keyEl.value.trim();
  if(collab && collabCfg.name) collab.name = collabCfg.name;
  collabSaveCfg();
}
function collabFillCfgUI(){
  const nameEl = $('#collabName'), urlEl = $('#collabUrl'), keyEl = $('#collabKey');
  if(nameEl) nameEl.value = collabCfg.name || '';
  if(urlEl) urlEl.value = collabCfg.url || '';
  if(keyEl) keyEl.value = collabCfg.key || '';
}
function collabMembers(){
  if(!collab || !collab.channel) return [];
  let ps = {};
  try{ ps = collab.channel.presenceState() || {}; }catch(e){}
  return Object.keys(ps).map(key => {
    const s = (ps[key] && ps[key][0]) || {};
    return { key, name: s.name || 'Guest', color: s.color || '#888888', host: !!s.host, page: s.page || 0, since: s.since || 0 };
  }).sort((a, b) => ((b.host ? 1 : 0) - (a.host ? 1 : 0)) || (a.since - b.since));
}
async function collabTrackPage(){
  if(!collabReady() || !state) return;
  try{ await collab.channel.track({ name: collab.name, color: collab.color, host: collab.host, page: state.current + 1, since: collab.since }); }catch(e){}
  collabRefreshMembersUI(); collabUpdateBtn();
}

/* ---- note state transfer (join flow) ---- */
function collabSendState(toId){
  if(!collab || !state) return;
  collabSendChunked('state-send', {
    to: toId || null, from: collabCfg.myId,
    note: {
      id: state.id, name: state.name || 'Shared note',
      settings: collabClone(state.settings || {}),
      pages: state.pages.map(p => ({ id: p.id, name: p.name || '', paper: p.paper, objects: collabClone(p.objects || []) }))
    }
  });
}
function collabOnStateRequest(p){
  if(!collab || !p || p.from === collabCfg.myId || !state || state.id !== collab.noteId) return;
  if(collab.host){ collabSendState(p.from); return; }
  /* host na ho (host chala gaya ho) toh sabse purana member bhejega */
  setTimeout(() => {
    if(!collab || collab.host || !state || state.id !== collab.noteId) return;
    const members = collabMembers();
    if(members.some(m => m.host)) return;
    const earliest = members.slice().sort((a, b) => (a.since || 0) - (b.since || 0))[0];
    if(earliest && earliest.key === collabCfg.myId) collabSendState(p.from);
  }, 600 + Math.random() * 600);
}
function collabAdoptState(snap){
  if(!collab || !snap || !snap.id) return;
  let note = library.notes.find(n => n.id === snap.id && !n.deleted);
  if(!note){
    note = blankNote('handwritten', {
      name: snap.name || 'Shared note',
      pages: (snap.pages && snap.pages.length) ? collabClone(snap.pages) : undefined,
      settings: snap.settings || {}
    });
    note.id = snap.id;
    note.shared = true;
    library.notes.unshift(note);
  } else {
    if(snap.name) note.name = snap.name;
    note.shared = true;
    if(snap.pages && snap.pages.length) note.pages = collabClone(snap.pages);
  }
  note.current = Math.min(note.current || 0, Math.max(0, note.pages.length - 1));
  collab.noteId = note.id;
  collab.gotState = true;
  if(collab.giveUpTimer){ clearTimeout(collab.giveUpTimer); collab.giveUpTimer = null; }
  persistLibrary();
  if(!state || state.id !== note.id) openNote(note.id);
  else { redrawPaper(); redrawInk(); renderPageList(); }
  toast('Saath wali note khul gayi: ' + note.name);
  collabRefreshUI();
}

/* ---- outbound sync (har commit yahan se guzarta hai) ---- */
function collabSyncAction(a, forward){
  if(!collabReady() || !a || !state || collab.applying) return;
  if(state.id !== collab.noteId) return;
  const base = { noteId: collab.noteId, pageId: a.pageId };
  if(a.kind === 'add'){
    collabMoveSentAt.delete(a.obj && a.obj.id);
    collabSendChunked('obj-add', { ...base, obj: a.obj, index: a.index, add: forward });
  } else if(a.kind === 'addMany'){
    (a.items || []).forEach(it => collabMoveSentAt.delete(it.obj && it.obj.id));
    collabSendChunked('obj-add-many', { ...base, items: a.items, add: forward });
  } else if(a.kind === 'remove'){
    collabSendChunked('obj-del', { ...base, ids: (a.items || []).map(it => it.obj && it.obj.id), items: a.items, add: forward });
  } else if(a.kind === 'text-edit'){
    collabSendChunked('obj-upsert', { ...base, obj: a.obj });
  } else {
    collabSyncPage(a.pageId);
  }
}
function collabSyncPage(pageId){
  if(!collabReady() || !state || collab.applying || !pageId) return;
  const c = collab;
  clearTimeout(c.pageTimers[pageId]);
  c.pageTimers[pageId] = setTimeout(() => {
    if(!collab || collab !== c || collab.applying || !state) return;
    const pg = state.pages.find(x => x.id === pageId); if(!pg) return;
    collabSendChunked('page-objects', { noteId: collab.noteId, pageId, paper: pg.paper, objects: pg.objects });
  }, 200);
}
function collabSyncStructure(){
  if(!collabReady() || !state || collab.applying) return;
  collabSend('structure', {
    noteId: collab.noteId, name: state.name || '',
    pages: state.pages.map(p => ({ id: p.id, name: p.name || '', paper: p.paper }))
  });
}
function collabSyncAllPages(){
  if(!collabReady() || !state) return;
  collabSyncStructure();
  state.pages.forEach(p => collabSyncPage(p.id));
}
function collabLiveStroke(){
  if(!collabReady() || !activeStroke || !PEN_TOOLS.includes(activeStroke.tool) || !state) return;
  const now = Date.now();
  const st = collabMoveSentAt.get(activeStroke.id) || { at: 0, sent: 0 };
  if(now - st.at < 70) return;
  const pts = activeStroke.points;
  if(pts.length - st.sent < 1) return;
  const slice = pts.slice(st.sent);
  st.sent = pts.length; st.at = now;
  collabMoveSentAt.set(activeStroke.id, st);
  collabSend('stroke-live', {
    noteId: collab.noteId, pageId: curPage().id, id: activeStroke.id,
    tool: activeStroke.tool, color: activeStroke.color, size: activeStroke.size,
    smooth: activeStroke.smooth, points: slice
  });
}
function collabCursorSend(e){
  if(!collabReady() || !state) return;
  const now = Date.now();
  if(now - collabCursorAt < 120) return;
  collabCursorAt = now;
  const pos = screenToPage(e.clientX, e.clientY);
  if(pos.x < 0 || pos.y < 0 || pos.x > PAGE_W || pos.y > PAGE_H) return;
  collabSend('cursor', {
    noteId: collab.noteId, from: collabCfg.myId, pageId: curPage().id,
    x: Math.round(pos.x), y: Math.round(pos.y), name: collab.name, color: collab.color
  });
}

/* ---- inbound sync ---- */
function collabPageById(pageId){ return state ? state.pages.find(p => p.id === pageId) : null; }
function collabBeginApply(){ if(collab) collab.applying = true; }
function collabEndApply(pageId){
  if(collab) collab.applying = false;
  if(state && pageId && curPage() && curPage().id === pageId) redrawInk();
  renderPageListSoon();
  scheduleSave();
}
function collabOnObjAdd(p){
  if(!collab || !state || p.noteId !== collab.noteId) return;
  const pg = collabPageById(p.pageId); if(!pg) return;
  collabBeginApply();
  const obj = collabClone(p.obj);
  const ex = pg.objects.findIndex(o => o.id === obj.id);
  if(p.add){
    if(ex === -1) pg.objects.splice(Math.min(typeof p.index === 'number' ? p.index : pg.objects.length, pg.objects.length), 0, obj);
    else pg.objects[ex] = obj;
    remoteLiveStrokes.delete(obj.id);
  } else if(ex > -1) pg.objects.splice(ex, 1);
  collabEndApply(pg.id);
}
function collabOnObjAddMany(p){
  if(!collab || !state || p.noteId !== collab.noteId) return;
  const pg = collabPageById(p.pageId); if(!pg) return;
  collabBeginApply();
  const items = (p.items || []).slice().sort((x, y) => x.index - y.index);
  if(p.add){
    items.forEach(it => {
      const obj = collabClone(it.obj);
      const ex = pg.objects.findIndex(o => o.id === obj.id);
      if(ex === -1) pg.objects.splice(Math.min(it.index, pg.objects.length), 0, obj); else pg.objects[ex] = obj;
      remoteLiveStrokes.delete(obj.id);
    });
  } else {
    const ids = new Set(items.map(it => it.obj && it.obj.id));
    pg.objects = pg.objects.filter(o => !ids.has(o.id));
  }
  collabEndApply(pg.id);
}
function collabOnObjDel(p){
  if(!collab || !state || p.noteId !== collab.noteId) return;
  const pg = collabPageById(p.pageId); if(!pg) return;
  collabBeginApply();
  if(p.add){
    const ids = new Set(p.ids || (p.items || []).map(it => it.obj && it.obj.id));
    pg.objects = pg.objects.filter(o => !ids.has(o.id));
  } else {
    const items = (p.items || []).slice().sort((x, y) => x.index - y.index);
    items.forEach(it => {
      const obj = collabClone(it.obj);
      if(!pg.objects.find(o => o.id === obj.id)) pg.objects.splice(Math.min(it.index, pg.objects.length), 0, obj);
    });
  }
  collabEndApply(pg.id);
}
function collabOnObjUpsert(p){
  if(!collab || !state || p.noteId !== collab.noteId) return;
  const pg = collabPageById(p.pageId); if(!pg) return;
  collabBeginApply();
  const obj = collabClone(p.obj);
  const ex = pg.objects.findIndex(o => o.id === obj.id);
  if(ex === -1) pg.objects.push(obj); else pg.objects[ex] = obj;
  if(obj.type === 'text') measureText(obj);
  collabEndApply(pg.id);
}
function collabOnPageObjects(p){
  if(!collab || !state || p.noteId !== collab.noteId) return;
  const pg = collabPageById(p.pageId); if(!pg) return;
  collabBeginApply();
  pg.objects = collabClone(p.objects || []);
  if(p.paper) pg.paper = p.paper;
  for(const [id, l] of remoteLiveStrokes){ if(l.pageId === pg.id) remoteLiveStrokes.delete(id); }
  collabEndApply(pg.id);
}
function collabOnStructure(p){
  if(!collab || !state || p.noteId !== collab.noteId) return;
  collabBeginApply();
  if(p.name && p.name !== state.name){
    state.name = p.name;
    const t = $('#notebookTitle');
    if(t && document.activeElement !== t) t.value = p.name;
    document.title = p.name + ' — NotePad Pro';
  }
  const incoming = p.pages || [];
  if(incoming.length){
    incoming.forEach((meta, i) => {
      if(!state.pages.find(x => x.id === meta.id)){
        state.pages.splice(Math.min(i, state.pages.length), 0, { id: meta.id, name: meta.name || ('Page ' + (i + 1)), paper: meta.paper || 'lined', objects: [] });
      }
    });
    const keep = new Set(incoming.map(x => x.id));
    state.pages = state.pages.filter(x => keep.has(x.id));
    if(state.current >= state.pages.length) state.current = Math.max(0, state.pages.length - 1);
    incoming.forEach(meta => { const pg = collabPageById(meta.id); if(pg && meta.paper) pg.paper = meta.paper; });
  }
  collabEndApply(curPage() ? curPage().id : null);
  renderPageListSoon();
}
function collabOnLive(p){
  if(!collab || !state || p.noteId !== collab.noteId || !p.id) return;
  let l = remoteLiveStrokes.get(p.id);
  if(!l){
    l = { pageId: p.pageId, obj: { type: 'stroke', id: p.id, tool: p.tool, color: p.color, size: p.size, smooth: p.smooth !== false, points: [] } };
    remoteLiveStrokes.set(p.id, l);
  }
  if(Array.isArray(p.points) && p.points.length) l.obj.points = l.obj.points.concat(p.points);
  if(curPage() && l.pageId === curPage().id && !collabLiveRaf){
    collabLiveRaf = requestAnimationFrame(() => { collabLiveRaf = 0; if(state) redrawInk(); });
  }
}
function collabDrawRemoteLive(){
  if(!remoteLiveStrokes.size || !state || !curPage()) return;
  const pid = curPage().id;
  for(const l of remoteLiveStrokes.values()){
    if(l.pageId !== pid) continue;
    try{ drawStroke(inkCtx, l.obj); }catch(e){}
  }
}
function collabEnsureCursorLayer(){
  if(collabCursorLayer) return collabCursorLayer;
  collabCursorLayer = document.createElement('div');
  collabCursorLayer.id = 'remoteCursors';
  pageStack.appendChild(collabCursorLayer);
  return collabCursorLayer;
}
function collabOnCursor(p){
  if(!collab || !state || p.noteId !== collab.noteId || !p.from) return;
  const layer = collabEnsureCursorLayer();
  let rec = remoteCursorEls.get(p.from);
  if(!rec){
    const el = document.createElement('div');
    el.className = 'remote-cursor';
    el.innerHTML = '<div class="rc-dot"></div><div class="rc-name"></div>';
    layer.appendChild(el);
    rec = { el, dotEl: el.querySelector('.rc-dot'), nameEl: el.querySelector('.rc-name'), pageId: p.pageId, at: Date.now() };
    remoteCursorEls.set(p.from, rec);
  }
  rec.pageId = p.pageId; rec.at = Date.now();
  rec.el.style.transform = 'translate(' + p.x + 'px, ' + p.y + 'px)';
  rec.el.style.opacity = (curPage() && p.pageId === curPage().id) ? '1' : '0';
  rec.nameEl.textContent = p.name || '';
  rec.nameEl.style.background = p.color || '#888888';
  rec.dotEl.style.background = p.color || '#888888';
}
function collabCursorSweep(){
  const now = Date.now();
  for(const rec of remoteCursorEls.values()){
    const fresh = now - rec.at < 3000;
    rec.el.style.opacity = (fresh && state && curPage() && rec.pageId === curPage().id) ? '1' : '0';
  }
}

/* ---- session ---- */
function collabStart(code, host){
  code = (code || '').trim().toUpperCase();
  if(!state){ toast('Pehle koi note kholo, phir collab karo'); return; }
  if(!code){ toast('Pehle room code daalo ya naya room banao'); return; }
  if(typeof SupabaseRealtime === 'undefined' || !SupabaseRealtime.RealtimeClient){
    toast('Collab engine load nahi hua — internet se app ek baar kholo'); return;
  }
  collabReadCfgFromUI();
  if(!collabCfg.url || !collabCfg.key){ toast('Supabase URL/key settings me daalo'); return; }
  collabStop();
  let client, channel;
  try{
    client = new SupabaseRealtime.RealtimeClient(collabCfg.url.replace(/\/+$/, ''), { params: { apikey: collabCfg.key } });
    channel = client.channel('collab-' + code, {
      config: { broadcast: { self: false, ack: false }, presence: { key: collabCfg.myId } }
    });
  }catch(e){
    toast('Collab shuru nahi ho paya — settings check karo');
    return;
  }
  collab = {
    client, channel, code, host: !!host, ready: false, applying: false, gotState: !!host,
    noteId: state.id, name: collabCfg.name || 'Guest', color: collabCfg.color,
    since: Date.now(), pageTimers: {}, retryTimer: null, giveUpTimer: null, connectTimer: null, errToastAt: 0
  };
  channel.on('broadcast', { event: 'state-request' }, ({ payload }) => collabOnStateRequest(payload));
  channel.on('broadcast', { event: 'state-send' }, ({ payload }) => collabOnChunkEvent(payload, p => {
    if(p && (!p.to || p.to === collabCfg.myId)) collabAdoptState(p.note);
  }));
  channel.on('broadcast', { event: 'page-objects' }, ({ payload }) => collabOnChunkEvent(payload, collabOnPageObjects));
  channel.on('broadcast', { event: 'obj-add' }, ({ payload }) => collabOnChunkEvent(payload, collabOnObjAdd));
  channel.on('broadcast', { event: 'obj-add-many' }, ({ payload }) => collabOnChunkEvent(payload, collabOnObjAddMany));
  channel.on('broadcast', { event: 'obj-del' }, ({ payload }) => collabOnChunkEvent(payload, collabOnObjDel));
  channel.on('broadcast', { event: 'obj-upsert' }, ({ payload }) => collabOnChunkEvent(payload, collabOnObjUpsert));
  channel.on('broadcast', { event: 'structure' }, ({ payload }) => collabOnStructure(payload));
  channel.on('broadcast', { event: 'stroke-live' }, ({ payload }) => collabOnLive(payload));
  channel.on('broadcast', { event: 'cursor' }, ({ payload }) => collabOnCursor(payload));
  channel.on('presence', { event: 'sync' }, () => { collabRefreshMembersUI(); collabUpdateBtn(); });
  collab.connectTimer = setTimeout(() => {
    if(collab && !collab.ready){ toast('Room se connect nahi hua — internet check karo'); collabStop(); }
  }, 12000);
  channel.subscribe(status => {
    if(!collab) return;
    if(status === 'SUBSCRIBED'){
      collab.ready = true;
      if(collab.connectTimer){ clearTimeout(collab.connectTimer); collab.connectTimer = null; }
      const b = $('#collabBtn'); if(b) b.classList.add('live');
      collabTrackPage();
      if(collab.host){
        toast('Room taiyaar hai — code share karo: ' + collab.code);
      } else {
        collabSend('state-request', { from: collabCfg.myId, name: collab.name });
        collab.retryTimer = setTimeout(() => {
          if(collab && !collab.gotState) collabSend('state-request', { from: collabCfg.myId, name: collab.name });
        }, 2500);
        collab.giveUpTimer = setTimeout(() => {
          if(collab && !collab.gotState) toast('Host abhi online nahi mila — host ke note kholne par state milega');
        }, 8000);
      }
      collabRefreshUI();
    } else if(status === 'CHANNEL_ERROR' || status === 'TIMED_OUT'){
      const now = Date.now();
      if(now - (collab.errToastAt || 0) > 8000){
        collab.errToastAt = now;
        toast('Collab connect issue — retry ho raha hai, internet check karo');
      }
    }
  });
  collabRefreshUI();
}
function collabStop(){
  if(!collab) return;
  const c = collab;
  collab = null;
  [c.retryTimer, c.giveUpTimer, c.connectTimer].forEach(t => { if(t) clearTimeout(t); });
  Object.values(c.pageTimers || {}).forEach(t => clearTimeout(t));
  remoteLiveStrokes.clear();
  collabMoveSentAt.clear();
  collabChunkBuf.clear();
  for(const rec of remoteCursorEls.values()){ try{ rec.el.remove(); }catch(e){} }
  remoteCursorEls.clear();
  try{ const p = c.channel && c.channel.unsubscribe(); if(p && p.catch) p.catch(() => {}); }catch(e){}
  try{ if(c.client && c.client.removeAllChannels) c.client.removeAllChannels(); }catch(e){}
  try{ if(c.client && c.client.disconnect) c.client.disconnect(); }catch(e){}
  const b = $('#collabBtn'); if(b) b.classList.remove('live');
  collabRefreshUI();
}

/* ---- UI ---- */
function collabRefreshUI(){
  const m = $('#collabModal');
  if(!m) return;
  const status = $('#collabStatus'), setup = $('#collabSetup'), live = $('#collabLive');
  if(collab){
    status.textContent = collab.ready
      ? ('Live ho — room ' + collab.code + ' · ' + (collab.host ? 'tum host ho' : 'host ke saath jude ho'))
      : ('Room ' + collab.code + ' se connect ho raha hai…');
    if(setup) setup.hidden = true;
    if(live) live.hidden = false;
    const codeEl = $('#collabCodeNow');
    if(codeEl) codeEl.textContent = collab.code;
  } else {
    status.textContent = 'Abhi koi live session nahi hai. Room banao ya kisi ke code se join karo.';
    if(setup) setup.hidden = false;
    if(live) live.hidden = true;
  }
  collabRefreshMembersUI();
  collabUpdateBtn();
}
function collabRefreshMembersUI(){
  const ul = $('#collabMembers');
  if(!ul) return;
  ul.innerHTML = '';
  const members = collabMembers();
  if(!members.length){
    const li = document.createElement('li');
    li.className = 'collab-none';
    li.textContent = 'Koi online nahi (abhi)';
    ul.appendChild(li);
    return;
  }
  members.forEach(mem => {
    const li = document.createElement('li');
    const dot = document.createElement('span');
    dot.className = 'member-dot';
    dot.style.background = mem.color;
    const nm = document.createElement('span');
    nm.textContent = mem.name + (mem.key === collabCfg.myId ? ' (tum)' : '') + (mem.host ? ' ★ host' : '');
    const pg = document.createElement('span');
    pg.className = 'member-page';
    pg.textContent = 'page ' + (mem.page || 1);
    li.append(dot, nm, pg);
    ul.appendChild(li);
  });
}
function collabUpdateBtn(){
  const b = $('#collabBtn');
  if(!b) return;
  const n = collabMembers().length;
  b.title = collab ? ('Live collaboration — room ' + collab.code + ' · ' + n + ' online') : 'Saath me likho — real-time collaboration';
}
(function initCollab(){
  collabEnsureCursorLayer();
  setInterval(collabCursorSweep, 1500);
  const btn = $('#collabBtn');
  if(btn) btn.addEventListener('click', () => {
    collabFillCfgUI();
    collabRefreshUI();
    const m = $('#collabModal');
    if(m) m.hidden = false;
  });
  const backdrop = document.querySelector('[data-close-collab]');
  if(backdrop) backdrop.addEventListener('click', () => {
    const m = $('#collabModal');
    if(m) m.hidden = true;
  });
  const createBtn = $('#collabCreateBtn');
  if(createBtn) createBtn.addEventListener('click', () => { collabReadCfgFromUI(); collabStart(collabGenCode(), true); });
  const joinBtn = $('#collabJoinBtn');
  if(joinBtn) joinBtn.addEventListener('click', () => { collabReadCfgFromUI(); const ci = $('#collabCodeInput'); collabStart(ci ? ci.value : '', false); });
  const leaveBtn = $('#collabLeaveBtn');
  if(leaveBtn) leaveBtn.addEventListener('click', () => { collabStop(); toast('Collab session band ho gaya'); });
  const copyBtn = $('#collabCopyBtn');
  if(copyBtn) copyBtn.addEventListener('click', async () => {
    if(!collab) return;
    try{
      await navigator.clipboard.writeText('NotePad Pro room code: ' + collab.code);
      toast('Code copy ho gaya — doston ko bhej do');
    }catch(e){
      toast('Code: ' + collab.code);
    }
  });
  const nameEl = $('#collabName');
  if(nameEl) nameEl.addEventListener('change', () => {
    collabReadCfgFromUI();
    if(collabReady() && collabCfg.name){ collab.name = collabCfg.name; collabTrackPage(); }
  });
  const titleEl = $('#notebookTitle');
  if(titleEl){
    let t = null;
    titleEl.addEventListener('input', () => {
      clearTimeout(t);
      t = setTimeout(() => collabSyncStructure(), 700);
    });
  }
})();

function renderFolders(){
  const list = $('#folderList'); if(!list) return;
  list.innerHTML = '';
  const mk = (label, active, count, onclick, sub, folderObj) => {
    const b = document.createElement('button');
    b.className = 'folder-item' + (active ? ' active' : '') + (sub ? ' sub' : '');
    b.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/></svg>';
    const s = document.createElement('span'); s.textContent = label; b.appendChild(s);
    const c = document.createElement('span'); c.className = 'f-count'; c.textContent = count; b.appendChild(c);
    if(folderObj){
      const kb = document.createElement('button');
      kb.className = 'folder-kebab';
      kb.type = 'button';
      kb.textContent = '⋯';
      kb.title = 'Folder options';
      kb.setAttribute('aria-label', 'Folder options: ' + label);
      kb.addEventListener('click', e => { e.stopPropagation(); openFolderMenu(folderObj, kb); });
      b.appendChild(kb);
    }
    b.addEventListener('click', onclick);
    list.appendChild(b);
  };
  const liveCount = pred => library.notes.filter(n => !n.deleted && !n.archived && pred(n)).length;
  const countFor = fid => {
    const ids = new Set([fid]);
    library.folders.filter(x => x.parent === fid).forEach(x => ids.add(x.id));
    return liveCount(n => ids.has(n.folder));
  };
  const pick = f => () => { homeFolder = homeFolder === f.id ? null : f.id; setHomeScreen('notes'); renderFolders(); renderNotes(); };
  mk('All notes', !homeFolder, liveCount(() => true), ()=>{ homeFolder = null; setHomeScreen('notes'); renderFolders(); renderNotes(); });
  for(const f of library.folders){
    if(f.parent) continue;
    mk(f.name, homeFolder === f.id, countFor(f.id), pick(f), false, f);
    for(const sub of library.folders.filter(x => x.parent === f.id))
      mk(sub.name, homeFolder === sub.id, countFor(sub.id), pick(sub), true, sub);
  }
  for(const f of library.folders){
    if(f.parent && !library.folders.some(x => x.id === f.parent))
      mk(f.name, homeFolder === f.id, countFor(f.id), pick(f), true, f);
  }
}

let folderMenuFolder = null, folderMenuDeleteArmed = false, folderEditId = null;
function closeFolderMenu(){
  const m = $('#folderMenu'); if(m) m.hidden = true;
  folderMenuDeleteArmed = false;
}
function openFolderMenu(folder, anchorEl){
  const m = $('#folderMenu'); if(!m || !folder) return;
  folderMenuFolder = folder;
  folderMenuDeleteArmed = false;
  m.innerHTML = '';
  const item = (txt, cls, fn) => {
    const b = document.createElement('button');
    b.className = 'ncm-item' + (cls ? ' ' + cls : '');
    b.type = 'button';
    b.textContent = txt;
    b.addEventListener('click', ev => { ev.stopPropagation(); fn(b); });
    m.appendChild(b);
    return b;
  };
  item('Rename', '', () => { closeFolderMenu(); openFolderModal('folder-edit', folder); });
  if(!folder.parent) item('New sub-folder', '', () => { closeFolderMenu(); openFolderModal('folder-sub', folder); });
  item('Delete folder', 'danger', b => {
    if(!folderMenuDeleteArmed){
      folderMenuDeleteArmed = true;
      b.classList.add('danger-confirm');
      b.textContent = 'Pakka? Phir tap karo — notes bahar aa jayenge';
      setTimeout(() => { folderMenuDeleteArmed = false; }, 3000);
      return;
    }
    closeFolderMenu();
    deleteFolder(folder);
  });
  m.hidden = false;
  const r = anchorEl.getBoundingClientRect();
  const mw = 240;
  m.style.left = Math.max(8, Math.min(r.left, window.innerWidth - mw - 8)) + 'px';
  m.style.top = (r.bottom + 6) + 'px';
  if(r.bottom + 180 > window.innerHeight) m.style.top = Math.max(8, r.top - 180) + 'px';
}
function deleteFolder(folder){
  let moved = 0;
  library.notes.forEach(n => { if(n.folder === folder.id){ n.folder = null; moved++; } });
  library.folders.forEach(f => { if(f.parent === folder.id) f.parent = null; });
  library.folders = library.folders.filter(f => f.id !== folder.id);
  if(homeFolder === folder.id) homeFolder = null;
  if(folderEditId === folder.id) folderEditId = null;
  persistLibrary();
  renderFolders(); renderNotes();
  toast('Folder delete ho gaya — ' + moved + ' note' + (moved === 1 ? '' : 's') + ' bahar aa gayi, sub-folders top-level ho gaye');
}
document.addEventListener('click', e => {
  const m = $('#folderMenu');
  if(m && !m.hidden && !m.contains(e.target)) closeFolderMenu();
});
window.addEventListener('resize', closeFolderMenu);

/* ---------- Screen flow ---------- */
function syncFavShareButtons(){
  if(!state) return;
  $('#favoriteBtn').classList.toggle('on', !!state.favorite);
  $('#shareBtn').classList.toggle('on', !!state.shared);
}
function enterEditor(){
  document.body.dataset.screen = 'editor';
  document.body.classList.remove('tools-hidden','focus');
  $('#showToolbarBtn').hidden = true;
  if(window.innerWidth <= 900) document.body.classList.remove('panel-open');
  else document.body.classList.remove('panel-hidden');
  homeView.hidden = true; editorView.hidden = false;
  $('#notebookTitle').value = state.name || '';
  document.title = `${state.name || 'Notebook'} — NotePad Pro`;
  const s = state.settings;
  $('#palmToggle').checked = !!s.palm;
  $('#stylusOnlyToggle').checked = !!s.stylusOnly;
  $('#smoothToggle').checked = !!s.smooth;
  const fsT = $('#fsToggle'); if(fsT) fsT.checked = fsEnabled();
  syncShapeFillBtn();
  const asT = $('#autoShapeToggle'); if(asT) asT.checked = s.autoShapes !== false;
  syncTextFontSelect();
  syncStampQuick();
  syncPressureUI();
  setTool(s.tool || 'pen');
  setColor(s.color || '#f5f5f5');
  setSize(s.size || 7);
  stage.dataset.tool = s.tool || 'pen';
  updateNoteTimestamp();
  syncFavShareButtons();
  undoStack = []; redoStack = []; syncHistoryButtons();
  clearSelection();
  $('#moreMenu').hidden = true; $('#sourceMenu').hidden = true;
  const aa = $('#askAnswer'); aa.hidden = true; aa.innerHTML = '';
  redrawPaper(); redrawInk();
  renderPageList(); renderRecordings(); renderSources();
  setSaveStatus(false);
  requestAnimationFrame(()=> fitPage());
  enterImmersive();
}
function openNote(id){
  const note = library.notes.find(n => n.id === id);
  if(!note || note.deleted) return;
  if(collab && collab.noteId && collab.noteId !== id) collabStop();
  if(editingEl) closeTextEditor(false);
  state = note;
  library.activeId = id;
  repairOverflowingText(note);
  snapshotNoteIfChanged(note);
  persistLibrary();
  refreshNoteStats();
  enterEditor();
}
function exitToHome(){
  collabStop();
  if(editingEl) closeTextEditor(false);
  stopVoiceCommands();
  flushSave();
  if(!fsEnabled()) exitImmersive();   // bars stay hidden on Home when full screen is on
  editorView.hidden = true; homeView.hidden = false;
  document.body.dataset.screen = 'home';
  document.body.classList.remove('focus','tools-hidden','panel-open');
  $('#showToolbarBtn').hidden = true;
  document.body.classList.remove('nav-open'); $('#sideScrim').hidden = true;
  document.title = 'NotePad Pro — Handwrite notes';
  setHomeScreen('notes');
  renderFolders(); renderNotes();
}
function deleteCurrentNote(){
  if(!state) return;
  if(editingEl) closeTextEditor(false);
  state.deleted = true;
  library.activeId = (library.notes.find(n => n !== state && !n.deleted) || {}).id || null;
  persistLibrary();
  toast('Note moved to Bin');
  exitToHome();
}
function createAndOpen(note, after){
  library.notes.unshift(note);
  library.activeId = note.id;
  state = note;
  persistLibrary();
  enterEditor();
  if(after) after();
}
$('#backBtn').addEventListener('click', exitToHome);

/* ---------- Home wiring ---------- */
document.querySelectorAll('.home-tab').forEach(b => b.addEventListener('click', ()=>{
  homeTab = b.dataset.tab;
  document.querySelectorAll('.home-tab').forEach(x => x.classList.toggle('active', x === b));
  renderNotes();
}));
const sortMenu = $('#sortMenu');
$('#sortBtn').addEventListener('click', e => { e.stopPropagation(); sortMenu.hidden = !sortMenu.hidden; });
const SORT_LABELS = { modified: 'Last modified', created: 'Date created', title: 'Title A–Z', 'title-desc': 'Title Z–A' };
$('#sortLabel').textContent = SORT_LABELS[homeSort] || 'Last modified';
sortMenu.querySelectorAll('button').forEach(b => b.addEventListener('click', ()=>{
  homeSort = b.dataset.sort;
  $('#sortLabel').textContent = SORT_LABELS[homeSort] || b.textContent;
  try{ localStorage.setItem('np_homeSort', homeSort); }catch(e){}
  sortMenu.hidden = true;
  renderNotes();
}));
$('#viewToggleBtn').addEventListener('click', ()=>{ homeListMode = !homeListMode; renderNotes(); });
$('#homeSearchBtn').addEventListener('click', ()=>{
  const wrap = $('#homeSearchWrap');
  wrap.hidden = !wrap.hidden;
  if(!wrap.hidden) $('#homeSearchInput').focus();
  else { homeQuery = ''; $('#homeSearchInput').value = ''; renderNotes(); }
});
$('#homeSearchInput').addEventListener('input', e =>{ homeQuery = e.target.value.trim().toLowerCase(); renderNotes(); });
$('#avatarBtn').addEventListener('click', ()=> toast('Local profile — your notes never leave this device'));
function closeSideNav(){ document.body.classList.remove('nav-open'); $('#sideScrim').hidden = true; }
$('#sideMenuBtn').addEventListener('click', ()=>{ document.body.classList.add('nav-open'); $('#sideScrim').hidden = false; });
$('#sideScrim').addEventListener('click', closeSideNav);
$('#sideCollapse').addEventListener('click', ()=>{
  if(window.innerWidth <= 760){ closeSideNav(); return; }
  document.body.classList.toggle('side-collapsed');
});
$('#navHome').addEventListener('click', ()=>{
  homeTab = 'all'; homeFolder = null; homeQuery = '';
  $('#homeSearchInput').value = ''; $('#homeSearchWrap').hidden = true;
  document.querySelectorAll('.home-tab').forEach(x => x.classList.toggle('active', x.dataset.tab === 'all'));
  setHomeScreen('notes');
  closeSideNav(); renderFolders(); renderNotes();
});
$('#navAsk').addEventListener('click', ()=>{
  homeTab = 'all';
  document.querySelectorAll('.home-tab').forEach(x => x.classList.toggle('active', x.dataset.tab === 'all'));
  setHomeScreen('notes');
  const wrap = $('#homeSearchWrap');
  wrap.hidden = false;
  const inp = $('#homeSearchInput'); inp.placeholder = 'Ask your notes…'; inp.focus();
  closeSideNav(); renderNotes();
});
$('#navDiscover').addEventListener('click', ()=>{ setHomeScreen('notes'); closeSideNav(); $('#helpModal').hidden = false; });

/* ---------- Create sheet & actions ---------- */
const createSheet = $('#createSheet');
function openSheet(){ createSheet.hidden = false; }
function closeSheet(){ createSheet.hidden = true; }
$('#homeFab').addEventListener('click', openSheet);
$('#sheetClose').addEventListener('click', closeSheet);
createSheet.querySelector('[data-close-sheet]').addEventListener('click', closeSheet);

function openTypeEditor(){
  if(!state) return;
  const o = { type:'text', id:uid(), x:92, y:200, text:'', fontSize:40, color:'#232946',
              fontFamily:'Inter, sans-serif', w:600, h:48 };
  curPage().objects.push(o);
  openTextEditor(o, true);
}
function textObj(x, y, text, fontSize, color, fontFamily){
  return { type:'text', id:uid(), x, y, text, fontSize, color, fontFamily: fontFamily || 'Inter, sans-serif', w:700, h:fontSize*1.2 };
}
/* ---------------- Page templates (Cornell / Timetable / Planner) ---------------- */
function tplTextObj(x, y, text, fontSize, color){
  const fs = fontSize || 34;
  return { type: 'text', id: uid(), x, y, text, fontSize: fs, color: color || '#232946', w: 600, h: fs * 1.2 };
}
function tplLineObj(x1, y1, x2, y2){
  return { type: 'stroke', id: uid(), tool: 'line', color: '#8fa3c8', size: 2, smooth: false,
    points: [{ x: x1, y: y1, p: 0, tiltX: 0, tiltY: 0 }, { x: x2, y: y2, p: 0, tiltX: 0, tiltY: 0 }] };
}
function templatePageObjects(kind){
  const objs = [];
  const navy = '#232946', gray = '#7d8aa5';
  if(kind === 'cornell'){
    objs.push(tplTextObj(80, 122, 'Topic:  ', 52, navy));
    objs.push(tplLineObj(80, 196, 1160, 196));
    objs.push(tplLineObj(370, 196, 370, 1420));
    objs.push(tplLineObj(80, 1420, 1160, 1420));
    objs.push(tplLineObj(80, 1640, 1160, 1640));
    objs.push(tplTextObj(100, 256, 'CUES', 30, gray));
    objs.push(tplTextObj(402, 256, 'NOTES', 30, gray));
    objs.push(tplTextObj(100, 1504, 'Summary', 32, gray));
  } else if(kind === 'timetable'){
    const x0 = 80, x1 = 1160, y0 = 230, rowH = 142, rows = 8, timeW = 170;
    const dayW = (x1 - x0 - timeW) / 6;
    objs.push(tplTextObj(80, 122, 'Weekly Timetable', 52, navy));
    const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    days.forEach((d, i) => objs.push(tplTextObj(x0 + timeW + i * dayW + 16, y0 + 54, d, 34, navy)));
    const times = ['8:00', '9:00', '10:00', '11:00', '12:00', '1:00', '2:00', '3:00'];
    times.forEach((t, r) => objs.push(tplTextObj(x0 + 16, y0 + rowH + r * rowH + 52, t, 28, gray)));
    for(let i = 0; i <= 6; i++){
      const x = Math.round(x0 + timeW + i * dayW);
      objs.push(tplLineObj(x, y0, x, y0 + rowH * (rows + 1)));
    }
    objs.push(tplLineObj(x0, y0, x0, y0 + rowH * (rows + 1)));
    for(let r = 0; r <= rows + 1; r++){
      const y = y0 + r * rowH;
      objs.push(tplLineObj(x0, y, x1, y));
    }
  } else {
    objs.push(tplTextObj(80, 122, 'Weekly Planner', 52, navy));
    objs.push(tplTextObj(80, 196, 'Goals this week:', 34, gray));
    const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
    const y0 = 300, bandH = 192;
    objs.push(tplLineObj(340, y0, 340, y0 + bandH * 7));
    days.forEach((d, i) => {
      const y = y0 + i * bandH;
      objs.push(tplTextObj(100, y + 58, d, 34, navy));
      objs.push(tplLineObj(80, y, 1160, y));
    });
    objs.push(tplLineObj(80, y0 + bandH * 7, 1160, y0 + bandH * 7));
  }
  if(['meeting', 'journal', 'todo', 'study', 'budget'].includes(kind)){
    const texts = {
      meeting: '# Meeting Notes\n\nDate: \n\n## Agenda\n- \n- \n\n## Notes\n\n\n## Decisions\n- [ ] \n\n## Action Items\n- [ ] ',
      journal: '# Aaj ka Din\n\n## Mood\n\n## Aaj kya hua\n\n\n## Kal ke liye\n- [ ] ',
      todo: '# To-Do List\n\n## Aaj\n- [ ] \n- [ ] \n- [ ] \n\n## Baad me\n- [ ] \n\n## Ho gaya\n- [x] ',
      study: '# Study Notes\n\n## Topic: \n\n### Important Points\n- \n\n## Formulae / Yaad rakhna\n\n\n## Doubts\n- [ ] ',
      budget: '# Budget Tracker\n\n## Income\n- Salary: \n\n## Kharcha\n- [ ] Rent: \n- [ ] Khana: \n- [ ] Travel: \n\n## Total bacha: '
    };
    objs.push({ type: 'text', id: uid(), x: 80, y: 150, text: texts[kind], fontSize: 36, color: navy, fontFamily: 'Inter, sans-serif', w: 900, h: 200 });
  }
  return objs;
}
function createTemplateNote(kind){
  const names = { cornell: 'Cornell Notes', timetable: 'Weekly Timetable', planner: 'Weekly Planner', meeting: 'Meeting Notes', journal: 'Daily Journal', todo: 'To-Do List', study: 'Study Notes', budget: 'Budget Tracker' };
  const papers = { journal: 'diary', todo: 'lined', study: 'lined', meeting: 'lined', budget: 'grid' };
  const note = blankNote('handwritten', {
    name: names[kind] || 'Template',
    pages: [{ id: uid(), name: 'Page 1', paper: papers[kind] || 'blank', objects: templatePageObjects(kind) }]
  });
  createAndOpen(note);
  toast('Template ready — likhna shuru karo!');
}

function handleCreateAction(action){
  closeSheet(); closeSideNav();
  if(action.startsWith('tpl-')){
    createTemplateNote(action.slice(4));
  } else if(action === 'handwrite'){
    createAndOpen(blankNote('handwritten'));
  } else if(action === 'type'){
    createAndOpen(blankNote('typed', { paper:'blank', color:'#232946', pages:[makePage('blank')] }),
      ()=> setTimeout(openTypeEditor, 380));
  } else if(action === 'record'){
    createAndOpen(blankNote('record'), ()=> setTimeout(openRecorder, 420));
  } else if(action === 'file'){
    const i = $('#fileInput'); i.dataset.mode = 'new-file'; i.click();
  } else if(action === 'scan'){
    const i = $('#cameraInput'); i.dataset.mode = 'new-scan'; i.click();
  } else if(action === 'photo'){
    const i = $('#cameraInput'); i.dataset.mode = 'new-photo'; i.click();
  } else if(action === 'choosePhotos'){
    const i = $('#photoInput'); i.dataset.mode = 'new-photo'; i.click();
  } else if(action === 'website'){
    openWebsiteModal('new');
  } else if(action === 'folder'){
    openFolderModal('sheet-create');
  }
}
document.querySelectorAll('[data-create]').forEach(b =>
  b.addEventListener('click', ()=> handleCreateAction(b.dataset.create)));
$('#loadSampleBtn').addEventListener('click', ()=>{
  const sample = normalizeNote(defaultNotebook());
  sample.type = 'handwritten';
  sample.name = 'Welcome to NotePad Pro';
  library.notes.unshift(sample);
  library.activeId = sample.id;
  state = sample;
  persistLibrary();
  enterEditor();
  toast('Sample notebook — try writing on the first page');
});

/* ---------- File / photo / audio imports ---------- */
function readDataURL(blob){
  return new Promise((res, rej)=>{
    const r = new FileReader();
    r.onload = ()=> res(r.result); r.onerror = rej; r.readAsDataURL(blob);
  });
}
function loadImageEl(src){
  return new Promise((res, rej)=>{
    const i = new Image(); i.onload = ()=> res(i); i.onerror = rej; i.src = src;
  });
}
function imageObjectFrom(img, src){
  const sc = Math.min(1, 1040/img.naturalWidth, 1420/img.naturalHeight);
  const w = Math.round(img.naturalWidth*sc), h = Math.round(img.naturalHeight*sc);
  return { type:'image', id:uid(), src, x:Math.round((PAGE_W-w)/2), y:130, w, h };
}
async function importImageFile(file, mode){
  const src = await readDataURL(file);
  const img = await loadImageEl(src);
  const obj = imageObjectFrom(img, src);
  if(mode === 'attach-page'){
    if(!state) return;
    const pg = curPage(); pg.objects.push(obj);
    pushHistory({ kind:'add', pageId:pg.id, obj, index: pg.objects.length-1 });
    redrawInk(); scheduleSave(); renderPageListSoon();
    toast('Image added to this page');
  } else {
    const type = mode === 'new-scan' ? 'scan' : mode === 'new-photo' ? 'photo' : 'file';
    const name = mode === 'new-scan' ? `Scan · ${fmtDate(Date.now())}`
      : (mode === 'new-photo' ? `Photo · ${fmtDate(Date.now())}` : (file.name || autoTitle()).replace(/\.[^.]+$/, ''));
    createAndOpen(blankNote(type, { name, paper:'blank', color:'#232946', pages:[makePage('blank', [obj])] }));
  }
}
async function importAudioFile(file, mode){
  const src = await readDataURL(file);
  const entry = { id:uid(), name:file.name || 'Recording', duration:0, dataUrl:src, createdAt:Date.now() };
  if(mode === 'attach' && state){
    state.recordings.unshift(entry);
    renderRecordings(); scheduleSave();
    toast('Audio added to this note');
  } else {
    const note = blankNote('record', { name:(file.name || 'Recording').replace(/\.[^.]+$/, '') });
    note.recordings.unshift(entry);
    createAndOpen(note);
    setTimeout(renderRecordings, 50);
  }
}
function importOtherFile(file, mode){
  const src = { id:uid(), kind:'file', name:file.name, createdAt:Date.now() };
  if(mode === 'attach' && state){
    state.sources.unshift(src);
    renderSources(); scheduleSave();
    toast('File attached to this note');
    return;
  }
  const note = blankNote('file', {
    name: file.name.replace(/\.[^.]+$/, '') || 'File note', paper:'blank', color:'#232946',
    pages:[makePage('blank', [
      textObj(92, 200, file.name, 44, '#232946'),
      textObj(92, 290, 'Saved as a source on this note.\nImages and audio open right inside NotePad Pro.', 36, '#5b6478'),
    ])]
  });
  note.sources.push(src);
  createAndOpen(note);
}
async function onFileChosen(input){
  const file = input.files && input.files[0];
  const mode = input.dataset.mode || 'new-file';
  input.value = '';
  if(!file) return;
  try{
    if(mode === 'import-backup')
      await importBackupFile(file);
    else if(file.type.startsWith('image/'))
      await importImageFile(file, input.id === 'pageImageInput' ? 'attach-page' : mode);
    else if(file.type === 'application/pdf' || /\.pdf$/i.test(file.name))
      await importPdfFile(file, mode === 'attach-file' ? 'attach-page' : mode);
    else if(file.type.startsWith('audio/'))
      await importAudioFile(file, mode === 'attach-file' ? 'attach' : mode);
    else
      importOtherFile(file, mode === 'attach-file' ? 'attach' : mode);
  }catch(err){
    console.error(err);
    toast('Could not open that file');
  }
}
['fileInput','cameraInput','photoInput','pageImageInput'].forEach(id =>
  document.getElementById(id).addEventListener('change', e => onFileChosen(e.target)));
$('#insertImageBtn').addEventListener('click', ()=>{
  const i = $('#pageImageInput'); i.dataset.mode = 'attach-page'; i.click();
});

/* ---------- Sources in the editor panel ---------- */
function armDelete(btn, action){
  btn.addEventListener('click', ()=>{
    if(!btn.classList.contains('armed')){
      btn.classList.add('armed'); btn.textContent = 'Tap again';
      btn.title = 'Tap again to remove';
      setTimeout(()=>{ btn.classList.remove('armed'); btn.textContent = '×'; }, 2600);
      return;
    }
    action();
  });
}
/* ----- audio waveform + writing sync ----- */
const wavePeaksCache = new Map();
function pseudoPeaks(entry, bars){
  let seed = 7;
  const s = String(entry.id || '') + String(entry.name || '');
  for(let i = 0; i < s.length; i++) seed = ((seed * 31) + s.charCodeAt(i)) >>> 0;
  const out = [];
  for(let i = 0; i < bars; i++){
    seed = ((seed * 1664525) + 1013904223) >>> 0;
    out.push(0.22 + ((seed % 1000) / 1000) * 0.78);
  }
  return out;
}
async function computePeaks(entry, bars){
  bars = bars || 56;
  const key = entry.id + ':' + bars;
  if(wavePeaksCache.has(key)) return wavePeaksCache.get(key);
  let peaks = null;
  try{
    const AC = window.AudioContext || window.webkitAudioContext;
    if(!AC) throw new Error('no AudioContext');
    const ctx = new AC();
    const buf = await (await fetch(entry.dataUrl)).arrayBuffer();
    const decoded = await ctx.decodeAudioData(buf.slice(0));
    const ch = decoded.getChannelData(0);
    const block = Math.max(1, Math.floor(ch.length / bars));
    peaks = [];
    for(let i = 0; i < bars; i++){
      let max = 0;
      const from = i * block;
      for(let j = from; j < Math.min(ch.length, from + block); j++){
        const v = Math.abs(ch[j]);
        if(v > max) max = v;
      }
      peaks.push(Math.max(0.06, max));
    }
    if(ctx.close) ctx.close();
  }catch(e){
    peaks = pseudoPeaks(entry, bars);
  }
  wavePeaksCache.set(key, peaks);
  return peaks;
}
const WAVE_PLAY_SVG = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>';
const WAVE_PAUSE_SVG = '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1.2"/><rect x="14" y="5" width="4" height="14" rx="1.2"/></svg>';
function drawWave(canvas, peaks, progress){
  const ctx = canvas.getContext('2d'); if(!ctx) return;
  const W = canvas.width, H = canvas.height;
  ctx.clearRect(0, 0, W, H);
  const n = (peaks && peaks.length) || 56;
  const bw = W / n;
  for(let i = 0; i < n; i++){
    const amp = Math.max(2, ((peaks && peaks[i]) || 0.2) * (H / 2 - 4));
    ctx.fillStyle = (i / n <= progress) ? '#5b8cff' : '#4a4c59';
    ctx.fillRect(i * bw + bw * 0.18, H / 2 - amp, Math.max(1.5, bw * 0.64), amp * 2);
  }
}
let highlightTimer = null;
function highlightSyncMoment(entry, tMs){
  clearTimeout(highlightTimer);
  const found = [];
  let pageIdx = -1;
  state.pages.forEach((p, pi) => p.objects.forEach(o => {
    if(o.type === 'stroke' && o.recId === entry.id && o.t != null && Math.abs(o.t - tMs) <= 2200){
      found.push(o);
      if(pageIdx < 0) pageIdx = pi;
    }
  }));
  if(pageIdx >= 0 && pageIdx !== state.current){ clearSelection(); switchPage(pageIdx); }
  drawSelectionOverlay();
  if(!found.length) return;
  lassoCtx.save();
  lassoCtx.setTransform(RENDER, 0, 0, RENDER, 0, 0);
  lassoCtx.lineCap = 'round'; lassoCtx.lineJoin = 'round';
  lassoCtx.strokeStyle = 'rgba(245,185,66,.95)';
  for(const s of found){
    for(let i = 1; i < s.points.length; i++){
      const a = s.points[i-1], b = s.points[i];
      lassoCtx.lineWidth = (pointWidth(s, a) + pointWidth(s, b)) / 2 + 8;
      lassoCtx.beginPath(); lassoCtx.moveTo(a.x, a.y); lassoCtx.lineTo(b.x, b.y); lassoCtx.stroke();
    }
  }
  lassoCtx.restore();
  highlightTimer = setTimeout(()=> drawSelectionOverlay(), 1700);
}
function renderRecordings(){
  const list = $('#recordingsList'); if(!list || !state) return;
  list.innerHTML = '';
  if(!state.recordings.length){
    const p = document.createElement('p'); p.className = 'panel-hint';
    p.textContent = 'No recordings yet — tap + to record one.';
    list.appendChild(p);
    return;
  }
  for(const rec of state.recordings){
    const item = document.createElement('div'); item.className = 'rec-item';
    const meta = document.createElement('div'); meta.className = 'rec-meta';
    const nm = document.createElement('span');
    nm.textContent = rec.name + (rec.duration ? ` · ${fmtDur(rec.duration / 1000)}` : '');
    const del = document.createElement('button'); del.className = 'r-del'; del.textContent = '×'; del.title = 'Remove recording';
    armDelete(del, ()=>{
      state.recordings = state.recordings.filter(r => r.id !== rec.id);
      wavePeaksCache.delete(rec.id + ':56');
      renderRecordings(); scheduleSave(); toast('Recording removed');
    });
    meta.append(nm, del);

    const waveWrap = document.createElement('div'); waveWrap.className = 'wave-wrap';
    const playBtn = document.createElement('button'); playBtn.className = 'wave-play';
    playBtn.innerHTML = WAVE_PLAY_SVG; playBtn.setAttribute('aria-label', 'Play or pause recording');
    const box = document.createElement('div'); box.className = 'wave-box';
    const canvas = document.createElement('canvas'); canvas.className = 'wave-canvas'; canvas.width = 440; canvas.height = 64;
    const markersDiv = document.createElement('div'); markersDiv.className = 'wave-markers';
    box.append(canvas, markersDiv);
    const timeSpan = document.createElement('span'); timeSpan.className = 'wave-time';
    timeSpan.textContent = `0:00 / ${rec.duration ? fmtDur(rec.duration / 1000) : '--:--'}`;
    const audio = document.createElement('audio');
    audio.className = 'rec-audio-native'; audio.preload = 'metadata'; audio.src = rec.dataUrl;
    waveWrap.append(playBtn, box, timeSpan, audio);
    item.append(meta, waveWrap);
    list.appendChild(item);

    let peaks = pseudoPeaks(rec, 56);
    drawWave(canvas, peaks, 0);
    computePeaks(rec, 56).then(p => {
      peaks = p;
      const d = audio.duration || 0;
      drawWave(canvas, peaks, d ? audio.currentTime / d : 0);
    }).catch(()=>{});

    /* sync markers: amber dots where writing happened during this recording */
    const markers = [];
    const strokesAll = [];
    state.pages.forEach(p => p.objects.forEach(o => {
      if(o.type === 'stroke' && o.recId === rec.id && o.t != null) strokesAll.push(o);
    }));
    const durMs = rec.duration || 0;
    if(strokesAll.length && durMs > 0){
      const win = Math.max(2000, durMs / 40);
      const buckets = new Map();
      strokesAll.forEach(o => {
        const b = Math.floor(o.t / win) * win;
        if(!buckets.has(b)) buckets.set(b, o.t);
      });
      [...buckets.entries()].sort((a, b) => a[0] - b[0]).forEach(([, t]) => {
        const m = document.createElement('button');
        m.className = 'wave-marker'; m.type = 'button';
        m.style.left = Math.min(100, Math.max(0, t / durMs * 100)) + '%';
        m.title = `${fmtDur(t / 1000)} — tap to show this writing`;
        m.addEventListener('click', ev => {
          ev.stopPropagation();
          try{ audio.currentTime = t / 1000; }catch(e){}
          highlightSyncMoment(rec, t);
        });
        markersDiv.appendChild(m);
        markers.push({ t, el: m });
      });
    }

    const refreshWave = () => {
      const d = audio.duration || (rec.duration ? rec.duration / 1000 : 0);
      if(d){
        drawWave(canvas, peaks, audio.currentTime / d);
        timeSpan.textContent = `${fmtDur(audio.currentTime)} / ${fmtDur(d)}`;
        const curMs = audio.currentTime * 1000;
        let active = null;
        markers.forEach(m =>{ if(m.t <= curMs) active = m; });
        markers.forEach(m => m.el.classList.toggle('active', m === active));
      }
    };
    audio.addEventListener('loadedmetadata', refreshWave);
    audio.addEventListener('timeupdate', refreshWave);
    audio.addEventListener('play', ()=>{ playBtn.innerHTML = WAVE_PAUSE_SVG; });
    audio.addEventListener('pause', ()=>{ playBtn.innerHTML = WAVE_PLAY_SVG; refreshWave(); });
    audio.addEventListener('ended', ()=>{ playBtn.innerHTML = WAVE_PLAY_SVG; drawWave(canvas, peaks, 0); });
    playBtn.addEventListener('click', ()=>{
      if(audio.paused) audio.play().catch(()=> toast('Audio play nahi ho raha'));
      else audio.pause();
    });
    box.addEventListener('click', e => {
      const r = box.getBoundingClientRect();
      if(!r.width) return;
      const frac = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
      const d = audio.duration || (rec.duration ? rec.duration / 1000 : 0);
      if(d){ try{ audio.currentTime = frac * d; }catch(err){} }
      setTimeout(refreshWave, 30);
    });
  }
}

function renderSources(){
  const list = $('#sourcesList'); if(!list || !state) return;
  list.innerHTML = '';
  if(!state.sources.length){
    const p = document.createElement('p'); p.className = 'panel-hint';
    p.textContent = 'Nothing attached yet.'; list.appendChild(p); return;
  }
  for(const src of state.sources){
    const item = document.createElement('div'); item.className = 'src-item';
    const wrap = document.createElement('div');
    if(src.kind === 'website'){
      const a = document.createElement('a');
      a.href = src.url; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.textContent = src.title || src.url;
      const sub = document.createElement('div'); sub.className = 'src-sub';
      try{ sub.textContent = new URL(src.url).hostname; }catch(e){ sub.textContent = 'Website'; }
      wrap.append(a, sub);
    } else {
      const nm = document.createElement('div'); nm.className = 'src-name'; nm.textContent = src.name;
      const sub = document.createElement('div'); sub.className = 'src-sub'; sub.textContent = 'Attached file';
      wrap.append(nm, sub);
    }
    const del = document.createElement('button'); del.className = 'r-del'; del.textContent = '×'; del.title = 'Remove source';
    armDelete(del, ()=>{
      state.sources = state.sources.filter(s => s.id !== src.id);
      renderSources(); scheduleSave(); toast('Source removed');
    });
    item.append(wrap, del);
    list.appendChild(item);
  }
}

/* source "+" menu */
const sourceMenu = $('#sourceMenu');
$('#addSourceBtn').addEventListener('click', e =>{ e.stopPropagation(); sourceMenu.hidden = !sourceMenu.hidden; });
sourceMenu.querySelectorAll('button').forEach(b => b.addEventListener('click', ()=>{
  sourceMenu.hidden = true;
  const a = b.dataset.sourceAction;
  if(a === 'website') openWebsiteModal('attach');
  else if(a === 'photo'){ const i = $('#cameraInput'); i.dataset.mode = 'attach-page'; i.click(); }
  else if(a === 'record') openRecorder();
  else if(a === 'file'){ const i = $('#fileInput'); i.dataset.mode = 'attach-file'; i.click(); }
}));

/* ---------- Website modal ---------- */
let websiteContext = 'new';
const websiteModal = $('#websiteModal');
function openWebsiteModal(ctx){
  websiteContext = ctx;
  $('#websiteTitleInput').value = ''; $('#websiteUrlInput').value = '';
  $('#websiteSubmit').textContent = ctx === 'attach' ? 'Attach website' : 'Create note';
  websiteModal.hidden = false;
  setTimeout(()=> $('#websiteUrlInput').focus(), 60);
}
function closeWebsiteModal(){ websiteModal.hidden = true; }
$('#websiteCancel').addEventListener('click', closeWebsiteModal);
websiteModal.querySelector('[data-close-website]').addEventListener('click', closeWebsiteModal);
function submitWebsite(){
  let url = $('#websiteUrlInput').value.trim();
  if(!url){ toast('Paste a link first'); return; }
  if(!/^https?:\/\//i.test(url)) url = 'https://' + url;
  let parsed;
  try{ parsed = new URL(url); }catch(e){ toast('That link doesn’t look valid'); return; }
  const title = $('#websiteTitleInput').value.trim() || parsed.hostname.replace(/^www\./, '');
  const src = { id:uid(), kind:'website', url, title, createdAt:Date.now() };
  if(websiteContext === 'attach' && state){
    state.sources.unshift(src);
    renderSources(); scheduleSave();
    toast('Website added to Sources');
  } else {
    const note = blankNote('website', {
      name: title, paper:'blank', color:'#232946',
      pages:[makePage('blank', [
        textObj(92, 200, wrapText(title, 30), 54, '#232946'),
        textObj(92, 330, wrapText(url, 42), 34, '#2563eb'),
        textObj(92, 470, 'Saved from Website. Open the link any time from Sources in the note panel.', 36, '#5b6478'),
      ])]
    });
    note.sources.push(src);
    createAndOpen(note);
  }
  closeWebsiteModal();
}
$('#websiteSubmit').addEventListener('click', submitWebsite);
$('#websiteUrlInput').addEventListener('keydown', e =>{ if(e.key === 'Enter') submitWebsite(); });

/* ---------- Folder modal ---------- */
let folderContext = 'folder-only';
const folderModal = $('#folderModal');
function openFolderModal(ctx, folder){
  folderContext = ctx;
  folderEditId = (ctx === 'folder-edit' && folder) ? folder.id : null;
  const isSyllabus = ctx === 'syllabus-create';
  const isEdit = ctx === 'folder-edit';
  const titleEl = $('#folderModalTitle'), submitEl = $('#folderSubmit'), inputEl = $('#folderNameInput');
  if(titleEl) titleEl.textContent = isSyllabus ? 'New syllabus' : isEdit ? 'Folder ka naam badlo' : 'New folder';
  if(submitEl) submitEl.textContent = isSyllabus ? 'Create syllabus' : isEdit ? 'Save' : 'Create folder';
  inputEl.placeholder = isSyllabus ? 'e.g. Physics, Maths, History' : 'e.g. Work, Study, Ideas';
  inputEl.value = (isEdit && folder) ? folder.name : '';
  const parentRow = document.getElementById('folderParentRow');
  const parentSel = document.getElementById('folderParent');
  if(parentRow && parentSel){
    parentRow.hidden = isSyllabus;
    parentSel.innerHTML = '';
    const none = document.createElement('option');
    none.value = ''; none.textContent = 'Koi parent nahi (top-level)';
    parentSel.appendChild(none);
    for(const f of library.folders){
      if(f.parent) continue;
      if(folderEditId && f.id === folderEditId) continue;
      const op = document.createElement('option');
      op.value = f.id; op.textContent = f.name;
      parentSel.appendChild(op);
    }
    if(ctx === 'folder-sub' && folder) parentSel.value = folder.id;
    if(isEdit && folder) parentSel.value = folder.parent || '';
  }
  folderModal.hidden = false;
  setTimeout(()=> inputEl.focus(), 60);
}
function closeFolderModal(){ folderModal.hidden = true; }
$('#folderCancel').addEventListener('click', closeFolderModal);
folderModal.querySelector('[data-close-folder]').addEventListener('click', closeFolderModal);
function submitFolder(){
  const name = $('#folderNameInput').value.trim();
  if(!name){ toast(folderContext === 'syllabus-create' ? 'Syllabus ka naam do' : 'Give the folder a name'); return; }
  if(folderContext === 'syllabus-create'){
    const syl = { id: uid(), name, createdAt: Date.now(), updatedAt: Date.now(), chapters: [] };
    library.syllabuses.push(syl);
    persistLibrary();
    closeFolderModal();
    setHomeScreen('syllabus');
    renderSyllabuses();
    toast(`Syllabus “${name}” ban gaya — ab chapters add karo`);
    return;
  }
  if(folderEditId){
    const ex = library.folders.find(f => f.id === folderEditId);
    folderEditId = null;
    if(!ex){ closeFolderModal(); return; }
    ex.name = name;
    const pv = (document.getElementById('folderParent') && document.getElementById('folderParent').value) || null;
    ex.parent = (pv && pv !== ex.id) ? pv : null;
    persistLibrary();
    closeFolderModal();
    renderFolders(); renderNotes();
    toast('Folder update ho gaya');
    return;
  }
  const folder = { id: uid(), name, parent: (document.getElementById('folderParent') && document.getElementById('folderParent').value) || null };
  library.folders.push(folder);
  persistLibrary();
  closeFolderModal();
  if(folderContext === 'sheet-create'){
    createAndOpen(blankNote('handwritten', { folder: folder.id }));
    toast(`Folder “${name}” created`);
  } else {
    homeFolder = folder.id;
    renderFolders(); renderNotes();
    toast(`Folder “${name}” created`);
  }
}
$('#folderSubmit').addEventListener('click', submitFolder);
$('#folderNameInput').addEventListener('keydown', e =>{ if(e.key === 'Enter') submitFolder(); });
$('#addFolderBtn').addEventListener('click', ()=> openFolderModal('folder-only'));

/* ---------- Syllabus tracker ---------- */
const SYLLABUS_COLORS = [
  'linear-gradient(145deg,#5b9dff,#7a5cff)',
  'linear-gradient(145deg,#8fd95f,#4fae3a)',
  'linear-gradient(145deg,#ff8a6b,#f2485c)',
  'linear-gradient(145deg,#b79cff,#7a4ff0)',
  'linear-gradient(145deg,#3fd2e0,#1787c9)',
  'linear-gradient(145deg,#ffc24d,#f0762e)'
];
let homeScreen = 'notes';
function setHomeScreen(screen){
  homeScreen = screen;
  const syl = screen === 'syllabus';
  document.body.classList.toggle('syllabus-mode', syl);
  const view = $('#syllabusView');
  if(view) view.hidden = !syl;
  const navHome = $('#navHome'), navSyl = $('#navSyllabus');
  if(navHome) navHome.classList.toggle('active', !syl);
  if(navSyl) navSyl.classList.toggle('active', syl);
  if(syl) renderSyllabuses();
}
function syllabusStats(s){
  let total = 0, done = 0;
  (s.chapters || []).forEach(ch => (ch.topics || []).forEach(t => { total++; if(t.done) done++; }));
  return { total, done, pct: total ? Math.round(done / total * 100) : 0 };
}
function overallSyllabusStats(){
  let total = 0, done = 0;
  library.syllabuses.forEach(s => { const st = syllabusStats(s); total += st.total; done += st.done; });
  return { total, done, pct: total ? Math.round(done / total * 100) : 0 };
}
function examMetaText(syl){
  if(!syl || !syl.examDate) return '';
  const d = new Date(syl.examDate + 'T00:00:00');
  if(isNaN(d.getTime())) return '';
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const days = Math.round((d - today) / 86400000);
  const when = days < 0 ? 'exam ho gaya' : days === 0 ? 'exam today!' : days === 1 ? 'exam kal hai' : `exam in ${days} days`;
  return ` · Exam ${fmtDate(d.getTime())} (${when})`;
}
function findSyllabus(id){ return library.syllabuses.find(s => s.id === id) || null; }
function findChapter(syl, id){ return syl ? (syl.chapters.find(c => c.id === id) || null) : null; }
const SYL_CHEVRON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>';
const SYL_TRASH = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1-2-2h4a2 2 0 0 1 2 2v2"/></svg>';
function renderSyllabuses(){
  const list = $('#syllabusList');
  if(!list) return;
  const overall = overallSyllabusStats();
  const summary = $('#syllabusSummary');
  if(summary){
    summary.textContent = overall.total
      ? `${overall.done}/${overall.total} topics done across ${library.syllabuses.length} syllabus${library.syllabuses.length > 1 ? 'es' : ''} — ${overall.pct}% complete`
      : 'Subject-wise chapters aur topics track karo.';
  }
  const overallBox = $('#syllabusOverall'), overallFill = $('#syllabusOverallFill'), overallText = $('#syllabusOverallText');
  if(overallBox){
    overallBox.hidden = !overall.total;
    if(overallFill) overallFill.style.width = overall.pct + '%';
    if(overallText) overallText.textContent = `${overall.pct}% · ${overall.done}/${overall.total} topics`;
  }
  const badge = $('#syllabusNavBadge');
  if(badge){
    badge.hidden = !overall.total;
    badge.textContent = overall.pct + '%';
  }
  const empty = $('#syllabusEmpty');
  if(empty) empty.hidden = library.syllabuses.length > 0;
  list.innerHTML = '';

  library.syllabuses.forEach((syl, sylIndex) => {
    const st = syllabusStats(syl);
    const card = document.createElement('article');
    card.className = 'syl-card';
    card.dataset.syllabusId = syl.id;

    const head = document.createElement('div');
    head.className = 'syl-card-head';
    const dot = document.createElement('span');
    dot.className = 'syl-dot';
    dot.style.background = SYLLABUS_COLORS[sylIndex % SYLLABUS_COLORS.length];
    const titles = document.createElement('div');
    titles.className = 'syl-card-titles';
    const h3 = document.createElement('h3');
    h3.textContent = syl.name;
    const meta = document.createElement('p');
    meta.textContent = `${syl.chapters.length} chapter${syl.chapters.length !== 1 ? 's' : ''} · ${st.done}/${st.total} topics · ${st.pct}%${examMetaText(syl)}`;
    titles.append(h3, meta);
    const prog = document.createElement('div');
    prog.className = 'syl-progress';
    const progFill = document.createElement('i');
    progFill.style.width = st.pct + '%';
    prog.appendChild(progFill);
    const toggleBtn = document.createElement('button');
    toggleBtn.type = 'button';
    toggleBtn.className = 'syl-icon-btn syl-toggle';
    toggleBtn.dataset.action = 'toggle';
    toggleBtn.setAttribute('aria-label', 'Collapse or expand syllabus');
    toggleBtn.innerHTML = SYL_CHEVRON;
    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'syl-icon-btn';
    delBtn.dataset.action = 'delete-syllabus';
    delBtn.setAttribute('aria-label', `Delete syllabus ${syl.name}`);
    delBtn.title = 'Delete syllabus';
    delBtn.innerHTML = SYL_TRASH;
    head.append(dot, titles, prog, toggleBtn, delBtn);
    card.appendChild(head);

    const chaptersBox = document.createElement('div');
    chaptersBox.className = 'syl-chapters';
    syl.chapters.forEach(ch => {
      const chDone = ch.topics.filter(t => t.done).length;
      const chBox = document.createElement('div');
      chBox.className = 'syl-chapter';
      const chHead = document.createElement('div');
      chHead.className = 'syl-chapter-head';
      const chTitle = document.createElement('h4');
      chTitle.textContent = ch.name;
      const chMeta = document.createElement('span');
      chMeta.className = 'syl-chapter-meta';
      chMeta.textContent = `${chDone}/${ch.topics.length}`;
      const chDel = document.createElement('button');
      chDel.type = 'button';
      chDel.className = 'syl-chapter-del';
      chDel.dataset.action = 'delete-chapter';
      chDel.dataset.chapterId = ch.id;
      chDel.setAttribute('aria-label', `Delete chapter ${ch.name}`);
      chDel.textContent = '×';
      chHead.append(chTitle, chMeta, chDel);
      chBox.appendChild(chHead);

      ch.topics.forEach(topic => {
        const row = document.createElement('label');
        row.className = 'syl-topic' + (topic.done ? ' done' : '');
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.checked = !!topic.done;
        cb.dataset.topicToggle = topic.id;
        cb.dataset.chapterId = ch.id;
        const box = document.createElement('span');
        box.className = 'syl-box';
        const title = document.createElement('span');
        title.className = 'syl-topic-title';
        title.textContent = topic.title;
        const tDel = document.createElement('button');
        tDel.type = 'button';
        tDel.className = 'syl-topic-del';
        tDel.dataset.action = 'delete-topic';
        tDel.dataset.chapterId = ch.id;
        tDel.dataset.topicId = topic.id;
        tDel.setAttribute('aria-label', `Delete topic ${topic.title}`);
        tDel.textContent = '×';
        row.append(cb, box, title, tDel);
        chBox.appendChild(row);
      });

      const addForm = document.createElement('form');
      addForm.className = 'syl-add-topic';
      addForm.dataset.sylForm = 'topic';
      addForm.dataset.chapterAdd = ch.id;
      const addInput = document.createElement('input');
      addInput.type = 'text';
      addInput.placeholder = 'Add topic… e.g. Laws of Motion';
      addInput.setAttribute('aria-label', `Add topic to ${ch.name}`);
      const addBtn = document.createElement('button');
      addBtn.type = 'submit';
      addBtn.textContent = 'Add';
      addForm.append(addInput, addBtn);
      chBox.appendChild(addForm);
      chaptersBox.appendChild(chBox);
    });

    const chForm = document.createElement('form');
    chForm.className = 'syl-add-chapter';
    chForm.dataset.sylForm = 'chapter';
    chForm.dataset.chapterAddNew = syl.id;
    const chInput = document.createElement('input');
    chInput.type = 'text';
    chInput.placeholder = 'New chapter name…';
    chInput.setAttribute('aria-label', `New chapter in ${syl.name}`);
    const chBtn = document.createElement('button');
    chBtn.type = 'submit';
    chBtn.textContent = '+ Chapter';
    chForm.append(chInput, chBtn);
    chaptersBox.appendChild(chForm);
    card.appendChild(chaptersBox);
    list.appendChild(card);
  });
}
function armSyllabusDelete(btn, action){
  if(btn.dataset.armed === '1'){ action(); return; }
  btn.dataset.armed = '1';
  btn.classList.add('armed');
  const oldHtml = btn.innerHTML;
  btn.textContent = 'Sure?';
  setTimeout(()=>{ if(btn.isConnected){ btn.dataset.armed = ''; btn.classList.remove('armed'); btn.innerHTML = oldHtml; } }, 2600);
}
const syllabusListEl = $('#syllabusList');
if(syllabusListEl){
  syllabusListEl.addEventListener('change', e => {
    const cb = e.target.closest('input[data-topic-toggle]');
    if(!cb) return;
    const card = cb.closest('[data-syllabus-id]');
    const syl = findSyllabus(card && card.dataset.syllabusId);
    const ch = findChapter(syl, cb.dataset.chapterId);
    const topic = ch && ch.topics.find(t => t.id === cb.dataset.topicToggle);
    if(!topic) return;
    topic.done = !!cb.checked;
    syl.updatedAt = Date.now();
    persistLibrary();
    renderSyllabuses();
  });
  syllabusListEl.addEventListener('submit', e => {
    const form = e.target.closest('form[data-syl-form]');
    if(!form) return;
    e.preventDefault();
    const input = form.querySelector('input');
    const value = input ? input.value.trim() : '';
    const card = form.closest('[data-syllabus-id]');
    const syl = findSyllabus(card && card.dataset.syllabusId);
    if(!syl || !value){ if(input) input.focus(); return; }
    if(form.dataset.sylForm === 'chapter'){
      syl.chapters.push({ id: uid(), name: value, topics: [] });
      syl.updatedAt = Date.now();
      persistLibrary();
      renderSyllabuses();
      const next = syllabusListEl.querySelector(`[data-chapter-add-new="${syl.id}"] input`);
      if(next) next.focus();
    } else {
      const ch = findChapter(syl, form.dataset.chapterAdd);
      if(!ch) return;
      ch.topics.push({ id: uid(), title: value, done: false });
      syl.updatedAt = Date.now();
      persistLibrary();
      renderSyllabuses();
      const next = syllabusListEl.querySelector(`[data-chapter-add="${ch.id}"] input`);
      if(next) next.focus();
    }
  });
  syllabusListEl.addEventListener('click', e => {
    const btn = e.target.closest('[data-action]');
    if(!btn) return;
    const card = btn.closest('[data-syllabus-id]');
    const syl = findSyllabus(card && card.dataset.syllabusId);
    if(!syl) return;
    const action = btn.dataset.action;
    if(action === 'toggle'){
      card.classList.toggle('collapsed');
    } else if(action === 'delete-topic'){
      const ch = findChapter(syl, btn.dataset.chapterId);
      if(ch) ch.topics = ch.topics.filter(t => t.id !== btn.dataset.topicId);
      syl.updatedAt = Date.now();
      persistLibrary(); renderSyllabuses();
    } else if(action === 'delete-chapter'){
      armSyllabusDelete(btn, () => {
        syl.chapters = syl.chapters.filter(c => c.id !== btn.dataset.chapterId);
        syl.updatedAt = Date.now();
        persistLibrary(); renderSyllabuses();
        toast('Chapter delete ho gaya');
      });
    } else if(action === 'delete-syllabus'){
      armSyllabusDelete(btn, () => {
        library.syllabuses = library.syllabuses.filter(s => s.id !== syl.id);
        persistLibrary(); renderSyllabuses();
        toast('Syllabus delete ho gaya');
      });
    }
  });
}
document.querySelectorAll('.syl-new-btn').forEach(b =>
  b.addEventListener('click', ()=> openFolderModal('syllabus-create')));
$('#navSyllabus').addEventListener('click', ()=>{ setHomeScreen('syllabus'); closeSideNav(); });

/* ---------- Audio recorder ---------- */
const recorderModal = $('#recorderModal');
let recStream = null, recRecorder = null, recChunks = [], recBlob = null, recStartAt = 0, recTimerInt = null;
let recEntryId = null, syncSession = null;   // strokes written during recording carry t + recId
/* ---------------- Voice commands + voice-to-text ---------------- */
function speechRecClass(){ return window.SpeechRecognition || window.webkitSpeechRecognition || null; }
function voiceLang(){
  const sel = $('#ocrLangSelect');
  return (sel && sel.value === 'hin') ? 'hi-IN' : 'en-IN';
}
let voiceCmdRec = null, voiceCmdOn = false;
const VOICE_CMDS = [
  [/ballpoint|biro/i, ()=> setTool('ballpoint')],
  [/fountain/i, ()=> setTool('fountain')],
  [/calligraphy/i, ()=> setTool('calligraphy')],
  [/brush/i, ()=> setTool('brush')],
  [/pencil/i, ()=> setTool('pencil')],
  [/marker|highlighter/i, ()=> setTool('marker')],
  [/neon|glow/i, ()=> setTool('neon')],
  [/eraser|rubber/i, ()=> setTool('eraser')],
  [/lasso|select/i, ()=> setTool('lasso')],
  [/stamp/i, ()=> setTool('stamp')],
  [/washi|tape/i, ()=> setTool('tape')],
  [/ruler/i, ()=> { if(!rulerOn && rulerBtnEl) rulerBtnEl.click(); }],
  [/new page|add page|naya page/i, ()=> addPage()],
  [/next page|agla page/i, ()=> { if(state && state.current < state.pages.length - 1) switchPage(state.current + 1); }],
  [/previous page|pichla page|back page/i, ()=> { if(state && state.current > 0) switchPage(state.current - 1); }],
  [/undo/i, ()=> undo()],
  [/redo/i, ()=> redo()],
  [/record|recording/i, ()=> openRecorder()],
  [/save karo|save/i, ()=> { flushSave(); toast('Saved'); }],
  [/\bred\b|laal/i, ()=> setColor('#ff6b6b')],
  [/blue|neela/i, ()=> setColor('#5b8cff')],
  [/green|hara/i, ()=> setColor('#4ade80')],
  [/yellow|peela/i, ()=> setColor('#f2b705')],
  [/orange/i, ()=> setColor('#fb923c')],
  [/purple|violet|baingani/i, ()=> setColor('#c084fc')],
  [/white|safed/i, ()=> setColor('#f5f5f5')],
  [/black|kaala/i, ()=> setColor('#232946')],
  [/text|type/i, ()=> setTool('text')],
  [/\bpen\b/i, ()=> setTool('pen')],
  [/pan|hand/i, ()=> setTool('pan')]
];
function runVoiceCommand(text){
  const t = text.toLowerCase();
  for(const [re, fn] of VOICE_CMDS){
    if(re.test(t)){ fn(); toast('🎙 ' + text.trim()); return true; }
  }
  return false;
}
function setVoiceCmdUI(){
  const l = $('#voiceCmdLabel');
  if(l) l.textContent = voiceCmdOn ? 'Voice commands: ON' : 'Voice commands';
  const b = $('#voiceCmdBtn');
  if(b) b.classList.toggle('vc-on', voiceCmdOn);
}
function stopVoiceCommands(){
  if(voiceCmdRec){ try{ voiceCmdRec.onend = null; voiceCmdRec.stop(); }catch(e){} voiceCmdRec = null; }
  if(voiceCmdOn){ voiceCmdOn = false; setVoiceCmdUI(); }
}
function toggleVoiceCommands(){
  if(voiceCmdOn){ stopVoiceCommands(); toast('Voice commands band'); return; }
  const SR = speechRecClass();
  if(!SR){ toast('Is device par voice commands support nahi hai'); return; }
  const rec = new SR();
  rec.lang = voiceLang();
  rec.continuous = true;
  rec.interimResults = true;
  rec.onresult = ev => {
    let finalTxt = '';
    for(let i = ev.resultIndex; i < ev.results.length; i++)
      if(ev.results[i].isFinal) finalTxt += ev.results[i][0].transcript;
    if(finalTxt.trim()) runVoiceCommand(finalTxt);
  };
  rec.onerror = ev => { if(voiceCmdOn){ toast('Voice commands band ho gaye (' + (ev.error || 'error') + ')'); stopVoiceCommands(); } };
  rec.onend = ()=>{ if(voiceCmdOn){ try{ rec.start(); }catch(e){} } };
  try{
    rec.start();
    voiceCmdRec = rec;
    voiceCmdOn = true;
    setVoiceCmdUI();
    toast('Voice commands ON — bolo "pen", "blue", "undo", "new page"…');
  }catch(e){ toast('Mic start nahi hua'); }
}
const voiceCmdBtnEl = $('#voiceCmdBtn');
if(voiceCmdBtnEl) voiceCmdBtnEl.addEventListener('click', toggleVoiceCommands);

/* One-shot dictation from the recorder modal: spoken words become a
   typed text object on the current page. */
let vtRec = null, vtAcc = '';
function setVoiceTextUI(on){
  const b = $('#voiceTextBtn');
  if(b) b.textContent = on ? '⏹ Text band karo' : '🎙 Voice → Text';
}
function stopVoiceText(insert){
  if(vtRec){ try{ vtRec.onresult = null; vtRec.onend = null; vtRec.stop(); }catch(e){} vtRec = null; }
  setVoiceTextUI(false);
  if(insert && vtAcc.trim()) insertVoiceText(vtAcc);
  vtAcc = '';
}
function insertVoiceText(text){
  if(!state || !text.trim()) return;
  const words = text.trim().split(/\s+/);
  const lines = [];
  let line = '';
  for(const w of words){
    if((line + ' ' + w).trim().length > 36 && line){ lines.push(line); line = w; }
    else line = (line + ' ' + w).trim();
  }
  if(line) lines.push(line);
  const dark = curPage().paper === 'dark';
  const o = { type: 'text', id: uid(), x: 90, y: 170, text: lines.join('\n'),
    fontSize: 40, color: dark ? '#f5f5f5' : '#232946',
    fontFamily: TEXT_FONTS[state.settings.textFont] || TEXT_FONTS.caveat,
    w: 900, h: 48 * lines.length };
  measureText(o);
  const pg = curPage();
  pg.objects.push(o);
  pushHistory({ kind: 'add', pageId: pg.id, obj: o, index: pg.objects.length - 1 });
  redrawInk();
  scheduleSave();
  renderPageListSoon();
  toast('Voice text page par likh diya ✍');
}
const voiceTextBtnEl = $('#voiceTextBtn');
if(voiceTextBtnEl) voiceTextBtnEl.addEventListener('click', ()=>{
  if(vtRec){ stopVoiceText(true); return; }
  const SR = speechRecClass();
  if(!SR){ toast('Is device par voice-to-text support nahi hai'); return; }
  const rec = new SR();
  rec.lang = voiceLang();
  rec.continuous = true;
  rec.interimResults = false;
  vtAcc = '';
  rec.onresult = ev => {
    for(let i = ev.resultIndex; i < ev.results.length; i++)
      if(ev.results[i].isFinal) vtAcc += ev.results[i][0].transcript + ' ';
    const st = $('#recStatus');
    if(st) st.textContent = 'Suna: ' + vtAcc;
  };
  rec.onerror = ev => {
    const st = $('#recStatus');
    if(st) st.textContent = 'Voice band ho gaya (' + (ev.error || '') + ')';
    stopVoiceText(false);
  };
  try{
    rec.start();
    vtRec = rec;
    setVoiceTextUI(true);
    const st = $('#recStatus');
    if(st) st.textContent = 'Bolo — sun raha hoon… text page par likhne ke liye phir button dabao';
  }catch(e){ toast('Mic start nahi hua'); }
});

function openRecorder(){
  recBlob = null;
  $('#recTimer').textContent = '0:00';
  $('#recStatus').textContent = 'Tap record and speak — the audio is saved to this note.';
  $('#recToggleBtn').classList.remove('recording');
  const prev = $('#recPreview'); prev.hidden = true; prev.removeAttribute('src');
  $('#recSaveBtn').disabled = true;
  recorderModal.hidden = false;
}
function closeRecorder(){
  stopVoiceText(false);
  stopRecorderTracks();
  syncSession = null; recEntryId = null;
  recorderModal.hidden = true;
}
function stopRecorderTracks(){
  clearInterval(recTimerInt); recTimerInt = null;
  if(recStream){ recStream.getTracks().forEach(t => t.stop()); recStream = null; }
  if(recRecorder && recRecorder.state === 'recording'){ try{ recRecorder.stop(); }catch(e){} }
  recRecorder = null;
}
async function toggleRecording(){
  const btn = $('#recToggleBtn');
  if(recRecorder && recRecorder.state === 'recording'){ recRecorder.stop(); return; }
  if(!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined'){
    $('#recStatus').textContent = 'Recording isn’t supported in this browser.';
    return;
  }
  try{
    recStream = await navigator.mediaDevices.getUserMedia({ audio:true });
  }catch(e){
    $('#recStatus').textContent = 'Microphone access was denied. Allow it in the browser settings, then try again.';
    return;
  }
  recChunks = [];
  recRecorder = new MediaRecorder(recStream);
  recRecorder.ondataavailable = e =>{ if(e.data.size) recChunks.push(e.data); };
  recRecorder.onstop = ()=>{
    if(syncSession) syncSession.endedAt = Date.now();
    clearInterval(recTimerInt); recTimerInt = null;
    if(recStream){ recStream.getTracks().forEach(t => t.stop()); recStream = null; }
    btn.classList.remove('recording');
    recBlob = new Blob(recChunks, { type: (recRecorder && recRecorder.mimeType) || 'audio/webm' });
    const prev = $('#recPreview');
    prev.src = URL.createObjectURL(recBlob); prev.hidden = false;
    $('#recSaveBtn').disabled = false;
    $('#recStatus').textContent = 'Recorded — listen back, then tap Save.';
  };
  recRecorder.start();
  recEntryId = uid();
  if(state) syncSession = { noteId: state.id, recId: recEntryId, startedAt: Date.now(), endedAt: null };
  btn.classList.add('recording');
  $('#recStatus').textContent = 'Recording… tap the button again to stop.';
  $('#recSaveBtn').disabled = true;
  recStartAt = Date.now();
  clearInterval(recTimerInt);
  recTimerInt = setInterval(()=>{ $('#recTimer').textContent = fmtDur((Date.now()-recStartAt)/1000); }, 250);
}
$('#recToggleBtn').addEventListener('click', toggleRecording);
$('#recCancel').addEventListener('click', closeRecorder);
recorderModal.querySelector('[data-close-recorder]').addEventListener('click', closeRecorder);
$('#recSaveBtn').addEventListener('click', async ()=>{
  if(!recBlob || !state){ toast('Record something first'); return; }
  const secs = (Date.now() - recStartAt) / 1000;
  const dataUrl = await readDataURL(recBlob);
  state.recordings.unshift({
    id: recEntryId || uid(), name: `Recording · ${fmtDur(secs)}`, duration: Math.round(secs*1000),
    dataUrl, createdAt: Date.now()
  });
  if(state.type === 'handwritten' && state.recordings.length === 1 && state.pages[0].objects.length === 0)
    state.type = 'record';
  renderRecordings(); scheduleSave();
  closeRecorder();
  toast('Recording saved to this note');
});

/* ---------- Overview (from typed text) & Ask this note ---------- */
function collectNoteLines(){
  const lines = [];
  if(!state) return lines;
  for(const p of state.pages) for(const o of p.objects)
    if(o.type === 'text') o.text.split('\n').forEach(l =>{ const t = l.trim(); if(t) lines.push(t); });
  return lines;
}
let overviewLines = [];
$('#overviewBtn').addEventListener('click', ()=>{
  overviewLines = collectNoteLines().slice(0, 14);
  const content = $('#overviewContent');
  content.innerHTML = '';
  if(!overviewLines.length){
    const p = document.createElement('p'); p.className = 'ov-empty';
    p.textContent = 'No typed text in this note yet. Add text with the Text tool (T), then create an overview. Handwriting can’t be read offline, so it won’t appear here.';
    content.appendChild(p);
    $('#overviewAddBtn').hidden = true;
  } else {
    const p = document.createElement('p');
    p.textContent = `An overview page from the ${overviewLines.length} typed line${overviewLines.length > 1 ? 's' : ''} in this note:`;
    const ul = document.createElement('ul');
    overviewLines.forEach(l =>{ const li = document.createElement('li'); li.textContent = l.length > 180 ? l.slice(0,180) + '…' : l; ul.appendChild(li); });
    content.append(p, ul);
    $('#overviewAddBtn').hidden = false;
  }
  $('#overviewModal').hidden = false;
});
function closeOverview(){ $('#overviewModal').hidden = true; }
$('#overviewClose').addEventListener('click', closeOverview);
$('#overviewModal').querySelector('[data-close-overview]').addEventListener('click', closeOverview);
$('#overviewAddBtn').addEventListener('click', ()=>{
  if(!state || !overviewLines.length) return;
  const objs = [textObj(92, 170, 'Overview', 56, '#232946')];
  overviewLines.forEach((l, i) => objs.push(textObj(92, 270 + i*58, wrapText(l, 52), 37, '#333a4a')));
  const pg = makePage('lined', objs); pg.name = 'Overview';
  state.pages.push(pg);
  closeOverview();
  switchPage(state.pages.length - 1);
  toast('Overview page added');
});

function runAsk(q){
  const box = $('#askAnswer');
  box.innerHTML = ''; box.hidden = false;
  if(!state) return;
  const words = q.toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length > 2);
  const lines = collectNoteLines();
  let matches = words.length ? lines.filter(l => words.some(w => l.toLowerCase().includes(w))) : [];
  if((/pages?/.test(q.toLowerCase())) && !matches.length)
    matches = [`This note has ${state.pages.length} page${state.pages.length > 1 ? 's' : ''}.`];
  if(/record/.test(q.toLowerCase()) && !matches.length)
    matches = [`This note has ${state.recordings.length} recording${state.recordings.length === 1 ? '' : 's'}.`];
  if(!matches.length){
    box.textContent = 'I couldn’t find that in the typed text of this note. Try a word from the page — or add typed text with the Text tool (T).';
    return;
  }
  const head = document.createElement('div');
  head.textContent = 'From this note:';
  head.style.fontWeight = '700';
  const ul = document.createElement('ul');
  matches.slice(0,3).forEach(l =>{ const li = document.createElement('li'); li.textContent = l.length > 180 ? l.slice(0,180) + '…' : l; ul.appendChild(li); });
  box.append(head, ul);
}
$('#askForm').addEventListener('submit', e =>{ e.preventDefault(); const q = $('#askInput').value.trim(); if(q) runAsk(q); });
$('#askMicBtn').addEventListener('click', ()=>{
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if(!SR){ toast('Voice typing isn’t supported in this browser — type your question'); return; }
  const r = new SR();
  r.lang = navigator.language || 'en-US';
  r.interimResults = false;
  const btn = $('#askMicBtn');
  r.onstart = ()=> btn.classList.add('listening');
  r.onend = ()=> btn.classList.remove('listening');
  r.onerror = ()=>{ btn.classList.remove('listening'); toast('Couldn’t hear that — try typing'); };
  r.onresult = ev =>{ const t = ev.results[0][0].transcript; $('#askInput').value = t; runAsk(t); };
  try{ r.start(); }catch(e){ toast('Voice typing isn’t available right now'); }
});

/* ---------- Editor chrome extras ---------- */
$('#addPageQuick').addEventListener('click', ()=> addPage());
function ensurePanelOpen(){
  if(window.innerWidth <= 900){ if(!document.body.classList.contains('panel-open')) document.body.classList.add('panel-open'); }
  else document.body.classList.remove('panel-hidden');
}
$('#findBtn').addEventListener('click', ()=>{
  ensurePanelOpen();
  const inp = $('#askInput');
  setTimeout(()=> inp.focus(), 60);
});
$('#layersBtn').addEventListener('click', ()=>{
  ensurePanelOpen();
  setTimeout(()=> $('#palmToggle').scrollIntoView({ behavior:'smooth', block:'center' }), 80);
});
$('#toolbarCollapse').addEventListener('click', ()=>{
  document.body.classList.add('tools-hidden');
  $('#showToolbarBtn').hidden = false;
});
$('#showToolbarBtn').addEventListener('click', ()=>{
  document.body.classList.remove('tools-hidden');
  $('#showToolbarBtn').hidden = true;
});
const moreMenu = $('#moreMenu');
$('#moreBtn').addEventListener('click', e =>{ e.stopPropagation(); moreMenu.hidden = !moreMenu.hidden; });
moreMenu.addEventListener('click', e =>{ if(e.target.closest('button') && !e.target.closest('#deleteNoteBtn2')) moreMenu.hidden = true; });
$('#favoriteBtn').addEventListener('click', ()=>{
  if(!state) return;
  state.favorite = !state.favorite;
  syncFavShareButtons(); scheduleSave();
  toast(state.favorite ? 'Added to Favorites' : 'Removed from Favorites');
});
$('#shareBtn').addEventListener('click', ()=>{
  if(!state) return;
  state.shared = !state.shared;
  syncFavShareButtons(); scheduleSave();
  toast(state.shared ? 'Marked as Shared — find it under the Shared tab' : 'No longer shared');
});
document.addEventListener('click', e => {
  if(!e.target.closest('#editorTopRight')) moreMenu.hidden = true;
  if(!e.target.closest('.source-add-wrap')) sourceMenu.hidden = true;
  if(!e.target.closest('.home-sortwrap')) sortMenu.hidden = true;
});

/* ================= Auto-update =================
   Web/PWA: the server publishes version.json; "Update now" clears the
   service-worker cache and reloads fresh.
   Android APK: the bundled version.json can never change, so the app
   instead asks GitHub for the latest release (update.json / Releases API).
   If it is ahead, the popup's "Update now" downloads the APK through the
   native NotePadUpdater plugin and opens the Android installer — no
   browser download and no manual file hunting. Android still requires
   the user's final Install tap for sideloaded apps.
   To release: bump `latest` + notes in version.json, APP_VERSION here,
   and CACHE_VERSION in sw.js — all to the same number. CI then builds
   the APK and attaches update.json + NotePad-Pro.apk to the release. */
const APP_VERSION = '2.5.1';
const UPDATE_CHECK_MS = 5 * 60 * 1000;
const KEY_APPLIED = 'np_appliedVersion', KEY_SEEN = 'np_lastSeenVersion', KEY_DISMISSED = 'np_dismissedUpdate';
const KEY_PENDING = 'np_pendingAndroidUpdate';

function storeGet(k){ try{ return localStorage.getItem(k); }catch(e){ return null; } }
function storeSet(k, v){ try{ localStorage.setItem(k, v); }catch(e){} }
function storeRemove(k){ try{ localStorage.removeItem(k); }catch(e){} }
function cmpVer(a, b){
  const pa = String(a || '0').split('.').map(Number), pb = String(b || '0').split('.').map(Number);
  for(let i = 0; i < Math.max(pa.length, pb.length); i++){
    const d = (pa[i] || 0) - (pb[i] || 0);
    if(d) return d > 0 ? 1 : -1;
  }
  return 0;
}
function installedVersion(){
  const applied = storeGet(KEY_APPLIED);
  return (applied && cmpVer(applied, APP_VERSION) > 0) ? applied : APP_VERSION;
}
/* After an Android in-app update is actually installed, the new build
   finds its own version recorded as pending and marks it applied so the
   one-time "What's new" popup can show. If the user cancelled the
   installer, APP_VERSION is still older and the popup simply returns. */
function reconcilePendingUpdate(){
  const pending = storeGet(KEY_PENDING);
  if(pending && cmpVer(APP_VERSION, pending) >= 0){
    storeSet(KEY_APPLIED, pending);
    storeRemove(KEY_PENDING);
  }
}
function isNativeAndroid(){
  try{
    const C = window.Capacitor;
    if(!C) return false;
    const platform = typeof C.getPlatform === 'function' ? C.getPlatform() : '';
    if(platform === 'android') return true;
    return typeof C.isNativePlatform === 'function' && C.isNativePlatform() && platform !== 'web';
  }catch(e){ return false; }
}
function nativeUpdater(){
  try{
    const p = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.NotePadUpdater;
    return p && typeof p.downloadAndInstall === 'function' ? p : null;
  }catch(e){ return null; }
}
const UPDATE_REPO = 'adityapandit-bit/note-pad-pro-';
const UPDATE_JSON_URL = `https://github.com/${UPDATE_REPO}/releases/latest/download/update.json`;
const UPDATE_API_URL = `https://api.github.com/repos/${UPDATE_REPO}/releases/latest`;
function expectedApkUrl(version){
  return `https://github.com/${UPDATE_REPO}/releases/download/v${version}/NotePad-Pro.apk`;
}
async function fetchJson(url){
  const res = await fetch(url, { cache: 'no-store' });
  if(!res.ok) throw new Error('Request failed: ' + res.status);
  return res.json();
}
function notesFromReleaseBody(body){
  if(!body) return [];
  return String(body).split(/\r?\n/)
    .map(line => line.trim().replace(/^[-*•]\s*/, '').replace(/^#+\s*/, ''))
    .filter(line => line && !/^install:/i.test(line) && !/debug-signed APK/i.test(line))
    .slice(0, 8);
}
async function loadRemoteUpdateData(){
  try{
    const data = await fetchJson(UPDATE_JSON_URL);
    const latest = data.latest || data.version;
    if(latest){
      const notes = Array.isArray(data.notes) && data.notes.length ? data.notes
        : (data.releases && data.releases[latest] && data.releases[latest].notes) || [];
      return {
        ...data, latest, version: latest, force: !!data.force,
        apkUrl: data.apkUrl || expectedApkUrl(latest),
        releases: data.releases || { [latest]: { notes } }
      };
    }
  }catch(e){}
  try{
    const rel = await fetchJson(UPDATE_API_URL);
    const latest = String(rel.tag_name || '').replace(/^v/, '');
    if(latest){
      const asset = (rel.assets || []).find(a => a.name === 'NotePad-Pro.apk');
      const notes = notesFromReleaseBody(rel.body);
      const digest = asset && asset.digest ? String(asset.digest).replace(/^sha256:/i, '') : '';
      return {
        latest, version: latest, force: false,
        apkUrl: (asset && asset.browser_download_url) || expectedApkUrl(latest),
        sha256: digest, notes, releases: { [latest]: { notes } }
      };
    }
  }catch(e){}
  const rawUrls = [
    `https://raw.githubusercontent.com/${UPDATE_REPO}/arena%2F311627cd-note-pad-pro/version.json`,
    `https://raw.githubusercontent.com/${UPDATE_REPO}/main/version.json`
  ];
  for(const url of rawUrls){
    try{
      const data = await fetchJson(url);
      const latest = data.latest || data.version;
      if(latest) return { ...data, latest, version: latest, apkUrl: data.apkUrl || expectedApkUrl(latest) };
    }catch(e){}
  }
  return null;
}
async function loadUpdateData(){
  if(isNativeAndroid()){
    const remote = await loadRemoteUpdateData();
    if(remote) return remote;
  }
  const res = await fetch('version.json?' + Date.now(), { cache: 'no-store' });
  if(!res.ok) throw new Error('version.json unavailable');
  return res.json();
}
function releaseNotes(data, version){
  const n = data && data.releases && data.releases[version] && data.releases[version].notes;
  return (Array.isArray(n) && n.length) ? n : ['Performance improvements and bug fixes.'];
}
function fillNotesList(ul, notes){
  ul.innerHTML = '';
  notes.forEach(t =>{ const li = document.createElement('li'); li.textContent = t; ul.appendChild(li); });
}

let pendingUpdateData = null, updateCheckInFlight = false, lastUpdateCheckAt = 0;
let waitingWorker = null, swRegistration = null;

function maybeShowWhatsNew(data){
  reconcilePendingUpdate();
  const applied = storeGet(KEY_APPLIED);
  let lastSeen = storeGet(KEY_SEEN);
  if(!lastSeen){ storeSet(KEY_SEEN, APP_VERSION); lastSeen = APP_VERSION; }
  if(!applied || cmpVer(applied, lastSeen) <= 0) return false;
  $('#whatsNewVersion').textContent = 'v' + applied;
  $('#whatsNewTitle').textContent = `What’s new in v${applied}`;
  fillNotesList($('#whatsNewNotes'), releaseNotes(data, applied));
  $('#whatsNewModal').hidden = false;
  storeSet(KEY_SEEN, applied);
  return true;
}
function showUpdatePopup(data){
  const latest = data.latest || data.version;
  if(!latest) return;
  $('#updateCurrentVersion').textContent = 'v' + installedVersion();
  $('#updateNewVersion').textContent = 'v' + latest;
  fillNotesList($('#updateNotesList'), releaseNotes(data, latest));
  const force = !!data.force;
  $('#updateLaterBtn').hidden = force;
  $('#updateLaterBtn').disabled = false;
  $('#updateForceNote').hidden = !force;
  $('#updateProgress').hidden = true;
  const progressBar = $('#updateProgressBar');
  if(progressBar){ progressBar.style.width = '38%'; progressBar.style.animation = ''; }
  const nowBtn = $('#updateNowBtn');
  nowBtn.disabled = false; nowBtn.textContent = 'Update now';
  $('#updateModal').hidden = false;
}
function dismissUpdatePopup(){
  const latest = pendingUpdateData && (pendingUpdateData.latest || pendingUpdateData.version);
  if(latest) storeSet(KEY_DISMISSED, JSON.stringify({ version: latest, at: Date.now() }));
  $('#updateModal').hidden = true;
}
async function checkForUpdates(opts){
  opts = opts || {};
  if(updateCheckInFlight) return false;
  updateCheckInFlight = true;
  lastUpdateCheckAt = Date.now();
  try{
    const data = await loadUpdateData();
    pendingUpdateData = data;
    maybeShowWhatsNew(data);
    const latest = data.latest || data.version;
    if(!latest) throw new Error('no version in version.json');
    const inst = installedVersion();
    if(cmpVer(latest, inst) > 0){
      if(!opts.manual){
        let dismissed = null;
        try{ dismissed = JSON.parse(storeGet(KEY_DISMISSED) || 'null'); }catch(e){}
        const snoozed = dismissed && dismissed.version === latest &&
          (Date.now() - dismissed.at) < 24 * 60 * 60 * 1000;
        if(snoozed && !data.force) return false;
      }
      showUpdatePopup(data);
      return true;
    }
    if(opts.manual) toast(`You’re up to date — v${inst} is the latest version`);
    return false;
  }catch(e){
    maybeShowWhatsNew(null);
    if(opts.manual) toast('Couldn’t check for updates right now (offline, or opened as a local file)');
    return false;
  }finally{
    updateCheckInFlight = false;
  }
}
async function applyAndroidUpdate(data, latest){
  const nowBtn = $('#updateNowBtn'), laterBtn = $('#updateLaterBtn'), prog = $('#updateProgress');
  const bar = $('#updateProgressBar');
  const resetButtons = () => {
    nowBtn.disabled = false; laterBtn.disabled = false; nowBtn.textContent = 'Update now';
    prog.hidden = true;
    if(bar){ bar.style.width = '38%'; bar.style.animation = ''; }
  };
  nowBtn.disabled = true; laterBtn.disabled = true; nowBtn.textContent = 'Downloading update…';
  prog.hidden = false;
  if(bar){ bar.style.width = '4%'; bar.style.animation = 'none'; }
  storeSet(KEY_PENDING, latest);
  const apkUrl = data.apkUrl || expectedApkUrl(latest);
  const plug = nativeUpdater();
  let listener = null;
  try{
    if(plug && typeof plug.addListener === 'function'){
      try{
        listener = await plug.addListener('downloadProgress', ev => {
          const pct = ev && typeof ev.percent === 'number' ? Math.max(4, Math.min(100, Math.round(ev.percent))) : null;
          if(pct != null){
            if(bar) bar.style.width = pct + '%';
            nowBtn.textContent = `Downloading… ${pct}%`;
          }
        });
      }catch(e){}
    }
    if(plug){
      const res = await plug.downloadAndInstall({ url: apkUrl, sha256: data.sha256 || '' });
      try{ if(listener && listener.remove) listener.remove(); }catch(e){}
      $('#updateModal').hidden = true;
      resetButtons();
      if(res && res.needsInstallPermission){
        toast('Pehle “Install unknown apps” permission allow karo, phir Check for updates se Update now dobara tap karo');
      } else {
        toast('Installer khul gaya hai — wahan Install tap kar do');
      }
      return;
    }
    window.open(apkUrl, '_blank');
    $('#updateModal').hidden = true;
    resetButtons();
    toast('APK download khul gaya hai — download karke install kar do');
  }catch(e){
    try{ if(listener && listener.remove) listener.remove(); }catch(err){}
    resetButtons();
    toast('Update download nahi ho paya — internet check karke dobara try karo');
  }
}
async function applyUpdate(){
  const data = pendingUpdateData;
  const latest = data && (data.latest || data.version);
  if(!latest) return;
  if(isNativeAndroid()) return applyAndroidUpdate(data, latest);
  const nowBtn = $('#updateNowBtn'), laterBtn = $('#updateLaterBtn');
  nowBtn.disabled = true; nowBtn.textContent = 'Updating…';
  laterBtn.disabled = true;
  $('#updateProgress').hidden = false;
  storeSet(KEY_APPLIED, latest);
  try{ if(waitingWorker) waitingWorker.postMessage({ type:'SKIP_WAITING' }); }catch(e){}
  try{
    if('serviceWorker' in navigator){
      const reg = await navigator.serviceWorker.getRegistration();
      if(reg) await reg.unregister();
    }
    if('caches' in window){
      const keys = await caches.keys();
      await Promise.all(keys.map(k => caches.delete(k)));
    }
  }catch(e){}
  await new Promise(r => setTimeout(r, 700));
  const url = new URL(window.location.href);
  url.searchParams.set('v', latest);
  window.location.href = url.toString();
}
$('#updateNowBtn').addEventListener('click', applyUpdate);
$('#updateLaterBtn').addEventListener('click', dismissUpdatePopup);
$('#updateModal').querySelector('[data-dismiss-update]').addEventListener('click', ()=>{
  if(pendingUpdateData && pendingUpdateData.force) return;
  dismissUpdatePopup();
});
$('#whatsNewCloseBtn').addEventListener('click', ()=>{ $('#whatsNewModal').hidden = true; });
$('#whatsNewModal').querySelector('[data-close-whatsnew]').addEventListener('click', ()=>{ $('#whatsNewModal').hidden = true; });
document.querySelectorAll('.check-updates-btn').forEach(b =>
  b.addEventListener('click', ()=> checkForUpdates({ manual: true })));

function scheduleAutoUpdateChecks(){
  setTimeout(()=> checkForUpdates(), 1500);
  setInterval(()=>{
    if(document.hidden) return;
    checkForUpdates();
    if(swRegistration && swRegistration.update) swRegistration.update().catch(()=>{});
  }, UPDATE_CHECK_MS);
  const maybeAuto = ()=>{ if(Date.now() - lastUpdateCheckAt > 60000) checkForUpdates(); };
  document.addEventListener('visibilitychange', ()=>{ if(!document.hidden) maybeAuto(); });
  window.addEventListener('focus', maybeAuto);
}
function registerServiceWorker(){
  if(!('serviceWorker' in navigator) || !/^https?:/.test(window.location.protocol)) return;
  navigator.serviceWorker.register('sw.js').then(reg => {
    swRegistration = reg;
    if(reg.waiting && navigator.serviceWorker.controller) waitingWorker = reg.waiting;
    reg.addEventListener('updatefound', ()=>{
      const nw = reg.installing; if(!nw) return;
      nw.addEventListener('statechange', ()=>{
        if(nw.state === 'installed' && navigator.serviceWorker.controller){
          waitingWorker = nw;
          if(pendingUpdateData) showUpdatePopup(pendingUpdateData);
          else checkForUpdates();
        }
      });
    });
  }).catch(()=>{});
}

/* ================= Lazy CDN helpers (PDF + OCR) ================= */
function loadScript(src){
  return new Promise((res, rej)=>{
    const s = document.createElement('script');
    s.src = src; s.onload = res; s.onerror = () => rej(new Error('script load failed: ' + src));
    document.head.appendChild(s);
  });
}
let pdfJsPromise = null;
function ensurePdfJs(){
  if(window.pdfjsLib){
    try{
      if(window.pdfjsLib.GlobalWorkerOptions && !window.pdfjsLib.GlobalWorkerOptions.workerSrc)
        window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
    }catch(e){}
    return Promise.resolve(window.pdfjsLib);
  }
  if(!pdfJsPromise){
    pdfJsPromise = loadScript('https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js')
      .then(()=> ensurePdfJs())
      .catch(e =>{ pdfJsPromise = null; throw e; });
  }
  return pdfJsPromise;
}
let tesseractPromise = null;
function ensureTesseract(){
  if(window.Tesseract) return Promise.resolve(window.Tesseract);
  if(!tesseractPromise){
    tesseractPromise = loadScript('https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js')
      .then(()=> window.Tesseract || Promise.reject(new Error('Tesseract missing')))
      .catch(e =>{ tesseractPromise = null; throw e; });
  }
  return tesseractPromise;
}
function readArrayBuffer(blob){
  if(blob.arrayBuffer) return blob.arrayBuffer();
  return new Promise((res, rej)=>{
    const r = new FileReader();
    r.onload = ()=> res(r.result); r.onerror = rej; r.readAsArrayBuffer(blob);
  });
}

/* ================= PDF import (pages become writable pages) ================= */
const PDF_MAX_PAGES = 20;
async function importPdfFile(file, mode){
  let pdfjs;
  try{
    pdfjs = await ensurePdfJs();
  }catch(e){
    toast('PDF engine load nahi hua (internet chahiye) — file attach kar di hai');
    importOtherFile(file, mode);
    return;
  }
  try{
    toast(`PDF khul raha hai: ${file.name}`);
    const buf = await readArrayBuffer(file);
    const doc = await pdfjs.getDocument({ data: buf }).promise;
    const total = doc.numPages;
    const limit = Math.min(total, PDF_MAX_PAGES);
    const pages = [];
    for(let i = 1; i <= limit; i++){
      toast(`PDF import ho raha hai… page ${i} / ${limit}`);
      const page = await doc.getPage(i);
      const vp1 = page.getViewport({ scale: 1 });
      let scale = 1128 / vp1.width;
      if(vp1.height * scale > 1620) scale = 1620 / vp1.height;
      const vp = page.getViewport({ scale });
      const canvas = document.createElement('canvas');
      canvas.width = Math.floor(vp.width); canvas.height = Math.floor(vp.height);
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, viewport: vp }).promise;
      const w = canvas.width, h = canvas.height;
      pages.push(makePage('blank', [{
        type:'image', id:uid(), src: canvas.toDataURL('image/jpeg', 0.82),
        x: Math.round((PAGE_W - w) / 2), y: Math.round((PAGE_H - h) / 2), w, h
      }]));
    }
    pages.forEach((p, i) => p.name = `Page ${i + 1}`);
    if(!pages.length) throw new Error('no pages');
    const suffix = total > limit ? ` (pehle ${limit} page, total ${total} hai)` : '';
    if(mode === 'attach-page' && state){
      const insertAt = state.current + 1;
      state.pages.splice(insertAt, 0, ...pages);
      switchPage(insertAt);
      toast(`PDF ke ${limit} page attach ho gaye${suffix} — unpar likho!`);
    } else {
      createAndOpen(blankNote('file', {
        name: file.name.replace(/\.[^.]+$/, '') || 'PDF note',
        paper:'blank', color:'#232946', pages
      }));
      toast(`PDF import ho gaya${suffix} — likhna shuru karo`);
    }
  }catch(e){
    console.error(e);
    toast('PDF padh nahi paya — file attach kar di hai');
    importOtherFile(file, mode);
  }
}

/* ================= Lasso ================= */
let selectedObjects = [];
let lassoActive = null;
const HANDLE_SIZE = 38;

function objectBBox(o){
  if(o.type === 'stroke'){
    if(!o.points || !o.points.length) return null;
    let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
    for(const p of o.points){
      if(p.x < x1) x1 = p.x; if(p.y < y1) y1 = p.y;
      if(p.x > x2) x2 = p.x; if(p.y > y2) y2 = p.y;
    }
    const pad = 16;
    return { x: x1 - pad, y: y1 - pad, w: (x2 - x1) + pad * 2, h: (y2 - y1) + pad * 2 };
  }
  if(o.type === 'text'){
    measureText(o);
    return { x: o.x - 6, y: o.y - o.fontSize - 6, w: Math.max(40, o.w || 320) + 12, h: Math.max(o.fontSize, o.h || o.fontSize) + 16 };
  }
  if(o.type === 'image') return { x: o.x, y: o.y, w: o.w, h: o.h };
  return null;
}
function groupBBox(objs){
  let g = null;
  for(const o of objs){
    const b = objectBBox(o); if(!b) continue;
    if(!g) g = { ...b };
    else{
      const x2 = Math.max(g.x + g.w, b.x + b.w), y2 = Math.max(g.y + g.h, b.y + b.h);
      g.x = Math.min(g.x, b.x); g.y = Math.min(g.y, b.y);
      g.w = x2 - g.x; g.h = y2 - g.y;
    }
  }
  return g;
}
function pointInRect(pos, r, expand){
  expand = expand || 0;
  return pos.x >= r.x - expand && pos.x <= r.x + r.w + expand && pos.y >= r.y - expand && pos.y <= r.y + r.h + expand;
}
function pointInPolygon(pos, poly){
  let inside = false;
  for(let i = 0, j = poly.length - 1; i < poly.length; j = i++){
    const xi = poly[i].x, yi = poly[i].y, xj = poly[j].x, yj = poly[j].y;
    const hit = ((yi > pos.y) !== (yj > pos.y)) && (pos.x < (xj - xi) * (pos.y - yi) / (yj - yi) + xi);
    if(hit) inside = !inside;
  }
  return inside;
}
function handleRect(g){
  return { x: g.x + g.w - HANDLE_SIZE / 2, y: g.y + g.h - HANDLE_SIZE / 2, w: HANDLE_SIZE, h: HANDLE_SIZE };
}
function clearLassoOverlay(){
  if(!lassoCtx || !lassoCanvas) return;
  lassoCtx.save();
  lassoCtx.setTransform(1, 0, 0, 1, 0, 0);
  lassoCtx.clearRect(0, 0, lassoCanvas.width, lassoCanvas.height);
  lassoCtx.restore();
}
function updateSelectionBar(){
  const bar = $('#selectionBar'); if(!bar) return;
  bar.hidden = !selectedObjects.length;
  if(selectedObjects.length) $('#selectionInfo').textContent = `${selectedObjects.length} selected`;
}
function clearSelection(){
  selectedObjects = [];
  updateSelectionBar();
  clearLassoOverlay();
}
function setSelection(objs){
  selectedObjects = objs || [];
  updateSelectionBar();
  drawSelectionOverlay();
}
function drawSelectionOverlay(){
  if(!lassoCtx) return;
  lassoCtx.save();
  lassoCtx.setTransform(RENDER, 0, 0, RENDER, 0, 0);
  lassoCtx.clearRect(0, 0, PAGE_W, PAGE_H);
  if(lassoActive && lassoActive.mode === 'draw' && lassoActive.path.length){
    const path = lassoActive.path;
    lassoCtx.beginPath();
    lassoCtx.moveTo(path[0].x, path[0].y);
    for(let i = 1; i < path.length; i++) lassoCtx.lineTo(path[i].x, path[i].y);
    if(path.length > 2) lassoCtx.closePath();
    lassoCtx.setLineDash([16, 11]);
    lassoCtx.lineWidth = 3.5;
    lassoCtx.strokeStyle = '#5b8cff';
    lassoCtx.stroke();
    if(path.length > 2){
      lassoCtx.fillStyle = 'rgba(91,140,255,.08)';
      lassoCtx.fill();
    }
  }
  if(selectedObjects.length){
    const g = groupBBox(selectedObjects);
    if(g){
      lassoCtx.setLineDash([16, 11]);
      lassoCtx.lineWidth = 3.5;
      lassoCtx.strokeStyle = '#5b8cff';
      lassoCtx.fillStyle = 'rgba(91,140,255,.07)';
      lassoCtx.beginPath();
      if(lassoCtx.roundRect) lassoCtx.roundRect(g.x, g.y, g.w, g.h, 14);
      else lassoCtx.rect(g.x, g.y, g.w, g.h);
      lassoCtx.fill(); lassoCtx.stroke();
      lassoCtx.setLineDash([]);
      const hr = handleRect(g);
      lassoCtx.fillStyle = '#ffffff';
      lassoCtx.strokeStyle = '#5b8cff';
      lassoCtx.lineWidth = 3;
      lassoCtx.beginPath();
      if(lassoCtx.roundRect) lassoCtx.roundRect(hr.x, hr.y, hr.w, hr.h, 8);
      else lassoCtx.rect(hr.x, hr.y, hr.w, hr.h);
      lassoCtx.fill(); lassoCtx.stroke();
    }
  }
  lassoCtx.restore();
}
function snapshotObjects(objs){ return JSON.parse(JSON.stringify(objs)); }
function shiftObject(o, dx, dy){
  if(o.type === 'stroke') o.points.forEach(p =>{ p.x += dx; p.y += dy; });
  else if(o.type === 'text' || o.type === 'image'){ o.x += dx; o.y += dy; }
}
function transformFromBase(obj, base, dx, dy, scale, anchor){
  if(obj.type === 'stroke'){
    obj.points = base.points.map(p => ({
      x: anchor.x + (p.x - anchor.x) * scale + dx,
      y: anchor.y + (p.y - anchor.y) * scale + dy,
      p: p.p, tiltX: p.tiltX, tiltY: p.tiltY
    }));
  } else if(obj.type === 'text'){
    obj.x = anchor.x + (base.x - anchor.x) * scale + dx;
    obj.y = anchor.y + (base.y - anchor.y) * scale + dy;
    obj.fontSize = base.fontSize * scale;
    measureText(obj);
  } else if(obj.type === 'image'){
    obj.x = anchor.x + (base.x - anchor.x) * scale + dx;
    obj.y = anchor.y + (base.y - anchor.y) * scale + dy;
    obj.w = base.w * scale;
    obj.h = base.h * scale;
  }
}
function handleLassoDown(e){
  if(editingEl) closeTextEditor(false);
  const pos = pointFromEvent(e);
  const base = { pointerId: e.pointerId, startPos: pos, moved: false, before: null, anchor: null };
  if(selectedObjects.length){
    const g = groupBBox(selectedObjects);
    if(g && pointInRect(pos, handleRect(g), 10)){
      lassoActive = { ...base, mode: 'resize', before: snapshotObjects(selectedObjects), anchor: { x: g.x, y: g.y } };
      return;
    }
    if(g && pointInRect(pos, g, 8)){
      lassoActive = { ...base, mode: 'move', before: snapshotObjects(selectedObjects), anchor: { x: 0, y: 0 } };
      return;
    }
    clearSelection();
  }
  lassoActive = { ...base, mode: 'draw', path: [pos] };
  drawSelectionOverlay();
}
function handleLassoMove(e){
  if(!lassoActive) return;
  const pos = pointFromEvent(e);
  const a = lassoActive;
  if(a.mode === 'draw'){
    const last = a.path[a.path.length - 1];
    if(Math.hypot(pos.x - last.x, pos.y - last.y) > 2) a.path.push(pos);
    drawSelectionOverlay();
    return;
  }
  if(a.mode === 'move'){
    const dx = pos.x - a.startPos.x, dy = pos.y - a.startPos.y;
    if(Math.abs(dx) > 1 || Math.abs(dy) > 1) a.moved = true;
    selectedObjects.forEach((obj, i) => transformFromBase(obj, a.before[i], dx, dy, 1, a.anchor));
  } else if(a.mode === 'resize'){
    const anchor = a.anchor;
    const gb = groupBBox(a.before);
    const startW = Math.max(24, (gb ? gb.x + gb.w : anchor.x + 24) - anchor.x);
    let scale = (pos.x - anchor.x) / startW;
    scale = Math.min(3.5, Math.max(0.15, scale));
    if(Math.abs(scale - 1) > 0.01) a.moved = true;
    selectedObjects.forEach((obj, i) => transformFromBase(obj, a.before[i], 0, 0, scale, anchor));
  }
  redrawInk();
  drawSelectionOverlay();
}
function finishLassoDrag(){
  const a = lassoActive;
  if(!a) return;
  lassoActive = null;
  if(a.mode === 'draw'){
    const path = a.path;
    if(path.length > 2){
      const sel = curPage().objects.filter(o => {
        if(o.type === 'stroke') return o.points.some(p => pointInPolygon(p, path));
        const b = objectBBox(o); if(!b) return false;
        const corners = [
          { x: b.x, y: b.y }, { x: b.x + b.w, y: b.y },
          { x: b.x, y: b.y + b.h }, { x: b.x + b.w, y: b.y + b.h },
          { x: b.x + b.w / 2, y: b.y + b.h / 2 }
        ];
        return corners.some(c => pointInPolygon(c, path));
      });
      setSelection(sel);
      if(sel.length) toast(`${sel.length} selected — drag to move, corner dot to resize`);
      return;
    }
    drawSelectionOverlay();
    return;
  }
  if(a.moved){
    pushHistory({ kind: 'replace', pageId: curPage().id, before: a.before, after: snapshotObjects(selectedObjects) });
    scheduleSave(); renderPageListSoon();
  }
  drawSelectionOverlay();
}
function cancelLassoDrag(){
  if(!lassoActive) return;
  lassoActive = null;
  drawSelectionOverlay();
}
function deleteSelection(){
  if(!selectedObjects.length || !state) return;
  const pg = curPage();
  const items = selectedObjects
    .map(obj => ({ obj, index: pg.objects.indexOf(obj) }))
    .filter(it => it.index > -1)
    .sort((x, y) => x.index - y.index);
  if(!items.length) return;
  pushHistory({ kind: 'remove', pageId: pg.id, items });
  items.forEach(it => removeObject(pg.id, it.obj));
  clearSelection();
  redrawInk(); scheduleSave(); renderPageListSoon();
  toast('Selection deleted — Ctrl+Z se wapas aayega');
}
function duplicateSelection(){
  if(!selectedObjects.length || !state) return;
  const pg = curPage();
  const clones = snapshotObjects(selectedObjects);
  clones.forEach(c =>{ c.id = uid(); shiftObject(c, 40, 40); });
  const start = pg.objects.length;
  clones.forEach(c => pg.objects.push(c));
  pushHistory({ kind: 'addMany', pageId: pg.id, items: clones.map((obj, i) => ({ obj, index: start + i })) });
  redrawInk(); scheduleSave(); renderPageListSoon();
  setSelection(clones);
  toast('Duplicate ban gaya');
}
$('#selectionDelete').addEventListener('click', deleteSelection);
$('#selectionDuplicate').addEventListener('click', duplicateSelection);
$('#selectionDone').addEventListener('click', clearSelection);

/* ================= OCR: handwriting -> typed text ================= */
let ocrRunning = false, ocrCancelled = false, ocrInsertPos = null;
function buildOCRImage(objects){
  const c = document.createElement('canvas');
  c.width = PAGE_W * 2; c.height = PAGE_H * 2;
  const x = c.getContext('2d');
  x.fillStyle = '#ffffff'; x.fillRect(0, 0, c.width, c.height);
  x.scale(2, 2);
  for(const o of objects){
    if(o.type !== 'stroke' || o.tool === 'eraser') continue;
    x.save();
    x.globalCompositeOperation = 'source-over';
    x.globalAlpha = 1;
    x.fillStyle = '#000000';
    x.strokeStyle = '#000000';
    traceRibbonPath(x, strokeSamples(o));
    x.restore();
  }
  return c;
}
function wrapWords(text, perLine){
  const out = [];
  text.split('\n').forEach(par => {
    const words = par.split(/\s+/).filter(Boolean);
    if(!words.length){ out.push(''); return; }
    let line = words[0];
    for(let i = 1; i < words.length; i++){
      if((line + ' ' + words[i]).length > perLine){ out.push(line); line = words[i]; }
      else line += ' ' + words[i];
    }
    out.push(line);
  });
  return out.join('\n');
}
function openOCRModal(){
  $('#ocrResult').value = '';
  $('#ocrInsertBtn').disabled = true;
  $('#ocrStatus').textContent = 'Selected handwriting read hoga yahan. Pehli baar language model download hoga (internet chahiye).';
  $('#ocrProgressWrap').hidden = true;
  $('#ocrProgressBar').style.width = '4%';
  $('#ocrModal').hidden = false;
}
function closeOCRModal(){
  if(ocrRunning) ocrCancelled = true;
  $('#ocrModal').hidden = true;
}
async function runOCR(){
  if(!state || ocrRunning) return;
  const targets = selectedObjects.filter(o => o.type === 'stroke' && o.tool !== 'eraser');
  if(!targets.length){
    toast('Pehle Lasso se handwriting circle karo — ya ⋯ menu se pura page recognize karo');
    return;
  }
  ocrRunning = true; ocrCancelled = false;
  const btn = $('#ocrRunBtn'), bar = $('#ocrProgressBar'), status = $('#ocrStatus');
  btn.disabled = true;
  $('#ocrProgressWrap').hidden = false;
  bar.style.width = '5%';
  status.textContent = 'OCR engine load ho raha hai…';
  try{
    const T = await ensureTesseract();
    if(ocrCancelled){ status.textContent = 'Cancelled.'; return; }
    status.textContent = 'Padh raha hai… pehli baar language download mein time lagega.';
    const img = buildOCRImage(targets);
    const lang = $('#ocrLangSelect').value || 'eng';
    const { data } = await T.recognize(img, lang, {
      logger: m => {
        if(ocrCancelled) return;
        if(m.status === 'recognizing text' && m.progress != null){
          const pct = Math.round(m.progress * 100);
          bar.style.width = pct + '%';
          status.textContent = `Padh raha hai… ${pct}%`;
        } else if(m.status === 'loading language traineddata'){
          status.textContent = 'Language model download ho raha hai…';
        }
      }
    });
    if(ocrCancelled){ status.textContent = 'Cancelled.'; return; }
    const text = (data.text || '').trim();
    $('#ocrResult').value = text;
    $('#ocrInsertBtn').disabled = !text;
    bar.style.width = '100%';
    status.textContent = text
      ? 'Ho gaya — text edit karke Insert dabao, page par typed text banega.'
      : 'Kuch padh nahi paya. Saaf aur badi writing select karke dobara Recognize dabao.';
    const g = groupBBox(targets);
    ocrInsertPos = g
      ? { x: Math.min(PAGE_W - 760, Math.max(30, g.x)), y: Math.min(PAGE_H - 140, Math.max(90, g.y + g.h + 90)) }
      : { x: 100, y: 220 };
  }catch(e){
    console.error(e);
    if(!ocrCancelled)
      status.textContent = 'OCR fail ho gaya. Pehli baar internet chahiye language model download ke liye — connection check karke dobara Recognize dabao.';
  }finally{
    ocrRunning = false;
    btn.disabled = false;
    setTimeout(()=>{ if(!ocrRunning) $('#ocrProgressWrap').hidden = true; }, 900);
  }
}
$('#selectionOCR').addEventListener('click', ()=>{
  if(!selectedObjects.filter(o => o.type === 'stroke' && o.tool !== 'eraser').length){
    toast('Selection mein koi handwriting nahi hai');
    return;
  }
  openOCRModal();
  runOCR();
});
$('#ocrMenuBtn').addEventListener('click', ()=>{
  const strokes = curPage().objects.filter(o => o.type === 'stroke' && o.tool !== 'eraser');
  if(!strokes.length){ toast('Is page par koi handwriting nahi mili'); return; }
  setSelection(strokes);
  setTool('lasso');
  openOCRModal();
  runOCR();
});
$('#ocrRunBtn').addEventListener('click', runOCR);
$('#ocrCloseBtn').addEventListener('click', closeOCRModal);
$('#ocrModal').querySelector('[data-close-ocr]').addEventListener('click', closeOCRModal);
$('#ocrCopyBtn').addEventListener('click', async ()=>{
  const t = $('#ocrResult').value;
  if(!t){ toast('Copy karne ke liye pehle kuch recognize karo'); return; }
  try{ await navigator.clipboard.writeText(t); toast('Copied'); }
  catch(e){ $('#ocrResult').select(); document.execCommand && document.execCommand('copy'); toast('Copied'); }
});
$('#ocrInsertBtn').addEventListener('click', ()=>{
  const text = $('#ocrResult').value.trim();
  if(!text || !state) return;
  const pos = ocrInsertPos || { x: 100, y: 220 };
  const wrapped = wrapWords(text, 42);
  const o = {
    type:'text', id: uid(), x: pos.x, y: pos.y, text: wrapped,
    fontSize: 36, color: curPage().paper === 'dark' ? '#f5f5f5' : '#232946',
    fontFamily: 'Inter, sans-serif', w: 760, h: 44 * wrapped.split('\n').length
  };
  curPage().objects.push(o);
  measureText(o);
  pushHistory({ kind:'add', pageId: curPage().id, obj: o, index: curPage().objects.length - 1 });
  closeOCRModal();
  redrawInk(); scheduleSave(); renderPageListSoon();
  toast('Typed text page par insert ho gaya');
});

/* ---------------- Init ---------------- */
function setupCanvases(){
  [paperCanvas, inkCanvas, lassoCanvas].forEach(c => {
    c.width = PAGE_W * RENDER; c.height = PAGE_H * RENDER;
    c.style.width = PAGE_W + 'px'; c.style.height = PAGE_H + 'px';
  });
}

function init(){
  setupCanvases();
  pageStack.style.width = PAGE_W + 'px';
  pageStack.style.height = PAGE_H + 'px';
  stage.dataset.tool = 'pen';
  syncHistoryButtons();

  /* The app opens on the Home library, just like the reference app. */
  homeView.hidden = false;
  editorView.hidden = true;
  document.body.dataset.screen = 'home';
  updateGreeting();
  renderFolders();
  renderNotes();

  /* Auto-update: check the published version now and periodically */
  const vLabel = $('#appVersionLabel'); if(vLabel) vLabel.textContent = 'v' + APP_VERSION;
  scheduleAutoUpdateChecks();
  registerServiceWorker();

  /* Re-measure / re-render once the handwriting font arrives */
  if(document.fonts?.ready){
    document.fonts.ready.then(()=>{
      if(state && !editorView.hidden){
        state.pages.forEach(p => p.objects.forEach(measureText));
        redrawInk(); renderPageList();
      }
      renderNotes();
    });
  }

  let resizeTimer;
  window.addEventListener('resize', ()=>{
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(()=>{ if(!editorView.hidden) fitPage(); }, 120);
  });
}

init();

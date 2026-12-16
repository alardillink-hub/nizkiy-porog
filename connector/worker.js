// Коннектор «Низкий порог» для Claude (удалённый MCP-сервер) — Cloudflare Worker.
// Claude вызывает инструменты; воркер передаёт их скрипту сайта (те же команды ?action=ai).
// Переменные воркера (Settings → Variables and Secrets):
//   AI_KEY  — ключ нейросети с доски («ещё ⋯ → нейросеть на доске»), тип Secret
//   PATH    — длинное случайное слово; адрес коннектора: https://<воркер>/<PATH>/mcp, тип Secret
//   GAS_URL — адрес скрипта сайта (необязательно, по умолчанию — ниже)
const GAS = 'https://script.google.com/macros/s/AKfycbxwQ-W0itpOOeBmPsrflp4a5NITV19HF-KqYHNrLxot_dWN73yld1zqDF1ceWaDoVeG/exec';

const INSTRUCTIONS = 'Доска и текст сценария «Низкий порог». Сначала читай (read_board по эпизоду, list_scenes, read_scene), потом правь. ' +
  'Id элементов доски — в квадратных скобках в read_board. Текст правь edit_scene с rev и номерами абзацев из read_scene; на «ошибка: версия» перечитай сцену. ' +
  'После правок текста — lint_scene. Если ошиблась — undo. Пиши в манере автора: ремарки только о видимом и слышимом, без нейрошлака (почти, ровно, форма, замирает, долго смотрит, ремарки-интонации в скобках, цепочки эпитетов). Не вырезай шутки и находки. Не трогай cfg-lint.';

const ep = { type: 'integer', description: 'номер эпизода' };
const n = { type: 'integer', description: 'номер сцены в эпизоде, с 1' };
const TOOLS = [
  { name: 'read_board', description: 'Доска сценария текстом: эпизоды, сцены с плашками, ружья, персонажи, связи. С ep — только этот эпизод (короче).',
    inputSchema: { type: 'object', properties: { ep } }, map: a => ({ do: 'board', ep: a.ep }), ro: 1 },
  { name: 'list_scenes', description: 'Список сцен эпизода в тексте сценария: номер, заголовок, число абзацев, версия rev.',
    inputSchema: { type: 'object', properties: { ep }, required: ['ep'] }, map: a => ({ do: 'scenes', ep: a.ep }), ro: 1 },
  { name: 'read_scene', description: 'Текст сцены с номерами абзацев и версией rev (нужна для правки). Пустые строки не нумеруются; у не-ремарок в скобках вид: имя, реплика.',
    inputSchema: { type: 'object', properties: { ep, n }, required: ['ep', 'n'] }, map: a => ({ do: 'scene', ep: a.ep, n: a.n }), ro: 1 },
  { name: 'lint_scene', description: 'Проходы по тексту сцены по правилам автора: нейрошлак, канцелярит, повторы, эпитеты, ремарки в скобках и др., с номерами абзацев.',
    inputSchema: { type: 'object', properties: { ep, n }, required: ['ep', 'n'] }, map: a => ({ do: 'lint', ep: a.ep, n: a.n }), ro: 1 },
  { name: 'edit_scene', description: 'Правки текста одной сцены за раз. Номера абзацев p — как в read_scene (сервер сам применит их в верном порядке). text_set заменяет абзац, text_add вставляет после p (p=0 — в начало; as: ремарка|имя|реплика, без as — как абзац p), text_del удаляет. Перенос строки внутри абзаца — \\n. Форматирование внутри заменённого абзаца не сохраняется.',
    inputSchema: { type: 'object', properties: { ep, n, rev: { type: 'integer', description: 'версия из read_scene' },
      edits: { type: 'array', items: { type: 'object', properties: { do: { type: 'string', enum: ['text_set', 'text_add', 'text_del'] }, p: { type: 'integer' }, text: { type: 'string' }, as: { type: 'string', enum: ['ремарка', 'имя', 'реплика'] } }, required: ['do', 'p'] } } },
      required: ['ep', 'n', 'rev', 'edits'] }, map: a => ({ do: 'text_batch', ep: a.ep, n: a.n, rev: a.rev, edits: a.edits }) },
  { name: 'edit_board', description: 'Команды доски по порядку (при ошибке остальные не выполняются). Каждая — объект с do и полями:\n' +
      'card {frame, title, after?, place?, who? "имя, имя", status? idea|writing|done, act? номер ряда, line? A|B|C} — новая сцена;\n' +
      'plate {card, text, k? desc|line|beat|gcd|q, who?, label?, after? id плашки} — плашка в сцену;\n' +
      'set {id, …поля} — изменить: сцена title place who from to sign(+|-) top0 top1 status act line; плашка text k who label goal conflict outcome ask done card; рамка title acts(JSON); ружьё name note kind; персонаж name want need lie tics note st; пустое значение очищает;\n' +
      'gun {name, kind? gun|run|fact, note?}; mark {plate, gun, s} — этапы gun: load remind fire, run: set call turn, fact: hint show hero; unmark {plate, gun};\n' +
      'char {name, want?, need?, lie?, tics?, note?, st? up|down|var}; link {a, b, k? scene|thread, sense? therefore|but|meanwhile|flashback, type?, label?}; del {id}.',
    inputSchema: { type: 'object', properties: { ops: { type: 'array', items: { type: 'object', properties: { do: { type: 'string', enum: ['card', 'plate', 'set', 'gun', 'mark', 'unmark', 'char', 'link', 'del'] } }, required: ['do'], additionalProperties: true } } }, required: ['ops'] },
    map: a => ({ ops: a.ops }) },
  { name: 'undo', description: 'Откатить последний заход нейросети (доску и текст). Текст не откатится, если автор правил его после.',
    inputSchema: { type: 'object', properties: {} }, map: () => ({ do: 'undo' }) },
  { name: 'ai_log', description: 'Журнал последних заходов нейросети.', inputSchema: { type: 'object', properties: {} }, map: () => ({ do: 'log' }), ro: 1 }
];

async function call(env, args) {
  const r = await fetch(env.GAS_URL || GAS, { method: 'POST', redirect: 'follow', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify(Object.assign({ action: 'ai', ai: env.AI_KEY }, args)) });
  const t = await r.text();
  if (!r.ok || /^\s*</.test(t)) return 'ошибка: сайт ответил ' + r.status + ' — возможно, скрипт не развёрнут заново';
  return t;
}

async function rpc(env, m) {
  const id = m.id, ok = result => ({ jsonrpc: '2.0', id, result }), err = (code, message) => ({ jsonrpc: '2.0', id, error: { code, message } });
  if (m.method === 'initialize') return ok({ protocolVersion: (m.params && m.params.protocolVersion) || '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'nizkiy-porog', version: '1.0.0' }, instructions: INSTRUCTIONS });
  if (m.method === 'ping') return ok({});
  if (m.method === 'tools/list') return ok({ tools: TOOLS.map(t => ({ name: t.name, description: t.description, inputSchema: t.inputSchema, annotations: { readOnlyHint: !!t.ro, destructiveHint: t.name === 'edit_board' || t.name === 'edit_scene' } })) });
  if (m.method === 'tools/call') {
    const t = TOOLS.find(x => x.name === (m.params && m.params.name));
    if (!t) return err(-32602, 'нет такого инструмента');
    const text = await call(env, t.map((m.params && m.params.arguments) || {}));
    return ok({ content: [{ type: 'text', text }], isError: /^ошибка/.test(text) });
  }
  if (m.method === 'resources/list') return ok({ resources: [] });
  if (m.method === 'prompts/list') return ok({ prompts: [] });
  return err(-32601, 'метод не поддерживается: ' + m.method);
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (!env.PATH || !env.AI_KEY || url.pathname !== '/' + env.PATH + '/mcp') return new Response('not found', { status: 404 });
    if (req.method === 'GET' || req.method === 'DELETE') return new Response('method not allowed', { status: 405, headers: { Allow: 'POST' } });
    if (req.method !== 'POST') return new Response('', { status: 204 });
    let body;
    try { body = await req.json(); } catch (e) { return Response.json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'parse error' } }, { status: 400 }); }
    const list = Array.isArray(body) ? body : [body];
    const out = [];
    for (const m of list) { if (m && m.id !== undefined && m.method) out.push(await rpc(env, m)); }
    if (!out.length) return new Response(null, { status: 202 });
    return Response.json(Array.isArray(body) ? out : out[0]);
  }
};

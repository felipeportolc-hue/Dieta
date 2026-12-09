import {
  ACTIVITY, GOALS, MEALS, addDays, barcodeValid, dayTotals, newDay, parseNum,
  profileErrors, scale, searchFoods, suggestTargets, toISO, topFoods,
} from './calc.js';
import * as store from './store.js';
import { lookupBarcode } from './off.js';
import { readPlate } from './ai.js';
import { scannerSupported, startScanner } from './barcode.js';
import { fmt, h, numInput, sheet, toast } from './ui.js';

const state = { taco: [], own: [], usage: {}, profile: null, targets: null, date: toISO(new Date()), day: null };
const root = document.getElementById('app');
const allFoods = () => [...state.own, ...state.taco];
const per100 = (f) => ({ kcal: f.kcal, c: f.c, p: f.p, f: f.f });

// ---------- dados ----------

async function loadDay(date) {
  const saved = await store.get(`day:${date}`);
  const day = saved ?? newDay(date);
  for (const m of MEALS) if (!day.meals.some((x) => x.id === m.id)) day.meals.push({ id: m.id, items: [] });
  state.date = date;
  state.day = day;
}

const saveDay = () => store.set(`day:${state.date}`, state.day);

async function addItems(mealId, entries) {
  const meal = state.day.meals.find((m) => m.id === mealId);
  for (const { food, grams } of entries) {
    meal.items.push({ foodId: food.id, name: food.name, per100: per100(food), grams });
    state.usage[food.id] = (state.usage[food.id] ?? 0) + 1;
  }
  await saveDay();
  await store.set('usage', state.usage);
  render();
}

async function saveOwnFood(food) {
  state.own = [food, ...state.own.filter((f) => f.id !== food.id)];
  await store.set('foods', state.own);
  return food;
}

// ---------- telas ----------

function render() {
  root.replaceChildren(state.profile ? todayScreen() : onboardingScreen());
}

function onboardingScreen() {
  return h('main', { class: 'page' },
    h('h1', {}, 'Bem-vindo'),
    h('p', { class: 'muted' }, 'Preencha seus dados. O app calcula uma meta de calorias e macros que você pode ajustar.'),
    profileForm(null, async (profile, targets) => {
      state.profile = profile;
      state.targets = targets;
      await store.set('profile', profile);
      await store.set('targets', targets);
      render();
    }));
}

function profileForm(current, onSave) {
  const p = current ?? { name: '', sex: '', age: '', weight: '', height: '', activity: '', goal: '' };
  const field = (label, input) => h('label', { class: 'field' }, h('span', {}, label), input);
  const select = (name, value, options) => h('select', { name },
    h('option', { value: '' }, 'Escolha…'),
    Object.entries(options).map(([k, v]) => h('option', { value: k, selected: k === value }, v.label ?? v)));
  const form = h('form', { class: 'stack', novalidate: true },
    field('Nome', h('input', { name: 'name', value: p.name, autocomplete: 'given-name' })),
    field('Sexo', select('sex', p.sex, { m: 'Masculino', f: 'Feminino' })),
    h('div', { class: 'row3' },
      field('Idade', numInput({ name: 'age', value: p.age })),
      field('Peso (kg)', numInput({ name: 'weight', value: p.weight })),
      field('Altura (cm)', numInput({ name: 'height', value: p.height }))),
    field('Dia a dia', select('activity', p.activity, ACTIVITY)),
    field('Objetivo', select('goal', p.goal, GOALS)));
  const errors = h('ul', { class: 'errors' });
  const targetsBox = h('div');

  const readProfile = () => {
    const d = new FormData(form);
    return {
      name: String(d.get('name') ?? '').trim(), sex: d.get('sex'), activity: d.get('activity'), goal: d.get('goal'),
      age: parseNum(d.get('age')), weight: parseNum(d.get('weight')), height: parseNum(d.get('height')),
    };
  };

  const showTargets = (profile, t) => {
    const inputs = Object.fromEntries(['kcal', 'c', 'p', 'f'].map((k) => [k, numInput({ value: t[k] })]));
    targetsBox.replaceChildren(h('div', { class: 'card stack' },
      h('h3', {}, 'Sua meta diária (pode editar)'),
      h('div', { class: 'row4' },
        h('label', { class: 'field' }, h('span', {}, 'Calorias'), inputs.kcal),
        h('label', { class: 'field' }, h('span', {}, 'Carbo (g)'), inputs.c),
        h('label', { class: 'field' }, h('span', {}, 'Proteína (g)'), inputs.p),
        h('label', { class: 'field' }, h('span', {}, 'Gordura (g)'), inputs.f)),
      h('p', { class: 'muted small' }, 'Cálculo: Mifflin-St Jeor × atividade × objetivo; proteína 1,6 g/kg; gordura 25% das calorias.'),
      h('button', { class: 'primary', type: 'button', onclick: () => {
        const targets = Object.fromEntries(Object.entries(inputs).map(([k, el]) => [k, parseNum(el.value)]));
        if (!targets.kcal) return toast('Informe a meta de calorias.');
        onSave(profile, targets);
      } }, 'Salvar')));
  };

  const calc = h('button', { class: 'primary', type: 'button', onclick: () => {
    const profile = readProfile();
    const list = profileErrors(profile);
    errors.replaceChildren(...list.map((e) => h('li', {}, e)));
    if (list.length) return targetsBox.replaceChildren();
    showTargets(profile, current && state.targets ? state.targets : suggestTargets(profile));
  } }, 'Calcular meta');
  if (current && state.targets) showTargets(current, state.targets);
  return h('div', { class: 'stack' }, form, errors, calc, targetsBox);
}

function todayScreen() {
  const totals = dayTotals(state.day);
  const t = state.targets;
  const left = t.kcal - totals.kcal;
  const isToday = state.date === toISO(new Date());
  const [y, m, d] = state.date.split('-');
  const bar = (label, value, target) => h('div', { class: 'bar' },
    h('div', { class: 'bar-label' }, h('span', {}, label), h('span', {}, `${fmt(value)} / ${fmt(target)} g`)),
    h('div', { class: 'bar-track' }, h('div', { class: 'bar-fill', style: `width:${Math.min(100, (value / (target || 1)) * 100)}%` })));
  const go = async (n) => { await loadDay(addDays(state.date, n)); render(); };

  return h('main', { class: 'page' },
    h('header', { class: 'top' },
      h('button', { class: 'icon', 'aria-label': 'Dia anterior', onclick: () => go(-1) }, '‹'),
      h('div', { class: 'date' }, isToday ? 'Hoje' : `${d}/${m}/${y}`),
      h('button', { class: 'icon', 'aria-label': 'Próximo dia', onclick: () => go(1) }, '›'),
      h('button', { class: 'icon', 'aria-label': 'Ajustes', onclick: settingsSheet }, '⚙')),
    h('section', { class: 'card summary' },
      h('div', { class: 'big' }, fmt(Math.abs(left))),
      h('div', { class: 'muted' }, left >= 0 ? 'kcal restantes' : 'kcal acima da meta'),
      h('div', { class: 'muted small' }, `${fmt(totals.kcal)} de ${fmt(t.kcal)} kcal`),
      bar('Proteína', totals.p, t.p), bar('Carboidrato', totals.c, t.c), bar('Gordura', totals.f, t.f)),
    MEALS.map((meal) => mealCard(meal)));
}

function mealCard(meal) {
  const items = state.day.meals.find((m) => m.id === meal.id).items;
  const kcal = items.reduce((s, it) => s + scale(it.per100, it.grams).kcal, 0);
  return h('section', { class: 'card' },
    h('div', { class: 'meal-head' }, h('h2', {}, meal.name), h('span', { class: 'muted' }, `${fmt(kcal)} kcal`)),
    items.map((it, i) => h('button', { class: 'item', onclick: () => editItem(meal.id, i) },
      h('span', {}, it.name), h('span', { class: 'muted' }, `${fmt(it.grams)} g · ${fmt(scale(it.per100, it.grams).kcal)} kcal`))),
    h('button', { class: 'add', onclick: () => addSheet(meal) }, '+ Adicionar'));
}

function editItem(mealId, index) {
  const items = state.day.meals.find((m) => m.id === mealId).items;
  const it = items[index];
  gramsSheet({ name: it.name, ...it.per100 }, it.grams, async (grams) => {
    it.grams = grams;
    await saveDay();
    render();
  }, async () => {
    items.splice(index, 1);
    await saveDay();
    render();
  });
}

function foodRow(food, onclick) {
  return h('button', { class: 'item', onclick },
    h('span', {}, food.name),
    h('span', { class: 'muted small' }, `${fmt(food.kcal)} kcal/100 g`));
}

function addSheet(meal) {
  let query = '';
  const s = sheet(`Adicionar · ${meal.name}`, (close, refresh) => {
    const pick = (food) => gramsSheet(food, null, (grams) => { close(); addItems(meal.id, [{ food, grams }]); });
    const search = h('input', { type: 'search', class: 'search', placeholder: 'Buscar (ex.: arroz cozido)', value: query, 'aria-label': 'Buscar alimento' });
    const results = h('div', { class: 'list' });
    const draw = () => {
      query = search.value;
      const found = searchFoods(allFoods(), query, state.usage);
      results.replaceChildren(...(query.trim()
        ? (found.length ? found.map((f) => foodRow(f, () => pick(f))) : [h('p', { class: 'muted' }, 'Nada encontrado. Cadastre como alimento próprio.')])
        : []));
    };
    search.addEventListener('input', draw);
    draw();
    const top = topFoods(allFoods(), state.usage);
    setTimeout(() => search.focus(), 50);
    return [
      h('div', { class: 'row2' },
        h('button', { class: 'big-btn', onclick: () => { close(); photoSheet(meal); } }, '📷 Foto na balança'),
        h('button', { class: 'big-btn', onclick: () => { close(); barcodeSheet(meal); } }, '▥ Código de barras')),
      top.length ? h('div', {}, h('h3', {}, 'Mais usados'), h('div', { class: 'chips' }, top.map((f) => h('button', { class: 'chip', onclick: () => pick(f) }, f.name)))) : null,
      search, results,
      h('button', { class: 'link', onclick: () => ownFoodSheet({}, (food) => { refresh(); pick(food); }) }, '+ Novo alimento próprio (pelo rótulo)'),
    ];
  });
  return s;
}

function gramsSheet(food, grams, onSave, onRemove) {
  sheet(food.name, (close) => {
    const input = numInput({ value: grams ?? '', placeholder: 'gramas', 'aria-label': 'Gramas' });
    const preview = h('p', { class: 'muted' });
    const save = () => {
      const g = parseNum(input.value);
      if (!g || g > 5000) return toast('Informe os gramas (até 5000).');
      close();
      onSave(g);
    };
    const update = () => {
      const g = parseNum(input.value);
      const n = scale(food, g);
      preview.textContent = g ? `${fmt(n.kcal)} kcal · P ${fmt(n.p, 1)} g · C ${fmt(n.c, 1)} g · G ${fmt(n.f, 1)} g` : `Por 100 g: ${fmt(food.kcal)} kcal`;
    };
    input.addEventListener('input', update);
    input.addEventListener('keydown', (e) => e.key === 'Enter' && save());
    update();
    setTimeout(() => input.focus(), 50);
    return [
      h('label', { class: 'field' }, h('span', {}, 'Quantidade (g)'), input), preview,
      h('button', { class: 'primary', onclick: save }, 'Salvar'),
      onRemove ? h('button', { class: 'danger', onclick: () => { close(); onRemove(); } }, 'Apagar') : null,
    ];
  });
}

/** Escolher alimento + gramas, com candidatos sugeridos e busca livre. */
function chooser({ candidates, grams, note, onAdd }) {
  let selected = candidates[0] ?? null;
  const gramsInput = numInput({ value: grams ?? '', placeholder: 'gramas', 'aria-label': 'Gramas' });
  const list = h('div', { class: 'list' });
  const search = h('input', { type: 'search', class: 'search', placeholder: 'Outro alimento? Buscar…', 'aria-label': 'Buscar outro alimento' });
  const draw = () => {
    const shown = search.value.trim() ? searchFoods(allFoods(), search.value, state.usage, 15) : candidates;
    list.replaceChildren(...shown.map((f) => h('button', {
      class: `item${selected?.id === f.id ? ' selected' : ''}`,
      onclick: () => { selected = f; draw(); },
    }, h('span', {}, f.name), h('span', { class: 'muted small' }, `${fmt(f.kcal)} kcal/100 g`))));
  };
  search.addEventListener('input', draw);
  draw();
  return h('div', { class: 'stack card' },
    note ? h('p', { class: 'muted' }, note) : null,
    list, search,
    h('label', { class: 'field' }, h('span', {}, 'Peso no visor (g)'), gramsInput),
    h('button', { class: 'primary', onclick: () => {
      const g = parseNum(gramsInput.value);
      if (!selected) return toast('Escolha o alimento.');
      if (!g || g > 5000) return toast('Informe os gramas.');
      onAdd(selected, g);
    } }, 'Adicionar ao prato'));
}

function candidatesFor(names) {
  const seen = new Set();
  const out = [];
  for (const n of names.filter(Boolean)) {
    for (const f of searchFoods(allFoods(), n, state.usage, 3)) if (!seen.has(f.id)) { seen.add(f.id); out.push(f); }
    // Se o nome exato não bate, tenta só as duas primeiras palavras ("Frango, peito").
    if (!out.length) for (const f of searchFoods(allFoods(), n.split(',').slice(0, 2).join(' '), state.usage, 3)) if (!seen.has(f.id)) { seen.add(f.id); out.push(f); }
  }
  return out;
}

function photoSheet(meal) {
  const plate = [];
  let step = { kind: 'idle' };
  const fileInput = h('input', { type: 'file', accept: 'image/*', capture: 'environment', hidden: true });
  const s = sheet(`Foto na balança · ${meal.name}`, (close) => {
    const takePhoto = () => { fileInput.value = ''; fileInput.click(); };
    const addToPlate = (food, grams) => { plate.push({ food, grams }); step = { kind: 'idle' }; s.refresh(); };
    const manual = () => { step = { kind: 'choose', candidates: topFoods(allFoods(), state.usage), grams: null, note: 'Escolha o alimento e digite o peso do visor.' }; s.refresh(); };
    let panel;
    if (step.kind === 'loading') panel = h('p', { class: 'muted center' }, 'Lendo a foto…');
    else if (step.kind === 'choose') panel = h('div', { class: 'stack' },
      step.retry ? h('button', { class: 'primary', onclick: () => read(step.retry) }, '↻ Tentar de novo com a mesma foto') : null,
      chooser({ candidates: step.candidates, grams: step.grams, note: step.note, onAdd: addToPlate }));
    else panel = h('div', { class: 'stack' },
      h('p', { class: 'muted' }, plate.length ? 'Zere a balança, coloque o próximo alimento e tire a foto.' : 'Prato vazio na balança → zere → coloque o primeiro alimento → tire a foto mostrando o visor.'),
      h('button', { class: 'primary', onclick: takePhoto }, plate.length ? '📷 Foto do próximo alimento' : '📷 Tirar foto'),
      h('button', { class: 'link', onclick: manual }, 'Escolher na lista sem foto'));
    return [
      fileInput,
      plate.length ? h('div', { class: 'list' }, plate.map((p) => h('div', { class: 'item static' }, h('span', {}, p.food.name), h('span', { class: 'muted' }, `${fmt(p.grams)} g`)))) : null,
      panel,
      plate.length ? h('button', { class: 'primary', onclick: () => { close(); addItems(meal.id, plate); toast('Refeição registrada.'); } }, `Concluir refeição (${plate.length})`) : null,
    ];
  });
  const read = async (file) => {
    step = { kind: 'loading' };
    s.refresh();
    try {
      const r = await readPlate(file, plate.map((p) => p.food.name));
      const candidates = candidatesFor([r.food, ...r.alternatives]);
      step = {
        kind: 'choose', grams: r.grams,
        candidates: candidates.length ? candidates : topFoods(allFoods(), state.usage),
        note: `A IA viu: ${r.food || '?'}${r.grams ? ` · ${r.grams} g` : ' · não consegui ler o visor, digite o peso'}. Confira e corrija se precisar.`,
      };
    } catch (e) {
      step = { kind: 'choose', grams: null, candidates: topFoods(allFoods(), state.usage), note: `${e.message} Tente de novo ou escolha na lista.`, retry: file };
    }
    s.refresh();
  };
  fileInput.addEventListener('change', () => fileInput.files?.[0] && read(fileInput.files[0]));
}

function barcodeSheet(meal) {
  let scanner = null;
  let status = '';
  const s = sheet(`Código de barras · ${meal.name}`, (close) => {
    const video = h('video', { class: 'scanner', playsinline: true, muted: true, hidden: true });
    const codeInput = numInput({ placeholder: 'ou digite o número', inputmode: 'numeric', 'aria-label': 'Número do código de barras' });
    const handle = async (code) => {
      scanner?.stop();
      code = String(code).trim();
      if (!barcodeValid(code)) { status = `Código "${code}" inválido. Confira o número.`; return s.refresh(); }
      const pick = (food) => gramsSheet(food, null, (grams) => { close(); addItems(meal.id, [{ food, grams }]); });
      const own = state.own.find((f) => f.barcode === code);
      if (own) return pick(own);
      status = 'Consultando o Open Food Facts…';
      s.refresh();
      try {
        const food = await lookupBarcode(code);
        if (food) return pick(await saveOwnFood(food));
        status = 'Produto não encontrado. Cadastre pelo rótulo: na próxima leitura ele aparece direto.';
      } catch (e) {
        status = `${e.message} Você pode cadastrar pelo rótulo.`;
      }
      s.refresh();
      ownFoodSheet({ barcode: code }, pick);
    };
    scannerSupported().then((ok) => {
      if (!ok || !video.isConnected || scanner) return;
      video.hidden = false;
      scanner = startScanner(video);
      scanner.result.then((code) => code && handle(code)).catch(() => { status = 'Não consegui abrir a câmera. Digite o número.'; s.refresh(); });
    });
    return [
      video,
      status ? h('p', { class: 'muted' }, status) : null,
      h('div', { class: 'row2' }, codeInput, h('button', { class: 'primary', onclick: () => handle(codeInput.value) }, 'Buscar')),
    ];
  }, () => scanner?.stop());
  return s;
}

function ownFoodSheet(initial, onSaved) {
  sheet('Novo alimento próprio', (close) => {
    const inputs = {
      name: h('input', { value: initial.name ?? '', placeholder: 'Ex.: Iogurte natural Marca X' }),
      kcal: numInput({ value: initial.kcal ?? '' }), c: numInput({ value: initial.c ?? '' }),
      p: numInput({ value: initial.p ?? '' }), f: numInput({ value: initial.f ?? '' }),
    };
    const f = (label, el) => h('label', { class: 'field' }, h('span', {}, label), el);
    return [
      h('p', { class: 'muted small' }, 'Valores por 100 g, do rótulo. Se o rótulo traz só a porção, divida pela porção e multiplique por 100.'),
      f('Nome', inputs.name),
      h('div', { class: 'row4' }, f('kcal', inputs.kcal), f('Carbo', inputs.c), f('Proteína', inputs.p), f('Gordura', inputs.f)),
      initial.barcode ? h('p', { class: 'muted small' }, `Código de barras: ${initial.barcode}`) : null,
      h('button', { class: 'primary', onclick: async () => {
        const name = inputs.name.value.trim();
        const kcal = parseNum(inputs.kcal.value);
        if (!name || !kcal) return toast('Informe nome e calorias.');
        const food = await saveOwnFood({
          id: initial.barcode ? `off-${initial.barcode}` : `own-${Date.now()}`,
          barcode: initial.barcode, name, kcal,
          c: parseNum(inputs.c.value), p: parseNum(inputs.p.value), f: parseNum(inputs.f.value), source: 'Rótulo',
        });
        close();
        onSaved(food);
      } }, 'Salvar'),
    ];
  });
}

function settingsSheet() {
  sheet('Ajustes', (close) => {
    const key = h('input', { type: 'password', value: store.aiKey.get(), placeholder: 'Chave da API do Gemini', autocomplete: 'off' });
    const restore = h('input', { type: 'file', accept: 'application/json', hidden: true });
    restore.addEventListener('change', async () => {
      try {
        await store.importAll(JSON.parse(await restore.files[0].text()));
        close();
        await boot();
        toast('Backup restaurado.');
      } catch (e) { toast(e.message || 'Não consegui ler o backup.'); }
    });
    return [
      h('h3', {}, 'Perfil e meta'),
      profileForm(state.profile, async (profile, targets) => {
        state.profile = profile; state.targets = targets;
        await store.set('profile', profile); await store.set('targets', targets);
        close(); render(); toast('Meta salva.');
      }),
      h('h3', {}, 'Foto na balança (IA)'),
      h('p', { class: 'muted small' }, 'Crie uma chave grátis em aistudio.google.com/apikey. Ela fica só neste celular e não entra no backup. No plano gratuito o Google pode usar as fotos enviadas.'),
      h('div', { class: 'row2' }, key, h('button', { class: 'primary', onclick: () => { store.aiKey.set(key.value); toast('Chave salva.'); } }, 'Salvar')),
      h('h3', {}, 'Backup'),
      h('p', { class: 'muted small' }, 'Os dados ficam só neste celular. Salve um backup de vez em quando.'),
      h('div', { class: 'row2' },
        h('button', { onclick: async () => {
          const blob = new Blob([JSON.stringify(await store.exportAll())], { type: 'application/json' });
          const a = h('a', { href: URL.createObjectURL(blob), download: `dieta-backup-${toISO(new Date())}.json` });
          a.click();
          URL.revokeObjectURL(a.href);
        } }, 'Salvar backup'),
        h('button', { onclick: () => restore.click() }, 'Restaurar backup')),
      restore,
      h('h3', {}, 'Fontes'),
      h('p', { class: 'muted small' },
        'Alimentos: Tabela Brasileira de Composição de Alimentos (TACO), 4ª edição revisada e ampliada, NEPA/UNICAMP, 2011; arquivo de github.com/marcelosanto/tabela_taco (MIT). ',
        'Produtos com código de barras: Open Food Facts (ODbL), dados de colaboradores, sem garantia de exatidão. ',
        'Os números são estimativas, não orientação médica.'),
    ];
  });
}

// ---------- início ----------

async function boot() {
  const taco = await fetch('data/taco.json').then((r) => r.json());
  state.taco = taco.foods;
  state.own = await store.get('foods', []);
  state.usage = await store.get('usage', {});
  state.profile = await store.get('profile');
  state.targets = await store.get('targets');
  await loadDay(toISO(new Date()));
  render();
}

boot().catch((e) => { root.textContent = `Erro ao abrir o app: ${e.message}`; });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');

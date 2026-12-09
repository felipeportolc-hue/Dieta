// Regras de cálculo, sem tela nem banco: testáveis com `node --test`.

export const KCAL_PER_G = { c: 4, p: 4, f: 9 };

export const MEALS = [
  { id: 'cafe', name: 'Café da manhã' },
  { id: 'almoco', name: 'Almoço' },
  { id: 'jantar', name: 'Jantar' },
  { id: 'lanches', name: 'Lanches' },
];

export const ACTIVITY = {
  sentado: { label: 'Sentado a maior parte do dia', factor: 1.2 },
  parcial: { label: 'Em pé ou andando parte do dia', factor: 1.375 },
  ativo: { label: 'Se movimenta bastante', factor: 1.55 },
};

export const GOALS = {
  perder: { label: 'Perder peso', factor: 0.8 },
  manter: { label: 'Manter', factor: 1 },
  ganhar: { label: 'Ganhar massa', factor: 1.1 },
};

/** Limites de valores possíveis; fora deles o perfil é recusado. */
export const LIMITS = {
  age: [14, 100],
  weight: [30, 300],
  height: [120, 250],
};

/** Aceita vírgula decimal. Vazio, inválido ou negativo vira 0. */
export function parseNum(text) {
  const n = Number(String(text ?? '').trim().replace(',', '.'));
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/** Lista de problemas do perfil; vazia quando está tudo certo. */
export function profileErrors(p) {
  const errors = [];
  if (!String(p.name ?? '').trim()) errors.push('Informe o nome.');
  if (!['m', 'f'].includes(p.sex)) errors.push('Escolha o sexo.');
  for (const [key, label, unit] of [['age', 'Idade', 'anos'], ['weight', 'Peso', 'kg'], ['height', 'Altura', 'cm']]) {
    const [min, max] = LIMITS[key];
    if (!(p[key] >= min && p[key] <= max)) errors.push(`${label} deve ficar entre ${min} e ${max} ${unit}.`);
  }
  if (!ACTIVITY[p.activity]) errors.push('Escolha o nível de atividade.');
  if (!GOALS[p.goal]) errors.push('Escolha o objetivo.');
  return errors;
}

/** Gasto em repouso pela fórmula de Mifflin-St Jeor (kcal/dia). */
export function bmr({ sex, weight, height, age }) {
  return 10 * weight + 6.25 * height - 5 * age + (sex === 'm' ? 5 : -161);
}

/**
 * Meta padrão, editável no app: gasto em repouso × atividade × objetivo;
 * proteína 1,6 g/kg; gordura 25% das calorias; carboidrato com o resto.
 */
export function suggestTargets(profile) {
  const kcal = Math.round(bmr(profile) * ACTIVITY[profile.activity].factor * GOALS[profile.goal].factor);
  const p = Math.round(profile.weight * 1.6);
  const f = Math.round((kcal * 0.25) / KCAL_PER_G.f);
  const c = Math.max(0, Math.round((kcal - p * KCAL_PER_G.p - f * KCAL_PER_G.f) / KCAL_PER_G.c));
  return { kcal, c, p, f };
}

export function scale(per100, grams) {
  const k = grams / 100;
  return { kcal: per100.kcal * k, c: per100.c * k, p: per100.p * k, f: per100.f * k };
}

export function sumItems(items) {
  const total = { kcal: 0, c: 0, p: 0, f: 0 };
  for (const item of items) {
    const n = scale(item.per100, item.grams);
    total.kcal += n.kcal;
    total.c += n.c;
    total.p += n.p;
    total.f += n.f;
  }
  return total;
}

export function newDay(date) {
  return { date, meals: MEALS.map((m) => ({ id: m.id, items: [] })) };
}

export function dayTotals(day) {
  return sumItems(day.meals.flatMap((m) => m.items));
}

export function normalize(text) {
  return String(text).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

/**
 * Busca: todas as palavras precisam aparecer, em qualquer ordem, sem acento.
 * Ordem: alimentos próprios, depois os mais usados, depois os que começam com a 1ª palavra.
 */
export function searchFoods(foods, query, usage = {}, limit = 50) {
  const words = normalize(query).split(/[\s,]+/).filter(Boolean);
  if (!words.length) return [];
  const own = (food) => (food.id.startsWith('taco-') ? 1 : 0);
  return foods
    .map((food) => ({ food, name: normalize(food.name) }))
    .filter(({ name }) => words.every((w) => name.includes(w)))
    .sort((a, b) =>
      own(a.food) - own(b.food)
      || (usage[b.food.id] ?? 0) - (usage[a.food.id] ?? 0)
      || (a.name.startsWith(words[0]) ? 0 : 1) - (b.name.startsWith(words[0]) ? 0 : 1)
      || a.food.name.localeCompare(b.food.name, 'pt-BR'))
    .slice(0, limit)
    .map(({ food }) => food);
}

/** Os alimentos mais usados, do mais para o menos usado. */
export function topFoods(foods, usage, n = 8) {
  const byId = new Map(foods.map((f) => [f.id, f]));
  return Object.entries(usage)
    .sort((a, b) => b[1] - a[1])
    .map(([id]) => byId.get(id))
    .filter(Boolean)
    .slice(0, n);
}

/** Código de barras: 8 a 14 dígitos; se tiver 13, confere o dígito verificador do EAN-13. */
export function barcodeValid(code) {
  if (!/^\d{8,14}$/.test(code)) return false;
  if (code.length !== 13) return true;
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(code[i]) * (i % 2 ? 3 : 1);
  return (10 - (sum % 10)) % 10 === Number(code[12]);
}

/** Data local AAAA-MM-DD (toISOString usaria UTC e jogaria o jantar para o dia seguinte). */
export function toISO(date) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function addDays(iso, days) {
  const [y, m, d] = iso.split('-').map(Number);
  return toISO(new Date(y, m - 1, d + days));
}

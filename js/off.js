// Consulta de produto por código de barras no Open Food Facts (API v3).
// Limite do serviço: 15 consultas por minuto; um casal fica muito abaixo.

const URL_BASE = 'https://world.openfoodfacts.org/api/v3/product/';
const FIELDS = 'product_name,product_name_pt,brands,nutriments';

const num = (v) => {
  const n = typeof v === 'string' ? Number(v.replace(',', '.')) : v;
  return typeof n === 'number' && Number.isFinite(n) && n >= 0 ? n : null;
};

/** Resposta da API → alimento por 100 g, ou null se o produto não existe ou não tem calorias. */
export function parseProduct(code, body) {
  if (body?.status !== 'success' || !body.product) return null;
  const p = body.product;
  const n = p.nutriments ?? {};
  const kcal = num(n['energy-kcal_100g']);
  const name = (p.product_name_pt || p.product_name || '').trim();
  if (kcal === null || !name) return null;
  const brand = String(p.brands ?? '').split(',')[0].trim();
  return {
    id: `off-${code}`,
    barcode: code,
    name: brand && !name.toLowerCase().includes(brand.toLowerCase()) ? `${name} (${brand})` : name,
    kcal: Math.round(kcal),
    c: num(n.carbohydrates_100g) ?? 0,
    p: num(n.proteins_100g) ?? 0,
    f: num(n.fat_100g) ?? 0,
    source: 'Open Food Facts',
  };
}

export async function lookupBarcode(code) {
  let response;
  try {
    response = await fetch(`${URL_BASE}${code}?fields=${FIELDS}`, { signal: AbortSignal.timeout(20_000) });
  } catch {
    throw new Error('Sem conexão com o Open Food Facts.');
  }
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`O Open Food Facts respondeu com erro (${response.status}). Tente de novo.`);
  return parseProduct(code, await response.json());
}

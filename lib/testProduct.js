// Fix 271: producto de prueba (clon de la brocha NACAR-13 al monto minimo de Clip).
// Solo existe para el cliente cuando CLIP_ENV=test: se oculta del catalogo, no se
// puede agregar al carrito y no se cobra cuando CLIP_ENV=prod.
const TEST_SKU = 'TEST-01';
function clipEnvName() {
  return String(process.env.CLIP_ENV || 'test').trim().toLowerCase() === 'prod' ? 'prod' : 'test';
}
function isTestEnv() { return clipEnvName() === 'test'; }
function isTestOnly(p) { return !!(p && (p.test_only === true || p.sku === TEST_SKU)); }
// true si el producto NO debe verse/venderse en el ambiente actual
function hiddenInEnv(p) { return isTestOnly(p) && !isTestEnv(); }
module.exports = { TEST_SKU, isTestEnv, isTestOnly, hiddenInEnv };

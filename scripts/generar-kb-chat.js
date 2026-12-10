// scripts/generar-kb-chat.js  (Fix 248)
// Genera lib/chatKnowledge.js: la base de conocimiento que usa Julieta (chat
// con IA, lib/chatAI.js). Se arma UNA vez desde el catalogo real
// (db/seed-products.js: precio, beneficios, modo de uso e ingredientes que se
// tomaron de seytu.omnilife.com) + politicas de la tienda + datos de marca de
// SEYTU y de la Familia Omnilife. El chat NO consulta seytu.omnilife.com en
// cada pregunta: lee este archivo (y Anthropic lo guarda en cache).
//
// Uso:  node scripts\generar-kb-chat.js      (correr tras cambiar catalogo/precios)
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..');
const seedSrc = fs.readFileSync(path.join(root, 'db', 'seed-products.js'), 'utf8');
const start = seedSrc.indexOf('const PRODUCTS = [');
const end = seedSrc.indexOf('\n];', start);
if (start < 0 || end < 0) throw new Error('No encontre el arreglo PRODUCTS en db/seed-products.js');
const PRODUCTS = vm.runInNewContext(seedSrc.slice(start + 'const PRODUCTS = '.length, end + 2));

const SYSTEMS = {
  time_specialist: 'System T-Specialist (antiedad, luminosidad e hidratacion; linea NACAR)',
  hair_speciality: 'System Hair Specialist (cabello: fortalece, caida, crecimiento; linea VIGOR)',
  spot_speciality: 'System Spot Specialist (manchas e imperfecciones; linea ROBLE)',
};
const VERTICAL = { nacar: 'Belleza / cuidado de la piel y maquillaje (NACAR)', vigor: 'Capilar (VIGOR)', roble: 'Manchas (ROBLE)', accessory: 'Accesorios' };
const CATEGORY = {};
['NACAR-06','NACAR-07','NACAR-08','NACAR-09','NACAR-10'].forEach((s) => { CATEGORY[s] = 'Cuidado de la piel'; });
['NACAR-11','NACAR-12','NACAR-13','NACAR-14','NACAR-15'].forEach((s) => { CATEGORY[s] = 'Maquillaje'; });

function clean(x) { return String(x || '').replace(/\s+/g, ' ').trim(); }
function money(p) { const n = Number(String(p).replace(/[^0-9.]/g, '')); return isFinite(n) && n > 0 ? `$${n.toLocaleString('en-US')} MXN` : clean(p); }

const lines = [];
const productIndex = [];
for (const p of PRODUCTS) {
  const name = (p.name_i18n && p.name_i18n.es) || p.sku;
  productIndex.push(`${p.sku} = ${name} (${money(p.price)})`);
  lines.push(`### ${p.sku} | ${name}`);
  lines.push(`Precio: ${money(p.price)}`);
  lines.push(`Linea: ${VERTICAL[p.vertical] || p.vertical}${CATEGORY[p.sku] ? ' | Categoria: ' + CATEGORY[p.sku] : ''}${p.system ? ' | Sistema: ' + SYSTEMS[p.system] : ''}`);
  if (p.description_i18n && p.description_i18n.es) lines.push(`Descripcion: ${clean(p.description_i18n.es)}`);
  if (Array.isArray(p.long_description_es) && p.long_description_es.length) lines.push(`Beneficios: ${p.long_description_es.map(clean).join('; ')}`);
  if (p.usage_es) lines.push(`Modo de uso: ${clean(p.usage_es).replace(/^Recomendacion de Uso:\s*/i, '')}`);
  if (Array.isArray(p.tones) && p.tones.length) lines.push(`Tonos: ${p.tones.map((t) => clean(t.name || t)).join(', ')}`);
  if (Array.isArray(p.ingredients_es) && p.ingredients_es.length) lines.push(`Ingredientes: ${p.ingredients_es.map(clean).join(', ')}`);
  if (Array.isArray(p.related) && p.related.length) lines.push(`Combina con: ${p.related.join(', ')}`);
  lines.push('');
}

const KB = `# BASE DE CONOCIMIENTO RENUEVATE (generada ${new Date().toISOString().slice(0, 10)})

## 1. Quienes somos
- Renuevate es una tienda 100% en linea en Mexico que vende productos SEYTU by Omnilife (cosmeticos, cuidado de la piel, maquillaje, capilar y suplementos). Sitio: renuevatehoy.vercel.app. Sin tienda fisica.
- La asesora del chat se llama Julieta.
- Organizamos el catalogo en categorias (Cuidado de la piel, Maquillaje, Capilar) y en 3 sistemas: ${Object.values(SYSTEMS).join('; ')}.

## 2. Compra, envios y pagos
- Envios a todo Mexico. Entrega estimada en 4 dias habiles; el costo de envio se calcula en el checkout. Envio GRATIS en compras desde $1,800 MXN.
- Rastreo: enviamos la guia por correo y WhatsApp cuando sale el pedido.
- Pago seguro con tarjeta de credito o debito en el checkout (pagina de pago de Clip). Renuevate nunca ve ni guarda el numero completo de la tarjeta ni el CVV.
- Para comprar se inicia sesion con Google o Facebook (no hay contrasenas propias del sitio). Los precios estan en pesos mexicanos (MXN).
- Cupones: se aplican en el checkout.
- Cancelaciones: por WhatsApp con el numero de pedido antes de que se despache.
- Devoluciones: se gestionan caso por caso por WhatsApp. Producto defectuoso: se cambia sin costo (mandar fotos por WhatsApp).
- Atencion humana: WhatsApp +52 998 329 9195 en horario habil. El sitio vende 24/7.
- Programa de lealtad: cada compra suma; hay promociones por cumpleanos para perfiles completos.

## 3. Marca SEYTU (fuente: seytu.omnilife.com)
- SEYTU es la marca de cosmeticos de Grupo OMNILIFE (Guadalajara, Jalisco, Mexico). Lineas: cuidado de la piel, maquillaje, capilar y coloracion, suplementos; submarcas System, Omniplus y KENYAVERGARA.
- SEYTU declara productos hipoalergenicos, 100% libres de parabenos y libres de crueldad animal. No declara que sean veganos: si preguntan, decir que no tenemos esa confirmacion.
- Productos con registro sanitario COFEPRIS; Omnilife muestra certificacion ISO 9001:2015 y distintivo COSMEP en su sitio.
- Fichas, ingredientes y modos de uso oficiales: https://seytu.omnilife.com (guia de producto: https://guia-seytu.omnilife.com/mexico/).

## 4. Familia Omnilife (registro como distribuidor)
- Enlace de registro con nuestro codigo de distribuidor: https://renuevatehoy.vercel.app/unete/4868161BAA (tambien en el menu "¿Quieres ser parte de la familia Omnilife?").
- Como Distribuidor Independiente se obtiene 25% de descuento en la primera compra y hasta 40% en compras posteriores, ademas de la posibilidad de generar ingresos revendiendo.
- Para ser distribuidor se adquiere un kit de membresia (en el portal de Omnilife: Kit SEYTU u OMNILIFE-SEYTU desde $690 MXN; los componentes pueden cambiar). Registrarse solo como cliente es gratis pero no incluye descuento.
- Precios, kits y condiciones los define Omnilife y pueden cambiar: para el detalle vigente, el portal de registro.

## 5. Indice de productos (SKU = nombre (precio))
${productIndex.join('\n')}

## 6. Fichas de producto
${lines.join('\n')}
`;

const out = `// lib/chatKnowledge.js -- GENERADO por scripts/generar-kb-chat.js. No editar a mano.\nmodule.exports = { KB_VERSION: ${JSON.stringify(new Date().toISOString())}, PRODUCT_SKUS: ${JSON.stringify(PRODUCTS.map((p) => p.sku))}, KB_TEXT: ${JSON.stringify(KB)} };\n`;
fs.writeFileSync(path.join(root, 'lib', 'chatKnowledge.js'), out, 'utf8');
console.log(`OK: lib/chatKnowledge.js con ${PRODUCTS.length} productos, ${KB.length} caracteres (~${Math.round(KB.length / 3.6)} tokens).`);

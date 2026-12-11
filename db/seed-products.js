// db/seed-products.js
// Siembra la coleccion `products` con el mismo catalogo (sku, nombre, precio,
// rating, related) que hoy vive solo en JS estatico dentro de index.html.
// Objetivo: que `products` en Mongo sea la fuente de verdad real para que
// api/cart.js y api/reviews.js puedan validar sku/precio contra el servidor
// (ver db/schema.md seccion 7/8 -- cierra ese gap para estos 16 productos).
//
// Correr una sola vez (o cuando cambie el catalogo real):
//   node db/seed-products.js
//
// Es idempotente: usa upsert por sku, se puede correr varias veces sin duplicar.
//
// Nota: al ejecutarlo directo con "node db/seed-products.js" Node no lee el
// .env por si mismo -- se carga aqui a mano (ver misma logica en collections.js).

const fs = require('fs');
const path = require('path');
const { MongoClient } = require('mongodb');

function loadDotEnv() {
  const envPath = path.join(__dirname, '..', '.env');
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, 'utf8').split('\n');
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (!(key in process.env)) process.env[key] = value;
  }
}
loadDotEnv();

const MONGODB_URI = process.env.MONGODB_URI;
const MONGODB_DB = process.env.MONGODB_DB || 'azura';

// price viene como "$389 MXN" o "$1,035.00 MXN" en el frontend -- se parsea
// a numero aqui. Fix 195 (2026-10-03): se quitan las comas de miles ANTES del
// match -- el regex anterior se detenia en la primera coma y truncaba precios
// de 4+ digitos (ej. "$1,035.00 MXN" parseaba a 1 en vez de 1035), provocando
// que VIGOR-03 se sembrara y vendiera en produccion a $1 MXN. Ver incidente
// reportado por Carlos: "no podemos tener un producto con un valor de 1 MXN".
function parsePrice(str) {
  const match = String(str).replace(/,/g, '').match(/[\d.]+/);
  return match ? Number(match[0]) : 0;
}

// Skus que este seed ya NO siembra en Renuévate: Raiz/Suplementos
// (Optimus/Omniplus/Power Maker/Magnus) -- se separo a su propio sitio/marca,
// ver decision de division de sitios (2026-08-06); los mismos 4 productos se
// siembran activos en la base del sitio nuevo.
// Se desactivan (no se borran) por si algun carrito/orden ya los referencia
// en esta base -- no truena una validacion contra un sku que desaparecio de
// golpe.
//
// NACAR-01..04 y VIGOR-01..04/ROBLE-01..04 (mock del prototipo original y
// fichas de prueba de Hair/Spot) ya NO viven aqui -- Fix 154 (Carlos,
// 2026-09-24) los borro por completo de la base con
// db/delete-retired-products.js, a peticion explicita de Carlos ("ni como
// deshabilitados los muestres"). Ese script SI revisa la coleccion `orders`
// antes de borrar cada sku, mismo criterio de seguridad que este comentario
// describe para el resto de la lista.
const RETIRED_DEMO_SKUS = ['RAIZ-01', 'RAIZ-02', 'RAIZ-03', 'RAIZ-04', 'OPTIMUS', 'OMNIPLUS', 'POWERMAKER', 'MAGNUS'];

const PRODUCTS = [
  // NACAR -- solo los 4 productos reales (foto, precio e ingredientes
  // verdaderos). NACAR-01 a 04 eran mock del prototipo original; ver
  // RETIRED_DEMO_SKUS arriba.
  // Fix 72: renombrado + copy nuevo (Carlos, 2026-08-30) -- antes "Espuma
  // Purificante Nacar". Mismo cambio aplicado en index.html.
  { sku: 'NACAR-06', vertical: 'nacar', price: '$370 MXN', related: ['NACAR-08'], favorito: true,
    name_i18n: { es: 'Espuma Limpiadora Facial', en: 'Facial Cleansing Foam', fr: 'Mousse Nettoyante Faciale' },
    description_i18n: { es: 'Contiene ciertos ingredientes naturales, la formula de la espuma limpiadora facial SEYTU es ideal para una limpieza profunda.', en: 'With select natural ingredients, the SEYTU facial cleansing foam formula is ideal for a deep clean.', fr: 'Avec certains ingredients naturels, la formule de la mousse nettoyante faciale SEYTU est ideale pour un nettoyage en profondeur.' },
    image: 'media/nacar-06-espuma-lifestyle-ventana.webp',
    images: ['media/nacar-06-espuma-lifestyle-ventana.webp', 'media/nacar-06-espuma-lifestyle-flatlay.webp', 'media/nacar-06-espuma-lifestyle-mano.webp'],
    long_description_es: 'Ideal para la limpieza diaria del cutis, ayuda a remover las impurezas de la piel. Intensa sensacion de frescura. Ideal para todo tipo de piel. Presentacion de 150 ml.',
    ingredients_es: ['Aqua (Water)', 'Sodium C14-16 Olefin Sulfonate', 'Sodium Cocoyl Isethionate', 'Sodium Lauroamphoacetate', 'Glycerin', 'Disodium Laureth Sulfosuccinate', 'Cocamidopropyl Betaine', 'PEG-8 Caprylic/Capric Glycerides', 'Polysorbate 20', 'Aloe Barbadensis Leaf Extract', 'Alaria Esculenta Extract', 'Moringa Oleifera Leaf Extract', 'Ethylhexylglycerin', 'PEG-12 Dimethicone', 'Cocamide MIPA', 'Benzyl Alcohol', 'Parfum (Fragrance)', 'Citric Acid', 'Benzyl Salicylate', 'Hexyl Cinnamal', 'Limonene'],
    usage_es: '1. Humedece el rostro con agua tibia. 2. Aplica una pequeña cantidad de espuma y masajea con movimientos circulares, evitando el contorno de ojos. 3. Enjuaga con abundante agua tibia y seca con una toalla limpia. Usa por la mañana y por la noche.' },
  // Fix 86: renombrado (Carlos, 2026-09-01) -- "Gel Antioxidante Nacar" ->
  // "Omniplus Gel Premium" (mismo producto/precio/30 g, solo cambia
  // nombre/desc/longDesc). Mismo cambio aplicado en index.html.
  { sku: 'NACAR-07', vertical: 'nacar', price: '$340 MXN', related: ['NACAR-09'], favorito: false,
    name_i18n: { es: 'Omniplus Gel Premium', en: 'Omniplus Premium Gel', fr: 'Omniplus Gel Premium' },
    description_i18n: { es: 'Omniplus Gel Premium colabora a mantener la piel protegida de los ataques de los radicales libres y aumentar el nivel de hidratacion.', en: 'Omniplus Premium Gel helps keep skin protected from free-radical damage and increases hydration levels.', fr: "Omniplus Gel Premium aide a garder la peau protegee contre les radicaux libres et a augmenter son niveau d'hydratation." },
    image: 'media/nacar-07-omniplus-front.webp',
    images: ['media/nacar-07-omniplus-front.webp', 'media/nacar-07-omniplus-marmol.webp', 'media/nacar-07-omniplus-mano.webp'],
    long_description_es: 'Tu mejor aliado para hidratar, humectar y acondicionar la piel. Brinda mayor proteccion, un aspecto saludable y ayuda a mejorar la elasticidad. Presentacion de 30 g.',
    ingredients_es: ['Extracto de levadura', 'Extracto de hoja de olivo', 'Extracto de arnica', 'Extractos de frutas silvestres', 'Aceite de jojoba'],
    usage_es: 'Aplica una pequeña cantidad sobre rostro y/o cuerpo limpio, con un suave masaje hasta su absorcion completa. Uso diario.' },
  // Fix 72: se detecta que este seed nunca recibio el rename de Fix 70 --
  // index.html ya mostraba "Seytú System Time-Specialist" desde entonces,
  // pero este archivo se quedo con el nombre viejo. Se corrige aqui para que
  // ambas fuentes de verdad (ver nota dual-source-of-truth) vuelvan a coincidir.
  { sku: 'NACAR-08', vertical: 'nacar', price: '$725 MXN', related: ['NACAR-06', 'NACAR-16', 'NACAR-17', 'NACAR-18'], favorito: true, system: 'time_specialist',
    name_i18n: { es: 'Crema de Día FPS 30', en: 'SPF 30 Day Cream', fr: 'Crème de Jour FPS 30' },
    description_i18n: { es: 'Renueva y protege, hidratacion con FPS 30.', en: 'Renews and protects, hydration with SPF 30.', fr: 'Renove et protege, hydratation avec FPS 30.' },
    image: 'media/nacar-08-dia-lifestyle-espejo.webp',
    images: ['media/nacar-08-dia-lifestyle-espejo.webp', 'media/nacar-08-dia-lifestyle-helechos.webp', 'media/nacar-08-dia-lifestyle-agua.webp'],
    long_description_es: 'Combate la apariencia de los principales signos de la edad, estimula la produccion de colageno y elastina y ayuda a mejorar la textura y firmeza de la piel. Con propiedades antioxidantes e hidratantes, protege la piel contra los rayos UVA/UVB. Para mejores resultados, usala junto con el resto de tu rutina Nacar. Presentacion de 50 ml.',
    ingredients_es: ['Aqua (Water)', 'Octocrylene', 'Ethylhexyl Methoxycinnamate', 'Butyl Methoxydibenzoylmethane', 'Niacinamide', 'Neopentyl Glycol Diheptanoate', 'Potassium Cetyl Phosphate', 'Cetearyl Alcohol', 'Polymethylsilsesquioxane', 'Glycerin', 'Sodium Acrylates Copolymer', 'Bakuchiol', 'Tocopheryl Acetate', 'Hyaluronic Acid', 'Squalene', 'Triticum Vulgare/Aestivum (Wheat) Grain Extract', 'Helianthus Annuus (Sunflower) Seed Oil', 'Rosmarinus Officinalis (Rosemary) Leaf Extract', 'Portulaca Oleracea Extract', 'Lecithin', 'Hydrogenated Lecithin', 'Phenoxyethanol', 'Decylene Glycol', 'Caprylyl Glycol', 'Butylene Glycol', 'Sodium Hydroxide', 'Tetrasodium EDTA'],
    usage_es: 'Aplica cada mañana sobre el rostro limpio, como ultimo paso de tu rutina antes del maquillaje. Evita el contacto con los ojos. Reaplica en caso de exposicion solar prolongada.' },
  // Fix 87: rename + copy nuevos (Carlos, 2026-09-01) -- name_i18n/description_i18n
  // ya no mencionan "Nacar" ni "Escudo Solar". long_description_es pasa de
  // parrafo a arreglo (Beneficios con vinetas) -- ver misma logica en
  // index.html (p.longDesc puede ser string o arreglo, render en pdLongDescList).
  { sku: 'NACAR-09', vertical: 'nacar', price: '$390 MXN', related: ['NACAR-07'], favorito: false,
    name_i18n: { es: 'Protector Solar Facial FPS 50+', en: 'Facial Sunscreen SPF 50+', fr: 'Protection Solaire Visage FPS 50+' },
    description_i18n: { es: 'Protector solar facial con FPS 50+, ideal para pieles sensibles, toque seco, resistente al agua y libre de fragancia. Completa tu rutina facial y protege tu rostro.', en: 'SPF 50+ facial sunscreen, ideal for sensitive skin: dry touch, water-resistant and fragrance-free. Completes your facial routine and protects your skin.', fr: "Protection solaire visage FPS 50+, ideale pour les peaux sensibles : toucher sec, resistante a l'eau et sans parfum. Complete votre routine visage et protege votre peau." },
    image: 'media/nacar-09-protector-front.webp',
    images: ['media/nacar-09-protector-front.webp', 'media/nacar-09-protector-piedra.webp', 'media/nacar-09-protector-mano.webp', 'media/seytu-filosofia-main.webp'],
    long_description_es: ['89% Ingredientes de origen natural', 'Toque Seco', 'Para toda la familia', 'Clinica y dermatologicamente probado', 'FPS 50+', 'Amigable con el oceano', 'Respetuoso de la ley hawaiana de proteccion a los corales'],
    ingredients_es: ['Aqua (Water)', 'Dicaprylyl Carbonate', 'Hydrogenated Ethylhexyl Olivate', 'Titanium Dioxide', 'Zinc Oxide (Nano)', 'Butyloctyl Salicylate', 'Hydrogenated Farnesene', 'Beeswax', 'Caprylyl Methicone', 'Glycerin', 'Silica', 'Aluminum Starch Octenylsuccinate', 'Polyhydroxystearic Acid', 'Sodium Chloride', 'Polysilicone-11', 'Sodium Stearoyl Lactylate', 'Benzotriazolyl Dodecyl P-Cresol', 'Cetyl PEG/PPG-10/1 Dimethicone', 'Caprylic/Capric Triglyceride', 'Stearic Acid', 'Hydrogenated Olive Oil Unsaponifiables', 'Dimethicone/Vinyl Dimethicone Crosspolymer', 'Simmondsia Chinensis (Jojoba) Seed Oil', 'Glyceryl Caprylate', 'Glyceryl Undecylenate', 'Helianthus Annuus (Sunflower) Seed Oil', 'Aluminum Hydroxide', 'Pentaerythrityl Tetra-Di-T-Butyl Hydroxyhydrocinnamate', 'Laureth-12', 'Laminaria Ochroleuca Extract', 'Tocopherol', 'Bisabolol', 'Triethoxycaprylylsilane', 'Benzyl Alcohol'],
    usage_es: 'Recomendacion de Uso: Aplicar de manera uniforme sobre la piel seca antes de la exposicion solar. Reaplicar cada 3 horas y despues de transpirar, nadar o secarte con toalla.' },
  // Fix 71: 5to producto real de Nacar (Carlos, 2026-08-30). Mismo criterio
  // que 06-09: foto/precio/ingredientes verdaderos. No tiene related reciproco
  // desde 06/08 todavia (solo se agrego related en este sku hacia ellos) --
  // ver mismo comentario en index.html sobre el motor de puntaje del
  // cuestionario de belleza, que tampoco lo cubre todavia.
  { sku: 'NACAR-10', vertical: 'nacar', price: '$430 MXN', related: ['NACAR-06', 'NACAR-08'], favorito: true,
    name_i18n: { es: 'Suero Facial de Hidratación Profunda con Aloe Vera', en: 'Aloe Vera Deep Moisturizing Facial Serum', fr: "Serum Facial Hydratant Profond a l'Aloe Vera" },
    description_i18n: { es: 'El Suero Facial de Hidratación Profunda con Aloe Vera SEYTÚ hidrata a profundidad y contribuye a la firmeza y elasticidad de tu piel.', en: "SEYTU's Aloe Vera Deep Moisturizing Facial Serum deeply hydrates and helps improve your skin's firmness and elasticity.", fr: 'Le Serum Facial Hydratant Profond a l\'Aloe Vera SEYTU hydrate en profondeur et aide a ameliorer la fermete et l\'elasticite de votre peau.' },
    image: 'media/nacar-10-suero-lifestyle-mano.webp',
    images: ['media/nacar-10-suero-lifestyle-mano.webp', 'media/nacar-10-suero-lifestyle-aloe.webp', 'media/nacar-10-suero-lifestyle-splash.webp'],
    long_description_es: 'Ideal para ayudar a mejorar la apariencia de las finas líneas de expresión causadas por la resequedad. Textura suave y ligera de fácil absorción.',
    ingredients_es: ['Enriquecido con péptidos precursores del colágeno y ácido hialurónico.'],
    usage_es: 'Aplica 2-3 gotas sobre rostro limpio, por la mañana y por la noche, con un ligero masaje hasta su absorción completa. Puedes usarlo antes de tu crema hidratante.' },
  // Fix 84: primer producto real de la categoria "Maquillaje" (Carlos,
  // 2026-09-01) -- antes vacia (ver comentario historico Fix 72 en index.html).
  // Trae "shades" (9 tonos, uno sin stock: Cocoa) para el selector tipo
  // carrusel del modal de detalle -- misma foto para todos los tonos, ver
  // renderPdShades()/selectPdShade() en index.html.
  { sku: 'NACAR-11', vertical: 'nacar', price: '$535 MXN', related: ['NACAR-08', 'NACAR-13', 'NACAR-14', 'NACAR-15'], favorito: true,
    name_i18n: { es: 'Maquillaje Líquido UP+ FPS15', en: 'UP+ Liquid Foundation SPF15', fr: 'Fond de Teint Liquide UP+ FPS15' },
    description_i18n: { es: 'Base de maquillaje con acabado mate, de larga duracion y cobertura construible, que corrige el tono de tu piel mientras la protege con activos anti edad, humectantes y antioxidantes.', en: 'A matte-finish, long-wearing liquid foundation with buildable coverage that corrects your skin tone while protecting it with anti-aging, moisturizing and antioxidant actives.', fr: 'Fond de teint liquide fini mat, longue tenue et couvrance modulable, qui corrige le teint de la peau tout en la protegeant grace a ses actifs anti-age, hydratants et antioxydants.' },
    image: 'media/nacar-11-maquillaje-front-v2.webp',
    images: ['media/nacar-11-maquillaje-front-v2.webp', 'media/nacar-11-maquillaje-tonos-brazo.webp', 'media/nacar-11-maquillaje-closeup-piedras.webp', 'media/nacar-11-maquillaje-closeup-marmol.webp'],
    long_description_es: 'Formula a prueba de agua y sudor, con acabado homogeneo y mate. Su efecto soft focus difumina la apariencia de las finas lineas de expresion. Cobertura construible que se adapta a tu piel a lo largo del dia. Presentacion de 40 g. Disponible en 9 tonos.',
    ingredients_es: ['Aqua (Water)', 'Zinc Oxide', 'Cyclopentasiloxane', 'Isododecane', 'Trimethylsiloxysilicate', 'Cetearyl Alcohol', 'Simmondsia Chinensis (Jojoba) Seed Oil', 'Polymethylsilsesquioxane/Trimethylsiloxysilicate', 'Divinyldimethicone/Dimethicone/Phenylsilsesquioxane Crosspolymer', 'Dimethicone', 'PEG-10 Dimethicone', 'Hydrogenated Rapeseed Oil', 'C24-28 Alkyldimethylsiloxy Trimethylsiloxysilicate', 'Polymethylsilsesquioxane', 'Cetyl PEG/PPG-10/1 Dimethicone', 'Hexyl Laurate', 'PEG/PPG-18/18 Dimethicone', 'Microcrystalline Wax', 'Hydrolyzed Collagen', 'Polyglyceryl-4 Isostearate', 'Tocopheryl Acetate', 'Sodium Polyacrylate', 'Parfum (Fragrance)', 'Disteardimonium Hectorite', 'Caprylyl Glycol', 'Aluminum Hydroxide', 'Polysilicone-11', 'Propylene Carbonate', 'Triethoxycaprylylsilane', 'Butylene Glycol', 'Phenoxyethanol', 'DMDM Hydantoin', 'Xanthan Gum', 'Decylene Glycol', 'Hydrolyzed Wheat Protein', 'Ethylhexylglycerin', 'Hydrolyzed Soy Protein', 'Decyl Glucoside', 'Sodium Hyaluronate', 'Pectin', 'Hexylene Glycol', 'Serine', 'Arginine', 'Proline', 'Glucose', 'Carrageenan', 'Alpha-Isomethyl Ionone', 'Amyl Cinnamal', 'Anise Alcohol', 'Cinnamyl Alcohol', 'Citronellol', 'Geraniol', 'Hexyl Cinnamal', 'Hydroxycitronellal', 'Linalool'],
    usage_es: 'Aplica sobre el rostro limpio con los dedos, brocha o esponja, extendiendo del centro hacia afuera. Aumenta la cobertura con capas adicionales en las zonas que lo requieran.',
    disclaimer_es: 'Puede contener/may contain: Titanium Dioxide (CI 77891), Iron Oxides (CI 77491, CI 77492, CI 77499) -- la carga de pigmento varia segun el tono.',
    shades: [
      { name: 'Fair', hex: '#E4CAA8', available: true },
      { name: 'Light Sand', hex: '#D5B695', available: true },
      { name: 'Soft Honey', hex: '#DAB687', available: true },
      { name: 'Natural Beige', hex: '#D9AD87', available: true },
      { name: 'Warm Beige', hex: '#D0AA7B', available: true },
      { name: 'Creamy Natural', hex: '#BB9876', available: true },
      { name: 'Sun Beige', hex: '#BB9564', available: true },
      { name: 'Caramel', hex: '#A67A54', available: true },
      { name: 'Cocoa', hex: '#62402E', available: false },
    ] },
  // Fix 84: segundo producto de "Maquillaje" (Carlos, 2026-09-01). Mismo
  // patron de shades que NACAR-11, 7 tonos, todos con stock.
  { sku: 'NACAR-12', vertical: 'nacar', price: '$340 MXN', related: ['NACAR-11', 'NACAR-13', 'NACAR-14', 'NACAR-15'], favorito: false,
    name_i18n: { es: 'Brillo Labial', en: 'Lip Gloss', fr: 'Gloss à Lèvres' },
    description_i18n: { es: 'Formula que se funde sobre los labios, con un acabado brillante inigualable y efecto voluminizador.', en: 'A formula that melts onto your lips, delivering an unbeatable glossy finish with a plumping effect.', fr: 'Une formule qui fond sur les levres, pour une finition brillante inegalee et un effet volumateur.' },
    image: 'media/nacar-12-brillo-front-v3.webp',
    images: ['media/nacar-12-brillo-front-v3.webp', 'media/nacar-12-brillo-lifestyle-hojas.webp', 'media/nacar-12-brillo-lifestyle-mano.webp'],
    long_description_es: 'Acabado brillante y luminoso, con una formula ligera y no pegajosa. Su efecto voluminizador incluye activos que mantienen tus labios suaves e hidratados. Presentacion de 8.5 g. Disponible en 7 tonos.',
    ingredients_es: ['Hydrogenated Polyisobutene', 'Tridecyl Trimellitate', 'Caprylic/Capric Triglyceride', 'Microcrystalline Wax (Cera Microcristalina)', 'Parfum (Fragrance)', 'Hydrogenated Vegetable Oil', 'Beeswax (Cera Alba)', 'Tocopheryl Acetate', 'Simmondsia Chinensis (Jojoba) Seed Oil', 'Hydrogenated Palm Acid', 'Mica', 'Silica', 'Stearyl Stearate', 'Dibutyl Lauroyl Glutamide', 'Calcium Aluminum Borosilicate', 'Bis-Stearyl Dimethicone', 'Phenoxyethanol', 'BHT', 'Cyclamen Aldehyde', 'Iron Oxide (CI 77491)', 'Titanium Dioxide (CI 77891)'],
    usage_es: 'Utilizalo solo o combinalo con tu labial hidratante o mate favorito.',
    shades: [
      { name: 'Diamante', hex: '#E8CFCB', available: true },
      { name: 'Ópalo', hex: '#C46B85', available: true },
      { name: 'Ámbar', hex: '#B97050', available: true },
      { name: 'Topaz', hex: '#BD8148', available: true },
      { name: 'Ágata', hex: '#B87684', available: true },
      { name: 'Rubí', hex: '#9E1F2E', available: true },
      { name: 'Zafiro', hex: '#7A5578', available: true },
    ] },
  // Fix 87: tercer producto de "Maquillaje" (Carlos, 2026-09-01) -- accesorio
  // (brocha), no formula cosmetica: sin ingredients_es/usage_es/shades a
  // proposito. Se agrega como el 3er miembro del cross-sell "Maquillaje": se
  // referencia desde related de NACAR-11/12, pero su propio related queda
  // vacio (instruccion explicita de Carlos -- "cuando compran solo la brocha
  // no le pones nada").
  { sku: 'NACAR-13', vertical: 'nacar', price: '$190 MXN', related: ['NACAR-14', 'NACAR-15'], favorito: false,
    name_i18n: { es: 'Brocha para Maquillaje Líquido', en: 'Liquid Foundation Brush', fr: 'Pinceau pour Maquillage Liquide' },
    description_i18n: { es: 'Consigue una piel perfecta y sin filtro con nuestra Brocha para Base de Maquillaje, que gracias a sus mas de 200 mil cerdas te brindara un acabado aterciopelado e impecable.', en: 'Get flawless, filter-free skin with our Foundation Brush, whose 200,000+ bristles deliver a velvety, impeccable finish.', fr: 'Obtenez une peau parfaite et sans filtre grace a notre Pinceau Fond de Teint, dont les plus de 200 000 poils offrent un fini veloute et impeccable.' },
    image: 'media/nacar-13-brocha-front.webp',
    images: ['media/nacar-13-brocha-front.webp', 'media/nacar-13-brocha-closeup-bucket.webp', 'media/nacar-13-brocha-closeup-mano.webp'],
    long_description_es: ['Especialmente diseñada para base de maquillaje', 'Aplicación de cobertura media a alta', 'Tipo de Cerda: Sintética.'] },
  // Fix 116: cuarto producto de "Maquillaje" (Carlos, 2026-09-04) -- primer
  // labial de la categoria, con 10 tonos (mismo patron shades que NACAR-11/12).
  { sku: 'NACAR-14', vertical: 'nacar', price: '$240 MXN', related: ['NACAR-11', 'NACAR-12', 'NACAR-13', 'NACAR-15'], favorito: false,
    name_i18n: { es: 'Labial Hidratante FPS 15', en: 'Moisturizing Lipstick SPF 15', fr: 'Rouge à Lèvres Hydratant FPS 15' },
    description_i18n: { es: 'Labiales Hidratantes FPS15, con una gama de tonos imprescindibles que haran deslumbrar tus labios en cualquier ocasion. Su formula es la combinacion perfecta entre textura ultra cremosa y colores intensos de larga duracion.', en: 'Moisturizing Lipsticks SPF15, with an essential range of shades that will make your lips dazzle on any occasion. Its formula is the perfect combination of an ultra-creamy texture and long-lasting, intense color.', fr: 'Rouges a Levres Hydratants FPS15, avec une gamme de teintes incontournables qui feront briller vos levres en toute occasion. Sa formule est la combinaison parfaite entre une texture ultra-cremeuse et des couleurs intenses longue tenue.' },
    image: 'media/nacar-14-labial-front.webp',
    images: ['media/nacar-14-labial-front.webp', 'media/nacar-14-labial-gama-tonos.webp', 'media/nacar-14-labial-lifestyle-piedra.webp', 'media/nacar-14-labial-lifestyle-arroyo.webp'],
    long_description_es: ['Alta pigmentación', 'Larga duración', 'Efecto satinado', 'Fórmula que acondiciona y humecta los labios', 'Adicionados con FPS 15 que protege tus labios contra los daños ambientales y los rayos UV.'],
    ingredients_es: ['Ricinus Communis (Castor) Seed Oil', 'Euphorbia Cerifera Cera', 'Benzophenone-3', 'Ethylhexyl Methoxycinnamate', 'Isopropyl Myristate', 'Aroma (Flavor)', 'Paraffin', 'Copernicia Cerifera (Carnauba) Cera', 'Hydrogenated Microcrystalline Wax', 'Microcrystalline Wax', 'Hydrogenated Vegetable Oil', 'Cera Alba', 'Tocopheryl Acetate', 'Hydrogenated Palm Acid', 'Stearyl Stearate', 'Phenoxyethanol', 'BHT', 'Butyrospermum Parkii (Shea) Butter', 'Canola Oil', 'Vitis Vinifera (Grape) Seed Oil', 'Titanium Dioxide (CI 77891)', 'Mica (CI 77019)', 'Red 6 Lake (CI 15850)', 'Yellow 6 Lake (CI 15980)', 'Red 7 Lake (CI 15850)', 'Iron Oxides (CI 77491)'],
    usage_es: 'Aplica directamente sobre los labios limpios, desde el centro hacia las comisuras. Reaplica despues de comer, beber o de una exposicion solar prolongada.',
    shades: [
      { name: 'Escarlata', hex: '#C5283A', available: true },
      { name: 'Orquídea', hex: '#D8678F', available: true },
      { name: 'Frambuesa', hex: '#C65B6D', available: true },
      { name: 'Arena', hex: '#C1867C', available: true },
      { name: 'Rosa Palo', hex: '#D1888E', available: true },
      { name: 'Coral', hex: '#D76258', available: true },
      { name: 'Damasco', hex: '#E0857B', available: true },
      { name: 'Cereza', hex: '#D24352', available: true },
      { name: 'Fucsia', hex: '#C01D4B', available: true },
      { name: 'Ciruela', hex: '#4C1A32', available: true },
    ] },
  // Fix 117: quinto producto de "Maquillaje" (Carlos, 2026-09-04) -- polvo
  // iluminador con 3 tonos (mismo patron shades que NACAR-11/12/14).
  // "disclaimer_es" separa la clausula "Pode conter" (Carlos la paso en
  // portugues -- "may contain") de la lista principal de ingredients_es,
  // mismo patron que el disclaimer de NACAR-11.
  { sku: 'NACAR-15', vertical: 'nacar', price: '$240 MXN', related: ['NACAR-11', 'NACAR-12', 'NACAR-13', 'NACAR-14'], favorito: false,
    name_i18n: { es: 'Polvo Iluminador Desert Sunset', en: 'Desert Sunset Illuminating Powder', fr: 'Poudre Illuminatrice Desert Sunset' },
    description_i18n: { es: 'Polvo iluminador de larga duracion, que proporciona un brillo radiante y aterciopelado.', en: 'Long-lasting illuminating powder that delivers a radiant, velvety glow.', fr: 'Poudre illuminatrice longue tenue, qui offre un eclat radieux et velouté.' },
    image: 'media/nacar-15-polvo-front.webp',
    images: ['media/nacar-15-polvo-front.webp', 'media/nacar-15-polvo-lifestyle-marmol.webp', 'media/nacar-15-polvo-lifestyle-tocador.webp'],
    long_description_es: ['Polvo ligero', 'Textura aterciopelada', 'Acabado uniforme', 'Larga duración'],
    ingredients_es: ['Talc', 'Zea Mays (Corn) Starch', 'Dimethicone', 'Octyldodecyl Stearoyl Stearate', 'Zinc Stearate', 'Pentaerythrityl Tetraisostearate', 'Caprylyl Glycol', 'Isononyl Isononanoate', 'Phenoxyethanol', 'Hexylene Glycol'],
    disclaimer_es: 'Puede contener/may contain: Tin Oxide, Mica, CI 77891, CI 77491, CI 77492, CI 77499 -- la carga de pigmento varia segun el tono.',
    usage_es: 'Aplica con brocha sobre pomulos, puente de la nariz y arco de cupido con movimientos suaves. Usalo solo o sobre tu base de maquillaje favorita.',
    shades: [
      { name: 'Desert Sunset', hex: '#AA755C', available: true },
      { name: 'Desert Rose', hex: '#BC897A', available: true },
      { name: 'Desert Sand', hex: '#CAA699', available: true },
    ] },

  // Fix 158 (Carlos, 2026-09-26): producto nuevo agregado por el panel de
  // admin -- no aparecio en el sitio porque el catalogo publico (V.nacar en
  // index.html) es un arreglo estatico por idioma, y applyAdminOverridesToV()
  // SOLO sobreescribe fichas que ya existen ahi por SKU (ver su propio
  // comentario de cabecera: "nunca toca tag/img/thumb/shades/related, que
  // siguen viniendo del codigo") -- nunca inyecta una ficha nueva. Se agrega
  // aqui + en index.html (V.nacar ES/EN/FR) siguiendo el mismo patron manual
  // de siempre (ver Fix 71/84/87). usage_es se deja vacio a proposito: Carlos
  // no proporciono el modo de uso, no se inventa una instruccion de aplicacion
  // de un producto cosmetico -- pendiente que la de.
  { sku: 'NACAR-16', vertical: 'nacar', price: '$470 MXN', related: [], favorito: false, system: 'time_specialist',
    name_i18n: { es: 'Crema para Contorno de Ojos', en: 'Eye Contour Cream', fr: 'Crème Contour des Yeux' },
    description_i18n: { es: 'Cuida y mejora la apariencia de líneas finas y arrugas en la delicada zona del contorno de ojos, contribuye a reducir la apariencia de las bolsas y ojeras logrando una mirada revitalizada. Se recomienda utilizar el sistema completo para lograr mejores resultados.', en: 'Cares for and improves the appearance of fine lines and wrinkles in the delicate eye contour area, and helps reduce the look of puffiness and dark circles for a revitalized gaze. Use with the complete system for best results.', fr: "Prend soin de la zone délicate du contour des yeux et améliore l'apparence des ridules, tout en aidant à réduire les poches et les cernes pour un regard revitalisé. Utilisez avec le système complet pour de meilleurs résultats." },
    image: 'media/nacar-16-contorno-front.webp',
    images: ['media/nacar-16-contorno-front.webp', 'media/nacar-16-contorno-lifestyle.webp'],
    long_description_es: ['Mejora la apariencia de líneas finas y arrugas', 'Brinda un efecto lifting en la mirada', 'Contribuye a reducir la apariencia de las bolsas y ojeras', 'Brinda firmeza y elasticidad al contorno', 'Ayuda a retrasar y disminuir los signos de edad en el área de los ojos'],
    ingredients_es: ['Aqua (Water)', 'Caprylic/Capric Triglyceride', 'Sodium Acrylates Copolymer', 'Cetearyl Alcohol', 'Macadamia Ternifolia Seed Oil', 'Camellia Japonica Seed Oil', 'Hyaluronic Acid', 'Tocopheryl Acetate', 'Bakuchiol', 'Triticum Vulgare/Aestivum (Wheat) Grain Extract', 'Portulaca Oleracea Extract', 'Helianthus Annuus (Sunflower) Seed Oil', 'Rosmarinus Officinalis (Rosemary) Leaf Extract', 'Acetyl Hexapeptide-8', 'Glycerin', 'Lecithin', 'Soy Isoflavones', 'Polysorbate 80', 'Alcohol', 'Sodium Polyacrylate', 'Phenoxyethanol', 'Butylene Glycol', 'Sodium Hydroxide', 'Tetrasodium EDTA', 'BHT'],
    usage_es: '' },
  // Fix 164 (Carlos, 2026-09-26): "Suero de Noche", 3er producto real del kit
  // T-Specialist. Foto propia (no reutiliza la de NACAR-16).
  { sku: 'NACAR-17', vertical: 'nacar', price: '$810 MXN', related: ['NACAR-08', 'NACAR-16', 'NACAR-18'], favorito: false, system: 'time_specialist',
    name_i18n: { es: 'Suero de Noche', en: 'Night Serum', fr: 'Sérum de Nuit' },
    description_i18n: { es: 'Contribuye a mejorar el aspecto de cansancio e hinchazón, actuando durante la noche y revelando una apariencia renovada por la mañana, disminuyendo los signos de la edad. Se recomienda utilizar el sistema completo para lograr mejores resultados.', en: 'Helps improve the look of tiredness and puffiness, working overnight to reveal a renewed appearance by morning while reducing signs of aging. Use with the complete system for best results.', fr: "Aide à améliorer l'aspect de fatigue et de gonflement, en agissant pendant la nuit pour révéler une apparence renouvelée au réveil, tout en réduisant les signes de l'âge. Utilisez avec le système complet pour de meilleurs résultats." },
    image: 'media/nacar-17-suero-noche-front.webp',
    images: ['media/nacar-17-suero-noche-front.webp', 'media/nacar-17-suero-lifestyle-mano.webp', 'media/nacar-17-suero-lifestyle-cactus.webp'],
    long_description_es: ['Mejora la apariencia de las líneas de expresión y la hiperpigmentación', 'Disminuye los signos de cansancio e hinchazón de la piel', 'Colabora a incrementar la firmeza y elasticidad de la piel', 'Retrasa el envejecimiento prematuro', 'Actúa revelando una apariencia renovada por la mañana'],
    ingredients_es: ['Aqua (Water)', 'Caprylic/Capric Triglyceride', 'Niacinamide', 'Glycerin', 'Cetearyl Alcohol', 'Sodium Acrylates Copolymer', 'Dimethicone', 'Macadamia Ternifolia Seed Oil', 'Camellia Japonica Seed Oil', 'Tocopheryl Acetate', 'Bakuchiol', 'Hyaluronic Acid', 'Retinyl Palmitate', 'Squalene', 'Tocopherol', 'Triticum Vulgare/Aestivum (Wheat) Grain Extract', 'Portulaca Oleracea Extract', 'Helianthus Annuus (Sunflower) Seed Oil', 'Rosmarinus Officinalis (Rosemary) Leaf Extract', 'Hydrolyzed Oat Protein', 'Lecithin', 'Hydrogenated Lecithin', 'Theobroma Cacao (Cocoa) Seed Butter', 'Adenosine Triphosphate', 'Mica', 'Dipotassium Phosphate', 'PVP', 'Quercetin', 'Acetyl Hexapeptide-8', 'Sodium Polyacrylate', 'Phenoxyethanol', 'Caprylyl Glycol', 'Decylene Glycol', 'Butylene Glycol', 'Tetrasodium EDTA', 'Disodium EDTA', 'BHT'],
    usage_es: '' },
  // Fix 164: "Suplemento T-Specialist". Fix 197 (2026-10-04): Carlos envio las 3
  // fotos (caja con splash, espejo y cactus) -- ya no esta sin foto. longDesc no viene en bullets (no se dieron Beneficios en el
  // mensaje original), se usa la misma descripcion corta como parrafo.
  { sku: 'NACAR-18', vertical: 'nacar', price: '$790 MXN', related: ['NACAR-08', 'NACAR-16', 'NACAR-17'], favorito: false, system: 'time_specialist',
    name_i18n: { es: 'Suplemento T-Specialist', en: 'T-Specialist Supplement', fr: 'Complément T-Specialist' },
    description_i18n: { es: 'Suplemento alimenticio, sabor arándano, adicionado con fitoceramidas de trigo, vitamina C, Vitamina E y Zinc. Contenido 150 g, caja con 30 sobres de 5 g cada uno.', en: 'Dietary supplement, blueberry flavor, with added wheat phytoceramides, vitamin C, vitamin E and zinc. Content: 150 g, box with 30 sachets of 5 g each.', fr: 'Complément alimentaire, saveur myrtille, enrichi en phytocéramides de blé, vitamine C, vitamine E et zinc. Contenu : 150 g, boîte de 30 sachets de 5 g chacun.' },
    image: 'media/nacar-18-suplemento-principal-v3.webp',
    images: ['media/nacar-18-suplemento-principal-v3.webp', 'media/nacar-18-suplemento-lifestyle-espejo-v2.webp'],
    long_description_es: 'Suplemento alimenticio, sabor arándano, adicionado con fitoceramidas de trigo, vitamina C, Vitamina E y Zinc. Contenido 150 g, caja con 30 sobres de 5 g cada uno.',
    ingredients_es: ['Goma de Acacia', 'Inulina', 'Saborizantes Artificiales', 'Extracto de Trigo', 'Ácido Cítrico', 'Ácido Tartárico', 'Glicósidos de Esteviol', 'Colorante Antocianina', 'Dióxido de Silicio', 'Ácido Málico', 'Ascorbato de Calcio', 'Gluconato de Zinc', 'Goma Guar', 'Acetato de Alfa-Tocoferol'],
    usage_es: 'Tomar 2 sobres al día.' },

  // VIGOR: primeros 3 productos reales de System Hair Specialist (Fix 165,
  // Carlos 2026-09-26) -- cierra el "se vincularan en un paso posterior" de
  // la nota de Fix 151 (arriba). ROBLE (Speciality Spot) sigue sin fichas
  // reales; RETIRED_DEMO_SKUS sigue vigente para los mocks de ambos.
  { sku: 'VIGOR-01', vertical: 'vigor', price: '$530 MXN', related: ['VIGOR-02', 'VIGOR-03'], favorito: false, system: 'hair_speciality',
    name_i18n: { es: 'Shampoo Fortificante', en: 'Fortifying Shampoo', fr: 'Shampoing Fortifiant' },
    description_i18n: { es: 'Especialmente formulado para ayudar a la recuperación capilar, reducir la caída y aumentar el grosor de la fibra capilar, haciendo lucir un cabello más hidratado, brillante y manejable.', en: 'Specially formulated to help hair recovery, reduce hair loss and increase hair fiber thickness, leaving hair looking more hydrated, shiny and manageable.', fr: "Spécialement formulé pour aider à la récupération capillaire, réduire la chute et augmenter l'épaisseur de la fibre capillaire, pour des cheveux plus hydratés, brillants et faciles à coiffer." },
    image: 'media/vigor-01-shampoo-principal-v3.webp',
    images: ['media/vigor-01-shampoo-principal-v3.webp', 'media/vigor-01-shampoo-lifestyle-tocador.webp', 'media/vigor-01-shampoo-lifestyle-mano.webp'],
    long_description_es: ['Colabora a reducir la caída del cabello', 'Favorece el fortalecimiento capilar desde la raíz', 'Recupera el brillo e hidratación del cabello', 'Protege la salud del cuero cabelludo'],
    ingredients_es: ['Aqua (Water)', 'Sodium Methyl Cocoyl Taurate', 'Cocamidopropyl Betaine', 'Cocamide DEA', 'Disodium Cocoamphodiacetate', 'Curcuma Longa (Turmeric) Callus Conditioned Media', 'Calendula Officinalis Flower Extract', 'Thymus Vulgaris (Thyme) Extract', 'Aloe Barbadensis Leaf Extract', 'Glycerin', 'Disodium Laureth Sulfosuccinate', 'PEG-40 Hydrogenated Castor Oil', 'Chlorphenesin', 'Trideceth-9', 'Laureth-4', 'Phytic Acid', 'Glycol Distearate', 'Parfum (Fragrance)', 'Sodium Chloride', 'Sodium Benzoate', 'Pentylene Glycol', 'Citric Acid', 'Potassium Sorbate', 'Tetrasodium EDTA', 'Phenoxyethanol'],
    usage_es: 'Lavar el cabello masajeando por un minuto el cuero cabelludo. Aclarar con abundante agua. Repetir de ser necesario.' },
  { sku: 'VIGOR-02', vertical: 'vigor', price: '$695 MXN', related: ['VIGOR-01', 'VIGOR-03'], favorito: false, system: 'hair_speciality',
    name_i18n: { es: 'Loción Capilar Fortificante', en: 'Fortifying Hair Lotion', fr: 'Lotion Capillaire Fortifiante' },
    description_i18n: { es: 'Estimula y tonifica el cuero cabelludo para obtener un cabello más abundante, hidratado, brillante y manejable.', en: 'Stimulates and tones the scalp for fuller, more hydrated, shiny and manageable hair.', fr: 'Stimule et tonifie le cuir chevelu pour des cheveux plus abondants, hydratés, brillants et faciles à coiffer.' },
    image: 'media/vigor-02-locion-principal-v3.webp',
    images: ['media/vigor-02-locion-principal-v3.webp', 'media/vigor-02-locion-lifestyle-loto.webp', 'media/vigor-02-locion-lifestyle-flatlay.webp'],
    long_description_es: ['Controla la caída del cabello', 'Fomenta la microcirculación en el cuero cabelludo', 'Estimula el crecimiento del cabello', 'Colabora a recuperar y aumentar el volumen capilar'],
    ingredients_es: ['Aqua (Water)', 'Alcohol Denat.', 'Glycerin', 'Curcuma Longa (Turmeric) Callus Conditioned Media', 'Thymus Vulgaris (Thyme) Extract', 'PEG-40 Hydrogenated Castor Oil', 'Trideceth-9', 'Chlorphenesin', 'Phytic Acid', 'Lactic Acid', 'Potassium Sorbate', 'Parfum (Fragrance)', 'Tromethamine', 'Phenoxyethanol', 'Pentylene Glycol'],
    usage_es: 'Después de lavar el cabello con el Shampoo Fortificante, con el cabello seco o ligeramente húmedo, aplicar la loción directamente en el cuero cabelludo con ayuda del gotero, enfocándose en sienes, coronilla y nacimiento del cabello. Masajear suavemente por un minuto, distribuyendo el producto por todo el cuero cabelludo. No enjuagar. Para mejores resultados, usar diariamente, de preferencia por las noches.' },
  { sku: 'VIGOR-03', vertical: 'vigor', price: '$1,035.00 MXN', related: ['VIGOR-01', 'VIGOR-02'], favorito: false, system: 'hair_speciality',
    name_i18n: { es: 'Suplemento H-Specialist', en: 'H-Specialist Supplement', fr: 'Complément H-Specialist' },
    description_i18n: { es: 'Suplemento alimenticio sabor fresa, adicionado con KERANAT™, Biotina, Vitamina A, C, B5, B6, Zinc y Selenio. Contenido 150 g, caja con 30 sobres de 5 g cada uno.', en: 'Strawberry-flavored dietary supplement, with added KERANAT™, Biotin, Vitamin A, C, B5, B6, Zinc and Selenium. Content: 150 g, box with 30 sachets of 5 g each.', fr: "Complément alimentaire saveur fraise, enrichi en KERANAT™, Biotine, Vitamine A, C, B5, B6, Zinc et Sélénium. Contenu : 150 g, boîte de 30 sachets de 5 g chacun." },
    image: 'media/vigor-03-suplemento-principal-v3.webp',
    images: ['media/vigor-03-suplemento-principal-v3.webp', 'media/vigor-03-suplemento-lifestyle-tina-v2.webp', 'media/vigor-03-suplemento-lifestyle-bote.webp'],
    long_description_es: 'Suplemento alimenticio sabor fresa, adicionado con KERANAT™, Biotina, Vitamina A, C, B5, B6, Zinc y Selenio. Contenido 150 g, caja con 30 sobres de 5 g cada uno. Este producto no es un medicamento. El consumo de este producto es responsabilidad de quien lo recomienda y de quien lo usa.',
    ingredients_es: ['Fibra de Acacia', 'Aceite de Mijo (Panicum miliaceum)', 'Ácido Ascórbico', 'Sabor Fresa (Saborizante Idéntico al Natural)', 'Ácido Málico (Acidulante)', 'Dióxido de Silicio (Antihumectante)', 'Lecitina de Girasol (Estabilizante)', 'Citrato de Potasio (Regulador de Acidez)', 'Glucósidos de Esteviol (Edulcorante Natural)', 'Goma Guar (Estabilizante)', 'Goma Xanthana (Estabilizante)', 'Ácido Cítrico (Acidulante)', 'Color Carmín (Colorante Natural)', 'Óxido de Zinc', 'Extracto de Fruto del Monje (Siraitia grosvenorii) (Fruto) (Edulcorante Natural)', 'Pantotenato de Calcio', 'Color Cúrcuma (Colorante Natural)', 'Palmitato de Vitamina A', 'Clorhidrato de Piridoxina', 'Selenita de Sodio', 'Biotina'],
    usage_es: 'Tomar 1 sobre diluido en agua diariamente.' },

  // ROBLE (System Spot Specialist): Fix 201 (Carlos, 2026-10-05) -- primeros 2
  // productos reales. ROBLE-01..04 mock se borraron en Fix 154, los SKUs
  // quedaron libres. Ingredientes/modo de uso del suplemento: Carlos no los
  // envio todavia (no se inventan; la ficha oculta esas secciones si estan vacias).
  { sku: 'ROBLE-01', vertical: 'roble', price: '$630 MXN', related: ['ROBLE-02', 'ROBLE-03'], favorito: false, system: 'spot_speciality',
    name_i18n: { es: 'Suplemento Spot Specialist', en: 'Spot Specialist Supplement', fr: 'Complément Spot Specialist' },
    description_i18n: { es: 'Suplemento alimenticio sabor Manzana Verde, adicionado con Probióticos Lactobacillus Rhamnosus, Vitaminas A, C, Niacina y Zinc. Contenido 150 g, caja con 30 sobres de 5 g cada uno.', en: 'Green apple flavored dietary supplement, with added Lactobacillus rhamnosus probiotics, vitamins A and C, niacin and zinc. Content: 150 g, box with 30 sachets of 5 g each.', fr: 'Complément alimentaire saveur pomme verte, enrichi en probiotiques Lactobacillus rhamnosus, vitamines A et C, niacine et zinc. Contenu : 150 g, boîte de 30 sachets de 5 g chacun.' },
    image: 'media/roble-01-suplemento-front.webp',
    images: ['media/roble-01-suplemento-front.webp', 'media/roble-01-suplemento-lifestyle-bote.webp', 'media/roble-01-suplemento-lifestyle-vaso.webp'],
    long_description_es: 'Suplemento alimenticio sabor Manzana Verde, adicionado con Probióticos Lactobacillus Rhamnosus, Vitaminas A, C, Niacina y Zinc. Contenido 150 g, caja con 30 sobres de 5 g cada uno.',
    ingredients_es: [],
    usage_es: '' },
  { sku: 'ROBLE-02', vertical: 'roble', price: '$310 MXN', related: ['ROBLE-01', 'ROBLE-03'], favorito: false, system: 'spot_speciality',
    name_i18n: { es: 'Dermolimpiador Facial', en: 'Facial Dermo-Cleanser', fr: 'Dermo-nettoyant Visage' },
    description_i18n: { es: 'Limpiador facial adicionado con ácido salicílico que remueve las impurezas, limpia los poros a profundidad, sin resecar la piel.', en: 'Facial cleanser with added salicylic acid that removes impurities and deep-cleans pores without drying the skin.', fr: 'Nettoyant visage enrichi en acide salicylique qui élimine les impuretés et nettoie les pores en profondeur, sans dessécher la peau.' },
    image: 'media/roble-02-dermolimpiador-front.webp',
    images: ['media/roble-02-dermolimpiador-front.webp', 'media/roble-02-dermolimpiador-lifestyle-agave.webp', 'media/roble-02-dermolimpiador-lifestyle-spa.webp'],
    long_description_es: ['Limpia la piel sin secarla y sin dejar efecto de tirantez.', 'Remueve impurezas y limpia los poros a profundidad.', 'Disminuye la acumulación de impurezas y sebo en el rostro.'],
    ingredients_es: ['AQUA (WATER)', 'SODIUM C14-16 OLEFIN SULFONATE', 'COCAMIDOPROPYL BETAINE', 'SODIUM LAUROYL METHYL ISETHIONATE', 'PROPYLENE GLYCOL', 'PEG-200 HYDROGENATED GLYCERYL PALMATE', 'PEG/PPG-120/10 TRIMETHYLOLPROPANE TRIOLEATE', 'LAURETH-2', 'SODIUM CHLORIDE', 'SALICYLIC ACID', 'BACILLUS FERMENT EXTRACT FILTRATE', 'ALLANTOIN', 'PEG-7 GLYCERYL COCOATE', 'MENTHOL', 'PHENOXYETHANOL', 'ETHYLHEXYLGLYCERIN', 'SODIUM BENZOATE', 'SODIUM HYDROXIDE', 'CITRIC ACID', 'TETRASODIUM EDTA'],
    usage_es: 'Uso mañana y noche.' },

  // Fix 202 (Carlos, 2026-10-05): Gel Localizado Spot Specialist (15 ml). Sin "Usos recomendados"
  // en el texto que envio Carlos -> usage vacio (no se inventa).
  { sku: 'ROBLE-03', vertical: 'roble', price: '$250 MXN', related: ['ROBLE-02', 'ROBLE-01'], favorito: false, system: 'spot_speciality',
    name_i18n: { es: 'Gel Localizado Spot Specialist', en: 'Spot Specialist Spot Gel', fr: 'Gel Localisé Spot Specialist' },
    description_i18n: { es: 'Gel localizado para efecto directo en los brotes. Disminuye la apariencia del tamaño de las imperfecciones, a la vez que evita la acumulación de impurezas.', en: 'Targeted gel with direct effect on breakouts. Reduces the appearance of blemish size while preventing the buildup of impurities.', fr: 'Gel localisé à effet direct sur les boutons. Réduit l\'apparence de la taille des imperfections tout en évitant l\'accumulation d\'impuretés.' },
    image: 'media/roble-03-gel-localizado-front-v2.webp',
    images: ['media/roble-03-gel-localizado-front-v2.webp', 'media/roble-03-gel-localizado-lifestyle-espejo-v2.webp', 'media/roble-03-gel-localizado-lifestyle-reposo-v2.webp'],
    long_description_es: ['Disminuye el tamaño de brotes.', 'Ayuda a desobstruir los poros de manera continua.', 'Evita la acumulación de impurezas, disminuyendo la aparición de nuevos brotes.'],
    ingredients_es: ['AQUA (WATER)', 'ALCOHOL', 'PROPYLENE GLYCOL', 'AMMONIUM POLYACRYLOYLDIMETHYL TAURATE', 'SALICYLIC ACID', 'MADECASSOSIDE', 'ALLANTOIN', 'BACILLUS FERMENT EXTRACT FILTRATE', 'PORTULACA OLERACEA EXTRACT', 'BUTYLENE GLYCOL', 'ETHYLHEXYLGLYCERIN', 'TETRASODIUM EDTA', 'PHENOXYETHANOL', 'SODIUM HYDROXIDE'],
    usage_es: '' },

  // Accesorios de carrito (upsell de bolsas, ver BAG_MODELS en index.html).
  // vertical:'accessory' a proposito -- no pertenecen a ninguno de los 4
  // sistemas, asi que nunca aparecen en el grid de productos por vertical,
  // solo en el panel del carrito. Antes de este seed no existian en Mongo,
  // por eso addToCart('BAG-...') tronaba con "producto no existe".
  { sku: 'BAG-LINO-BEIGE', vertical: 'accessory', price: '$249 MXN', related: [],
    name_i18n: { es: 'Bolsa Lino Beige', en: 'Beige Linen Bag', fr: 'Sac Lin Beige' },
    description_i18n: { es: 'Compacta, ideal para tu rutina de 2 a 4 productos.', en: 'Compact, ideal for a 2 to 4 product routine.', fr: 'Compact, ideal pour 2 a 4 produits.' } },
  { sku: 'BAG-TERRACOTA', vertical: 'accessory', price: '$329 MXN', related: [],
    name_i18n: { es: 'Bolsa Terracota XL', en: 'Terracotta XL Bag', fr: 'Sac Terracotta XL' },
    description_i18n: { es: 'Mas espacio, para viajar con tu sistema completo.', en: 'More room, to travel with your full system.', fr: "Plus d'espace pour voyager avec votre systeme complet." } },
  // Fix 271: clon de la brocha (NACAR-13) al monto minimo de Clip para probar cobros.
  // test_only:true -> solo se muestra y se cobra con CLIP_ENV=test (ver lib/testProduct.js).
  { sku: 'TEST-01', vertical: 'nacar', price: '$10 MXN', related: [], favorito: false, test_only: true,
    name_i18n: { es: 'Producto de prueba', en: 'Test product', fr: 'Produit de test' },
    description_i18n: { es: 'Solo para probar pagos con Clip en ambiente de pruebas. No se envia.', en: 'Only for testing Clip payments in the test environment. Not shipped.', fr: 'Uniquement pour tester les paiements Clip en environnement de test. Non expedie.' },
    image: 'media/nacar-13-brocha-front.webp',
    images: ['media/nacar-13-brocha-front.webp', 'media/nacar-13-brocha-closeup-bucket.webp', 'media/nacar-13-brocha-closeup-mano.webp'],
    long_description_es: ['Producto exclusivo para pruebas de pago.', 'Clon de la Brocha para Maquillaje Liquido.', 'No genera envio.'] },
];

async function main() {
  if (!MONGODB_URI) throw new Error('Falta MONGODB_URI en las variables de entorno.');
  const client = new MongoClient(MONGODB_URI);
  await client.connect();
  try {
    const db = client.db(MONGODB_DB);
    const now = new Date();
    // Fix 271: --only=SKU1,SKU2 siembra solo esos productos (no pisa precios/ediciones del panel en el resto).
    const onlyArg = process.argv.find((a) => a.startsWith('--only='));
    const only = onlyArg ? onlyArg.slice(7).split(',').map((x) => x.trim()).filter(Boolean) : null;
    for (const p of PRODUCTS) {
      if (only && only.indexOf(p.sku) === -1) continue;
      const setFields = {
        vertical: p.vertical,
        name_i18n: p.name_i18n,
        description_i18n: p.description_i18n,
        unit_price: parsePrice(p.price),
        currency: 'MXN',
        related: p.related,
        status: 'active',
        updated_at: now,
      };
      // Campos opcionales -- solo se incluyen si el producto los trae, para no
      // pisar con "undefined" (rating de demo vs. productos reales sin rating
      // todavia; image/long_description/ingredients/usage/disclaimer son nuevos
      // y solo los traen los 4 productos reales de Carlos).
      if (p.rating !== undefined) setFields.rating = p.rating;
      if (p.image !== undefined) setFields.image = p.image;
      // Fix 155 (Carlos, 2026-09-24): galeria completa de fotos por producto
      // (portada + extras) para que el panel admin deje de mostrar solo una
      // foto al abrir la ficha -- ver ADMIN_IMAGE_STATE en index.html, cae a
      // [p.image] cuando p.images esta vacio. OJO: applyAdminOverridesToV()
      // en index.html usa images[0]/images.slice(1) para pisar el
      // img/thumb/gallery que el storefront le muestra al cliente en cuanto
      // este campo tenga contenido -- los valores de abajo son EXACTAMENTE
      // los mismos que ya vive en V.nacar (index.html), asi que activar este
      // campo no cambia nada visible en el sitio, solo alimenta el admin.
      if (Array.isArray(p.images) && p.images.length) { setFields.images = p.images; setFields.image = p.images[0]; }
      if (p.long_description_es !== undefined) setFields.long_description_es = p.long_description_es;
      if (p.ingredients_es !== undefined) setFields.ingredients_es = p.ingredients_es;
      if (p.usage_es !== undefined) setFields.usage_es = p.usage_es;
      if (p.disclaimer_es !== undefined) setFields.disclaimer_es = p.disclaimer_es;
      // Fix 84: tonos del selector tipo carrusel (NACAR-11/12) -- ver
      // renderPdShades() en index.html. Solo los productos de Maquillaje
      // traen este campo; el resto del catalogo no se ve afectado.
      if (p.shades !== undefined) setFields.shades = p.shades;
      // Fix 74: atributo "Favoritos de Renuevate" (Carlos, 2026-08-31) -- se
      // filtra por este campo en el nuevo link/submenu del sitio. Se checa
      // !== undefined (no solo truthy) porque false es un valor valido que
      // debe guardarse igual que true.
      if (p.favorito !== undefined) setFields.favorito = p.favorito;
      // Fix 152 (Carlos, 2026-09-24): clasificacion opcional "System"
      // (time_specialist/hair_speciality/spot_speciality) del panel admin --
      // ver VALID_SYSTEMS en api/admin.js. Mismo patron !== undefined que el
      // resto de campos opcionales de este loop.
      if (p.system !== undefined) setFields.system = p.system;
      setFields.test_only = p.test_only === true; // Fix 271

      await db.collection('products').updateOne(
        { sku: p.sku },
        { $set: setFields, $setOnInsert: { created_at: now } },
        { upsert: true }
      );
      console.log(`[seed-products] ok: ${p.sku}`);
    }

    // Desactiva (no borra) los skus de demostracion reemplazados por productos
    // reales -- ver RETIRED_DEMO_SKUS arriba.
    for (const sku of (only ? [] : RETIRED_DEMO_SKUS)) {
      const result = await db.collection('products').updateOne(
        { sku },
        { $set: { status: 'inactive', updated_at: now } }
      );
      if (result.matchedCount) console.log(`[seed-products] desactivado (reemplazado): ${sku}`);
    }
    console.log(`[seed-products] listo: ${PRODUCTS.length} productos.`);
  } finally {
    await client.close();
  }
}

main().catch((err) => {
  console.error('[seed-products] error:', err);
  process.exit(1);
});

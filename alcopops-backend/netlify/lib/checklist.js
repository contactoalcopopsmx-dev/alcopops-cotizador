// Motor del checklist de carga de Alcopops.
//
// Cada artículo se calcula así:
//   cantidad = base + cantidadPor × ⌈ valorDelDriver ÷ cada ⌉     (nunca menos que "min")
//
// Drivers disponibles (se calculan por servicio):
//   none        → solo cuenta "base"
//   guests      → invitados
//   hours       → horas de servicio
//   drinks      → bebidas estimadas (Open Bar: invitados × horas × consumo por hora;
//                 Cóctel / Coffee Break: la cantidad contratada)
//   bartenders  → personal calculado para el servicio
//   modules     → módulos de barra de 2 m
//
// Los consumibles ("consumable": true) llevan el margen de seguridad global.
// Lo que NO es consumible aparece también en el checklist de regreso.

export const DRIVERS = ["none", "guests", "hours", "drinks", "bartenders", "modules"];

export const SERVICE_TYPES = {
  openBar: "Open Bar",
  openBarPremium: "Open Bar Premium",
  cocktail: "Cóctel de Bienvenida",
  coffee: "Coffee Break"
};

const it = (id, cat, name, unit, o = {}) => ({
  id, cat, name, unit,
  base: o.base || 0,
  amount: o.amount ?? 0,
  driver: o.driver || "none",
  every: o.every || 1,
  min: o.min || 0,
  consumable: !!o.consumable
});

// ---------- Equipo compartido de barra ----------
const barEquipment = () => [
  it("barra", "Barra y montaje", "Módulos de barra (2 m)", "pzas", { amount: 1, driver: "modules" }),
  it("contrabarra", "Barra y montaje", "Mesa de trabajo / contrabarra", "pzas", { amount: 1, driver: "modules", every: 2, min: 1 }),
  it("manteles", "Barra y montaje", "Manteles / faldones", "pzas", { amount: 1, driver: "modules", min: 1 }),
  it("tapetes", "Barra y montaje", "Tapetes de barra", "pzas", { amount: 1, driver: "bartenders" }),
  it("ilum", "Barra y montaje", "Iluminación de barra", "kit", { base: 1 }),
  it("ext", "Barra y montaje", "Extensión + multicontacto", "pzas", { base: 1, amount: 1, driver: "modules", every: 2 }),
  it("letrero", "Barra y montaje", "Menú / letrero de barra", "pzas", { amount: 1, driver: "modules", every: 2, min: 1 }),

  it("shaker", "Herramienta", "Shakers", "pzas", { amount: 2, driver: "bartenders" }),
  it("jigger", "Herramienta", "Jiggers", "pzas", { amount: 1, driver: "bartenders" }),
  it("cuchara", "Herramienta", "Cucharas de bar", "pzas", { amount: 1, driver: "bartenders" }),
  it("colador", "Herramienta", "Coladores (hawthorne / fino)", "pzas", { amount: 1, driver: "bartenders" }),
  it("muddler", "Herramienta", "Machacadores", "pzas", { amount: 1, driver: "bartenders" }),
  it("exprimidor", "Herramienta", "Exprimidores", "pzas", { amount: 1, driver: "bartenders" }),
  it("tabla", "Herramienta", "Tabla + cuchillo", "juego", { amount: 1, driver: "bartenders", every: 2, min: 1 }),
  it("pourer", "Herramienta", "Pourers / dosificadores", "pzas", { amount: 6, driver: "modules" }),
  it("abridor", "Herramienta", "Destapador / sacacorchos", "pzas", { amount: 1, driver: "bartenders" }),

  it("hielera", "Hielo", "Hieleras", "pzas", { base: 1, amount: 1, driver: "modules" }),
  it("pala", "Hielo", "Palas de hielo", "pzas", { amount: 1, driver: "modules", min: 1 }),
  it("cubeta", "Hielo", "Cubetas", "pzas", { amount: 1, driver: "modules", min: 2 }),

  it("trapos", "Limpieza", "Trapos de barra", "pzas", { amount: 3, driver: "bartenders" }),
  it("sanit", "Limpieza", "Sanitizante en atomizador", "pzas", { base: 1 }),
  it("bote", "Limpieza", "Bote de basura", "pzas", { amount: 1, driver: "modules", min: 1 }),
  it("bolsas", "Limpieza", "Bolsas de basura", "pzas", { amount: 3, driver: "modules", min: 3, consumable: true }),

  it("uniforme", "Personal", "Uniformes completos", "pzas", { amount: 1, driver: "bartenders" })
];

// ---------- Insumos de coctelería (por bebida) ----------
const cocktailSupplies = (premium) => [
  // 20 inv × 5 h → ~35 kg (llevan 40 y sobra)
  it("hielo", "Hielo", "Hielo", "kg", { base: 12, amount: 5, driver: "drinks", every: 16, min: 20, consumable: true }),

  // Destilados: mínimo 3 de cada uno (para ir sobrados en eventos chicos), y escala con las bebidas.
  it("tequila", "Destilados", premium ? "Tequila (premium)" : "Tequila", "bot. 750 ml", { amount: 1, driver: "drinks", every: 50, min: 3, consumable: true }),
  it("vodka", "Destilados", premium ? "Vodka (premium)" : "Vodka", "bot. 750 ml", { amount: 1, driver: "drinks", every: 70, min: 3, consumable: true }),
  it("ron", "Destilados", premium ? "Ron (premium)" : "Ron", "bot. 750 ml", { amount: 1, driver: "drinks", every: 80, min: 3, consumable: true }),
  it("ginebra", "Destilados", premium ? "Ginebra (premium)" : "Ginebra", "bot. 750 ml", { amount: 1, driver: "drinks", every: 100, min: 3, consumable: true }),
  it("whisky", "Destilados", premium ? "Whisky (premium)" : "Whisky", "bot. 750 ml", { amount: 1, driver: "drinks", every: 100, min: 3, consumable: true }),
  it("mezcal", "Destilados", premium ? "Mezcal (premium)" : "Mezcal", "bot. 750 ml", { amount: 1, driver: "drinks", every: 120, min: 3, consumable: true }),
  it("licores", "Destilados", "Licores / amargos del menú", "bot.", { amount: 1, driver: "drinks", every: 150, min: 2, consumable: true }),

  it("limon", "Frutas y garnish", "Jugo de limón", "L", { base: 1, amount: 1, driver: "drinks", every: 20, min: 5, consumable: true }),
  it("fruta", "Frutas y garnish", "Fruta de temporada", "kg", { amount: 1, driver: "drinks", every: 60, min: 1, consumable: true }),
  it("hierbas", "Frutas y garnish", "Hierbabuena / albahaca", "manojos", { amount: 1, driver: "drinks", every: 50, min: 1, consumable: true }),
  it("garnish", "Frutas y garnish", "Escarchados y deshidratados", "kit", { base: 1 }),

  // Calibrado con un evento real de 20 invitados × 5 h (~60 bebidas):
  // 4 jugos de cada sabor, 1 pulpa, 3 minerales, 3 Frescas.
  it("j_pina", "Mezcladores", "Jugo de piña", "pzas", { base: 2, amount: 1, driver: "drinks", every: 30, min: 4, consumable: true }),
  it("j_coco", "Mezcladores", "Crema de coco", "pzas", { base: 2, amount: 1, driver: "drinks", every: 30, min: 4, consumable: true }),
  it("j_naranja", "Mezcladores", "Jugo de naranja", "pzas", { base: 2, amount: 1, driver: "drinks", every: 30, min: 4, consumable: true }),
  it("j_arandano", "Mezcladores", "Jugo de arándano", "pzas", { base: 2, amount: 1, driver: "drinks", every: 30, min: 4, consumable: true }),
  it("pulpa", "Mezcladores", "Pulpa de fruta", "pzas", { amount: 1, driver: "drinks", every: 60, min: 1, consumable: true }),
  it("mineral", "Mezcladores", "Agua mineral 2 L", "botellas", { base: 1, amount: 1, driver: "drinks", every: 30, min: 3, consumable: true }),
  it("fresca", "Mezcladores", "Fresca 2 L", "botellas", { base: 1, amount: 1, driver: "drinks", every: 30, min: 3, consumable: true }),
  it("jarabe", "Mezcladores", "Jarabe natural", "L", { amount: 1, driver: "drinks", every: 65, min: 1, consumable: true }),

  // Cristalería en cajas de 24 (regresa: aparece en el checklist de regreso)
  it("c_highball", "Cristalería", "Highball", "cajas (24)", { amount: 1, driver: "guests", every: 15, min: 2 }),
  it("c_rocas", "Cristalería", "Rocas", "cajas (24)", { amount: 1, driver: "guests", every: 30, min: 1 }),
  it("c_martini", "Cristalería", "Martineras", "cajas (24)", { amount: 1, driver: "guests", every: 40, min: 1 }),
  it("c_vino", "Cristalería", "Copa de vino", "cajas (24)", { amount: 1, driver: "guests", every: 40, min: 1 }),
  it("c_shot", "Cristalería", "Shots", "cajas (24)", { amount: 1, driver: "guests", every: 25, min: 1 }),
  it("popotes", "Desechables", "Popotes", "pzas", { amount: 1, driver: "drinks", consumable: true }),
  it("servilletas", "Desechables", "Servilletas de coctel", "pzas", { amount: 3, driver: "drinks", every: 2, consumable: true })
];

// Lista real de Alcopops para Open Bar (calibrada: 20 inv × 5 h y 100 inv × 5 h).
// Equipo escala con invitados; consumibles con bebidas (invitados × horas).
const OPEN_BAR_LIST = () => [
  {"id": "modulos_de_barra_2_m", "cat": "Barra y montaje", "name": "Módulos de barra (2 m)", "unit": "pzas", "base": 0, "amount": 1, "driver": "guests", "every": 50.0, "min": 1, "consumable": false},
  {"id": "mesa_de_trabajo", "cat": "Barra y montaje", "name": "Mesa de trabajo", "unit": "pzas", "base": 1, "amount": 1, "driver": "guests", "every": 33.35, "min": 2, "consumable": false},
  {"id": "manteles", "cat": "Barra y montaje", "name": "Manteles", "unit": "pzas", "base": 0, "amount": 1, "driver": "guests", "every": 50.0, "min": 1, "consumable": false},
  {"id": "tapetes_de_barra", "cat": "Barra y montaje", "name": "Tapetes de barra", "unit": "pzas", "base": 2, "amount": 1, "driver": "guests", "every": 16.7, "min": 4, "consumable": false},
  {"id": "shakers", "cat": "Herramienta", "name": "Shakers", "unit": "pzas", "base": 5, "amount": 1, "driver": "guests", "every": 9.1, "min": 8, "consumable": false},
  {"id": "jiggers", "cat": "Herramienta", "name": "Jiggers", "unit": "pzas", "base": 1, "amount": 1, "driver": "guests", "every": 33.35, "min": 2, "consumable": false},
  {"id": "cucharas_de_bar", "cat": "Herramienta", "name": "Cucharas de bar", "unit": "pzas", "base": 1, "amount": 1, "driver": "guests", "every": 33.35, "min": 2, "consumable": false},
  {"id": "coladores", "cat": "Herramienta", "name": "Coladores", "unit": "pzas", "base": 1, "amount": 1, "driver": "guests", "every": 33.35, "min": 2, "consumable": false},
  {"id": "maceradores", "cat": "Herramienta", "name": "Maceradores", "unit": "pzas", "base": 1, "amount": 1, "driver": "guests", "every": 33.35, "min": 2, "consumable": false},
  {"id": "tabla_cuchillo", "cat": "Herramienta", "name": "Tabla + cuchillo", "unit": "pzas", "base": 1, "amount": 0, "driver": "none", "every": 1, "min": 1, "consumable": false},
  {"id": "dosificadores", "cat": "Herramienta", "name": "Dosificadores", "unit": "pzas", "base": 8, "amount": 1, "driver": "guests", "every": 6.25, "min": 12, "consumable": false},
  {"id": "destapador_sacacorchos", "cat": "Herramienta", "name": "Destapador / sacacorchos", "unit": "pzas", "base": 1, "amount": 0, "driver": "none", "every": 1, "min": 1, "consumable": false},
  {"id": "escarchador", "cat": "Herramienta", "name": "Escarchador", "unit": "pzas", "base": 0, "amount": 1, "driver": "guests", "every": 50.0, "min": 1, "consumable": false},
  {"id": "soplete", "cat": "Herramienta", "name": "Soplete", "unit": "pzas", "base": 0, "amount": 1, "driver": "guests", "every": 50.0, "min": 1, "consumable": false},
  {"id": "hielo", "cat": "Hielo", "name": "Hielo", "unit": "kg", "base": 10, "amount": 1, "driver": "drinks", "every": 2.0, "min": 40, "consumable": true},
  {"id": "hieleras", "cat": "Hielo", "name": "Hieleras", "unit": "pzas", "base": 0, "amount": 1, "driver": "guests", "every": 12.5, "min": 2, "consumable": false},
  {"id": "palas_de_hielo", "cat": "Hielo", "name": "Palas de hielo", "unit": "pzas", "base": 1, "amount": 1, "driver": "guests", "every": 33.35, "min": 2, "consumable": false},
  {"id": "tequila", "cat": "Destilados", "name": "Tequila", "unit": "bot. 750 ml", "base": 1, "amount": 1, "driver": "drinks", "every": 33.35, "min": 3, "consumable": true},
  {"id": "ron", "cat": "Destilados", "name": "Ron", "unit": "bot. 750 ml", "base": 1, "amount": 1, "driver": "drinks", "every": 42.9, "min": 3, "consumable": true},
  {"id": "vodka", "cat": "Destilados", "name": "Vodka", "unit": "bot. 750 ml", "base": 2, "amount": 1, "driver": "drinks", "every": 75.0, "min": 3, "consumable": true},
  {"id": "whisky", "cat": "Destilados", "name": "Whisky", "unit": "bot. 750 ml", "base": 1, "amount": 1, "driver": "drinks", "every": 33.35, "min": 3, "consumable": true},
  {"id": "ginebra", "cat": "Destilados", "name": "Ginebra", "unit": "bot. 750 ml", "base": 2, "amount": 1, "driver": "drinks", "every": 75.0, "min": 3, "consumable": true},
  {"id": "mezcal", "cat": "Destilados", "name": "Mezcal", "unit": "bot. 750 ml", "base": 1, "amount": 1, "driver": "drinks", "every": 42.9, "min": 3, "consumable": true},
  {"id": "licor_de_naranja", "cat": "Destilados", "name": "Licor de naranja", "unit": "bot. 750 ml", "base": 0, "amount": 1, "driver": "drinks", "every": 150.0, "min": 1, "consumable": true},
  {"id": "licor_de_curazao", "cat": "Destilados", "name": "Licor de curazao", "unit": "bot. 750 ml", "base": 0, "amount": 1, "driver": "drinks", "every": 150.0, "min": 1, "consumable": true},
  {"id": "amaretto", "cat": "Destilados", "name": "Amaretto", "unit": "bot. 750 ml", "base": 0, "amount": 1, "driver": "drinks", "every": 150.0, "min": 1, "consumable": true},
  {"id": "licor_de_cafe", "cat": "Destilados", "name": "Licor de café", "unit": "bot. 750 ml", "base": 0, "amount": 1, "driver": "drinks", "every": 150.0, "min": 1, "consumable": true},
  {"id": "crema_de_whiskey", "cat": "Destilados", "name": "Crema de whiskey", "unit": "bot. 750 ml", "base": 0, "amount": 1, "driver": "drinks", "every": 150.0, "min": 1, "consumable": true},
  {"id": "licor_de_hierbas", "cat": "Destilados", "name": "Licor de hierbas", "unit": "bot. 750 ml", "base": 0, "amount": 1, "driver": "drinks", "every": 150.0, "min": 1, "consumable": true},
  {"id": "licor_de_durazno", "cat": "Destilados", "name": "Licor de durazno", "unit": "bot. 750 ml", "base": 0, "amount": 1, "driver": "drinks", "every": 150.0, "min": 1, "consumable": true},
  {"id": "naranja", "cat": "Frutas y garnish", "name": "Naranja", "unit": "pzas", "base": 2, "amount": 1, "driver": "drinks", "every": 75.0, "min": 3, "consumable": true},
  {"id": "toronja", "cat": "Frutas y garnish", "name": "Toronja", "unit": "pzas", "base": 2, "amount": 1, "driver": "drinks", "every": 75.0, "min": 3, "consumable": true},
  {"id": "limon_persa", "cat": "Frutas y garnish", "name": "Limón persa", "unit": "pzas", "base": 11, "amount": 1, "driver": "drinks", "every": 15.8, "min": 15, "consumable": true},
  {"id": "pepino", "cat": "Frutas y garnish", "name": "Pepino", "unit": "pzas", "base": 1, "amount": 1, "driver": "drinks", "every": 100.0, "min": 2, "consumable": true},
  {"id": "hierbabuena", "cat": "Frutas y garnish", "name": "Hierbabuena", "unit": "manojos", "base": 0, "amount": 1, "driver": "drinks", "every": 42.9, "min": 2, "consumable": true},
  {"id": "deshidratados", "cat": "Frutas y garnish", "name": "Deshidratados", "unit": "kit", "base": 1, "amount": 0, "driver": "none", "every": 1, "min": 1, "consumable": true},
  {"id": "jugo_de_limon", "cat": "Mezcladores", "name": "Jugo de limón", "unit": "L", "base": 1, "amount": 1, "driver": "drinks", "every": 17.65, "min": 5, "consumable": true},
  {"id": "jugo_de_pina", "cat": "Mezcladores", "name": "Jugo de piña", "unit": "pzas", "base": 1, "amount": 1, "driver": "drinks", "every": 25.0, "min": 4, "consumable": true},
  {"id": "crema_de_coco", "cat": "Mezcladores", "name": "Crema de coco", "unit": "pzas", "base": 1, "amount": 1, "driver": "drinks", "every": 25.0, "min": 4, "consumable": true},
  {"id": "jugo_de_naranja_3_l", "cat": "Mezcladores", "name": "Jugo de naranja 3 L", "unit": "pzas", "base": 0, "amount": 1, "driver": "drinks", "every": 100.0, "min": 1, "consumable": true},
  {"id": "jugo_de_arandano_2_l", "cat": "Mezcladores", "name": "Jugo de arándano 2 L", "unit": "pzas", "base": 0, "amount": 1, "driver": "drinks", "every": 100.0, "min": 1, "consumable": true},
  {"id": "pulpa_de_frutos_rojos", "cat": "Mezcladores", "name": "Pulpa de frutos rojos", "unit": "pzas", "base": 0, "amount": 1, "driver": "drinks", "every": 50.0, "min": 2, "consumable": true},
  {"id": "pulpa_de_maracuya", "cat": "Mezcladores", "name": "Pulpa de maracuyá", "unit": "pzas", "base": 0, "amount": 1, "driver": "drinks", "every": 50.0, "min": 2, "consumable": true},
  {"id": "pulpa_de_mango", "cat": "Mezcladores", "name": "Pulpa de mango", "unit": "pzas", "base": 0, "amount": 1, "driver": "drinks", "every": 50.0, "min": 2, "consumable": true},
  {"id": "jarabe_de_sandia", "cat": "Mezcladores", "name": "Jarabe de sandía", "unit": "pzas", "base": 0, "amount": 1, "driver": "drinks", "every": 100.0, "min": 1, "consumable": true},
  {"id": "jarabe_de_manzana_verde", "cat": "Mezcladores", "name": "Jarabe de manzana verde", "unit": "pzas", "base": 0, "amount": 1, "driver": "drinks", "every": 100.0, "min": 1, "consumable": true},
  {"id": "chamoy", "cat": "Mezcladores", "name": "Chamoy", "unit": "pzas", "base": 0, "amount": 1, "driver": "drinks", "every": 100.0, "min": 1, "consumable": true},
  {"id": "coca_cola_2_l", "cat": "Mezcladores", "name": "Coca-Cola 2 L", "unit": "pzas", "base": 0, "amount": 1, "driver": "drinks", "every": 37.5, "min": 2, "consumable": true},
  {"id": "agua_mineral_2_l", "cat": "Mezcladores", "name": "Agua mineral 2 L", "unit": "pzas", "base": 0, "amount": 1, "driver": "drinks", "every": 25.0, "min": 3, "consumable": true},
  {"id": "fresca_2_l", "cat": "Mezcladores", "name": "Fresca 2 L", "unit": "pzas", "base": 0, "amount": 1, "driver": "drinks", "every": 25.0, "min": 3, "consumable": true},
  {"id": "jarabe_natural", "cat": "Mezcladores", "name": "Jarabe natural", "unit": "L", "base": 1, "amount": 1, "driver": "drinks", "every": 27.3, "min": 4, "consumable": true},
  {"id": "agua_tonica", "cat": "Mezcladores", "name": "Agua tónica", "unit": "pzas", "base": -1, "amount": 1, "driver": "drinks", "every": 4.95, "min": 12, "consumable": true},
  {"id": "highball", "cat": "Cristalería", "name": "Highball", "unit": "cajas (24)", "base": 0, "amount": 1, "driver": "guests", "every": 25.0, "min": 1, "consumable": false},
  {"id": "rocas", "cat": "Cristalería", "name": "Rocas", "unit": "cajas (24)", "base": 0, "amount": 1, "driver": "guests", "every": 25.0, "min": 1, "consumable": false},
  {"id": "martineras", "cat": "Cristalería", "name": "Martineras", "unit": "cajas (24)", "base": 0, "amount": 1, "driver": "guests", "every": 33.35, "min": 1, "consumable": false},
  {"id": "copa_de_vino", "cat": "Cristalería", "name": "Copa de vino", "unit": "cajas (24)", "base": 0, "amount": 1, "driver": "guests", "every": 33.35, "min": 1, "consumable": false},
  {"id": "shots", "cat": "Cristalería", "name": "Shots", "unit": "cajas (24)", "base": 0, "amount": 1, "driver": "guests", "every": 25.0, "min": 1, "consumable": false},
  {"id": "popotes", "cat": "Insumos", "name": "Popotes", "unit": "pzas", "base": 0, "amount": 3, "driver": "drinks", "every": 2.75, "min": 66, "consumable": true},
  {"id": "sal", "cat": "Insumos", "name": "Sal", "unit": "pzas", "base": 0, "amount": 1, "driver": "drinks", "every": 150.0, "min": 1, "consumable": true},
  {"id": "tajin", "cat": "Insumos", "name": "Tajín", "unit": "pzas", "base": 0, "amount": 1, "driver": "drinks", "every": 150.0, "min": 1, "consumable": true},
  {"id": "cafe_hidrosoluble", "cat": "Insumos", "name": "Café hidrosoluble", "unit": "pzas", "base": 1, "amount": 0, "driver": "none", "every": 1, "min": 1, "consumable": true},
  {"id": "vainilla", "cat": "Insumos", "name": "Vainilla", "unit": "pzas", "base": 1, "amount": 0, "driver": "none", "every": 1, "min": 1, "consumable": true},
  {"id": "miel_de_maple", "cat": "Insumos", "name": "Miel de maple", "unit": "pzas", "base": 1, "amount": 0, "driver": "none", "every": 1, "min": 1, "consumable": true},
  {"id": "moscas_de_cafe", "cat": "Insumos", "name": "Moscas de café", "unit": "pzas", "base": 1, "amount": 0, "driver": "none", "every": 1, "min": 1, "consumable": true},
  {"id": "angostura", "cat": "Insumos", "name": "Angostura", "unit": "pzas", "base": 1, "amount": 0, "driver": "none", "every": 1, "min": 1, "consumable": true},
  {"id": "trapos_de_barra", "cat": "Limpieza", "name": "Trapos de barra", "unit": "pzas", "base": 2, "amount": 1, "driver": "guests", "every": 25.0, "min": 3, "consumable": false},
  {"id": "sanitizante", "cat": "Limpieza", "name": "Sanitizante", "unit": "pzas", "base": 1, "amount": 0, "driver": "none", "every": 1, "min": 1, "consumable": true},
  {"id": "bote_de_basura", "cat": "Limpieza", "name": "Bote de basura", "unit": "pzas", "base": 1, "amount": 0, "driver": "none", "every": 1, "min": 1, "consumable": false},
  {"id": "bolsas_de_basura", "cat": "Limpieza", "name": "Bolsas de basura", "unit": "pzas", "base": 1, "amount": 1, "driver": "drinks", "every": 150.0, "min": 2, "consumable": true},
  {"id": "wash", "cat": "Limpieza", "name": "Wash", "unit": "pzas", "base": 1, "amount": 0, "driver": "none", "every": 1, "min": 1, "consumable": true},
  {"id": "jabon_para_trastes", "cat": "Limpieza", "name": "Jabón para trastes", "unit": "pzas", "base": 1, "amount": 0, "driver": "none", "every": 1, "min": 1, "consumable": true},
  {"id": "filipinas", "cat": "Personal", "name": "Filipinas", "unit": "pzas", "base": 1, "amount": 1, "driver": "guests", "every": 33.35, "min": 2, "consumable": false},
  {"id": "tarjetas_de_menu", "cat": "Personal", "name": "Tarjetas de menú", "unit": "pzas", "base": 1, "amount": 1, "driver": "guests", "every": 25.0, "min": 2, "consumable": false},
  {"id": "cocktail_tags", "cat": "Personal", "name": "Cocktail tags", "unit": "pzas", "base": 1, "amount": 0, "driver": "none", "every": 1, "min": 1, "consumable": false},
  {"id": "ganchitos", "cat": "Personal", "name": "Ganchitos", "unit": "pzas", "base": 1, "amount": 0, "driver": "none", "every": 1, "min": 1, "consumable": false}
];

export function defaultRules() {
  return {
    version: 1,
    params: {
      drinksPerGuestHour: 0.6,   // Open Bar: bebidas por invitado por hora
      guestsPerBartender: 60,    // Open Bar
      cocktailsPerBartender: 150,// Cóctel de Bienvenida
      coffeesPerBarista: 150,    // Coffee Break
      minBartendersOpenBar: 2,
      guestsPerMeter: 50,        // igual que la landing: 1 m de barra por cada 50 invitados, en módulos de 2 m
      marginPct: 0               // margen extra en consumibles (tus cantidades ya van sobradas)
    },
    services: {
      openBar: OPEN_BAR_LIST(),
      openBarPremium: [
        ...OPEN_BAR_LIST(),
        it("ahumador", "Herramienta", "Ahumador + astillas", "kit", { base: 1 }),
        it("hielo_esp", "Hielo", "Hielo especial (esferas / cubo grande)", "pzas", { amount: 1, driver: "drinks", every: 4, consumable: true })
      ],
      cocktail: [
        ...barEquipment().filter((x) => !["pourer"].includes(x.id)),
        it("hielo", "Hielo", "Hielo", "kg", { amount: 5, driver: "drinks", every: 15, min: 10, consumable: true }),
        it("base", "Destilados", "Destilado base del menú", "bot. 750 ml", { amount: 1, driver: "drinks", every: 18, min: 1, consumable: true }),
        it("licores", "Destilados", "Licores / amargos del menú", "bot.", { amount: 1, driver: "drinks", every: 120, min: 1, consumable: true }),
        it("limon", "Frutas y garnish", "Limón", "kg", { amount: 1, driver: "drinks", every: 35, min: 1, consumable: true }),
        it("fruta", "Frutas y garnish", "Fruta del menú", "kg", { amount: 1, driver: "drinks", every: 40, min: 1, consumable: true }),
        it("garnish", "Frutas y garnish", "Garnish / decoración del menú", "kit", { base: 1 }),
        it("jarabe", "Mezcladores", "Jarabe natural", "L", { amount: 1, driver: "drinks", every: 50, min: 1, consumable: true }),
        it("jugos", "Mezcladores", "Jugos / purés", "L", { amount: 1, driver: "drinks", every: 20, min: 1, consumable: true }),
        it("cristal", "Cristalería", "Cristalería del menú", "cajas (24)", { amount: 1, driver: "drinks", every: 22, min: 1 }),
        it("servilletas", "Desechables", "Servilletas de coctel", "pzas", { amount: 1, driver: "drinks", consumable: true }),
        it("charolas", "Barra y montaje", "Charolas de servicio", "pzas", { amount: 1, driver: "bartenders", min: 2 })
      ],
      coffee: [
        it("cafetera", "Equipo de café", "Máquina de espresso", "pzas", { amount: 1, driver: "bartenders" }),
        it("molino", "Equipo de café", "Molino", "pzas", { amount: 1, driver: "bartenders" }),
        it("jarras", "Equipo de café", "Jarras de vapor", "pzas", { amount: 2, driver: "bartenders" }),
        it("termos", "Equipo de café", "Termos / dispensadores", "pzas", { amount: 1, driver: "drinks", every: 50, min: 2 }),
        it("tamper", "Equipo de café", "Tamper + knock box", "juego", { amount: 1, driver: "bartenders" }),
        it("mesa", "Barra y montaje", "Mesa / barra de café", "pzas", { base: 1 }),
        it("manteles", "Barra y montaje", "Manteles", "pzas", { base: 1 }),
        it("ext", "Barra y montaje", "Extensión + multicontacto (uso rudo)", "pzas", { amount: 1, driver: "bartenders", min: 1 }),
        it("cafe", "Insumos de café", "Café en grano", "kg", { amount: 1, driver: "drinks", every: 90, min: 1, consumable: true }),
        it("leche", "Insumos de café", "Leche entera", "L", { amount: 1, driver: "drinks", every: 15, min: 2, consumable: true }),
        it("leche_veg", "Insumos de café", "Leche vegetal", "L", { amount: 1, driver: "drinks", every: 50, min: 1, consumable: true }),
        it("jarabes", "Insumos de café", "Jarabes de sabor", "bot.", { amount: 1, driver: "drinks", every: 60, min: 2, consumable: true }),
        it("azucar", "Insumos de café", "Sobres de azúcar / sustituto", "pzas", { amount: 3, driver: "drinks", every: 2, consumable: true }),
        it("hielo", "Insumos de café", "Hielo para bebidas frías (5 kg)", "bolsas", { amount: 1, driver: "drinks", every: 40, min: 1, consumable: true }),
        it("vasos_t", "Desechables", "Vasos térmicos + tapas", "pzas", { amount: 11, driver: "drinks", every: 10, consumable: true }),
        it("agitadores", "Desechables", "Agitadores", "pzas", { amount: 1, driver: "drinks", consumable: true }),
        it("servilletas", "Desechables", "Servilletas", "pzas", { amount: 1, driver: "drinks", consumable: true }),
        it("trapos", "Limpieza", "Trapos", "pzas", { amount: 3, driver: "bartenders" }),
        it("bote", "Limpieza", "Bote de basura", "pzas", { base: 1 }),
        it("uniforme", "Personal", "Uniformes completos", "pzas", { amount: 1, driver: "bartenders" })
      ]
    }
  };
}

const num = (v, d = 0) => {
  const n = parseFloat(String(v ?? "").replace(",", "."));
  return isFinite(n) ? n : d;
};

// Variables que alimentan las reglas de un servicio.
export function serviceVars(svc, params) {
  const p = { ...defaultRules().params, ...(params || {}) };
  const guests = Math.max(0, Math.round(num(svc.guests)));
  const hours = Math.max(0, num(svc.hours));
  let drinks, bartenders, modules;
  if (svc.type === "openBar" || svc.type === "openBarPremium") {
    drinks = Math.ceil(guests * hours * num(p.drinksPerGuestHour, 0.6));
    bartenders = Math.max(num(p.minBartendersOpenBar, 2), Math.ceil(guests / num(p.guestsPerBartender, 60)));
    modules = Math.max(1, Math.ceil(Math.ceil(guests / num(p.guestsPerMeter, 50)) / 2));
  } else if (svc.type === "cocktail") {
    drinks = Math.max(0, Math.round(num(svc.units) || guests));
    bartenders = Math.max(1, Math.ceil(drinks / num(p.cocktailsPerBartender, 150)));
    modules = 1;
  } else {
    drinks = Math.max(0, Math.round(num(svc.units) || guests));
    bartenders = Math.max(1, Math.ceil(drinks / num(p.coffeesPerBarista, 150)));
    modules = 1;
  }
  return { none: 0, guests, hours, drinks, bartenders, modules };
}

export function itemQty(rule, vars, marginPct) {
  const every = Math.max(num(rule.every, 1), 0.0001);
  const driverVal = rule.driver === "none" ? 0 : num(vars[rule.driver]);
  let q = num(rule.base) + (rule.driver === "none" ? 0 : num(rule.amount) * Math.ceil(driverVal / every));
  if (rule.consumable && q > 0) q = q + Math.round(q * num(marginPct) / 100);
  q = Math.max(q, num(rule.min));
  return Math.ceil(q);
}

// Construye el checklist completo de un evento.
// event.services: [{type, guests, hours, units}]
// event.qtyOverrides: {itemKey: qty}  ·  event.extraItems: [{id, name, qty, unit, cat, returns}]
export function buildChecklist(event, rules) {
  const R = rules && rules.services ? rules : defaultRules();
  const params = { ...defaultRules().params, ...(R.params || {}) };
  const merged = new Map();
  const summary = [];

  for (const svc of event.services || []) {
    const list = R.services[svc.type];
    if (!list) continue;
    const vars = serviceVars(svc, params);
    summary.push({ type: svc.type, label: SERVICE_TYPES[svc.type] || svc.type, ...vars });
    for (const rule of list) {
      const q = itemQty(rule, vars, params.marginPct);
      if (q <= 0) continue;
      const key = rule.id;
      const prev = merged.get(key);
      if (!prev) {
        merged.set(key, { key, name: rule.name, cat: rule.cat, unit: rule.unit, qty: q, calc: q, consumable: rule.consumable });
      } else {
        // Consumibles se suman entre servicios; el equipo se comparte (se toma el mayor).
        const nq = rule.consumable ? prev.qty + q : Math.max(prev.qty, q);
        prev.qty = nq; prev.calc = nq;
      }
    }
  }

  const ov = event.qtyOverrides || {};
  for (const [k, v] of Object.entries(ov)) {
    const item = merged.get(k);
    if (item && v !== null && v !== "" && isFinite(+v)) item.qty = Math.max(0, Math.round(+v));
  }

  const items = [...merged.values()].filter((x) => x.qty > 0);
  for (const x of event.extraItems || []) {
    if (!x || !x.name) continue;
    items.push({
      key: "x_" + x.id, name: x.name, cat: x.cat || "Extras", unit: x.unit || "pzas",
      qty: Math.max(0, Math.round(num(x.qty, 1))), calc: null, consumable: !x.returns, extra: true
    });
  }

  const outbound = items.map((x) => ({ ...x }));
  const inbound = items
    .filter((x) => !x.consumable)
    .map((x) => ({ ...x }))
    .concat([
      { key: "r_sobrantes", name: "Botellas abiertas / insumos sobrantes", cat: "Cierre", unit: "", qty: null },
      { key: "r_limpio", name: "Equipo lavado y seco", cat: "Cierre", unit: "", qty: null },
      { key: "r_area", name: "Área de barra limpia y entregada", cat: "Cierre", unit: "", qty: null }
    ]);

  const staffNeeded = summary.reduce((a, s) => a + s.bartenders, 0);
  return { summary, staffNeeded, outbound, inbound };
}

// Detecta el tipo de servicio a partir del nombre que trae la cotización.
export function serviceTypeFromName(name) {
  const n = String(name || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  if (n.includes("open bar") || n.includes("barra libre")) return n.includes("premium") ? "openBarPremium" : "openBar";
  if (n.includes("coctel") || n.includes("bienvenida")) return "cocktail";
  if (n.includes("coffee") || n.includes("cafe")) return "coffee";
  return null;
}

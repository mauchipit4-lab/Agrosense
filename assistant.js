// AgroSense Agricultural Assistant — message processing (no UI, no external AI).
// Flow: message → validation → language → pending step → intent → service handler → reply.
// Every handler runs once per message: no loops, no self-calls, one weather request at most.
// A language model could later be plugged in at `fallbackModel`, but nothing depends on it.
import { economics, weatherAdvice, harvestEstimate, fmtDate, isoToday, parseDate } from "./agents.js";

export const fallbackModel = null; // optional future hook: async (text, lang) => string | null

/* ---------------- text helpers ---------------- */
export const norm = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "")
  .replace(/[’`´]/g, "'").replace(/[^a-z0-9'$.,/\- ]/g, " ").replace(/\s+/g, " ").trim();
const esc = (w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// word starts at a boundary; plural/suffix allowed ("tomato" matches "tomatoes")
// short words (≤3 letters) must match the whole word: "hi" ≠ "hira", "no" ≠ "nota", "bee" ≠ "beringela"
const hasWord = (t, w) => new RegExp(`(^|[^a-z'])${esc(w)}${w.length <= 3 ? "(?![a-z])" : ""}`).test(t);
const has = (t, words) => words.some((w) => hasWord(t, w));

/* ---------------- language ---------------- */
const LANG_WORDS = {
  tet: ["saida", "oinsa", "ha'u", "hau", "ita", "iha", "ohin", "aban", "kuda", "tempu", "udan", "osan", "gastu", "to'os", "toos", "hira", "bainhira", "ne'e", "mak", "atu", "lukru", "koiler", "fakar", "sin", "lae", "bondia", "botarde", "bonoite", "horiseik", "faan", "fulan", "tinan", "hatudu", "haree", "rendimentu", "ajuda", "atividade", "ikus", "ulat", "insetu", "adubu", "sosa", "gasta"],
  pt: ["como", "quando", "quanto", "quantas", "quantos", "plantei", "hoje", "amanha", "tempo", "chuva", "dinheiro", "gastei", "minhas", "meus", "minha", "quintas", "colheita", "lucro", "qual", "previsao", "sim", "nao", "ola", "obrigad", "este", "mes", "receita", "vendi", "semana", "ontem", "mostra", "tenho", "fazer"],
  en: ["what", "how", "when", "my", "today", "tomorrow", "weather", "rain", "spent", "spend", "profit", "planted", "show", "many", "much", "the", "is", "yes", "hello", "hi", "revenue", "income", "sold", "week", "month", "yesterday", "do", "have", "help", "i", "bought", "paid", "fertilizer", "seeds", "should", "prepare", "did"]
};
export function detectLang(text, fallback) {
  const t = norm(text);
  const score = Object.fromEntries(Object.entries(LANG_WORDS).map(([l, ws]) => [l, ws.filter((w) => hasWord(t, w)).length]));
  const best = Object.entries(score).sort((a, b) => b[1] - a[1])[0];
  if (!best || best[1] === 0) return fallback;
  const tie = Object.values(score).filter((v) => v === best[1]).length > 1;
  return tie && score[fallback] === best[1] ? fallback : best[0];
}

/* ---------------- replies (Tetum first) ---------------- */
const M = {
  tet: {
    hello: "Olá! Ha'u asistente AgroSense. Bele husu kona-ba tempu, ita-nia to'os ka osan. Bele mós hakerek buat ne'ebé ita halo, hanesan \"Ha'u kuda tomate ohin\".",
    help: "Ha'u bele ajuda ho:\n• Tempu: \"Tempu aban oinsá?\"\n• To'os: \"Hatudu ha'u-nia kuda\"\n• Osan: \"Ha'u gasta hira fulan ne'e?\"\n• Rai atividade: \"Ha'u kuda batar ohin\", \"Ha'u gasta $10 ba fini\"\n• Konsellu: \"Oinsá fakar bee?\"",
    not_understood: "Deskulpa, ha'u la komprende. Koko husu ho liafuan seluk, ka hili ida iha okos.",
    empty: "Hakerek pergunta ida uluk.",
    too_long: "Mensajen naruk liu. Favor hakerek badak liu (karakter 300).",
    w_day: "{day} ({date}) iha {place}: udan {rain} mm, temperatura {min}–{max}°C.",
    w_week: "Semana ne'e iha {place}: udan total {rain} mm, loron udan {days}, manas liu {max}°C.",
    w_err: "La konsege hetan previzaun tempu agora. Haree internet no koko fali.",
    w_old: "(Dadus ikus husi {when}; la iha internet.)",
    today: "Ohin", tomorrow: "Aban",
    w_heavy: "Udan boot mai: haree dalan bee no labele spray.", w_wet: "Semana udan: kuidadu ho moras fungu.",
    w_dry: "Maran no manas: fakar bee dadeer ka lokraik.", w_ok: "Tempu normal.",
    farms_none: "Ita seidauk iha to'os. Aumenta ida iha \"Ha'u-nia to'os\".",
    farms: "Ita iha to'os {n}: {list}.",
    crops_none: "Seidauk iha kuda ne'ebé moris hela.",
    crops: "Kuda ne'ebé moris hela: {list}.",
    planted: "Ita kuda {crop} iha: {dates}.",
    planted_none: "La hetan rejistu kuda {crop}.",
    which_crop: "Ai-horis saida?",
    harvest: "Koiler tuir mai: {list}.",
    harvest_none: "La iha koiler estimativa agora.",
    acts: "Atividade ikus:\n{list}",
    acts_none: "Seidauk iha atividade.",
    spent_month: "Fulan ne'e ita gasta {amt}.",
    spent_year: "Fulan 12 ikus gastu total {amt}.",
    revenue: "Rendimentu fulan 12 ikus: {amt}.",
    profit: "Lukru fulan 12 ikus: {amt} (rendimentu {earned} − gastu {spent}).",
    loss: "Fulan 12 ikus lakon {amt} (rendimentu {earned} − gastu {spent}).",
    money_none: "Seidauk iha rejistu osan.",
    c_plant: "Ha'u bele rai ida-ne'e?\nKuda {crop} iha {farm}, data {date}.",
    c_expense: "Ha'u bele rai ida-ne'e?\nGastu {amt} ({cat}){crop}, data {date}.",
    c_sale: "Ha'u bele rai ida-ne'e?\nFaan {crop}: {amt}, data {date}.",
    saved: "Rai ona.", cancelled: "Diak, la rai buat ida.", save_err: "La konsege rai. Koko fali.",
    need_farm: "Atu rai kuda, aumenta uluk ita-nia to'os.",
    ask_farm: "Iha to'os ida-ne'ebé?", ask_amount: "Montante hira (USD)? Ezemplu: 12.50",
    ask_crop: "Ai-horis saida?", bad_amount: "Ha'u la komprende montante. Hakerek númeru de'it, ezemplu: 12.50",
    yes: "Sin, rai", no: "Lae", open_farm: "Loke Ha'u-nia to'os", open_money: "Loke Osan", open_weather: "Loke Tempu",
    q_weather: "Tempu aban oinsá?", q_crops: "Hatudu ha'u-nia kuda", q_profit: "Ha'u-nia lukru hira?", q_plant: "Ha'u kuda tomate ohin", q_water: "Oinsá fakar bee?",
    kb_note: "Konsellu jerál. Ba ita-nia área, husu ekstensionista agríkola.",
    ask_ai: "Husu AI",
    act_plant: "Kuda", sale_word: "Faan"
  },
  en: {
    hello: "Hello! I'm the AgroSense assistant. Ask me about the weather, your farm or your money. You can also tell me what you did, like \"I planted tomatoes today\".",
    help: "I can help with:\n• Weather: \"What's the weather tomorrow?\"\n• Farm: \"Show my crops\"\n• Money: \"How much did I spend this month?\"\n• Record: \"I planted maize today\", \"I spent $10 on seeds\"\n• Advice: \"How should I water?\"",
    not_understood: "Sorry, I didn't understand. Try other words, or pick one below.",
    empty: "Please type a question first.",
    too_long: "That message is too long. Please keep it under 300 characters.",
    w_day: "{day} ({date}) in {place}: {rain} mm rain, {min}–{max}°C.",
    w_week: "This week in {place}: {rain} mm rain in total, {days} rainy days, up to {max}°C.",
    w_err: "I couldn't get the forecast right now. Check the internet and try again.",
    w_old: "(Last data from {when}; no internet.)",
    today: "Today", tomorrow: "Tomorrow",
    w_heavy: "Heavy rain coming: check drainage and don't spray.", w_wet: "A wet week: watch for fungal disease.",
    w_dry: "Dry and hot: water in the morning or evening.", w_ok: "Normal weather.",
    farms_none: "You have no farms yet. Add one in \"My farm\".",
    farms: "You have {n} farm(s): {list}.",
    crops_none: "No crops growing right now.",
    crops: "Crops growing now: {list}.",
    planted: "You planted {crop} on: {dates}.",
    planted_none: "I found no planting record for {crop}.",
    which_crop: "Which crop?",
    harvest: "Next harvests: {list}.",
    harvest_none: "No estimated harvests right now.",
    acts: "Recent activity:\n{list}",
    acts_none: "No activity yet.",
    spent_month: "This month you spent {amt}.",
    spent_year: "Total expenses in the last 12 months: {amt}.",
    revenue: "Revenue in the last 12 months: {amt}.",
    profit: "Profit in the last 12 months: {amt} (revenue {earned} − expenses {spent}).",
    loss: "Loss in the last 12 months: {amt} (revenue {earned} − expenses {spent}).",
    money_none: "No money records yet.",
    c_plant: "Shall I save this?\nPlanted {crop} at {farm}, date {date}.",
    c_expense: "Shall I save this?\nExpense {amt} ({cat}){crop}, date {date}.",
    c_sale: "Shall I save this?\nSold {crop}: {amt}, date {date}.",
    saved: "Saved.", cancelled: "OK, nothing was saved.", save_err: "Couldn't save. Please try again.",
    need_farm: "To record a planting, first add your farm.",
    ask_farm: "Which farm?", ask_amount: "How much (USD)? Example: 12.50",
    ask_crop: "Which crop?", bad_amount: "I didn't understand the amount. Type just a number, like 12.50",
    yes: "Yes, save", no: "No", open_farm: "Open My farm", open_money: "Open Money", open_weather: "Open Weather",
    q_weather: "What's the weather tomorrow?", q_crops: "Show my crops", q_profit: "What is my profit?", q_plant: "I planted tomatoes today", q_water: "How should I water?",
    kb_note: "General advice. For your area, ask an agricultural extension officer.",
    ask_ai: "Ask the AI",
    act_plant: "Planted", sale_word: "Sold"
  },
  pt: {
    hello: "Olá! Sou o assistente AgroSense. Pergunte sobre o tempo, a sua quinta ou o seu dinheiro. Também pode dizer o que fez, por exemplo \"Plantei tomate hoje\".",
    help: "Posso ajudar com:\n• Tempo: \"Como está o tempo amanhã?\"\n• Quinta: \"Mostra as minhas culturas\"\n• Dinheiro: \"Quanto gastei este mês?\"\n• Registar: \"Plantei milho hoje\", \"Gastei $10 em sementes\"\n• Conselhos: \"Como regar?\"",
    not_understood: "Desculpe, não percebi. Tente outras palavras ou escolha uma opção abaixo.",
    empty: "Escreva uma pergunta primeiro.",
    too_long: "Mensagem demasiado longa. Use menos de 300 caracteres.",
    w_day: "{day} ({date}) em {place}: chuva {rain} mm, {min}–{max}°C.",
    w_week: "Esta semana em {place}: chuva total {rain} mm, {days} dias de chuva, máxima {max}°C.",
    w_err: "Não consegui obter a previsão agora. Verifique a internet e tente outra vez.",
    w_old: "(Últimos dados de {when}; sem internet.)",
    today: "Hoje", tomorrow: "Amanhã",
    w_heavy: "Chuva forte a caminho: verifique a drenagem e não pulverize.", w_wet: "Semana chuvosa: atenção a doenças de fungos.",
    w_dry: "Seco e quente: regue de manhã ou ao fim da tarde.", w_ok: "Tempo normal.",
    farms_none: "Ainda não tem quintas. Adicione uma em \"Ha'u-nia to'os\".",
    farms: "Tem {n} quinta(s): {list}.",
    crops_none: "Não há culturas a crescer agora.",
    crops: "Culturas a crescer: {list}.",
    planted: "Plantou {crop} em: {dates}.",
    planted_none: "Não encontrei registo de plantação de {crop}.",
    which_crop: "Que cultura?",
    harvest: "Próximas colheitas: {list}.",
    harvest_none: "Não há colheitas estimadas agora.",
    acts: "Atividade recente:\n{list}",
    acts_none: "Ainda não há atividade.",
    spent_month: "Este mês gastou {amt}.",
    spent_year: "Total de despesas este ano: {amt}.",
    revenue: "Receita este ano: {amt}.",
    profit: "Lucro este ano: {amt} (receita {earned} − despesas {spent}).",
    loss: "Prejuízo este ano: {amt} (receita {earned} − despesas {spent}).",
    money_none: "Ainda não há registos de dinheiro.",
    c_plant: "Posso guardar isto?\nPlantou {crop} em {farm}, data {date}.",
    c_expense: "Posso guardar isto?\nDespesa {amt} ({cat}){crop}, data {date}.",
    c_sale: "Posso guardar isto?\nVenda de {crop}: {amt}, data {date}.",
    saved: "Guardado.", cancelled: "Está bem, nada foi guardado.", save_err: "Não foi possível guardar. Tente outra vez.",
    need_farm: "Para registar uma plantação, adicione primeiro a sua quinta.",
    ask_farm: "Em que quinta?", ask_amount: "Quanto (USD)? Exemplo: 12.50",
    ask_crop: "Que cultura?", bad_amount: "Não percebi o valor. Escreva só o número, por exemplo 12.50",
    yes: "Sim, guardar", no: "Não", open_farm: "Abrir quinta", open_money: "Abrir dinheiro", open_weather: "Abrir tempo",
    q_weather: "Como está o tempo amanhã?", q_crops: "Mostra as minhas culturas", q_profit: "Qual é o meu lucro?", q_plant: "Plantei tomate hoje", q_water: "Como regar?",
    kb_note: "Conselho geral. Para a sua zona, pergunte a um extensionista agrícola.",
    ask_ai: "Perguntar à IA",
    act_plant: "Plantou", sale_word: "Venda de"
  }
};
const say = (lang, key, vars) => {
  let s = (M[lang] && M[lang][key]) || M.tet[key] || key;
  if (vars) for (const k in vars) s = s.split("{" + k + "}").join(String(vars[k]));
  return s;
};

/* ---------------- agricultural knowledge (general, safe practices) ---------------- */
const KB = [
  { id: "water", words: ["fakar bee", "bee", "irrig", "water", "rega", "regar", "agua"], text: {
    tet: "Fakar bee:\n• Fakar dadeer ka lokraik, la'ós loron manas.\n• Fakar iha rai kain, labele iha tahan.\n• Kaer rai: se maran 2–3 cm iha okos, tempu atu fakar.\n• Tau du'ut maran iha rai atu bee la lakon lalais.",
    en: "Watering:\n• Water in the morning or evening, not in the midday heat.\n• Water the soil at the base, not the leaves.\n• Feel the soil: if it's dry 2–3 cm down, it's time to water.\n• Cover the soil with dry grass (mulch) to keep moisture.",
    pt: "Rega:\n• Regue de manhã ou ao fim da tarde, não ao calor do meio-dia.\n• Regue o solo junto à planta, não as folhas.\n• Toque no solo: se estiver seco a 2–3 cm, é altura de regar.\n• Cubra o solo com erva seca para guardar a humidade." } },
  { id: "soil", words: ["prepara rai", "rai di'ak", "rai diak", "soil", "solo", "terra", "kama"], text: {
    tet: "Prepara rai:\n• Hamoos du'ut no fatuk.\n• Kee rai to'o kle'an 20–30 cm.\n• Kahur kompostu ka estrumi maran ne'ebé tuan ona.\n• Iha tempu udan, halo kama as atu bee bele sai.",
    en: "Preparing soil:\n• Clear weeds and stones.\n• Dig the soil 20–30 cm deep.\n• Mix in compost or well-rotted dry manure.\n• In the wet season, make raised beds so water can drain.",
    pt: "Preparar o solo:\n• Retire ervas e pedras.\n• Cave o solo 20–30 cm de profundidade.\n• Misture composto ou estrume seco bem curtido.\n• Na época das chuvas, faça canteiros elevados para escoar a água." } },
  { id: "fert", words: ["adubu", "kompostu", "estrumi", "fertiliz", "compost", "manure", "adubo", "estrume", "composto"], text: {
    tet: "Adubu:\n• Kompostu no estrumi maran mak di'ak no baratu.\n• Tau molok kuda, no uitoan tan hafoin semana 3–4.\n• Labele tau estrumi foun besik abut, bele sunu ai-horis.\n• Ba adubu kímiku, tuir etiketa de'it.",
    en: "Fertilizer:\n• Compost and dry manure are good and cheap.\n• Add before planting, and a little more after 3–4 weeks.\n• Don't put fresh manure near roots; it can burn plants.\n• For chemical fertilizer, follow the label only.",
    pt: "Adubo:\n• Composto e estrume seco são bons e baratos.\n• Aplique antes de plantar e um pouco mais após 3–4 semanas.\n• Não ponha estrume fresco junto às raízes; pode queimar as plantas.\n• Para adubo químico, siga apenas o rótulo." } },
  { id: "plant", words: ["oinsa kuda", "how to plant", "how do i plant", "como plantar", "fini", "seed", "semente", "viveiru", "nursery", "viveiro"], text: {
    tet: "Kuda:\n• Uza fini di'ak husi ai-horis saudavel.\n• Tomate, ai-manas, beringela: kuda iha viveiru uluk, muda hafoin semana 4–6.\n• Halo distánsia entre ai-horis atu anin bele liu.\n• Fakar bee kedas hafoin kuda.",
    en: "Planting:\n• Use good seed from healthy plants.\n• Tomato, chili, eggplant: start in a nursery, move after 4–6 weeks.\n• Leave space between plants so air can move.\n• Water right after planting.",
    pt: "Plantar:\n• Use sementes boas de plantas saudáveis.\n• Tomate, malagueta, beringela: comece em viveiro e transplante após 4–6 semanas.\n• Deixe espaço entre as plantas para o ar circular.\n• Regue logo após plantar." } },
  { id: "harvest", words: ["oinsa koiler", "how to harvest", "como colher"], text: {
    tet: "Koiler:\n• Koiler dadeer, bainhira manas seidauk makaas.\n• Uza tesoura ka faka moos.\n• Rai iha fatin mahon no anin liu.\n• Hili no fahe ne'ebé aat atu labele habelar.",
    en: "Harvesting:\n• Harvest in the morning, before the strong heat.\n• Use clean scissors or a knife.\n• Store in a shady, airy place.\n• Sort out damaged produce so it doesn't spread rot.",
    pt: "Colheita:\n• Colha de manhã, antes do calor forte.\n• Use tesoura ou faca limpa.\n• Guarde em local sombrio e arejado.\n• Separe os produtos estragados para não espalhar a podridão." } },
  { id: "pest", words: ["insetu", "ulat", "moras", "pest", "insect", "bug", "disease", "praga", "inseto", "doenca", "lagarta"], text: {
    tet: "Insetu no moras:\n• Haree tahan okos kada semana.\n• Foti ulat ho liman; hasai tahan ne'ebé moras.\n• Troka fatin kuda kada tinan.\n• Ba problema boot, husu ekstensionista; uza produtu kímiku tuir etiketa de'it.",
    en: "Pests and disease:\n• Check under the leaves every week.\n• Pick off caterpillars by hand; remove sick leaves.\n• Rotate where you plant each year.\n• For big problems, ask an extension officer; use chemical products only as the label says.",
    pt: "Pragas e doenças:\n• Veja a parte de baixo das folhas todas as semanas.\n• Retire lagartas à mão; remova folhas doentes.\n• Faça rotação de culturas todos os anos.\n• Em problemas graves, consulte um extensionista; use químicos só conforme o rótulo." } }
];

/* ---------------- crops, categories, numbers, dates ---------------- */
const CROP_ALIASES = {
  hare: ["hare", "arroz", "rice"], batar: ["batar", "milho", "maize", "corn"],
  "ai-farina": ["ai-farina", "ai farina", "mandioca", "cassava"], "fehuk-midar": ["fehuk midar", "fehuk-midar", "batata doce", "batata-doce", "sweet potato"],
  "fore-rai": ["fore-rai", "fore rai", "amendoim", "peanut", "groundnut"], soya: ["soya", "soja", "soybean"],
  "ai-manas": ["ai-manas", "ai manas", "malagueta", "piri", "pimenta", "chili", "chilli"], tomate: ["tomate", "tomato"],
  mostarda: ["mostarda", "mustard"], kangkung: ["kangkung", "kangkong", "water spinach"], repolhu: ["repolhu", "repolho", "cabbage"],
  beringela: ["beringela", "berinjela", "eggplant", "brinjal"], kafe: ["kafe", "cafe", "coffee"], nuu: ["nu'u", "nuu", "coco", "coconut"]
};
const PT_CROP = { hare: "arroz", batar: "milho", "ai-farina": "mandioca", "fehuk-midar": "batata-doce", "fore-rai": "amendoim", soya: "soja", "ai-manas": "malagueta", tomate: "tomate", mostarda: "mostarda", kangkung: "kangkong", repolhu: "repolho", beringela: "beringela", kafe: "café", nuu: "coco", seluk: "outra" };
const CAT_WORDS = { fini: ["fini", "seed", "semente"], adubu: ["adubu", "fertiliz", "adubo", "estrume", "kompostu", "compost", "manure"], ekipamentu: ["ekipamentu", "tool", "ferramenta", "enxada", "katana"], transporte: ["transport", "kareta", "mikrolet", "bus"], servisu: ["servisu", "labor", "labour", "worker", "trabalh"], bee: ["irrig", "rega", "bomba", "pump", "mangeira"], koiler: ["gastu koiler", "harvest cost", "custo de colheita"] };
const PT_CAT = { fini: "sementes", adubu: "adubo", ekipamentu: "ferramentas", transporte: "transporte", servisu: "mão de obra", bee: "rega", koiler: "colheita", seluk: "outro" };

export function findCrop(t) {
  let best = null, len = 0;
  for (const [id, aliases] of Object.entries(CROP_ALIASES))
    for (const a of aliases) if (a.length > len && hasWord(t, a)) { best = id; len = a.length; }
  return best;
}
function findCategory(t) {
  for (const [id, ws] of Object.entries(CAT_WORDS)) if (has(t, ws)) return id;
  return "seluk";
}
export function parseAmount(t) {
  const m = t.match(/\$\s*(\d+(?:[.,]\d{1,2})?)|(\d+(?:[.,]\d{1,2})?)\s*(?:\$|usd|dolar|dollar)|(?:^|\s)(\d+(?:[.,]\d{1,2})?)(?=\s|$)/);
  if (!m) return null;
  const n = Number((m[1] || m[2] || m[3]).replace(",", "."));
  return n > 0 && n < 1e6 ? Math.round(n * 100) / 100 : null;
}
function parseDay(t) {
  const d = new Date(); d.setHours(0, 0, 0, 0);
  if (has(t, ["horiseik", "yesterday", "ontem"])) d.setDate(d.getDate() - 1);
  const m = t.match(/(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?/);
  if (m) { const x = new Date(Number(m[3] || d.getFullYear()), Number(m[2]) - 1, Number(m[1])); if (!isNaN(x) && x <= new Date()) return iso(x); }
  return iso(d);
}
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const money = (n) => usd.format(Number(n) || 0);

/* ---------------- intent vocabulary ---------------- */
const W = {
  greet: ["bondia", "botarde", "bonoite", "ola", "hello", "hi", "hey", "bom dia", "boa tarde"],
  help: ["ajuda", "help", "saida mak ita bele", "what can you", "o que podes", "o que pode", "ajudar"],
  weather: ["tempu", "udan", "weather", "rain", "forecast", "tempo", "chuva", "previsao", "previzaun", "manas", "temperatur"],
  tomorrow: ["aban", "tomorrow", "amanha"], today: ["ohin", "today", "hoje"],
  farm: ["to'os", "toos", "farm", "quinta", "horta", "machamba"],
  count: ["hira", "how many", "quantas", "quantos", "total"],
  crops: ["kuda", "ai-horis", "ai horis", "crop", "plant", "cultura", "plantac"],
  show: ["hatudu", "haree", "show", "list", "mostra", "which", "what", "saida", "quais", "ha'u-nia", "my", "minhas", "meus"],
  when: ["bainhira", "when", "quando"],
  harvest: ["koiler", "harvest", "colheita", "colher"],
  acts: ["atividade", "activit", "ikus", "recent", "recente", "historia", "history"],
  spend: ["gastu", "gasta", "spent", "spend", "expense", "gastei", "gasto", "despesa", "sosa", "bought", "comprei", "selu", "paid", "paguei"],
  month: ["fulan", "month", "mes"],
  revenue: ["rendimentu", "revenue", "income", "earn", "receita", "faan", "sold", "sale", "vendi", "venda"],
  profit: ["lukru", "profit", "lucro", "lakon", "loss", "prejuizo", "ganho"],
  q: ["hira", "how much", "how many", "quanto", "quantos", "saida", "what", "qual", "oinsa", "how", "como"],
  howto: ["oinsa", "how", "como", "saida", "what", "should"],
  planted: ["ha'u kuda", "hau kuda", "kuda tiha", "kuda ona", "planted", "i plant", "plantei", "semeei", "sowed"],
  sold: ["ha'u faan", "hau faan", "faan tiha", "faan ona", "i sold", "sold", "vendi"],
  spentRec: ["ha'u gasta", "hau gasta", "gasta", "spent", "bought", "paid", "gastei", "comprei", "paguei", "sosa", "selu"],
  yes: ["sin", "yes", "ok", "sim", "loos", "konfirma", "confirm", "rai"], no: ["lae", "no", "nao", "kansela", "cancel"]
};

/* ---------------- the assistant ---------------- */
export function createAssistant(ctx) {
  let pending = null; // { kind:"confirm"|"slot", slot, draft }
  const cropLabel = (id, lang) => {
    if (lang === "pt") return PT_CROP[id] || id;
    const c = ctx.ref.crops.find((x) => x.id === id);
    return c ? (lang === "en" ? c.en : c.tet) : id;
  };
  const catLabel = (id, lang) => {
    if (lang === "pt") return PT_CAT[id] || id;
    const c = ctx.ref.expenseCategories.find((x) => x.id === id);
    return c ? (lang === "en" ? c.en : c.tet) : id;
  };
  const place = () => {
    const p = ctx.profile() || {};
    return (ctx.ref.municipalities.find((m) => m.id === p.munisipiu) || { naran: "Díli" }).naran;
  };
  const reply = (lang, text, chips = []) => ({ lang, text, chips });
  const suggestions = (lang) => [
    { label: say(lang, "q_weather"), send: say(lang, "q_weather") },
    { label: say(lang, "q_crops"), send: say(lang, "q_crops") },
    { label: say(lang, "q_profit"), send: say(lang, "q_profit") },
    { label: say(lang, "q_plant"), send: say(lang, "q_plant") },
    { label: say(lang, "q_water"), send: say(lang, "q_water") }
  ];
  // hands the farmer's own words to the "Ask AI" screen
  let lastRaw = "";
  const askAI = (lang) => ({ label: say(lang, "ask_ai"), askAI: lastRaw });
  const go = (lang, key, hash) => ({ label: say(lang, key), href: hash });

  /* --- service handlers --- */
  async function weather(lang, t) {
    const w = await ctx.forecast();
    if (!w || !w.daily) return reply(lang, say(lang, "w_err"), [go(lang, "open_weather", "#weather")]);
    const d = w.daily;
    const adv = weatherAdvice(d);
    let text;
    if (has(t, W.tomorrow) || has(t, W.today)) {
      const i = has(t, W.tomorrow) ? 1 : 0;
      if (!d.time[i]) return reply(lang, say(lang, "w_err"));
      text = say(lang, "w_day", { day: say(lang, i ? "tomorrow" : "today"), date: fmtDate(d.time[i]).slice(0, 5), place: place(),
        rain: Math.round(d.precipitation_sum[i] || 0), min: Math.round(d.temperature_2m_min[i]), max: Math.round(d.temperature_2m_max[i]) });
    } else {
      const total = Math.round(d.precipitation_sum.reduce((a, b) => a + (b || 0), 0));
      text = say(lang, "w_week", { place: place(), rain: total, days: d.precipitation_sum.filter((x) => (x || 0) >= 1).length, max: Math.round(Math.max(...d.temperature_2m_max)) });
    }
    if (adv) text += "\n" + say(lang, adv.key);
    if (!w.fresh) text += "\n" + say(lang, "w_old", { when: new Date(w.at).toLocaleString() });
    return reply(lang, text, [go(lang, "open_weather", "#weather")]);
  }

  async function farmInfo(lang, t) {
    if (has(t, W.acts)) return activities(lang);
    if (has(t, W.when) && has(t, W.harvest)) return harvests(lang);
    if (has(t, W.when) && (has(t, W.crops) || findCrop(t))) return plantedWhen(lang, t);
    if (has(t, W.farm) && !has(t, ["kuda", "crop", "cultura"])) {
      const farms = await ctx.list("farms");
      if (!farms.length) return reply(lang, say(lang, "farms_none"), [go(lang, "open_farm", "#farm")]);
      return reply(lang, say(lang, "farms", { n: farms.length, list: farms.map((f) => `${f.naran} (${f.luan || 0} ha)`).join(", ") }), [go(lang, "open_farm", "#farm")]);
    }
    const pl = (await ctx.list("plantings")).filter((p) => p.status !== "done");
    if (!pl.length) return reply(lang, say(lang, "crops_none"), [go(lang, "open_farm", "#farm")]);
    return reply(lang, say(lang, "crops", { list: pl.map((p) => `${cropLabel(p.crop, lang)} (${fmtDate(p.dataKuda)})`).join(", ") }), [go(lang, "open_farm", "#farm")]);
  }
  async function plantedWhen(lang, t) {
    const crop = findCrop(t);
    if (!crop) return reply(lang, say(lang, "which_crop"));
    const pl = (await ctx.list("plantings")).filter((p) => p.crop === crop).sort((a, b) => String(b.dataKuda).localeCompare(a.dataKuda));
    if (!pl.length) return reply(lang, say(lang, "planted_none", { crop: cropLabel(crop, lang) }));
    return reply(lang, say(lang, "planted", { crop: cropLabel(crop, lang), dates: pl.map((p) => fmtDate(p.dataKuda)).join(", ") }), [go(lang, "open_farm", "#farm")]);
  }
  async function harvests(lang) {
    const pl = (await ctx.list("plantings")).filter((p) => p.status !== "done");
    const list = pl.map((p) => ({ p, d: harvestEstimate(p, ctx.ref.crops.find((c) => c.id === p.crop)) })).filter((x) => x.d).sort((a, b) => a.d - b.d);
    if (!list.length) return reply(lang, say(lang, "harvest_none"));
    return reply(lang, say(lang, "harvest", { list: list.slice(0, 5).map((x) => `${cropLabel(x.p.crop, lang)} ~${fmtDate(x.d)}`).join(", ") }), [go(lang, "open_farm", "#farm")]);
  }
  async function activities(lang) {
    const [pl, mo] = await Promise.all([ctx.list("plantings"), ctx.list("money")]);
    const items = [
      ...pl.map((p) => ({ d: p.dataKuda, s: `${fmtDate(p.dataKuda)} · ${say(lang, "act_plant")} ${cropLabel(p.crop, lang)}` })),
      ...mo.map((m) => ({ d: m.data, s: `${fmtDate(m.data)} · ${m.tipu === "gastu" ? catLabel(m.kategoria, lang) : say(lang, "sale_word") + " " + cropLabel(m.crop, lang)} ${m.tipu === "gastu" ? "−" : "+"}${money(m.montante)}` }))
    ].sort((a, b) => String(b.d).localeCompare(String(a.d)));
    if (!items.length) return reply(lang, say(lang, "acts_none"));
    return reply(lang, say(lang, "acts", { list: items.slice(0, 5).map((x) => "• " + x.s).join("\n") }));
  }

  async function finance(lang, t) {
    const recs = await ctx.list("money");
    const chips = [go(lang, "open_money", "#money")];
    if (!recs.length) return reply(lang, say(lang, "money_none"), chips);
    if (has(t, W.spend) && has(t, W.month)) {
      const ym = isoToday().slice(0, 7);
      const s = recs.filter((m) => m.tipu === "gastu" && String(m.data).startsWith(ym)).reduce((a, m) => a + (Number(m.montante) || 0), 0);
      return reply(lang, say(lang, "spent_month", { amt: money(s) }), chips);
    }
    const eco = economics(recs);
    if (has(t, W.profit)) {
      const v = { amt: money(Math.abs(eco.profit)), earned: money(eco.earned), spent: money(eco.spent) };
      return reply(lang, say(lang, eco.profit >= 0 ? "profit" : "loss", v), chips);
    }
    if (has(t, W.revenue)) return reply(lang, say(lang, "revenue", { amt: money(eco.earned) }), chips);
    return reply(lang, say(lang, "spent_year", { amt: money(eco.spent) }), chips);
  }

  function knowledge(lang, t) {
    const k = KB.find((e) => has(t, e.words));
    return k ? reply(lang, k.text[lang] + "\n\n" + say(lang, "kb_note"), [askAI(lang)]) : null;
  }

  /* --- conversational data entry: draft → missing info → confirmation → save --- */
  async function continueDraft(lang, draft) {
    if (draft.type === "planting") {
      if (!draft.crop) { pending = { kind: "slot", slot: "crop", draft };
        return reply(lang, say(lang, "ask_crop"), ["tomate", "mostarda", "batar", "hare", "ai-manas"].map((c) => ({ label: cropLabel(c, lang), payload: { slot: "crop", value: c } }))); }
      if (!draft.farmId) {
        const farms = await ctx.list("farms");
        if (!farms.length) { pending = null; return reply(lang, say(lang, "need_farm"), [go(lang, "open_farm", "#farm")]); }
        if (farms.length === 1) draft.farmId = farms[0].id, draft.farmName = farms[0].naran;
        else { pending = { kind: "slot", slot: "farm", draft };
          return reply(lang, say(lang, "ask_farm"), farms.slice(0, 6).map((f) => ({ label: f.naran, payload: { slot: "farm", value: f.id, name: f.naran } }))); }
      }
      pending = { kind: "confirm", draft };
      return reply(lang, say(lang, "c_plant", { crop: cropLabel(draft.crop, lang), farm: draft.farmName, date: fmtDate(draft.date) }), confirmChips(lang));
    }
    if (draft.amount == null) { pending = { kind: "slot", slot: "amount", draft }; return reply(lang, say(lang, "ask_amount")); }
    if (draft.type === "sale" && !draft.crop) { pending = { kind: "slot", slot: "crop", draft };
      return reply(lang, say(lang, "ask_crop"), ["tomate", "mostarda", "batar", "ai-manas", "kafe"].map((c) => ({ label: cropLabel(c, lang), payload: { slot: "crop", value: c } }))); }
    pending = { kind: "confirm", draft };
    if (draft.type === "sale") return reply(lang, say(lang, "c_sale", { crop: cropLabel(draft.crop, lang), amt: money(draft.amount), date: fmtDate(draft.date) }), confirmChips(lang));
    return reply(lang, say(lang, "c_expense", { amt: money(draft.amount), cat: catLabel(draft.cat, lang), crop: draft.crop ? ", " + cropLabel(draft.crop, lang) : "", date: fmtDate(draft.date) }), confirmChips(lang));
  }
  const confirmChips = (lang) => [{ label: say(lang, "yes"), payload: { confirm: true } }, { label: say(lang, "no"), payload: { confirm: false } }];

  async function save(lang, d) {
    pending = null;
    // validate before writing
    const okDate = /^\d{4}-\d{2}-\d{2}$/.test(d.date) && parseDate(d.date) <= new Date();
    if (!okDate) return reply(lang, say(lang, "save_err"));
    try {
      if (d.type === "planting") {
        if (!ctx.ref.crops.some((c) => c.id === d.crop) || !d.farmId) throw new Error("invalid");
        await ctx.add("plantings", { crop: d.crop, farmId: d.farmId, dataKuda: d.date, area: 0, status: "growing" });
        ctx.onChange && ctx.onChange();
        return reply(lang, say(lang, "saved"), [go(lang, "open_farm", "#farm")]);
      }
      if (!(d.amount > 0 && d.amount < 1e6)) throw new Error("invalid");
      await ctx.add("money", d.type === "sale"
        ? { tipu: "rendimentu", kategoria: "faan", crop: d.crop, montante: d.amount, data: d.date, nota: "" }
        : { tipu: "gastu", kategoria: d.cat, crop: d.crop || "seluk", montante: d.amount, data: d.date, nota: "" });
      ctx.onChange && ctx.onChange();
      return reply(lang, say(lang, "saved"), [go(lang, "open_money", "#money")]);
    } catch { return reply(lang, say(lang, "save_err")); }
  }

  /* --- main entry: one message in, one reply out --- */
  async function handle(input, prevLang) {
    const lang0 = prevLang || ctx.appLang();
    // structured answers from buttons
    if (input && typeof input === "object") {
      if (!pending) return reply(lang0, say(lang0, "help"), suggestions(lang0));
      if ("confirm" in input) {
        const d = pending.draft;
        if (pending.kind !== "confirm") return continueDraft(lang0, d);
        return input.confirm ? save(lang0, d) : (pending = null, reply(lang0, say(lang0, "cancelled")));
      }
      const d = pending.draft;
      if (input.slot === "crop") d.crop = input.value;
      if (input.slot === "farm") { d.farmId = input.value; d.farmName = input.name; }
      return continueDraft(lang0, d);
    }
    const raw = String(input || "").trim();
    if (!raw) return reply(lang0, say(lang0, "empty"));
    if (raw.length > 300) return reply(lang0, say(lang0, "too_long"));
    lastRaw = raw;
    const t = norm(raw);
    const lang = detectLang(raw, lang0);

    // a step is waiting for an answer
    if (pending) {
      const p = pending;
      if (p.kind === "confirm") {
        if (has(t, W.yes)) return save(lang, p.draft);
        if (has(t, W.no)) { pending = null; return reply(lang, say(lang, "cancelled")); }
      } else if (p.slot === "amount") {
        const a = parseAmount(t);
        if (a) { p.draft.amount = a; return continueDraft(lang, p.draft); }
        if (has(t, W.no)) { pending = null; return reply(lang, say(lang, "cancelled")); }
        if (/^[\d.,$ ]+$/.test(t)) return reply(lang, say(lang, "bad_amount"));
      } else if (p.slot === "crop") {
        const c = findCrop(t);
        if (c) { p.draft.crop = c; return continueDraft(lang, p.draft); }
      } else if (p.slot === "farm") {
        const farms = await ctx.list("farms");
        const f = farms.find((x) => norm(x.naran) && t.includes(norm(x.naran)));
        if (f) { p.draft.farmId = f.id; p.draft.farmName = f.naran; return continueDraft(lang, p.draft); }
      }
      pending = null; // a new topic: drop the unfinished step, nothing was saved
    }

    const isQ = has(t, W.q) || raw.trim().endsWith("?");
    const amount = parseAmount(t);
    // record activities (statements, not questions)
    if (has(t, W.planted) && !has(t, W.when) && !has(t, W.howto)) return continueDraft(lang, { type: "planting", crop: findCrop(t), date: parseDay(t) });
    if (has(t, W.sold) && (amount || !isQ)) return continueDraft(lang, { type: "sale", crop: findCrop(t), amount, date: parseDay(t) });
    if (has(t, W.spentRec) && (amount || !isQ) && !has(t, W.month)) return continueDraft(lang, { type: "expense", cat: findCategory(t), crop: findCrop(t), amount, date: parseDay(t) });

    if (has(t, W.weather) && !has(t, ["fakar bee", "regar", "how should i water"])) return weather(lang, t);
    if (has(t, W.profit) || has(t, W.revenue) || has(t, W.spend)) return finance(lang, t);
    if (has(t, W.when) && has(t, W.harvest)) return harvests(lang);
    if (has(t, W.acts) || has(t, W.farm) || (has(t, W.crops) && (has(t, W.show) || has(t, W.when))) || (has(t, W.when) && findCrop(t))) return farmInfo(lang, t);
    const k = knowledge(lang, t);
    if (k) return k;
    if (has(t, W.help)) return reply(lang, say(lang, "help"), suggestions(lang));
    if (has(t, W.greet) && t.split(" ").length <= 4) return reply(lang, say(lang, "hello"), suggestions(lang));
    if (typeof fallbackModel === "function") {
      try { const r = await fallbackModel(raw, lang); if (r) return reply(lang, r); } catch {}
    }
    return reply(lang, say(lang, "not_understood"), [askAI(lang), ...suggestions(lang)]);
  }

  return {
    handle,
    reset() { pending = null; },
    welcome: (lang) => reply(lang, say(lang, "hello"), suggestions(lang)),
    say
  };
}

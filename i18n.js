// Languages. Add a new language by copying "en" and translating the values.
const T = {
  tet: {
    tagline: "Jestaun to'os ba agrikultor Timor-Leste",
    demo: "Modu demo: dadus rai iha aparellu ne'e de'it.",
    offline: "La iha internet. Dadus sei sinkroniza bainhira internet fila.",
    login_title: "Bemvindu ba AgroSense", login_text: "Tama ho ita-nia konta Google.", login_btn: "Tama ho Google",
    reg_title: "Rejistu agrikultor", name: "Naran kompletu", municipality: "Munisípiu", post: "Postu administrativu",
    suco: "Suku", aldeia: "Aldeia", phone: "Telefone (la obrigatóriu)",
    consent: "Ha'u konkorda atu rai ha'u-nia dadus to'os atu hetan apoiu. Ha'u-nia dadus pesoál la fahe ho ema seluk sein ha'u-nia lisensa.",
    send: "Haruka", save: "Rai", cancel: "Kansela", del: "Hamoos", wait_title: "Obrigadu!",
    wait_text: "Ita-nia rejistu simu ona. Hein administradór aprova.", recheck: "Haree fali",
    blocked: "Ita-nia konta la iha asesu. Kontaktu administradór.", logout: "Sai",
    nav_home: "Inísiu", nav_farm: "Ha'u-nia to'os", nav_money: "Osan", nav_weather: "Tempu", nav_admin: "Admin",
    reminders: "Saida mak tenke halo", no_reminders: "La iha buat urjente agora.",
    money_summary: "Osan (tinan ne'e)", spent: "Gastu", earned: "Rendimentu", profit: "Lukru", loss: "Lakon",
    farms: "To'os", add_farm: "Aumenta to'os", farm_name: "Naran to'os", size: "Luan (ektare)",
    plantings: "Kuda", add_planting: "Aumenta kuda", crop: "Ai-horis", farm: "To'os", planted: "Data kuda",
    harvest_est: "Koiler (estimativa)", harvested: "Koiler ona", mark_harvested: "Marka koiler ona",
    harvest_qty: "Kuantidade koiler (kg)", area: "Área (ektare)", status_growing: "Moris hela", status_done: "Koiler ona",
    no_farms: "Seidauk iha to'os. Aumenta ida.", no_plantings: "Seidauk iha kuda.",
    add_money: "Hatama osan", type: "Tipu", expense: "Gastu", income: "Faan / rendimentu", category: "Kategoria",
    amount: "Montante (USD)", date: "Data", note: "Nota", by_crop: "Tuir ai-horis", records: "Rejistu",
    no_records: "Seidauk iha rejistu.", weather_for: "Previzaun tempu ba", rain: "Udan", temp: "Temperatura",
    weather_err: "La konsege hetan previzaun. Haree internet.", cached: "Dadus ikus husi",
    w_heavy: "Udan boot mai. Haree dalan bee (drenajen) no labele spray.", w_wet: "Udan barak semana ne'e. Kuidadu ho moras fungu.",
    w_dry: "Maran no manas. Fakar bee iha dadeer ka lokraik.", w_ok: "Tempu normal. Kontinua servisu to'os.",
    r_harvest_soon: "Koiler besik: {crop} iha {days} loron", r_harvest_due: "Tempu koiler ona: {crop}",
    r_check: "Haree moras no insetu iha {crop}", r_first: "Aumenta ita-nia to'os no kuda dahuluk.",
    adm_title: "Painel administradór", total_farmers: "Agrikultor", pending: "Hein aprovasaun", active30: "Ativu (loron 30)",
    total_farms: "To'os", total_area: "Área kuda (ha)", by_mun: "Agrikultor tuir munisípiu", by_crop_dist: "Kuda tuir ai-horis",
    filter_mun: "Filtra munisípiu", all: "Hotu", approve: "Aprova", block: "Bloke", export: "Download CSV",
    status: "Status", last_active: "Ativu ikus", draft_note: "Estimativa jerál. Husu ekstensionista ba ita-nia área.",
    lang: "English", confirm_del: "Hamoos rejistu ne'e?",
    st_pending: "Hein", st_approved: "Aprova ona", st_blocked: "Bloke",
    g_morning: "Bondia", g_afternoon: "Botarde", g_evening: "Bonoite", friend: "maluk agrikultor",
    demo_badge: "DEMO", demo_long: "Ida-ne'e versaun demo. Dadus ne'ebé ita hatama rai iha aparellu ne'e de'it, la'ós rejistu loos.",
    reset_demo: "Hamoos dadus demo", confirm_reset: "Hamoos dadus demo hotu iha aparellu ne'e?",
    my_profile: "Ha'u-nia informasaun", farmer_id: "ID agrikultor", location: "Fatin",
    weather_preview: "Tempu semana ne'e", see_weather: "Haree previzaun", no_weather: "Loke Tempu atu hetan previzaun.",
    recent: "Atividade ikus", no_recent: "Seidauk iha atividade. Hahú ho aumenta ita-nia to'os.",
    no_money: "Seidauk iha rejistu osan. Hatama gastu ka faan dahuluk.", loading: "Karrega hela...",
    act_planted: "Kuda {crop}", act_harvest: "Koiler {crop}", act_spent: "Gastu: {cat}", act_sold: "Faan {crop}",
    today: "Ohin", total_rain: "Udan semana ne'e", hottest: "Manas liu", rain_days: "Loron udan",
    days_short: "Dom,Seg,Ter,Kua,Kin,Ses,Sab"
  },
  en: {
    tagline: "Farm management for Timor-Leste farmers",
    demo: "Demo mode: data is saved on this device only.",
    offline: "No internet. Data will sync when the connection returns.",
    login_title: "Welcome to AgroSense", login_text: "Sign in with your Google account.", login_btn: "Sign in with Google",
    reg_title: "Farmer registration", name: "Full name", municipality: "Municipality", post: "Administrative post",
    suco: "Suco", aldeia: "Aldeia", phone: "Phone (optional)",
    consent: "I agree to save my farm data to receive support. My personal data is not shared without my permission.",
    send: "Submit", save: "Save", cancel: "Cancel", del: "Delete", wait_title: "Thank you!",
    wait_text: "Your registration was received. Wait for the administrator to approve it.", recheck: "Check again",
    blocked: "Your account has no access. Contact the administrator.", logout: "Sign out",
    nav_home: "Home", nav_farm: "My farm", nav_money: "Money", nav_weather: "Weather", nav_admin: "Admin",
    reminders: "To do", no_reminders: "Nothing urgent right now.",
    money_summary: "Money (this year)", spent: "Spent", earned: "Earned", profit: "Profit", loss: "Loss",
    farms: "Farms", add_farm: "Add farm", farm_name: "Farm name", size: "Size (hectares)",
    plantings: "Plantings", add_planting: "Add planting", crop: "Crop", farm: "Farm", planted: "Planting date",
    harvest_est: "Harvest (estimate)", harvested: "Harvested", mark_harvested: "Mark harvested",
    harvest_qty: "Harvest amount (kg)", area: "Area (hectares)", status_growing: "Growing", status_done: "Harvested",
    no_farms: "No farms yet. Add one.", no_plantings: "No plantings yet.",
    add_money: "Add record", type: "Type", expense: "Expense", income: "Sale / income", category: "Category",
    amount: "Amount (USD)", date: "Date", note: "Note", by_crop: "By crop", records: "Records",
    no_records: "No records yet.", weather_for: "Weather forecast for", rain: "Rain", temp: "Temperature",
    weather_err: "Could not get the forecast. Check the internet.", cached: "Last data from",
    w_heavy: "Heavy rain coming. Check drainage and do not spray.", w_wet: "A wet week. Watch for fungal disease.",
    w_dry: "Dry and hot. Water in the morning or evening.", w_ok: "Normal weather. Continue farm work.",
    r_harvest_soon: "Harvest soon: {crop} in {days} days", r_harvest_due: "Harvest time: {crop}",
    r_check: "Check {crop} for pests and disease", r_first: "Add your farm and first planting.",
    adm_title: "Admin dashboard", total_farmers: "Farmers", pending: "Pending approval", active30: "Active (30 days)",
    total_farms: "Farms", total_area: "Planted area (ha)", by_mun: "Farmers by municipality", by_crop_dist: "Plantings by crop",
    filter_mun: "Filter municipality", all: "All", approve: "Approve", block: "Block", export: "Download CSV",
    status: "Status", last_active: "Last active", draft_note: "General estimate. Ask an extension officer for your area.",
    lang: "Tetun", confirm_del: "Delete this record?",
    st_pending: "Pending", st_approved: "Approved", st_blocked: "Blocked",
    g_morning: "Good morning", g_afternoon: "Good afternoon", g_evening: "Good evening", friend: "farmer",
    demo_badge: "DEMO", demo_long: "This is a demo version. What you enter is saved on this device only and is not a real record.",
    reset_demo: "Clear demo data", confirm_reset: "Delete all demo data on this device?",
    my_profile: "My details", farmer_id: "Farmer ID", location: "Location",
    weather_preview: "Weather this week", see_weather: "See forecast", no_weather: "Open Weather to get the forecast.",
    recent: "Recent activity", no_recent: "No activity yet. Start by adding your farm.",
    no_money: "No money records yet. Add your first expense or sale.", loading: "Loading...",
    act_planted: "Planted {crop}", act_harvest: "Harvested {crop}", act_spent: "Expense: {cat}", act_sold: "Sold {crop}",
    today: "Today", total_rain: "Rain this week", hottest: "Hottest", rain_days: "Rainy days",
    days_short: "Sun,Mon,Tue,Wed,Thu,Fri,Sat"
  }
};

let lang = (() => { try { return localStorage.getItem("as-lang") || "tet"; } catch { return "tet"; } })();
export const getLang = () => lang;
export function toggleLang() {
  lang = lang === "tet" ? "en" : "tet";
  try { localStorage.setItem("as-lang", lang); } catch {}
}
export function t(key, vars) {
  let s = (T[lang] && T[lang][key]) || T.tet[key] || key;
  if (vars) for (const k in vars) s = s.replace("{" + k + "}", vars[k]);
  return s;
}

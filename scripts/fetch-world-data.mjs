#!/usr/bin/env node
// Builds the static "Git GTA" world dataset under public/data/world/:
//   manifest.json, repos-rNN.json (stars-descending shards), users-CC.json (per country).
//
// Usage:  GITHUB_TOKEN=$(gh auth token) node scripts/fetch-world-data.mjs
// Env:    WORLD_CACHE_DIR   raw page cache (default: <os tmp>/world-cache) - makes the run resumable
//         WORLD_REPO_TARGET (default 100000)   WORLD_USER_TARGET (default 50000)
//         WORLD_DESC_ROWS   how many top repos keep a description (default 5000)
//         WORLD_ORG_REST_BUDGET  max REST lookups for organisation follower counts (default 3000)
//
// Plain Node 20, no npm dependencies. Read-only public search; the token is never logged or written.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const TOKEN = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT_DIR = path.join(ROOT, "public", "data", "world");
const CACHE = process.env.WORLD_CACHE_DIR || path.join(os.tmpdir(), "world-cache");
const REPO_TARGET = Number(process.env.WORLD_REPO_TARGET || 100000);
const USER_TARGET = Number(process.env.WORLD_USER_TARGET || 50000);
const DESC_ROWS = Number(process.env.WORLD_DESC_ROWS || 5000);
const ORG_REST_BUDGET = Number(process.env.WORLD_ORG_REST_BUDGET || 3000);
const SHARD_MAX_ROWS = 6000;
const SHARD_MAX_BYTES = 340_000;
const UA = "world-data-script";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const stats = { searchRequests: 0, graphqlRequests: 0, restRequests: 0, cacheHits: 0, retries: 0, overflowSlices: [], incomplete: 0 };

// ───────────────────────────── HTTP with throttling / back-off ─────────────────────────────

function makeLimiter(minIntervalMs) {
  let next = 0;
  const lim = async () => {
    const now = Date.now();
    const at = Math.max(now, next);
    next = at + minIntervalMs;
    if (at > now) await sleep(at - now);
  };
  lim.pauseUntil = (t) => {
    if (t > next) next = t;
  };
  return lim;
}
const searchLimiter = makeLimiter(2150); // search API: 30 requests / minute
const graphqlLimiter = makeLimiter(700);
const restLimiter = makeLimiter(120);

async function gh(url, { limiter, method = "GET", body } = {}) {
  for (let attempt = 0; attempt < 10; attempt++) {
    await limiter();
    let res;
    try {
      res = await fetch(url, {
        method,
        headers: {
          Authorization: `Bearer ${TOKEN}`,
          Accept: "application/vnd.github+json",
          "X-GitHub-Api-Version": "2022-11-28",
          "User-Agent": UA,
          ...(body ? { "Content-Type": "application/json" } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(60_000),
      });
    } catch (e) {
      stats.retries++;
      const wait = Math.min(5000 * 2 ** attempt, 120_000);
      log(`network error (${e.name}); retry in ${wait / 1000}s`);
      await sleep(wait);
      continue;
    }
    const remaining = res.headers.get("x-ratelimit-remaining");
    const reset = Number(res.headers.get("x-ratelimit-reset") || 0) * 1000;
    const retryAfter = Number(res.headers.get("retry-after") || 0);
    if (res.ok) {
      if (remaining === "0" && reset) limiter.pauseUntil(reset + 1000);
      let json;
      try {
        json = await res.json();
      } catch {
        stats.retries++;
        await sleep(3000);
        continue;
      }
      return json;
    }
    await res.text().catch(() => "");
    if (res.status === 404) return null;
    if (res.status === 401 || res.status === 422) throw new Error(`GitHub ${res.status} for ${url.replace(/\?.*/, "")}`);
    stats.retries++;
    let wait;
    if (res.status === 403 || res.status === 429) {
      if (retryAfter) wait = retryAfter * 1000 + 1000;
      else if (remaining === "0" && reset) wait = Math.max(1000, reset - Date.now() + 1500);
      else wait = Math.min(60_000 * 2 ** attempt, 600_000); // secondary limit without hints
    } else {
      wait = Math.min(5000 * 2 ** attempt, 120_000);
    }
    log(`HTTP ${res.status}; waiting ${Math.round(wait / 1000)}s (attempt ${attempt + 1})`);
    limiter.pauseUntil(Date.now() + wait);
  }
  throw new Error(`gave up on ${url.replace(/\?.*/, "")}`);
}

// ───────────────────────────── cached search pages + adaptive range sweep ─────────────────────────────

function cacheFile(kind, key) {
  const dir = path.join(CACHE, kind);
  fs.mkdirSync(dir, { recursive: true });
  return path.join(dir, key.replace(/[^a-zA-Z0-9_.-]+/g, "_") + ".json");
}

async function searchPage(kind, endpoint, q, sort, page, trim) {
  const file = cacheFile(kind, `${q}_p${page}`);
  if (fs.existsSync(file)) {
    try {
      const j = JSON.parse(fs.readFileSync(file, "utf8"));
      stats.cacheHits++;
      return j;
    } catch {
      /* corrupt cache entry: refetch */
    }
  }
  const url = `https://api.github.com/search/${endpoint}?q=${encodeURIComponent(q)}&sort=${sort}&order=desc&per_page=100&page=${page}`;
  let json;
  for (let i = 0; i < 4; i++) {
    json = await gh(url, { limiter: searchLimiter });
    stats.searchRequests++;
    if (json && !json.incomplete_results) break;
    await sleep(1500);
  }
  if (!json) throw new Error(`no result for ${q}`);
  if (json.incomplete_results) stats.incomplete++;
  const out = { total: json.total_count, items: (json.items || []).map(trim) };
  const tmp = file + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(out));
  fs.renameSync(tmp, file);
  return out;
}

/**
 * Walks a numeric qualifier (stars / followers) from the top down in slices that each hold
 * fewer than 1,000 results (the search API ceiling), fetching up to 10 pages of 100 per slice.
 */
async function sweep({ kind, endpoint, qual, extra, sort, trim, firstLo, floor, done, onItem }) {
  let hi = Infinity;
  let lo = firstLo;
  let w = 0;
  const slices = [];
  while (true) {
    const range = hi === Infinity ? `${qual}:>=${lo}` : lo === hi ? `${qual}:${lo}` : `${qual}:${lo}..${hi}`;
    const q = extra ? `${range} ${extra}` : range;
    const p1 = await searchPage(kind, endpoint, q, sort, 1, trim);
    if (p1.total > 1000 && hi === Infinity) {
      lo = Math.ceil(lo * 1.6);
      continue;
    }
    if (p1.total > 1000 && lo < hi) {
      w = Math.min(w - 1, Math.max(Math.floor(w / 3), Math.floor(((w + 1) * 700) / p1.total) - 1));
      if (w < 0) w = 0;
      lo = hi - w;
      continue;
    }
    let got = 0;
    for (const it of p1.items) (onItem(it, lo, hi), got++);
    const pages = Math.ceil(Math.min(p1.total, 1000) / 100);
    for (let p = 2; p <= pages; p++) {
      const pg = await searchPage(kind, endpoint, q, sort, p, trim);
      for (const it of pg.items) (onItem(it, lo, hi), got++);
      if (pg.items.length < 100) break;
    }
    if (p1.total > 1000) stats.overflowSlices.push({ kind, q, total: p1.total });
    slices.push({ lo, hi: hi === Infinity ? null : hi, total: p1.total, got });
    if (slices.length % 10 === 0) log(`[${kind}] ${range}: ${p1.total} results; ${done.count()} collected`);
    if (done.reached() || lo <= floor) break;
    // next slice: aim for ~750 results using the density just observed
    const span = hi === Infinity ? Math.max(1, Math.round(lo * 0.5)) : w + 1;
    const nextSpan = p1.total < 1 ? span * 3 : Math.min(span * 3, Math.max(1, Math.round((span * 750) / p1.total)));
    hi = lo - 1;
    w = nextSpan - 1;
    lo = Math.max(floor, hi - w);
    w = hi - lo;
  }
  return { slices, lowest: lo };
}

// ───────────────────────────── text helpers ─────────────────────────────

const CONTROL = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff\ufff9-\ufffb]/g;
function clean(s, max) {
  if (!s) return "";
  let t = String(s).replace(CONTROL, " ").replace(/\s+/g, " ").trim();
  // drop lone surrogates
  t = t.replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, "");
  const cp = Array.from(t);
  if (cp.length > max) t = cp.slice(0, max - 1).join("").trimEnd() + "…";
  return t;
}

// ───────────────────────────── location → ISO-3166 alpha-2 ─────────────────────────────

// code|name|lat|lon|aliases;… (approximate centroids)
const COUNTRY_TABLE = `
US|United States|39.8|-98.6|usa;us;u s a;u s;united states of america;the united states;america;estados unidos;etats unis;stati uniti;vereinigte staaten;美国;美國;アメリカ;미국;сша
CA|Canada|56.1|-106.3|kanada;加拿大;カナダ
MX|Mexico|23.6|-102.5|mejico;墨西哥
BR|Brazil|-14.2|-51.9|brasil;brazilia;巴西
AR|Argentina|-38.4|-63.6|
CL|Chile|-35.7|-71.5|
CO|Colombia|4.6|-74.3|
PE|Peru|-9.2|-75.0|
VE|Venezuela|6.4|-66.6|
EC|Ecuador|-1.8|-78.2|
BO|Bolivia|-16.3|-63.6|
PY|Paraguay|-23.4|-58.4|
UY|Uruguay|-32.5|-55.8|
CR|Costa Rica|9.7|-83.8|
PA|Panama|8.5|-80.8|
GT|Guatemala|15.8|-90.2|
HN|Honduras|15.2|-86.2|
SV|El Salvador|13.8|-88.9|
NI|Nicaragua|12.9|-85.2|
CU|Cuba|21.5|-77.8|
DO|Dominican Republic|18.7|-70.2|republica dominicana
PR|Puerto Rico|18.2|-66.6|
JM|Jamaica|18.1|-77.3|
TT|Trinidad and Tobago|10.7|-61.2|trinidad;trinidad tobago
HT|Haiti|19.0|-72.3|
BS|Bahamas|25.0|-77.4|the bahamas
BB|Barbados|13.2|-59.5|
BZ|Belize|17.2|-88.5|
GY|Guyana|4.9|-58.9|
SR|Suriname|3.9|-56.0|
BM|Bermuda|32.3|-64.8|
KY|Cayman Islands|19.3|-81.3|
CW|Curacao|12.2|-69.0|
GB|United Kingdom|54.0|-2.5|uk;u k;great britain;britain;england;scotland;wales;northern ireland;the united kingdom;united kingdom of great britain;royaume uni;reino unido;vereinigtes konigreich;英国;英國;イギリス;영국
IE|Ireland|53.4|-8.2|eire;republic of ireland;irlanda
FR|France|46.2|2.2|frankreich;francia;法国;フランス
DE|Germany|51.2|10.5|deutschland;alemania;allemagne;germania;德国;德國;ドイツ;독일
NL|Netherlands|52.1|5.3|the netherlands;holland;nederland;pays bas;荷兰
BE|Belgium|50.5|4.5|belgie;belgique;belgien
LU|Luxembourg|49.8|6.1|luxemburg
CH|Switzerland|46.8|8.2|schweiz;suisse;svizzera;瑞士
AT|Austria|47.5|14.6|osterreich;oesterreich
ES|Spain|40.5|-3.7|espana;espanya;spanien;西班牙
PT|Portugal|39.4|-8.2|
IT|Italy|41.9|12.6|italia;italien;意大利
GR|Greece|39.1|21.8|hellas;ellada
SE|Sweden|60.1|18.6|sverige;schweden;瑞典
NO|Norway|60.5|8.5|norge;noreg
DK|Denmark|56.3|9.5|danmark
FI|Finland|61.9|25.7|suomi
IS|Iceland|65.0|-19.0|
PL|Poland|51.9|19.1|polska;polen
CZ|Czechia|49.8|15.5|czech republic;czech;cesko;ceska republika
SK|Slovakia|48.7|19.7|slovensko;slovak republic
HU|Hungary|47.2|19.5|magyarorszag
RO|Romania|45.9|25.0|
BG|Bulgaria|42.7|25.5|
RS|Serbia|44.0|21.0|srbija
HR|Croatia|45.1|15.2|hrvatska
SI|Slovenia|46.2|15.0|slovenija
BA|Bosnia and Herzegovina|43.9|17.7|bosnia;bosnia herzegovina;bosna i hercegovina
ME|Montenegro|42.7|19.4|
MK|North Macedonia|41.6|21.7|macedonia
AL|Albania|41.2|20.2|
XK|Kosovo|42.6|20.9|
UA|Ukraine|48.4|31.2|ukraina;украина;україна
BY|Belarus|53.7|28.0|беларусь
MD|Moldova|47.4|28.4|
LT|Lithuania|55.2|23.9|lietuva
LV|Latvia|56.9|24.6|latvija
EE|Estonia|58.6|25.0|eesti
RU|Russia|58.0|60.0|russian federation;rossiya;россия;российская федерация;俄罗斯
TR|Turkey|39.0|35.2|turkiye;turkei;turquie
CY|Cyprus|35.1|33.4|
MT|Malta|35.9|14.4|
MC|Monaco|43.7|7.4|
LI|Liechtenstein|47.2|9.6|
AD|Andorra|42.5|1.6|
IM|Isle of Man|54.2|-4.5|
GL|Greenland|71.7|-42.6|
FO|Faroe Islands|62.0|-6.9|
GE|Georgia|42.3|43.4|sakartvelo;republic of georgia
AM|Armenia|40.1|45.0|hayastan
AZ|Azerbaijan|40.1|47.6|
KZ|Kazakhstan|48.0|66.9|казахстан
UZ|Uzbekistan|41.4|64.6|
KG|Kyrgyzstan|41.2|74.8|
TJ|Tajikistan|38.9|71.3|
TM|Turkmenistan|39.0|59.6|
MN|Mongolia|46.9|103.8|
CN|China|35.9|104.2|prc;p r china;pr china;mainland china;peoples republic of china;people s republic of china;zhongguo;中国;中國;中华人民共和国
HK|Hong Kong|22.3|114.2|hongkong;hong kong sar;hk;香港
MO|Macau|22.2|113.5|macao;澳门;澳門
TW|Taiwan|23.7|121.0|台灣;台湾;臺灣;taiwan roc
JP|Japan|36.2|138.3|nippon;nihon;日本
KR|South Korea|35.9|127.8|korea;republic of korea;korea south;korea republic of;대한민국;한국;韩国;韓国
KP|North Korea|40.3|127.5|dprk
IN|India|20.6|79.0|bharat;hindustan;indien;inde;印度;भारत
PK|Pakistan|30.4|69.3|
BD|Bangladesh|23.7|90.4|
LK|Sri Lanka|7.9|80.8|srilanka
NP|Nepal|28.4|84.1|
BT|Bhutan|27.5|90.4|
MV|Maldives|3.2|73.2|
AF|Afghanistan|33.9|67.7|
SG|Singapore|1.35|103.8|singapura;新加坡
MY|Malaysia|4.2|102.0|
ID|Indonesia|-0.8|113.9|
TH|Thailand|15.9|101.0|ประเทศไทย
VN|Vietnam|14.1|108.3|viet nam;việt nam
PH|Philippines|12.9|121.8|the philippines;pilipinas
MM|Myanmar|21.9|96.0|burma
KH|Cambodia|12.6|105.0|
LA|Laos|19.9|102.5|lao pdr
BN|Brunei|4.5|114.7|
AU|Australia|-25.3|133.8|straya;澳大利亚;オーストラリア
NZ|New Zealand|-40.9|174.9|aotearoa;nz
FJ|Fiji|-17.7|178.1|
PG|Papua New Guinea|-6.3|143.9|
IL|Israel|31.0|34.9|ישראל
PS|Palestine|31.9|35.2|palestinian territories;state of palestine;gaza;west bank
LB|Lebanon|33.9|35.9|
JO|Jordan|30.6|36.2|
SY|Syria|34.8|39.0|
IQ|Iraq|33.2|43.7|
IR|Iran|32.4|53.7|islamic republic of iran;ایران
SA|Saudi Arabia|23.9|45.1|ksa;kingdom of saudi arabia;saudi
AE|United Arab Emirates|23.4|53.8|uae;u a e;emirates
QA|Qatar|25.4|51.2|
KW|Kuwait|29.3|47.5|
BH|Bahrain|26.0|50.6|
OM|Oman|21.5|55.9|
YE|Yemen|15.6|48.5|
EG|Egypt|26.8|30.8|مصر
MA|Morocco|31.8|-7.1|maroc;marruecos
DZ|Algeria|28.0|1.7|algerie
TN|Tunisia|33.9|9.5|tunisie
LY|Libya|26.3|17.2|
SD|Sudan|12.9|30.2|
SS|South Sudan|6.9|31.3|
ET|Ethiopia|9.1|40.5|
ER|Eritrea|15.2|39.8|
DJ|Djibouti|11.8|42.6|
SO|Somalia|5.2|46.2|
KE|Kenya|-0.02|37.9|
UG|Uganda|1.4|32.3|
TZ|Tanzania|-6.4|34.9|
RW|Rwanda|-1.9|29.9|
BI|Burundi|-3.4|29.9|
NG|Nigeria|9.1|8.7|
GH|Ghana|7.9|-1.0|
SN|Senegal|14.5|-14.5|
CI|Cote d'Ivoire|7.5|-5.5|ivory coast;cote d ivoire;cote divoire
CM|Cameroon|7.4|12.4|cameroun
CD|DR Congo|-4.0|21.8|dr congo;drc;democratic republic of the congo;democratic republic of congo;congo kinshasa
CG|Congo|-0.2|15.8|republic of the congo;congo brazzaville
AO|Angola|-11.2|17.9|
ZA|South Africa|-30.6|22.9|rsa;republic of south africa;suid afrika
ZW|Zimbabwe|-19.0|29.2|
ZM|Zambia|-13.1|27.8|
MZ|Mozambique|-18.7|35.5|mocambique
BW|Botswana|-22.3|24.7|
NA|Namibia|-23.0|18.5|
MU|Mauritius|-20.3|57.6|
MG|Madagascar|-18.8|46.9|
ML|Mali|17.6|-4.0|
BF|Burkina Faso|12.2|-1.6|
BJ|Benin|9.3|2.3|
TG|Togo|8.6|0.8|
MW|Malawi|-13.3|34.3|
SL|Sierra Leone|8.5|-11.8|
LR|Liberia|6.4|-9.4|
GM|Gambia|13.4|-15.3|the gambia
GN|Guinea|9.9|-9.7|
NE|Niger|17.6|8.1|
TD|Chad|15.5|18.7|tchad
GA|Gabon|-0.8|11.6|
LS|Lesotho|-29.6|28.2|
SZ|Eswatini|-26.5|31.5|swaziland
CV|Cabo Verde|16.0|-24.0|cape verde
SC|Seychelles|-4.7|55.5|
MR|Mauritania|21.0|-10.9|
RE|Reunion|-21.1|55.5|la reunion
AQ|Antarctica|-75.0|0.0|
ZZ|Unknown|0|0|
`;

// Cities, states and regions per country. Short tokens (≤2 letters) only match a whole comma-separated segment.
const PLACE_TABLE = {
  US: `united state;newyork;san fransisco;sf bay;sfba;sfo;pnw;new york;new york city;nyc;ny;brooklyn;manhattan;queens;bronx;san francisco;sf;san francisco bay area;sf bay area;bay area;silicon valley;los angeles;la;seattle;boston;chicago;austin;portland;denver;boulder;san diego;san jose;palo alto;mountain view;sunnyvale;cupertino;menlo park;redwood city;santa clara;oakland;berkeley;stanford;santa monica;irvine;pasadena;sacramento;santa barbara;santa cruz;san mateo;fremont;redmond;bellevue;kirkland;atlanta;miami;orlando;tampa;dallas;houston;san antonio;philadelphia;philly;pittsburgh;washington dc;dc;washington d c;detroit;ann arbor;minneapolis;st louis;saint louis;kansas city;salt lake city;phoenix;las vegas;nashville;raleigh;durham nc;charlotte;chapel hill;baltimore;cleveland;columbus;cincinnati;indianapolis;madison;milwaukee;new orleans;honolulu;somerville;princeton;ithaca;new haven;providence;buffalo;albuquerque;tucson;omaha;boise;reno;anchorage;arlington;jersey city;hoboken;long beach;san luis obispo;urbana;champaign;west lafayette;college station;state college;blacksburg;provo;tempe;scottsdale;plano;fort worth;oklahoma city;memphis;louisville;charleston;savannah;jacksonville;tallahassee;gainesville;saint paul;st paul;des moines;spokane;tacoma;eugene;pdx;atx;socal;norcal;southern california;northern california;new england;pacific northwest;east coast;west coast;midwest;twin cities;research triangle;long island;los altos;san carlos;emeryville;walnut creek;santa rosa;davis;san ramon;pleasanton;milpitas;campbell;los gatos;foster city;burlingame;south san francisco;venice beach;culver city;hollywood;burbank;glendale;fort collins;colorado springs;santa fe;fort lauderdale;boca raton;st petersburg fl;chattanooga;knoxville;huntsville;greenville;richmond va;virginia beach;reston;mclean;bethesda;silver spring;college park;newark;stamford;hartford;amherst;worcester;burlington;portland maine;portland oregon;grand rapids;lansing;evanston;naperville;iowa city;lincoln ne;boulder co;salt lake;lehi;park city;bozeman;missoula;
alabama;alaska;arizona;arkansas;california;colorado;connecticut;delaware;florida;hawaii;idaho;illinois;indiana;iowa;kansas;kentucky;louisiana;maine;maryland;massachusetts;michigan;minnesota;mississippi;missouri;montana;nebraska;nevada;new hampshire;new jersey;new mexico;new york state;north carolina;north dakota;ohio;oklahoma;oregon;pennsylvania;rhode island;south carolina;south dakota;tennessee;texas;utah;vermont;virginia;washington;washington state;west virginia;wisconsin;wyoming;district of columbia;纽约;旧金山;硅谷;西雅图;洛杉矶;波士顿`,
  CA: `toronto;vancouver;montreal;ottawa;calgary;edmonton;waterloo;kitchener;winnipeg;quebec;quebec city;halifax;victoria bc;mississauga;hamilton ontario;london ontario;saskatoon;regina;kelowna;burnaby;markham;guelph;kingston ontario;st john s;ontario;british columbia;alberta;manitoba;saskatchewan;nova scotia;new brunswick;newfoundland;gta;yvr;yyz;surrey bc;richmond bc;sherbrooke;gatineau;laval;brampton;oakville;多伦多;温哥华`,
  MX: `mexico city;cdmx;ciudad de mexico;guadalajara;monterrey;puebla;tijuana;merida;queretaro;cancun;leon guanajuato;jalisco;nuevo leon;oaxaca;df`,
  BR: `maringa;olinda;sorocaba;anapolis;cariacica;goias;sao paulo;rio de janeiro;rio;belo horizonte;brasilia;curitiba;porto alegre;recife;fortaleza;salvador;florianopolis;campinas;manaus;goiania;belem;natal;joao pessoa;maceio;vitoria;sao jose dos campos;joinville;londrina;uberlandia;ribeirao preto;sao carlos;blumenau;niteroi;minas gerais;rio grande do sul;parana;santa catarina;bahia;pernambuco;ceara;sp;rj;mg;rs;sc;pr brasil;floripa;sampa`,
  AR: `buenos aires;cordoba argentina;rosario;mendoza;la plata;caba;mar del plata;tucuman;bariloche`,
  CL: `santiago;santiago de chile;valparaiso;concepcion;vina del mar`,
  CO: `bogota;medellin;cali colombia;barranquilla;cartagena;bucaramanga;pereira`,
  PE: `lima;arequipa;cusco;trujillo`,
  VE: `caracas;maracaibo`,
  EC: `quito;guayaquil;cuenca`,
  BO: `la paz;santa cruz de la sierra;cochabamba`,
  PY: `asuncion`,
  UY: `montevideo`,
  CR: `san jose costa rica;heredia`,
  PA: `panama city;ciudad de panama`,
  GT: `guatemala city;ciudad de guatemala`,
  SV: `san salvador`,
  HN: `tegucigalpa;san pedro sula`,
  NI: `managua`,
  CU: `havana;la habana`,
  DO: `santo domingo`,
  PR: `san juan`,
  JM: `kingston jamaica`,
  GB: `london;manchester;edinburgh;glasgow;bristol;cambridge;oxford;leeds;birmingham;liverpool;sheffield;newcastle;newcastle upon tyne;nottingham;brighton;cardiff;belfast;southampton;reading;bath;york;leicester;coventry;aberdeen;dundee;exeter;norwich;durham;st andrews;guildford;milton keynes;cambridge uk;london uk;greater london;cornwall;kent;surrey;sussex;essex;yorkshire;lancashire;devon;portsmouth;plymouth;swansea;lancaster;hull;stoke on trent;cheltenham;ipswich;canterbury;伦敦`,
  IE: `dublin;cork;galway;limerick;waterford`,
  FR: `normandy;normandie;montreuil;paris;lyon;marseille;toulouse;bordeaux;nantes;lille;strasbourg;grenoble;montpellier;rennes;nice;sophia antipolis;rouen;nancy;angers;brest;clermont ferrand;tours;dijon;ile de france;bretagne;brittany;saclay;versailles;annecy;caen;reims;le mans;metz;orleans;toulon;saint etienne;巴黎`,
  DE: `berlin;munich;munchen;muenchen;hamburg;frankfurt;frankfurt am main;cologne;koln;koeln;stuttgart;dusseldorf;duesseldorf;leipzig;dresden;karlsruhe;nuremberg;nurnberg;nuernberg;hannover;hanover;bremen;bonn;aachen;darmstadt;heidelberg;mannheim;freiburg;munster;muenster;dortmund;essen;bochum;potsdam;kiel;jena;erlangen;tubingen;tuebingen;augsburg;regensburg;ulm;kaiserslautern;saarbrucken;saarbruecken;bielefeld;paderborn;gottingen;goettingen;braunschweig;magdeburg;rostock;wiesbaden;mainz;wuppertal;duisburg;konstanz;wurzburg;passau;bavaria;bayern;nrw;north rhine westphalia;nordrhein westfalen;baden wurttemberg;baden wuerttemberg;hessen;hesse;sachsen;saxony;niedersachsen;lower saxony;schleswig holstein;thuringen;brandenburg;rheinland pfalz;ruhrgebiet;柏林;慕尼黑`,
  NL: `amsterdam;rotterdam;utrecht;the hague;den haag;eindhoven;delft;groningen;leiden;nijmegen;enschede;haarlem;arnhem;tilburg;breda;maastricht;amersfoort;zwolle;almere;wageningen;den bosch;s hertogenbosch;apeldoorn;hilversum;noord holland;zuid holland`,
  BE: `brussels;bruxelles;brussel;antwerp;antwerpen;ghent;gent;leuven;liege;bruges;brugge;namur;louvain la neuve;hasselt;kortrijk;mechelen;flanders`,
  LU: `luxembourg city;esch sur alzette`,
  CH: `zurich;zuerich;geneva;geneve;genf;basel;bern;berne;lausanne;lugano;lucerne;luzern;winterthur;st gallen;zug;neuchatel;fribourg;epfl;eth zurich;苏黎世`,
  AT: `vienna;wien;graz;linz;salzburg;innsbruck;klagenfurt;tirol;tyrol;styria`,
  ES: `madrid;barcelona;valencia;sevilla;seville;bilbao;malaga;zaragoza;granada;alicante;murcia;palma de mallorca;palma;las palmas;vigo;a coruna;gijon;oviedo;valladolid;pamplona;san sebastian;donostia;santander;salamanca;cordoba;girona;tenerife;catalonia;catalunya;cataluna;andalucia;andalusia;basque country;euskadi;galicia;asturias;canary islands;mallorca;vitoria gasteiz;castellon;tarragona`,
  PT: `lisbon;lisboa;porto;oporto;braga;coimbra;aveiro;faro;funchal;madeira;guimaraes;leiria;setubal`,
  IT: `rome;roma;milan;milano;turin;torino;naples;napoli;bologna;florence;firenze;venice;venezia;genoa;genova;padova;padua;pisa;verona;trieste;bari;palermo;catania;trento;bergamo;brescia;modena;parma;perugia;cagliari;udine;ancona;pavia;lecce;salerno;sicily;sicilia;sardinia;sardegna;tuscany;toscana;lombardia;lombardy;piemonte;veneto;emilia romagna;lazio;treviso;vicenza;como;bolzano`,
  GR: `athens;thessaloniki;patras;heraklion;crete;ioannina;volos;larissa`,
  SE: `stockholm;gothenburg;goteborg;malmo;uppsala;linkoping;lund;umea;vasteras;orebro;lulea;helsingborg;norrkoping;jonkoping;karlstad;gavle;sundsvall;skane`,
  NO: `oslo;bergen;trondheim;stavanger;tromso;kristiansand;drammen;fredrikstad;alesund`,
  DK: `copenhagen;kobenhavn;kopenhagen;aarhus;arhus;odense;aalborg;lyngby;roskilde;esbjerg`,
  FI: `helsinki;espoo;tampere;turku;oulu;jyvaskyla;vantaa;lappeenranta;kuopio;lahti`,
  IS: `reykjavik;akureyri`,
  PL: `warsaw;warszawa;krakow;cracow;wroclaw;gdansk;poznan;lodz;katowice;szczecin;lublin;gdynia;bialystok;rzeszow;bydgoszcz;torun;gliwice;trojmiasto;tricity;opole;kielce;olsztyn;zielona gora`,
  CZ: `prague;praha;brno;ostrava;plzen;pilsen;olomouc;liberec;ceske budejovice;hradec kralove;pardubice;zlin`,
  SK: `bratislava;kosice;zilina;nitra;banska bystrica;trnava;presov`,
  HU: `budapest;debrecen;szeged;pecs;gyor;miskolc`,
  RO: `bucharest;bucuresti;cluj;cluj napoca;timisoara;iasi;brasov;constanta;sibiu;craiova;oradea;galati`,
  BG: `sofia;plovdiv;varna;burgas`,
  RS: `belgrade;beograd;novi sad;nis`,
  HR: `zagreb;split;rijeka;osijek;zadar`,
  SI: `ljubljana;maribor`,
  BA: `sarajevo;banja luka;mostar;tuzla`,
  ME: `podgorica`,
  MK: `skopje`,
  AL: `tirana;tirane`,
  XK: `pristina;prishtina`,
  UA: `kyiv;kiev;kharkiv;kharkov;lviv;odesa;odessa;dnipro;zaporizhzhia;vinnytsia;ternopil;ivano frankivsk;chernihiv;київ;львів;харків;одеса;киев`,
  BY: `minsk;gomel;grodno;brest belarus;vitebsk;минск;мінск`,
  MD: `chisinau;kishinev`,
  LT: `vilnius;kaunas;klaipeda`,
  LV: `riga`,
  EE: `tallinn;tartu`,
  RU: `moscow;moskva;saint petersburg;st petersburg;sankt peterburg;spb;novosibirsk;yekaterinburg;ekaterinburg;kazan;nizhny novgorod;samara;rostov on don;krasnodar;ufa;perm;voronezh;chelyabinsk;omsk;tomsk;krasnoyarsk;vladivostok;irkutsk;innopolis;kaliningrad;saratov;tyumen;izhevsk;yaroslavl;tula;ulyanovsk;dolgoprudny;zelenograd;siberia;tatarstan;москва;санкт петербург;питер;спб;новосибирск;екатеринбург;казань;нижний новгород;краснодар;томск;самара;莫斯科`,
  TR: `elazig;istanbul;ankara;izmir;bursa;antalya;eskisehir;kocaeli;konya;adana;gaziantep;kayseri;trabzon;sakarya;mersin;denizli`,
  CY: `nicosia;limassol;larnaca;paphos`,
  MT: `valletta;sliema`,
  GE: `tbilisi;batumi;kutaisi`,
  AM: `yerevan`,
  AZ: `baku`,
  KZ: `almaty;astana;nur sultan;karaganda;shymkent;алматы;астана`,
  UZ: `tashkent;samarkand`,
  KG: `bishkek`,
  TJ: `dushanbe`,
  TM: `ashgabat`,
  MN: `ulaanbaatar;ulan bator`,
  CN: `bei jing;shang hai;guang zhou;shen zhen;hang zhou;hohhot;huhhot;tsinghua university;tsinghua;peking university;zhejiang university;beijing;shanghai;shenzhen;hangzhou;guangzhou;chengdu;nanjing;wuhan;xi an;xian;suzhou;chongqing;tianjin;xiamen;changsha;hefei;zhengzhou;qingdao;dalian;fuzhou;jinan;shenyang;harbin;kunming;ningbo;wuxi;dongguan;foshan;zhuhai;nanchang;guiyang;lanzhou;taiyuan;shijiazhuang;changchun;nanning;haikou;urumqi;lhasa;wenzhou;zhejiang;guangdong;jiangsu;sichuan;hubei;hunan;shandong;fujian;shaanxi;anhui;henan;hebei;liaoning;jilin;heilongjiang;yunnan;guangxi;guizhou;jiangxi;shanxi;hainan;peking;canton;zhongguancun;haidian;pudong;北京;上海;深圳;杭州;广州;廣州;成都;南京;武汉;武漢;西安;苏州;蘇州;重庆;重慶;天津;厦门;廈門;长沙;長沙;合肥;郑州;鄭州;青岛;青島;大连;大連;福州;济南;濟南;沈阳;瀋陽;哈尔滨;昆明;宁波;寧波;无锡;東莞;东莞;佛山;珠海;南昌;贵阳;兰州;太原;石家庄;长春;南宁;海口;乌鲁木齐;浙江;广东;廣東;江苏;江蘇;四川;湖北;湖南;山东;山東;福建;陕西;安徽;河南;河北;辽宁;吉林;黑龙江;云南;广西;贵州;江西;山西;海南;海淀;朝阳区;浦东;魔都;帝都`,
  HK: `kowloon;new territories;hong kong island;九龍;九龙`,
  MO: `taipa`,
  TW: `taipei;new taipei;hsinchu;taichung;tainan;kaohsiung;taoyuan;keelung;chiayi;hualien;台北;臺北;新北;新竹;台中;臺中;台南;臺南;高雄;桃園`,
  JP: `tokyo;osaka;kyoto;yokohama;fukuoka;nagoya;sapporo;kobe;sendai;hiroshima;kawasaki;saitama;chiba;tsukuba;nara;kanagawa;hokkaido;aichi;okinawa;shibuya;shinjuku;kanazawa;niigata;shizuoka;kumamoto;okayama;nagano;kagoshima;hamamatsu;gifu;ibaraki;tochigi;gunma;hyogo;mie;shiga;ehime;kagawa;tokushima;oita;nagasaki;saga;miyazaki;yamaguchi;shimane;tottori;wakayama;fukui;toyama;ishikawa;yamanashi;fukushima;yamagata;akita;iwate;aomori;miyagi;kansai;kanto;kyushu;minato;meguro;setagaya;東京;东京;大阪;京都;横浜;福岡;名古屋;札幌;神戸;仙台;広島;川崎;埼玉;千葉;つくば;神奈川;北海道;愛知;沖縄;渋谷;新宿;兵庫;東京都;とうきょう`,
  KR: `seoul;busan;incheon;daejeon;daegu;gwangju;suwon;pangyo;seongnam;ulsan;pohang;jeju;gyeonggi;gyeonggi do;bundang;gangnam;yongin;goyang;sejong;changwon;jeonju;cheongju;seoul korea;서울;부산;인천;대전;대구;광주;수원;판교;성남;경기도;경기;제주;울산;분당;강남;首尔`,
  IN: `banglore;bangaluru;patiala;bengaluru;bangalore;blr;mumbai;bombay;delhi;new delhi;ncr;delhi ncr;hyderabad;hyd;chennai;madras;pune;kolkata;calcutta;ahmedabad;gurgaon;gurugram;noida;greater noida;jaipur;kochi;cochin;trivandrum;thiruvananthapuram;coimbatore;indore;chandigarh;lucknow;nagpur;surat;bhopal;bhubaneswar;patna;vadodara;kanpur;mysore;mysuru;mangalore;mangaluru;visakhapatnam;vizag;vijayawada;guwahati;ranchi;dehradun;goa;nashik;rajkot;varanasi;kozhikode;calicut;thrissur;madurai;trichy;tiruchirappalli;ludhiana;amritsar;jodhpur;udaipur;raipur;jamshedpur;faridabad;ghaziabad;thane;navi mumbai;kharagpur;roorkee;pilani;manipal;vellore;warangal;agra;allahabad;prayagraj;gandhinagar;kottayam;kollam;hubli;belgaum;aurangabad;jammu;srinagar;shimla;siliguri;durgapur;karnataka;maharashtra;tamil nadu;tamilnadu;kerala;telangana;gujarat;west bengal;uttar pradesh;rajasthan;punjab;haryana;andhra pradesh;odisha;bihar;madhya pradesh;assam;jharkhand;uttarakhand;himachal pradesh;chhattisgarh;kashmir;iit bombay;iit delhi;iit madras;iit kanpur;iit kharagpur;iisc`,
  PK: `sindh;karachi;lahore;islamabad;rawalpindi;faisalabad;peshawar;multan;quetta;sialkot;gujranwala`,
  BD: `dhaka;chittagong;chattogram;sylhet;khulna;rajshahi;rangpur;barisal;comilla`,
  LK: `colombo;kandy;galle;jaffna;moratuwa`,
  NP: `kathmandu;pokhara;lalitpur;bhaktapur;biratnagar`,
  BT: `thimphu`,
  AF: `kabul;herat`,
  MY: `kuala lumpur;kl;penang;johor bahru;johor;selangor;petaling jaya;cyberjaya;shah alam;kuching;kota kinabalu;malacca;melaka;ipoh;putrajaya;subang jaya;sabah;sarawak`,
  ID: `jakarta;bandung;surabaya;yogyakarta;jogja;jogjakarta;bali;denpasar;medan;semarang;malang;makassar;depok;bogor;tangerang;bekasi;palembang;surakarta;pekanbaru;balikpapan;batam;pontianak;manado;lampung;padang;jawa barat;jawa timur;jawa tengah;west java;east java;central java;sumatra;sumatera;kalimantan;sulawesi;dki jakarta;south jakarta;tangerang selatan;banten;aceh`,
  TH: `bangkok;chiang mai;phuket;pattaya;khon kaen;nonthaburi;กรุงเทพ`,
  VN: `hanoi;ha noi;ho chi minh;ho chi minh city;hcmc;hcm;saigon;sai gon;da nang;danang;can tho;hai phong;hue;nha trang;da lat;tp hcm;thu duc;binh duong;hà nội`,
  PH: `manila;metro manila;quezon city;cebu;cebu city;davao;davao city;makati;taguig;pasig;mandaluyong;cavite;laguna;baguio;iloilo;cagayan de oro;bacolod;bulacan;pampanga;caloocan;paranaque;las pinas;muntinlupa;marikina;batangas;zamboanga;luzon;mindanao;visayas`,
  MM: `yangon;mandalay;naypyidaw`,
  KH: `phnom penh;siem reap`,
  LA: `vientiane`,
  AU: `sydney;melbourne;brisbane;perth;adelaide;canberra;hobart;gold coast;newcastle nsw;wollongong;darwin;geelong;cairns;townsville;sunshine coast;nsw;new south wales;victoria australia;queensland;qld;western australia;south australia;tasmania;悉尼;墨尔本`,
  NZ: `auckland;wellington;christchurch;dunedin;hamilton nz;tauranga;queenstown;palmerston north;nelson nz`,
  IL: `tlv;tel aviv;tel aviv yafo;jerusalem;haifa;herzliya;beer sheva;be er sheva;ramat gan;petah tikva;netanya;rehovot;raanana;ra anana;rishon lezion;kfar saba;hod hasharon;givatayim;תל אביב`,
  PS: `ramallah;gaza city;nablus;hebron`,
  LB: `beirut;tripoli lebanon`,
  JO: `amman;irbid`,
  SY: `damascus;aleppo`,
  IQ: `baghdad;erbil;basra;sulaymaniyah;mosul;kurdistan`,
  IR: `tehran;isfahan;esfahan;shiraz;mashhad;tabriz;karaj;qom;ahvaz;rasht;kerman;yazd;تهران`,
  SA: `riyadh;jeddah;dammam;mecca;medina;khobar;dhahran;thuwal;kaust`,
  AE: `dubai;abu dhabi;sharjah;ajman;ras al khaimah`,
  QA: `doha`,
  KW: `kuwait city`,
  BH: `manama`,
  OM: `muscat`,
  YE: `sanaa;sana a;aden`,
  EG: `cairo;alexandria;giza;mansoura;tanta;assiut;zagazig;ismailia;port said;القاهرة`,
  MA: `casablanca;rabat;marrakech;marrakesh;tangier;tanger;fes;fez;agadir;meknes;oujda;kenitra;tetouan`,
  DZ: `algiers;alger;oran;constantine`,
  TN: `tunis;sfax;sousse`,
  LY: `tripoli;benghazi`,
  SD: `khartoum`,
  ET: `addis ababa`,
  SO: `mogadishu`,
  KE: `nyeri;nairobi;mombasa;kisumu;nakuru;eldoret`,
  UG: `kampala;entebbe`,
  TZ: `dar es salaam;arusha;dodoma;zanzibar`,
  RW: `kigali`,
  BI: `bujumbura`,
  NG: `lagos;abuja;ibadan;port harcourt;kano;enugu;benin city;kaduna;ilorin;abeokuta;uyo;owerri;jos;akure;warri;calabar;lagos nigeria;lagos state;ogun;oyo`,
  GH: `accra;kumasi;takoradi;tamale`,
  SN: `dakar`,
  CI: `abidjan;yamoussoukro`,
  CM: `yaounde;douala;buea`,
  CD: `kinshasa;lubumbashi;goma`,
  CG: `brazzaville`,
  AO: `luanda`,
  ZA: `cape town;johannesburg;joburg;pretoria;durban;stellenbosch;port elizabeth;gqeberha;bloemfontein;sandton;centurion;gauteng;western cape;kwazulu natal`,
  ZW: `harare;bulawayo`,
  ZM: `lusaka`,
  MZ: `maputo`,
  BW: `gaborone`,
  NA: `windhoek`,
  MU: `port louis`,
  MG: `antananarivo`,
  ML: `bamako`,
  BF: `ouagadougou`,
  BJ: `cotonou;porto novo`,
  TG: `lome`,
  MW: `lilongwe;blantyre`,
  SL: `freetown`,
  LR: `monrovia`,
  GM: `banjul`,
  GN: `conakry`,
  NE: `niamey`,
  TD: `n djamena;ndjamena`,
  GA: `libreville`,
  SG: `singapore city;jurong;sg`,
  FJ: `suva`,
  PG: `port moresby`,
  MV: `male maldives`,
  BN: `bandar seri begawan`,
  MC: `monte carlo`,
  AQ: `south pole;mcmurdo`,
};

const US_STATES = new Set("AL AK AZ AR CA CO CT DE FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY DC".split(" "));
const CA_PROVINCES = new Set("ON QC BC AB MB SK NS NB NL PE".split(" "));
// a lone two-letter code that is far more often a US state than the ISO country it also denotes
const LONE_PREFERS_US = new Set("CA PA MA CO GA MN MD MO MT NC VA AL AR AZ LA ME NE SC SD TN".split(" "));

const FOLD = { "ø": "o", "ł": "l", "đ": "d", "ß": "ss", "æ": "ae", "œ": "oe", "ı": "i", "ð": "d", "þ": "th" };
function norm(s) {
  return String(s)
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[øłđßæœıðþ]/g, (c) => FOLD[c])
    .replace(/[^\p{L}\p{N}\p{M}]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}
function segNorm(s) {
  let k = norm(s).replace(/(?:^| )\d[\d ]*$/, "").replace(/^(?:the|in|from|based in|living in|currently in|greater|metro) /, "").trim();
  if (!COUNTRY_KEYS.has(k) && !PLACE_KEYS.has(k)) {
    const t = k.replace(/ (?:metropolitan area|metro area|area|region|city|province|state|county|district)$/, "");
    if (COUNTRY_KEYS.has(t) || PLACE_KEYS.has(t)) k = t;
  }
  return k;
}
const NON_SPACED = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af\u1100-\u11ff]/; // kana, han, hangul (incl. decomposed jamo)

const COUNTRIES = new Map(); // code -> { name, lat, lon }
const COUNTRY_KEYS = new Map(); // normalised name/alias -> code
const PLACE_KEYS = new Map(); // normalised city/region -> code
const CJK_KEYS = []; // [normalised key, code] for substring matching (text without spaces)
for (const line of COUNTRY_TABLE.trim().split("\n")) {
  const [code, name, lat, lon, aliases = ""] = line.split("|");
  COUNTRIES.set(code, { name, lat: Number(lat), lon: Number(lon) });
  if (code === "ZZ") continue;
  for (const a of [name, ...aliases.split(";")]) {
    const k = norm(a);
    if (!k) continue;
    if (code === "GE" && k === "georgia") continue; // ambiguous with the US state: resolved separately
    if (!COUNTRY_KEYS.has(k)) COUNTRY_KEYS.set(k, code);
    if (NON_SPACED.test(k)) CJK_KEYS.push([k, code]);
  }
}
for (const [code, list] of Object.entries(PLACE_TABLE)) {
  if (!COUNTRIES.has(code)) throw new Error(`place table uses unknown country ${code}`);
  for (const a of list.split(/[;\n]/)) {
    const k = norm(a);
    if (!k) continue;
    if (!PLACE_KEYS.has(k) && !COUNTRY_KEYS.has(k)) PLACE_KEYS.set(k, code);
    if (NON_SPACED.test(k)) CJK_KEYS.push([k, code]);
  }
}
// Taiwan / Hong Kong / Macau before China ("中国台湾" → TW); then longer keys first.
const CJK_RANK = { TW: 0, HK: 0, MO: 0 };
CJK_KEYS.sort((a, b) => (CJK_RANK[a[1]] ?? 1) - (CJK_RANK[b[1]] ?? 1) || b[0].length - a[0].length);

function flagCode(s) {
  const m = s.match(/[\u{1F1E6}-\u{1F1FF}]{2}/u);
  if (!m) return null;
  const cps = Array.from(m[0]).map((c) => String.fromCharCode(c.codePointAt(0) - 0x1f1e6 + 65));
  const code = cps.join("");
  return COUNTRIES.has(code) && code !== "ZZ" ? code : null;
}

export function countryOf(location) {
  if (!location) return "ZZ";
  const raw = String(location).replace(CONTROL, " ").trim();
  if (!raw) return "ZZ";
  const flag = flagCode(raw);
  const segsRaw = raw
    .split(/[,\/|;·•()\[\]{}<>]+|\s[-–—→&+@]\s|\s(?:and|or|via)\s/i)
    .map((s) => s.trim())
    .filter(Boolean);
  const segs = segsRaw.map(segNorm).filter(Boolean);
  if (!segs.length) return flag || "ZZ";

  // 1. a whole segment is a country name (last segment first)
  for (let i = segs.length - 1; i >= 0; i--) {
    const c = COUNTRY_KEYS.get(segs[i]);
    if (c) return c;
  }
  if (flag) return flag;

  // 2. scripts written without spaces: substring match
  const whole = norm(raw);
  if (NON_SPACED.test(whole)) {
    const packed = whole.replace(/ /g, "");
    for (const [k, code] of CJK_KEYS) if (packed.includes(k.replace(/ /g, ""))) return code;
  }

  // 3. trailing two-letter code: US state, Canadian province, Brazilian state or ISO country
  const tm = raw.match(/(^|[\s,\/(]+)([A-Za-z]{2})\.?[\s,]*(?:\d{4,6}(?:-\d{4})?)?[\s)]*$/);
  if (tm) {
    const cc = tm[2].toUpperCase();
    const upper = tm[2] === cc;
    const lone = tm.index === 0 && tm[1] === "";
    const commaSep = /[,\/(]/.test(tm[1]);
    const iso = COUNTRIES.has(cc) && cc !== "ZZ";
    if (lone) {
      if (upper) {
        if (LONE_PREFERS_US.has(cc)) return "US";
        if (iso) return cc;
        if (US_STATES.has(cc)) return "US";
        if (CA_PROVINCES.has(cc)) return "CA";
      }
    } else if (upper || commaSep) {
      let cityCountry = null;
      const head = norm(raw.slice(0, tm.index));
      for (let i = segs.length - 1; i >= 0 && !cityCountry; i--) if (segs[i] !== tm[2].toLowerCase()) cityCountry = PLACE_KEYS.get(segs[i]) || null;
      if (!cityCountry) cityCountry = PLACE_KEYS.get(head) || null;
      if (cityCountry === "BR" && BR_STATES.has(cc)) return "BR";
      if (US_STATES.has(cc)) return iso && cityCountry === cc ? cc : "US"; // "Berlin, DE" / "Bangalore, IN" / "Toronto, CA" vs "Cambridge, MA"
      if (CA_PROVINCES.has(cc) && !iso) return "CA"; // "London, ON"
      if (cityCountry) return cityCountry;
      if (iso && !BR_ONLY.has(cc)) return cc;
      if (BR_ONLY.has(cc)) return "BR";
    }
  }

  // 4. a whole segment is a known city / state / region
  for (let i = segs.length - 1; i >= 0; i--) {
    const c = PLACE_KEYS.get(segs[i]);
    if (c) return c;
  }

  // 5. longest word n-gram anywhere (countries win ties); very short keys are segment-only
  const wordSegs = segs.map((s) => s.split(" "));
  for (let n = 4; n >= 1; n--) {
    for (const map of [COUNTRY_KEYS, PLACE_KEYS]) {
      for (let i = wordSegs.length - 1; i >= 0; i--) {
        const w = wordSegs[i];
        for (let j = w.length - n; j >= 0; j--) {
          const key = w.slice(j, j + n).join(" ");
          if (key.length < 3 || (n === 1 && ((key.length < 4 && !SHORT_OK.has(key)) || N1_SKIP.has(key)))) continue;
          const c = map.get(key);
          if (c) return c;
        }
      }
    }
  }
  if (/\bgeorgia\b/.test(whole)) return /\b(usa|united states|tech|atlanta|athens)\b/.test(whole) ? "US" : "GE";
  return "ZZ";
}
const BR_STATES = new Set("AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO".split(" "));
const BR_ONLY = new Set("SP RJ DF GO CE PB PI RN RR MG RS".split(" "));
// place names that are also everyday words: only matched as a whole comma-separated segment
const N1_SKIP = new Set("nice reading bath split tours bend hull male saga mie perm essen natal davis campbell kent regina eugene madison lincoln phoenix providence buffalo hamilton york surrey mobile laguna cavite salvador victoria newark orange".split(" "));
const SHORT_OK = new Set(["sfo", "pnw", "tlv", "goa", "ufa", "usa", "nyc", "uae", "prc", "blr", "hyd", "pdx", "atx", "rio", "nrw", "nsw", "qld", "spb", "drc", "ksa", "hue", "fes", "fez", "ulm", "nis", "qom", "jos", "uyo", "oyo", "спб", "сша"]);

// ───────────────────────────── phases ─────────────────────────────

async function collectAccounts() {
  const accounts = new Map(); // node_id -> { id, login, org, lo, hi }
  const add = (org) => (it, lo, hi) => {
    if (!it || !it.id || accounts.has(it.id)) return;
    accounts.set(it.id, { id: it.id, login: it.login, org, lo, hi: hi === Infinity ? null : hi });
  };
  const trim = (it) => ({ id: it.node_id, login: it.login, type: it.type });
  let userCount = 0;
  const users = await sweep({
    kind: "users",
    endpoint: "users",
    qual: "followers",
    extra: "type:user",
    sort: "followers",
    trim,
    firstLo: 20000,
    floor: 1,
    done: { count: () => userCount, reached: () => userCount >= USER_TARGET },
    onItem: (it, lo, hi) => {
      const before = accounts.size;
      add(0)(it, lo, hi);
      if (accounts.size > before) userCount++;
    },
  });
  log(`users: ${userCount} collected down to followers >= ${users.lowest} (${users.slices.length} slices)`);
  let orgCount = 0;
  const orgs = await sweep({
    kind: "orgs",
    endpoint: "users",
    qual: "followers",
    extra: "type:org",
    sort: "followers",
    trim,
    firstLo: 5000,
    floor: users.lowest,
    done: { count: () => orgCount, reached: () => false },
    onItem: (it, lo, hi) => {
      const before = accounts.size;
      add(1)(it, lo, hi);
      if (accounts.size > before) orgCount++;
    },
  });
  log(`orgs: ${orgCount} collected down to followers >= ${orgs.lowest} (${orgs.slices.length} slices)`);
  return { accounts, floor: users.lowest, userSlices: users.slices.length, orgSlices: orgs.slices.length };
}

function readJsonl(file) {
  const map = new Map();
  if (!fs.existsSync(file)) return map;
  for (const line of fs.readFileSync(file, "utf8").split("\n")) {
    if (!line) continue;
    try {
      const j = JSON.parse(line);
      map.set(j.id, j);
    } catch {
      /* truncated last line after a crash */
    }
  }
  return map;
}

const PROFILE_QUERY = `query($ids:[ID!]!){ nodes(ids:$ids){ __typename ... on User { id login name location followers { totalCount } } ... on Organization { id login name location } } }`;

async function hydrateProfiles(accounts) {
  const file = path.join(CACHE, "profiles.jsonl");
  const have = readJsonl(file);
  const todo = [...accounts.keys()].filter((id) => !have.has(id));
  log(`profiles: ${have.size} cached, ${todo.length} to fetch via GraphQL`);
  const fd = fs.openSync(file, "a");
  let failedBatches = 0;
  for (let i = 0; i < todo.length; i += 100) {
    const ids = todo.slice(i, i + 100);
    let json = null;
    for (let a = 0; a < 4 && !(json && json.data && json.data.nodes); a++) {
      json = await gh("https://api.github.com/graphql", { limiter: graphqlLimiter, method: "POST", body: { query: PROFILE_QUERY, variables: { ids } } });
      stats.graphqlRequests++;
      if (!(json && json.data && json.data.nodes)) await sleep(4000 * (a + 1));
    }
    if (!(json && json.data && json.data.nodes)) {
      failedBatches++;
      continue;
    }
    let out = "";
    json.data.nodes.forEach((n, k) => {
      const rec = n && n.login ? { id: ids[k], t: n.__typename, login: n.login, name: n.name || "", loc: n.location || "", f: n.followers ? n.followers.totalCount : null } : { id: ids[k], gone: true };
      have.set(rec.id, rec);
      out += JSON.stringify(rec) + "\n";
    });
    fs.writeSync(fd, out);
    if ((i / 100) % 50 === 0) log(`profiles: ${Math.min(i + 100, todo.length)}/${todo.length}`);
  }
  fs.closeSync(fd);
  if (failedBatches) log(`profiles: ${failedBatches} GraphQL batches failed`);
  return { profiles: have, failedBatches };
}

// GraphQL has no follower count on Organization: use the search slice when it pins a single
// value, otherwise ask REST /users/{login}.
async function hydrateOrgFollowers(accounts) {
  const file = path.join(CACHE, "org-followers.jsonl");
  const have = readJsonl(file);
  // biggest (widest-sliced) orgs first; the rest fall back to the midpoint of their narrow slice
  const todo = [...accounts.values()]
    .filter((a) => a.org && a.lo !== a.hi && !have.has(a.id))
    .sort((a, b) => b.lo - a.lo)
    .slice(0, Math.max(0, ORG_REST_BUDGET - have.size));
  log(`org followers: ${have.size} cached, ${todo.length} to fetch via REST`);
  const fd = fs.openSync(file, "a");
  let n = 0;
  for (const a of todo) {
    const j = await gh(`https://api.github.com/users/${encodeURIComponent(a.login)}`, { limiter: restLimiter });
    stats.restRequests++;
    const rec = { id: a.id, f: j && typeof j.followers === "number" ? j.followers : null };
    have.set(a.id, rec);
    fs.writeSync(fd, JSON.stringify(rec) + "\n");
    if (++n % 500 === 0) log(`org followers: ${n}/${todo.length}`);
  }
  fs.closeSync(fd);
  return have;
}

async function collectRepos() {
  const repos = new Map(); // lower-cased full_name -> row
  const trim = (it) => ({ n: it.full_name, s: it.stargazers_count, l: it.language || "", d: it.description || "" });
  const res = await sweep({
    kind: "repos",
    endpoint: "repositories",
    qual: "stars",
    extra: "",
    sort: "stars",
    trim,
    firstLo: 60000,
    floor: 1,
    done: { count: () => repos.size, reached: () => repos.size >= REPO_TARGET },
    onItem: (it) => {
      if (!it || !it.n) return;
      const k = it.n.toLowerCase();
      if (!repos.has(k)) repos.set(k, it);
    },
  });
  log(`repos: ${repos.size} collected down to stars >= ${res.lowest} (${res.slices.length} slices)`);
  return { repos: [...repos.values()], floor: res.lowest, slices: res.slices.length };
}

// ───────────────────────────── output ─────────────────────────────

function writeJson(file, obj) {
  const s = JSON.stringify(obj);
  fs.writeFileSync(file, s);
  return Buffer.byteLength(s);
}

function writeRowsFile(file, rows) {
  // one row per line: still plain JSON, but diff-friendly
  const s = '{"v":1,"rows":[\n' + rows.map((r) => JSON.stringify(r)).join(",\n") + "\n]}\n";
  fs.writeFileSync(file, s);
  return Buffer.byteLength(s);
}

function buildOutput({ repos, repoFloor, accounts, profiles, orgFollowers, followerFloor }) {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  for (const f of fs.readdirSync(OUT_DIR)) if (/^(repos-|users-).*\.json$/.test(f) || f === "manifest.json") fs.unlinkSync(path.join(OUT_DIR, f));
  let totalBytes = 0;

  // repos
  repos.sort((a, b) => b.s - a.s || (a.n < b.n ? -1 : a.n > b.n ? 1 : 0));
  const repoShards = [];
  let cur = null;
  const flush = () => {
    if (!cur || !cur.rows.length) return;
    const id = "r" + String(repoShards.length).padStart(2, "0");
    const file = `repos-${id}.json`;
    const bytes = writeRowsFile(path.join(OUT_DIR, file), cur.rows);
    totalBytes += bytes;
    repoShards.push({ id, file, count: cur.rows.length, minStars: cur.rows[cur.rows.length - 1][1], maxStars: cur.rows[0][1], hasDesc: cur.hasDesc, bytes });
    cur = null;
  };
  repos.forEach((r, i) => {
    const hasDesc = i < DESC_ROWS;
    const row = [r.n, r.s, clean(r.l, 40), hasDesc ? clean(r.d, 80) : ""];
    const size = Buffer.byteLength(JSON.stringify(row)) + 2;
    if (cur && (cur.hasDesc !== hasDesc || cur.rows.length >= SHARD_MAX_ROWS || cur.bytes + size > SHARD_MAX_BYTES)) flush();
    if (!cur) cur = { rows: [], bytes: 20, hasDesc };
    cur.rows.push(row);
    cur.bytes += size;
  });
  flush();

  // users / orgs
  const byCountry = new Map();
  const seen = new Set();
  let nUsers = 0;
  let nOrgs = 0;
  let dropped = 0;
  let minFollowers = Infinity;
  let approxOrgs = 0;
  for (const a of accounts.values()) {
    const p = profiles.get(a.id);
    if (!p || p.gone || !p.login) {
      dropped++;
      continue;
    }
    const isOrg = p.t === "Organization" ? 1 : 0;
    let followers = p.f;
    if (isOrg) {
      const o = orgFollowers.get(a.id);
      if (o && typeof o.f === "number") followers = o.f;
      else {
        followers = a.hi == null ? a.lo : Math.round((a.lo + a.hi) / 2); // exact when the slice is one value
        if (a.hi !== a.lo) approxOrgs++;
      }
    }
    if (typeof followers !== "number") followers = a.lo;
    const key = p.login.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const code = countryOf(p.loc);
    let name = clean(p.name, 48);
    if (name === p.login) name = "";
    if (!byCountry.has(code)) byCountry.set(code, []);
    byCountry.get(code).push([p.login, followers, isOrg, name]);
    if (isOrg) nOrgs++;
    else nUsers++;
    if (followers < minFollowers) minFollowers = followers;
  }
  const userShards = [];
  const countries = [];
  for (const [code, rows] of byCountry) {
    rows.sort((a, b) => b[1] - a[1] || (a[0].toLowerCase() < b[0].toLowerCase() ? -1 : 1));
    const file = `users-${code}.json`;
    const bytes = writeRowsFile(path.join(OUT_DIR, file), rows);
    totalBytes += bytes;
    userShards.push({ id: code, file, count: rows.length, bytes });
    const c = COUNTRIES.get(code);
    countries.push({ code, name: c.name, users: rows.length, lat: c.lat, lon: c.lon });
  }
  userShards.sort((a, b) => b.count - a.count || (a.id < b.id ? -1 : 1));
  countries.sort((a, b) => b.users - a.users || (a.code < b.code ? -1 : 1));

  const manifest = {
    v: 1,
    generatedAt: new Date().toISOString(),
    repos: { count: repos.length, minStars: repos.length ? repos[repos.length - 1].s : 0, shards: repoShards },
    users: { count: nUsers + nOrgs, people: nUsers, orgs: nOrgs, minFollowers: minFollowers === Infinity ? 0 : minFollowers, shards: userShards },
    countries,
  };
  totalBytes += writeJson(path.join(OUT_DIR, "manifest.json"), manifest);
  return { manifest, totalBytes, nUsers, nOrgs, dropped, approxOrgs, zz: (byCountry.get("ZZ") || []).length, repoFloor, followerFloor };
}

// ───────────────────────────── main ─────────────────────────────

async function main() {
  if (!TOKEN) throw new Error("GITHUB_TOKEN is required");
  const t0 = Date.now();
  fs.mkdirSync(CACHE, { recursive: true });
  log(`cache: ${CACHE}`);
  const acc = await collectAccounts();
  // profile hydration (GraphQL / core REST) uses separate rate-limit buckets from search,
  // so it runs alongside the repository sweep
  const [repoRes, prof, orgFollowers] = await Promise.all([collectRepos(), hydrateProfiles(acc.accounts), hydrateOrgFollowers(acc.accounts)]);
  const out = buildOutput({ repos: repoRes.repos, repoFloor: repoRes.floor, accounts: acc.accounts, profiles: prof.profiles, orgFollowers, followerFloor: acc.floor });
  const m = out.manifest;
  log("done");
  console.log(
    JSON.stringify(
      {
        repos: m.repos.count,
        repoShards: m.repos.shards.length,
        lowestStarSlice: out.repoFloor,
        minStars: m.repos.minStars,
        accounts: m.users.count,
        users: out.nUsers,
        orgs: out.nOrgs,
        droppedAccounts: out.dropped,
        orgsWithApproxFollowers: out.approxOrgs,
        followerFloor: out.followerFloor,
        minFollowers: m.users.minFollowers,
        countries: m.countries.length,
        zz: out.zz,
        zzShare: m.users.count ? +(out.zz / m.users.count).toFixed(4) : 0,
        totalBytes: out.totalBytes,
        elapsedMinThisRun: +((Date.now() - t0) / 60000).toFixed(1),
        failedProfileBatches: prof.failedBatches,
        ...stats,
      },
      null,
      1,
    ),
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error("FAILED:", e.message);
    process.exit(1);
  });
}

#!/usr/bin/env node
/**
 * Regenerates the Ember Almanac brand assets in public/:
 *   logo.svg, icon.png (512), icon-maskable.png (512), apple-icon.png (180), favicon.ico (16+32), og.png (1200x630).
 * Renders HTML with headless Chrome, so it needs `google-chrome` (or CHROME=/path/to/chrome) and network
 * access for Google Fonts (the OG image uses the real type).
 *
 *   node scripts/generate-brand-assets.mjs
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { MASCOT_SVG } from "./brand/mascots.mjs";

const ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const PUBLIC = join(ROOT, "public");
const CHROME = process.env.CHROME || "google-chrome";

const C = {
  paper: "#F3ECDD",
  shade: "#E7DCC6",
  hi: "#FBF6EA",
  ink: "#1F1A2E",
  soft: "#6B5A47",
  ember: "#FF5B23",
  pink: "#FF48B0",
  blue: "#3255A4",
  sun: "#FFD23F",
  text: "#B23A0B",
  heat: ["#E4DACA", "#FFC56B", "#FF8A3D", "#E8432E", "#7A1E3A"],
};

const inner = (svg) => svg.replace(/^<svg[^>]*>/, "").replace(/<\/svg>$/, "");

/** Pip on a paper tile with a strip of heat tiles. `bleed` drops the rounded frame (apple/maskable). */
function logoSvg({ bleed = false, scale = 1 } = {}) {
  const pip = inner(MASCOT_SVG.pip);
  const s = 128;
  const pipSize = 92 * scale;
  const offset = (s - pipSize) / 2;
  const tiles = C.heat
    .slice(1)
    .map((fill, i) => `<rect x="${30 + i * 18}" y="${bleed ? 104 : 100}" width="14" height="10" rx="2.5" fill="${fill}"/>`)
    .join("");
  const frame = bleed
    ? `<rect width="128" height="128" fill="${C.paper}"/>`
    : `<rect x="3" y="3" width="122" height="122" rx="28" fill="${C.paper}" stroke="${C.ink}" stroke-width="6"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" width="128" height="128">
<title>WRAP. The Commit Almanac</title>
${frame}
<circle cx="${bleed ? 96 : 94}" cy="${bleed ? 30 : 32}" r="18" fill="${C.sun}"/>
${scale < 1 ? "" : tiles}
<svg x="${offset}" y="${offset - 6 * scale}" width="${pipSize}" height="${pipSize}" viewBox="0 0 120 120">${pip}</svg>
</svg>`;
}

const FONTS =
  '<link href="https://fonts.googleapis.com/css2?family=Bagel+Fat+One&family=Familjen+Grotesk:wght@400..700&family=Martian+Mono:wdth,wght@75..112.5,100..800&family=Shantell+Sans:wght@300..800&family=Young+Serif&display=block" rel="stylesheet">';

const GRAIN =
  "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='240' height='240'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.82' numOctaves='2' stitchTiles='stitch'/%3E%3CfeColorMatrix values='0 0 0 0 .32 0 0 0 0 .27 0 0 0 0 .22 .9 0 0 0 -.38'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E\")";

function ogHtml() {
  const m = (id, size, style) =>
    `<div style="position:absolute;${style};width:${size}px;height:${size}px">${MASCOT_SVG[id].replace("<svg ", `<svg width="${size}" height="${size}" `)}</div>`;
  return `<!doctype html><html><head><meta charset="utf-8">${FONTS}<style>
*{box-sizing:border-box;margin:0}
html,body{width:1200px;height:630px;overflow:hidden}
body{background:${C.paper} ${GRAIN};background-size:240px;background-blend-mode:multiply;color:${C.ink};font-family:'Familjen Grotesk',sans-serif;position:relative}
.mast{position:absolute;left:56px;right:56px;top:34px;display:flex;justify-content:space-between;align-items:center;padding-bottom:14px;border-bottom:2px solid ${C.ink};box-shadow:0 5px 0 -3px ${C.paper},0 6px 0 -3px ${C.ink}}
.word{font-family:'Young Serif';font-size:44px;letter-spacing:-.03em;text-shadow:2px 2px 0 rgba(255,72,176,.6);display:flex;align-items:baseline}
.dot{width:12px;height:12px;border-radius:50%;margin-left:3px;background:radial-gradient(circle at 40% 35%,#fff7d6 0 18%,#ffd23f 30%,#ff8a00 58%,#ff3d00 82%,#a1003a);box-shadow:0 0 10px #ff8a00}
.label{font-family:'Martian Mono';font-size:14px;letter-spacing:.08em;text-transform:uppercase;font-stretch:85%}
h1{position:absolute;left:56px;top:138px;width:560px;font-family:'Young Serif';font-weight:400;font-size:80px;line-height:.95;letter-spacing:-.035em}
h1 em{font-style:normal;color:${C.text};text-shadow:3px 2px 0 rgba(255,72,176,.45)}
.sub{position:absolute;left:58px;top:410px;width:520px;font-size:23px;line-height:1.35}
.tags{position:absolute;left:58px;bottom:44px;display:flex;gap:14px}
.tag{font-family:'Bagel Fat One';font-size:20px;padding:7px 16px 9px;border:2.5px solid ${C.ink};border-radius:99px;box-shadow:0 0 0 5px #fffaf0,3px 6px 8px 2px rgba(31,26,46,.28)}
.plate{position:absolute;right:52px;top:110px;width:500px;height:480px;padding:12px;background:${C.hi};border:2.5px solid ${C.ink};border-radius:6px;transform:rotate(1.2deg);box-shadow:0 20px 40px -18px rgba(31,26,46,.45)}
.cap{display:flex;gap:10px;padding:0 4px 10px}
.cap span:last-child{color:${C.soft}}
canvas{display:block;width:472px;height:420px;border:2px solid ${C.ink};border-radius:3px}
.tape{position:absolute;width:110px;height:30px;background:rgba(255,72,176,.6);clip-path:polygon(3% 0,97% 0,100% 20%,97% 40%,100% 60%,97% 80%,100% 100%,3% 100%,0 80%,3% 60%,0 40%,3% 20%)}
.glass{position:absolute;padding:12px 16px;border-radius:14px;background:linear-gradient(135deg,rgba(255,255,255,.5),rgba(255,255,255,.18));backdrop-filter:blur(10px) saturate(1.5);border:1px solid rgba(255,255,255,.7);box-shadow:inset 0 1px 0 rgba(255,255,255,.8),0 12px 26px -10px rgba(31,26,46,.35)}
.num{font-family:'Young Serif';font-size:46px;line-height:.9;letter-spacing:-.03em}
</style></head><body>
<div class="mast"><div class="word">WRAP<span class="dot"></span></div><span class="label">The Commit Almanac · forecasts for developers</span></div>
<h1>Your GitHub year, <em>read as weather.</em></h1>
<p class="sub">A story, shareable cards, a video and a game, printed from your public contribution calendar.</p>
<div class="tags"><span class="tag" style="background:${C.ember};transform:rotate(-4deg)">Story</span><span class="tag" style="background:${C.pink};transform:rotate(3deg)">Studio</span><span class="tag" style="background:${C.sun};transform:rotate(-2deg)">Game</span><span class="tag" style="background:${C.blue};color:#fffaf0;transform:rotate(4deg)">MP4</span></div>
<div class="plate">
  <div class="cap label"><span>Plate I</span><span>Commit Isle, from the kiln</span></div>
  <canvas id="c" width="944" height="840"></canvas>
  <div class="glass" style="left:34px;top:62px"><div class="label" style="font-size:11px">Today's reading</div><div class="num">1,204</div><div style="font-size:13px">contributions</div></div>
  ${m("ember", 86, "right:70px;top:40px")}
  ${m("mote", 90, "left:30px;top:200px")}
  ${m("pip", 112, "left:40px;bottom:14px")}
  ${m("sprout", 100, "right:34px;bottom:30px")}
</div>
<span class="tape" style="right:330px;top:96px;transform:rotate(-6deg)"></span>
<span class="tape" style="right:70px;top:98px;transform:rotate(5deg);background:rgba(255,210,63,.65)"></span>
<script>
const cv=document.getElementById('c'),x=cv.getContext('2d');x.scale(2,2);
const W=472,H=420,hy=H*.5,cx=W/2,heat=${JSON.stringify(C.heat)};
const g=x.createLinearGradient(0,0,0,hy);g.addColorStop(0,'${C.hi}');g.addColorStop(1,'#f7d9a8');x.fillStyle=g;x.fillRect(0,0,W,hy);
x.globalCompositeOperation='multiply';x.fillStyle='${C.sun}';x.beginPath();x.arc(cx+100,hy-110,82,0,7);x.fill();
x.globalAlpha=.35;x.fillStyle='${C.pink}';x.beginPath();x.arc(cx+105,hy-106,82,0,7);x.fill();x.globalAlpha=1;
x.globalCompositeOperation='source-over';x.fillStyle='${C.hi}';for(let i=0;i<4;i++)x.fillRect(cx+18,hy-110+82*(.25+i*.2),170,2+i*1.6);
x.fillStyle='${C.shade}';x.fillRect(0,hy,W,H-hy);
function h(a,b){let n=(a*374761393+b*668265263)|0;n=Math.imul(n^(n>>>13),1274126177);return((n^(n>>>16))>>>0)/4294967295}
for(let i=25;i>=0;i--){const z0=1+(i-.6)*.34,z1=z0+.28;if(z0<.55)continue;x.globalAlpha=Math.pow(Math.max(0,1-(z0-1)/8),.7);
for(let c=-12;c<=12;c++){const v=h(c+101,i+7)*.75+Math.max(0,1-Math.abs(c)/4.5)*.45+Math.sin(i*.9)*.15;const l=v>1?4:v>.82?3:v>.62?2:v>.42?1:0;
const p=(X,z)=>[cx+X/z,hy+(H-hy)*1.04/z];const tw=86;const a=p((c-.42)*tw,z0),b=p((c+.42)*tw,z0),cc=p((c+.42)*tw,z1),d=p((c-.42)*tw,z1);
x.fillStyle=heat[l];x.beginPath();x.moveTo(...a);x.lineTo(...b);x.lineTo(...cc);x.lineTo(...d);x.fill();}}
x.globalAlpha=1;const hz=x.createLinearGradient(0,hy,0,hy+70);hz.addColorStop(0,'${C.paper}');hz.addColorStop(1,'rgba(0,0,0,0)');x.fillStyle=hz;x.fillRect(0,hy-2,W,72);
const base=170,peak=hy-128,rim=29;const v=new Path2D();v.moveTo(cx-base,hy+2);v.bezierCurveTo(cx-base*.55,hy-6,cx-rim*1.6,peak+(hy-peak)*.35,cx-rim,peak);v.quadraticCurveTo(cx,peak+8,cx+rim,peak-1);v.bezierCurveTo(cx+rim*1.7,peak+(hy-peak)*.38,cx+base*.5,hy-8,cx+base,hy+2);v.closePath();
const gl=x.createRadialGradient(cx,peak,2,cx,peak,120);gl.addColorStop(0,'rgba(255,210,63,.9)');gl.addColorStop(.35,'rgba(255,138,0,.45)');gl.addColorStop(1,'rgba(255,138,0,0)');x.fillStyle=gl;x.fillRect(cx-120,peak-120,240,240);
x.globalCompositeOperation='multiply';x.globalAlpha=.55;x.fillStyle='${C.pink}';x.translate(4,3);x.fill(v);x.translate(-4,-3);x.globalAlpha=1;x.fillStyle='${C.blue}';x.fill(v);x.globalCompositeOperation='source-over';
[['#ff3d00',1],['#ff8a00',.78],['#ffd23f',.56],['#fff7d6',.32]].forEach(([col,s],k)=>{x.fillStyle=col;x.beginPath();for(let t=0;t<5;t++){const u=t/4*2-1,X=cx+u*rim*.7*s,hh=rim*(1.5-Math.abs(u)*.7)*s*(1+Math.sin(t*2.3+k)*.18),w=rim*.42*s;x.moveTo(X-w,peak+7);x.quadraticCurveTo(X-w*.9,peak+3-hh*.55,X,peak+3-hh);x.quadraticCurveTo(X+w*.9,peak+3-hh*.55,X+w,peak+7);}x.fill();});
for(let i=0;i<40;i++){const a=h(i,3),b=h(i,9);x.globalAlpha=1-b;x.fillStyle=['#fff7d6','#ffd23f','#ff8a00','#ff3d00'][i%4];x.beginPath();x.arc(cx+(a-.5)*120*b,peak-20-b*150,1.2+a*2.2,0,7);x.fill();}
</script></body></html>`;
}

function render(html, file, width, height, { transparent = false } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "wrap-brand-"));
  try {
    const page = join(dir, "page.html");
    writeFileSync(page, html);
    execFileSync(
      CHROME,
      [
        "--headless=new",
        "--disable-gpu",
        "--hide-scrollbars",
        "--no-sandbox",
        "--virtual-time-budget=6000",
        "--run-all-compositor-stages-before-draw",
        ...(transparent ? ["--default-background-color=00000000"] : []),
        `--window-size=${width},${height}`,
        `--screenshot=${file}`,
        `file://${page}`,
      ],
      { stdio: "ignore" },
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function svgPage(svg, size) {
  return `<!doctype html><html><head><style>html,body{margin:0;width:${size}px;height:${size}px;background:transparent;overflow:hidden}svg{display:block;width:${size}px;height:${size}px}</style></head><body>${svg}</body></html>`;
}

/** ICO container holding PNG images (supported by every current browser). */
function writeIco(file, pngs) {
  const header = Buffer.alloc(6 + pngs.length * 16);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(pngs.length, 4);
  let offset = header.length;
  pngs.forEach(({ size, data }, index) => {
    const at = 6 + index * 16;
    header.writeUInt8(size >= 256 ? 0 : size, at);
    header.writeUInt8(size >= 256 ? 0 : size, at + 1);
    header.writeUInt8(0, at + 2);
    header.writeUInt8(0, at + 3);
    header.writeUInt16LE(1, at + 4);
    header.writeUInt16LE(32, at + 6);
    header.writeUInt32LE(data.length, at + 8);
    header.writeUInt32LE(offset, at + 12);
    offset += data.length;
  });
  writeFileSync(file, Buffer.concat([header, ...pngs.map((png) => png.data)]));
}

const logo = logoSvg();
writeFileSync(join(PUBLIC, "logo.svg"), `${logo}\n`);
render(svgPage(logo, 512), join(PUBLIC, "icon.png"), 512, 512, { transparent: true });
render(svgPage(logoSvg({ bleed: true }), 180), join(PUBLIC, "apple-icon.png"), 180, 180);
render(svgPage(logoSvg({ bleed: true, scale: 0.72 }), 512), join(PUBLIC, "icon-maskable.png"), 512, 512);

const scratch = mkdtempSync(join(tmpdir(), "wrap-ico-"));
try {
  const pngs = [16, 32].map((size) => {
    const file = join(scratch, `${size}.png`);
    render(svgPage(logo, size), file, size, size, { transparent: true });
    return { size, data: readFileSync(file) };
  });
  writeIco(join(PUBLIC, "favicon.ico"), pngs);
} finally {
  rmSync(scratch, { recursive: true, force: true });
}

render(ogHtml(), join(PUBLIC, "og.png"), 1200, 630);
console.log("Brand assets written to public/");

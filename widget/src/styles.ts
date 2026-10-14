/** Widget CSS. Scoped by the shadow root, so generic class names are safe. */
export const CSS = String.raw`
:host{all:initial;display:block;position:relative;
  --bg:#0B0717;--bg2:#110B21;--card:#110D26;--card2:#1C1433;--b:#292247;--b2:#343170;
  --blue:#6874F4;--vio:#7468FA;--sky:#6E8AFD;--pur:#885CEC;--pink:#C359B1;--mag:#BB4BB3;
  --silver:#D3CFE8;--mute:#8F89AE;color-scheme:dark}
*,*::before,*::after{box-sizing:border-box}
[hidden]{display:none!important}
button{font:inherit;color:inherit}
.root{position:relative;overflow:hidden;color:var(--silver);font-family:"Plus Jakarta Sans",system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;text-align:center;padding:40px 20px 56px;-webkit-font-smoothing:antialiased}
.root.bg{background:radial-gradient(900px 500px at 50% 8%,rgba(136,92,236,.16),transparent 70%),linear-gradient(var(--bg),var(--bg2) 60%,var(--bg))}
.wrap{position:relative;z-index:1;max-width:1100px;margin:0 auto}
.dots{position:absolute;inset:0;pointer-events:none;z-index:0}
.dots i{position:absolute;width:2px;height:2px;border-radius:50%;background:var(--silver);opacity:.15;animation:tw var(--t,6s) ease-in-out infinite alternate}
@keyframes tw{to{opacity:.55}}
.kick{display:inline-flex;align-items:center;gap:8px;font-size:13px;color:var(--sky);font-weight:600}
.kick b{width:8px;height:8px;border-radius:50%;background:var(--sky);box-shadow:0 0 10px var(--sky);animation:blink 2.4s ease-in-out infinite}
@keyframes blink{50%{opacity:.35}}
h1{margin:14px 0 10px;font-size:clamp(32px,6.2vw,62px);line-height:1.05;letter-spacing:-.03em;font-weight:800;color:#fff}
h1 span{background:linear-gradient(90deg,var(--sky),var(--pur) 55%,var(--pink));-webkit-background-clip:text;background-clip:text;color:transparent}
.sub{margin:0 auto;max-width:48ch;color:var(--mute);font-size:clamp(14px,2.4vw,17px);line-height:1.6}
.stage{position:relative;width:min(100%,960px);aspect-ratio:1.55;margin:20px auto 0}
.aura{position:absolute;left:50%;top:50%;width:72%;height:80%;transform:translate(-50%,-50%);border-radius:50%;background:radial-gradient(closest-side,rgba(116,104,250,.17),rgba(195,89,177,.07) 55%,transparent);pointer-events:none}
@keyframes spin{to{transform:rotate(360deg)}}
.center{position:absolute;left:50%;top:50%;width:var(--cs,150px);aspect-ratio:1;transform:translate(-50%,-50%);border-radius:50%;display:grid;place-content:center;gap:3px;background:radial-gradient(circle at 50% 30%,rgba(116,104,250,.3),rgba(17,13,38,.92) 72%);border:1px solid var(--b2);backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);box-shadow:0 0 70px rgba(116,104,250,.28),inset 0 0 30px rgba(136,92,236,.18);z-index:2}
.center::before{content:"";position:absolute;inset:-7%;border-radius:50%;background:conic-gradient(from 0deg,transparent 0 55%,var(--vio),var(--pink) 90%,transparent);-webkit-mask:radial-gradient(farthest-side,transparent calc(100% - 2px),#000 calc(100% - 1px));mask:radial-gradient(farthest-side,transparent calc(100% - 2px),#000 calc(100% - 1px));animation:spin 14s linear infinite;opacity:.8}
.center::after{content:"";position:absolute;inset:0;border-radius:50%;border:1px solid var(--vio);animation:ping 4.5s ease-out infinite}
@keyframes ping{from{transform:scale(1);opacity:.6}to{transform:scale(1.9);opacity:0}}
.c1{font-size:clamp(11px,2.9vw,17px);font-weight:800;letter-spacing:.14em;color:#fff}
.c2{font-size:clamp(9px,2.1vw,12px);font-weight:700;letter-spacing:.16em;color:var(--sky)}
.c2[data-s="CALM"]{color:var(--silver)}.c2[data-s="VERY ACTIVE"]{color:var(--pur)}.c2[data-s="SURGING"]{color:var(--pink)}
.c3{font-size:clamp(8px,1.8vw,10px);color:var(--mute);letter-spacing:.2em}
.brk{position:absolute;left:50%;top:calc(100% + 10px);transform:translateX(-50%);padding:3px 10px;border-radius:999px;font-size:10px;font-weight:800;letter-spacing:.16em;background:linear-gradient(90deg,var(--pink),var(--mag));color:#fff;white-space:nowrap;animation:blink 1.8s ease-in-out infinite}
.node{position:absolute;left:0;top:0;will-change:transform;background:none;border:0;padding:0;cursor:pointer;z-index:3;-webkit-tap-highlight-color:transparent}
.node:hover,.node:focus-visible{z-index:6}
.node:focus-visible{outline:none}
.node:focus-visible .orb{outline:2px solid #fff;outline-offset:4px}
.node[data-empty] .orb{opacity:.55}
.float{display:flex;flex-direction:column;align-items:center;gap:7px}
.orb{position:relative;width:calc(clamp(38px,8vw,58px)*var(--k,1));aspect-ratio:1;border-radius:50%;display:grid;place-items:center;font-weight:800;font-size:clamp(13px,2.9vw,19px);color:#fff;background:radial-gradient(circle at 35% 30%,var(--c),#1C1433 135%);border:1px solid var(--c);transition:transform .35s ease,opacity .35s}
.orb::before{content:"";position:absolute;inset:-35%;border-radius:50%;background:radial-gradient(var(--c),transparent 65%);opacity:calc(.18 + .6*var(--g));filter:blur(8px);z-index:-1;transition:opacity .4s}
.hot .orb::after{content:"";position:absolute;inset:0;border-radius:50%;border:1.5px solid var(--c);animation:ping 3.4s ease-out infinite}
.node:hover .orb,.node:focus-visible .orb{transform:scale(1.1)}
.lab{font-size:clamp(9px,2.5vw,12px);letter-spacing:.1em;font-weight:700;color:var(--silver);text-shadow:0 1px 8px var(--bg);white-space:nowrap}
.tip{position:absolute;left:50%;bottom:calc(100% + 12px);width:220px;padding:13px 14px;text-align:left;border-radius:14px;background:rgba(28,20,51,.94);border:1px solid var(--b2);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);box-shadow:0 12px 40px rgba(0,0,0,.45);transform:translateX(calc(-50% + var(--sh,0px))) translateY(4px);opacity:0;pointer-events:none;transition:opacity .25s,transform .25s}
.tip.below{bottom:auto;top:calc(100% + 12px)}
.tip b{display:block;font-size:12px;letter-spacing:.1em;color:#fff}
.tip em{display:block;font-style:normal;font-size:12px;color:var(--mute);margin:2px 0 9px}
.tip small{display:block;font-size:11px;color:var(--mute)}
.tip p{margin:2px 0 0;font-size:13px;line-height:1.4;color:var(--silver)}
@media(hover:hover){.node:hover .tip,.node:focus-visible .tip{opacity:1;transform:translateX(calc(-50% + var(--sh,0px)))}}
.total{margin-top:34px}
.total strong{display:block;font-size:clamp(40px,8vw,64px);font-weight:800;line-height:1;background:linear-gradient(90deg,var(--sky),var(--pink));-webkit-background-clip:text;background-clip:text;color:transparent}
.total span{font-size:13px;letter-spacing:.2em;color:var(--mute);font-weight:600}
.note{margin:24px auto 0;max-width:56ch;font-size:12px;line-height:1.6;color:var(--mute);opacity:.85}
.msg{margin:18px auto 0;max-width:46ch;color:var(--mute);font-size:14px}
.msg button{margin-left:8px;background:none;border:1px solid var(--b2);border-radius:999px;padding:5px 12px;cursor:pointer;color:var(--silver)}
.veil{position:fixed;inset:0;background:rgba(5,3,12,.65);background:radial-gradient(circle at var(--vx,50%) var(--vy,50%),color-mix(in srgb,var(--c,#6874F4) 26%,transparent),rgba(5,3,12,.72) 45%),rgba(5,3,12,.4);backdrop-filter:blur(4px);-webkit-backdrop-filter:blur(4px);opacity:0;pointer-events:none;transition:opacity .5s;z-index:2147483000}
.veil.on{opacity:1;pointer-events:auto}
.drawer{position:fixed;top:0;right:0;bottom:0;width:min(470px,100%);display:flex;flex-direction:column;text-align:left;overflow:hidden;color:var(--silver);font-family:"Plus Jakarta Sans",system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;background:linear-gradient(180deg,rgba(28,20,51,.96),rgba(17,13,38,.98));backdrop-filter:blur(16px);-webkit-backdrop-filter:blur(16px);border-left:1px solid var(--b2);box-shadow:-20px 0 80px rgba(0,0,0,.55);clip-path:circle(0px at var(--ox,50%) var(--oy,50%));opacity:0;visibility:hidden;transform:translateX(28px);transition:clip-path .75s cubic-bezier(.22,.8,.2,1),transform .6s cubic-bezier(.22,.8,.2,1),opacity .35s,visibility 0s .75s;z-index:2147483001;padding-top:env(safe-area-inset-top,0px)}
.drawer.on{clip-path:circle(150vmax at var(--ox,50%) var(--oy,50%));opacity:1;visibility:visible;transform:none;transition:clip-path .9s cubic-bezier(.22,.8,.2,1),transform .6s cubic-bezier(.22,.8,.2,1),opacity .3s,visibility 0s}
.drawer::before{content:"";position:absolute;left:-20%;right:-20%;top:-150px;height:320px;background:radial-gradient(closest-side,var(--c,#6874F4),transparent);opacity:.3;pointer-events:none}
.dh,.body{position:relative}
.dh{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;padding:22px 22px 16px;border-bottom:1px solid var(--b)}
.dh::after{content:"";position:absolute;left:22px;right:22px;bottom:-1px;height:2px;background:linear-gradient(90deg,var(--c),transparent);transform:scaleX(0);transform-origin:left}
.drawer.on .dh::after{animation:grow 1.1s .3s cubic-bezier(.22,.8,.2,1) forwards}
@keyframes grow{to{transform:none}}
@keyframes rise{from{opacity:0;transform:translateY(18px) scale(.98);filter:blur(6px)}to{opacity:1;transform:none;filter:none}}
.dh h2{margin:0;font-size:24px;letter-spacing:.06em;background:linear-gradient(90deg,#fff,var(--c));-webkit-background-clip:text;background-clip:text;color:transparent}
.dh p{margin:4px 0 0;font-size:12px;letter-spacing:.16em;color:var(--c,var(--sky));font-weight:700}
.x,.back{background:none;border:1px solid var(--b2);color:var(--silver);border-radius:999px;cursor:pointer;font-size:13px;padding:7px 13px}
.x:hover,.back:hover{border-color:var(--vio);color:#fff}
.x:focus-visible,.back:focus-visible,.sig:focus-visible,.read:focus-visible{outline:2px solid var(--sky);outline-offset:2px}
.body{flex:1;overflow-y:auto;padding:14px 22px calc(28px + env(safe-area-inset-bottom,0px));overscroll-behavior:contain}
.sig{display:block;width:100%;text-align:left;margin:10px 0;padding:16px;border-radius:16px;background:rgba(41,34,71,.28);border:1px solid var(--b);cursor:pointer;transition:border-color .25s,background .25s;animation:rise .65s cubic-bezier(.22,.8,.2,1) both;animation-delay:calc(var(--i,0)*80ms + .3s)}
.sig:hover{border-color:var(--c);background:rgba(52,49,112,.3)}
.sig .n{display:flex;justify-content:space-between;font-size:12px;font-weight:700;color:var(--c);letter-spacing:.12em}
.sig .n span:last-child{color:var(--mute);letter-spacing:.06em;font-weight:600}
.sig h3{margin:6px 0 10px;font-size:16px;line-height:1.35;color:#fff;font-weight:600}
.meta{display:flex;justify-content:space-between;gap:10px;font-size:12px;color:var(--mute)}
.bar{height:3px;border-radius:3px;background:var(--b);margin-top:11px;overflow:hidden}
.bar i{display:block;height:100%;border-radius:3px;background:linear-gradient(90deg,var(--blue),var(--pink))}
.back{margin:6px 0 14px;animation:rise .6s cubic-bezier(.22,.8,.2,1) both}
.det>*{animation:rise .6s cubic-bezier(.22,.8,.2,1) both;animation-delay:calc(var(--i,0)*70ms)}
.when{font-size:12px;letter-spacing:.1em;font-weight:700;color:var(--c);margin-bottom:10px}
.det h3{margin:0 0 10px;font-size:21px;line-height:1.28;color:#fff;font-weight:700}
.tags{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.tag{padding:4px 10px;border-radius:999px;font-size:11px;letter-spacing:.06em;font-weight:700;border:1px solid var(--b2);color:var(--silver)}
.tag.imp{border-color:var(--c);color:#fff}
.sec{margin-top:22px}
.sec h4{margin:0 0 7px;font-size:11px;letter-spacing:.18em;color:var(--sky);font-weight:700}
.sec p{margin:0;font-size:14.5px;line-height:1.65;color:var(--silver)}
.chips{display:flex;flex-wrap:wrap;gap:8px}
.chips span{padding:6px 12px;border-radius:999px;font-size:12px;border:1px solid var(--b2);background:rgba(104,116,244,.1);color:var(--silver)}
.take{padding:16px 16px 16px 18px;border-radius:14px;background:linear-gradient(135deg,rgba(136,92,236,.16),rgba(195,89,177,.1));border:1px solid rgba(195,89,177,.35);border-left:3px solid var(--pink)}
.take h4{color:var(--pink)}.take small{display:block;margin-top:10px;font-size:11px;color:var(--mute)}
.src{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-top:22px;padding-top:18px;border-top:1px solid var(--b)}
.src div{font-size:13px;color:var(--mute)}.src b{color:#fff}.src small{display:block;font-size:11px;margin-top:3px}
.read{flex:none;padding:11px 18px;border-radius:999px;background:linear-gradient(90deg,var(--blue),var(--mag));color:#fff;text-decoration:none;font-size:13px;font-weight:700}
.empty{color:var(--mute);font-size:14px}
.bz{position:absolute;inset:0;border-radius:50%;border:2px solid var(--c);pointer-events:none;animation:bz .85s ease-out forwards}
@keyframes bz{to{transform:scale(3.4);opacity:0}}
.loading .center .c2{animation:blink 1.2s ease-in-out infinite}
@media(max-width:720px){.stage{aspect-ratio:1/1.15}.root{padding:28px 12px 44px}.drawer{top:auto;left:0;width:100%;height:86vh;border-left:0;border-top:1px solid var(--b2);border-radius:22px 22px 0 0;transform:translateY(40px);padding-top:0}.drawer.on{transform:none}}
@media(max-width:420px){.lab{letter-spacing:.03em}.src{flex-direction:column;align-items:flex-start}}
@media(prefers-reduced-motion:reduce){*,*::before,*::after{animation:none!important;transition-duration:.01ms!important;transition-delay:0s!important}}
`;

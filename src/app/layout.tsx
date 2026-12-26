import type { Metadata } from "next";
import { Manrope, Inter, IBM_Plex_Mono } from "next/font/google";
import "./globals.css";
import { AppShell } from "@/components/AppShell";
import { ToastProvider } from "@/components/Toast";

const manrope = Manrope({
  subsets: ["latin"],
  weight: ["500", "600", "700", "800"],
  variable: "--font-manrope",
  display: "swap",
});

const inter = Inter({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-inter",
  display: "swap",
});

const ibmPlexMono = IBM_Plex_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-ibm-plex-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "MLocker — Personal Media Archive",
  description:
    "Organize and track movies, TV shows, anime, manga, games, and books in a unified personal media archive.",
};

const THEME_BOOTSTRAP_SCRIPT = `(function(){try{var k='mlocker-theme';var ck='mlocker-custom-themes';var ok={'midnight-amber':1,'obsidian-blue':1,'forest-noir':1,'burgundy-cinema':1,'graphite-minimal':1};var t=localStorage.getItem(k);if(t&&t.indexOf('custom:')===0){var list=JSON.parse(localStorage.getItem(ck)||'[]');var found=list.find(function(x){return x&&x.id===t;});if(found){document.documentElement.dataset.theme='custom';var h=function(s){var c=s.replace('#','');return[parseInt(c.slice(0,2),16),parseInt(c.slice(2,4),16),parseInt(c.slice(4,6),16)];};var m=function(a,b,w){var x=h(a),y=h(b);return'#'+[0,1,2].map(function(i){return Math.max(0,Math.min(255,Math.round(x[i]*(1-w)+y[i]*w))).toString(16).padStart(2,'0');}).join('').toUpperCase();};var ac=h(found.accent);var lum=(0.2126*h(found.bgPrimary)[0]+0.7152*h(found.bgPrimary)[1]+0.0722*h(found.bgPrimary)[2])/255;var st=lum>0.5?'#000000':'#FFFFFF';var s=document.documentElement.style;s.setProperty('--bg-primary',found.bgPrimary);s.setProperty('--bg-sidebar',found.bgSidebar);s.setProperty('--bg-card',found.bgCard);s.setProperty('--bg-elevated',m(found.bgCard,st,0.08));s.setProperty('--bg-hover',m(found.bgCard,st,0.14));s.setProperty('--border-subtle',m(found.bgCard,found.textPrimary,0.14));s.setProperty('--border-strong',m(found.bgCard,found.textPrimary,0.28));s.setProperty('--accent',found.accent);s.setProperty('--accent-hover',m(found.accent,'#FFFFFF',0.16));s.setProperty('--accent-muted',m(found.bgPrimary,found.accent,0.22));s.setProperty('--accent-soft','rgba('+ac[0]+','+ac[1]+','+ac[2]+',0.14)');s.setProperty('--accent-border','rgba('+ac[0]+','+ac[1]+','+ac[2]+',0.36)');s.setProperty('--text-primary',found.textPrimary);s.setProperty('--text-secondary',m(found.textPrimary,found.bgPrimary,0.34));s.setProperty('--text-muted',m(found.textPrimary,found.bgPrimary,0.56));}else{document.documentElement.dataset.theme='midnight-amber';}}else{document.documentElement.dataset.theme=ok[t]?t:'midnight-amber';}}catch(e){document.documentElement.dataset.theme='midnight-amber';}try{var ap=JSON.parse(localStorage.getItem('mlocker-appearance')||'null');if(ap&&(ap.hasImage||(ap.tintId&&ap.tintId!=='default'))){var r=document.documentElement;r.dataset.bgActive='true';r.dataset.bgHasImage=ap.hasImage?'true':'false';r.dataset.glassMode=ap.glassmorphism?'true':'false';var tm=ap.textColorMode||'theme';var pol=tm==='dark'?'light':'dark';if(tm==='custom'&&/^#[0-9a-fA-F]{6}$/.test(ap.customTextHex||'')){var hx=ap.customTextHex.replace('#','');var rr=parseInt(hx.slice(0,2),16),gg=parseInt(hx.slice(2,4),16),bb=parseInt(hx.slice(4,6),16);var lv=function(v){var c=v/255;return c<=0.03928?c/12.92:Math.pow((c+0.055)/1.055,2.4);};pol=(0.2126*lv(rr)+0.7152*lv(gg)+0.0722*lv(bb))>0.35?'dark':'light';r.style.setProperty('--ml-text-primary',ap.customTextHex);r.style.setProperty('--ml-text-secondary','rgba('+rr+','+gg+','+bb+',0.86)');r.style.setProperty('--ml-text-muted','rgba('+rr+','+gg+','+bb+',0.70)');r.dataset.bgTextOverride='true';}else if(tm==='light'){r.style.setProperty('--ml-text-primary','#FFFFFF');r.style.setProperty('--ml-text-secondary','rgba(248,250,252,0.88)');r.style.setProperty('--ml-text-muted','rgba(226,232,240,0.74)');r.dataset.bgTextOverride='true';}else if(tm==='dark'){r.style.setProperty('--ml-text-primary','#0F172A');r.style.setProperty('--ml-text-secondary','rgba(15,23,42,0.84)');r.style.setProperty('--ml-text-muted','rgba(30,41,59,0.72)');r.dataset.bgTextOverride='true';}r.dataset.glassPolarity=pol;}}catch(e){}})();`;

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="en"
      data-theme="midnight-amber"
      suppressHydrationWarning
      className={`${manrope.variable} ${inter.variable} ${ibmPlexMono.variable}`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOTSTRAP_SCRIPT }} />
      </head>
      <body>
        <ToastProvider>
          <AppShell>{children}</AppShell>
        </ToastProvider>
      </body>
    </html>
  );
}

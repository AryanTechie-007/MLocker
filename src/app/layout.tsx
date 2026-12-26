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

const THEME_BOOTSTRAP_SCRIPT = `(function(){try{var k='mlocker-theme';var ck='mlocker-custom-themes';var ok={'midnight-amber':1,'obsidian-blue':1,'forest-noir':1,'burgundy-cinema':1,'graphite-minimal':1};var t=localStorage.getItem(k);if(t&&t.indexOf('custom:')===0){var list=JSON.parse(localStorage.getItem(ck)||'[]');var found=list.find(function(x){return x&&x.id===t;});if(found){document.documentElement.dataset.theme='custom';var h=function(s){var c=s.replace('#','');return[parseInt(c.slice(0,2),16),parseInt(c.slice(2,4),16),parseInt(c.slice(4,6),16)];};var m=function(a,b,w){var x=h(a),y=h(b);return'#'+[0,1,2].map(function(i){return Math.max(0,Math.min(255,Math.round(x[i]*(1-w)+y[i]*w))).toString(16).padStart(2,'0');}).join('').toUpperCase();};var ac=h(found.accent);var lum=(0.2126*h(found.bgPrimary)[0]+0.7152*h(found.bgPrimary)[1]+0.0722*h(found.bgPrimary)[2])/255;var st=lum>0.5?'#000000':'#FFFFFF';var s=document.documentElement.style;s.setProperty('--bg-primary',found.bgPrimary);s.setProperty('--bg-sidebar',found.bgSidebar);s.setProperty('--bg-card',found.bgCard);s.setProperty('--bg-elevated',m(found.bgCard,st,0.08));s.setProperty('--bg-hover',m(found.bgCard,st,0.14));s.setProperty('--border-subtle',m(found.bgCard,found.textPrimary,0.14));s.setProperty('--border-strong',m(found.bgCard,found.textPrimary,0.28));s.setProperty('--accent',found.accent);s.setProperty('--accent-hover',m(found.accent,'#FFFFFF',0.16));s.setProperty('--accent-muted',m(found.bgPrimary,found.accent,0.22));s.setProperty('--accent-soft','rgba('+ac[0]+','+ac[1]+','+ac[2]+',0.14)');s.setProperty('--accent-border','rgba('+ac[0]+','+ac[1]+','+ac[2]+',0.36)');s.setProperty('--text-primary',found.textPrimary);s.setProperty('--text-secondary',m(found.textPrimary,found.bgPrimary,0.34));s.setProperty('--text-muted',m(found.textPrimary,found.bgPrimary,0.56));return;}}document.documentElement.dataset.theme=ok[t]?t:'midnight-amber';}catch(e){document.documentElement.dataset.theme='midnight-amber';}})();`;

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

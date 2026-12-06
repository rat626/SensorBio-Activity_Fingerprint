import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { ClerkProvider } from "@clerk/nextjs";
import { GeistMono } from "geist/font/mono";
import { GeistSans } from "geist/font/sans";
import "./globals.css";
import { AUTH_ENABLED } from "@/lib/config";
import "./product.css";
import "./health.css";
import "./theme.css";

export const metadata: Metadata = {
  title: { default: "Vigil", template: "%s · Vigil" },
  description: "See which body state you and your team are in, hour by hour, on a map built from Sensor Bio band data.",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${GeistSans.variable} ${GeistMono.variable}`} data-theme="light" suppressHydrationWarning>
      <head>
        {/* Sets the saved light or dark look before the first paint. */}
        <script dangerouslySetInnerHTML={{ __html: `try{var t=localStorage.getItem("fm_theme");if(t==="dark"||t==="light")document.documentElement.dataset.theme=t}catch(e){}` }} />
      </head>
      <body>
        {AUTH_ENABLED ? (
          <ClerkProvider signInUrl="/sign-in" signUpUrl="/sign-up" signInFallbackRedirectUrl="/me" signUpFallbackRedirectUrl="/account" afterSignOutUrl="/">
            {children}
          </ClerkProvider>
        ) : (
          children
        )}
      </body>
    </html>
  );
}

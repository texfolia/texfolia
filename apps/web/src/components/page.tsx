import type { ReactNode } from "react";

import { Footer } from "./footer";
import { Header } from "./header";

/** Header, page content, and footer for a marketing page. */
export function Page({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-svh flex-col [--site-header-height:5.5rem] sm:[--site-header-height:4.5rem]">
      <Header />
      {children}
      <Footer />
    </div>
  );
}

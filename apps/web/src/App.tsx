import { LucideProvider } from "@lucide/solid";
import { Loading } from "solid-js";

import { Router } from "#/router";

import "./App.css";

export default function App() {
  return (
    <LucideProvider strokeWidth={1}>
      <Router>
        {(props) => <Loading fallback="Loading…">{props.children}</Loading>}
      </Router>
    </LucideProvider>
  );
}

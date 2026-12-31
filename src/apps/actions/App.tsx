import type { ReactNode } from "react";
import { HashRouter, Route, Routes } from "react-router";
import { ModeProvider } from "../../settings/ModeProvider";
import { ThemeProvider } from "../../theme/ThemeProvider";
import { ActionsShell } from "./ActionsShell";
import { ApiProvider } from "./api/ApiProvider";
import type { ActionsApi } from "./api/types";
import HelpPage from "./pages/HelpPage";
import HomePage from "./pages/HomePage";

export default function App({ api }: { api?: ActionsApi }): ReactNode {
  return (
    <ThemeProvider>
      <ModeProvider>
        <ApiProvider api={api}>
          <HashRouter>
            <Routes>
              <Route element={<ActionsShell />}>
                <Route path="help" element={<HelpPage />} />
                <Route path="*" element={<HomePage />} />
              </Route>
            </Routes>
          </HashRouter>
        </ApiProvider>
      </ModeProvider>
    </ThemeProvider>
  );
}

import "./styles/marketplaces.css";
import "./styles/font.css";
import "./styles/tokens.css";
import "./styles/app.css";
import "./styles/home.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { SystemAreas } from "./components/SystemAreas";
import { WorkspaceBoundary } from "./components/WorkspaceBoundary";
import { WorkspaceApp } from "./WorkspaceApp";
import { readTheme } from "./ui/theme";

// Antes do primeiro desenho, para a tela não piscar no tema errado.
document.documentElement.dataset.theme = readTheme(localStorage);

const root = document.getElementById("root");
if (!root) throw new Error("Elemento #root ausente em index.html");

createRoot(root).render(
  <StrictMode>
    <SystemAreas>
      <WorkspaceBoundary>
        <WorkspaceApp />
      </WorkspaceBoundary>
    </SystemAreas>
  </StrictMode>,
);

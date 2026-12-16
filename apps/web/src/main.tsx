import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import { Workbench } from "./shell/Workbench.js";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Workbench />
  </StrictMode>,
);

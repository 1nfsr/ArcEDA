import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import { PopoutWaveformWindow } from "./shell/PopoutWaveformWindow.js";
import { Workbench } from "./shell/Workbench.js";

const isPopout = new URLSearchParams(window.location.search).get("popout") === "waveform";

createRoot(document.getElementById("root")!).render(
  <StrictMode>{isPopout ? <PopoutWaveformWindow /> : <Workbench />}</StrictMode>,
);

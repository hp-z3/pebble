import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import { QuickCaptureApp } from "./components/QuickCaptureApp";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QuickCaptureApp />
  </StrictMode>
);

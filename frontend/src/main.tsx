import "./index.css";

import { StrictMode } from "react";
import ReactDOM from "react-dom/client";

import { ThemeProvider } from "@/ui/theme/theme-provider";

import { App } from "./App";

const root = document.getElementById("root");
if (!root) throw new Error("ไม่พบ #root ใน index.html");

ReactDOM.createRoot(root).render(
  <StrictMode>
    <ThemeProvider>
      <App />
    </ThemeProvider>
  </StrictMode>,
);

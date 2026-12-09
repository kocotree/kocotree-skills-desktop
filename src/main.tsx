import { startAuthDiagnostics } from "./api/authDiagnostics";
import React from "react";
import ReactDOM from "react-dom/client";
import "./components/ui/KocotreeUi.css";
import App from "./App";

startAuthDiagnostics();

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);

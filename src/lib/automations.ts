// Compat: los tipos y datos se movieron a src/lib/automation/* (v0.3).
// Este módulo se conserva para los imports existentes de tipos.

export type {
  AutomationIcon,
  AutomationParam,
  ParamType,
  LastStatus,
  AutomationView,
} from "./automation/types";

export { getAutomationSteps } from "./automation/seed";

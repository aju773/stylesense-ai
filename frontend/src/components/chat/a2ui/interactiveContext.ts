import { createContext } from "react";

// False on all but the latest assistant message, so one-shot controls (chips, forms) grey out.
export const InteractiveContext = createContext(true);

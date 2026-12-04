import { createContext, useRef, useState } from "react";
import { A2uiSurface } from "@a2ui/react";
import { MessageProcessor, type ActionListener } from "@a2ui/web_core";
import { stylesenseCatalog } from "./catalog";

// False on all but the latest assistant message, so one-shot controls (chips, forms) grey out.
export const InteractiveContext = createContext(true);

export default function A2uiBlock({
  messages,
  onAction,
  interactive = true,
}: {
  messages: unknown[];
  onAction: ActionListener;
  interactive?: boolean;
}) {
  const onActionRef = useRef(onAction);
  onActionRef.current = onAction;
  const [surfaces] = useState(() => {
    const processor = new MessageProcessor([stylesenseCatalog], (action) => onActionRef.current(action));
    processor.processMessages(messages as Parameters<typeof processor.processMessages>[0]);
    return Array.from(processor.model.surfacesMap.values());
  });

  return (
    <InteractiveContext.Provider value={interactive}>
      {surfaces.map((surface) => (
        <A2uiSurface key={surface.id} surface={surface} />
      ))}
    </InteractiveContext.Provider>
  );
}

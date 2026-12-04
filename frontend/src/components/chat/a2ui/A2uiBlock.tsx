import { useEffect, useState } from "react";
import { A2uiSurface } from "@a2ui/react";
import { MessageProcessor, type ActionListener } from "@a2ui/web_core";
import { stylesenseCatalog } from "./catalog";
import { InteractiveContext } from "./interactiveContext";

export default function A2uiBlock({
  messages,
  onAction,
  interactive = true,
}: {
  messages: unknown[];
  onAction: ActionListener;
  interactive?: boolean;
}) {
  const [actions] = useState(() => new EventTarget());
  useEffect(() => {
    const forward = (e: Event) => onAction((e as CustomEvent<Parameters<ActionListener>[0]>).detail);
    actions.addEventListener("action", forward);
    return () => actions.removeEventListener("action", forward);
  }, [actions, onAction]);
  const [surfaces] = useState(() => {
    const processor = new MessageProcessor([stylesenseCatalog], (action) => {
      actions.dispatchEvent(new CustomEvent("action", { detail: action }));
    });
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

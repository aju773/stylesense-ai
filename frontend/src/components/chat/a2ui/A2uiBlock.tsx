import { useState } from "react";
import { A2uiSurface } from "@a2ui/react";
import { MessageProcessor, type ActionListener } from "@a2ui/web_core";
import { stylesenseCatalog } from "./catalog";

export default function A2uiBlock({
  messages,
  onAction,
}: {
  messages: unknown[];
  onAction: ActionListener;
}) {
  const [surfaces] = useState(() => {
    const processor = new MessageProcessor([stylesenseCatalog], onAction);
    processor.processMessages(messages as Parameters<typeof processor.processMessages>[0]);
    return Array.from(processor.model.surfacesMap.values());
  });

  return (
    <>
      {surfaces.map((surface) => (
        <A2uiSurface key={surface.id} surface={surface} />
      ))}
    </>
  );
}

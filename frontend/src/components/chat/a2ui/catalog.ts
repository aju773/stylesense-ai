import { Catalog } from "@a2ui/web_core";
import { ProductCarousel } from "./ProductCarousel";
import { OutfitBoard } from "./OutfitBoard";
import { QuickReplies } from "./QuickReplies";
import { ComparisonTable } from "./ComparisonTable";
import { PreferenceForm } from "./PreferenceForm";

// Must match catalogId in backend/apps/chat/a2ui/catalog.json.
export const stylesenseCatalog = new Catalog("stylesense/v1", "1.0", [ProductCarousel, OutfitBoard, ComparisonTable, PreferenceForm, QuickReplies]);

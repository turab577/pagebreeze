import {
  Combine, Scissors, FileMinus, FileOutput, LayoutGrid, RotateCw, Minimize2, Contrast, Layers,
  Wrench, Scaling, Crop, FileText, Image, ImagePlus, Sheet, FileType, FileType2, FileImage,
  TextSelect, Table, Presentation, PenLine, Signature, Stamp, ListOrdered, Tags, ScanText,
  Lock, LockOpen, FileCode, Hash, BookOpen, FileSpreadsheet, File, type LucideIcon,
} from "lucide-react";
import type { CategoryId } from "@/lib/tools";

const ICONS: Record<string, LucideIcon> = {
  Combine, Scissors, FileMinus, FileOutput, LayoutGrid, RotateCw, Minimize2, Contrast, Layers,
  Wrench, Scaling, Crop, FileText, Image, ImagePlus, Sheet, FileType, FileType2, FileImage,
  TextSelect, Table, Presentation, PenLine, Signature, Stamp, ListOrdered, Tags, ScanText,
  Lock, LockOpen, FileCode, Hash, BookOpen, FileSpreadsheet,
};

// One calm blue for every category; neutral slate for security.
export const CATEGORY_STYLES: Record<CategoryId, string> = {
  "convert-from": "bg-brand-100/70 text-brand-700 ring-brand-200/60",
  "convert-to": "bg-brand-100/70 text-brand-700 ring-brand-200/60",
  organize: "bg-brand-100/70 text-brand-700 ring-brand-200/60",
  optimize: "bg-brand-100/70 text-brand-700 ring-brand-200/60",
  edit: "bg-brand-100/70 text-brand-700 ring-brand-200/60",
  security: "bg-slate-100 text-slate-700 ring-slate-200",
};

export function ToolIcon({
  name,
  category,
  size = "md",
}: {
  name: string;
  category: CategoryId;
  size?: "sm" | "md" | "lg";
}) {
  const Icon = ICONS[name] ?? File;
  const box = size === "lg" ? "h-14 w-14 rounded-xl" : size === "sm" ? "h-7 w-7 rounded-md" : "h-11 w-11 rounded-lg";
  const icon = size === "lg" ? "h-7 w-7" : size === "sm" ? "h-3.5 w-3.5" : "h-[22px] w-[22px]";
  return (
    <span className={`inline-flex shrink-0 items-center justify-center ring-1 ring-inset ${box} ${CATEGORY_STYLES[category]}`}>
      <Icon className={icon} strokeWidth={1.75} aria-hidden />
    </span>
  );
}

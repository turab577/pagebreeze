"use client";

import dynamic from "next/dynamic";
import { GenericTool } from "./GenericTool";

const Loading = () => <div className="h-72 animate-pulse rounded-xl bg-white" />;
const OrganizeTool = dynamic(() => import("./OrganizeTool"), { ssr: false, loading: Loading });
const PdfEditor = dynamic(() => import("./PdfEditor"), { ssr: false, loading: Loading });

export function ToolClient({ slug }: { slug: string }) {
  if (slug === "organize-pdf") return <OrganizeTool />;
  if (slug === "edit-pdf") return <PdfEditor mode="edit" />;
  if (slug === "sign-pdf") return <PdfEditor mode="sign" />;
  return <GenericTool slug={slug} />;
}

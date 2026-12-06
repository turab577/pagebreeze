import Link from "next/link";

export default function NotFound() {
  return (
    <div className="mx-auto max-w-2xl px-4 py-24 sm:px-6">
      <p className="text-sm font-medium text-slate-500">Error 404</p>
      <h1 className="font-display mt-2 text-4xl text-ink">This page doesn&apos;t exist.</h1>
      <p className="mt-4 text-slate-600">The link may be out of date, or the address may have a typo.</p>
      <Link href="/" className="btn-primary mt-8">See all PDF tools</Link>
    </div>
  );
}

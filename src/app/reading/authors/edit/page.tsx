import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { ReadingNav } from "@/components/ReadingEntryList";
import { AuthorProfileForm } from "@/components/DiversityForms";
import { saveAuthorDetails } from "@/lib/actions/readingDiversity";
import { authorKey } from "@/lib/readingDiversity";

export const dynamic = "force-dynamic";

// One author's documented details (issue #99), found by name. Every book
// in the reading tracker with this author shares them.
export default async function EditAuthorPage({
  searchParams,
}: {
  searchParams: Promise<{ name?: string; back?: string }>;
}) {
  const { name: rawName, back: rawBack } = await searchParams;
  const name = (rawName ?? "").trim().replace(/\s+/g, " ");
  const key = authorKey(name);
  if (!key) notFound();
  const back = rawBack && /^\/reading(\/|\?|$)/.test(rawBack) ? rawBack : "/reading/authors";
  const profile = await prisma.authorProfile.findUnique({ where: { nameKey: key } });

  return (
    <main className="mx-auto max-w-lg p-4">
      <h1 className="page-title font-hand text-4xl text-foreground-strong">{profile?.name ?? name}</h1>
      <ReadingNav current={null} />
      <p className="mb-4 text-sm text-foreground-muted">
        These details are shared by every book by this author in your reading tracker, and only fill
        in the diversity stats.{" "}
        <Link href={back} className="text-link underline">
          Back
        </Link>
      </p>
      <AuthorProfileForm
        action={saveAuthorDetails.bind(null, profile?.name ?? name, back)}
        defaults={{
          country: profile?.country ?? "",
          gender: profile?.gender ?? "",
          poc: profile?.poc ?? "",
          note: profile?.note ?? "",
        }}
      />
    </main>
  );
}
